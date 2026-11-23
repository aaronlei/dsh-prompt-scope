/**
 * 会话面板的纯数据推导：生效配置 → 草稿 → `session.set` 覆盖项。
 *
 * `session.set` 会用提交的 overrides 整份替换会话层，因此保存时必须把用户
 * 未改动的既有覆盖一并带上；否则第二次保存（dirty 已复位）或只改一个字段
 * 都会把其余覆盖清空，表现为“再点一次保存就回到保存前”。
 *
 * 与 React 解耦，便于单元测试。
 *
 * @module dsh-prompt-scope/client/session-draft
 */
import type { AgentSession, AgentsFileInfo, EffectiveConfig, McpMountInfo, McpServerInfo, Overrides, Plan, PreparedSelection, PromptProfile, ScopeLayer, SessionStateResult, SkillSummary } from "./types.ts";

/** 面板加载到的全部数据。 */
export interface PanelData {
	state: SessionStateResult;
	plans: Plan[];
	prompts: PromptProfile[];
	skills: SkillSummary[];
	servers: McpServerInfo[];
	pending: PreparedSelection[];
	agents: AgentSession[];
	/** AGENTS.md 等指令文件清单。 */
	instructionFiles: AgentsFileInfo[];
	/** 来自追加配置文件、按会话挂载的 MCP server。 */
	mcpMounts: McpMountInfo[];
	/** MCP 配置文件解析错误。 */
	mcpFileErrors: Record<string, string>;
	skillsError?: string;
	mcpError?: string;
	pendingError?: string;
}

/** 面板草稿：从生效配置复制一份，用户改动后按需提交覆盖项。 */
export interface PanelDraft {
	/** 会话绑定能力方案；空串＝不绑定。 */
	planId: string;
	promptAppend: string;
	/** 技能勾选：true＝本会话启用。 */
	skillEnabled: Record<string, boolean>;
	/** MCP server 勾选：true＝本会话启用。 */
	serverEnabled: Record<string, boolean>;
	/** MCP 工具勾选：false＝隐藏。 */
	toolEnabled: Record<string, Record<string, boolean>>;
	/** AGENTS.md 勾选：false＝本会话禁用该文件。 */
	instructionEnabled: Record<string, boolean>;
	/** 覆盖项是否被用户改动（决定保存时是否覆盖该项）。 */
	dirty: { promptAppend: boolean; skills: boolean; mcp: boolean; agentsMd: boolean };
	/** 会话前选择使用的工作区目录。 */
	prepareCwd: string;
}

/** 会话层：新返回结构优先 `layers.session`，兼容旧的 `layer` 字段。 */
export function sessionLayerOf(state: SessionStateResult): ScopeLayer | null {
	return state.layers?.session ?? state.layer ?? null;
}

/** 由生效配置与目录推导草稿。 */
export function draftOf(data: PanelData, previousCwd: string): PanelDraft {
	const effective: EffectiveConfig | undefined = data.state.effective;
	const sessionLayer = sessionLayerOf(data.state);
	const layers = data.state.layers;
	const appendOverride = sessionLayer?.overrides?.promptAppend;
	const skillEnabled: Record<string, boolean> = {};
	for (const skill of data.skills) {
		const enabledList = effective?.skills.enabled ?? [];
		const disabledList = effective?.skills.disabled ?? [];
		// 目录里的 enabled 是 Host 计算出的当前生效值；缺失时再按名单推导。
		skillEnabled[skill.name] = skill.enabled ?? (enabledList.length > 0
			? enabledList.includes(skill.name)
			: !disabledList.includes(skill.name));
	}
	const serverEnabled: Record<string, boolean> = {};
	const toolEnabled: Record<string, Record<string, boolean>> = {};
	for (const server of data.servers) {
		const whitelist = effective?.mcp.servers ?? [];
		serverEnabled[server.name] = server.enabled ?? (whitelist.length === 0 || whitelist.includes(server.name));
		const disabled = new Set(effective?.mcp.disabledTools[server.name] ?? []);
		const perTool: Record<string, boolean> = {};
		for (const tool of server.tools) perTool[tool.name] = tool.enabled ?? !disabled.has(tool.name);
		toolEnabled[server.name] = perTool;
	}
	const instructionEnabled: Record<string, boolean> = {};
	for (const file of data.instructionFiles) instructionEnabled[file.displayPath] = file.enabled;
	return {
		instructionEnabled,
		// 会话层未绑定时回填合并来源里的能力方案，保存时显式保留当前生效能力方案，避免误清空。
		planId: sessionLayer === null ? (effective?.sources?.planId ?? "") : (sessionLayer.planId ?? ""),
		promptAppend: typeof appendOverride === "string" ? appendOverride : "",
		skillEnabled,
		serverEnabled,
		toolEnabled,
		dirty: { promptAppend: false, skills: false, mcp: false, agentsMd: false },
		prepareCwd: layers?.workspace?.cwd ?? previousCwd,
	};
}

/** 计算 `session.set` 的覆盖项：在既有覆盖上应用本次改动。 */
export function overridesOf(data: PanelData, draft: PanelDraft): Overrides | undefined {
	// 会话层整份替换：以现有覆盖为底，未改动的字段原样带回去。
	const overrides: Overrides = { ...(sessionLayerOf(data.state)?.overrides ?? {}) };
	if (draft.dirty.promptAppend) overrides.promptAppend = draft.promptAppend === "" ? null : draft.promptAppend;
	if (draft.dirty.skills) {
		const whitelistMode = (data.state.effective?.skills.enabled ?? []).length > 0;
		const checked = data.skills.filter((skill) => draft.skillEnabled[skill.name] !== false).map((skill) => skill.name);
		const unchecked = data.skills.filter((skill) => draft.skillEnabled[skill.name] === false).map((skill) => skill.name);
		overrides.skills = whitelistMode ? { enabled: checked, disabled: [] } : { enabled: [], disabled: unchecked };
	}
	if (draft.dirty.agentsMd) {
		const disabled = data.instructionFiles
			.filter((file) => draft.instructionEnabled[file.displayPath] === false)
			.map((file) => file.displayPath);
		overrides.agentsMd = { disabled };
	}
	if (draft.dirty.mcp) {
		const checked = data.servers.filter((server) => draft.serverEnabled[server.name] !== false).map((server) => server.name);
		const disabledTools: Record<string, string[]> = {};
		for (const server of data.servers) {
			const hidden = server.tools.filter((tool) => draft.toolEnabled[server.name]?.[tool.name] === false).map((tool) => tool.name);
			if (hidden.length > 0) disabledTools[server.name] = hidden;
		}
		// 保留目录外 server 的禁用的工具，避免目录临时不可用时丢配置。
		for (const [serverName, tools] of Object.entries(data.state.effective?.mcp.disabledTools ?? {})) {
			if (!data.servers.some((server) => server.name === serverName)) disabledTools[serverName] = tools;
		}
		overrides.mcp = { servers: checked, disabledTools };
	}
	return Object.keys(overrides).length === 0 ? undefined : overrides;
}
