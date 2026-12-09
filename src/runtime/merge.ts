/**
 * 作用域合并：session > workspace > global。
 *
 * 纯函数，便于单测；不读写文件。
 *
 * MCP 选择分两个独立子域：`mcp`（真实 server）与 `pluginTools`（插件工具组）。
 * 两者各自带 `mode`，互不影响；`disabled` 在各自域内恒优先。
 *
 * @module dsh-prompt-scope/runtime/merge
 */
import { isAllowed } from "../shared.ts";
import type {
	AgentsMdSelection,
	EffectiveConfigRecord,
	LayerRecord,
	McpSelection,
	OverridesRecord,
	PlanRecord,
	PluginToolsSelection,
	ScopeName,
	SelectionMode,
	SkillSelection,
} from "./types.ts";

/** 空技能选择：全部启用（新技能默认开）。 */
const EMPTY_SKILLS: SkillSelection = { mode: "all", enabled: [], disabled: [] };

/** 空真实 MCP 选择：全部启用、无禁用项。 */
const EMPTY_MCP: McpSelection = { mode: "all", servers: [], disabled: [], disabledTools: {} };

/** 空插件工具组选择：全部启用、无禁用项。 */
const EMPTY_PLUGIN_TOOLS: PluginToolsSelection = { mode: "all", groups: [], disabled: [], disabledTools: {} };

/** 空指令文件禁用名单。 */
const EMPTY_AGENTS_MD: AgentsMdSelection = { disabled: [] };

/** 合并上下文：层与能力方案查询。 */
export interface MergeInput {
	global?: LayerRecord | null | undefined;
	workspace?: LayerRecord | null | undefined;
	session?: LayerRecord | null | undefined;
	getPlan: (id: string) => PlanRecord | undefined;
}

/** 从粗到细的层顺序。 */
const LAYER_ORDER: readonly ScopeName[] = ["global", "workspace", "session"];

/**
 * 合并三层作用域，得到会话生效配置。
 *
 * @param input - 三层记录与能力方案查询。
 * @returns 生效配置。
 */
export function mergeEffective(input: MergeInput): EffectiveConfigRecord {
	const layers = LAYER_ORDER
		.map((scope) => input[scope])
		.filter((layer): layer is LayerRecord => layer !== null && layer !== undefined);

	// 从最细到最粗找到第一个「显式绑定」了能力方案的层。
	// `planId === null` 表示该层没有绑定方案、跟随上层，不能挡住更粗层的方案：
	// 否则「会话层未绑定 → 继承工作区/全局方案」与「工作区层未绑定 → 继承全局方案」
	// 都不成立（会话/工作区层一旦存在就会把上层方案吃掉）。
	let planId: string | null = null;
	let hasPlan = false;
	for (let index = layers.length - 1; index >= 0; index -= 1) {
		const layer = layers[index]!;
		if (layer.planId !== undefined && layer.planId !== null) {
			planId = layer.planId;
			hasPlan = true;
			break;
		}
	}
	const plan = planId === null ? undefined : input.getPlan(planId);
	const overrides: OverridesRecord = {};
	for (const layer of layers) {
		applyOverrides(overrides, layer.overrides);
	}
	const baseSkills = plan?.skills ?? EMPTY_SKILLS;
	const baseMcp = plan?.mcp ?? EMPTY_MCP;
	const basePluginTools = plan?.pluginTools ?? EMPTY_PLUGIN_TOOLS;
	const baseAgentsMd = plan?.agentsMd ?? EMPTY_AGENTS_MD;
	return {
		promptId: overrides.promptId !== undefined ? overrides.promptId : (plan?.promptId ?? null),
		promptAppend: overrides.promptAppend ?? "",
		skills: mergeSkills(baseSkills, overrides.skills),
		mcp: mergeMcp(baseMcp, overrides.mcp),
		pluginTools: mergePluginTools(basePluginTools, overrides.pluginTools),
		agentsMd: {
			disabled: [...(overrides.agentsMd?.disabled ?? baseAgentsMd.disabled)],
		},
		sources: {
			planId: hasPlan ? planId : null,
			sessionLayer: input.session !== undefined,
			workspaceLayer: input.workspace !== undefined,
			globalLayer: input.global !== undefined,
		},
	};
}

/** 逐字段合并覆盖（后者覆盖前者）。 */
function applyOverrides(target: OverridesRecord, next: OverridesRecord | undefined): void {
	if (next === undefined) return;
	if (next.promptId !== undefined) target.promptId = next.promptId;
	if (next.promptAppend !== undefined) target.promptAppend = next.promptAppend;
	if (next.skills !== undefined) target.skills = { ...target.skills, ...next.skills };
	if (next.agentsMd !== undefined) {
		target.agentsMd = { disabled: [...(next.agentsMd.disabled ?? [])] };
	}
	if (next.mcp !== undefined) {
		target.mcp = {
			...target.mcp,
			...next.mcp,
			disabled: next.mcp.disabled ?? target.mcp?.disabled,
			disabledTools: { ...target.mcp?.disabledTools, ...next.mcp.disabledTools },
			knownTools: { ...target.mcp?.knownTools, ...next.mcp.knownTools },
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

/**
 * 合并技能名单。
 *
 * `mode` 缺省时按旧语义推断：覆盖层显式给了 `enabled` 时，非空=only、空=all；
 * 只覆盖 `disabled` 时继承基准的 `mode` 与 `enabled`，不把上层白名单意外清空。
 * 结果不与入参共享引用。
 */
function mergeSkills(base: SkillSelection, override: Partial<SkillSelection> | undefined): SkillSelection {
	// 旧方案/旧快照没有 `mode`：按 enabled 是否非空兜底。
	const baseMode: SelectionMode = base.mode ?? (base.enabled.length > 0 ? "only" : "all");
	const mode = override?.mode
		?? (override?.enabled !== undefined ? (override.enabled.length > 0 ? "only" : "all") : baseMode);
	return {
		mode,
		// `all` 模式下列表语义为空：只覆盖 mode 时不能把基准的白名单带进来。
		enabled: mode === "all" ? [] : [...(override?.enabled ?? base.enabled)],
		disabled: [...(override?.disabled ?? base.disabled)],
	};
}

/** 合并真实 MCP 选择：mode 与名单整体替换，工具映射按 server 合并；结果不与入参共享引用。 */
function mergeMcp(base: McpSelection, override: Partial<McpSelection> | undefined): McpSelection {
	const mode = override?.mode ?? base.mode;
	return {
		mode,
		// `all` 模式下列表语义为空：层级覆盖只给 mode 时，不能把 base 的白名单带进来。
		servers: mode === "all" ? [] : [...(override?.servers ?? base.servers)],
		disabled: [...(override?.disabled ?? base.disabled)],
		disabledTools: { ...base.disabledTools, ...override?.disabledTools },
		...(base.knownTools !== undefined || override?.knownTools !== undefined
			? { knownTools: { ...base.knownTools, ...override?.knownTools } }
			: {}),
	};
}

/** 合并插件工具组选择：mode 与名单整体替换，工具映射按组合并。 */
function mergePluginTools(
	base: PluginToolsSelection,
	override: Partial<PluginToolsSelection> | undefined,
): PluginToolsSelection {
	const mode = override?.mode ?? base.mode;
	return {
		mode,
		groups: mode === "all" ? [] : [...(override?.groups ?? base.groups)],
		disabled: [...(override?.disabled ?? base.disabled)],
		disabledTools: { ...base.disabledTools, ...override?.disabledTools },
	};
}

/**
 * 技能是否启用。
 */
export function isSkillEnabled(skills: SkillSelection, name: string): boolean {
	return isAllowed(name, skills);
}

/**
 * 真实 MCP server 是否启用。
 *
 * 语义：`disabled` 黑名单优先；`mode === "all"` 时全部启用（新接入的 server 默认开）；
 * `mode === "only"` 时只启用 `servers` 名单内的项，空名单表示全部停用。
 */
export function isMcpServerEnabled(mcp: McpSelection, server: string): boolean {
	if (mcp.disabled.includes(server)) return false;
	return mcp.mode === "all" || mcp.servers.includes(server);
}

/**
 * MCP 工具是否启用。
 *
 * 语义：server 级关闭 → 全部隐藏；`disabledTools[server]` 命中 → 隐藏；
 * 该 server 已有 `knownTools` 时，不在已知集合里的新工具默认隐藏。
 */
export function isMcpToolEnabled(mcp: McpSelection, server: string, rawName: string): boolean {
	if (!isMcpServerEnabled(mcp, server)) return false;
	const disabled = mcp.disabledTools[server];
	if (disabled !== undefined && disabled.includes(rawName)) return false;
	const known = mcp.knownTools?.[server];
	if (known !== undefined && !known.includes(rawName)) return false;
	return true;
}

/**
 * 插件工具组是否启用。
 *
 * 语义：`disabled` 黑名单优先；`mode === "all"` 时全部启用；
 * `mode === "only"` 时只启用 `groups` 名单内的组，空名单表示全部停用。
 */
export function isPluginGroupEnabled(pluginTools: PluginToolsSelection, group: string): boolean {
	if (pluginTools.disabled.includes(group)) return false;
	return pluginTools.mode === "all" || pluginTools.groups.includes(group);
}

/**
 * 插件工具是否启用。
 *
 * 组级关闭 → 全部隐藏；`disabledTools[group]` 命中 → 隐藏。
 * 组内工具不支持单独勾选，`disabledTools` 用于全局排除之外的精确隐藏。
 */
export function isPluginToolEnabled(pluginTools: PluginToolsSelection, group: string, publicName: string): boolean {
	if (!isPluginGroupEnabled(pluginTools, group)) return false;
	const disabled = pluginTools.disabledTools[group];
	return disabled === undefined || !disabled.includes(publicName);
}
