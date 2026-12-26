/**
 * 会话面板的纯数据推导：生效配置 → 草稿 → `session.set` 覆盖项。
 *
 * `session.set` 会用提交的 overrides 整份替换会话层，因此保存时必须把用户
 * 未改动的既有覆盖一并带上；否则第二次保存（dirty 已复位）或只改一个字段
 * 都会把其余覆盖清空，表现为“再点一次保存就回到保存前”。
 *
 * MCP 选择分两个独立子域：`mcp`（真实 server）与 `pluginTools`（插件工具组）。
 * 草稿里 `serverEnabled`/`toolEnabled` 只描述真实 server，`pluginEnabled` 只描述
 * 插件组；两个 dirty 标记也独立，互不覆盖。
 *
 * 项目 `.mcp.json` 的开关（继承＝连接、显式方案＝启动并连接）同样是草稿：勾选只改
 * `projectMcp.switches`，点保存时才随 `session.set` 一起写进会话层。
 *
 * 与 React 解耦，便于单元测试。
 *
 * @module dsh-prompt-scope/client/session-draft
 */
import type { AgentSession, AgentsFileInfo, EffectiveConfig, McpServerInfo, Overrides, Plan, PlanMcp, PlanPluginTools, PluginToolSourceInfo, PreparedSelection, ProjectMcpDiscovery, PromptProfile, ScopeLayer, SelectionMode, SessionStateResult, SkillRootInfo, SkillSummary } from "./types.ts";
import { disabledInstructionPaths } from "./instruction-groups.ts";
import { pluginGroupOf } from "./plugin-groups.ts";

/** 面板加载到的全部数据。 */
export interface PanelData {
	state: SessionStateResult;
	plans: Plan[];
	prompts: PromptProfile[];
	skills: SkillSummary[];
	/** 技能来源表：分组排序取这里（旧版 Host 缺省时为空）。 */
	sources: SkillRootInfo[];
	servers: McpServerInfo[];
	/** 会话是否运行在 PTC 根注册表下（`catalog.mcp` 的 `ptc`）。 */
	mcpPtc?: boolean;
	pending: PreparedSelection[];
	agents: AgentSession[];
	/** AGENTS.md 等指令文件清单。 */
	instructionFiles: AgentsFileInfo[];
	/**
	 * 插件工具来源表（`catalog.plugin-tools`）：只用于把伪 server `plugin:<组名>`
	 * 按插件归并成卡，不参与勾选与保存；取不到时缺省，面板退回一组一卡。
	 */
	pluginSources?: PluginToolSourceInfo[];
	/** 项目 `.mcp.json` 发现结果；旧版 Host 无该 op 时缺省。 */
	projectMcp?: ProjectMcpDiscovery;
	skillsError?: string;
	mcpError?: string;
	projectMcpError?: string;
	pendingError?: string;
}

/** 面板草稿：从生效配置复制一份，用户改动后按需提交覆盖项。 */
export interface PanelDraft {
	/** 会话绑定能力方案；空串＝不绑定。 */
	planId: string;
	/** 会话独立选择的人设档案；空串＝不指定、跟随上层。 */
	promptId: string;
	promptAppend: string;
	/** 技能启用模式：all=全部启用，only=只启用勾选项。 */
	skillMode: SelectionMode;
	/** 技能勾选：true＝本会话启用。 */
	skillEnabled: Record<string, boolean>;
	/** 真实 MCP server 的启用模式。 */
	mcpMode: SelectionMode;
	/** 真实 MCP server 勾选：true＝本会话启用。 */
	serverEnabled: Record<string, boolean>;
	/** 真实 MCP server 的工具勾选：false＝隐藏。 */
	toolEnabled: Record<string, Record<string, boolean>>;
	/** 插件工具组的启用模式。 */
	pluginMode: SelectionMode;
	/** 插件工具组勾选：按组名，true＝本会话启用。 */
	pluginEnabled: Record<string, boolean>;
	/** AGENTS.md 勾选：false＝本会话禁用该文件。 */
	instructionEnabled: Record<string, boolean>;
	/** 项目 MCP 开关草稿。 */
	projectMcp: ProjectMcpDraft;
	/** 覆盖项是否被用户改动（决定保存时是否覆盖该项）。 */
	dirty: { promptAppend: boolean; skills: boolean; mcp: boolean; pluginTools: boolean; agentsMd: boolean; projectMcp: boolean };
	/** 会话前选择使用的工作区目录。 */
	prepareCwd: string;
}

/** 项目 MCP 草稿：开关、已保存基线与文件绑定。 */
export interface ProjectMcpDraft {
	/** server 名 → 开关是否打开（继承＝连接；显式方案＝启动并连接）。 */
	switches: Record<string, boolean>;
	/** 同一批 server 在已保存配置下解析出的开关状态；与 `switches` 不同即未保存改动。 */
	saved: Record<string, boolean>;
	/** 保存时随开关一起写入会话层的文件绑定；没有项目文件时缺省。 */
	file?: { root: string; fileHash: string };
}

/**
 * 由一份项目 MCP 视图推导开关草稿。
 *
 * 基线取 `shouldConnect`（已保存状态解析出的「本会话是否应当连接」）：继承会话的开关
 * 只覆盖工作区已启动的 server，显式方案会话的开关覆盖全部可连项。
 */
export function projectMcpDraftOf(view: ProjectMcpDiscovery | undefined): ProjectMcpDraft {
	if (view === undefined || view.root === undefined || view.fileHash === undefined) {
		return { switches: {}, saved: {} };
	}
	const saved: Record<string, boolean> = {};
	for (const item of view.items) saved[item.name] = item.shouldConnect;
	return { switches: { ...saved }, saved, file: { root: view.root, fileHash: view.fileHash } };
}

/** 用一份视图重置项目 MCP 草稿（方案切换后的预览到达时用）。 */
export function withProjectMcp(draft: PanelDraft, view: ProjectMcpDiscovery | undefined): PanelDraft {
	return { ...draft, projectMcp: projectMcpDraftOf(view), dirty: { ...draft.dirty, projectMcp: false } };
}

/** 项目 MCP 开关是否有未保存改动。 */
export function isProjectMcpDirty(draft: PanelDraft | undefined): boolean {
	return draft !== undefined && !sameBoolMap(draft.projectMcp.switches, draft.projectMcp.saved);
}

/** 会话层：新返回结构优先 `layers.session`，兼容旧的 `layer` 字段。 */
export function sessionLayerOf(state: SessionStateResult): ScopeLayer | null {
	return state.layers?.session ?? state.layer ?? null;
}

/** 空真实 MCP 选择。 */
export const EMPTY_MCP: PlanMcp = { mode: "all", servers: [], disabled: [], disabledTools: {} };

/** 空插件工具组选择。 */
export const EMPTY_PLUGIN_TOOLS: PlanPluginTools = { mode: "all", groups: [], disabled: [], disabledTools: {} };

/** 目录里的真实 MCP server。 */
export function realServersOf(data: PanelData): McpServerInfo[] {
	return data.servers.filter((server) => server.kind !== "plugin");
}

/** 目录里的插件工具组（伪 server）。 */
export function pluginServersOf(data: PanelData): McpServerInfo[] {
	return data.servers.filter((server) => server.kind === "plugin");
}

/** 真实 server 在当前选择下是否启用。 */
function realServerChecked(mcp: PlanMcp, name: string): boolean {
	if (mcp.disabled.includes(name)) return false;
	if (mcp.mode === "all") return true;
	return mcp.servers.includes(name);
}

/** 插件组在当前选择下是否启用。 */
function pluginGroupChecked(pluginTools: PlanPluginTools, group: string): boolean {
	if (pluginTools.disabled.includes(group)) return false;
	if (pluginTools.mode === "all") return true;
	return pluginTools.groups.includes(group);
}

/**
 * 草稿相对已保存配置是否有未保存改动。
 *
 * 除 dirty 字段外，`planId` / `promptId` 与初始值不同也算改动（切换能力方案走
 * previewDraft，不设置 dirty；人设档案独立选择）。`prepareCwd` 属于会话前选择，
 * 不是会话配置，不计入。
 */
export function isDraftDirty(draft: PanelDraft | undefined, data: PanelData | undefined): boolean {
	if (draft === undefined || data === undefined) return false;
	// 只认会话层显式绑定的方案：没有会话层或未绑定时一律视为 ""（继承由界面标识），
	// 否则草稿从 "" 起算会被误判成「切换了方案」。
	const savedPlanId = sessionLayerOf(data.state)?.planId ?? "";
	if (draft.planId !== savedPlanId) return true;
	const savedPromptId = sessionLayerOf(data.state)?.promptId ?? "";
	if (draft.promptId !== savedPromptId) return true;
	const saved = draftOf(data, draft.prepareCwd);
	return draft.promptAppend !== saved.promptAppend
		|| draft.skillMode !== saved.skillMode
		|| !sameBoolMap(draft.skillEnabled, saved.skillEnabled)
		|| draft.mcpMode !== saved.mcpMode
		|| !sameBoolMap(draft.serverEnabled, saved.serverEnabled)
		|| !sameNestedBoolMap(draft.toolEnabled, saved.toolEnabled)
		|| draft.pluginMode !== saved.pluginMode
		|| !sameBoolMap(draft.pluginEnabled, saved.pluginEnabled)
		|| !sameBoolMap(draft.instructionEnabled, saved.instructionEnabled)
		|| isProjectMcpDirty(draft);
}

/** 两张布尔表是否等价（键集合与值都相同）。 */
function sameBoolMap(left: Record<string, boolean>, right: Record<string, boolean>): boolean {
	const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
	for (const key of keys) if (left[key] !== right[key]) return false;
	return true;
}

/** 两层布尔表是否等价。 */
function sameNestedBoolMap(left: Record<string, Record<string, boolean>>, right: Record<string, Record<string, boolean>>): boolean {
	const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
	for (const key of keys) {
		if (!sameBoolMap(left[key] ?? {}, right[key] ?? {})) return false;
	}
	return true;
}

/** 会话未显式绑定方案时实际继承的来源。 */
export interface InheritedPlan {
	/** 提供方案的层：工作区优先于全局。 */
	scope: "workspace" | "global";
	planId: string;
}

/**
 * 解析会话实际继承的能力方案来源。
 *
 * 只应在「会话没有显式绑定方案」时使用：优先级 workspace > global，与三层合并一致。
 * 某层的 `planId` 为空视为该层没配置方案，继续向上一层找。
 */
export function inheritedPlanOf(data: PanelData): InheritedPlan | undefined {
	const layers = data.state.layers;
	const workspacePlanId = layers?.workspace?.planId;
	if (workspacePlanId !== null && workspacePlanId !== undefined) {
		return { scope: "workspace", planId: workspacePlanId };
	}
	const globalPlanId = layers?.global?.planId;
	if (globalPlanId !== null && globalPlanId !== undefined) {
		return { scope: "global", planId: globalPlanId };
	}
	return undefined;
}

/** 会话未独立指定人设档案时实际继承的来源。 */
export interface InheritedPrompt {
	/** 提供人设档案的层：工作区优先于全局。 */
	scope: "workspace" | "global";
	promptId: string;
}

/**
 * 解析会话实际继承的人设档案来源。
 *
 * 与能力方案同一优先级：workspace > global；某层 promptId 为空视为未指定，继续向上。
 */
export function inheritedPromptOf(data: PanelData): InheritedPrompt | undefined {
	const layers = data.state.layers;
	const workspacePromptId = layers?.workspace?.promptId;
	if (workspacePromptId !== null && workspacePromptId !== undefined) {
		return { scope: "workspace", promptId: workspacePromptId };
	}
	const globalPromptId = layers?.global?.promptId;
	if (globalPromptId !== null && globalPromptId !== undefined) {
		return { scope: "global", promptId: globalPromptId };
	}
	return undefined;
}

/** 由生效配置与目录推导草稿。 */
export function draftOf(data: PanelData, previousCwd: string): PanelDraft {
	const effective: EffectiveConfig | undefined = data.state.effective;
	const sessionLayer = sessionLayerOf(data.state);
	const layers = data.state.layers;
	// 旧版 Host 的技能选择没有显式 mode：按「enabled 非空=白名单」兜底，保持旧语义。
	const skillMode: SelectionMode = effective?.skills.mode
		?? ((effective?.skills.enabled ?? []).length > 0 ? "only" : "all");
	const skillEnabled: Record<string, boolean> = {};
	for (const skill of data.skills) {
		const enabledList = effective?.skills.enabled ?? [];
		const disabledList = effective?.skills.disabled ?? [];
		// 目录里的 enabled 是 Host 计算出的当前生效值；缺失时再按名单推导。
		skillEnabled[skill.name] = skill.enabled ?? (disabledList.includes(skill.name)
			? false
			: skillMode === "only" ? enabledList.includes(skill.name) : true);
	}
	const mcp = effective?.mcp ?? EMPTY_MCP;
	const pluginTools = effective?.pluginTools ?? EMPTY_PLUGIN_TOOLS;
	const serverEnabled: Record<string, boolean> = {};
	const toolEnabled: Record<string, Record<string, boolean>> = {};
	const pluginEnabled: Record<string, boolean> = {};
	for (const server of data.servers) {
		if (server.kind === "plugin") {
			const group = pluginGroupOf(server);
			pluginEnabled[group] = server.enabled ?? pluginGroupChecked(pluginTools, group);
			continue;
		}
		const checked = server.enabled ?? realServerChecked(mcp, server.name);
		serverEnabled[server.name] = checked;
		const disabledTools = new Set(mcp.disabledTools[server.name] ?? []);
		const perTool: Record<string, boolean> = {};
		for (const tool of server.tools) perTool[tool.name] = tool.enabled ?? (checked && !disabledTools.has(tool.name));
		toolEnabled[server.name] = perTool;
	}
	const instructionEnabled: Record<string, boolean> = {};
	for (const file of data.instructionFiles) instructionEnabled[file.displayPath] = file.enabled;
	normalizeInstructionGroups(data, instructionEnabled);
	return {
		instructionEnabled,
		// 只记录「本会话显式绑定」的方案：没有会话层或会话层未绑定时一律留空，
		// 由界面按上层方案显示「继承」标识；保存时以生效配置为基线，不会清空继承内容。
		planId: sessionLayer?.planId ?? "",
		// 同理：只记录本会话显式指定的人设档案，空串由界面显示继承来源。
		promptId: sessionLayer?.promptId ?? "",
		// 追加文本是三层合并后的结果（不只看会话层），否则工作区/全局层的追加文本
		// 在面板里会显示为空，用户无法看到当前实际生效的文案。
		promptAppend: effective?.promptAppend ?? "",
		skillMode,
		skillEnabled,
		mcpMode: mcp.mode,
		serverEnabled,
		toolEnabled,
		pluginMode: pluginTools.mode,
		pluginEnabled,
		projectMcp: projectMcpDraftOf(data.projectMcp),
		dirty: { promptAppend: false, skills: false, mcp: false, pluginTools: false, agentsMd: false, projectMcp: false },
		prepareCwd: layers?.workspace?.cwd ?? previousCwd,
	};
}

/** 计算 `session.set` 的覆盖项：在既有覆盖上应用本次改动。 */
export function overridesOf(data: PanelData, draft: PanelDraft): Overrides | undefined {
	// 会话层整份替换：以现有覆盖为底，未改动的字段原样带回去。
	const overrides: Overrides = { ...(sessionLayerOf(data.state)?.overrides ?? {}) };
	if (draft.dirty.promptAppend) overrides.promptAppend = draft.promptAppend === "" ? null : draft.promptAppend;
	if (draft.dirty.skills) {
		const checked = data.skills.filter((skill) => draft.skillEnabled[skill.name] !== false).map((skill) => skill.name);
		const unchecked = data.skills.filter((skill) => draft.skillEnabled[skill.name] === false).map((skill) => skill.name);
		// 两种模式各自只写一个名单：all 用 disabled 表达排除项，only 用 enabled 表达启用项。
		overrides.skills = draft.skillMode === "only"
			? { mode: "only", enabled: checked, disabled: [] }
			: { mode: "all", enabled: [], disabled: unchecked };
	}
	if (draft.dirty.agentsMd) {
		// 全局来源排除优先于会话层：不把被排除来源的路径写进覆盖，取消全局排除后自动恢复。
		overrides.agentsMd = { disabled: disabledInstructionPaths(data.instructionFiles, draft.instructionEnabled) };
	}
	if (draft.dirty.mcp) overrides.mcp = mcpOverrideOf(data, draft);
	if (draft.dirty.pluginTools) overrides.pluginTools = pluginToolsOverrideOf(data, draft);
	if (draft.dirty.projectMcp && draft.projectMcp.file !== undefined) {
		const on = Object.keys(draft.projectMcp.switches).filter((name) => draft.projectMcp.switches[name] === true);
		overrides.projectMcp = {
			root: draft.projectMcp.file.root,
			fileHash: draft.projectMcp.file.fileHash,
			// 显式方案：启动与连接是同一个开关；继承：启动由工作区层决定，会话层只写连接。
			started: draft.planId === "" ? [] : on,
			connected: on,
		};
	}
	return Object.keys(overrides).length === 0 ? undefined : overrides;
}

/** 真实 MCP 覆盖项：按 mode 生成名单；目录缺失时保留既有配置。 */
function mcpOverrideOf(data: PanelData, draft: PanelDraft): NonNullable<Overrides["mcp"]> {
	const real = realServersOf(data);
	const existing = data.state.effective?.mcp ?? EMPTY_MCP;
	const disabledTools: Record<string, string[]> = {};
	for (const server of real) {
		const hidden = server.tools.filter((tool) => draft.toolEnabled[server.name]?.[tool.name] === false).map((tool) => tool.name);
		if (hidden.length > 0) disabledTools[server.name] = hidden;
	}
	// 目录外 server 的既有工具禁用保留，避免目录临时不可用时丢配置。
	for (const [serverName, tools] of Object.entries(existing.disabledTools)) {
		if (!real.some((server) => server.name === serverName)) disabledTools[serverName] = tools;
	}
	// 目录不可用：原样保留既有配置，避免把整份选择误清空。
	if (real.length === 0) {
		return {
			mode: existing.mode,
			servers: [...existing.servers],
			disabled: [...existing.disabled],
			disabledTools,
		};
	}
	if (draft.mcpMode === "only") {
		const servers = real.filter((server) => draft.serverEnabled[server.name] !== false).map((server) => server.name);
		// 目录外的既有禁用项保留；目录内由名单表达，不再重复写 disabled。
		const disabled = existing.disabled.filter((name) => !real.some((server) => server.name === name));
		return { mode: "only", servers, disabled, disabledTools };
	}
	const known = new Set<string>(real.map((server) => server.name));
	for (const name of existing.servers) known.add(name);
	for (const name of existing.disabled) known.add(name);
	// 目录外既有停用项保留：目录暂时不可见时不能把它当成「已重新启用」。
	const disabled = new Set(existing.disabled.filter((name) => !real.some((server) => server.name === name)));
	for (const name of known) if (draft.serverEnabled[name] === false) disabled.add(name);
	return { mode: "all", servers: [], disabled: [...disabled], disabledTools };
}

/** 插件工具组覆盖项：按 mode 生成名单；目录缺失时保留既有配置。 */
function pluginToolsOverrideOf(data: PanelData, draft: PanelDraft): NonNullable<Overrides["pluginTools"]> {
	const plugins = pluginServersOf(data);
	const existing = data.state.effective?.pluginTools ?? EMPTY_PLUGIN_TOOLS;
	const groups = plugins.map((server) => pluginGroupOf(server));
	if (plugins.length === 0) {
		return {
			mode: existing.mode,
			groups: [...existing.groups],
			disabled: [...existing.disabled],
			disabledTools: { ...existing.disabledTools },
		};
	}
	if (draft.pluginMode === "only") {
		const picked = groups.filter((group) => draft.pluginEnabled[group] !== false);
		const disabled = existing.disabled.filter((group) => !groups.includes(group));
		return { mode: "only", groups: picked, disabled, disabledTools: { ...existing.disabledTools } };
	}
	const known = new Set<string>(groups);
	for (const group of existing.groups) known.add(group);
	for (const group of existing.disabled) known.add(group);
	const disabled = new Set(existing.disabled.filter((group) => !groups.includes(group)));
	for (const group of known) if (draft.pluginEnabled[group] === false) disabled.add(group);
	return { mode: "all", groups: [], disabled: [...disabled], disabledTools: { ...existing.disabledTools } };
}

/** 层合并顺序：从粗到细；与 Host 的三层覆盖累加规则一致。 */
const LAYER_MERGE_ORDER = ["global", "workspace", "session"] as const;

/** 把一层 overrides 累加到目标（字段级；mcp 的工具映射按 server 合并）。 */
function applyOverrides(target: Overrides, next: Overrides | undefined): void {
	if (next === undefined) return;
	if (next.promptAppend !== undefined) target.promptAppend = next.promptAppend;
	if (next.skills !== undefined) {
		target.skills = { ...target.skills, ...next.skills };
		// 旧层只给名单不给 mode：显式 enabled 非空=白名单，空=不限。
		if (next.skills.mode === undefined && next.skills.enabled !== undefined) {
			target.skills.mode = next.skills.enabled.length > 0 ? "only" : "all";
		}
	}
	if (next.agentsMd !== undefined) target.agentsMd = { disabled: [...(next.agentsMd.disabled ?? [])] };
	if (next.mcp !== undefined) {
		target.mcp = {
			...target.mcp,
			...next.mcp,
			disabled: next.mcp.disabled ?? target.mcp?.disabled,
			disabledTools: { ...target.mcp?.disabledTools, ...next.mcp.disabledTools },
		};
	}
	if (next.pluginTools !== undefined) {
		target.pluginTools = {
			...target.pluginTools,
			...next.pluginTools,
			disabled: next.pluginTools.disabled ?? target.pluginTools?.disabled,
			disabledTools: { ...target.pluginTools?.disabledTools, ...next.pluginTools.disabledTools },
		};
	}
}

/** 本地合并真实 MCP 选择：与 Host 的 `mergeMcp` 同规则，仅供面板预览。 */
function mergeMcpLocal(base: PlanMcp, override: Partial<PlanMcp> | undefined): PlanMcp {
	const mode = override?.mode ?? base.mode;
	return {
		mode,
		servers: mode === "all" ? [] : [...(override?.servers ?? base.servers)],
		disabled: [...(override?.disabled ?? base.disabled)],
		disabledTools: { ...base.disabledTools, ...override?.disabledTools },
	};
}

/** 本地合并插件工具组选择。 */
function mergePluginToolsLocal(base: PlanPluginTools, override: Partial<PlanPluginTools> | undefined): PlanPluginTools {
	const mode = override?.mode ?? base.mode;
	return {
		mode,
		groups: mode === "all" ? [] : [...(override?.groups ?? base.groups)],
		disabled: [...(override?.disabled ?? base.disabled)],
		disabledTools: { ...base.disabledTools, ...override?.disabledTools },
	};
}

/**
 * 按「目标能力方案 + 三层已保存覆盖」重算面板草稿。
 *
 * 切换能力方案是整体选择：**未保存的字段改动不参与预览**，否则切到新方案后
 * 技能 / MCP / AGENTS.md 仍被旧改动覆盖，看起来像「切了方案却没反应」。
 * 会话层只叠加已保存的 `overrides`，与保存后重算快照的输入保持一致——下面每个
 * 控件显示的就是「点保存后会生效的样子」，用户不用先保存再回看。
 * 项目 MCP 开关同样丢弃：目标方案下的基线要等 Host 按该方案重算（`mcp.discovery`
 * 带 `planId` 预览），到货后由 {@link withProjectMcp} 重建。
 *
 * @param data - 面板数据。
 * @param draft - 当前草稿（只取 `prepareCwd` 等非配置字段）；未保存改动会被丢弃。
 * @param planId - 目标能力方案；空串表示不绑定。
 * @returns 更新后的草稿（`planId`、各控件显示值；dirty 标记全部复位）。
 */
export function previewDraft(data: PanelData, draft: PanelDraft, planId: string): PanelDraft {
	// 空串＝切回「继承」：此时生效方案来自工作区/全局层，预览必须按那份方案算，
	// 否则会把继承配置展示成「空方案 + 覆盖」，与保存后的实际结果不一致。
	const resolvedPlanId = planId === "" ? inheritedPlanOf(data)?.planId ?? "" : planId;
	const plan = resolvedPlanId === "" ? undefined : data.plans.find((candidate) => candidate.id === resolvedPlanId);
	// 只叠加已保存的三层覆盖：未保存改动属于旧方案，切换时丢弃。
	const overrides: Overrides = {};
	const layers = data.state.layers;
	const byScope: Record<string, Overrides | undefined> = {
		global: layers?.global?.overrides,
		workspace: layers?.workspace?.overrides,
		session: layers?.session?.overrides,
	};
	for (const scope of LAYER_MERGE_ORDER) applyOverrides(overrides, byScope[scope]);

	const baseSkills = plan?.skills ?? { mode: "all" as const, enabled: [], disabled: [] };
	// 旧方案没有 mode：按 enabled 是否非空兜底；层覆盖同样支持旧数据只给名单。
	const skillMode: SelectionMode = overrides.skills?.mode
		?? (overrides.skills?.enabled !== undefined
			? (overrides.skills.enabled.length > 0 ? "only" : "all")
			: (baseSkills.mode ?? (baseSkills.enabled.length > 0 ? "only" : "all")));
	const skillWhitelist = new Set(overrides.skills?.enabled ?? baseSkills.enabled);
	const skillBlacklist = new Set(overrides.skills?.disabled ?? baseSkills.disabled);
	const skillEnabled: Record<string, boolean> = {};
	for (const skill of data.skills) {
		skillEnabled[skill.name] = skillBlacklist.has(skill.name)
			? false
			: skillMode === "only" ? skillWhitelist.has(skill.name) : true;
	}

	const mcp = mergeMcpLocal(plan?.mcp ?? EMPTY_MCP, overrides.mcp);
	const pluginTools = mergePluginToolsLocal(plan?.pluginTools ?? EMPTY_PLUGIN_TOOLS, overrides.pluginTools);
	const serverEnabled: Record<string, boolean> = {};
	const toolEnabled: Record<string, Record<string, boolean>> = {};
	const pluginEnabled: Record<string, boolean> = {};
	for (const server of data.servers) {
		if (server.kind === "plugin") {
			const group = pluginGroupOf(server);
			pluginEnabled[group] = pluginGroupChecked(pluginTools, group);
			continue;
		}
		const checked = realServerChecked(mcp, server.name);
		serverEnabled[server.name] = checked;
		const hidden = new Set(mcp.disabledTools[server.name] ?? []);
		const perTool: Record<string, boolean> = {};
		for (const tool of server.tools) perTool[tool.name] = checked && !hidden.has(tool.name);
		toolEnabled[server.name] = perTool;
	}

	const disabledInstructions = new Set(overrides.agentsMd?.disabled ?? plan?.agentsMd?.disabled ?? []);
	const instructionEnabled: Record<string, boolean> = {};
	for (const file of data.instructionFiles) {
		instructionEnabled[file.displayPath] = !disabledInstructions.has(file.displayPath);
	}
	normalizeInstructionGroups(data, instructionEnabled);

	return {
		...draft,
		planId,
		promptAppend: overrides.promptAppend ?? "",
		skillMode,
		skillEnabled,
		mcpMode: mcp.mode,
		serverEnabled,
		toolEnabled,
		pluginMode: pluginTools.mode,
		pluginEnabled,
		instructionEnabled,
		projectMcp: { switches: {}, saved: {} },
		// 切换方案即丢弃未保存的字段改动：下面显示的值就是保存后会落地的值。
		dirty: { promptAppend: false, skills: false, mcp: false, pluginTools: false, agentsMd: false, projectMcp: false },
	};
}

/**
 * 合并组（同内容/同真实路径只下发一份）的勾选状态必须一致。
 *
 * 以组内首领（实际下发的那份）为准，把同组其它路径拉齐：否则会出现
 * 「一份勾着、一份不勾」的假象——用户以为关掉了某份，其实 DSH 只认其中一份，
 * 保存后还会把不一致的禁用名单写进会话层。
 *
 * @param data - 面板数据（含指令清单与合并关系）。
 * @param map - 待归一化的「displayPath → 是否启用」表（原地修改）。
 */
function normalizeInstructionGroups(data: PanelData, map: Record<string, boolean>): void {
	for (const file of data.instructionFiles) {
		const leader = file.mergeLeader;
		if (leader === undefined) continue;
		const state = map[leader] ?? true;
		for (const path of [leader, ...(file.mergedWith ?? [])]) map[path] = state;
	}
}
