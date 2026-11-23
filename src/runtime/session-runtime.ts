/**
 * 会话运行时：为每个活跃 Agent 建立 agent 作用域的提示词/技能/MCP 覆盖。
 *
 * 机制（详见 docs/design.md §4）：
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
import { statSync } from "node:fs";
import { join } from "node:path";
import type { Context } from "@deepseek-ai/cordis";
import type { Agent, PreStepDecision } from "@deepseek-ai/dsh-agent";

/** `enter` 决策里的消息类型（从 `PreStepDecision` 推导，避免额外依赖 dsh-llm）。 */
type StepMessage = Extract<PreStepDecision, { kind: "enter" }>["messages"][number];
import { createScope, scopeOf, scopeParentOf, type Scope, type ScopeKey } from "@deepseek-ai/dsh-scope";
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
import { createMcpMounts, mountNameOf, shouldMountExtraServer, type McpMountHandle, type McpMountStatus } from "./mcp-mount.ts";
import { readMcpFiles, type McpFileServer } from "./mcp-files.ts";
import { isMcpServerEnabled, isMcpToolEnabled, isSkillEnabled, mergeEffective } from "./merge.ts";
import { invalidateClientSkillCatalog } from "./notify.ts";
import {
	discoverOpenAiSkills,
	resetSkillCache,
	toCandidate,
	type DiscoveredSkill,
} from "./openai-skills.ts";
import { mergeSkillSources } from "./settings.ts";
import type {
	EffectiveConfigRecord,
	LayerRecord,
	PendingSelection,
	PromptRecord,
	StoreLike,
} from "./types.ts";
import { errorMessage, nowIso, renderTemplate, workspaceKey, type TemplateVars } from "./util.ts";

/** 插件注入的提示词段名。 */
export const PROFILE_SECTION = "prompt-scope:profile";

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

/** 指令文件段在模型侧的前缀；与宿主 `render.ts` 的 `sectionText` 保持一致。 */
const INSTRUCTION_SECTION_PREFIX = "Instructions from: ";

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
}

/** 生效配置的来源细节（给 UI 用）。 */
export interface EffectiveContext {
	config: EffectiveConfigRecord;
	prompt: PromptRecord | undefined;
	cwd: string;
}

/** 一个 Agent 的作用域绑定。 */
interface AgentBinding {
	agent: Agent;
	scope: Scope;
	/** 会话配置变化后刷新派生注册（当前用于工具 restrict 与 MCP 挂载）。 */
	refresh: () => void;
	/** 用户追加 MCP server 的按会话挂载集合。 */
	mounts: McpMountHandle;
}

/**
 * 会话运行时。
 */
export class SessionRuntime {
	private readonly deps: SessionRuntimeDeps;
	private readonly bindings = new Map<Agent, AgentBinding>();
	private readonly pending = new Map<string, PendingSelection>();
	private started = false;

	constructor(deps: SessionRuntimeDeps) {
		this.deps = deps;
	}

	/** 开始监听 Agent 生命周期；随插件卸载自动撤销。 */
	start(): void {
		if (this.started) return;
		this.started = true;
		const ctx = this.deps.ctx;
		ctx.on("agent/created", ({ agent }) => {
			this.attach(agent);
		});
		ctx.on("agent/disposed", ({ agent }) => {
			this.detach(agent);
		});
		// 工具注册表变化（如 MCP server 新增工具）时重算会话级 restrict。
		ctx.on("tools/change", () => {
			for (const binding of this.bindings.values()) binding.refresh();
		});
	}

	/** 会话配置变化后刷新该会话的派生注册。 */
	refreshSession(sessionId: string): void {
		const agent = this.agentOf(sessionId);
		if (agent === undefined) return;
		this.bindings.get(agent)?.refresh();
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
	 * 技能来源设置变化后刷新全部目录：
	 * 清 OpenAI 扫描缓存、让活跃会话的 mask provider 失效，并通知浏览器端丢弃 `/` 菜单缓存。
	 */
	refreshAllSkillCatalogs(): void {
		resetSkillCache();
		for (const [agent, binding] of this.bindings) {
			binding.refresh();
			this.notifyClientSkillCatalog(String(agent.id), this.effective(agent).config.sources.planId);
		}
	}

	/**
	 * 等待全部会话的 MCP 挂载同步完成。
	 *
	 * 挂载是异步的（要加载插件、连服务器），而 `refresh()` 是同步的。
	 * 保存设置后立刻查询状态会读到"还没挂完"的中间态，因此对外暴露等待入口。
	 */
	async settleMcpMounts(): Promise<void> {
		await Promise.all(
			[...this.bindings.entries()].map(([agent, binding]) => binding.mounts.sync(this.desiredMcpServers(agent))),
		);
	}

	/** 停止并回收全部绑定。 */
	async dispose(): Promise<void> {
		for (const binding of this.bindings.values()) {
			await binding.scope.dispose();
		}
		this.bindings.clear();
	}

	/** 插件级上下文（服务访问入口）。 */
	context(): Context {
		return this.deps.ctx;
	}

	/** 当前已绑定的会话 id 列表。 */
	boundSessionIds(): string[] {
		return [...this.bindings.keys()].map((agent) => String(agent.id));
	}

	/** 取一个 Agent（按会话 id）。 */
	agentOf(sessionId: string): Agent | undefined {
		for (const agent of this.bindings.keys()) {
			if (String(agent.id) === sessionId) return agent;
		}
		return undefined;
	}

	/** 全部活跃 Agent。 */
	agents(): Agent[] {
		return [...this.bindings.keys()];
	}

	/**
	 * 当前应当为会话挂载的 MCP server。
	 *
	 * 来源是用户追加的配置文件；宿主的 server 由宿主自己装载，不在这里重复挂载。
	 * 读取失败（文件缺失/格式错误）时返回空列表——配置错误不该让会话创建失败，
	 * 具体原因通过 `mcpMountErrors()` 暴露给面板。
	 */
	desiredMcpServers(agent?: Agent): McpFileServer[] {
		const { servers } = readMcpFiles(this.skillSources().extraMcpFiles);
		// 没有会话上下文时只做定义枚举，不代表任何会话要挂载。
		if (agent === undefined) return servers;
		const { config } = this.effective(agent);
		// 追加的 server 默认**不启用**：它们是用户自己加的，不该因为"白名单为空=全开"
		// 就挂到所有会话上。必须在该会话的 mcp.servers 里显式勾选才挂载。
		return servers.filter((server) => shouldMountExtraServer(config.mcp.servers, server.name));
	}

	/** 追加 MCP 配置文件的解析错误（文件名 → 原因）。 */
	mcpFileErrors(): Record<string, string> {
		return readMcpFiles(this.skillSources().extraMcpFiles).errors;
	}

	/**
	 * 一个会话的 MCP 定义与挂载状态。
	 *
	 * 返回**全部**追加配置里的 server，而不只是已挂载的：面板要能展示
	 * "有哪些可用、其中哪些在本会话已启用"。`mounted` 区分两者。
	 */
	mcpMountStatus(agent: Agent): McpMountStatus[] {
		const mounted = new Map(
			(this.bindings.get(agent)?.mounts.status() ?? []).map((item) => [item.name, item]),
		);
		const enabled = new Set(this.desiredMcpServers(agent).map((server) => server.name));
		return this.desiredMcpServers().map((server) => {
			const live = mounted.get(server.name);
			if (live !== undefined) return live;
			return {
				name: server.name,
				mountName: mountNameOf(server.name),
				file: server.file,
				mounted: false,
				...(enabled.has(server.name) ? {} : { error: "本会话未启用" }),
			};
		});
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
		const cwd = this.cwdOf(agent);
		const layerFor = (scope: "global" | "workspace" | "session", key: string): LayerRecord | undefined => {
			try {
				return this.deps.store.getLayer(scope, key) ?? undefined;
			}
			catch (error) {
				this.deps.logger.warn(`[prompt-scope] 读取 ${scope} 层失败：${errorMessage(error)}`);
				return undefined;
			}
		};
		const config = mergeEffective({
			global: layerFor("global", "global"),
			workspace: layerFor("workspace", workspaceKey(cwd)),
			session: layerFor("session", String(agent.id)),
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

	/** 按 id 取未删除的提示词档案。 */
	promptById(id: string): PromptRecord | undefined {
		try {
			const prompt = this.deps.store.getPrompt(id);
			return prompt?.deletedAt === undefined ? prompt : undefined;
		}
		catch {
			return undefined;
		}
	}

	/** 渲染一个会话的提示词正文（变量已替换）。 */
	promptText(agent: Agent, effective?: EffectiveContext): string {
		const context = effective ?? this.effective(agent);
		const vars = this.templateVars(agent, context.cwd);
		const parts: string[] = [];
		if (context.prompt !== undefined) {
			parts.push(renderTemplate(context.prompt.body, vars));
		}
		if (context.config.promptAppend.trim() !== "") {
			parts.push(renderTemplate(context.config.promptAppend, vars));
		}
		return parts.join("\n\n").trim();
	}

	/** 模板变量。 */
	templateVars(agent: Agent, cwd: string): TemplateVars {
		const options = (agent as unknown as { options?: { provider?: string; model?: string } }).options ?? {};
		return {
			cwd,
			model: options.model ?? "",
			provider: options.provider ?? "",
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

	/** 判断 public 工具名当前是否启用。 */
	isToolEnabled(config: EffectiveConfigRecord, publicName: string): boolean {
		const parsed = SessionRuntime.parseMcpToolName(publicName);
		if (parsed === undefined) return true;
		return isMcpToolEnabled(config.mcp, parsed.server, parsed.raw);
	}

	/** 被禁用工具的拒绝原因；未禁用返回 undefined。 */
	deniedToolReason(publicName: string, agent: Agent): string | undefined {
		const parsed = SessionRuntime.parseMcpToolName(publicName);
		if (parsed === undefined) return undefined;
		const { config } = this.effective(agent);
		if (this.isToolEnabled(config, publicName)) return undefined;
		return `[prompt-scope] 本会话已禁用 MCP 工具 ${publicName}（server：${parsed.server}）；如需使用请在会话能力面板中启用。`;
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
		const files: { displayPath: string; absolutePath: string }[] = [];
		try {
			const mod = await import("@deepseek-ai/dsh-agent-instructions");
			const discovered = await mod.discoverBaselineInstructionFiles({
				cwd: this.cwdOf(agent),
				...(signal === undefined ? {} : { signal }),
			});
			for (const file of discovered) {
				files.push({ displayPath: file.displayPath, absolutePath: file.absolutePath });
			}
		}
		catch (error) {
			this.deps.logger.warn(`[prompt-scope] 读取 AGENTS.md 清单失败：${errorMessage(error)}`);
		}
		return [...files, ...this.extraAgentsFiles(files)];
	}

	/**
	 * 用户追加目录里的指令文件（不递归，只取目录顶层的候选文件名）。
	 *
	 * 宿主只认它自己的几个位置；这里的追加根是 DSH 读不到的部分，属于本插件的
	 * 增量能力。已出现在宿主清单里的文件跳过，避免同一份文件出现两次。
	 */
	private extraAgentsFiles(hosted: readonly { absolutePath: string }[]): { displayPath: string; absolutePath: string }[] {
		const seen = new Set(hosted.map((file) => file.absolutePath));
		const found: { displayPath: string; absolutePath: string }[] = [];
		for (const directory of this.skillSources().extraAgentsRoots) {
			for (const name of INSTRUCTION_FILE_NAMES) {
				const absolutePath = join(directory, name);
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
		}
		return found;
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
	 * 无活跃 Agent 时的宿主技能视图（仅 global 层）。
	 *
	 * 预设层绑定在具体 Agent 的 scope 上，没有 Agent 就无法解析到它；
	 * 该方法只用于面板在"尚未有会话"时的兜底浏览，不参与开关判定。
	 */
	async hostSkillsGlobalView(cwd: string, signal?: AbortSignal): Promise<SkillSummary[]> {
		const snapshot = await this.deps.ctx.skills.snapshot({ cwd, ...(signal !== undefined ? { signal } : {}) });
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
	prepareSelection(input: { cwd: string; planId: string | null; overrides: PendingSelection["overrides"]; token: string }): PendingSelection {
		const record: PendingSelection = {
			token: input.token,
			cwd: input.cwd,
			planId: input.planId,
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
	setSessionLayer(agent: Agent, planId: string | null, overrides: PendingSelection["overrides"]): LayerRecord {
		// updatedAt 由存储层生成，调用方只提交可写字段。
		return this.deps.store.setLayer({
			scope: "session",
			key: String(agent.id),
			planId,
			cwd: this.cwdOf(agent),
			overrides,
		});
	}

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
	 * `parentSession` 单独不可靠：历史上普通 fork 也可能保留来源 id；`origin` 才是
	 * subagent 的分类标记（见 dsh-session `SessionHeader`）。
	 */
	private isSubagentSession(agent: Agent): boolean {
		const header = agent.session.header;
		return header.origin === "subagent" && header.parentSession !== undefined;
	}

	/**
	 * 子 agent 继承父会话的会话层。
	 *
	 * DSH 的 spawn / fork 子 agent 是新 Session，本插件的 session 层按会话 id
	 * 隔离；不复制时父会话的能力方案、技能开关、MCP 名单和提示词都不会传给子 agent。
	 * 父会话若也是子 agent，它创建时已经复制过自己的父层，所以这里只取直接父会话
	 * 的层即可覆盖整条链。子会话已有自己的层（用户改过或恢复过）时不覆盖。
	 */
	private inheritSessionLayer(agent: Agent): void {
		const header = agent.session.header;
		const parentSession = header.parentSession;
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
				cwd: this.cwdOf(agent),
				overrides: parentLayer.overrides,
			});
		}
		catch (error) {
			this.deps.logger.warn(`[prompt-scope] 子会话 ${key} 继承父会话层失败：${errorMessage(error)}`);
		}
	}

	/** 把一个 Agent 接入作用域运行时。 */
	private attach(agent: Agent): void {
		if (this.bindings.has(agent)) return;
		try {
			const subagent = this.isSubagentSession(agent);
			// 继承必须在 install 之前：refresh() 首次计算 MCP restrict 时就要看到父层配置。
			if (subagent) this.inheritSessionLayer(agent);
			const scope = createScope(this.deps.ctx, agent);
			const binding: AgentBinding = {
				agent,
				scope,
				refresh: () => {},
				mounts: createMcpMounts(this.deps.ctx, agent),
			};
			this.bindings.set(agent, binding);
			binding.refresh = this.install(agent, scope.ctx, binding);
			// 对话前选择属于用户新建的顶层会话；子 agent 复用同一 cwd 时不能消费它。
			if (!subagent) this.applyPendingSelection(agent);
		}
		catch (error) {
			this.deps.logger.warn(`[prompt-scope] 绑定会话 ${String(agent.id)} 失败：${errorMessage(error)}`);
		}
	}

	/** 卸载一个 Agent 的绑定。 */
	private detach(agent: Agent): void {
		const binding = this.bindings.get(agent);
		if (binding === undefined) return;
		this.bindings.delete(agent);
		void binding.mounts.dispose().catch((error: unknown) => {
			this.deps.logger.warn(`[prompt-scope] 卸载会话 ${String(agent.id)} 的 MCP 失败：${errorMessage(error)}`);
		});
		void binding.scope.dispose().catch((error: unknown) => {
			this.deps.logger.warn(`[prompt-scope] 回收会话 ${String(agent.id)} 作用域失败：${errorMessage(error)}`);
		});
	}

	/** 在 agent 作用域注册全部贡献，返回派生注册的刷新函数。 */
	private install(agent: Agent, scoped: Context, bindingRef: AgentBinding): () => void {
		// 1) 提示词段：文本每次装配实时读取，档案切换/停用即时生效。
		scoped.systemPrompt.section({
			name: PROFILE_SECTION,
			order: scoped.systemPrompt.getSectionOrder("MCP_SERVERS") - 100,
			interpolate: false,
			text: () => this.promptText(agent),
		});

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

		// 3) 装配过滤：MCP instructions 段与 replace 模式下的人设段。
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
		scoped.on("agent/pre-step", async (_payload, next) => {
			const decision = await next();
			try {
				return this.filterInstructionMessages(agent, decision);
			}
			catch (error) {
				this.deps.logger.warn(`[prompt-scope] 过滤 AGENTS.md 失败：${errorMessage(error)}`);
				return decision;
			}
		});

		// 4) 工具级过滤：按当前配置动态维护 agent scope 的 restrict。
		let restrictionDispose: (() => void) | undefined;
		let restrictedNames = "";
		const refresh = (): void => {
			// 配置可能变化：先让技能 registry 的目录缓存失效（幂等）。
			// 必须放在工具限制的早退之前——技能开关变化不改变工具 deny 列表。
			try {
				skillControl?.invalidate();
			}
			catch {
				/* 注册已释放时 invalidate 无效，忽略。 */
			}
			// 追加的 MCP server：按当前配置挂载/卸载。
			// 必须放在工具限制的早退之前——否则工具 deny 名单没变时会跳过挂载同步。
			void bindingRef.mounts.sync(this.desiredMcpServers(agent)).catch((error: unknown) => {
				this.deps.logger.warn(`[prompt-scope] 同步会话 MCP 挂载失败（${String(agent.id)}）：${errorMessage(error)}`);
			});
			try {
				const { config } = this.effective(agent);
				const deny = this.disabledMcpToolNames(agent, config);
				const signature = deny.join("\u0000");
				if (signature === restrictedNames) return;
				restrictionDispose?.();
				restrictionDispose = undefined;
				restrictedNames = signature;
				if (deny.length > 0) {
					restrictionDispose = scoped.tools.restrict({ deny });
				}
			}
			catch (error) {
				this.deps.logger.warn(`[prompt-scope] 刷新工具限制失败（${String(agent.id)}）：${errorMessage(error)}`);
			}
		};
		refresh();

		// 5) 调用兜底：模型幻觉调用被禁用工具时拒绝。
		scoped.tools.guard((execution) => this.deniedToolReason(execution.name, agent));
		return refresh;
	}

	/** 当前配置下应隐藏的 MCP 工具 public 名（供 scope restrict 使用）。 */
	/**
	 * 当前配置下应隐藏的 MCP 工具 public 名（供 scope restrict 使用）。
	 *
	 * 用 agent 视图而非全局视图：预设层与祖先 scope 里的 MCP client 才看得见。
	 * `tools.restrict()` 只接受它自己那份 restrictableNames（global + inherited），
	 * 传进去一个不在其中的名字会抛错，因此这里只保留"全局视图里也存在"的名字；
	 * agent 自有 scope 里的注册（如 on-demand loader 加载的工具）交给 `tools.guard()` 兜底。
	 */
	private disabledMcpToolNames(agent: Agent, config: EffectiveConfigRecord): string[] {
		const restritable = new Set(this.deps.ctx.tools.definitions().map((definition) => definition.name));
		const names: string[] = [];
		for (const definition of this.deps.ctx.tools.definitions(agent)) {
			if (!restritable.has(definition.name)) continue;
			const parsed = SessionRuntime.parseMcpToolName(definition.name);
			if (parsed === undefined) continue;
			if (!isMcpToolEnabled(config.mcp, parsed.server, parsed.raw)) names.push(definition.name);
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
	private filterInstructionMessages(agent: Agent, decision: PreStepDecision): PreStepDecision {
		const disabled = new Set(this.effective(agent).config.agentsMd.disabled);
		if (disabled.size === 0) return decision;
		if (decision.kind !== "enter") return decision;
		let changed = false;
		const messages = decision.messages.map((message) => {
			const filtered = this.filterInstructionMessage(message, disabled);
			if (filtered !== message) changed = true;
			return filtered;
		});
		return changed ? { ...decision, messages } : decision;
	}

	/** 过滤单条消息：按 `Instructions from:` 前缀切掉被禁用文件的段落。 */
	private filterInstructionMessage(message: StepMessage, disabled: ReadonlySet<string>): StepMessage {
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
		const targets = [...disabled].filter((path) => present.has(path));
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

	/** 过滤一次真实装配的 presentation（只含 sections/contexts/variables）。 */
	private filterPresentation(agent: Agent, presentation: PromptPresentation): PromptPresentation {
		const context = this.effective(agent);
		const replace = context.prompt?.mode === "replace";
		const sections = presentation.sections.filter((section) => !this.hiddenSection(section, context.config, replace));
		if (sections.length === presentation.sections.length) return presentation;
		return { ...presentation, sections };
	}

	/** 判断一个段是否应隐藏。 */
	private hiddenSection(section: AssembledSection, config: EffectiveConfigRecord, replace: boolean): boolean {
		if (section.name.startsWith(MCP_SECTION_PREFIX)) {
			// `mcp-client` 每个 server 可能贡献两个段：`mcp:<server>`（instructions）
			// 与 `mcp:<server>:tools`（on-demand 目录）。后者必须归到同一个 server，
			// 否则禁用 server 时目录段会残留，模型仍能看到"有这么些工具"。
			const server = mcpSectionServer(section.name);
			return server === undefined || !this.isServerEnabled(config, server);
		}
		if (replace && (section.name === PERSONA_PREFIX_SECTION || section.name === PERSONA_SUFFIX_SECTION)) {
			return true;
		}
		return false;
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
				this.setSessionLayer(agent, record.planId, record.overrides);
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
