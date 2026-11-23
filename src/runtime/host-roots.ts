/**
 * DSH 提供的技能根：把符号写法解析成当前环境下的真实目录。
 *
 * 技能来源页要回答的是「这一行到底对应硬盘上哪个目录」。DSH 前三个根由
 * `dsh-home-paths` 按其自身的优先级（显式配置 > 环境变量 > `~/` 默认）解析，
 * `bundled` 来自预设的 `customSkillDirs` 配置。解析失败时不猜，把原因写出来。
 *
 * @module dsh-prompt-scope/runtime/host-roots
 */
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { resolveAgentsHome, resolveDshHome } from "@deepseek-ai/dsh-home-paths";
import type { SkillRootInfo } from "../client/types.ts";

/** 预设包名：其 `skills/` 目录即 DSH 的自定义技能根。 */
const PRESET_PACKAGE = "@deepseek-ai/dsh-agent-preset/package.json";

/** 探测一个目录是否存在；权限类错误按不存在处理，不阻断页面。 */
function directoryExists(path: string): boolean {
	try {
		return existsSync(path);
	}
	catch {
		return false;
	}
}

/**
 * 解析预设的 `skills/` 目录。
 *
 * 预设通过 `customSkillDirs` 指向自己包内的 `skills/`；这里用同样的方式解析，
 * 而不是依赖安装布局写死路径。解析不出来时返回原因。
 */
function resolvePresetSkillsDir(): { path?: string; reason?: string } {
	try {
		const require = createRequire(import.meta.url);
		const manifest = require.resolve(PRESET_PACKAGE, { paths: [process.env.DSH_INSTALL_DIR ?? process.cwd()] });
		return { path: join(dirname(manifest), "skills") };
	}
	catch {
		// 再退一步：从已加载的 DSH 依赖树解析（插件与宿主同处一个 node_modules 树时命中）。
		try {
			const require = createRequire(import.meta.url);
			const manifest = require.resolve(PRESET_PACKAGE);
			return { path: join(dirname(manifest), "skills") };
		}
		catch (error) {
			return { reason: `无法定位 ${PRESET_PACKAGE}：${error instanceof Error ? error.message : String(error)}` };
		}
	}
}

/** 构造一行来源说明。 */
function rootInfo(
	path: string,
	source: string,
	note: string,
	resolved: { path?: string; reason?: string },
): SkillRootInfo {
	if (resolved.path === undefined) {
		return { path, source, note, unresolved: resolved.reason ?? "当前环境没有对应的目录" };
	}
	return { path, source, note, resolvedPath: resolved.path, exists: directoryExists(resolved.path) };
}

/**
 * 列出 DSH 提供的技能根，并解析每一条的真实目录。
 *
 * @returns 面板展示用的来源行；顺序与 DSH 的优先级一致（先出现的优先）。
 */
export function hostSkillRoots(): SkillRootInfo[] {
	const dshHome = resolveDshHome();
	const agentsHome = resolveAgentsHome();
	return [
		rootInfo(
			"~/.agents/skills",
			"user-agents",
			"跨工具共享的用户级技能目录。DSH 的 user-agents 来源，改 $DSH_AGENTS_HOME 会整体改到别处。",
			{ path: join(agentsHome, "skills") },
		),
		rootInfo(
			"$DSH_HOME/skills",
			"user-dsh",
			"DSH 自己的用户级技能目录。$DSH_HOME 未设置时就是 ~/.dsh。",
			{ path: join(dshHome, "skills") },
		),
		rootInfo(
			"<Agent 预设>/customSkillDirs",
			"custom",
			"当前生效预设的 customSkillDirs 配置项。web profile 的 standard/ptc/cordis 预设指向该预设包内的 skills 目录。",
			resolvePresetSkillsDir(),
		),
		rootInfo(
			"$DSH_BUNDLED_SKILL_DIR",
			"bundled",
			"DSH 发行版自带的内置技能。优先级最低（rank 600），同名技能会被其他来源覆盖，通常无需改动。",
			{ path: process.env.DSH_BUNDLED_SKILL_DIR?.trim() || undefined, reason: "$DSH_BUNDLED_SKILL_DIR 未设置" },
		),
	];
}
