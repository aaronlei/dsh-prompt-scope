/**
 * 技能分组：把技能目录按来源标签切组，供配置页与会话面板做「按组全选」。
 *
 * 分组维度只有来源标签（`skill.source`），因为它是 Host 侧唯一的稳定归属：
 *   1. 组顺序取自 Host 返回的来源表（rank 升序，与同名技能优先级一致）；
 *   2. 配置页的组说明也用同一张表的 note，解释「这个组从哪里来」；
 *   3. 来源表缺失（旧版 Host）或标签为空的技能，按标签名排在最后。
 *
 * 与 React 解耦，便于单元测试。
 *
 * @module dsh-prompt-scope/client/skill-groups
 */
import { localizeText } from "./locale.ts";
import type { SkillRootInfo, SkillSummary, Translate } from "./types.ts";

/** 没有来源标签的分组键。 */
export const UNSOURCED_SKILL_GROUP = "";

/**
 * 来源表里查不到 rank 时的排序位（排在所有已知来源之后）。
 *
 * 这只是排序哨兵，不是真实 rank：来源由宿主技能注册表给出，第三方插件可以注册
 * 任意标签（如其它插件自定义的 `example-plugin`），本插件的来源表不可能穷举，界面也不应把它当数字展示。
 */
export const UNKNOWN_SOURCE_RANK = Number.MAX_SAFE_INTEGER;

/** 一个技能分组。 */
export interface SkillGroup {
	/** 分组键：来源标签；空串表示没有标注来源。 */
	source: string;
	/** 来源在来源表中的优先级（rank）；未知来源缺省。 */
	rank?: number;
	/** 组说明（来源表的 note）；来源表里没有该标签或没有说明时缺省。 */
	hint?: string;
	/** 组内技能，保持输入顺序。 */
	skills: SkillSummary[];
}

/** 来源在排序中的位置：已知来源取 rank，未知与空来源排最后。 */
function rankOf(source: string, ranks: ReadonlyMap<string, number>): number {
	if (source === UNSOURCED_SKILL_GROUP) return UNKNOWN_SOURCE_RANK;
	return ranks.get(source) ?? UNKNOWN_SOURCE_RANK;
}

/**
 * 按来源把技能分组。
 *
 * @param skills - 技能目录（Host 已按名字排序，组内顺序保持不变）。
 * @param sources - Host 返回的来源表（rank + note）；可缺省。
 * @param t - 本地化函数；传入后按当前语言求值 Host 的文案引用。
 * @returns 分组列表，组顺序按 rank 升序，未知来源按标签名排在最后。
 */
export function groupSkills(
	skills: readonly SkillSummary[],
	sources: readonly SkillRootInfo[] = [],
	t?: Translate,
): SkillGroup[] {
	const ranks = new Map<string, number>();
	const hints = new Map<string, string>();
	for (const source of sources) {
		if (!ranks.has(source.source)) ranks.set(source.source, source.rank);
		if (hints.has(source.source)) continue;
		const note = t === undefined ? source.note : localizeText(t, source.note);
		if (typeof note === "string" && note.trim() !== "") hints.set(source.source, note);
	}

	const buckets = new Map<string, SkillSummary[]>();
	for (const skill of skills) {
		const source = typeof skill.source === "string" ? skill.source : UNSOURCED_SKILL_GROUP;
		const bucket = buckets.get(source);
		if (bucket === undefined) buckets.set(source, [skill]);
		else bucket.push(skill);
	}

	return [...buckets.entries()]
		.map(([source, items]) => {
			const hint = hints.get(source);
			const rank = ranks.get(source);
			return {
				source,
				...(rank === undefined ? {} : { rank }),
				...(hint === undefined ? {} : { hint }),
				skills: items,
			};
		})
		.sort((left, right) => {
			const byRank = rankOf(left.source, ranks) - rankOf(right.source, ranks);
			if (byRank !== 0) return byRank;
			// 同一档内按标签名排；空来源（provider 未标注）放最后，便于发现异常来源。
			if (left.source === UNSOURCED_SKILL_GROUP) return 1;
			if (right.source === UNSOURCED_SKILL_GROUP) return -1;
			return left.source.localeCompare(right.source);
		});
}
