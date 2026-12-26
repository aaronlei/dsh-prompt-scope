/**
 * 运行时 op：会话状态、能力目录、提示词预览、数据清理。
 *
 * 与 store 的 CRUD op（`src/ops/**`）互补；两边都注册到同一个 op 表。
 *
 * @module dsh-prompt-scope/runtime/ops
 */
import { isAbsolute } from "node:path";
import { resolveDshHome } from "@deepseek-ai/dsh-home-paths";
import type { ScopeKey } from "@deepseek-ai/dsh-scope";
import type { Config } from "../config.ts";
import { placementPreviewSections } from "../placement.ts";
import { OpError, type OpRegistry } from "../http.ts";
import { mergeDefaultSkillMarkets } from "../skill-market-source.ts";
import { hostSkillRoots, skillSourceLabels, skillSourceList, skillSourceRoots } from "./host-roots.ts";
import { instructionSourceList } from "./instruction-roots.ts";
import { mcpCatalog, previewPrompt, skillsCatalog } from "./inspect.ts";
import { mergeEffective } from "./merge.ts";
import { listInstalledPlugins, pluginToolSources } from "./plugin-inventory.ts";
import { SessionRuntime } from "./session-runtime.ts";
import { markOrphanSessionLayers } from "./session-presence.ts";
import type { EffectiveConfigRecord, LayerRecord, OverridesRecord, PreviewResult, StoreLike } from "./types.ts";
import { isPlainObject, workspaceKey } from "../shared.ts";
import { estimateTokens, renderTemplate } from "./util.ts";

/** 运行时 op 依赖。 */
export interface RuntimeOpDeps {
	/** 会话运行时。 */
	runtime: SessionRuntime;
	/** 插件配置。 */
	config: Config;
	/** 存储层。 */
	store: StoreLike;
	/** 数据目录（诊断用）。 */
	dataDir: string;
}

/** 字符串参数校验。 */
function readString(args: Record<string, unknown>, key: string, options: { required?: boolean; max?: number; allowAbsolutePath?: boolean } = {}): string | undefined {
	const value = args[key];
	if (value === undefined || value === null) {
		if (options.required === true) throw new OpError("bad-request", `缺少参数 ${key}`);
		return undefined;
	}
	if (typeof value !== "string") throw new OpError("bad-request", `参数 ${key} 必须是字符串`);
	if (value.length > (options.max ?? 4096)) throw new OpError("bad-request", `参数 ${key} 过长`);
	if (options.allowAbsolutePath === true && !isAbsolute(value)) throw new OpError("bad-request", `参数 ${key} 必须是绝对路径`);
	return value;
}

/** 会话 id 参数。 */
function readSessionId(args: Record<string, unknown>): string {
	const value = readString(args, "sessionId", { required: true, max: 200 });
	return value!;
}

/**
 * 读取可选的草稿方案参数。
 *
 * @returns `undefined`＝调用方没提供（保持旧行为）；`null`＝切回继承；字符串＝显式方案。
 */
function readOptionalPlanId(args: Record<string, unknown>): string | null | undefined {
	if (args.planId === undefined) return undefined;
	if (args.planId === null) return null;
	const raw = readString(args, "planId", { max: 100 }) ?? "";
	return raw === "" ? null : raw;
}

/** 字符串数组校验。 */
function readStringArray(value: unknown, field: string, maxItems = 500, maxLength = 200): string[] {
	if (value === undefined) return [];
	if (!Array.isArray(value)) throw new OpError("bad-request", `${field} 必须是字符串数组`);
	if (value.length > maxItems) throw new OpError("bad-request", `${field} 条目过多`);
	return value.map((item) => {
		if (typeof item !== "string" || item.length === 0 || item.length > maxLength) {
			throw new OpError("bad-request", `${field} 含非法条目`);
		}
		return item;
	});
}

/** 字符串映射校验。 */
function readStringMap(value: unknown, field: string): Record<string, string[]> {
	if (value === undefined) return {};
	if (!isPlainObject(value)) throw new OpError("bad-request", `${field} 必须是对象`);
	const output: Record<string, string[]> = {};
	for (const [key, items] of Object.entries(value)) {
		output[key] = readStringArray(items, `${field}.${key}`);
	}
	return output;
}

/** 启用模式校验。 */
function readMode(value: unknown, field: string): "all" | "only" {
	if (value === "all" || value === "only") return value;
	throw new OpError("bad-request", `${field} 必须是 "all" 或 "only"`);
}

/** overrides 入参校验。 */
function readOverrides(value: unknown): OverridesRecord {
	if (value === undefined) return {};
	if (!isPlainObject(value)) throw new OpError("bad-request", "overrides 必须是对象");
	const output: OverridesRecord = {};
	if (value.promptAppend !== undefined) {
		if (value.promptAppend === null) output.promptAppend = null;
		else if (typeof value.promptAppend === "string" && value.promptAppend.length <= 200_000) output.promptAppend = value.promptAppend;
		else throw new OpError("bad-request", "overrides.promptAppend 非法");
	}
	if (value.skills !== undefined) {
		if (!isPlainObject(value.skills)) throw new OpError("bad-request", "overrides.skills 必须是对象");
		output.skills = {
			...(value.skills.mode !== undefined ? { mode: readMode(value.skills.mode, "overrides.skills.mode") } : {}),
			...(value.skills.enabled !== undefined ? { enabled: readStringArray(value.skills.enabled, "overrides.skills.enabled") } : {}),
			...(value.skills.disabled !== undefined ? { disabled: readStringArray(value.skills.disabled, "overrides.skills.disabled") } : {}),
		};
	}
	if (value.agentsMd !== undefined) {
		if (!isPlainObject(value.agentsMd)) throw new OpError("bad-request", "overrides.agentsMd 必须是对象");
		output.agentsMd = {
			...(value.agentsMd.disabled !== undefined
				? { disabled: readStringArray(value.agentsMd.disabled, "overrides.agentsMd.disabled") }
				: {}),
		};
	}
	if (value.mcp !== undefined) {
		if (!isPlainObject(value.mcp)) throw new OpError("bad-request", "overrides.mcp 必须是对象");
		output.mcp = {
			...(value.mcp.mode !== undefined ? { mode: readMode(value.mcp.mode, "overrides.mcp.mode") } : {}),
			...(value.mcp.servers !== undefined ? { servers: readStringArray(value.mcp.servers, "overrides.mcp.servers") } : {}),
			...(value.mcp.disabled !== undefined ? { disabled: readStringArray(value.mcp.disabled, "overrides.mcp.disabled") } : {}),
			...(value.mcp.disabledTools !== undefined
				? { disabledTools: readStringMap(value.mcp.disabledTools, "overrides.mcp.disabledTools") }
				: {}),
			...(value.mcp.knownTools !== undefined
				? { knownTools: readStringMap(value.mcp.knownTools, "overrides.mcp.knownTools") }
				: {}),
		};
	}
	if (value.projectMcp !== undefined) {
		if (!isPlainObject(value.projectMcp)) throw new OpError("bad-request", "overrides.projectMcp 必须是对象");
		const project = value.projectMcp as Record<string, unknown>;
		output.projectMcp = {
			root: readString(project, "root", {
				required: true,
				max: 4096,
				allowAbsolutePath: true,
			})!,
			fileHash: readString(project, "fileHash", { required: true, max: 64 })!,
			started: readStringArray(project.started, "overrides.projectMcp.started", 50, 32),
			connected: readStringArray(project.connected, "overrides.projectMcp.connected", 50, 32),
		};
	}
	if (value.pluginTools !== undefined) {
		if (!isPlainObject(value.pluginTools)) throw new OpError("bad-request", "overrides.pluginTools 必须是对象");
		output.pluginTools = {
			...(value.pluginTools.mode !== undefined
				? { mode: readMode(value.pluginTools.mode, "overrides.pluginTools.mode") }
				: {}),
			...(value.pluginTools.groups !== undefined
				? { groups: readStringArray(value.pluginTools.groups, "overrides.pluginTools.groups") }
				: {}),
			...(value.pluginTools.disabled !== undefined
				? { disabled: readStringArray(value.pluginTools.disabled, "overrides.pluginTools.disabled") }
				: {}),
			...(value.pluginTools.disabledTools !== undefined
				? { disabledTools: readStringMap(value.pluginTools.disabledTools, "overrides.pluginTools.disabledTools") }
				: {}),
		};
	}
	return output;
}

/**
 * 读取可选的人设档案绑定参数。
 *
 * @returns `undefined`＝调用方没提供；`null`＝不指定、跟随上层；字符串＝显式档案。
 */
function readOptionalPromptId(args: Record<string, unknown>, key = "promptId"): string | null | undefined {
	if (args[key] === undefined) return undefined;
	if (args[key] === null) return null;
	const raw = readString(args, key, { max: 100 }) ?? "";
	return raw === "" ? null : raw;
}

/** 校验人设档案存在且未删除。 */
function assertPromptSelectable(store: StoreLike, promptId: string | null): void {
	if (promptId === null) return;
	const prompt = store.getPrompt(promptId);
	if (prompt === undefined || prompt.deletedAt !== undefined) {
		throw new OpError("not-found", `人设档案不存在或已删除：${promptId}`);
	}
}

/** 列出会话相关层。 */
function layersOfSession(store: StoreLike, sessionId: string, cwd: string | undefined): { session?: LayerRecord; workspace?: LayerRecord; global?: LayerRecord } {
	const globalLayer = store.getLayer("global", "global");
	const workspace = cwd === undefined ? undefined : store.getLayer("workspace", workspaceKey(cwd));
	const session = store.getLayer("session", sessionId);
	return {
		...(session !== null && session !== undefined ? { session } : {}),
		...(workspace !== null && workspace !== undefined ? { workspace } : {}),
		...(globalLayer !== null && globalLayer !== undefined ? { global: globalLayer } : {}),
	};
}

/** 层预演的固定口径说明：只含本插件贡献的段。 */
const LAYER_PREVIEW_NOTE = "只含本插件贡献的段；宿主装配（技能目录、MCP 段等）不在此预览";

/**
 * 无 Agent 的层预演：按该层已保存配置（可带草稿覆盖）投射本插件贡献的提示词段。
 *
 * 不注册 scope、不写会话层、不读会话快照；`effective` 供界面展示「跟随 / 覆盖」后的
 * 选择结果。只渲染人设三位置——技能目录、MCP 段与指令文件属于宿主装配，不在预览内。
 *
 * @param store - 存储层。
 * @param scope - 目标层作用域。
 * @param layer - 已保存的层记录。
 * @param cwdArg - 调用方指定的 cwd（工作区层缺省用层里记录的 cwd）。
 * @param draft - 未保存的草稿覆盖（整块字段替换）。
 * @param draftPromptId - 未保存的草稿人设档案；`undefined`＝用层里已保存的值。
 */
function previewLayer(
	store: StoreLike,
	scope: "global" | "workspace",
	layer: LayerRecord | null,
	key: string,
	cwdArg: string | undefined,
	draft: OverridesRecord | undefined,
	draftPromptId: string | null | undefined,
) {
	// 新建草稿还没有层文件：按空层计算上层合并结果，供编辑中的「跟随」展示。
	const saved: LayerRecord = layer ?? { scope, key, planId: null, promptId: null, overrides: {}, updatedAt: new Date().toISOString() };
	const mergedLayer: LayerRecord = {
		...saved,
		...(draftPromptId !== undefined ? { promptId: draftPromptId } : {}),
		...(draft === undefined ? {} : { overrides: { ...saved.overrides, ...draft } }),
	};
	const global = scope === "global" ? mergedLayer : (store.getLayer("global", "global") ?? undefined);
	const workspace = scope === "workspace" ? mergedLayer : undefined;
	const effective = mergeEffective({
		...(global === undefined ? {} : { global }),
		...(workspace === undefined ? {} : { workspace }),
		getPlan: (id) => store.getPlan(id),
	});
	const cwd = scope === "workspace" ? (cwdArg ?? mergedLayer.cwd ?? "") : (cwdArg ?? "");
	const prompt = effective.promptId === null ? undefined : store.getPrompt(effective.promptId);
	const vars = {
		cwd,
		model: "",
		provider: "",
		session: "",
		workspace: "",
		date: new Date().toISOString().slice(0, 10),
	};
	const parts = prompt === undefined || prompt.deletedAt !== undefined
		? []
		: placementPreviewSections(prompt.placement, prompt.body, "", (text) => renderTemplate(text, vars));
	const text = parts.map((part) => part.text).filter((part) => part.trim() !== "").join("\n\n");
	return {
		mode: "layer",
		sections: parts.map((part) => ({
			name: part.name,
			order: part.order,
			// 与 session / prompt-only 模式同一口径：来源只给归属。
			source: "prompt-scope",
			text: part.text,
			chars: part.text.length,
			tokens: estimateTokens(part.text),
			enabled: true,
			readonly: false,
		})),
		rendered: text,
		chars: text.length,
		tokens: estimateTokens(text),
		effective,
		note: LAYER_PREVIEW_NOTE,
		...(layer === null ? { unsaved: true } : {}),
	};
}

/**
 * 项目 MCP 的预览说明：临时连接了哪些 server、哪些连不上、哪些保存后会断开。
 *
 * 临时连接会执行项目声明的本地命令（装配结束即断开、不写配置），必须在预览里写明；
 * 保存后才会断开、因此被排除的段同样要说明，否则用户会以为预览漏了内容。
 */
function projectMcpPreviewNote(preview: {
	connected: readonly string[];
	failed: ReadonlyArray<{ name: string; message: string }>;
	hidden: readonly string[];
}): string | undefined {
	const parts: string[] = [];
	if (preview.connected.length > 0) {
		parts.push(`为展示 MCP 段，预览临时连接了项目 MCP：${preview.connected.join("、")}（装配结束已断开，不写配置）。`);
	}
	if (preview.failed.length > 0) {
		parts.push(`项目 MCP 预览连接失败：${preview.failed.map((item) => `${item.name}（${item.message}）`).join("；")}。`);
	}
	if (preview.hidden.length > 0) {
		parts.push(`保存后会断开：${preview.hidden.join("、")}；预览已排除它们的 MCP 段。`);
	}
	return parts.length === 0 ? undefined : parts.join(" ");
}

/** 注册运行时 op。 */
export function registerRuntimeOps(registry: OpRegistry, deps: RuntimeOpDeps): void {
	const { runtime, store, config } = deps;
	const assertWritable = (): void => {
		if (config.locked) throw new OpError("locked", "插件处于只读模式（locked=true），写操作被拒绝");
	};
	/**
	 * 项目 MCP 的连接状态属于会话能力的一部分：会话开始后与提示词、技能、MCP 名单
	 * 一样定型，不允许再改连。
	 */
	const assertSessionUnfrozen = (sessionId: string): void => {
		if (!runtime.isFrozen(sessionId)) return;
		throw new OpError("locked", "本会话已开始对话，项目 MCP 的连接状态已锁定；如需不同配置，请新建会话。");
	};

	// 活性来自宿主注册表，接管来自 bindings：两者分别返回，不合并成单一布尔。
	// 会话层额外按宿主会话清单对账：找不到对应会话的层标记 `orphaned`，由界面单独分组清理。
	registry.register("overview", async () => {
		const agents = runtime.liveAgents();
		const presence = await runtime.sessionPresence();
		const marked = markOrphanSessionLayers(store.listLayers(), presence);
		return {
			plugin: "dsh-prompt-scope",
			dataDir: deps.dataDir,
			locked: config.locked,
			promptMode: config.promptMode,
			agents: agents.map((agent) => ({
				sessionId: String(agent.id),
				cwd: runtime.cwdOf(agent),
				bound: runtime.isBound(agent),
			})),
			// 与存活集合求交：宿主先删注册表再派发 agent/disposed，期间 bindings 还没减，
			// 直接数 bindings 会让「已接管」短暂超过「运行中」。
			bound: agents.filter((agent) => runtime.isBound(agent)).length,
			layers: marked.layers,
			/** 无主会话层 id；界面据此渲染「已删除的会话」分组。 */
			orphaned: marked.orphaned,
			/** `unknown` 表示无法读取会话清单，本次不做孤儿判定。 */
			reconcile: presence.known ? "ok" : "unknown",
		};
	});

	registry.register("session.agents", () => ({
		items: runtime.liveAgents().map((agent) => {
			const effective = runtime.effective(agent);
			return {
				sessionId: String(agent.id),
				cwd: effective.cwd,
				planId: effective.config.sources.planId,
				bound: runtime.isBound(agent),
			};
		}),
	}));

	registry.register("session.state", (args) => {
		const sessionId = readSessionId(args);
		// 冻结是会话层属性，与活性无关：会话结束、插件重启后仍然有效。
		const frozen = runtime.isFrozen(sessionId);
		const agent = runtime.liveAgentOf(sessionId);
		if (agent === undefined) {
			const cwd = readString(args, "cwd", { max: 4096 });
			return {
				active: false,
				bound: false,
				frozen,
				layers: layersOfSession(store, sessionId, cwd),
			};
		}
		const effective = runtime.effective(agent);
		return {
			active: true,
			bound: runtime.isBound(agent),
			frozen,
			sessionId,
			cwd: effective.cwd,
			prompt: effective.prompt ?? null,
			effective: effective.config,
			layers: layersOfSession(store, sessionId, effective.cwd),
		};
	});

	registry.register("session.set", async (args) => {
		assertWritable();
		const sessionId = readSessionId(args);
		// 配置在会话开始（用户发出第一条消息）后冻结，此后只能预览不能修改：
		// 中途改任何能力项都会在下一轮装配改变本插件负责的系统提示词段；DSH 以追加的
		// 系统更新表达变化，缓存影响取决于路由，因此冻结时机取更早的一侧。
		if (runtime.isFrozen(sessionId)) {
			throw new OpError("locked", "本会话已开始对话，配置已锁定，不能再修改。如需不同配置，请新建会话。");
		}
		// null = 显式不使用能力方案；undefined = 本次不改动（同样落到 null）。
		const planId = args.planId === null || args.planId === undefined
			? null
			: readString(args, "planId", { required: true, max: 100 })!;
		// 人设档案与能力方案并列、独立绑定在会话层；undefined/null 都表示「不指定、跟随上层」。
		const promptId = readOptionalPromptId(args) ?? null;
		assertPromptSelectable(store, promptId);
		const overrides = readOverrides(args.overrides);
		if (planId !== null && store.getPlan(planId) === undefined) {
			throw new OpError("not-found", `能力方案不存在：${planId}`);
		}
		// 存活即写运行时层（配置是「合并结果」，不依赖是否已接管）；未接管时 refresh 无操作，
		// 覆盖在 attach 成功那一刻才真正生效。
		const agent = runtime.liveAgentOf(sessionId);
		if (agent !== undefined) {
			const layer = runtime.setSessionLayer(agent, planId, promptId, overrides);
			// 改了配置必须同步重算快照：快照是该会话生效配置的唯一权威副本，
			// 不刷新则装配仍读旧值，用户的操作等于没生效。
			runtime.refreshSnapshot(agent, planId, planId !== null && Object.keys(overrides).length > 0);
			runtime.refreshSession(sessionId);
			const effective = runtime.effective(agent).config;
			// 浏览器端按会话缓存技能目录；保存后主动失效，避免 `/` 菜单继续展示旧名单。
			runtime.notifyClientSkillCatalog(sessionId, effective.sources.planId);
			// 项目 MCP 的启动/连接随这次保存落地：等对账结束再返回，面板刷新看到的就是
			// 连接结果而不是「进行中」。层已经写完，等待只影响响应时机。
			await runtime.projectMcp.awaitPending(agent);
			return { layer, effective };
		}
		const cwd = readString(args, "cwd", { max: 4096 });
		// 未运行的会话同样要带快照落盘：层一旦存在，装配就只读快照，
		// 缺快照会等到下次接管才按当时的上层配置补齐，可能已不是保存时的值。
		const layer = runtime.setSessionLayerOffline(sessionId, planId, promptId, overrides, cwd);
		runtime.notifyClientSkillCatalog(sessionId, planId);
		return { layer };
	});

	registry.register("session.reset", (args) => {
		assertWritable();
		const sessionId = readSessionId(args);
		// 冻结不可逆：允许重置等于允许绕过冻结，原则失效（见需求书 FR-15）。
		if (runtime.isFrozen(sessionId)) {
			throw new OpError("locked", "本会话已开始对话，配置已锁定，不能恢复默认。如需不同配置，请新建会话。");
		}
		// 清层与活性无关：会话已结束时也要能清掉历史层（store 是唯一数据源）。
		store.clearLayer("session", sessionId);
		runtime.refreshSession(sessionId);
		runtime.notifyClientSkillCatalog(sessionId, null);
		return { ok: true };
	});

	/**
	 * 清理已删除会话留下的会话层（软删除进回收站）。
	 *
	 * 与 `session.reset` 的区别：这里**不受冻结限制**——冻结保护的是活跃会话已定型的配置，
	 * 而会话已经不存在；但必须在 Host 侧重算会话清单，确认目标确实无主，
	 * 不能相信客户端传来的标记（会话可能在两次请求之间被恢复）。
	 */
	registry.register("session.prune", async (args) => {
		assertWritable();
		const sessionIds = readStringArray(args.sessionIds, "sessionIds", 500, 200);
		if (sessionIds.length === 0) throw new OpError("bad-request", "至少提供一个会话 id");
		const presence = await runtime.sessionPresence(true);
		if (!presence.known) {
			throw new OpError("unavailable", "暂时无法读取宿主会话清单，不能确认哪些配置已无主；请稍后重试。");
		}
		const live = new Set(runtime.liveAgents().map((agent) => String(agent.id)));
		const cleaned: string[] = [];
		const skipped: Array<{ sessionId: string; reason: "running" | "exists" | "missing" }> = [];
		for (const sessionId of sessionIds) {
			if (live.has(sessionId)) {
				skipped.push({ sessionId, reason: "running" });
				continue;
			}
			if (presence.ids.has(sessionId)) {
				skipped.push({ sessionId, reason: "exists" });
				continue;
			}
			if (!store.moveLayerToTrash("session", sessionId)) {
				skipped.push({ sessionId, reason: "missing" });
				continue;
			}
			cleaned.push(sessionId);
		}
		runtime.invalidateSessionPresence();
		return { cleaned, skipped };
	});

	registry.register("session.prepare", (args) => {
		assertWritable();
		const cwd = readString(args, "cwd", { required: true, max: 4096, allowAbsolutePath: true })!;
		const planId = args.planId === null || args.planId === undefined
			? null
			: readString(args, "planId", { max: 100 })!;
		const promptId = readOptionalPromptId(args) ?? null;
		assertPromptSelectable(store, promptId);
		const overrides = readOverrides(args.overrides);
		if (planId !== null && store.getPlan(planId) === undefined) {
			throw new OpError("not-found", `能力方案不存在：${planId}`);
		}
		const token = `pending-${String(Date.now())}-${Math.random().toString(36).slice(2, 10)}`;
		const record = runtime.prepareSelection({ cwd, planId, promptId, overrides, token });
		return { item: record };
	});

	registry.register("session.pending", () => ({ items: runtime.pendingSelections() }));

	registry.register("settings.get", () => {
		const effective = runtime.skillSources();
		const stored = store.getSkillSettings();
		const skillMarkets = mergeDefaultSkillMarkets(stored?.skillMarkets ?? []);
		// 默认自带 skills.sh、SkillsMP、Tessl 三个市场：即使从未保存过设置也返回它们，
		// 老用户已保存的来源保持原样，只补上缺失的默认市场。
		const settings = stored === null
			? {
				skillRoots: [],
				agentsRoots: [],
				disabledSkillSources: [],
				disabledInstructionSources: [],
				disabledPluginToolSources: [],
				projectMcp: { enabled: false },
				skillMarkets,
				updatedAt: "",
			}
			: { ...stored, skillMarkets };
		return {
			deployment: {
				extraSkillRoots: [...config.extraSkillRoots],
				extraAgentsRoots: [...config.extraAgentsRoots],
				disabledSkillSources: [...config.disabledSkillSources],
				disabledInstructionSources: [...config.disabledInstructionSources],
			},
			settings,
			effective,
			// DSH 自身提供的技能根：插件不重复扫描，通过父 scope 读取。
			hostRoots: hostSkillRoots(deps.dataDir),
			// 全部来源（含插件补充与运行时注册），按 rank 升序；面板据此一次性渲染。
			knownSources: skillSourceLabels(deps.dataDir),
			// 每个来源标签的目录说明：面板按 rank 顺序展示，行内直接带排除勾选。
			sourceRoots: skillSourceRoots(deps.dataDir),
			// 指令来源：DSH 默认读哪些 AGENTS.md/CLAUDE.md，加上本插件补充的目录。
			instructionSources: instructionSourceList(),
		};
	});

	registry.register("settings.save", (args) => {
		assertWritable();
		const item = store.saveSkillSettings(args);
		runtime.refreshAllSkillCatalogs();
		return { settings: item, effective: runtime.skillSources() };
	});

	registry.register("catalog.skills", async (args) => {
		const sessionId = readString(args, "sessionId", { max: 200 });
		const agent = sessionId === undefined ? undefined : runtime.liveAgentOf(sessionId);
		if (sessionId !== undefined && agent === undefined) {
			throw new OpError("not-active", `会话不在运行中：${sessionId}`);
		}
		// 无会话（配置页）时必须给一个中性解析根：`dsh web` 的进程 cwd 是用户的启动目录，
		// 按它解析项目级来源会把用户主目录当成仓库根，把 `~/.agents/skills` 的技能错标成
		// `project-agents`（user-agents 因 rank 更低而显示「没有技能」）。默认取 `$DSH_HOME`，
		// 它下面通常没有 `.agents/skills`；需要核查项目级技能时由调用方显式传 cwd。
		const cwd = agent !== undefined
			? runtime.cwdOf(agent)
			: (readString(args, "cwd", { max: 4096, allowAbsolutePath: true }) ?? resolveDshHome());
		const items = await skillsCatalog(runtime, agent, cwd);
		// 技能列表按来源分组展示：组顺序与组说明都取自同一张来源表。
		return { items, cwd, sources: skillSourceList(deps.dataDir) };
	});

	// op 名受 `createOpRegistry()` 的 `/^[a-z][a-z0-9]*(?:\.[a-z][a-z0-9-]*)*$/` 约束：
	// 段内只能小写字母、数字与连字符，不能驼峰。
	registry.register("catalog.plugin-tools", async () => ({
		// 全集（全局 + 所有预设 + 存活 Agent）：管理页、能力方案与会话面板共用同一张归属表，
		// 否则核心工具只会在会话里出现；会话面板据此把本会话拿不到的小组标成「当前会话未提供」。
		items: pluginToolSources(runtime, listInstalledPlugins(), await runtime.allToolDefinitions()),
	}));

	registry.register("catalog.mcp", async (args) => {
		const sessionId = readString(args, "sessionId", { max: 200 });
		const cwd = readString(args, "cwd", { max: 4096, allowAbsolutePath: true });
		const agent = sessionId === undefined ? undefined : runtime.liveAgentOf(sessionId);
		if (sessionId !== undefined && agent === undefined) {
			throw new OpError("not-active", `会话不在运行中：${sessionId}`);
		}
		// 管理页（无会话）要看到已被全局排除的组才能取消排除；会话面板不展示它们。
		const servers = await mcpCatalog(runtime, agent, { includeExcluded: agent === undefined });
		// 工作区层预演：无会话时按 cwd 附上项目 `.mcp.json` 的只读发现结果（不连接）。
		const project = agent === undefined && cwd !== undefined ? runtime.projectMcp.viewForCwd(cwd) : undefined;
		// PTC 根下模型只能直接调用 run_code：面板据此提示「其余工具在程序里调用」。
		return {
			servers,
			ptc: agent !== undefined && runtime.isPtcSession(agent),
			...(project === undefined ? {} : { project }),
		};
	});

	// 项目 .mcp.json：发现只读；启动/连接状态只在 session.set 里随会话配置一起固化，
	// 面板上的勾选在保存前只是草稿。管理页的发现开关走 settings.save。
	registry.register("mcp.discovery", (args) => {
		const sessionId = readString(args, "sessionId", { max: 200 });
		// 无会话的层预演：按 cwd 只读发现，不连接、不写自动连接。
		if (sessionId === undefined) {
			const cwd = readString(args, "cwd", { required: true, max: 4096, allowAbsolutePath: true })!;
			return { discovery: runtime.projectMcp.viewForCwd(cwd) };
		}
		const agent = runtime.liveAgentOf(sessionId);
		if (agent === undefined) throw new OpError("not-active", `会话不在运行中：${sessionId}`);
		// `planId` 是面板里尚未保存的方案：按它预览「保存后」的启动/连接状态。
		return { discovery: runtime.projectMcp.view(agent, readOptionalPlanId(args)) };
	});

	// 重试不改任何配置：只对「已保存状态要求连接、但上次挂载失败」的 server 再试一次。
	registry.register("mcp.discovery.retry", async (args) => {
		assertWritable();
		const sessionId = readSessionId(args);
		const agent = runtime.liveAgentOf(sessionId);
		if (agent === undefined) throw new OpError("not-active", `会话不在运行中：${sessionId}`);
		assertSessionUnfrozen(sessionId);
		const names = readStringArray(args.names, "names", 50, 32);
		if (names.length === 0) throw new OpError("bad-request", "names 不能为空");
		await runtime.projectMcp.retry(agent, names);
		return { discovery: runtime.projectMcp.view(agent) };
	});

	registry.register("catalog.agents", async (args) => {
		const sessionId = readString(args, "sessionId", { max: 200 });
		const cwd = readString(args, "cwd", { max: 4096, allowAbsolutePath: true });
		const disabled = args.disabled === undefined ? [] : readStringArray(args.disabled, "disabled", 500, 4096);
		const agent = sessionId === undefined ? undefined : runtime.liveAgentOf(sessionId);
		if (sessionId !== undefined && agent === undefined) {
			throw new OpError("not-active", `会话不在运行中：${sessionId}`);
		}
		// 带读取序号、来源标签与重复标记：面板据此分组，并把「同一份内容只发一次」写明。
		if (agent !== undefined) return { items: await runtime.agentsFileItems(agent) };
		// 无会话的层预演：按工作区 cwd 解析宿主指令链与插件追加目录；全局层没有 cwd，
		// 用中性根 `$DSH_HOME` 解析，只会有用户级两条根与插件追加目录。
		const root = cwd ?? resolveDshHome();
		return { items: await runtime.agentsFileItemsForCwd(root, disabled) };
	});

	registry.register("preview.prompt", async (args) => {
		// 层预演：无 Agent，按作用域层（可带草稿覆盖）投射本插件贡献的段。
		const previewScope = readString(args, "scope", { max: 20 });
		if (previewScope !== undefined) {
			if (previewScope !== "global" && previewScope !== "workspace") {
				throw new OpError("bad-request", "scope 只支持 global / workspace");
			}
			const cwdArg = readString(args, "cwd", { max: 4096, allowAbsolutePath: true });
			// workspace 层可由 cwd 推导 key；global 层固定 "global"。空串按「未提供」处理。
			const keyArg = readString(args, "key", { max: 200 });
			const key = keyArg === undefined || keyArg === ""
				? (previewScope === "workspace"
					? (cwdArg === undefined ? "" : workspaceKey(cwdArg))
					: "global")
				: keyArg;
			if (key === "") {
				throw new OpError("bad-request", "工作区层预览需要 key 或 cwd");
			}
			const draft = args.draft === undefined || args.draft === null ? undefined : readOverrides(args.draft);
			const draftPromptId = readOptionalPromptId(args, "draftPromptId");
			// 层文件不存在（新建草稿）时按空层计算，返回 `unsaved: true` 供界面提示。
			return previewLayer(store, previewScope, store.getLayer(previewScope, key) ?? null, key, cwdArg, draft, draftPromptId);
		}
		// 原有两种模式：sessionId（真实装配）或 promptId（档案预演，供编辑器预览）。
		const sessionId = readString(args, "sessionId", { max: 200 });
		const promptId = args.promptId === undefined || args.promptId === null
			? undefined
			: readString(args, "promptId", { max: 100 });
		const append = args.append === undefined || args.append === null
			? undefined
			: readString(args, "append", { max: 200_000 });
		// 保存前预览：客户端送来「保存后会生效」的草稿，不写会话层，仅按草稿重算本次装配。
		const draftPlanId = args.planId === undefined || args.planId === null
			? undefined
			: readString(args, "planId", { max: 100 });
		const draft = args.draft === undefined || args.draft === null ? undefined : readOverrides(args.draft);
		// 草稿里选定的人设档案（与上面的 promptId 预演参数分开：那是「按某档案文本预览」）。
		const draftPromptId = readOptionalPromptId(args, "draftPromptId");
		// 草稿里打开的项目 MCP：预览要临时连一次，才能拿到 server 的 instructions 段。
		// `undefined`＝不是草稿预览（按真实装配）；`[]`＝草稿里全部关闭。
		const draftProjectMcp = args.projectMcp === undefined
			? undefined
			: readStringArray(args.projectMcp, "projectMcp", 50, 32);
		const isDraftPreview = draft !== undefined || draftPlanId !== undefined || draftPromptId !== undefined;
		if (isDraftPreview && sessionId === undefined) {
			throw new OpError("bad-request", "草稿预览需要 sessionId");
		}
		if (sessionId === undefined) {
			if (promptId === undefined) throw new OpError("bad-request", "预览需要 sessionId 或 promptId");
			const prompt = store.getPrompt(promptId);
			if (prompt === undefined || prompt.deletedAt !== undefined) {
				throw new OpError("not-found", `人设档案不存在或已删除：${promptId}`);
			}
			const vars = {
				cwd: readString(args, "cwd", { max: 4096, allowAbsolutePath: true }) ?? process.cwd(),
				model: "",
				provider: "",
				session: "",
				workspace: "",
				date: new Date().toISOString().slice(0, 10),
			};
			const parts = placementPreviewSections(
				prompt.placement,
				prompt.body,
				append ?? "",
				(text) => renderTemplate(text, vars),
			);
			const text = parts.map((part) => part.text).filter((part) => part.trim() !== "").join("\n\n");
			return {
				mode: "prompt-only",
				sections: parts.map((part) => ({
					name: part.name,
					order: part.order,
					// 与 session 模式同一口径：来源只给归属，界面自行追加「本插件注入」标注。
					source: "prompt-scope",
					text: part.text,
					chars: part.text.length,
					tokens: estimateTokens(part.text),
					enabled: true,
					readonly: false,
				})),
				rendered: text,
				chars: text.length,
				tokens: estimateTokens(text),
				effective: null,
			};
		}
		// 真实装配必须包含本插件贡献，因此要求「已接管」而非仅仅「存活」；
		// 未接管时若返回装配，会与同一响应的 effective 自相矛盾。
		const agent = runtime.liveAgentOf(sessionId);
		if (agent === undefined) {
			throw new OpError("not-active", "预览需要该会话正在运行");
		}
		if (!runtime.isBound(agent)) {
			throw new OpError("not-bound", "会话在运行，但本插件尚未接管该会话，真实装配暂不可预览");
		}
		const effective = runtime.effective(agent);
		let overrideText: string | undefined;
		if (promptId !== undefined || append !== undefined) {
			const selected = promptId === undefined ? undefined : store.getPrompt(promptId);
			if (promptId !== undefined && (selected === undefined || selected.deletedAt !== undefined)) {
				throw new OpError("not-found", `人设档案不存在或已删除：${promptId}`);
			}
			const body = selected === undefined ? (effective.prompt?.body ?? "") : selected.body;
			const tail = append !== undefined ? append : effective.config.promptAppend;
			const vars = runtime.templateVars(agent, effective.cwd);
			overrideText = [renderTemplate(body, vars), tail.trim() === "" ? "" : renderTemplate(tail, vars)]
				.filter((part) => part.trim() !== "")
				.join("\n\n");
		}
		// 草稿预览：装配期临时把配置读成草稿，所有 section/provider/waterfall
		// 自动按草稿生效；不写会话层，装配结束即恢复，绝不污染真实会话。
		const runPreview = (hidden: readonly string[], assembleScope?: ScopeKey): Promise<PreviewResult> => previewPrompt(
			runtime,
			agent,
			overrideText === undefined ? {} : { profileText: overrideText },
			{
				...(hidden.length === 0 ? {} : { hiddenMcpServers: hidden }),
				...(assembleScope === undefined ? {} : { assembleScope }),
			},
		);
		// 项目 MCP 的开关还在草稿里：临时连接「保存后会打开」的 server（只用于装配，
		// 不进本会话、不写层），草稿关掉的已挂载项只从结果里排除。
		const preview = isDraftPreview
			? await runtime.withDraftConfig(agent, draftPlanId, draftPromptId, draft, () => runtime.projectMcp.withPreviewServers(agent, draftProjectMcp, runPreview))
			: { result: await runPreview([], undefined), connected: [], failed: [], hidden: [] };
		const effectiveConfig: EffectiveConfigRecord = effective.config;
		const note = projectMcpPreviewNote(preview);
		return {
			...preview.result,
			mode: "session",
			effective: effectiveConfig,
			...(note === undefined ? {} : { note }),
		};
	});

	// 指令预览：与提示词预览分开——指令是 durable user 消息，不是 system prompt 段。
	// 按当前配置推算（含草稿里的禁用改动），不等会话先发一次请求。
	registry.register("preview.instructions", async (args) => {
		const sessionId = readString(args, "sessionId", { max: 200 });
		const disabled = args.disabled === undefined
			? undefined
			: readStringArray(args.disabled, "disabled", 500, 4096);
		// 无会话的层预演：按 cwd 解析（全局层用中性根），与 catalog.agents 同一口径。
		if (sessionId === undefined) {
			const cwd = readString(args, "cwd", { max: 4096, allowAbsolutePath: true }) ?? resolveDshHome();
			return runtime.previewInstructionsForCwd(cwd, disabled);
		}
		const agent = runtime.liveAgentOf(sessionId);
		if (agent === undefined) throw new OpError("not-active", `会话不在运行中：${sessionId}`);
		return runtime.previewInstructions(agent, disabled);
	});

	registry.register("data.purge", (args) => {
		assertWritable();
		if (args.confirm !== "DELETE") throw new OpError("bad-request", "清理数据需要 confirm: 'DELETE'");
		store.purgeAll();
		// 设置与技能数据一起清空后，重置扫描缓存并让所有活跃会话重新发现。
		runtime.refreshAllSkillCatalogs();
		return { ok: true };
	});
}
