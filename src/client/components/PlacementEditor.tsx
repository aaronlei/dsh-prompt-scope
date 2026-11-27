/**
 * 三段系统提示词定制位编辑器。
 *
 * 三个位置可同时配置，彼此独立（括号内是 system prompt 的顺序值）：
 *   - 人设开头  (0)     不动 / 去掉 / 自定义覆盖
 *   - 独立段    (3050)  不填 / 填
 *   - 人设结尾  (10200) 不动 / 去掉 / 自定义覆盖
 *
 * 只有选择「自定义覆盖 / 填」时才显示对应正文框，减少干扰。
 * 样式复用插件已有的 dps-* 体系（DSH 主题 token），新增少量分段卡片样式。
 *
 * @module dsh-prompt-scope/client/components/PlacementEditor
 */
import type { ReactNode } from "react";
import type { PersonaAction, PromptPlacement, Translate } from "../types.ts";
import { TextArea } from "./shared.tsx";

/** 人设位单选按钮（比下拉更直观：三态一眼可见）。 */
function PersonaChoices(props: {
	value: PersonaAction;
	onChange: (value: PersonaAction) => void;
	t: Translate;
	disabled?: boolean;
}): ReactNode {
	const options: readonly { value: PersonaAction; labelKey: string }[] = [
		{ value: "keep", labelKey: "placement.action.keep" },
		{ value: "remove", labelKey: "placement.action.remove" },
		{ value: "custom", labelKey: "placement.action.custom" },
	];
	return (
		<div className="dps-seg" role="group">
			{options.map((option) => (
				<button
					key={option.value}
					type="button"
					disabled={props.disabled === true}
					className={props.value === option.value ? "dps-segBtn dps-segBtnOn" : "dps-segBtn"}
					aria-pressed={props.value === option.value}
					onClick={() => props.onChange(option.value)}
				>
					{props.t(option.labelKey)}
				</button>
			))}
		</div>
	);
}

/** 单个定制位的卡片外壳。 */
function SlotCard(props: { title: string; badge: string; hint: string; children: ReactNode; muted?: boolean }): ReactNode {
	return (
		<div className={props.muted === true ? "dps-slotCard dps-slotCardMuted" : "dps-slotCard"}>
			<div className="dps-slotHead">
				<span className="dps-slotTitle">{props.title}</span>
				<span className="dps-slotBadge">{props.badge}</span>
			</div>
			<p className="dps-slotHint">{props.hint}</p>
			{props.children}
		</div>
	);
}

/** 三段编辑器本体。 */
export function PlacementEditor(props: {
	placement: PromptPlacement;
	onChange: (placement: PromptPlacement) => void;
	t: Translate;
	disabled?: boolean;
}): ReactNode {
	const { placement, onChange, t, disabled } = props;
	const patchPrefix = (next: Partial<PromptPlacement["prefix"]>): void => {
		onChange({ ...placement, prefix: { ...placement.prefix, ...next } });
	};
	const patchProfile = (next: Partial<PromptPlacement["profile"]>): void => {
		onChange({ ...placement, profile: { ...placement.profile, ...next } });
	};
	const patchSuffix = (next: Partial<PromptPlacement["suffix"]>): void => {
		onChange({ ...placement, suffix: { ...placement.suffix, ...next } });
	};

	return (
		<div className="dps-placement">
			<p className="dps-hint dps-placementIntro">{t("placement.intro")}</p>

			{/* 顺序值 0：人设开头 */}
			<SlotCard
				title={t("placement.slot.prefix")}
				badge={t("placement.orderBadge", { order: 0 })}
				hint={t("placement.prefixHint")}
				muted={placement.prefix.action === "keep"}
			>
				<PersonaChoices
					value={placement.prefix.action}
					onChange={(action) => patchPrefix({ action })}
					t={t}
					disabled={disabled}
				/>
				{placement.prefix.action === "custom" ? (
					<TextArea
						value={placement.prefix.body}
						onChange={(body) => patchPrefix({ body })}
						rows={5}
						placeholder={t("placement.bodyPlaceholder")}
						disabled={disabled}
					/>
				) : null}
			</SlotCard>

			{/* 顺序值 3050：独立段 */}
			<SlotCard
				title={t("placement.slot.profile")}
				badge={t("placement.orderBadge", { order: 3050 })}
				hint={t("placement.profileHint")}
				muted={!placement.profile.enabled}
			>
				<label className="dps-check">
					<input
						type="checkbox"
						checked={placement.profile.enabled}
						disabled={disabled}
						onChange={(event) => patchProfile({ enabled: event.target.checked })}
					/>
					<span className="dps-checkName">{t("placement.profileEnable")}</span>
				</label>
				{placement.profile.enabled ? (
					<TextArea
						value={placement.profile.body}
						onChange={(body) => patchProfile({ body })}
						rows={7}
						placeholder={t("placement.bodyPlaceholder")}
						disabled={disabled}
					/>
				) : null}
			</SlotCard>

			{/* 顺序值 10200：人设结尾 */}
			<SlotCard
				title={t("placement.slot.suffix")}
				badge={t("placement.orderBadge", { order: 10200 })}
				hint={t("placement.suffixHint")}
				muted={placement.suffix.action === "keep"}
			>
				<PersonaChoices
					value={placement.suffix.action}
					onChange={(action) => patchSuffix({ action })}
					t={t}
					disabled={disabled}
				/>
				{placement.suffix.action === "custom" ? (
					<TextArea
						value={placement.suffix.body}
						onChange={(body) => patchSuffix({ body })}
						rows={5}
						placeholder={t("placement.bodyPlaceholder")}
						disabled={disabled}
					/>
				) : null}
			</SlotCard>
		</div>
	);
}
