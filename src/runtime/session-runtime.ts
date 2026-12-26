/**
 * 会话运行时：为每个活跃 Agent 建立 agent 作用域的提示词/技能/MCP 覆盖。
 *
 * 机制：
 *   - `createScope(pluginCtx, agent)` 以 agent 为 key mint 一个作用域上下文，
 *     注册内容只对该会话可见，dispose 时全部回收；
 *   - `systemPrompt.section()` 注入本插件的提示词段；
 *   - `skills.registerProvider()` 返回「被禁用技能的同名 mask 候选」，
 *     使技能目录、`skill` 工具与 `/` 菜单同时过滤；
 *   - `system-prompt/assemble` waterfall 过滤 MCP instructions 段与工具 schema；
 *   - `tools.guard()` 兜底拒绝被禁用 MCP 工具的调用。
 *
 * @module dsh-prompt-scope/runtime/session-runtime
 */
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { zstdDecompressSync } from "node:zlib";
import { resolveAgentsHome, resolveDshHome } from "@deepseek-ai/dsh-home-paths";
import type { Context } from "@deepseek-ai/cordis";
import type { Agent, PreStepDecision } from "@deepseek-ai/dsh-agent";
import { RUN_CODE_NAME } from "@deepseek-ai/dsh-tools";

/** `enter` 决策里的消息类型（从 `PreStepDecision` 推导，避免额外依赖 dsh-llm）。 */
type StepMessage = Extract<PreStepDecision, { kind: "enter" }>["messages"][number];
import { createScope, scopeChainOf, scopeOf, scopeParentOf, type Scope, type ScopeKey } from "@deepseek-ai/dsh-scope";
import type { SkillCandidate, SkillDefinition, SkillSummary } from "@deepseek-ai/dsh-skill";
import {
	PERSONA_PREFIX_SECTION,
	PERSONA_SUFFIX_SECTION,
	type AssembleContext,
	type AssembledSection,
	type PromptPresentation,
} from "@deepseek-ai/dsh-system-prompt";
import type { WorkingDirectoryService } from "@deepseek-ai/dsh-working-directory";
// 激活各包对 Context / Events 的声明合并。
import type {} from "@deepseek-ai/dsh-skill";
import type {} from "@deepseek-ai/dsh-system-prompt";
import type {} from "@deepseek-ai/dsh-tools";
import type { Config } from "../config.ts";
import { pluginToolGroupOf } from "../plugin-tools.ts";
import type { RuntimeToolProvenance } from "./tool-provenance.ts";
import {
	isMcpServerEnabled,
	isMcpToolEnabled,
	isPluginToolEnabled,
	isSkillEnabled,
	mergeEffective,
} from "./merge.ts";
import { ProjectMcpRuntime } from "./project-mcp-runtime.ts";
import {
	filterMcpResourceSection,
	MCP_RESOURCE_SECTION,
	MCP_RESOURCE_TOOLS,
	resourceToolServer,
} from "./mcp-resource-scope.ts";
import {
	INSTRUCTION_SECTION_PREFIX,
	MAX_SOURCE_BYTES,
	PLUGIN_STEP,
	instructionSectionsFromText,
	isDuplicateInstruction,
	isInstructionExcludedBySource,
	markInstructionDuplicates,
	mergeInstructionSections,
	messageText,
	planInstructionSections,
	previewInstructionMessages,
	renderInstructionText,
	type InstructionDedupeInput,
	type InstructionMergeMark,
	type PreviewInstructionFile,
} from "./instruction-injection.ts";
import { invalidateClientSkillCatalog } from "./notify.ts";
import {
	discoverOpenAiSkills,
	resetSkillCache,
	toCandidate,
	type DiscoveredSkill,
} from "./openai-skills.ts";
import { mergeSkillSources } from "./settings.ts";
import { ForkSourceTracker } from "./fork-lineage.ts";
import { resolveSessionPresence, SESSION_PRESENCE_TTL_MS, type SessionPresence } from "./session-presence.ts";
import { toolViewOf, unionToolViews, type ToolsViewSource } from "./tool-view.ts";
import type {
	AgentsFileItem,
	EffectiveConfigRecord,
	InstructionPreviewResult,
	LayerRecord,
	OverridesRecord,
	PendingSelection,
	PromptRecord,
	StoreLike,
	ToolDefinitionLike,
} from "./types.ts";
import type { LayerSnapshot, ProjectMcpLayerState } from "../store/types.ts";
import { nowIso, workspaceKey } from "../shared.ts";
import { errorMessage, renderTemplate, type TemplateVars } from "./util.ts";

/** 插件注入的提示词段名。 */
export const PROFILE_SECTION = "prompt-scope:profile";

/**
 * 三段定制位渲染后的文本。
 *
 * 每个位置独立决定"写什么"，返回 undefined 表示该位置不注册任何段
 * （keep=让宿主原值生效；profile.enabled=false=该段不存在）。
 * remove 返回空串（注册同名空段撤回指令）；custom/填 返回该段自己的正文。
 */
export interface RenderedPlacement {
	/** order 0：keep→undefined；remove→""；custom→prefix.body。 */
	prefix: string | undefined;
	/** order 3050：不填→undefined；填→profile.body。 */
	profile: string | undefined;
	/** order 10200：keep→undefined；remove→""；custom→suffix.body。 */
	suffix: string | undefined;
}

/** 指令文件候选名；与宿主 `agent-instructions` 的默认一致。 */
const INSTRUCTION_FILE_NAMES = ["AGENTS.md", "CLAUDE.md"] as const;

/** 技能 mask provider 名。 */
export const SKILL_MASK_PROVIDER = "prompt-scope:skills";

/** MCP 工具 public 名前缀。 */
const MCP_TOOL_PREFIX = "mcp__";

/** MCP instructions 段名前缀。 */
const MCP_SECTION_PREFIX = "mcp:";

/** on-demand server 的工具目录段后缀（`mcp:<server>:tools`）。 */
const MCP_TOOLS_SECTION_SUFFIX = ":tools";

/**
 * 从一个 MCP 段名解析出 server 名。
 *
 * `mcp-client` 会为同一 server 贡献 `mcp:<server>` 与 `mcp:<server>:tools` 两种段，
 * 二者必须映射到同一个 server；直接截前缀会把 `github:tools` 当成 server 名。
 *
 * @param sectionName - 段名。
 * @returns server 名；不是 MCP 段或无法解析时返回 undefined。
 */
export function mcpSectionServer(sectionName: string): string | undefined {
	if (!sectionName.startsWith(MCP_SECTION_PREFIX)) return undefined;
	let rest = sectionName.slice(MCP_SECTION_PREFIX.length);
	if (rest.endsWith(MCP_TOOLS_SECTION_SUFFIX)) rest = rest.slice(0, -MCP_TOOLS_SECTION_SUFFIX.length);
	return rest === "" ? undefined : rest;
}

/** 等待中的会话前选择文件后缀。 */
const PENDING_SUFFIX = ".json";

/**
 * 从一个指令文本块里移除指定文件的段落。
 *
 * 宿主的 baseline 是**单个 text block**，多个文件依次以
 * `Instructions from: <displayPath>\n\n<content>` 拼接。删除一段即从该前缀行起，
 * 切到下一个同前缀行为止（或到结尾）。
 *
 * 边界：若某个文件正文里恰好出现同名前缀，会被误判为段界。调用方先用
 * `source.changes[].path` 限制了只切确知存在的文件，这里不再重复防御。
 *
 * @param text - 原始文本块。
 * @param disabled - 要移除的 displayPath 集合。
 * @returns 移除后的文本；无命中时原样返回。
 */
export function stripInstructionSections(text: string, disabled: ReadonlySet<string>): string {
	if (disabled.size === 0) return text;
	const lines = text.split("\n");
	const kept: string[] = [];
	let skipping = false;
	let removed = false;
	for (const line of lines) {
		if (line.startsWith(INSTRUCTION_SECTION_PREFIX)) {
			const path = line.slice(INSTRUCTION_SECTION_PREFIX.length).trim();
			skipping = disabled.has(path);
			if (skipping) {
				removed = true;
				continue;
			}
		}
		if (!skipping) kept.push(line);
	}
	return removed ? kept.join("\n") : text;
}

/** mask 候选的私有 locator。 */
interface SkillMaskLocator {
	masked: true;
	reason: string;
}

/**
 * 解析真实路径（跟随符号链接）；解析失败时退回原路径。
 *
 * 指令文件去重要用它：`~/.dsh/AGENTS.md` 可能是指向 `~/.agents/AGENTS.md` 的软链，
 * 两者路径不同但其实是同一份文件。
 */
function realpathOf(path: string): string {
	try {
		return realpathSync(path);
	}
	catch {
		return path;
	}
}

/**
 * 一个指令候选文件：面板清单、预览与注入都从同一份事实出发。
 *
 * 三处共用 `SessionRuntime.instructionEntries()` 的结果，避免「面板说一套、实际发另一套」。
 */
interface InstructionEntry {
	displayPath: string;
	absolutePath: string;
	/** 解析软链后的真实路径；解析失败时退回绝对路径。 */
	realPath: string;
	/** 读取序号（1 `$DSH_HOME`、2 `$DSH_AGENTS_HOME`、3 项目链、5 本插件追加目录）。 */
	step: number;
	/** 来源标签：`user-dsh` / `user-agents` / `project` / `plugin-extra`。 */
	source: string;
	/** 所属来源是否被全局排除（`settings.json` 的 `disabledInstructionSources`）。 */
	sourceExcluded: boolean;
	/** 用户是否启用（会话级禁用名单 + 全局来源排除）；与「读不到正文」是两回事。 */
	enabled: boolean;
	/** 是否来自本插件追加目录（`extraAgentsRoots`）。 */
	extra: boolean;
	/** 正文；被禁用、读不到、超过单文件上限时缺省。 */
	content?: string;
}

/** 去重判定输入：被禁用或读不到正文的文件不参与「谁赢」。 */
function toDedupeInputs(entries: readonly InstructionEntry[]): InstructionDedupeInput[] {
	return entries.map((entry) => ({
		displayPath: entry.displayPath,
		realPath: entry.realPath,
		enabled: entry.enabled && entry.content !== undefined,
		...(entry.content === undefined ? {} : { content: entry.content }),
	}));
}

/**
 * 真正要单独下发的候选：有正文，且不是合并组里被代表的那一份。
 *
 * 首领的 `group` 等于自己，判重要走 `isDuplicateInstruction`，不能只看 `group` 是否存在。
 */
function sendableEntries(
	entries: readonly InstructionEntry[],
	marks: readonly InstructionMergeMark[],
): (InstructionEntry & { content: string })[] {
	const sendable: (InstructionEntry & { content: string })[] = [];
	entries.forEach((entry, index) => {
		if (entry.content === undefined) return;
		if (isDuplicateInstruction(marks[index], entry.displayPath)) return;
		sendable.push({ ...entry, content: entry.content });
	});
	return sendable;
}

/** 运行时依赖。 */
export interface SessionRuntimeDeps {
	/** 插件上下文（必需服务已就绪）。 */
	ctx: Context;
	/** 存储层。 */
	store: StoreLike;
	/** 插件配置。 */
	config: Config;
	/** 插件 logger。 */
	logger: { warn(message: string): void };
	/** 数据目录（pending 文件写在这里）。 */
	dataDir: string;
	/** 运行时捕获的工具归属（宿主工具注册时记录，入口插件安装）。 */
	toolProvenance?: RuntimeToolProvenance;
	/** 运行时捕获的普通 fork 父会话来源（由 sessionData.create 包装记录）。 */
	forkSources?: ForkSourceTracker;
}

/** 生效配置的来源细节（给 UI 用）。 */
export interface EffectiveContext {
	config: EffectiveConfigRecord;
	prompt: PromptRecord | undefined;
	cwd: string;
}

/** 全集工具定义的缓存时长。 */
const ALL_TOOLS_TTL_MS = 30_000;

/**
 * 预设注册表的最小形状。
 *
 * 宿主未安装 `@deepseek-ai/dsh-agent-preset-registry` 时该服务不存在；版本较旧时
 * 也没有 `acquireScope()`。两者都按「无法读取预设层」降级，不写进 `inject`。
 */
interface PresetRegistryLike {
	acquireScope?: (id?: string) => Promise<PresetScopeLease>;
	/** 全部已声明预设（含激活失败的）；旧版宿主没有该方法时只读默认预设。 */
	list?: () => Promise<readonly { id: string }[]>;
}

/** 一次预设 scope 租约；`[Symbol.asyncDispose]` 释放引用计数。 */
interface PresetScopeLease {
	key: ScopeKey;
}

/**
 * 宿主 Agent 注册表的最小形状。
 *
 * 活性只问它：`@deepseek-ai/dsh-agent` 的 `agents` 服务以 sessionId 为唯一键，
 * 进入时写入、离开时删除，同时承担「存活」与「运行权排他锁」两重语义。
 * 用结构化形状而非 import 具体类型，避免为一个只读查询引入实现依赖。
 */
interface AgentRegistryLike {
	list(): Agent[];
}

/** 取运行时的 `Symbol.asyncDispose`（编译目标 lib 未声明该符号时仍可访问）。 */
function asyncDisposeSymbol(): symbol | undefined {
	return (Symbol as unknown as { asyncDispose?: symbol }).asyncDispose;
}

/** 释放一次预设 scope 租约；租约没有可调用的 disposer 时静默跳过。 */
async function releasePresetScope(lease: PresetScopeLease): Promise<void> {
	const symbol = asyncDisposeSymbol();
	if (symbol === undefined) return;
	const dispose = (lease as unknown as Record<symbol, unknown>)[symbol];
	if (typeof dispose !== "function") return;
	await (dispose as () => Promise<void>).call(lease);
}

/** 一个 Agent 的作用域绑定；存在即表示已接管，`ready` 表示装配已成功完成。 */
interface AgentBinding {
	agent: Agent;
	scope: Scope;
	/** 会话配置变化后刷新派生注册（当前用于工具 restrict）；装配完成前是空实现。 */
	refresh: () => void;
	/**
	 * 只重算三段定制位（0 / 3050 / 10200）的注册状态，不碰工具限制与技能 mask。
	 *
	 * 段是否注册取决于「当前生效配置」，因此草稿预览（`withDraftConfig`）必须
	 * 在装配前后各调一次，否则草稿里新启用的段根本不在装配结果里。
	 */
	syncSections: () => void;
	/** 装配是否已成功；失败时该条目会在回收后移除，不会停留。 */
	ready: boolean;
}

/**
 * 会话层快照与生效配置之间的转换。
 *
 * 两者字段同形，只有 `sources` 是 `EffectiveConfigRecord` 独有（快照不记录来源，
 * 来源留在会话层的 `planId` / `derived` 上）。转换集中在此，避免两个方向各自维护一份
 * 字段拷贝——尤其 `mcp` 有 4 个可选字段，漏一个就是静默丢数据。
 */

/** 快照/生效配置共有的选择字段。 */
type SelectionSource = Pick<EffectiveConfigRecord, "skills" | "mcp" | "pluginTools" | "agentsMd">;

/** 深拷贝各名单，切断与来源对象的共享引用。 */
function cloneSelection(source: SelectionSource): SelectionSource {
	return {
		// 旧快照没有 `skills.mode`：按 enabled 是否非空归一，避免冻结会话读不到模式。
		skills: {
			mode: source.skills.mode ?? (source.skills.enabled.length > 0 ? "only" : "all"),
			enabled: [...source.skills.enabled],
			disabled: [...source.skills.disabled],
		},
		mcp: {
			mode: source.mcp.mode,
			servers: [...source.mcp.servers],
			disabled: [...source.mcp.disabled],
			disabledTools: { ...source.mcp.disabledTools },
			...(source.mcp.knownTools !== undefined ? { knownTools: { ...source.mcp.knownTools } } : {}),
		},
		pluginTools: {
			mode: source.pluginTools.mode,
			groups: [...source.pluginTools.groups],
			disabled: [...source.pluginTools.disabled],
			disabledTools: { ...source.pluginTools.disabledTools },
		},
		agentsMd: { disabled: [...source.agentsMd.disabled] },
	};
}

/** 生效配置 → 快照：丢掉 `sources`，其余字段深拷贝。 */
function snapshotOf(config: EffectiveConfigRecord): LayerSnapshot {
	return {
		promptId: config.promptId,
		promptAppend: config.promptAppend,
		...cloneSelection(config),
	};
}

/**
 * 保存会话配置时保留项目 MCP 状态。
 *
 * 会话面板只在项目 MCP 开关有改动时提交 `projectMcp`；只改技能/方案等其它字段的保存
 * 不带它，直接替换 overrides 会把连接覆盖或显式方案的合并状态清掉。
 *
 * 切换能力方案时**不丢弃**：启动/连接是运行时状态，与方案选择无关，只是两种模式的
 * 表达不同（见 {@link normalizeProjectMcpForMode}）。丢弃会让「先连接、后保存方案」
 * 静默失效——保存后显式方案读到空启动名单，用户必须再点一次开关、再保存一次才生效。
 */
function preserveProjectMcp(
	existing: LayerRecord | undefined,
	planId: string | null,
	overrides: OverridesRecord,
): OverridesRecord {
	const next = { ...overrides };
	const state = next.projectMcp ?? existing?.overrides.projectMcp;
	if (state === undefined) return next;
	next.projectMcp = normalizeProjectMcpForMode(state, planId);
	return next;
}

/**
 * 把项目 MCP 状态换成目标方案模式的表达。
 *
 * - 显式方案：一个「启动并连接」开关，已连接的必然已启动，因此 `started` 取并集；
 * - 继承方案：启动由工作区层决定，会话层只保存本会话的连接覆盖。
 *
 * `root` / `fileHash` 原样保留：文件变了由运行时判 stale，不在这里假装失效。
 */
function normalizeProjectMcpForMode(state: ProjectMcpLayerState, planId: string | null): ProjectMcpLayerState {
	if (planId === null) {
		return { ...state, started: [] };
	}
	const connected = [...state.connected];
	return {
		...state,
		started: [...new Set([...state.started, ...connected])],
		connected,
	};
}

/**
 * 快照 → 生效配置。
 *
 * `sources` 按「该会话已物化」补齐：装配不再合并上层，因此 workspace/global 恒为 false。
 */
function snapshotToEffective(layer: LayerRecord): EffectiveConfigRecord {
	const snapshot = layer.snapshot!;
	return {
		promptId: snapshot.promptId,
		promptAppend: snapshot.promptAppend,
		...cloneSelection(snapshot),
		sources: {
			planId: layer.planId,
			sessionLayer: true,
			workspaceLayer: false,
			globalLayer: false,
		},
	};
}

/**
 * 空配置快照：代表「全部技能与 MCP 启用、不追加提示词、不绑定方案」。
 *
 * 由 {@link snapshotOf} 从空配置派生，而不是手写字面量——手写会与字段定义各维护一份。
 */
const EMPTY_SNAPSHOT: LayerSnapshot = snapshotOf({
	promptId: null,
	promptAppend: "",
	skills: { mode: "all", enabled: [], disabled: [] },
	mcp: { mode: "all", servers: [], disabled: [], disabledTools: {} },
	pluginTools: { mode: "all", groups: [], disabled: [], disabledTools: {} },
	agentsMd: { disabled: [] },
	sources: { planId: null, sessionLayer: true, workspaceLayer: false, globalLayer: false },
});

/**
 * 会话运行时。
 */
export class SessionRuntime {
	private readonly deps: SessionRuntimeDeps;
	private readonly forkSources: ForkSourceTracker;
	/** 项目 `.mcp.json` 的会话级发现与挂载。 */
	readonly projectMcp: ProjectMcpRuntime;
	private readonly bindings = new Map<Agent, AgentBinding>();
	private readonly pending = new Map<string, PendingSelection>();
	/** 保存前预览的临时配置栈：仅装配期间存在，不写存储；支持同一会话并发预览。 */
	private readonly effectiveOverrides = new Map<Agent, EffectiveContext[]>();
	/**
	 * 在途的作用域回收：`detach` 不阻塞事件派发，但必须留下句柄，
	 * 否则插件卸载时无法确认这些注册已经释放。
	 */
	private readonly recycling = new Set<Promise<void>>();
	private started = false;
	/** 会话清单对账缓存；`overview` 与清理共用，避免每次刷新都扫盘。 */
	private presenceCache: { at: number; presence: SessionPresence } | undefined;
	/**
	 * 全局排除的插件工具组缓存。
	 *
	 * 该名单在每次工具调用前都会被 `deniedToolReason` 读取，不能每次都读磁盘；
	 * 保存设置时经 `refreshAllSkillCatalogs()` 失效。
	 */
	private pluginToolSourceCache: readonly string[] | undefined;
	/** 全集工具定义的短缓存：枚举会挂载预设子树，不必每次打开页面都重扫。 */
	private allToolsCache: { at: number; items: readonly ToolDefinitionLike[] } | undefined;
	/**
	 * 读不到会话历史时的兜底标记：这种宿主上只能保证「每个会话注入一次」，
	 * 否则每个 pre-step 都会重复下发同一条指令消息。
	 */
	private readonly injectedWithoutHistory = new WeakSet<Agent>();

	constructor(deps: SessionRuntimeDeps) {
		this.deps = deps;
		this.forkSources = deps.forkSources ?? new ForkSourceTracker();
		this.projectMcp = new ProjectMcpRuntime({
			ctx: deps.ctx,
			store: deps.store,
			logger: deps.logger,
			cwdOf: (agent) => this.cwdOf(agent),
			toolDefinitions: (agent) => this.mcpToolDefinitions(agent),
		});
	}

	/** 开始监听 Agent 生命周期；随插件卸载自动撤销。 */
	start(): void {
		if (this.started) return;
		this.started = true;
		const ctx = this.deps.ctx;
		// 人设档案迁移必须先于快照迁移：历史层缺 promptId 时先按旧方案下放，
		// 随后补出的快照才能拿到正确的人设档案。
		this.migrateLegacyPromptBindings();
		// 迁移必须先于补绑：补绑会读会话层，历史层若还没物化快照，
		// 会被 ensureSessionLayer 按当时的上层配置补齐，可能不是会话当年的值。
		this.migrateSessionLayers();
		ctx.on("agent/created", ({ agent }) => {
			this.attach(agent);
		});
		ctx.on("agent/disposed", ({ agent }) => {
			this.detach(agent);
		});
		// 工具注册表变化（如 MCP server 新增工具）时重算会话级 restrict。
		ctx.on("tools/change", () => {
			for (const binding of this.bindings.values()) {
				if (binding.ready) binding.refresh();
			}
		});
		// 补绑已在运行的 Agent：订阅只覆盖将来的 created 事件，插件热重载或
		// 晚于 Agent 加载时，在跑会话否则要等下一次生命周期事件才被接管。
		// attach 自带 has() 去重，这里重复调用是安全的。
		for (const agent of this.liveAgents()) this.attach(agent, false);
	}

	/**
	 * 启动时把能力方案里旧的人设档案绑定下放到作用域层。
	 *
	 * 旧版能力方案带 `promptId`，各层通过 `planId` 间接使用它；现在人设档案直接绑定在
	 * 作用域层（`ScopeLayer.promptId`，null＝不指定、跟随更宽层）。迁移规则：
	 * - 层已有 `promptId` 字段（含 null）→ 已迁移，跳过；
	 * - 旧层 `overrides.promptId` 有值 → 以它为层值，并从 overrides 中移除；
	 * - 否则该层显式绑定方案 → 用方案的旧 `promptId`（方案缺失按 null）；
	 * - 否则 → null（不指定，继续继承更宽层）。
	 *
	 * 保持原生效效果：显式绑定方案的层在旧语义下取该方案的人设档案（或显式覆盖），
	 * 未绑定方案的层在旧语义下继续继承。写回时保留原 `updatedAt`，幂等且失败只记日志。
	 */
	private migrateLegacyPromptBindings(): void {
		let layers: LayerRecord[];
		try {
			layers = this.deps.store.listLayers();
		}
		catch (error) {
			this.deps.logger.warn(`[prompt-scope] 读取作用域层失败，跳过人设档案迁移：${errorMessage(error)}`);
			return;
		}
		let migrated = 0;
		for (const layer of layers) {
			if (layer.promptId !== undefined) continue;
			const legacyOverride = (layer.overrides as Record<string, unknown>).promptId;
			let promptId: string | null = null;
			if (typeof legacyOverride === "string" || legacyOverride === null) {
				promptId = legacyOverride;
			}
			else if (layer.planId !== null) {
				try {
					promptId = this.deps.store.getPlan(layer.planId)?.promptId ?? null;
				}
				catch {
					// 方案已删除或读取失败：按「不追加」固定，与旧语义下方案缺失一致。
					promptId = null;
				}
			}
			const overrides = { ...layer.overrides } as Record<string, unknown>;
			delete overrides.promptId;
			try {
				this.deps.store.setLayer({
					scope: layer.scope,
					key: layer.key,
					planId: layer.planId,
					promptId,
					...(layer.cwd !== undefined ? { cwd: layer.cwd } : {}),
					overrides: overrides as LayerRecord["overrides"],
					...(layer.snapshot !== undefined ? { snapshot: layer.snapshot } : {}),
					...(layer.derived !== undefined ? { derived: layer.derived } : {}),
					...(layer.frozenAt !== undefined ? { frozenAt: layer.frozenAt } : {}),
				}, { allowMissingPlan: true, preserveUpdatedAt: true });
				migrated += 1;
			}
			catch (error) {
				this.deps.logger.warn(`[prompt-scope] 迁移作用域层 ${layer.scope}/${layer.key} 的人设档案失败：${errorMessage(error)}`);
			}
		}
		if (migrated > 0) {
			this.deps.logger.warn(`[prompt-scope] 人设档案迁移完成：${String(migrated)} 个作用域层已改为直接绑定人设档案`);
		}
	}

	/**
	 * 启动时把历史会话层物化为快照。
	 *
	 * 旧版会话层只记 `planId` + `overrides`，是「活引用」：上层一变它就跟着变。
	 * 新版要求会话配置定型，因此启动时一次性展开成完整快照。
	 *
	 * 幂等：已有 `snapshot` 或已冻结的层跳过。失败只记日志，不阻断插件加载——
	 * 一个损坏的会话层不应该让整个插件起不来。
	 */
	private migrateSessionLayers(): void {
		let layers: LayerRecord[];
		try {
			layers = this.deps.store.listLayers();
		}
		catch (error) {
			this.deps.logger.warn(`[prompt-scope] 读取作用域层失败，跳过会话层迁移：${errorMessage(error)}`);
			return;
		}
		const index = this.sessionArchiveIndex();
		let snapshotted = 0;
		let frozen = 0;
		for (const layer of layers) {
			if (layer.scope !== "session") continue;
			const needsSnapshot = layer.snapshot === undefined;
			// 已有冻结标记的不重复判；否则按存档里的用户消息补判——插件上线前就聊过很多轮的
			// 历史会话不会再触发 `agent/pre-step`，只能在这里比对存档。
			const needsFreeze = layer.frozenAt === undefined && index.answered(layer.key);
			if (!needsSnapshot && !needsFreeze) continue;
			const config = needsSnapshot ? this.mergedForLayer(layer) : undefined;
			try {
				this.deps.store.setLayer({
					scope: "session",
					key: layer.key,
					planId: layer.planId,
					promptId: layer.promptId ?? null,
					...(layer.cwd !== undefined ? { cwd: layer.cwd } : {}),
					overrides: layer.overrides,
					// 方案已被删除等情况按空配置建档：保留层本身，不丢用户的会话记录。
					...(needsSnapshot
						? { snapshot: config === undefined ? EMPTY_SNAPSHOT : snapshotOf(config) }
						: layer.snapshot !== undefined ? { snapshot: layer.snapshot } : {}),
					derived: layer.planId !== null && Object.keys(layer.overrides).length > 0,
					...(needsFreeze ? { frozenAt: nowIso() } : {}),
				}, { allowMissingPlan: true, preserveUpdatedAt: true });
				if (needsSnapshot) snapshotted += 1;
				if (needsFreeze) frozen += 1;
			}
			catch (error) {
				this.deps.logger.warn(`[prompt-scope] 迁移会话层 ${layer.key} 失败：${errorMessage(error)}`);
			}
		}
		if (snapshotted > 0 || frozen > 0) {
			this.deps.logger.warn(
				`[prompt-scope] 历史会话层迁移完成：物化快照 ${String(snapshotted)} 个、补齐冻结 ${String(frozen)} 个`,
			);
		}
	}

	/**
	 * 建立「会话 id → 是否有用户消息」的索引。
	 *
	 * DSH 把每个会话的日志存成 `sessions/<工作目录编码>/<sessionId>/session.v4.jsonl.zstd`。
	 * 存量会话不在内存里，`SessionStore.get()` 拿不到，只能读存档。
	 *
	 * 失败一律按「无用户消息」处理：宁可让一个未使用的会话保持可编辑，
	 * 也不要把用户还没开始用的会话误锁。
	 */
	private sessionArchiveIndex(): { answered: (sessionId: string) => boolean } {
		const roots: string[] = [];
		try {
			// 数据目录是 `<DSH_HOME>/prompt-scope`，会话存档在 `<DSH_HOME>/sessions`。
			roots.push(join(this.deps.dataDir, "..", "sessions"));
		}
		catch {
			/* 路径不可用时退化为「全部未开始」。 */
		}
		const answered = new Set<string>();
		for (const root of roots) {
			let dirs: string[];
			try {
				if (!existsSync(root)) continue;
				dirs = readdirSync(root);
			}
			catch (error) {
				this.deps.logger.warn(`[prompt-scope] 读取会话存档目录失败：${errorMessage(error)}`);
				continue;
			}
			for (const dir of dirs) {
				const parent = join(root, dir);
				let sessions: string[];
				try {
					sessions = readdirSync(parent);
				}
				catch {
					continue;
				}
				for (const sessionId of sessions) {
					if (answered.has(sessionId)) continue;
					if (this.archiveHasUserMessage(join(parent, sessionId))) answered.add(sessionId);
				}
			}
		}
		return { answered: (sessionId: string) => answered.has(sessionId) };
	}

	/**
	 * 判断单个会话存档里是否有用户消息。
	 *
	 * 存档是 zstd 压缩的 JSONL；Node 内置 zstd，无需额外依赖。
	 * 损坏或不可读时返回 false，由调用方按「未开始」处理。
	 */
	private archiveHasUserMessage(sessionDir: string): boolean {
		const file = join(sessionDir, "session.v4.jsonl.zstd");
		if (!existsSync(file)) return false;
		try {
			const raw = zstdDecompressSync(readFileSync(file)).toString("utf8");
			for (const line of raw.split("\n")) {
				if (line === "" || !line.includes("user/message")) continue;
				try {
					if ((JSON.parse(line) as { type?: unknown }).type === "user/message") return true;
				}
				catch {
					/* 单行损坏跳过，不影响其余行。 */
				}
			}
			return false;
		}
		catch (error) {
			this.deps.logger.warn(`[prompt-scope] 读取会话存档 ${sessionDir} 失败：${errorMessage(error)}`);
			return false;
		}
	}

	/**
	 * 合并出生效值，不读已有快照。
	 *
	 * 建档、重算快照与启动迁移都只要「若取这组层，结果是什么」，与「当前已生效什么」无关，
	 * 因此共用这一条路径；`effectiveWith` 不在此列——它要优先读快照。
	 *
	 * @param session - 会话层；`undefined` 表示按「没有会话层」合并。
	 * @param cwd - 会话目录，决定工作区层。
	 * @param label - 日志里标识这次合并的对象。
	 */
	private mergeLayers(
		session: LayerRecord | undefined,
		cwd: string | undefined,
		label: string,
	): EffectiveConfigRecord | undefined {
		try {
			return mergeEffective({
				global: this.readLayer("global", "global"),
				workspace: cwd === undefined ? undefined : this.readLayer("workspace", workspaceKey(cwd)),
				session,
				getPlan: (id) => this.deps.store.getPlan(id),
			});
		}
		catch (error) {
			this.deps.logger.warn(`[prompt-scope] 合并 ${label} 配置失败：${errorMessage(error)}`);
			return undefined;
		}
	}

	/** 按一条会话层自身配置合并出生效值（迁移用）。 */
	private mergedForLayer(layer: LayerRecord): EffectiveConfigRecord | undefined {
		return this.mergeLayers(layer, layer.cwd, `历史会话层 ${layer.key}`);
	}

	/**
	 * 为未运行的会话写入带快照的会话层。
	 *
	 * 走这里而不是让调用方直接 `store.setLayer`，是为了守住「会话层必带快照」：
	 * 层一旦落盘，装配就只读快照，没有快照的会话层会被当成「待物化」，
	 * 下次补绑时按当时的上层配置补齐——那可能已经不是用户保存时的值了。
	 *
	 * @param sessionId - 目标会话。
	 * @param planId - 能力方案绑定。
	 * @param promptId - 人设档案绑定；null＝不指定、跟随上层。
	 * @param overrides - 逐字段覆盖。
	 * @param cwd - 会话目录；参与工作区层查找。
	 * @returns 写入的会话层。
	 */
	setSessionLayerOffline(
		sessionId: string,
		planId: string | null,
		promptId: string | null,
		overrides: OverridesRecord,
		cwd: string | undefined,
	): LayerRecord {
		const existing = this.readLayer("session", sessionId);
		const nextOverrides = preserveProjectMcp(existing, planId, overrides);
		const draft: LayerRecord = {
			scope: "session",
			key: sessionId,
			planId,
			promptId,
			...(cwd !== undefined ? { cwd } : existing?.cwd !== undefined ? { cwd: existing.cwd } : {}),
			overrides: nextOverrides,
			updatedAt: existing?.updatedAt ?? nowIso(),
		};
		// 按三层实时合并：会话层未绑定方案时继承上层（`planId=null` 不阻断），
		// 保存后的快照因此与实时装配一致。
		const config = this.mergedForLayer(draft);
		return this.deps.store.setLayer({
			scope: "session",
			key: sessionId,
			planId,
			promptId,
			...(draft.cwd !== undefined ? { cwd: draft.cwd } : {}),
			overrides: nextOverrides,
			...(config !== undefined ? { snapshot: snapshotOf(config) } : {}),
			derived: planId !== null && Object.keys(overrides).length > 0,
		});
	}

	/** 会话配置变化后刷新该会话的派生注册；未接管时无事可做（配置等接管时生效）。 */
	refreshSession(sessionId: string): void {
		for (const binding of this.bindings.values()) {
			if (!binding.ready || String(binding.agent.id) !== sessionId) continue;
			binding.refresh();
			this.syncProjectMcp(binding.agent);
			return;
		}
	}

	/**
	 * 让已挂载的项目 MCP 跟随工作区/会话层状态。
	 *
	 * 冻结会话不在此列：它的启动与连接状态在冻结时已写回会话层，接管时按那份状态恢复。
	 */
	private syncProjectMcp(agent: Agent): void {
		this.projectMcp.sync(agent);
	}

	/**
	 * 带 Agent 的 server 判定：已挂载的项目 server 恒可用，宿主 MCP 看能力方案名单。
	 *
	 * 项目 server 的启动/连接在挂载前已由 {@link ProjectMcpRuntime} 裁决；能走到这里的
	 * 项目工具都是已挂载的，不能再被能力方案的 `mcp` 名单二次过滤。
	 */
	isServerEnabledForAgent(agent: Agent, config: EffectiveConfigRecord, server: string): boolean {
		if (this.projectMcp.isProjectServer(agent, server)) return true;
		return isMcpServerEnabled(config.mcp, server);
	}

	/**
	 * 带 Agent 的工具判定：项目 server 的工具按项目级名单，其余沿用现有规则。
	 */
	isToolEnabledForAgent(
		agent: Agent,
		config: EffectiveConfigRecord,
		publicName: string,
		disabledPluginToolSources: readonly string[] = [],
	): boolean {
		const parsed = SessionRuntime.parseMcpToolName(publicName);
		if (parsed !== undefined) {
			if (this.projectMcp.isProjectServer(agent, parsed.server)) {
				return true;
			}
			return isMcpToolEnabled(config.mcp, parsed.server, parsed.raw);
		}
		const group = pluginToolGroupOf(publicName);
		if (group === undefined) return true;
		if (disabledPluginToolSources.includes(group)) return false;
		return isPluginToolEnabled(config.pluginTools, group, publicName);
	}

	/**
	 * 让浏览器端丢弃该会话缓存的技能目录。
	 *
	 * `/` 技能菜单按会话缓存 `skills/list`，Host 侧失效不会自动通知浏览器。
	 * 保存或恢复会话能力后调用；见 {@link invalidateClientSkillCatalog}。
	 */
	notifyClientSkillCatalog(sessionId: string, planId: string | null): void {
		invalidateClientSkillCatalog(this.deps.ctx, sessionId, planId, this.deps.logger);
	}

	/**
	 * 当前生效的技能来源：部署配置 + 用户设置。
	 *
	 * 每次读取 `settings.json`，保存后无需等待缓存过期；文件损坏时 store 返回 null，
	 * 自动回退部署配置。
	 */
	skillSources(): ReturnType<typeof mergeSkillSources> {
		let stored = null;
		try {
			stored = this.deps.store.getSkillSettings();
		}
		catch (error) {
			this.deps.logger.warn(`[prompt-scope] 读取技能来源设置失败：${errorMessage(error)}`);
		}
		return mergeSkillSources(this.deps.config, stored);
	}

	/**
	 * 全局排除的插件工具组（`settings.json` 的 `disabledPluginToolSources`）。
	 *
	 * 与 {@link skillSources} 不同：这个名单在工具调用的热路径上被读取，必须缓存。
	 * 设置保存后 `refreshAllSkillCatalogs()` 会让缓存失效。
	 */
	disabledPluginToolSources(): readonly string[] {
		if (this.pluginToolSourceCache !== undefined) return this.pluginToolSourceCache;
		let sources: string[] = [];
		try {
			sources = [...(this.deps.store.getSkillSettings()?.disabledPluginToolSources ?? [])];
		}
		catch (error) {
			this.deps.logger.warn(`[prompt-scope] 读取插件工具排除名单失败：${errorMessage(error)}`);
		}
		this.pluginToolSourceCache = sources;
		return sources;
	}

	/**
	 * 配置变化后刷新全部派生注册。
	 *
	 * 用于技能来源设置变化，以及能力方案 / 作用域层 / 人设档案的写入：这些都会改变
	 * 运行中会话的生效配置（未冻结会话实时合并），必须重算段注册、技能 mask 与 MCP restrict。
	 * 同时清 OpenAI 扫描缓存，并通知浏览器端丢弃 `/` 菜单缓存。
	 */
	refreshAllSkillCatalogs(): void {
		resetSkillCache();
		this.pluginToolSourceCache = undefined;
		for (const binding of this.bindings.values()) {
			if (!binding.ready) continue;
			binding.refresh();
			const agent = binding.agent;
			this.syncProjectMcp(agent);
			this.notifyClientSkillCatalog(String(agent.id), this.effective(agent).config.sources.planId);
		}
	}

	/**
	 * 停止并回收全部绑定。
	 *
	 * 单条回收失败不能阻断其余：否则剩余作用域与注册会在进程内残留。
	 * 无论成败都要清空索引，并等待 `detach` 留下的在途回收结束。
	 */
	async dispose(): Promise<void> {
		const agents = [...this.bindings.keys()];
		const scopes = [...this.bindings.values()].map((binding) => binding.scope);
		this.bindings.clear();
		this.effectiveOverrides.clear();
		const results = await Promise.allSettled([
			...agents.map((agent) => this.projectMcp.disposeAgent(agent)),
			...scopes.map(async (scope) => scope.dispose()),
			...this.recycling,
		]);
		for (const result of results) {
			if (result.status === "rejected") {
				this.deps.logger.warn(`[prompt-scope] 插件卸载时回收会话作用域失败：${errorMessage(result.reason)}`);
			}
		}
		this.recycling.clear();
	}

	/** 插件级上下文（服务访问入口）。 */
	context(): Context {
		return this.deps.ctx;
	}

	/** 运行时捕获的工具归属；未安装捕获时 undefined。 */
	toolProvenance(): RuntimeToolProvenance | undefined {
		return this.deps.toolProvenance;
	}

	// ---------------------------------------------------------------------
	// 活性：唯一真相是宿主 AgentRegistry。这里不读 bindings。
	// ---------------------------------------------------------------------

	/** 全部存活 Agent（进程内还有运行体的会话），按注册顺序。 */
	liveAgents(): Agent[] {
		const registry = this.deps.ctx.get("agents") as AgentRegistryLike | undefined;
		return registry === undefined ? [] : registry.list();
	}

	/** 按会话 id 取存活的 Agent；不存在表示该对话已不在运行。 */
	liveAgentOf(sessionId: string): Agent | undefined {
		return this.liveAgents().find((agent) => String(agent.id) === sessionId);
	}

	// ---------------------------------------------------------------------
	// 会话存在性对账：判定孤儿会话层，与 Agent 活性无关。
	// ---------------------------------------------------------------------

	/**
	 * 当前仍存在的会话清单。
	 *
	 * 会话层按 sessionId 落盘，但插件只感知 Agent 生命周期；会话被外部删除后层会留下。
	 * 这里读取宿主会话清单（`sessionQuery` 优先、存档目录兜底）用于识别这些无主层。
	 *
	 * @param force - 跳过缓存；清理前强制重算，避免用过期清单误删。
	 * @returns `known:false` 表示无法确认，调用方不得标记或清理。
	 */
	async sessionPresence(force = false): Promise<SessionPresence> {
		const now = Date.now();
		if (!force && this.presenceCache !== undefined && now - this.presenceCache.at < SESSION_PRESENCE_TTL_MS) {
			return this.presenceCache.presence;
		}
		const presence = await resolveSessionPresence({
			ctx: this.deps.ctx,
			home: resolveDshHome(),
			dataDir: this.deps.dataDir,
			warn: (message) => this.deps.logger.warn(message),
		});
		this.presenceCache = { at: now, presence };
		return presence;
	}

	/** 使会话清单缓存失效（清理后调用，下一次读取重新对账）。 */
	invalidateSessionPresence(): void {
		this.presenceCache = undefined;
	}

	// ---------------------------------------------------------------------
	// 接管：本插件是否已为该 Agent 装上会话级覆盖。接管者必然存活。
	// ---------------------------------------------------------------------

	/** 该 Agent 是否已被本插件接管（装配已成功）。 */
	isBound(agent: Agent): boolean {
		return this.bindings.get(agent)?.ready === true;
	}

	/** 已接管的会话 id 列表。 */
	boundSessionIds(): string[] {
		return [...this.bindings.values()]
			.filter((binding) => binding.ready)
			.map((binding) => String(binding.agent.id));
	}

	/** 会话 cwd；拿不到运行时目录时退回会话创建目录，最后退回进程 cwd。 */
	cwdOf(agent: Agent): string {
		const workingDirectory = this.deps.ctx.get("workingDirectory") as WorkingDirectoryService | undefined;
		if (workingDirectory !== undefined) {
			try {
				return workingDirectory.get(agent.session);
			}
			catch {
				/* 尚未记录目录时退回会话 header。 */
			}
		}
		return agent.session.header.cwd ?? process.cwd();
	}

	/** 合并出会话生效配置。 */
	effective(agent: Agent): EffectiveContext {
		return this.effectiveWith(agent);
	}

	/**
	 * 保存前预览：按草稿重算配置，不写会话层。
	 *
	 * 用原始 Agent 的字段装配（cwd、provider/模型变量都不变），但在装配期临时把
	 * 「读取会话配置」指向草稿结果；水落线过滤与技能 mask 也跟着读草稿，
	 * 同时重算三段定制位的注册状态（注册与否也属于「装配期读到的配置」），
	 * 因此预览所见即保存后所得。调用结束（含异常）立即恢复。
	 */
	async withDraftConfig<T>(agent: Agent, planId: string | undefined, promptId: string | null | undefined, overrides: OverridesRecord | undefined, run: () => Promise<T>): Promise<T> {
		const cwd = this.cwdOf(agent);
		const saved = this.readLayer("session", String(agent.id));
		// 冻结后配置不可改，「保存后」已经不存在：预览直接按真实装配跑（快照），忽略草稿。
		if (saved?.frozenAt !== undefined && saved.snapshot !== undefined) return run();
		// 草稿里的 overrides 是「保存后会提交的整份覆盖」（含已有覆盖 + 未保存改动），
		// 直接替换会话层；planId 空串表示不绑定，等价于 session.set 的 null。
		const draftPlanId = planId === undefined ? (saved?.planId ?? null) : (planId === "" ? null : planId);
		// 人设档案与能力方案独立选择：未提供时沿用已保存的会话层绑定。
		const draftPromptId = promptId === undefined ? (saved?.promptId ?? null) : promptId;
		const draftOverrides = overrides ?? saved?.overrides ?? {};
		const sessionLayer: LayerRecord = {
			scope: "session",
			key: String(agent.id),
			planId: draftPlanId,
			promptId: draftPromptId,
			overrides: draftOverrides,
			cwd,
			updatedAt: saved?.updatedAt ?? "",
		};
		// 与保存路径同一条合并规则：未冻结时按三层实时合并（会话层 planId 为 null 时
		// 继承工作区/全局方案），草稿只提供覆盖项。
		const config = mergeEffective({
			global: this.readLayer("global", "global"),
			workspace: this.readLayer("workspace", workspaceKey(cwd)),
			session: sessionLayer,
			getPlan: (id) => {
				try {
					return this.deps.store.getPlan(id);
				}
				catch {
					return undefined;
				}
			},
		});
		const preview: EffectiveContext = {
			config,
			prompt: config.promptId === null ? undefined : this.promptById(config.promptId),
			cwd,
		};
		const stack = this.effectiveOverrides.get(agent) ?? [];
		stack.push(preview);
		this.effectiveOverrides.set(agent, stack);
		// 三段定制位「是否注册」由生效配置决定，而注册状态本身是闭包里的开关：
		// 只换配置不会重算它。草稿里新启用的 prefix/suffix（action=custom）或
		// profile（enabled=true）若不重新同步，装配结果里就只有宿主自带的空段
		// （`deployment:persona-suffix` 字数 0），预览与保存后所得不一致。
		// 因此装配前按草稿同步一次，结束后再按已保存配置恢复一次。
		const binding = this.bindings.get(agent);
		const resync = (): void => {
			try {
				binding?.syncSections();
			}
			catch (error) {
				this.deps.logger.warn(`[prompt-scope] 预览期同步提示词段失败（${String(agent.id)}）：${errorMessage(error)}`);
			}
		};
		resync();
		try {
			return await run();
		}
		finally {
			stack.pop();
			if (stack.length === 0) this.effectiveOverrides.delete(agent);
			resync();
		}
	}

	/** 合并会话生效配置；`withDraftConfig` 期间返回栈顶草稿覆盖值。 */
	private effectiveWith(agent: Agent): EffectiveContext {
		const draft = this.effectiveOverrides.get(agent)?.at(-1);
		if (draft !== undefined) return draft;
		const cwd = this.cwdOf(agent);
		const sessionLayer = this.readLayer("session", String(agent.id));
		// 配置在「用户发出第一条消息」时定型：冻结前每次装配都实时合并三层，
		// 冻结后才只读物化快照。建档时写下的快照只是占位与历史迁移的降级依据，
		// 不能让「先打开会话、后配方案」的会话定型在方案配置之前。
		if (sessionLayer?.frozenAt !== undefined && sessionLayer.snapshot !== undefined) {
			const config = snapshotToEffective(sessionLayer);
			const prompt = config.promptId === null ? undefined : this.promptById(config.promptId);
			return { config, prompt, cwd };
		}
		const config = mergeEffective({
			global: this.readLayer("global", "global"),
			workspace: this.readLayer("workspace", workspaceKey(cwd)),
			session: sessionLayer,
			getPlan: (id) => {
				try {
					return this.deps.store.getPlan(id);
				}
				catch {
					return undefined;
				}
			},
		});
		const prompt = config.promptId === null ? undefined : this.promptById(config.promptId);
		return { config, prompt, cwd };
	}

	// ---------------------------------------------------------------------
	// 会话层建档与快照
	// ---------------------------------------------------------------------

	/**
	 * 读取一层；不存在或读取失败都返回 undefined。
	 *
	 * 配置是「尽量给出结果」的查询：单层读不到时退化为不参与合并，由调用方继续，
	 * 而不是让整个装配失败。
	 */
	private readLayer(scope: "global" | "workspace" | "session", key: string): LayerRecord | undefined {
		try {
			return this.deps.store.getLayer(scope, key) ?? undefined;
		}
		catch (error) {
			this.deps.logger.warn(`[prompt-scope] 读取 ${scope} 层失败（${key}）：${errorMessage(error)}`);
			return undefined;
		}
	}

	/**
	 * 读取会话层；不存在返回 undefined。
	 */
	private sessionLayerOf(agent: Agent): LayerRecord | undefined {
		return this.readLayer("session", String(agent.id));
	}

	/**
	 * 建档：为会话写一份已物化的会话层。
	 *
	 * 接管成功后立即调用，即使未绑定任何能力方案也建档——空配置是合法配置，
	 * 它代表「全部技能与 MCP 启用、不追加提示词」。这样每个被接管的会话都有
	 * 对应文件，界面不必再用「未保存配置」这类补丁解释状态。
	 *
	 * @param planId - 建档时绑定的能力方案；用于溯源，不参与后续装配。
	 * @param derived - 是否在方案基础上做过调整。
	 * @returns 写入的会话层；失败时返回 undefined（已记日志，不影响接管）。
	 */
	private materialize(agent: Agent, planId: string | null, derived: boolean): LayerRecord | undefined {
		const config = this.mergedFor(agent);
		if (config === undefined) return undefined;
		try {
			return this.deps.store.setLayer({
				scope: "session",
				key: String(agent.id),
				planId,
				promptId: null,
				cwd: this.cwdOf(agent),
				overrides: {},
				snapshot: snapshotOf(config),
				derived,
			});
		}
		catch (error) {
			this.deps.logger.warn(`[prompt-scope] 为会话 ${String(agent.id)} 建档失败：${errorMessage(error)}`);
			return undefined;
		}
	}

	/**
	 * 重算并覆盖会话层快照。
	 *
	 * 任何一次配置变更都要调用：快照是「当前生效配置」的唯一权威副本，
	 * 改了配置却不刷新快照，装配仍读旧值，用户的操作等于没生效。
	 *
	 * @param agent - 目标会话；会话层不存在时不动（建档由 {@link materialize} 负责）。
	 * @param planId - 变更后的方案绑定。
	 * @param derived - 是否在方案基础上做过调整。
	 */
	refreshSnapshot(agent: Agent, planId: string | null, derived: boolean): void {
		const existing = this.sessionLayerOf(agent);
		if (existing === undefined) return;
		if (existing.frozenAt !== undefined) return;
		// 按三层实时合并（未冻结，配置未定型）：覆盖项叠在继承来的方案上。
		const config = this.mergedFor(agent, { planId, promptId: existing.promptId ?? null, overrides: existing.overrides });
		if (config === undefined) return;
		try {
			this.deps.store.setLayer({
				scope: "session",
				key: String(agent.id),
				planId,
				promptId: existing.promptId ?? null,
				cwd: this.cwdOf(agent),
				overrides: existing.overrides,
				snapshot: snapshotOf(config),
				derived,
			}, { allowMissingPlan: true });
		}
		catch (error) {
			this.deps.logger.warn(`[prompt-scope] 重算会话 ${String(agent.id)} 快照失败：${errorMessage(error)}`);
		}
	}

	/**
	 * 按给定的会话层配置合并出生效值（建档与重算快照用）。
	 *
	 * 与 {@link effectiveWith} 的区别：这里不接受草稿栈，也不读已有快照，
	 * 只回答「若按这组会话层配置，合并结果是什么」。
	 *
	 * @param sessionOverride - 覆盖会话层的 `planId` / `overrides`；省略则用已保存的会话层。
	 */
	private mergedFor(
		agent: Agent,
		sessionOverride?: { planId: string | null; promptId: string | null; overrides: OverridesRecord },
	): EffectiveConfigRecord | undefined {
		const cwd = this.cwdOf(agent);
		const existing = this.sessionLayerOf(agent);
		const sessionLayer: LayerRecord | undefined = sessionOverride === undefined
			? existing
			: {
				scope: "session",
				key: String(agent.id),
				planId: sessionOverride.planId,
				promptId: sessionOverride.promptId,
				cwd,
				overrides: sessionOverride.overrides,
				updatedAt: existing?.updatedAt ?? nowIso(),
			};
		return this.mergeLayers(sessionLayer, cwd, `会话 ${String(agent.id)}`);
	}

	/**
	 * 判断会话是否已冻结（用户在会话中发出过第一条消息）。
	 */
	isFrozen(sessionId: string): boolean {
		try {
			return this.deps.store.getLayer("session", sessionId)?.frozenAt !== undefined;
		}
		catch (error) {
			this.deps.logger.warn(`[prompt-scope] 读取会话冻结状态失败（${sessionId}）：${errorMessage(error)}`);
			return false;
		}
	}

	/**
	 * 会话历史里是否已有用户消息。
	 *
	 * 这是「会话是否已开始」的唯一判据：用户没发过消息就不会有任何一轮推理，
	 * 也不会有系统消息，因此不需要额外的边界条件。
	 *
	 * `agent/pre-step` 只在产生新消息时触发，无法覆盖「插件上线前就已经聊过很多轮」的
	 * 历史会话；接管时用本方法补齐，这些会话第一次打开就是锁定的。
	 *
	 * @param agent - 目标会话。
	 * @returns 是否已开始对话。读取失败按「未开始」处理，避免误锁用户尚未使用的会话。
	 */
	private hasUserMessage(agent: Agent): boolean {
		try {
			const session = agent.session as unknown as {
				snapshotEvents?: () => readonly { type?: unknown }[];
			};
			const events = session.snapshotEvents?.();
			if (events === undefined) return false;
			return events.some((event) => event.type === "user/message");
		}
		catch (error) {
			this.deps.logger.warn(`[prompt-scope] 读取会话 ${String(agent.id)} 历史失败：${errorMessage(error)}`);
			return false;
		}
	}

	/**
	 * 若会话历史里已有用户消息，立即冻结。
	 *
	 * 与 `agent/pre-step` 的分工：`pre-step` 负责新增会话的首次发言（首次见到消息就锁），
	 * 本方法负责接管瞬间的补判——历史会话在插件上线前就聊过很多轮，`pre-step` 不会
	 * 为那些既成事实再跑一次，只能在这里比对历史。
	 *
	 * @param agent - 目标会话。
	 * @returns 是否因此变成冻结态。
	 */
	freezeIfStarted(agent: Agent): boolean {
		if (this.isFrozen(String(agent.id))) return false;
		// 建档必须先于冻结：冻结要保留快照，无层可冻结时先补建一份。
		this.ensureSessionLayer(agent);
		if (!this.hasUserMessage(agent)) return false;
		return this.freeze(agent);
	}

	/**
	 * 冻结会话配置。
	 *
	 * 由 `agent/pre-step` 首次见到用户消息时调用。写入后不可撤销，
	 * 此后该会话的配置变更一律被拒绝。
	 *
	 * @returns 是否发生了状态变化（已是冻结态返回 false）。
	 */
	freeze(agent: Agent): boolean {
		const sessionId = String(agent.id);
		const existing = this.sessionLayerOf(agent);
		if (existing === undefined) {
			// 极少数情况：接管时未建档成功，冻结时补建一份再冻结。
			const created = this.materialize(agent, null, false);
			if (created === undefined) return false;
			return this.freeze(agent);
		}
		if (existing.frozenAt !== undefined) return false;
		// 冻结即定型：用当前实时合并结果物化快照，而不是沿用建档时的旧值。
		// 「先打开会话、后配方案」的会话必须在这里拿到最新配置，否则会带着空快照定型。
		const config = this.mergedFor(agent);
		// 项目 MCP 的状态也要一起定型：重启后按这份状态恢复，不再跟随工作区变化。
		const overrides = { ...existing.overrides };
		const projectState = this.projectMcp.freezeState(agent);
		if (projectState !== undefined) overrides.projectMcp = projectState;
		try {
			this.deps.store.setLayer({
				scope: "session",
				key: sessionId,
				planId: existing.planId,
				promptId: existing.promptId ?? null,
				cwd: this.cwdOf(agent),
				overrides,
				...(config !== undefined
					? { snapshot: snapshotOf(config) }
					: existing.snapshot !== undefined ? { snapshot: existing.snapshot } : {}),
				...(existing.derived !== undefined ? { derived: existing.derived } : {}),
				frozenAt: nowIso(),
			}, { allowMissingPlan: true });
			return true;
		}
		catch (error) {
			this.deps.logger.warn(`[prompt-scope] 冻结会话 ${sessionId} 失败：${errorMessage(error)}`);
			return false;
		}
	}

	/** 按 id 取未删除的人设档案。 */
	promptById(id: string): PromptRecord | undefined {
		try {
			const prompt = this.deps.store.getPrompt(id);
			return prompt?.deletedAt === undefined ? prompt : undefined;
		}
		catch {
			return undefined;
		}
	}

	/**
	 * 渲染会话的三个定制位（模板变量已替换）。
	 *
	 * profile 段还会追加会话级临时文本 `promptAppend`；该值随会话快照定型，开始对话后不再变。
	 * 若档案没有 placement（ migration 前的极端情况），退回 append 行为：
	 * 正文放 profile。
	 */
	renderSegments(agent: Agent, effective?: EffectiveContext): RenderedPlacement {
		const context = effective ?? this.effective(agent);
		const vars = this.templateVars(agent, context.cwd);
		const placement = context.prompt?.placement;
		if (placement === undefined) {
			const body = context.prompt === undefined ? "" : renderTemplate(context.prompt.body, vars);
			const append = renderTemplate(context.config.promptAppend, vars).trim();
			return {
				prefix: undefined,
				profile: [body, append].filter((part) => part.trim() !== "").join("\n\n").trim() || undefined,
				suffix: undefined,
			};
		}
		const render = (body: string): string => renderTemplate(body, vars);
		const append = render(context.config.promptAppend).trim();
		const prefix = placement.prefix.action === "keep" ? undefined
			: placement.prefix.action === "remove" ? "" : render(placement.prefix.body);
		let profile = placement.profile.enabled ? render(placement.profile.body) : undefined;
		if (profile !== undefined && append !== "") profile = [profile, append].filter((p) => p.trim() !== "").join("\n\n").trim();
		else if (profile === undefined && append !== "") profile = append;
		const suffix = placement.suffix.action === "keep" ? undefined
			: placement.suffix.action === "remove" ? "" : render(placement.suffix.body);
		return { prefix, profile, suffix };
	}

	/** 兼容旧调用：返回 profile 段文本。 */
	promptText(agent: Agent, effective?: EffectiveContext): string {
		return this.renderSegments(agent, effective).profile ?? "";
	}

	/** 模板变量。 */
	templateVars(agent: Agent, cwd: string): TemplateVars {
		const options = (agent as unknown as { options?: { provider?: string; model?: string } }).options ?? {};
		// 会话可以选择不同于默认路由的模型（model/selection）；options 只是回退。
		const current = typeof agent.model?.current === "function" ? agent.model.current() : undefined;
		return {
			cwd,
			model: current?.model ?? options.model ?? "",
			provider: current?.provider ?? options.provider ?? "",
			session: String(agent.id),
			workspace: cwd,
			date: new Date().toISOString().slice(0, 10),
		};
	}

	/** 判断一个 MCP server 在当前配置下是否启用。 */
	isServerEnabled(config: EffectiveConfigRecord, server: string): boolean {
		return isMcpServerEnabled(config.mcp, server);
	}

	/** 从 public 工具名解析 server 与原始工具名。 */
	static parseMcpToolName(publicName: string): { server: string; raw: string } | undefined {
		if (!publicName.startsWith(MCP_TOOL_PREFIX)) return undefined;
		const rest = publicName.slice(MCP_TOOL_PREFIX.length);
		const separator = rest.indexOf("__");
		if (separator <= 0) return undefined;
		return { server: rest.slice(0, separator), raw: rest.slice(separator + 2) };
	}

	/**
	 * 判断 public 工具名当前是否启用。
	 *
	 * 两类工具分属两个子域：`mcp__<server>__<tool>` 按 `config.mcp` 判定；
	 * 插件工具按 `config.pluginTools` 的组判定。全局排除的插件工具组优先于会话配置。
	 *
	 * @param config - 生效配置。
	 * @param publicName - 宿主工具名。
	 * @param disabledPluginToolSources - 全局排除的插件工具组（缺省视为未排除）。
	 */
	static isToolEnabled(
		config: EffectiveConfigRecord,
		publicName: string,
		disabledPluginToolSources: readonly string[] = [],
	): boolean {
		const parsed = SessionRuntime.parseMcpToolName(publicName);
		if (parsed !== undefined) return isMcpToolEnabled(config.mcp, parsed.server, parsed.raw);
		const group = pluginToolGroupOf(publicName);
		if (group === undefined) return true;
		if (disabledPluginToolSources.includes(group)) return false;
		return isPluginToolEnabled(config.pluginTools, group, publicName);
	}

	/** 被禁用工具的拒绝原因；未禁用返回 undefined。 */
	deniedToolReason(publicName: string, agent: Agent): string | undefined {
		const { config } = this.effective(agent);
		const parsed = SessionRuntime.parseMcpToolName(publicName);
		if (parsed !== undefined) {
			if (this.isToolEnabledForAgent(agent, config, publicName)) return undefined;
			return `[prompt-scope] 本会话已禁用 MCP 工具 ${publicName}（server：${parsed.server}）；如需使用请在会话能力面板中启用。`;
		}
		const excluded = this.disabledPluginToolSources();
		const group = pluginToolGroupOf(publicName);
		if (group === undefined || this.isToolEnabledForAgent(agent, config, publicName, excluded)) return undefined;
		if (excluded.includes(group)) {
			return `[prompt-scope] 插件工具组 ${group} 已在「MCP → 插件工具」中被排除；如需使用请取消排除。`;
		}
		return `[prompt-scope] 本会话已禁用插件工具 ${publicName}（组：${group}）；如需使用请在会话能力面板中启用。`;
	}

	/**
	 * AGENTS.md 等指令文件的候选清单，复用宿主的发现逻辑。
	 *
	 * 不自己重写扫描：宿主的 `discoverBaselineInstructionFiles` 已经实现了
	 * user-global 两条根 + 项目根到 cwd 的逐层候选（含 `.local` 覆盖名），
	 * 这里只是拿它的结果给面板展示与会话级禁用用。
	 *
	 * @param agent - 目标会话。
	 * @param signal - 取消信号。
	 * @returns 指令文件清单；宿主包不可用时返回空数组。
	 */
	async agentsFiles(agent: Agent, signal?: AbortSignal): Promise<{ displayPath: string; absolutePath: string }[]> {
		const hosted = await this.hostedAgentsFiles(agent, signal);
		return [...hosted, ...this.extraAgentsFiles(hosted)];
	}

	/**
	 * 宿主自己发现的指令文件（user-global 两条根 + 仓库根到 cwd 逐层）。
	 *
	 * @param agent - 目标会话。
	 * @param signal - 取消信号。
	 * @returns 宿主清单；宿主包不可用时返回空数组。
	 */
	private async hostedAgentsFiles(agent: Agent, signal?: AbortSignal): Promise<{ displayPath: string; absolutePath: string }[]> {
		return this.hostedAgentsFilesAt(this.cwdOf(agent), signal);
	}

	/**
	 * 指定 cwd 的宿主指令文件（user-global 两条根 + 仓库根到 cwd 逐层）。
	 *
	 * 与 {@link hostedAgentsFiles} 共用同一套发现；无会话的层预演直接按工作区 cwd 调用。
	 *
	 * @param cwd - 工作区目录。
	 * @param signal - 取消信号。
	 */
	private async hostedAgentsFilesAt(cwd: string, signal?: AbortSignal): Promise<{ displayPath: string; absolutePath: string }[]> {
		const files: { displayPath: string; absolutePath: string }[] = [];
		try {
			const mod = await import("@deepseek-ai/dsh-agent-instructions");
			const discovered = await mod.discoverBaselineInstructionFiles({
				cwd,
				...(signal === undefined ? {} : { signal }),
			});
			for (const file of discovered) {
				files.push({ displayPath: file.displayPath, absolutePath: file.absolutePath });
			}
		}
		catch (error) {
			this.deps.logger.warn(`[prompt-scope] 读取 AGENTS.md 清单失败：${errorMessage(error)}`);
		}
		return files;
	}

	/**
	 * 追加目录下的候选路径全集（不递归，只取目录顶层的候选文件名）。
	 *
	 * 既用于发现当前存在的文件，也作为「受管路径」给历史里已下发过的文件发撤回
	 * ——后者要包含当前已不存在/被禁用的路径。
	 */
	private extraAgentsPaths(): string[] {
		const paths: string[] = [];
		for (const directory of this.skillSources().extraAgentsRoots) {
			for (const name of INSTRUCTION_FILE_NAMES) paths.push(join(directory, name));
		}
		return paths;
	}

	/**
	 * 用户追加目录里当前存在的指令文件。
	 *
	 * 宿主只认它自己的几个位置；这里的追加根是 DSH 读不到的部分，属于本插件的
	 * 增量能力。已出现在宿主清单里的文件跳过，避免同一份文件出现两次。
	 */
	private extraAgentsFiles(hosted: readonly { absolutePath: string }[]): { displayPath: string; absolutePath: string }[] {
		const seen = new Set(hosted.map((file) => file.absolutePath));
		const found: { displayPath: string; absolutePath: string }[] = [];
		for (const absolutePath of this.extraAgentsPaths()) {
			if (seen.has(absolutePath)) continue;
			try {
				if (!statSync(absolutePath).isFile()) continue;
			}
			catch {
				continue;
			}
			seen.add(absolutePath);
			found.push({ displayPath: absolutePath, absolutePath });
		}
		return found;
	}

	/**
	 * 指令文件在面板里的清单：带读取序号、来源标签与重复标记。
	 *
	 * 逐行给出它属于哪个读取序号（1 用户级 `$DSH_HOME`、2 `$DSH_AGENTS_HOME`、3 项目链、
	 * 5 本插件追加目录），并标出「与前面某一份内容/真实路径相同」的文件——它们不会单独下发。
	 * 判定与注入共用 `markInstructionDuplicates`，避免面板说一套、实际发另一套。
	 *
	 * @param agent - 目标会话。
	 * @returns 按读取顺序排列的指令文件。
	 */
	async agentsFileItems(agent: Agent): Promise<AgentsFileItem[]> {
		return this.fileItemsOf(
			await this.instructionEntries(agent, new Set(this.effective(agent).config.agentsMd.disabled)),
		);
	}

	/**
	 * 无会话的指令清单（工作区层预演）：按 cwd 解析宿主指令链与插件追加目录。
	 *
	 * 与 `agentsFileItems` 共用同一套发现、读取序号与去重标记；`disabled` 传该层合并后的
	 * 禁用名单（层预演里就是「跟随 / 覆盖」后的结果）。
	 *
	 * @param cwd - 工作区目录。
	 * @param disabled - 视为禁用的 displayPath 集合。
	 */
	async agentsFileItemsForCwd(cwd: string, disabled: readonly string[] = []): Promise<AgentsFileItem[]> {
		return this.fileItemsOf(await this.instructionEntriesAt(cwd, new Set(disabled)));
	}

	/** 指令条目 → 面板清单（读取序号、来源、合并标记）。 */
	private fileItemsOf(entries: readonly InstructionEntry[]): AgentsFileItem[] {
		const marks = markInstructionDuplicates(toDedupeInputs(entries));
		return entries.map((entry, index) => {
			const mark = marks[index];
			return {
				displayPath: entry.displayPath,
				absolutePath: entry.absolutePath,
				enabled: entry.enabled,
				step: entry.step,
				source: entry.source,
				...(entry.sourceExcluded ? { sourceExcluded: true } : {}),
				...(mark.group === undefined ? {} : { mergeLeader: mark.group }),
				...(mark.mergedWith.length === 0 ? {} : { mergedWith: [...mark.mergedWith] }),
			};
		});
	}

	/**
	 * 指令预览：按当前配置推算「会下发哪些指令消息」。
	 *
	 * 不等会话先发一次请求——与「预览提示词」同一口径：宿主发现哪些文件、我们补发哪些，
	 * 都按当下的目录与勾选算出来（含面板里未保存的禁用改动）。
	 *
	 * @param agent - 目标会话。
	 * @param disabledOverride - 草稿里的禁用名单；缺省用会话生效配置。
	 * @returns 预计下发的消息与文件清单。
	 */
	async previewInstructions(agent: Agent, disabledOverride?: readonly string[]): Promise<InstructionPreviewResult> {
		const disabled = new Set(disabledOverride ?? this.effective(agent).config.agentsMd.disabled);
		const entries = await this.instructionEntries(agent, disabled);
		const marks = markInstructionDuplicates(toDedupeInputs(entries));
		// 禁用、读不到、以及合并组里不下发的那几份都不进预览。
		const files = sendableEntries(entries, marks).map((entry): PreviewInstructionFile => ({
			displayPath: entry.displayPath,
			content: entry.content,
			step: entry.step,
		}));
		return previewInstructionMessages(files);
	}

	/**
	 * 无会话的指令预览（工作区层 / 全局层预演）：按 cwd 解析待下发的指令消息。
	 *
	 * 与 `previewInstructions` 共用同一套发现、去重与消息帧构造；`disabled` 传该层合并后的
	 * 禁用名单（层预演里就是「跟随 / 覆盖」后的结果）。
	 *
	 * @param cwd - 工作区目录（全局层用中性根 `$DSH_HOME`）。
	 * @param disabledOverride - 层合并后的禁用名单。
	 */
	async previewInstructionsForCwd(cwd: string, disabledOverride?: readonly string[]): Promise<InstructionPreviewResult> {
		const entries = await this.instructionEntriesAt(cwd, new Set(disabledOverride ?? []));
		const marks = markInstructionDuplicates(toDedupeInputs(entries));
		// 禁用、读不到、以及合并组里不下发的那几份都不进预览。
		const files = sendableEntries(entries, marks).map((entry): PreviewInstructionFile => ({
			displayPath: entry.displayPath,
			content: entry.content,
			step: entry.step,
		}));
		return previewInstructionMessages(files);
	}

	/**
	 * 指令文件的全部候选（宿主读取的位置 + 本插件追加目录）：面板清单、预览、注入共用。
	 *
	 * @param agent - 目标会话。
	 * @param disabled - 本次判定下视为禁用的 displayPath 集合（可以是草稿）。
	 */
	private async instructionEntries(
		agent: Agent,
		disabled: ReadonlySet<string>,
		disabledSources?: ReadonlySet<string>,
	): Promise<InstructionEntry[]> {
		return this.instructionEntriesAt(this.cwdOf(agent), disabled, disabledSources);
	}

	/**
	 * 指定 cwd 的指令文件全部候选（宿主读取的位置 + 本插件追加目录）。
	 *
	 * 无会话的层预演直接按工作区 cwd 调用；追加目录与 cwd 无关，仍按全局设置。
	 *
	 * @param cwd - 工作区目录。
	 * @param disabled - 本次判定下视为禁用的 displayPath 集合。
	 */
	private async instructionEntriesAt(
		cwd: string,
		disabled: ReadonlySet<string>,
		disabledSources?: ReadonlySet<string>,
	): Promise<InstructionEntry[]> {
		const hosted = await this.hostedAgentsFilesAt(cwd);
		const extra = this.extraAgentsFiles(hosted);
		const dshGlobal = join(resolveDshHome(), "AGENTS.md");
		const agentsGlobal = join(resolveAgentsHome(), "AGENTS.md");
		const excludedSources = disabledSources ?? new Set(this.skillSources().disabledInstructionSources);
		const entryOf = (file: { displayPath: string; absolutePath: string }, isExtra: boolean): InstructionEntry => {
			// 序号与「指令来源」页同一套：1 用户级 $DSH_HOME、2 $DSH_AGENTS_HOME、
			// 3 项目链（含 .local 覆盖层）、5 本插件追加目录。会话内动态补读（4）不在基线清单里。
			const step = isExtra
				? PLUGIN_STEP
				: (file.absolutePath === dshGlobal ? 1 : (file.absolutePath === agentsGlobal ? 2 : 3));
			const source = step === 1
				? "user-dsh"
				: (step === 2 ? "user-agents" : (step === 3 ? "project" : "plugin-extra"));
			const sourceExcluded = excludedSources.has(source);
			const enabled = !disabled.has(file.displayPath) && !sourceExcluded;
			return {
				displayPath: file.displayPath,
				absolutePath: file.absolutePath,
				realPath: realpathOf(file.absolutePath),
				step,
				source,
				sourceExcluded,
				enabled,
				extra: isExtra,
				content: enabled ? this.readInstructionSource(file.absolutePath) : undefined,
			};
		};
		return [
			...hosted.map((file) => entryOf(file, false)),
			...extra.map((file) => entryOf(file, true)),
		];
	}

	/**
	 * 读一份指令文件的正文；超过单文件上限或读不到时返回 undefined。
	 *
	 * @param absolutePath - 绝对路径。
	 */
	private readInstructionSource(absolutePath: string): string | undefined {
		let size: number;
		try {
			size = statSync(absolutePath).size;
		}
		catch {
			return undefined;
		}
		// 超长文件整体跳过（与宿主的单文件上限同量级），不截断半截指令。
		if (size > MAX_SOURCE_BYTES) {
			this.deps.logger.warn(`[prompt-scope] 指令文件超过 ${String(MAX_SOURCE_BYTES)} 字节，已跳过：${absolutePath}`);
			return undefined;
		}
		try {
			const content = readFileSync(absolutePath, "utf8");
			return content.trim() === "" ? undefined : content;
		}
		catch {
			return undefined;
		}
	}

	/**
	 * 会话历史里已下发的指令分段（宿主与本插件的都算），按路径折叠成当前生效内容。
	 *
	 * 注入去重靠它：同一份内容不会重复发送，内容变了发 `Updated instructions from:`，
	 * 文件被删/被禁用发 `Instructions removed:`。
	 *
	 * @param agent - 目标会话。
	 * @returns 路径 → 已下发内容（已 trim）；宿主不提供历史读取时 `undefined`。
	 */
	private instructionHistory(agent: Agent): Map<string, string> | undefined {
		const known = new Map<string, string>();
		const session = agent.session as unknown as {
			seq: number;
			eventAt?: (seq: number) => { type?: string; data?: unknown } | undefined;
		};
		const eventAt = session.eventAt;
		if (typeof eventAt !== "function") return undefined;
		for (let index = 0; index < session.seq; index += 1) {
			const event = eventAt.call(session, index);
			if (event?.type !== "user/message") continue;
			const data = event.data as { source?: { kind?: string }; content?: unknown } | undefined;
			if (data?.source?.kind !== "agent-instructions") continue;
			const text = messageText(data.content);
			if (text === undefined) continue;
			mergeInstructionSections(known, instructionSectionsFromText(text));
		}
		return known;
	}

	/**
	 * 把追加目录的指令文件下发成一条 `<system-reminder>` user 消息（与宿主同形态）。
	 *
	 * 宿主只读它自己的几条根，追加目录的内容必须由本插件补发；只在内容/文件集合
	 * 发生变化时发送，避免每步重复刷提示词。
	 *
	 * @param agent - 目标会话。
	 * @param decision - 宿主 `agent/pre-step` 的决策。
	 * @returns 追加了指令消息的决策；无需发送时原样返回。
	 */
	private async injectExtraInstructions(agent: Agent, decision: PreStepDecision): Promise<PreStepDecision> {
		if (decision.kind !== "enter") return decision;
		if (this.skillSources().extraAgentsRoots.length === 0) return decision;
		const disabled = new Set(this.effective(agent).config.agentsMd.disabled);
		// 宿主那几份也参与去重：追加目录里的同一份内容（软链或相同副本）不再重复下发。
		const entries = await this.instructionEntries(agent, disabled);
		const marks = markInstructionDuplicates(toDedupeInputs(entries));
		const desired = sendableEntries(entries, marks)
			.filter((entry) => entry.extra)
			.map((entry) => ({ path: entry.displayPath, content: entry.content }));
		const known = this.instructionHistory(agent);
		if (known === undefined && this.injectedWithoutHistory.has(agent)) return decision;
		const sections = planInstructionSections(desired, known ?? new Map(), this.extraAgentsPaths());
		const text = renderInstructionText(sections);
		if (text === undefined) return decision;
		if (known === undefined) this.injectedWithoutHistory.add(agent);
		const message = {
			id: randomUUID(),
			role: "user" as const,
			content: [{ type: "text" as const, text }],
			source: {
				kind: "agent-instructions" as const,
				form: "instructions" as const,
				changes: sections.map((section) => ({
					action: section.action,
					scope: dirname(section.displayPath),
					path: section.displayPath,
				})),
			},
		} as unknown as StepMessage;
		// 紧跟在宿主那条指令消息之后；没有则追加到本步消息末尾。
		const messages = [...decision.messages];
		let lastInstruction = -1;
		messages.forEach((item, index) => {
			if ((item as unknown as { source?: { kind?: string } }).source?.kind === "agent-instructions") lastInstruction = index;
		});
		messages.splice(lastInstruction < 0 ? messages.length : lastInstruction + 1, 0, message);
		return { ...decision, messages };
	}

	/**
	 * 宿主侧技能视图的作用域。
	 *
	 * 插件自己也在 `agent` 这个 key 上注册了 mask provider（见 `attach`），
	 * 直接把 `agent` 传给 `skills.snapshot()` 会读到自己 → 递归。
	 * 预设层是 agent scope 的父层（`bindScopeParent(agentKey, presetKey)`），
	 * 读父层即可覆盖 global + 预设的全集，且不含本插件。
	 */
	private hostSkillScope(agent: Agent): ScopeKey | undefined {
		const key = scopeOf(agent.ctx as unknown as Context);
		return key === undefined ? undefined : scopeParentOf(key);
	}

	/** 宿主 `ctx.tools` 的工具视图形状；`selectRoot` 在宿主类型里是私有的，只能在这里放宽。 */
	private get toolsView(): ToolsViewSource {
		return this.deps.ctx.tools as unknown as ToolsViewSource;
	}

	/**
	 * 会话面板用的工具视图：agent 实际能调用的工具。
	 *
	 * = 父 scope 视图 ∪ agent 自身 scope 视图。父视图覆盖 global + 预设层；agent 视图补上
	 * 只在 agent scope 可见的注册（Team 任务板、联网工具等按 Agent 注册的工具）与 PTC 根
	 * 在程序里绑定的工具。agent 视图会读到本插件自己的 restrict，但被隐藏的名字仍在父
	 * 视图里，所以并集不受影响——刷新 deny 名单用的是 {@link mcpToolNames}（只看父视图）。
	 *
	 * @param agent - 目标会话。
	 * @returns 工具定义列表（名字唯一）。
	 */
	mcpToolDefinitions(agent: Agent): readonly ToolDefinitionLike[] {
		const key = scopeOf(agent.ctx as unknown as Context);
		return unionToolViews([
			toolViewOf(this.toolsView, this.hostSkillScope(agent)),
			toolViewOf(this.toolsView, key),
		]);
	}

	/**
	 * agent 继承到的工具名（global + Agent 预设层的父 scope 视图，含 PTC 根的程序绑定）。
	 *
	 * 刷新 deny 名单只能用这个视图：插件自己的 agent scope key 就是 `agent` 对象，
	 * 传入它会读到本插件注册的工具 restrict——等于「用自己的上一版结果推断这一版」，
	 * 被禁工具会从视图里消失，恢复启用后反而算不出需要撤销的限制。
	 *
	 * @param agent - 目标会话。
	 * @returns 工具名列表；父 scope 不可解析时退回全局视图。
	 */
	mcpToolNames(agent: Agent): readonly string[] {
		return toolViewOf(this.toolsView, this.hostSkillScope(agent)).definitions.map((definition) => definition.name);
	}

	/**
	 * 会话是否运行在 PTC 根注册表下（模型只能直接调用 `run_code`）。
	 *
	 * @param agent - 目标会话。
	 * @returns 是否 PTC 根；读不到根注册表时按否处理。
	 */
	isPtcSession(agent: Agent): boolean {
		return toolViewOf(this.toolsView, scopeOf(agent.ctx as unknown as Context)).ptc;
	}

	/**
	 * 宿主上「所有」工具定义：全局 + 每个已声明预设的当前版本 + 存活 Agent 的 scope 链。
	 *
	 * 管理页与能力方案要列全集（否则核心工具只在会话里看得见、无法全局排除）；具体会话
	 * 用 {@link mcpToolDefinitions} 取所选预设的交集。预设可能尚未被任何会话挂载，
	 * `agentPresets.acquireScope(id)` 会给出该预设当前版本的 scope key（冷读租约，读完即释放）。
	 *
	 * 结果按名字去重并缓存一小段时间：枚举会挂载预设子树，频繁重扫没有意义。
	 *
	 * @returns 工具定义列表（名字唯一）。
	 */
	async allToolDefinitions(): Promise<readonly ToolDefinitionLike[]> {
		if (this.allToolsCache !== undefined && Date.now() - this.allToolsCache.at < ALL_TOOLS_TTL_MS) {
			return this.allToolsCache.items;
		}
		const byName = new Map<string, ToolDefinitionLike>();
		/** 单个视图读失败（名字有多份定义等）时跳过该视图，不影响其余视图。 */
		const collect = (scope?: ScopeKey): void => {
			try {
				for (const definition of toolViewOf(this.toolsView, scope).definitions) {
					if (!byName.has(definition.name)) byName.set(definition.name, definition);
				}
			}
			catch (error) {
				this.deps.logger.warn(`[prompt-scope] 读取工具视图失败：${errorMessage(error)}`);
			}
		};
		collect();
		for (const agent of this.liveAgents()) {
			for (const key of scopeChainOf(scopeOf(agent.ctx as unknown as Context))) collect(key);
		}
		// 预设服务不在本插件的依赖里：宿主没有该服务或版本较旧时，只取上面的视图。
		const presets = this.deps.ctx.get("agentPresets") as PresetRegistryLike | undefined;
		if (presets !== undefined && typeof presets.acquireScope === "function") {
			try {
				// 逐个预设冷读一次（租约读完即释放）；`list()` 不可用时至少读默认预设。
				const ids = typeof presets.list === "function"
					? (await presets.list()).map((preset) => preset.id)
					: [undefined];
				for (const id of ids) {
					// 单个预设激活失败（broken）不应中断其余预设的枚举。
					try {
						const lease = await presets.acquireScope(id);
						try {
							collect(lease.key);
						}
						finally {
							await releasePresetScope(lease);
						}
					}
					catch (error) {
						this.deps.logger.warn(`[prompt-scope] 读取预设 ${String(id)} 的工具视图失败：${errorMessage(error)}`);
					}
				}
			}
			catch (error) {
				this.deps.logger.warn(`[prompt-scope] 枚举预设工具视图失败：${errorMessage(error)}`);
			}
		}
		const items = [...byName.values()];
		this.allToolsCache = { at: Date.now(), items };
		return items;
	}

	/** 宿主可见的技能目录（global + Agent 预设层，不含本插件 mask）。 */
	async globalSkills(agent: Agent, cwd: string, signal?: AbortSignal): Promise<SkillSummary[]> {
		const scope = this.hostSkillScope(agent);
		const snapshot = await this.deps.ctx.skills.snapshot({
			cwd,
			...(scope === undefined ? {} : { scope }),
			...(signal !== undefined ? { signal } : {}),
		});
		return snapshot.skills;
	}

	/** 按宿主视图加载技能完整定义。 */
	async globalSkill(agent: Agent, name: string, cwd: string, signal?: AbortSignal): Promise<SkillDefinition | undefined> {
		const scope = this.hostSkillScope(agent);
		return this.deps.ctx.skills.get(name, {
			cwd,
			...(scope === undefined ? {} : { scope }),
			...(signal !== undefined ? { signal } : {}),
		});
	}

	/**
	 * 无活跃 Agent 时的宿主技能视图（预设 scope + global）。
	 *
	 * 预设层技能（预设内 `skill-filesystem` 的 `customSkillDirs`，如 `dsh-doc`）只挂在
	 * 预设 scope 上，没有 Agent 就无法通过 agent scope 解析。这里向预设注册表**临时租用**
	 * 默认预设的 scope 读一次快照，读完立即释放引用计数；宿主没有 `agentPresets` 服务、
	 * 或其版本不支持 `acquireScope()` 时退回只读 global 层。
	 *
	 * 只用于配置页等「尚未有会话」的浏览场景；会话内仍按该会话绑定的预设读取。
	 */
	async hostSkillsGlobalView(cwd: string, signal?: AbortSignal): Promise<SkillSummary[]> {
		const presets = this.deps.ctx.get("agentPresets") as PresetRegistryLike | undefined;
		if (presets === undefined || typeof presets.acquireScope !== "function") {
			return this.hostSkillsInScope(cwd, undefined, signal);
		}
		let lease: PresetScopeLease | undefined;
		try {
			lease = await presets.acquireScope();
			return await this.hostSkillsInScope(cwd, lease.key, signal);
		}
		catch (error) {
			if (signal?.aborted === true) throw error;
			this.deps.logger.warn(`[prompt-scope] 读取默认预设技能失败，回退全局视图：${errorMessage(error)}`);
			return this.hostSkillsInScope(cwd, undefined, signal);
		}
		finally {
			if (lease !== undefined) {
				try {
					await releasePresetScope(lease);
				}
				catch (error) {
					this.deps.logger.warn(`[prompt-scope] 释放默认预设 scope 失败：${errorMessage(error)}`);
				}
			}
		}
	}

	/** 在指定（可选）scope 下快照宿主技能；`scope` 缺省时只读 global 层。 */
	private async hostSkillsInScope(cwd: string, scope: ScopeKey | undefined, signal?: AbortSignal): Promise<SkillSummary[]> {
		const snapshot = await this.deps.ctx.skills.snapshot({
			cwd,
			...(scope === undefined ? {} : { scope }),
			...(signal !== undefined ? { signal } : {}),
		});
		return snapshot.skills;
	}

	/**
	 * 发现 DSH 未覆盖的补充技能：cwd 向上逐层的 `.agents/skills`，以及用户自定义根。
	 *
	 * DSH 已覆盖的根（`~/.agents/skills`、`$DSH_HOME/skills`、预设 customSkillDirs 等）
	 * 通过父 scope 读取，不在本方法里重复扫描。
	 */
	customSkills(cwd: string): DiscoveredSkill[] {
		const sources = this.skillSources();
		try {
			const skills = discoverOpenAiSkills({
				cwd,
				extraRoots: sources.extraRoots,
				installedRoot: join(this.deps.dataDir, "skills"),
			});
			if (sources.disabledSkillSources.length === 0) return skills;
			return skills.filter((skill) => !sources.disabledSkillSources.includes(skill.source));
		}
		catch (error) {
			this.deps.logger.warn(`[prompt-scope] 扫描补充技能目录失败：${errorMessage(error)}`);
			return [];
		}
	}

	/** 按名字取一条自定义技能定义。 */
	findCustomSkill(name: string, cwd: string): DiscoveredSkill | undefined {
		return this.customSkills(cwd).find((skill) => skill.name === name);
	}

	/** 把自定义技能转成完整定义。 */
	customDefinition(skill: DiscoveredSkill, masked: boolean): SkillDefinition {
		return {
			name: skill.name,
			description: skill.description,
			content: skill.content,
			path: skill.path,
			source: skill.source,
			provider: "prompt-scope:skills",
			resourceBase: { kind: "directory", path: skill.directory },
			invocation: masked
				? { modelInvocable: false, userInvocable: false }
				: { modelInvocable: skill.modelInvocable, userInvocable: skill.userInvocable },
			...(skill.whenToUse !== undefined ? { whenToUse: skill.whenToUse } : {}),
		};
	}

	/** 写入一条会话前选择记录（新建会话时按 cwd 消费）。 */
	prepareSelection(input: { cwd: string; planId: string | null; promptId?: string | null; overrides: PendingSelection["overrides"]; token: string }): PendingSelection {
		const record: PendingSelection = {
			token: input.token,
			cwd: input.cwd,
			planId: input.planId,
			promptId: input.promptId ?? null,
			overrides: input.overrides,
			createdAt: nowIso(),
		};
		this.pending.set(record.token, record);
		return record;
	}

	/** 列出尚未消费的会话前选择。 */
	pendingSelections(): PendingSelection[] {
		this.prunePending();
		return [...this.pending.values()];
	}

	/** 把一个 agent 的当前状态写入会话层（恢复默认时用 null 覆盖）。 */
	setSessionLayer(agent: Agent, planId: string | null, promptId: string | null, overrides: PendingSelection["overrides"]): LayerRecord {
		const existing = this.sessionLayerOf(agent);
		const nextOverrides = preserveProjectMcp(existing, planId, overrides);
		// 写层与物化快照属于同一次操作：快照按三层实时合并（未冻结的会话装配也走这条路径），
		// 因此「继承自工作区/全局方案 + 本会话覆盖」不会在保存时丢失。
		const config = this.mergedFor(agent, { planId, promptId, overrides: nextOverrides });
		// updatedAt 由存储层生成，调用方只提交可写字段。
		return this.deps.store.setLayer({
			scope: "session",
			key: String(agent.id),
			planId,
			promptId,
			cwd: this.cwdOf(agent),
			overrides: nextOverrides,
			...(config !== undefined ? { snapshot: snapshotOf(config) } : {}),
		});
	}

	/**
	/** 清理过期的 pending 记录。 */
	private prunePending(): void {
		const ttl = this.deps.config.pendingSelectionTtlMs;
		const deadline = Date.now() - ttl;
		for (const [token, record] of this.pending) {
			const created = Date.parse(record.createdAt);
			if (!Number.isFinite(created) || created < deadline) this.pending.delete(token);
		}
	}

	/**
	 * 是否为 DSH 的子 agent 会话（spawn / fork / team 成员）。
	 *
	 * `parentSession` 单独不可靠：普通 fork 也可能保留来源 id；`origin` 才是
	 * subagent 的分类标记（见 dsh-session `SessionHeader`）。
	 */
	private isSubagentSession(agent: Agent): boolean {
		const header = agent.session.header;
		return header.origin === "subagent" && header.parentSession !== undefined;
	}

	/**
	 * 会话是否源自父会话、可以继承父会话层。
	 *
	 * 子 agent、side、rewind 在 header 中带 `origin` + `parentSession`；普通 fork 的
	 * header 不带来源，但带 `isSeeded`，来源由 `ForkSourceTracker` 在数据创建时补上。
	 * 只有 fork 历史或明确派生类型才算继承，避免把仅有历史 `parentSession` 的普通会话
	 * 误当成子会话。
	 */
	private isInheritedSession(agent: Agent): boolean {
		const header = agent.session.header;
		if (header.parentSession === undefined) return false;
		return header.isSeeded
			|| header.origin === "subagent"
			|| header.origin === "side"
			|| header.origin === "rewind";
	}

	/**
	 * 取本次接管要继承的父会话 id。
	 *
	 * header 直接给出时以 header 为准（子 agent、side、rewind、历史普通 fork）；
	 * 普通 fork 的 header 没有来源，则消费运行时捕获的 `sessionData.create.parentSource`
	 * 记录（一次性）。普通新建会话没有可继承来源。
	 */
	private forkParentOf(agent: Agent): string | undefined {
		const header = agent.session.header;
		const key = String(agent.id);
		if (header.parentSession !== undefined && this.isInheritedSession(agent)) {
			this.forkSources.forget(key);
			return String(header.parentSession);
		}
		if (header.isSeeded) return this.forkSources.take(key);
		return undefined;
	}

	/**
	 * 派生会话（子 agent、side、rewind、普通 fork）继承父会话的会话层。
	 *
	 * DSH 的子 agent 与普通 fork 都是新 Session，本插件的 session 层按会话 id
	 * 隔离；不复制时父会话的能力方案、技能开关、MCP 名单和提示词都不会传给子会话。
	 * 父会话若本身也是派生会话，它创建时已经复制过自己的父层，所以这里只取直接父会话
	 * 的层即可覆盖整条链。子会话已有自己的层（用户改过或恢复过）时不覆盖。
	 */
	private inheritSessionLayer(agent: Agent, parentSession: string | undefined = agent.session.header.parentSession): void {
		if (parentSession === undefined) return;
		const key = String(agent.id);
		try {
			const existing = this.deps.store.getLayer("session", key);
			if (existing !== null && existing !== undefined) return;
		}
		catch (error) {
			this.deps.logger.warn(`[prompt-scope] 读取会话层 ${key} 失败：${errorMessage(error)}`);
			return;
		}
		let parentLayer: LayerRecord | null | undefined;
		try {
			parentLayer = this.deps.store.getLayer("session", String(parentSession));
		}
		catch (error) {
			this.deps.logger.warn(`[prompt-scope] 读取父会话层 ${String(parentSession)} 失败：${errorMessage(error)}`);
			return;
		}
		if (parentLayer === null || parentLayer === undefined) return;
		try {
			this.deps.store.setLayer({
				scope: "session",
				key,
				planId: parentLayer.planId,
				promptId: parentLayer.promptId ?? null,
				cwd: this.cwdOf(agent),
				overrides: parentLayer.overrides,
				...(parentLayer.derived !== undefined ? { derived: parentLayer.derived } : {}),
				// 子会话跟随父会话的定型结果：父会话已冻结时复制快照与冻结标记，
				// 否则子会话会重新实时合并，拿到与父会话不一致的配置。
				...(parentLayer.snapshot !== undefined ? { snapshot: parentLayer.snapshot } : {}),
				...(parentLayer.frozenAt !== undefined ? { frozenAt: parentLayer.frozenAt } : {}),
			}, { allowMissingPlan: true });
		}
		catch (error) {
			this.deps.logger.warn(`[prompt-scope] 子会话 ${key} 继承父会话层失败：${errorMessage(error)}`);
		}
	}

	/**
	 * 子代理继承父会话已挂载的项目 MCP。
	 *
	 * DSH 的 Agent scope 由 `createScope(loopCtx, agent)` 创建，父子 Agent 的 scope 是
	 * 兄弟而非父子链；父 Agent 运行时挂载的 mcp-client 工具不会自动可见。这里按父会话
	 * 的挂载表在子 Agent ctx 上重放配置，只复制已确认连接的项目 server。
	 */
	private inheritProjectMcp(agent: Agent): void {
		const parentSession = agent.session.header.parentSession;
		if (parentSession === undefined) return;
		const parent = this.liveAgents().find((candidate) => String(candidate.id) === String(parentSession));
		if (parent === undefined) {
			this.deps.logger.warn(`[prompt-scope] 子代理 ${String(agent.id)} 未找到父会话 ${String(parentSession)}，跳过项目 MCP 继承`);
			return;
		}
		this.projectMcp.inherit(parent, agent);
	}

	/**
	 * 把一个 Agent 接入作用域运行时。
	 *
	 * 装配成功才标 `ready`：失败时先回收作用域再移出 `bindings`，因此「已接管但装配失败」
	 * 不可表达。失败的会话对调用方呈现为「存活、未接管」——可见的降级，不是静默的半接管。
	 * 生命周期口径上 `bindings` 是存活集合的子集，但宿主先删注册表再派发 `agent/disposed`，
	 * 这条不变量在派发完成前有一个同步窗口，对外聚合必须与 `liveAgents()` 求交。
	 *
	 * @param consumePending - 是否消费对话前选择。只有真正新建的会话才消费；
	 *   启动补绑的既有会话在插件加载前就存在，消费会误占用户为下一个新会话做的选择。
	 */
	private attach(agent: Agent, consumePending = true): void {
		if (this.bindings.has(agent)) return;
		let scope: Scope | undefined;
		try {
			const subagent = this.isSubagentSession(agent);
			const inheritedParent = this.forkParentOf(agent);
			// 继承必须在 install 之前：refresh() 首次计算 MCP restrict 时就要看到父层配置。
			if (inheritedParent !== undefined) this.inheritSessionLayer(agent, inheritedParent);
			scope = createScope(this.deps.ctx, agent);
			const binding: AgentBinding = {
				agent,
				scope,
				refresh: () => {},
				syncSections: () => {},
				ready: false,
			};
			this.bindings.set(agent, binding);
			const installed = this.install(agent, scope.ctx);
			binding.refresh = installed.refresh;
			binding.syncSections = installed.syncSections;
			binding.ready = true;
			// 对话前选择属于用户新建的顶层会话；子 agent 复用同一 cwd 时不能消费它。
			// 选择可能绑定能力方案，必须重算派生注册（段文本 / 技能 mask / MCP restrict），
			// 否则会沿用 install 时按旧配置算出的结果。
			if (consumePending && !subagent) {
				this.applyPendingSelection(agent);
				binding.refresh();
			}
			// 接管即建档：子 agent 只继承父会话快照，不单独建档（避免无人管理的僵尸层）。
			if (!subagent) this.ensureSessionLayer(agent);
			// 历史会话补判：`agent/pre-step` 只在产生新消息时触发，插件上线前就聊过很多轮的
			// 会话不会走到那段逻辑，否则它们要等下一次发言才被冻结，期间界面允许编辑。
			if (!subagent) this.freezeIfStarted(agent);
			// 项目 .mcp.json：子代理复制父会话已挂载的项目 server；冻结会话按冻结时写入
			// 的状态恢复；未冻结会话跟随工作区/会话层状态同步。
			if (subagent) this.inheritProjectMcp(agent);
			else if (this.isFrozen(String(agent.id))) this.projectMcp.restore(agent);
			else this.projectMcp.sync(agent);
		}
		catch (error) {
			this.deps.logger.warn(`[prompt-scope] 接管会话 ${String(agent.id)} 失败：${errorMessage(error)}`);
			this.bindings.delete(agent);
			if (scope !== undefined) this.recycle(scope);
		}
	}

	/** 卸载一个 Agent 的绑定。 */
	private detach(agent: Agent): void {
		const binding = this.bindings.get(agent);
		if (binding === undefined) return;
		this.bindings.delete(agent);
		// 项目 MCP 的 mcp-client 实例挂在 agent.ctx 上，会随 Agent 销毁自动卸载；
		// 这里只清理本运行时的内存表与在途连接。
		void this.projectMcp.disposeAgent(agent);
		this.recycle(binding.scope);
	}

	/**
	 * 回收一个作用域并登记在途句柄。
	 *
	 * 事件派发是同步的，不能在这里 await；但必须留下句柄，否则插件卸载时
	 * 无法确认注册已经释放。失败只记录，不影响其他会话的回收。
	 */
	private recycle(scope: Scope): void {
		const task = scope.dispose()
			.catch((error: unknown) => {
				this.deps.logger.warn(`[prompt-scope] 回收会话作用域失败：${errorMessage(error)}`);
			})
			.finally(() => {
				this.recycling.delete(task);
			});
		this.recycling.add(task);
	}

	/**
	 * 在 agent 作用域注册全部贡献。
	 *
	 * @returns `refresh`：配置变化后刷新全部派生注册；
	 *          `syncSections`：只重算三段定制位的注册状态（草稿预览用）。
	 */
	private install(agent: Agent, scoped: Context): { refresh: () => void; syncSections: () => void } {
		// 1) 三段定制位：0 / 3050 / 10200 各自独立注册/退役。
		//    - profile(3050)：本插件自有段，enabled 时注册带正文；否则不注册（段不存在）。
		//    - prefix(0)/suffix(10200)：用同名 section 覆盖宿主 persona。
		//      keep=不注册（宿主原值生效）；remove=同名空段（撤回）；custom=同名段带该段正文。
		//    同名空段/覆盖还能去掉宿主 complete 标记，避免 waterfall 后被强制恢复。
		// 每个位置只维护「是否已注册」，不缓存文本。text 用回调实时读取当前 placement：
		// DSH 约定会变化的指令用同步 text 回调，这样会话中途改正文/
		// 改配置无需 dispose 重注册也能在下一轮装配生效，预览与真实装配读到同一值。
		const sectionState = {
			prefix: { dispose: undefined as (() => void) | undefined, active: false },
			profile: { dispose: undefined as (() => void) | undefined, active: false },
			suffix: { dispose: undefined as (() => void) | undefined, active: false },
		};
		type Slot = keyof typeof sectionState;
		const readText = (slot: Slot): string | undefined => this.renderSegments(agent)[slot];
		const syncSection = (slot: Slot, name: string, order: number, shouldRegister: boolean): void => {
			const state = sectionState[slot];
			if (state.active === shouldRegister) return;
			state.active = shouldRegister;
			state.dispose?.();
			state.dispose = undefined;
			if (!shouldRegister) return;
			state.dispose = scoped.systemPrompt.section({
				name,
				order,
				interpolate: false,
				// 返回 "" 合法（remove），不会因空串而退出注册。
				text: () => readText(slot) ?? "",
			});
		};
		const syncSegments = (): void => {
			const segments = this.renderSegments(agent);
			syncSection("prefix", PERSONA_PREFIX_SECTION, scoped.systemPrompt.getSectionOrder("DEPLOYMENT_PERSONA_PREFIX"), segments.prefix !== undefined);
			syncSection("profile", PROFILE_SECTION, 3050, segments.profile !== undefined);
			syncSection("suffix", PERSONA_SUFFIX_SECTION, scoped.systemPrompt.getSectionOrder("DEPLOYMENT_PERSONA_SUFFIX"), segments.suffix !== undefined);
		};
		syncSegments();

		// 2) 技能：宿主技能的会话级 mask + OpenAI 标准目录的补充技能。
		//    被禁用的技能以同名候选覆盖（modelInvocable/userInvocable=false），
		//    目录、`skill` 工具与 `/` 菜单三处同时生效。
		//    配置变化时通过 provider control 使 registry 目录缓存失效，否则下一轮仍读旧名单。
		let skillControl: { invalidate: () => void } | undefined;
		scoped.skills.registerProvider((control) => {
			skillControl = control;
			return {
			name: SKILL_MASK_PROVIDER,
			list: async (options) => {
				const cwd = options.cwd ?? this.cwdOf(agent);
				const { config } = this.effective(agent);
				const sources = this.skillSources();
				const candidates: SkillCandidate[] = [];
				const seen = new Set<string>();
				try {
					const hosted = await this.globalSkills(agent, cwd, options.signal);
					for (const summary of hosted) {
						seen.add(summary.name);
						// 来源被排除时仍然返回同名 mask：agent 层必须覆盖 global / Agent 预设层的同名候选。
						if (sources.disabledSkillSources.includes(summary.source) || !isSkillEnabled(config.skills, summary.name)) {
							candidates.push(this.maskedCandidate(summary));
						}
					}
				}
				catch (error) {
					this.deps.logger.warn(`[prompt-scope] 技能 mask 失败：${errorMessage(error)}`);
				}
				for (const skill of this.customSkills(cwd)) {
					if (seen.has(skill.name)) continue;
					seen.add(skill.name);
					const enabled = isSkillEnabled(config.skills, skill.name);
					const candidate = toCandidate(skill);
					candidates.push(enabled ? candidate : {
						...candidate,
						invocation: { modelInvocable: false, userInvocable: false },
						locator: { kind: "openai-skill", path: skill.path, masked: true },
					});
				}
				return candidates;
			},
			get: async (candidate, options) => {
				const cwd = options.cwd ?? this.cwdOf(agent);
				const locator = candidate.locator as (SkillMaskLocator & { kind?: string; path?: string }) | undefined;
				if (locator?.kind === "openai-skill") {
					const skill = this.findCustomSkill(candidate.name, cwd);
					if (skill === undefined) return undefined;
					return this.customDefinition(skill, locator.masked === true);
				}
				if (locator?.masked !== true) return undefined;
				const definition = await this.globalSkill(agent, candidate.name, cwd, options.signal);
				if (definition === undefined) return undefined;
				return {
					...definition,
					invocation: { modelInvocable: false, userInvocable: false },
				};
			},
			};
		});

		// 3) 装配期对被禁用的 MCP 段与 replace 人设段置空而非删除，
		//    保留名字让 DSH 发出撤回写入；人设遮蔽同时兜住 complete 段。
		//    工具 schema 不在 waterfall 里（presentation 只含 sections/contexts/variables），
		//    改由下一步的 scope restrict 动态隐藏。
		scoped.on("system-prompt/assemble", (_assembly, _context: AssembleContext, next) => {
			return next().then((result) => this.filterPresentation(agent, result));
		});

		// 3.5) AGENTS.md 会话级减法。
		//      宿主的 agent-instructions 用 `agent/pre-step` 注入 durable user 消息，
		//      多个文件拼在**同一个 text block** 里、段间以 "Instructions from: <path>" 分隔。
		//      因此这里只能按前缀做文本切分（有损），并严格限定条件：
		//        - 只切命中的那一段，切到下一个同前缀或结尾；
		//        - 先用 source.changes[].path 确认该文件确实在本次消息里，降低误切；
		//        - **不改 source 字段**，保住宿主的 baseline 对账，否则下一轮会被重新注入。
		scoped.on("agent/pre-step", async (payload, next) => {
			// 配置冻结的判定点：首次见到用户消息即锁定本会话配置。
			// 放在 next() 之前——即使用户消息随后被取消，也已经「开始对话」了，
			// 之后改配置同样会在新装配中改变本插件负责的段，因此冻结时机取更早的一侧。
			if (payload.messages.length > 0) this.freeze(agent);
			// 项目 MCP 自动连接在接管时启动；首轮请求前等它就绪（超时放行），
			// 否则这一轮的工具 schema 里没有刚发现的项目 server 工具。
			await this.projectMcp.awaitPending(agent);
			const decision = await next();
			try {
				const filtered = await this.filterInstructionMessages(agent, decision);
				return await this.injectExtraInstructions(agent, filtered);
			}
			catch (error) {
				this.deps.logger.warn(`[prompt-scope] 过滤/注入 AGENTS.md 失败：${errorMessage(error)}`);
				return decision;
			}
		});

		// 3.6) 共享 MCP 资源工具兜底：这三个工具按 `server` 参数分发，不走
		//      `mcp__<server>__` 命名，tools.restrict() 无法按会话隐藏宿主侧的某个 server。
		//      guard 在 agent scope 上执行，能读到本会话配置。
		scoped.tools.guard((execution) => {
			if (!MCP_RESOURCE_TOOLS.includes(execution.name as (typeof MCP_RESOURCE_TOOLS)[number])) return undefined;
			const server = resourceToolServer(execution.arguments);
			if (server === undefined) return undefined;
			if (this.isServerEnabledForAgent(agent, this.effective(agent).config, server)) return undefined;
			return `[prompt-scope] 本会话已禁用 MCP server ${server}；如需使用请在会话能力面板中启用。`;
		});

		// 4) 工具级过滤：按当前配置动态维护 agent scope 的 restrict。
		let restrictionDispose: (() => void) | undefined;
		let restrictedNames = "";
		// restrict 的注册/移除会触发 `tools/change`，监听器又会调回本函数。
		// 不加防护会在 disposer 内重入并读到半更新状态，旧限制可能残留在 agent scope。
		let refreshing = false;
		const refresh = (): void => {
			if (refreshing) return;
			refreshing = true;
			try {
				// 三段定制位必须在工具限制的早退之前同步：只切配置时 deny 名单可能不变。
				try {
					syncSegments();
				}
				catch (error) {
					this.deps.logger.warn(`[prompt-scope] 刷新提示词段失败（${String(agent.id)}）：${errorMessage(error)}`);
				}
				// 配置可能变化：先让技能 registry 的目录缓存失效（幂等）。
				// 必须放在工具限制的早退之前——技能开关变化不改变工具 deny 列表。
				try {
					skillControl?.invalidate();
				}
				catch {
					/* 注册已释放时 invalidate 无效，忽略。 */
				}
				try {
					const { config } = this.effective(agent);
					const deny = this.disabledMcpToolNames(agent, config);
					const signature = deny.join("\u0000");
					if (signature === restrictedNames) return;
					// 先记下新签名再移除旧限制：即使 disposer 触发重入，重入也会因防护直接返回。
					restrictedNames = signature;
					const previous = restrictionDispose;
					restrictionDispose = undefined;
					try {
						previous?.();
					}
					catch (error) {
						this.deps.logger.warn(`[prompt-scope] 移除旧工具限制失败（${String(agent.id)}）：${errorMessage(error)}`);
					}
					if (deny.length > 0) {
						restrictionDispose = scoped.tools.restrict({ deny });
					}
				}
				catch (error) {
					this.deps.logger.warn(`[prompt-scope] 刷新工具限制失败（${String(agent.id)}）：${errorMessage(error)}`);
				}
			}
			finally {
				refreshing = false;
			}
		};
		refresh();

		// 5) 调用兜底：模型幻觉调用被禁用工具时拒绝。
		scoped.tools.guard((execution) => this.deniedToolReason(execution.name, agent));
		return { refresh, syncSections: syncSegments };
	}

	/** 当前配置下应隐藏的 MCP 工具 public 名（供 scope restrict 使用）。 */
	/**
	 * 当前配置下应隐藏的 MCP 工具 public 名（供 scope restrict 使用）。
	 *
	 * 用父 scope 视图而非全局视图：预设层与祖先 scope 里的 MCP client 才看得见；
	 * PTC 根下父视图还要带上程序绑定，否则被禁的工具仍会出现在 SDK 声明里。
	 * `tools.restrict()` 只接受它自己那份 restrictableNames（global + inherited），
	 * 传进去一个不在其中的名字会抛错，因此这里只保留"全局视图里也存在"的名字；
	 * agent 自有 scope 里的注册（如 on-demand loader 加载的工具）交给 `tools.guard()` 兜底。
	 */
	private disabledMcpToolNames(agent: Agent, config: EffectiveConfigRecord): string[] {
		const restritable = new Set(this.deps.ctx.tools.getAll().map((definition) => definition.name));
		const excluded = this.disabledPluginToolSources();
		const names: string[] = [];
		// 用父 scope 视图：避免读到本插件自己的 restrict（那会漏掉上一次被禁、这次要重新启用的工具）。
		for (const name of this.mcpToolNames(agent)) {
			const parsed = SessionRuntime.parseMcpToolName(name);
			if (parsed !== undefined) {
				if (!restritable.has(name)) continue;
				if (!this.isToolEnabledForAgent(agent, config, name)) names.push(name);
				continue;
			}
			// 插件工具：deny 名单不校验名字，可以直接写父 scope 里看不到的更深层注册
			//（例如 agent scope 的 on-demand 工具）；没被 restrict 拦住的由 guard 兜底。
			if (pluginToolGroupOf(name) === undefined) continue;
			// `run_code` 是 PTC 根保留的程序入口：宿主拒绝把它写进 restrict，由 guard 兜底。
			if (name === RUN_CODE_NAME) continue;
			if (!this.isToolEnabledForAgent(agent, config, name, excluded)) names.push(name);
		}
		return names.sort();
	}

	/** 把全局技能摘要转成 mask 候选。 */
	private maskedCandidate(summary: SkillSummary): SkillCandidate {
		const candidate: SkillCandidate = {
			name: summary.name,
			description: summary.description,
			invocation: { modelInvocable: false, userInvocable: false },
			source: summary.source,
			provider: SKILL_MASK_PROVIDER,
			rank: 0,
			locator: { masked: true, reason: "disabled-in-session" } satisfies SkillMaskLocator,
			...(summary.path !== undefined ? { path: summary.path } : {}),
			...(summary.whenToUse !== undefined ? { whenToUse: summary.whenToUse } : {}),
			...(summary.resourceBase !== undefined ? { resourceBase: summary.resourceBase } : {}),
		};
		return candidate;
	}

	/**
	 * 从 pre-step 决策里移除被禁用的指令文件段。
	 *
	 * 宿主把多个指令文件拼进**单个 text block**，段间以 `Instructions from: <displayPath>`
	 * 开头（见 `render.ts` 的 `sectionText`）。删除只能按这个前缀切文本，属有损操作，
	 * 所以先用 `source.changes[].path` 确认该路径确实在本条消息里。
	 *
	 * @param agent - 会话。
	 * @param decision - 宿主 `next()` 返回的决策。
	 * @returns 过滤后的决策；未命中任何禁用项时原样返回。
	 */
	private async filterInstructionMessages(agent: Agent, decision: PreStepDecision): Promise<PreStepDecision> {
		const disabled = new Set(this.effective(agent).config.agentsMd.disabled);
		const disabledSources = new Set(this.skillSources().disabledInstructionSources);
		if (disabled.size === 0 && disabledSources.size === 0) return decision;
		if (decision.kind !== "enter") return decision;
		// 来源排除按「路径 → 来源」判定；动态补读的子目录文件不在清单里，按 session-nested 兜底。
		const sourceByPath = disabledSources.size === 0
			? new Map<string, string>()
			: await this.instructionSourceMap(agent, disabled, disabledSources);
		let changed = false;
		const messages = decision.messages.map((message) => {
			const filtered = this.filterInstructionMessage(message, disabled, sourceByPath, disabledSources);
			if (filtered !== message) changed = true;
			return filtered;
		});
		return changed ? { ...decision, messages } : decision;
	}

	/**
	 * 来源排除用的「displayPath → 来源」表。
	 *
	 * 与面板、预览共用同一套发现：宿主的基线清单（用户级 + 项目链）来自
	 * `discoverBaselineInstructionFiles`，本插件追加目录按 `plugin-extra` 记。
	 * 只在确实有来源被排除时才扫描（例如会话内动态补读的路径交给兜底判定）。
	 *
	 * @param agent - 会话。
	 * @param disabled - 会话级禁用名单（不参与来源判定，只为与别处共用发现逻辑）。
	 * @param disabledSources - 被全局排除的来源标签。
	 */
	private async instructionSourceMap(
		agent: Agent,
		disabled: ReadonlySet<string>,
		disabledSources: ReadonlySet<string>,
	): Promise<Map<string, string>> {
		const entries = await this.instructionEntries(agent, disabled, disabledSources);
		return new Map(entries.map((entry) => [entry.displayPath, entry.source]));
	}

	/** 过滤单条消息：按 `Instructions from:` 前缀切掉被禁用或来源被排除的段落。 */
	private filterInstructionMessage(
		message: StepMessage,
		disabled: ReadonlySet<string>,
		sourceByPath: ReadonlyMap<string, string>,
		disabledSources: ReadonlySet<string>,
	): StepMessage {
		const record = message as unknown as {
			source?: { kind?: string; changes?: { path?: string }[] };
			content?: unknown[];
		} | null;
		if (record === null || typeof record !== "object") return message;
		if (record.source?.kind !== "agent-instructions") return message;
		if (!Array.isArray(record.content)) return message;
		// 本条消息实际包含哪些文件：宿主的 changes 逐项记录 path。
		const present = new Set(
			(record.source.changes ?? [])
				.map((change) => change?.path)
				.filter((path): path is string => typeof path === "string"),
		);
		const targets = [...present].filter((path) =>
			disabled.has(path) || isInstructionExcludedBySource(sourceByPath, disabledSources, path));
		if (targets.length === 0) return message;

		let changed = false;
		const content = record.content.map((block) => {
			const textBlock = block as { type?: string; text?: string } | null;
			if (textBlock === null || typeof textBlock !== "object" || textBlock.type !== "text") return block;
			if (typeof textBlock.text !== "string") return block;
			const next = stripInstructionSections(textBlock.text, new Set(targets));
			if (next === textBlock.text) return block;
			changed = true;
			return next.trim() === "" ? null : { ...textBlock, text: next };
		});
		if (!changed) return message;
		return { ...record, content: content.filter((block) => block !== null) } as unknown as StepMessage;
	}

	/**
	 * 处理一次真实装配的 presentation：禁用 MCP 段置空，保留段名以产生撤回写入。
	 *
	 * persona 段（0/10200）与 profile 段（3050）的文本由同名 section 直接在
	 * agent scope 提供（custom 带正文 / remove 空段 / keep 不注册），装配结果
	 * 已经是期望值，这里不再干预，否则会把 custom 正文误置空。
	 */
	private filterPresentation(agent: Agent, presentation: PromptPresentation): PromptPresentation {
		const effective = this.effective(agent);
		let changed = false;
		const sections = presentation.sections.map((section) => {
			if (this.hiddenSection(section, agent, effective.config) && section.text !== "") {
				changed = true;
				return { ...section, text: "" };
			}
			if (section.name === MCP_RESOURCE_SECTION) {
				const text = filterMcpResourceSection(
					section.text,
					(server) => this.isServerEnabledForAgent(agent, effective.config, server),
				);
				if (text !== section.text) {
					changed = true;
					return { ...section, text };
				}
			}
			return section;
		});
		if (!changed) return presentation;
		return { ...presentation, sections };
	}

	/** 判断一个 MCP 段是否应被置空。 */
	private hiddenSection(section: AssembledSection, agent: Agent, config: EffectiveConfigRecord): boolean {
		if (!section.name.startsWith(MCP_SECTION_PREFIX)) return false;
		// `mcp-client` 每个 server 可能贡献两个段：`mcp:<server>`（instructions）
		// 与 `mcp:<server>:tools`（on-demand 目录）。两者必须同时处理，
		// 否则禁用 server 时目录段残留，模型仍能看到"有这么些工具"。
		const server = mcpSectionServer(section.name);
		return server === undefined || !this.isServerEnabledForAgent(agent, config, server);
	}

	/**
	 * 确保会话有已物化的会话层。
	 *
	 * 三种情况：
	 * 1. 没有层文件 → 建档（含快照）；
	 * 2. 有层文件但没有快照（历史数据或外部写入）→ 就地物化，保留其 planId/overrides；
	 * 3. 已有快照 → 不动。
	 *
	 * 已冻结的会话不做任何写入：它的快照就是冻结时的值，不得重算。
	 */
	private ensureSessionLayer(agent: Agent): void {
		const existing = this.sessionLayerOf(agent);
		if (existing?.frozenAt !== undefined) return;
		if (existing?.snapshot !== undefined) return;
		if (existing === undefined) {
			this.materialize(agent, null, false);
			return;
		}
		// 已有层但缺快照：按其自身配置合并后补齐，planId 为 null 表示显式不绑定。
		const config = this.mergedFor(agent, { planId: existing.planId, promptId: existing.promptId ?? null, overrides: existing.overrides });
		if (config === undefined) return;
		try {
			this.deps.store.setLayer({
				scope: "session",
				key: String(agent.id),
				planId: existing.planId,
				promptId: existing.promptId ?? null,
				cwd: this.cwdOf(agent),
				overrides: existing.overrides,
				snapshot: snapshotOf(config),
				derived: existing.planId !== null && Object.keys(existing.overrides).length > 0,
			}, { allowMissingPlan: true });
		}
		catch (error) {
			this.deps.logger.warn(`[prompt-scope] 为会话 ${String(agent.id)} 物化快照失败：${errorMessage(error)}`);
		}
	}

	/** 新建会话时消费一条匹配 cwd 的 pending 选择。 */
	private applyPendingSelection(agent: Agent): void {
		this.prunePending();
		if (this.pending.size === 0) return;
		const sessionId = String(agent.id);
		try {
			if (this.deps.store.getLayer("session", sessionId) !== undefined) return;
		}
		catch {
			/* 读不到会话层时继续尝试消费。 */
		}
		const cwd = this.cwdOf(agent);
		for (const [token, record] of this.pending) {
			if (record.cwd !== cwd) continue;
			this.pending.delete(token);
			try {
				this.setSessionLayer(agent, record.planId, record.promptId ?? null, record.overrides);
			}
			catch (error) {
				this.deps.logger.warn(`[prompt-scope] 应用会话前选择失败：${errorMessage(error)}`);
			}
			return;
		}
	}

	/** pending 文件的路径（当前实现存内存，留接口给后续持久化）。 */
	pendingSuffix(): string {
		return PENDING_SUFFIX;
	}
}
