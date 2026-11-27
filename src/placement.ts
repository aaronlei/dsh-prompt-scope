/**
 * 系统提示词三段定制位（领域模型）。
 *
 * DSH 的系统提示词按 order 装配。本插件定制三个位置，彼此独立、可同时启用：
 *   - prefix  → `deployment:persona-prefix`（order 0）
 *   - profile → `prompt-scope:profile`（order 3050，本插件自有段）
 *   - suffix  → `deployment:persona-suffix`（order 10200）
 *
 * 前两处人设位各三态（keep / remove / custom），profile 二态（填/不填）。
 * 三处正文各自独立。以同名 section 覆盖实现；keep 不注册（宿主原值生效），
 * remove 注册同名空段（撤回），custom 注册同名段带该段正文。
 *
 * @module dsh-prompt-scope/placement
 */
import type { PromptMode } from "./config.ts";

/** 三段对应的宿主 section 名；预览与运行时共用，避免两处文案漂移。 */
export const PLACEMENT_SECTIONS = {
	prefix: "deployment:persona-prefix",
	profile: "prompt-scope:profile",
	suffix: "deployment:persona-suffix",
} as const;

/** 人设位的操作：不动 / 去掉 / 用自定义正文覆盖。 */
export type PersonaAction = "keep" | "remove" | "custom";

/** order 0 的人设前缀配置。 */
export interface PrefixPlacement {
	action: PersonaAction;
	/** action=custom 时的正文；其余状态忽略但保留便于来回切换。 */
	body: string;
}

/** order 10200 的人设后缀配置。 */
export interface SuffixPlacement {
	action: PersonaAction;
	body: string;
}

/** order 3050 的本插件独立段。 */
export interface ProfilePlacement {
	/** true=注册该段并写入 body；false=不注册（段不存在）。 */
	enabled: boolean;
	body: string;
}

/** 一个提示词档案的三个定制位。 */
export interface PromptPlacement {
	prefix: PrefixPlacement;
	profile: ProfilePlacement;
	suffix: SuffixPlacement;
}

/** 默认：三处都不动、独立段不填（等价于旧 append 且无正文行为）。 */
export function defaultPlacement(): PromptPlacement {
	return {
		prefix: { action: "keep", body: "" },
		profile: { enabled: false, body: "" },
		suffix: { action: "keep", body: "" },
	};
}

/**
 * 由旧的四态 mode + 原正文映射到三段配置（加载期迁移用）。
 *
 * 旧语义是「正文放 3050，0/10200 按位填空隐藏」，因此：
 *   - append          → 正文进 profile；prefix/suffix keep
 *   - replace-prefix  → 正文进 profile；prefix remove；suffix keep
 *   - replace-suffix  → 正文进 profile；prefix keep；suffix remove
 *   - replace-both    → 正文进 profile；prefix/suffix remove
 * 这样旧档案升级后行为完全不变，用户再逐位改成 custom 即可。
 */
export function placementFromLegacyMode(mode: PromptMode | "replace" | undefined, body: string): PromptPlacement {
	const placement = defaultPlacement();
	placement.profile = { enabled: true, body };
	const resolved: PromptMode = mode === "replace" ? "replace-both" : (mode ?? "append");
	if (resolved === "replace-prefix" || resolved === "replace-both") placement.prefix.action = "remove";
	if (resolved === "replace-suffix" || resolved === "replace-both") placement.suffix.action = "remove";
	return placement;
}

/** 档案预演时的一个 section。 */
export interface PlacementPreviewSection {
	name: string;
	order: number;
	text: string;
}

/**
 * 把三段配置展开成预览 section：keep 不出现，remove 出现为空段，custom/启用则带正文。
 *
 * `append`（编辑时临时追加文本）始终并入 profile 段，与会话运行时的合并顺序一致。
 */
export function placementPreviewSections(
	placement: PromptPlacement | undefined,
	legacyBody: string,
	append: string,
	render: (text: string) => string,
): PlacementPreviewSection[] {
	const renderedAppend = append === "" ? "" : render(append);
	const join = (...parts: string[]): string => parts.filter((part) => part.trim() !== "").join("\n\n").trim();
	const sections: PlacementPreviewSection[] = [];
	if (placement === undefined) {
		const body = join(render(legacyBody), renderedAppend);
		if (body !== "") sections.push({ name: PLACEMENT_SECTIONS.profile, order: 3050, text: body });
		return sections;
	}
	const prefix = placement.prefix.action === "keep" ? undefined
		: placement.prefix.action === "remove" ? "" : render(placement.prefix.body);
	if (prefix !== undefined) sections.push({ name: PLACEMENT_SECTIONS.prefix, order: 0, text: prefix });
	let profile = placement.profile.enabled ? render(placement.profile.body) : "";
	if (renderedAppend !== "") profile = join(profile, renderedAppend);
	if (placement.profile.enabled || renderedAppend !== "") {
		sections.push({ name: PLACEMENT_SECTIONS.profile, order: 3050, text: profile });
	}
	const suffix = placement.suffix.action === "keep" ? undefined
		: placement.suffix.action === "remove" ? "" : render(placement.suffix.body);
	if (suffix !== undefined) sections.push({ name: PLACEMENT_SECTIONS.suffix, order: 10200, text: suffix });
	return sections;
}
