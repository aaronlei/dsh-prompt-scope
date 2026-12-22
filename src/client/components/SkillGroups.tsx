/**
 * 按来源分组的技能勾选区（配置页能力方案与会话面板共用）。
 *
 * 组头是一个三态复选框：未全选 → 补齐全选，已全选 → 全部取消；组内每个技能
 * 仍是独立复选框。分组与排序逻辑在 `../skill-groups.ts`，本组件只负责渲染与
 * 交互回调，因此配置页的「白名单勾选」和会话面板的「启停开关」可以共享同一套 UI。
 *
 * @module dsh-prompt-scope/client/components/SkillGroups
 */
import type { ReactNode } from "react";
import { UNSOURCED_SKILL_GROUP, type SkillGroup } from "../skill-groups.ts";
import type { Translate } from "../types.ts";
import { Badge, Checkbox } from "./shared.tsx";

/** 统计一组里已勾选的数量。 */
function countChecked(group: SkillGroup, checkedOf: (name: string) => boolean): number {
	let count = 0;
	for (const skill of group.skills) {
		if (checkedOf(skill.name)) count += 1;
	}
	return count;
}

/** 分组技能勾选区。 */
export function SkillGroups(props: {
	t: Translate;
	groups: readonly SkillGroup[];
	checkedOf: (name: string) => boolean;
	onToggle: (name: string, checked: boolean) => void;
	onToggleGroup: (group: SkillGroup, checked: boolean) => void;
	/** 组头与组内复选框是否整体禁用。 */
	disabled?: boolean;
	/** `all` 模式下未勾选表示明确排除：未勾选的技能用灰色删除线标示。 */
	excludeMode?: boolean;
	/** 是否展示组说明：配置页展示来源说明，会话面板不展示。 */
	showHints?: boolean;
	/** 没有任何技能时的占位内容。 */
	empty: ReactNode;
}): ReactNode {
	const { t, groups, checkedOf } = props;
	if (groups.length === 0) return props.empty;
	return (
		<div className="dps-skillGroups">
			{groups.map((group) => {
				const checked = countChecked(group, checkedOf);
				const total = group.skills.length;
				const label = group.source === UNSOURCED_SKILL_GROUP ? t("skills.groupUnknown") : group.source;
				return (
					<div key={`group:${group.source}`} className="dps-skillGroup">
						<div className="dps-skillGroupHead">
							<Checkbox
								checked={checked === total}
								indeterminate={checked > 0 && checked < total}
								disabled={props.disabled === true}
								title={t("skills.groupToggle", { source: label })}
								label={(
									<span className="dps-skillGroupTitle">
										{group.rank === undefined
											? group.source === UNSOURCED_SKILL_GROUP
												? null
												: <Badge>{t("sources.rankUnknown")}</Badge>
											: <Badge tone="brand">{t("sources.rank", { rank: group.rank })}</Badge>}
										<span className="dps-mono">{label}</span>
										<Badge>{t("skills.groupCount", { count: total })}</Badge>
									</span>
								)}
									onChange={(next) => props.onToggleGroup(group, next)}
								/>
							{props.showHints === true ? (
								<div className="dps-skillGroupHint">
									{group.hint ?? t("skills.groupUnknownHint", { source: label })}
								</div>
							) : null}
						</div>
						<div className="dps-skillGroupBody">
							{group.skills.map((skill) => (
								<Checkbox
									key={skill.name}
									checked={checkedOf(skill.name)}
									disabled={props.disabled === true}
									label={(
										<span className={props.excludeMode === true && !checkedOf(skill.name)
											? "dps-mono dps-excluded"
											: "dps-mono"}>
											{skill.name}
										</span>
									)}
									onChange={(next) => props.onToggle(skill.name, next)}
								/>
							))}
						</div>
					</div>
				);
			})}
		</div>
	);
}
