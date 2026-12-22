/**
 * 能力方案编辑器的技能名单纯选择逻辑。
 *
 * 从 `PlanEditor` 抽出来的原因：判定只依赖方案/草稿与技能目录，不依赖 React 状态，
 * 抽成模块后可以直接单测。语义与运行时 `merge.ts` 的 `isSkillEnabled` 保持一致：
 * `disabled` 恒优先；`all` 模式只写 `disabled`，`only` 模式写 `enabled`。
 *
 * @module dsh-prompt-scope/client/plan-selection
 */
import type { Plan, PlanSkills, SelectionMode, SkillSummary } from "./types.ts";

/** 技能编辑草稿：模式与逐项勾选态。 */
export interface SkillDraft {
	skillMode: SelectionMode;
	/** `all` 模式下 `true` = 未被排除；`only` 模式下 `true` = 已勾选。 */
	skillPicked: Record<string, boolean>;
}

/** 由能力方案推导技能编辑模式与勾选态。 */
export function skillDraftOf(plan: Plan | undefined, skills: readonly SkillSummary[]): SkillDraft {
	const enabled = plan?.skills.enabled ?? [];
	const disabled = new Set(plan?.skills.disabled ?? []);
	// 旧版 Host 的方案没有显式 mode：按 enabled 是否非空兜底，保持旧语义。
	const skillMode: SelectionMode = plan?.skills.mode ?? (enabled.length > 0 ? "only" : "all");
	const enabledSet = new Set(enabled);
	const skillPicked: Record<string, boolean> = {};
	for (const skill of skills) {
		// `all` 模式下勾选态表示「未被排除」，取消勾选会写入 `disabled`。
		skillPicked[skill.name] = skillMode === "only"
			? enabledSet.has(skill.name) && !disabled.has(skill.name)
			: !disabled.has(skill.name);
	}
	return { skillMode, skillPicked };
}

/** 原样复制技能名单，供目录不可用时写回。 */
export function cloneSkills(source: PlanSkills): PlanSkills {
	return { mode: source.mode, enabled: [...source.enabled], disabled: [...source.disabled] };
}

/**
 * 由草稿与技能目录组装保存用的技能名单。
 *
 * `all`：名单为空，目录内未勾选的技能写入 `disabled`；
 * `only`：勾选项写入 `enabled`，`disabled` 只保留目录外既有停用项。
 * 技能目录为空（例如加载失败）时原样保留原名单，避免编辑保存把配置清空。
 */
export function skillSelectionOf(
	draft: SkillDraft & { rawSkills: PlanSkills },
	skills: readonly SkillSummary[],
): PlanSkills {
	if (skills.length === 0) return cloneSkills(draft.rawSkills);
	const visible = new Set(skills.map((skill) => skill.name));
	// 目录外既有停用项保留：目录暂时不可见时不能把它当成「已重新启用」。
	const disabled = new Set(draft.rawSkills.disabled.filter((name) => !visible.has(name)));
	if (draft.skillMode === "only") {
		const enabled = skills.filter((skill) => draft.skillPicked[skill.name] === true).map((skill) => skill.name);
		return { mode: "only", enabled, disabled: [...disabled] };
	}
	for (const skill of skills) {
		if (draft.skillPicked[skill.name] === false) disabled.add(skill.name);
	}
	return { mode: "all", enabled: [], disabled: [...disabled] };
}
