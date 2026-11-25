/**
 * 作用域合并纯函数。
 *
 * 规则（`docs/design.md` §2，与 `src/runtime/merge.ts` 保持一致）：
 *   - 优先级 session > workspace > global；
 *   - 覆盖从粗到细逐层累计：数组字段整体替换，mcp 的工具映射按 server 合并；
 *   - `overrides` 按字段粒度覆盖能力方案；null=显式清空，undefined=继承；
 *   - `knownTools` 与 `disabledTools` 同样按 server 合并，无记录时省略该键；
 *   - 最终生效名单 = enabled 白名单（空=全集）减去 disabled。
 *
 * 本模块不读写文件，便于单元测试。
 *
 * @module dsh-prompt-scope/store/merge
 */
import { createHash } from "node:crypto";
import type { PromptMode } from "../config.ts";
import type {
	AgentsMdSelection,
	EffectiveConfig,
	McpSelection,
	Overrides,
	Plan,
	PromptProfile,
	Scope,
	ScopeLayer,
	SkillSelection,
} from "./types.ts";

/** 层优先级数值，越大越具体。 */
const SCOPE_RANK: Record<Scope, number> = { session: 3, workspace: 2, global: 1 };

/** 从粗到细的层顺序（合并覆盖时使用）。 */
const LAYER_ORDER: readonly Scope[] = ["global", "workspace", "session"];

/** 空技能名单。 */
const EMPTY_SKILLS: SkillSelection = { enabled: [], disabled: [] };

/**
 * 计算工作区层的 key：`sha1(cwd)` 前 16 位小写十六进制。
 *
 * @param cwd - 会话工作目录绝对路径。
 */
export function workspaceKey(cwd: string): string {
	return createHash("sha1").update(cwd, "utf8").digest("hex").slice(0, 16);
}

/** 合并入参。 */
export interface MergeInput {
	/** 调用方已筛选过、属于同一会话的层；顺序不限，内部按优先级排序。 */
	layers: readonly ScopeLayer[];
	/** 能力方案查找源：Map 或数组。 */
	plans?: ReadonlyMap<string, Plan> | readonly Plan[];
	/** 提示词档案查找源：Map 或数组；用于取 `mode`。 */
	prompts?: ReadonlyMap<string, PromptProfile> | readonly PromptProfile[];
	/** 无档案时的 promptMode 回退值（通常是 `config.promptMode`）。 */
	promptMode: PromptMode;
}

/** 区分数组与 Map 的类型守卫。 */
function isArraySource<T>(source: ReadonlyMap<string, T> | readonly T[]): source is readonly T[] {
	return Array.isArray(source);
}

/** Map 或数组统一成按 id 索引的 Map。 */
function indexById<T extends { id: string }>(source: ReadonlyMap<string, T> | readonly T[] | undefined): ReadonlyMap<string, T> {
	if (source === undefined) return new Map();
	if (isArraySource(source)) return new Map(source.map((item) => [item.id, item]));
	return source;
}

/** 克隆 `server → 工具名[]` 映射，避免结果与输入共享引用。 */
export function cloneToolMap(source: Record<string, string[]> | undefined): Record<string, string[]> {
	const result: Record<string, string[]> = {};
	for (const [server, tools] of Object.entries(source ?? {})) result[server] = [...tools];
	return result;
}

/** 归一化 overrides：丢掉 undefined，克隆数组与映射。 */
export function normalizeOverrides(raw: Overrides | undefined): Overrides {
	const result: Overrides = {};
	if (raw === undefined || raw === null) return result;
	if (raw.promptId !== undefined) result.promptId = raw.promptId;
	if (raw.promptAppend !== undefined) result.promptAppend = raw.promptAppend;
	if (raw.skills !== undefined && raw.skills !== null) {
		const skills: { enabled?: string[]; disabled?: string[] } = {};
		if (raw.skills.enabled !== undefined) skills.enabled = [...raw.skills.enabled];
		if (raw.skills.disabled !== undefined) skills.disabled = [...raw.skills.disabled];
		result.skills = skills;
	}
	if (raw.mcp !== undefined && raw.mcp !== null) {
		const mcp: { servers?: string[]; disabled?: string[]; disabledTools?: Record<string, string[]>; knownTools?: Record<string, string[]> } = {};
		if (raw.mcp.servers !== undefined) mcp.servers = [...raw.mcp.servers];
		if (raw.mcp.disabled !== undefined) mcp.disabled = [...raw.mcp.disabled];
		if (raw.mcp.disabledTools !== undefined) mcp.disabledTools = cloneToolMap(raw.mcp.disabledTools);
		if (raw.mcp.knownTools !== undefined) mcp.knownTools = cloneToolMap(raw.mcp.knownTools);
		result.mcp = mcp;
	}
	if (raw.agentsMd !== undefined && raw.agentsMd !== null && raw.agentsMd.disabled !== undefined) {
		result.agentsMd = { disabled: [...raw.agentsMd.disabled] };
	}
	return result;
}

/**
 * 归一化层列表：克隆 overrides，按 session > workspace > global 排序，同 scope 只保留最靠前的一个。
 *
 * @param layers - 原始层列表。
 */
export function normalizeLayers(layers: readonly ScopeLayer[]): ScopeLayer[] {
	const sorted = [...layers].sort((left, right) => SCOPE_RANK[right.scope] - SCOPE_RANK[left.scope]);
	const seen = new Set<Scope>();
	const result: ScopeLayer[] = [];
	for (const layer of sorted) {
		if (seen.has(layer.scope)) continue;
		seen.add(layer.scope);
		result.push({
			scope: layer.scope,
			key: layer.key,
			planId: layer.planId,
			...(layer.cwd !== undefined ? { cwd: layer.cwd } : {}),
			overrides: normalizeOverrides(layer.overrides),
			updatedAt: layer.updatedAt,
		});
	}
	return result;
}

/** 把一层 overrides 累加到目标（后者覆盖前者；mcp 工具映射按 server 合并）。 */
function applyOverrides(target: Overrides, next: Overrides): void {
	if (next.promptId !== undefined) target.promptId = next.promptId;
	if (next.promptAppend !== undefined) target.promptAppend = next.promptAppend;
	if (next.skills !== undefined && next.skills !== null) {
		target.skills = { ...target.skills, ...next.skills };
	}
	if (next.agentsMd !== undefined && next.agentsMd !== null) {
		target.agentsMd = { disabled: [...(next.agentsMd.disabled ?? [])] };
	}
	if (next.mcp === undefined || next.mcp === null) return;
	const hasDisabledTools = target.mcp?.disabledTools !== undefined || next.mcp.disabledTools !== undefined;
	const hasKnownTools = target.mcp?.knownTools !== undefined || next.mcp.knownTools !== undefined;
	const mcp: { servers?: string[]; disabled?: string[]; disabledTools?: Record<string, string[]>; knownTools?: Record<string, string[]> } = {};
	const servers = next.mcp.servers ?? target.mcp?.servers;
	if (servers !== undefined) mcp.servers = [...servers];
	// server 黑名单与白名单一样是「整份替换」：更具体的层重新声明停用集合。
	const disabled = next.mcp.disabled ?? target.mcp?.disabled;
	if (disabled !== undefined) mcp.disabled = [...disabled];
	if (hasDisabledTools) {
		mcp.disabledTools = cloneToolMap({ ...target.mcp?.disabledTools, ...next.mcp.disabledTools });
	}
	if (hasKnownTools) {
		mcp.knownTools = cloneToolMap({ ...target.mcp?.knownTools, ...next.mcp.knownTools });
	}
	target.mcp = mcp;
}

/**
 * 合并生效配置。
 *
 * @param input - 层、能力方案/档案查找源与 promptMode 回退值。
 * @returns 会话实际生效配置（数组与映射均为新副本，可安全修改）。
 */
export function mergeEffective(input: MergeInput): EffectiveConfig {
	// 最具体的层在前：planId 与 source 标记用它判定。
	const chain = normalizeLayers(input.layers);
	const planId = chain[0]?.planId ?? null;
	const plan = planId === null ? undefined : indexById(input.plans).get(planId);

	const overrides: Overrides = {};
	for (const scope of LAYER_ORDER) {
		const layer = chain.find((candidate) => candidate.scope === scope);
		if (layer !== undefined) applyOverrides(overrides, layer.overrides);
	}

	const promptId = overrides.promptId !== undefined ? overrides.promptId : (plan?.promptId ?? null);
	const prompt = promptId === null ? undefined : indexById(input.prompts).get(promptId);
	const promptAppend = overrides.promptAppend ?? "";

	const baseSkills = plan?.skills ?? EMPTY_SKILLS;
	const skills: SkillSelection = {
		enabled: [...(overrides.skills?.enabled ?? baseSkills.enabled)],
		disabled: [...(overrides.skills?.disabled ?? baseSkills.disabled)],
	};

	const baseMcp: McpSelection = plan?.mcp ?? { servers: [], disabledTools: {} };
	const hasKnownTools = baseMcp.knownTools !== undefined || overrides.mcp?.knownTools !== undefined;
	const mcp: McpSelection = {
		servers: [...(overrides.mcp?.servers ?? baseMcp.servers)],
		disabled: [...(overrides.mcp?.disabled ?? baseMcp.disabled ?? [])],
		disabledTools: cloneToolMap({ ...baseMcp.disabledTools, ...overrides.mcp?.disabledTools }),
		...(hasKnownTools
			? { knownTools: cloneToolMap({ ...baseMcp.knownTools, ...overrides.mcp?.knownTools }) }
			: {}),
	};

	const baseAgentsMd: AgentsMdSelection = plan?.agentsMd ?? { disabled: [] };
	const agentsMd: AgentsMdSelection = {
		disabled: [...(overrides.agentsMd?.disabled ?? baseAgentsMd.disabled)],
	};

	const scopes = new Set(chain.map((layer) => layer.scope));
	return {
		promptId,
		promptMode: prompt?.mode ?? input.promptMode,
		promptAppend,
		skills,
		mcp,
		agentsMd,
		source: {
			planId,
			sessionLayer: scopes.has("session"),
			workspaceLayer: scopes.has("workspace"),
			globalLayer: scopes.has("global"),
		},
	};
}

/**
 * 名单语义判定：`disabled` 优先；`enabled` 非空时只允许其中成员，空表示全部允许。
 *
 * @param name - 技能名或 MCP server 名。
 * @param selection - enabled/disabled 名单。
 */
export function isAllowed(name: string, selection: { enabled: readonly string[]; disabled: readonly string[] }): boolean {
	if (selection.disabled.includes(name)) return false;
	return selection.enabled.length === 0 || selection.enabled.includes(name);
}

/**
 * 从候选集合中筛出名单允许的项。
 *
 * @param candidates - 全集（宿主发现的技能/server 名）。
 * @param selection - enabled/disabled 名单。
 */
export function resolveEnabled(candidates: readonly string[], selection: { enabled: readonly string[]; disabled: readonly string[] }): string[] {
	return candidates.filter((candidate) => isAllowed(candidate, selection));
}
