/**
 * 技能来源的目录说明：把每个来源标签解释成「硬盘上可能是哪个目录」。
 *
 * 技能来源页有两组内容——「DSH 提供的来源」与「排除来源」——用户要回答的都是同一个
 * 问题：这个标签到底对应哪里。因此两边共用一张表：能解析出真实目录就给真实目录，
 * 解析不出来就给候选写法与原因，不留只有标签名的裸条目。
 *
 * DSH 前三个根由 `dsh-home-paths` 按其自身优先级（显式配置 > 环境变量 > `~/` 默认）
 * 解析；`custom` 从预设包解析；`bundled` 只认环境变量。
 *
 * @module dsh-prompt-scope/runtime/host-roots
 */
import { existsSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { resolveAgentsHome, resolveDshHome } from "@deepseek-ai/dsh-home-paths";
import type { LocalizedText, SkillRootInfo, TextRef } from "../client/types.ts";

/** 构造一条 Host 文案引用，交给客户端按当前语言从 locale 字典求值。 */
function text(key: string, params?: Record<string, string | number>): TextRef {
	return params === undefined ? { key } : { key, params };
}

/**
 * 各来源的 rank（数值小的优先）。
 *
 * 前六个取自 DSH 源码：`skill-filesystem` 的 100/200/300/400/500 与
 * `dsh-skill` 的 BUNDLED_SKILL_RANK=600；`runtime` 是 `dsh-skill` 的
 * RUNTIME_RANK=250。`openai-project`(150) 与 `openai-custom`(400) 是本插件补充
 * 发现的来源，`skill-market`(450) 是 Skills 市场安装目录；取值插在语义最接近的
 * DSH 档位之间。
 */
const RANK_PROJECT_DSH = 100;
const RANK_OPENAI_PROJECT = 150;
const RANK_PROJECT_AGENTS = 200;
const RANK_RUNTIME = 250;
const RANK_CUSTOM = 300;
const RANK_USER_DSH = 400;
const RANK_OPENAI_CUSTOM = 400;
const RANK_SKILL_MARKET = 450;
const RANK_USER_AGENTS = 500;
const RANK_BUNDLED = 600;

/** 预设包名：其 `skills/` 目录即 DSH 的自定义技能根。 */
const PRESET_PACKAGE = "@deepseek-ai/dsh-agent-preset/package.json";

/** 解析结果：要么给出真实目录，要么给出无法解析的原因。 */
interface ResolvedRoot {
	path?: string;
	reason?: LocalizedText;
}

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
 * 解析基准的候选来源，按可靠性从高到低。
 *
 * 不能用 `process.cwd()` 当兜底：web 实例的 cwd 可能是任意用户目录，
 * 从那里解析包名必然失败。
 *
 * 1. `$DSH_INSTALL_DIR`：显式指定，最可靠，但 launcher 不一定设置；
 * 2. `process.argv[1]`：`dsh web` 时它就是 DSH 入口（可能是 bin 软链，取真实路径），
 *    与宿主在同一安装树内，实测稳定命中；
 * 3. `PATH` 上的 `dsh`：宿主被其他方式启动时（脚本、测试、嵌入）兜底；
 * 4. 本模块自身位置：插件与宿主同处一棵 node_modules 树时命中。
 */
function resolveBases(): { base: string; origin: string }[] {
	const bases: { base: string; origin: string }[] = [];
	const configured = process.env.DSH_INSTALL_DIR?.trim();
	if (configured !== undefined && configured !== "") {
		bases.push({ base: configured, origin: "$DSH_INSTALL_DIR" });
	}
	const entry = process.argv[1];
	if (entry !== undefined && entry !== "") {
		const real = realpathOf(entry);
		if (real !== undefined) bases.push({ base: real, origin: "DSH 入口文件" });
	}
	for (const directory of (process.env.PATH ?? "").split(delimiter)) {
		if (directory === "") continue;
		const real = realpathOf(join(directory, "dsh"));
		if (real !== undefined) {
			bases.push({ base: real, origin: "PATH 上的 dsh" });
			break;
		}
	}
	bases.push({ base: fileURLToPath(import.meta.url), origin: "插件自身位置" });
	return bases;
}

/** 取一个存在的路径的真实形式；不存在时返回 undefined。 */
function realpathOf(path: string): string | undefined {
	try {
		return realpathSync(path);
	}
	catch {
		return undefined;
	}
}

/**
 * 解析预设的 `skills/` 目录。
 *
 * 预设通过 `customSkillDirs` 指向自己包内的 `skills/`；这里用同样的机制解析，
 * 而不是把安装布局写死。逐个基准尝试，全都失败时把实际试过的基准写进原因，
 * 便于用户判断是环境问题还是插件问题。
 */
function resolvePresetSkillsDir(): ResolvedRoot {
	const tried: string[] = [];
	for (const { base, origin } of resolveBases()) {
		try {
			const require = createRequire(base);
			const manifest = require.resolve(PRESET_PACKAGE);
			return { path: join(dirname(manifest), "skills") };
		}
		catch {
			tried.push(origin);
		}
	}
	return { reason: text("root.unresolved.presetNotFound", { package: PRESET_PACKAGE, tried: tried.join(" / ") }) };
}

/** 构造一行来源说明。 */
function rootInfo(
	path: LocalizedText,
	source: string,
	rank: number,
	note: LocalizedText,
	resolved: ResolvedRoot,
): SkillRootInfo {
	if (resolved.path === undefined) {
		return { path, source, rank, note, unresolved: resolved.reason ?? text("root.unresolved.noDirectoryGeneric") };
	}
	return { path, source, rank, note, resolvedPath: resolved.path, exists: directoryExists(resolved.path) };
}

/**
 * 项目级技能根的候选位置。
 *
 * `project-dsh` / `project-agents` 由 DSH 扫描，基准是仓库根（从 cwd 向上找到的第一个
 * 含 `.git` 的目录）；`openai-project` 是本插件补充的逐层扫描，覆盖 cwd 到仓库根之间
 * 的每一层。三者都不能在服务端一次性给出绝对路径（随会话 cwd 变化），所以写成候选
 * 写法并由前端提示「按会话解析」。
 */
const PROJECT_ROOT_CANDIDATES = {
	"project-dsh": text("root.projectDsh.path"),
	"project-agents": text("root.projectAgents.path"),
	"openai-project": text("root.openaiProject.path"),
};

/**
 * `bundled` 来源的真实目录。
 *
 * 该来源由两部分构成：可选的 `$DSH_BUNDLED_SKILL_DIR`，以及各插件包通过
 * `ctx.skills.registerProvider` 注册的内置技能（资源在各包的 `assets/` 下，例如
 * `@deepseek-ai/dsh-skill-office`）。后者没有统一目录，因此只在设置了环境变量时
 * 给出单一绝对路径，否则如实说明「见技能清单里的真实路径」。
 */
function bundledRoot(): ResolvedRoot {
	const configured = process.env.DSH_BUNDLED_SKILL_DIR?.trim();
	if (configured !== undefined && configured !== "") return { path: configured };
	return { reason: text("root.unresolved.bundled") };
}

/**
 * 每个来源标签的完整说明。
 *
 * 结构服务于界面：`path` 是符号写法，`note` 讲它是什么，`resolved` 给出当前环境的
 * 真实目录或无法解析的原因。项目级与运行时来源没有单一的绝对路径，因此
 * `resolved` 留空、由 `unresolved` 说明它是随会话变化的。
 */
function sourceRoots(dataDir?: string): SkillRootInfo[] {
	const dshHome = resolveDshHome();
	const agentsHome = resolveAgentsHome();
	const preset = resolvePresetSkillsDir();
	const pluginDataDir = dataDir ?? join(dshHome, "prompt-scope");
	return [
		rootInfo(
			PROJECT_ROOT_CANDIDATES["project-dsh"],
			"project-dsh",
			RANK_PROJECT_DSH,
			text("root.projectDsh.note"),
			{ reason: text("root.unresolved.sessionRepo") },
		),
		rootInfo(
			PROJECT_ROOT_CANDIDATES["openai-project"],
			"openai-project",
			RANK_OPENAI_PROJECT,
			text("root.openaiProject.note"),
			{ reason: text("root.unresolved.sessionEachLevel") },
		),
		rootInfo(
			PROJECT_ROOT_CANDIDATES["project-agents"],
			"project-agents",
			RANK_PROJECT_AGENTS,
			text("root.projectAgents.note"),
			{ reason: text("root.unresolved.sessionRepo") },
		),
		rootInfo(
			text("root.runtime.path"),
			"runtime",
			RANK_RUNTIME,
			text("root.runtime.note"),
			{ reason: text("root.unresolved.noDirectory") },
		),
		rootInfo(
			text("root.custom.path"),
			"custom",
			RANK_CUSTOM,
			text("root.custom.note"),
			preset,
		),
		rootInfo(
			text("root.userDsh.path"),
			"user-dsh",
			RANK_USER_DSH,
			text("root.userDsh.note"),
			{ path: join(dshHome, "skills") },
		),
		rootInfo(
			text("root.openaiCustom.path"),
			"openai-custom",
			RANK_OPENAI_CUSTOM,
			text("root.openaiCustom.note"),
			{ reason: text("root.unresolved.customRoots") },
		),
		rootInfo(
			text("root.userAgents.path"),
			"user-agents",
			RANK_USER_AGENTS,
			text("root.userAgents.note"),
			{ path: join(agentsHome, "skills") },
		),
		rootInfo(
			text("root.skillMarket.path"),
			"skill-market",
			RANK_SKILL_MARKET,
			text("root.skillMarket.note"),
			{ path: join(pluginDataDir, "skills") },
		),
		rootInfo(
			text("root.bundled.path"),
			"bundled",
			RANK_BUNDLED,
			text("root.bundled.note"),
			bundledRoot(),
		),
	].sort((left, right) => left.rank - right.rank);
}

/**
 * 全部来源标签，按 rank 升序（数值小的先匹配）。
 *
 * 面板与验收都用它，避免调用方各自排序后顺序不一致。
 *
 * @returns 来源标签列表。
 */
export function skillSourceLabels(dataDir?: string): string[] {
	return sourceRoots(dataDir)
		.sort((left, right) => left.rank - right.rank)
		.map((root) => root.source);
}

/** 每个来源标签的目录说明，按来源名索引。 */
export function skillSourceRoots(dataDir?: string): Record<string, SkillRootInfo> {
	const table: Record<string, SkillRootInfo> = {};
	for (const root of sourceRoots(dataDir)) table[root.source] = root;
	return table;
}

/**
 * 全部来源的目录说明，按 rank 升序。
 *
 * 技能列表按来源分组展示时，组顺序与组内说明都取自这里；返回数组而不是映射，
 * 调用方无需再依赖对象的插入顺序。
 *
 * @returns 按 rank 升序的来源行。
 */
export function skillSourceList(dataDir?: string): SkillRootInfo[] {
	return sourceRoots(dataDir);
}

/**
 * 列出 DSH 提供的技能根（面板「DSH 提供的来源」区）。
 *
 * 只包含 DSH 自己扫描的根；插件补充的 `openai-*` 与运行时注册的 `runtime` 不在此列，
 * 它们出现在「排除来源」里并带同样的目录说明。
 *
 * @returns 面板展示用的来源行；顺序与 DSH 的优先级一致（先出现的优先）。
 */
export function hostSkillRoots(dataDir?: string): SkillRootInfo[] {
	// 合并展示后，DSH 提供的来源就是整张表里由 DSH 自己扫描的那几项；
	// 保持按 rank 升序，调用方（如探针）无需再排序。
	return sourceRoots(dataDir).filter((root) => DSH_OWNED_SOURCES.has(root.source));
}

/**
 * 由 DSH 提供的来源。
 *
 * 六个文件系统根由 `skill-filesystem` 扫描；`runtime` 由 `dsh-skill` 的
 * 运行时注册通道产生（RUNTIME_PROVIDER / RUNTIME_RANK=250），同样属于 DSH。
 * 只有 `openai-*` 与 `skill-market` 是本插件补充发现的。
 */
const DSH_OWNED_SOURCES = new Set([
	"project-dsh",
	"project-agents",
	"custom",
	"user-dsh",
	"user-agents",
	"bundled",
	"runtime",
]);
