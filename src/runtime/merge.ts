/**
 * 作用域合并：session > workspace > global。
 *
 * 纯函数，便于单测；不读写文件。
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
	ScopeName,
	SkillSelection,
} from "./types.ts";

/** 空名单。 */
const EMPTY_SKILLS: SkillSelection = { enabled: [], disabled: [] };

/** 空 MCP 名单。 */
const EMPTY_MCP: McpSelection = { servers: [], disabled: [], disabledTools: {} };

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
	const baseAgentsMd = plan?.agentsMd ?? EMPTY_AGENTS_MD;
	return {
		promptId: overrides.promptId !== undefined ? overrides.promptId : (plan?.promptId ?? null),
		promptAppend: overrides.promptAppend ?? "",
		skills: mergeSkills(baseSkills, overrides.skills),
		mcp: mergeMcp(baseMcp, overrides.mcp),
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
}

/** 合并技能名单：数组字段整体替换，结果不与入参共享引用。 */
function mergeSkills(base: SkillSelection, override: Partial<SkillSelection> | undefined): SkillSelection {
	return {
		enabled: [...(override?.enabled ?? base.enabled)],
		disabled: [...(override?.disabled ?? base.disabled)],
	};
}

/** 合并 MCP 名单：白名单/黑名单整体替换，工具映射按 server 合并；结果不与入参共享引用。 */
function mergeMcp(base: McpSelection, override: Partial<McpSelection> | undefined): McpSelection {
	return {
		servers: [...(override?.servers ?? base.servers)],
		disabled: [...(override?.disabled ?? base.disabled ?? [])],
		disabledTools: { ...base.disabledTools, ...override?.disabledTools },
		...(base.knownTools !== undefined || override?.knownTools !== undefined
			? { knownTools: { ...base.knownTools, ...override?.knownTools } }
			: {}),
	};
}

/**
 * 技能是否启用。
 */
export function isSkillEnabled(skills: SkillSelection, name: string): boolean {
	return isAllowed(name, skills);
}

/**
 * MCP server 是否启用。
 *
 * 语义：`disabled` 黑名单优先；`servers` 非空时只允许白名单内成员；两者都没有记录时
 * 默认全部启用。空的白名单表示「不限」，因此「全部禁用」必须通过 `disabled` 表达。
 */
export function isMcpServerEnabled(mcp: McpSelection, server: string): boolean {
	if (mcp.disabled?.includes(server) === true) return false;
	if (mcp.servers.length > 0 && !mcp.servers.includes(server)) return false;
	return true;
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
