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
import type { AgentSession, AgentsFileInfo, EffectiveConfig, McpServerInfo, Overrides, Plan, PluginToolSourceInfo, PreparedSelection, PromptProfile, ScopeLayer, SessionStateResult, SkillRootInfo, SkillSummary } from "./types.ts";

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

/**
 * 草稿相对已保存配置是否有未保存改动。
 *
 * 除 dirty 字段外，`planId` 与初始值不同也算改动（切换能力方案走 previewDraft，
 * 不设置 dirty）。`prepareCwd` 属于会话前选择，不是能力方案配置，不计入。
 */
export function isDraftDirty(draft: PanelDraft | undefined, data: PanelData | undefined): boolean {
	if (draft === undefined || data === undefined) return false;
	// 只认会话层显式绑定的方案：没有会话层或未绑定时一律视为 ""（继承由界面标识），
	// 否则草稿从 "" 起算会被误判成「切换了方案」。
	const savedPlanId = sessionLayerOf(data.state)?.planId ?? "";
	if (draft.planId !== savedPlanId) return true;
	const saved = draftOf(data, draft.prepareCwd);
	return draft.promptAppend !== saved.promptAppend
		|| !sameBoolMap(draft.skillEnabled, saved.skillEnabled)
		|| !sameBoolMap(draft.serverEnabled, saved.serverEnabled)
		|| !sameNestedBoolMap(draft.toolEnabled, saved.toolEnabled)
		|| !sameBoolMap(draft.instructionEnabled, saved.instructionEnabled);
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

/** 由生效配置与目录推导草稿。 */
export function draftOf(data: PanelData, previousCwd: string): PanelDraft {
	const effective: EffectiveConfig | undefined = data.state.effective;
	const sessionLayer = sessionLayerOf(data.state);
	const layers = data.state.layers;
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
	const serverWhitelist = effective?.mcp.servers ?? [];
	const serverBlacklist = new Set(effective?.mcp.disabled ?? []);
	for (const server of data.servers) {
		const serverChecked = !serverBlacklist.has(server.name)
			&& (serverWhitelist.length === 0 || serverWhitelist.includes(server.name));
		serverEnabled[server.name] = server.enabled ?? serverChecked;
		const disabledTools = new Set(effective?.mcp.disabledTools[server.name] ?? []);
		const perTool: Record<string, boolean> = {};
		for (const tool of server.tools) perTool[tool.name] = tool.enabled ?? (serverChecked && !disabledTools.has(tool.name));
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
		// 追加文本是三层合并后的结果（不只看会话层），否则工作区/全局层的追加文本
		// 在面板里会显示为空，用户无法看到当前实际生效的文案。
		promptAppend: effective?.promptAppend ?? "",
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
		overrides.mcp = mcpOverrideOf(data, checked, disabledTools);
	}
	return Object.keys(overrides).length === 0 ? undefined : overrides;
}

/**
 * 组装 MCP 覆盖项。
 *
 * 勾选集合用 `servers` 白名单表达；一个都不勾选时改用 `disabled` 黑名单——
 * 空白名单的语义是「不限」，无法表达「全部停用」。全部停用时把目录内与既有
 * 配置里出现过的 server 都列进去。
 */
function mcpOverrideOf(
	data: PanelData,
	checked: string[],
	disabledTools: Record<string, string[]>,
): NonNullable<Overrides["mcp"]> {
	if (checked.length > 0) return { servers: checked, disabled: [], disabledTools };
	const known = new Set<string>(data.servers.map((server) => server.name));
	for (const name of data.state.effective?.mcp.servers ?? []) known.add(name);
	for (const name of data.state.effective?.mcp.disabled ?? []) known.add(name);
	return { servers: [], disabled: [...known], disabledTools };
}

/** 层合并顺序：从粗到细；与 Host 的三层覆盖累加规则一致。 */
const LAYER_MERGE_ORDER = ["global", "workspace", "session"] as const;

/** 把一层 overrides 累加到目标（字段级；mcp 的工具映射按 server 合并）。 */
function applyOverrides(target: Overrides, next: Overrides | undefined): void {
	if (next === undefined) return;
	if (next.promptId !== undefined) target.promptId = next.promptId;
	if (next.promptAppend !== undefined) target.promptAppend = next.promptAppend;
	if (next.skills !== undefined) target.skills = { ...target.skills, ...next.skills };
	if (next.agentsMd !== undefined) target.agentsMd = { disabled: [...(next.agentsMd.disabled ?? [])] };
	if (next.mcp !== undefined) {
		target.mcp = {
			...target.mcp,
			...next.mcp,
			disabled: next.mcp.disabled ?? target.mcp?.disabled,
			disabledTools: { ...target.mcp?.disabledTools, ...next.mcp.disabledTools },
		};
	}
}

/**
 * 按「目标能力方案 + 三层已保存覆盖」重算面板草稿。
 *
 * 切换能力方案是整体选择：**未保存的字段改动不参与预览**，否则切到新方案后
 * 技能 / MCP / AGENTS.md 仍被旧改动覆盖，看起来像「切了方案却没反应」。
 * 会话层只叠加已保存的 `overrides`，与保存后重算快照的输入保持一致——下面每个
 * 控件显示的就是「点保存后会生效的样子」，用户不用先保存再回看。
 *
 * @param data - 面板数据。
 * @param draft - 当前草稿（只取 `prepareCwd` 等非配置字段）；未保存改动会被丢弃。
 * @param planId - 目标能力方案；空串表示不绑定。
 * @returns 更新后的草稿（`planId`、各控件显示值；dirty 标记全部复位）。
 */
export function previewDraft(data: PanelData, draft: PanelDraft, planId: string): PanelDraft {
	const plan = planId === "" ? undefined : data.plans.find((candidate) => candidate.id === planId);
	// 只叠加已保存的三层覆盖：未保存改动属于旧方案，切换时丢弃。
	const overrides: Overrides = {};
	const layers = data.state.layers;
	const byScope: Record<string, Overrides | undefined> = {
		global: layers?.global?.overrides,
		workspace: layers?.workspace?.overrides,
		session: layers?.session?.overrides,
	};
	for (const scope of LAYER_MERGE_ORDER) applyOverrides(overrides, byScope[scope]);

	const baseSkills = plan?.skills ?? { enabled: [], disabled: [] };
	const skillWhitelist = new Set(overrides.skills?.enabled ?? baseSkills.enabled);
	const skillBlacklist = new Set(overrides.skills?.disabled ?? baseSkills.disabled);
	const skillEnabled: Record<string, boolean> = {};
	for (const skill of data.skills) {
		skillEnabled[skill.name] = !skillBlacklist.has(skill.name)
			&& (skillWhitelist.size === 0 || skillWhitelist.has(skill.name));
	}

	const baseMcp = plan?.mcp ?? { servers: [], disabledTools: {} };
	const serverWhitelist = overrides.mcp?.servers ?? baseMcp.servers;
	const serverBlacklist = new Set(overrides.mcp?.disabled ?? baseMcp.disabled ?? []);
	const disabledTools = { ...baseMcp.disabledTools, ...overrides.mcp?.disabledTools };
	const serverEnabled: Record<string, boolean> = {};
	const toolEnabled: Record<string, Record<string, boolean>> = {};
	for (const server of data.servers) {
		serverEnabled[server.name] = !serverBlacklist.has(server.name)
			&& (serverWhitelist.length === 0 || serverWhitelist.includes(server.name));
		const hidden = new Set(disabledTools[server.name] ?? []);
		const perTool: Record<string, boolean> = {};
		for (const tool of server.tools) perTool[tool.name] = !hidden.has(tool.name);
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
		skillEnabled,
		serverEnabled,
		toolEnabled,
		instructionEnabled,
		// 切换方案即丢弃未保存的字段改动：下面显示的值就是保存后会落地的值。
		dirty: { promptAppend: false, skills: false, mcp: false, agentsMd: false },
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
