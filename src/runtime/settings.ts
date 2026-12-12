/**
 * 技能来源设置的合并。
 *
 * 部署配置（`config.extraSkillRoots` / `config.disabledSkillSources` /
 * `config.disabledInstructionSources`）提供默认值；
 * 用户在设置页保存的 `$DSH_HOME/prompt-scope/settings.json` 覆盖排除项并追加自定义根。
 * 纯函数，便于单测；不读写文件。
 *
 * @module dsh-prompt-scope/runtime/settings
 */
import { resolve } from "node:path";
import type { Config } from "../config.ts";
import type { EffectiveSkillSources, SkillSettingsRecord } from "./types.ts";

/** 合并所需的部署配置子集。 */
export type SkillSourceConfig = Pick<
	Config,
	"extraSkillRoots" | "extraAgentsRoots" | "disabledSkillSources" | "disabledInstructionSources"
>;

/**
 * 合并部署配置与用户级技能来源设置。
 *
 * - `disabledSkillSources`：用户设置存在时整体覆盖部署值；
 * - `disabledInstructionSources`：同上，用户设置存在时整体覆盖部署值；
 * - 自定义根：部署根 + 用户根合并去重（部署配置不能被用户删除）。
 *
 * @param config - 部署配置。
 * @param stored - 用户设置；缺失时全部继承部署配置。
 * @returns 生效技能来源。
 */
export function mergeSkillSources(
	config: SkillSourceConfig,
	stored: SkillSettingsRecord | null | undefined,
): EffectiveSkillSources {
	return {
		extraRoots: mergePaths(config.extraSkillRoots, stored?.skillRoots),
		extraAgentsRoots: mergePaths(config.extraAgentsRoots, stored?.agentsRoots),
		disabledSkillSources: stored?.disabledSkillSources ?? config.disabledSkillSources,
		disabledInstructionSources: stored?.disabledInstructionSources ?? config.disabledInstructionSources,
	};
}

/**
 * 合并部署配置与用户追加的路径：部署项在前且不可删除，按解析后的值去重。
 *
 * @param deployment - 部署配置提供的路径。
 * @param stored - 用户在设置页追加的路径；缺失时只用部署值。
 * @returns 去重后的绝对路径。
 */
function mergePaths(deployment: readonly string[], stored: readonly string[] | undefined): string[] {
	const unique: string[] = [];
	const seen = new Set<string>();
	for (const path of [...deployment, ...(stored ?? [])]) {
		const resolved = resolve(path);
		if (seen.has(resolved)) continue;
		seen.add(resolved);
		unique.push(resolved);
	}
	return unique;
}
