/**
 * Client 侧三段定制位辅助：默认值、旧数据兼容、摘要文案。
 *
 * 三个位置可同时配置：
 *   - prefix  order 0     keep / remove / custom
 *   - profile order 3050  填 / 不填
 *   - suffix  order 10200 keep / remove / custom
 *
 * @module dsh-prompt-scope/client/modes
 */
import type { PersonaAction, PromptMode, PromptPlacement, PromptProfile } from "./types.ts";

/** 默认：三处都不动、独立段不填。 */
export function defaultPlacement(): PromptPlacement {
	return {
		prefix: { action: "keep", body: "" },
		profile: { enabled: false, body: "" },
		suffix: { action: "keep", body: "" },
	};
}

/** 由旧 mode + body 派生三段配置（老档案在 UI 编辑时的兜底）。 */
export function placementFromLegacy(mode: PromptMode | "replace" | undefined, body: string): PromptPlacement {
	const placement = defaultPlacement();
	placement.profile = { enabled: true, body };
	const resolved: PromptMode = mode === "replace" ? "replace-both" : (mode ?? "append");
	if (resolved === "replace-prefix" || resolved === "replace-both") placement.prefix.action = "remove";
	if (resolved === "replace-suffix" || resolved === "replace-both") placement.suffix.action = "remove";
	return placement;
}

/** 取档案的 placement：新档案直接用，老档案按 mode+body 派生。 */
export function placementOf(prompt: PromptProfile): PromptPlacement {
	return prompt.placement ?? placementFromLegacy(prompt.mode, prompt.body);
}

/** 克隆一份，避免改到原对象。 */
export function clonePlacement(placement: PromptPlacement): PromptPlacement {
	return {
		prefix: { ...placement.prefix },
		profile: { ...placement.profile },
		suffix: { ...placement.suffix },
	};
}

/** 旧 mode（兼容字段）→ 展示文案的 locale key。 */
export function modeLabelKey(mode: PromptMode | "replace" | undefined): string {
	switch (mode) {
		case "replace-prefix": return "prompt.mode.replacePrefix";
		case "replace-suffix": return "prompt.mode.replaceSuffix";
		case "replace-both":
		case "replace": return "prompt.mode.replaceBoth";
		default: return "prompt.mode.append";
	}
}

/** 人设位状态 → 展示文案的 locale key。 */
export function actionLabelKey(action: PersonaAction): string {
	switch (action) {
		case "remove": return "placement.action.remove";
		case "custom": return "placement.action.custom";
		default: return "placement.action.keep";
	}
}

/** 档案的三段摘要（列表里显示，如「开头:自定义 · 独立段:填 · 结尾:不动」）。 */
export function placementSummary(prompt: PromptProfile, t: (key: string) => string): string {
	const p = placementOf(prompt);
	return [
		`${t("placement.slot.prefix")}:${t(actionLabelKey(p.prefix.action))}`,
		`${t("placement.slot.profile")}:${t(p.profile.enabled ? "placement.action.custom" : "placement.action.off")}`,
		`${t("placement.slot.suffix")}:${t(actionLabelKey(p.suffix.action))}`,
	].join(" · ");
}
