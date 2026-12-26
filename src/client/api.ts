/**
 * Host 管理接口客户端。
 *
 * 所有数据只通过 `POST /api/prompt-scope {op,args}` 获取：同源请求由浏览器自动携带
 * 会话 cookie，Host 的共享 `/api` 通道负责门禁，这里不添加额外 header。
 * 失败统一归一成 `{ ok: false, code, error }`，UI 只根据 `code` 决定提示文案。
 *
 * @module dsh-prompt-scope/client/api
 */
import { API_URL } from "./consts.ts";
import type { AgentSession, AgentsFileInfo, EffectiveConfig, InstalledSkillInfo, InstructionPreviewResult, LayerSetInput, MarketCatalogInfo, MarketSkillDetail, McpCatalogInfo, OverviewInfo, PingInfo, Plan, PlanSaveInput, PluginToolsInfo, PreparedSelection, PreviewResult, ProjectMcpDiscovery, PromptCreateInput, PromptPatch, PromptProfile, ScopeKind, ScopeLayer, SessionSetInput, SessionStateResult, SkillCatalogInfo, SkillSourcesInfo, SkillSourcesSaveInput, SkillSourcesSaveResult, TrashEntry } from "./types.ts";

/** 统一失败结构。 */
export interface ApiFailure {
	ok: false;
	/** 机器可读错误码：`network` / `locked` / `bad-request` / `http-<status>` … */
	code: string;
	/** 可读错误信息（Host 返回或本地归一化）。 */
	error: string;
}

/** 成功响应：Host 的 `{ ok: true, ...result }` 展开。 */
export type ApiResult<T> = ({ ok: true } & T) | ApiFailure;

/** 网络层失败的错误码。 */
const NETWORK_CODE = "network";

/** 响应体不是合法 JSON 的错误码。 */
const BAD_RESPONSE_CODE = "bad-response";

// --- 只读（locked）状态 -----------------------------------------------------
//
// Host 配置 `locked=true` 时所有写 op 返回 `code:'locked'`。这里维护一份进程级快照，
// 任何写过 ping/overview 或收到 locked 失败的调用都会更新它，UI 统一禁用写按钮。

/** `undefined` 表示尚未探测。 */
let lockSnapshot: boolean | undefined;

/** 锁定状态订阅者。 */
const lockListeners = new Set<() => void>();

/** 更新锁定状态并通知 UI；未变化时静默。 */
function setLocked(locked: boolean): void {
	if (lockSnapshot === locked) return;
	lockSnapshot = locked;
	for (const listener of [...lockListeners]) listener();
}

/** 读取当前的只读快照；`undefined` 表示尚未探测。 */
export function getLockSnapshot(): boolean | undefined {
	return lockSnapshot;
}

/** 订阅只读状态变化。 */
export function subscribeLock(listener: () => void): () => void {
	lockListeners.add(listener);
	return () => {
		lockListeners.delete(listener);
	};
}

/** 把任意 throw 值转成可读文本。 */
export function errorText(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/** 判断响应体是否是 Host 的错误结构。 */
function asFailure(payload: unknown): ApiFailure | undefined {
	if (payload === null || typeof payload !== "object") return undefined;
	const body = payload as { ok?: unknown; code?: unknown; error?: unknown };
	if (body.ok !== false) return undefined;
	return {
		ok: false,
		code: typeof body.code === "string" && body.code !== "" ? body.code : BAD_RESPONSE_CODE,
		error: typeof body.error === "string" ? body.error : "",
	};
}

/**
 * 调用一个 Host op。
 *
 * @param op - Host 已注册的 op 名。
 * @param args - op 参数；`undefined` 字段会被 `JSON.stringify` 丢弃，符合"未提供"语义。
 * @returns 成功时 `{ok:true, ...}`；网络、解析、业务错误一律归一成 {@link ApiFailure}。
 */
export async function postOp<T>(op: string, args: Record<string, unknown> = {}): Promise<ApiResult<T>> {
	let response: Response;
	try {
		response = await fetch(API_URL, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ op, args }),
			credentials: "same-origin",
		});
	}
	catch (error) {
		return { ok: false, code: NETWORK_CODE, error: errorText(error) };
	}

	let payload: unknown;
	try {
		payload = await response.json();
	}
	catch (error) {
		return { ok: false, code: BAD_RESPONSE_CODE, error: errorText(error) };
	}

	const failure = asFailure(payload);
	if (failure !== undefined) {
		if (failure.code === "locked") setLocked(true);
		return failure;
	}
	if (payload !== null && typeof payload === "object" && (payload as { ok?: unknown }).ok === true) {
		return payload as { ok: true } & T;
	}
	return {
		ok: false,
		code: `http-${response.status}`,
		error: `unexpected response (HTTP ${response.status})`,
	};
}

/** 探针。 */
export async function ping(): Promise<ApiResult<PingInfo>> {
	const result = await postOp<PingInfo>("ping");
	if (result.ok && result.locked !== undefined) setLocked(result.locked === true);
	return result;
}

/** 设置页概览：数据目录、锁定状态、提示词模式、已知会话与作用域层。 */
export async function overview(): Promise<ApiResult<OverviewInfo>> {
	const result = await postOp<OverviewInfo>("overview");
	if (result.ok && result.locked !== undefined) setLocked(result.locked === true);
	return result;
}

/** 人设档案。 */
export const prompts = {
	list(includeDeleted = false): Promise<ApiResult<{ items: PromptProfile[] }>> {
		return postOp("prompt.list", includeDeleted ? { includeDeleted: true } : {});
	},
	get(id: string): Promise<ApiResult<{ item: PromptProfile }>> {
		return postOp("prompt.get", { id });
	},
	create(input: PromptCreateInput): Promise<ApiResult<{ item: PromptProfile }>> {
		return postOp("prompt.create", { ...input });
	},
	update(id: string, patch: PromptPatch): Promise<ApiResult<{ item: PromptProfile }>> {
		return postOp("prompt.update", { id, patch });
	},
	duplicate(id: string): Promise<ApiResult<{ item: PromptProfile }>> {
		return postOp("prompt.duplicate", { id });
	},
	delete(id: string): Promise<ApiResult<{ item: PromptProfile }>> {
		return postOp("prompt.delete", { id });
	},
};

/** 保存前预览：不写会话层，按当前草稿装配提示词。 */
export function previewPrompt(args: {
	sessionId?: string;
	promptId?: string;
	append?: string;
	/** 保存后才会生效的能力方案；空串表示不绑定。 */
	planId?: string;
	/** 保存后才会生效的人设档案；null 表示跟随上层（会话层不指定）。 */
	draftPromptId?: string | null;
	/** 保存后才会提交的会话覆盖项。 */
	overrides?: Record<string, unknown>;
	/**
	 * 草稿里打开的项目 MCP server：预览会临时连一次，让它们的 `mcp:<server>` 段出现。
	 * 省略＝不是草稿预览（按真实装配）；空数组＝草稿里全部关闭。
	 */
	projectMcp?: readonly string[];
	/** 层预演：作用域（global / workspace），与 sessionId / promptId 三选一。 */
	scope?: "global" | "workspace";
	/** 层预演：作用域层 key；workspace 可省略、由 cwd 推导。 */
	key?: string;
	/** 层预演：解析项目级来源的 cwd（global 层可省略）。 */
	cwd?: string;
}): Promise<ApiResult<PreviewResult>> {
	const payload: Record<string, unknown> = {};
	if (args.sessionId !== undefined) payload.sessionId = args.sessionId;
	if (args.promptId !== undefined) payload.promptId = args.promptId;
	if (args.append !== undefined) payload.append = args.append;
	if (args.planId !== undefined) payload.planId = args.planId;
	if (args.draftPromptId !== undefined) payload.draftPromptId = args.draftPromptId;
	if (args.scope !== undefined) payload.scope = args.scope;
	if (args.key !== undefined && args.key !== "") payload.key = args.key;
	if (args.cwd !== undefined) payload.cwd = args.cwd;
	if (args.overrides !== undefined) payload.draft = args.overrides;
	if (args.projectMcp !== undefined) payload.projectMcp = [...args.projectMcp];
	return postOp<PreviewResult>("preview.prompt", payload);
}

/**
 * 指令预览：按当前配置推算会下发的 `AGENTS.md` / `CLAUDE.md` 消息（与提示词预览分开）。
 *
 * @param sessionId - 目标会话。
 * @param disabled - 草稿里的禁用名单（面板未保存的勾选）；缺省用会话生效配置。
 */
export function previewInstructions(
	sessionId?: string,
	disabled?: readonly string[],
	cwd?: string,
): Promise<ApiResult<InstructionPreviewResult>> {
	const payload: Record<string, unknown> = {};
	if (sessionId !== undefined) payload.sessionId = sessionId;
	if (cwd !== undefined) payload.cwd = cwd;
	if (disabled !== undefined) payload.disabled = [...disabled];
	return postOp("preview.instructions", payload);
}

/** 能力方案。 */
export const plans = {
	list(): Promise<ApiResult<{ items: Plan[] }>> {
		return postOp("plan.list", {});
	},
	get(id: string): Promise<ApiResult<{ item: Plan }>> {
		return postOp("plan.get", { id });
	},
	save(input: PlanSaveInput): Promise<ApiResult<{ item: Plan }>> {
		return postOp("plan.save", { ...input });
	},
	delete(id: string): Promise<ApiResult<{ item: Plan }>> {
		return postOp("plan.delete", { id });
	},
	duplicate(id: string): Promise<ApiResult<{ item: Plan }>> {
		return postOp("plan.duplicate", { id });
	},
};

/** 作用域层。 */
export const layers = {
	list(): Promise<ApiResult<{ items: ScopeLayer[] }>> {
		return postOp("layer.list", {});
	},
	set(input: LayerSetInput): Promise<ApiResult<{ item: ScopeLayer }>> {
		return postOp("layer.set", { ...input });
	},
	clear(scope: ScopeKind, key: string): Promise<ApiResult<{ ok: boolean }>> {
		return postOp("layer.clear", { scope, key });
	},
};

/** 会话状态与生效配置。 */
export const sessions = {
	state(sessionId: string): Promise<ApiResult<SessionStateResult>> {
		return postOp("session.state", { sessionId });
	},
	set(input: SessionSetInput): Promise<ApiResult<{ layer: ScopeLayer; effective?: EffectiveConfig }>> {
		return postOp("session.set", { ...input });
	},
	reset(sessionId: string): Promise<ApiResult<{ ok: boolean }>> {
		return postOp("session.reset", { sessionId });
	},
	/** 清理已删除会话留下的会话层：软删除进回收站，Host 会重新对账确认无主。 */
	prune(sessionIds: string[]): Promise<ApiResult<{ cleaned: string[]; skipped?: Array<{ sessionId: string; reason: string }> }>> {
		return postOp("session.prune", { sessionIds });
	},
	agents(): Promise<ApiResult<{ items: AgentSession[] }>> {
		return postOp("session.agents", {});
	},
	/** 对话开始前的选择（能力方案与人设档案）：绑定到 cwd，Host 在对应 agent 创建时消费一次。 */
	prepare(input: { cwd: string; planId?: string | null; promptId?: string | null; overrides?: SessionSetInput["overrides"] }): Promise<ApiResult<{ item: PreparedSelection }>> {
		return postOp("session.prepare", { ...input });
	},
	/** 列出尚未被消费的会话前选择。 */
	pending(): Promise<ApiResult<{ items: PreparedSelection[] }>> {
		return postOp("session.pending", {});
	},
};

/** 技能来源设置。 */
export const settings = {
	skills(): Promise<ApiResult<SkillSourcesInfo>> {
		return postOp("settings.get");
	},
	save(input: SkillSourcesSaveInput): Promise<ApiResult<SkillSourcesSaveResult>> {
		return postOp("settings.save", { ...input });
	},
};

/** 项目 `.mcp.json`：发现与重试（开关状态随 `session.set` 一起保存；管理页开关走 settings.save）。 */
export const projectMcp = {
	/**
	 * 按会话 cwd 返回发现结果与连接状态；不执行任何命令。
	 *
	 * @param planId - 面板里尚未保存的方案（`null`＝继承）：按它预览启动/连接状态，
	 *   不写任何层。省略时按已保存的方案。
	 */
	discovery(sessionId: string, planId?: string | null): Promise<ApiResult<{ discovery: ProjectMcpDiscovery }>> {
		const payload: Record<string, unknown> = { sessionId };
		if (planId !== undefined) payload.planId = planId;
		return postOp("mcp.discovery", payload);
	},
	/** 重试连接失败的 server：只按已保存状态重新对账，不改任何配置。 */
	retry(sessionId: string, names: string[]): Promise<ApiResult<{ discovery: ProjectMcpDiscovery }>> {
		return postOp("mcp.discovery.retry", { sessionId, names });
	},
};

/** 能力目录。 */
export const catalog = {
	/** 技能目录：有会话按会话 cwd 解析；配置页可传 cwd 核查项目级来源，缺省用 Host 的中性根。 */
	skills(sessionId?: string, cwd?: string): Promise<ApiResult<SkillCatalogInfo>> {
		const payload: Record<string, unknown> = {};
		if (sessionId !== undefined) payload.sessionId = sessionId;
		if (cwd !== undefined) payload.cwd = cwd;
		return postOp("catalog.skills", payload);
	},
	mcp(sessionId?: string, cwd?: string): Promise<ApiResult<McpCatalogInfo>> {
		const payload: Record<string, unknown> = {};
		if (sessionId !== undefined) payload.sessionId = sessionId;
		if (cwd !== undefined) payload.cwd = cwd;
		return postOp("catalog.mcp", payload);
	},
	/**
	 * 插件工具来源：按已安装插件包归属，带工具说明与全局排除态。
	 *
	 * 始终是全集（全局 + 所有 DSH 预设 + 存活 Agent）：核心工具注册在 Agent 预设层，
	 * 只按全局注册表建表会让它们归属不到插件；会话面板再按 `catalog.mcp` 的会话视图
	 * 标出本会话拿不到的小组。
	 */
	pluginTools(): Promise<ApiResult<PluginToolsInfo>> {
		return postOp("catalog.plugin-tools");
	},
	/** AGENTS.md 等指令文件清单（与 AGENTS.md 的"会话 agent 列表"无关）。 */
	instructionFiles(
		sessionId?: string,
		cwd?: string,
		disabled?: readonly string[],
	): Promise<ApiResult<{ items: AgentsFileInfo[] }>> {
		const payload: Record<string, unknown> = {};
		if (sessionId !== undefined) payload.sessionId = sessionId;
		if (cwd !== undefined) payload.cwd = cwd;
		if (disabled !== undefined) payload.disabled = [...disabled];
		return postOp("catalog.agents", payload);
	},
};

/** Skills 市场 / 技能库：来源列表走 settings（`skillMarkets`），这里负责浏览与安装。 */
export const market = {
	/** 已安装的技能（含来源记录）。 */
	installed(): Promise<ApiResult<{ items: InstalledSkillInfo[] }>> {
		return postOp("market.installed", {});
	},
	/** 浏览一个来源的目录；`query` 为空时返回默认目录（skills.sh 为榜单页）。 */
	catalog(input: {
		sourceId: string;
		query?: string;
		page?: number;
		pageSize?: number;
		refresh?: boolean;
	}): Promise<ApiResult<MarketCatalogInfo>> {
		const payload: Record<string, unknown> = { sourceId: input.sourceId };
		if (input.query !== undefined && input.query !== "") payload.query = input.query;
		if (input.page !== undefined) payload.page = input.page;
		if (input.pageSize !== undefined) payload.pageSize = input.pageSize;
		if (input.refresh === true) payload.refresh = true;
		return postOp("market.catalog", payload);
	},
	/** 读取一个条目的预览详情：SKILL.md 原文与文件清单（不安装）。 */
	detail(input: { sourceId: string; skillId: string }): Promise<ApiResult<MarketSkillDetail>> {
		return postOp("market.detail", { sourceId: input.sourceId, skillId: input.skillId });
	},
	/** 安装一个市场条目；同名技能已存在时需要 `overwrite: true` 覆盖。 */
	install(input: {
		sourceId: string;
		skillId: string;
		overwrite?: boolean;
	}): Promise<ApiResult<{ item: InstalledSkillInfo }>> {
		const payload: Record<string, unknown> = { sourceId: input.sourceId, skillId: input.skillId };
		if (input.overwrite === true) payload.overwrite = true;
		return postOp("market.install", payload);
	},
	/** 卸载一个由本插件安装的技能。 */
	uninstall(name: string): Promise<ApiResult<{ ok: boolean }>> {
		return postOp("market.uninstall", { name });
	},
};

/** 回收站。 */
export const trash = {
	list(): Promise<ApiResult<{ items: TrashEntry[] }>> {
		return postOp("trash.list", {});
	},
	restore(ref: unknown): Promise<ApiResult<Record<string, unknown>>> {
		return postOp("trash.restore", { ref });
	},
	/** 永久删除一条（不可恢复）。 */
	delete(ref: unknown): Promise<ApiResult<{ ref: string }>> {
		return postOp("trash.delete", { ref });
	},
	clear(): Promise<ApiResult<{ ok: boolean }>> {
		return postOp("trash.clear", {});
	},
};

/** 数据清理（需显式确认字符串）。 */
export function purgeAll(): Promise<ApiResult<{ ok: boolean }>> {
	return postOp("data.purge", { confirm: "DELETE" });
}
