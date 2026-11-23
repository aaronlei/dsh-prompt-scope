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
 * 技能来源标签的含义。
 *
 * 「排除来源」那一组只有标签名，没有路径，用户无从判断该不该勾。这里给出每个标签
 * 对应的目录规则与它由谁提供，前端按标签查表显示。
 *
 * - `project-*` / `user-*` / `custom` / `bundled` 由 DSH 的 `skill-filesystem` 提供；
 * - `openai-*` 由本插件补充发现（DSH 不覆盖的部分）；
 * - `runtime` 是 `ctx.skills.register()` 注册的进程内技能，没有磁盘目录。
 */
export const SKILL_SOURCE_NOTES: Readonly<Record<string, string>> = {
	"project-dsh": "项目级：仓库根（向上找到含 .git 的目录）的 .dsh/skills，由 DSH 扫描。",
	"project-agents": "项目级：仓库根（向上找到含 .git 的目录）的 .agents/skills，由 DSH 扫描。",
	"openai-project": "项目级：cwd 向上逐层的 .agents/skills，由本插件补充（DSH 只扫仓库根一层）。",
	"custom": "当前生效预设 customSkillDirs 配置的目录，由 DSH 扫描。",
	"user-dsh": "$DSH_HOME/skills，DSH 的用户级技能目录。",
	"user-agents": "$DSH_AGENTS_HOME/skills（默认 ~/.agents/skills），跨工具共享的用户级目录。",
	"openai-custom": "本插件配置与设置页追加的自定义根。",
	"bundled": "DSH 发行版自带的内置技能，优先级最低。",
	"runtime": "运行时注册的进程内技能，不对应磁盘目录（其他插件通过 API 注册）。",
};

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
