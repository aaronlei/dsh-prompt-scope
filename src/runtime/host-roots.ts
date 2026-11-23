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
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { resolveAgentsHome, resolveDshHome } from "@deepseek-ai/dsh-home-paths";
import type { SkillRootInfo } from "../client/types.ts";

/** 预设包名：其 `skills/` 目录即 DSH 的自定义技能根。 */
const PRESET_PACKAGE = "@deepseek-ai/dsh-agent-preset/package.json";

/** 解析结果：要么给出真实目录，要么给出无法解析的原因。 */
interface ResolvedRoot {
	path?: string;
	reason?: string;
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
 * 解析预设的 `skills/` 目录。
 *
 * 预设通过 `customSkillDirs` 指向自己包内的 `skills/`；这里用同样的方式解析，
 * 而不是依赖安装布局写死路径。解析不出来时返回原因。
 */
function resolvePresetSkillsDir(): ResolvedRoot {
	try {
		const require = createRequire(import.meta.url);
		const manifest = require.resolve(PRESET_PACKAGE, { paths: [process.env.DSH_INSTALL_DIR ?? process.cwd()] });
		return { path: join(dirname(manifest), "skills") };
	}
	catch {
		// 再退一步：从插件自身的依赖树解析（与宿主同处一个 node_modules 树时命中）。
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
function rootInfo(path: string, source: string, note: string, resolved: ResolvedRoot): SkillRootInfo {
	if (resolved.path === undefined) {
		return { path, source, note, unresolved: resolved.reason ?? "当前环境没有对应的目录" };
	}
	return { path, source, note, resolvedPath: resolved.path, exists: directoryExists(resolved.path) };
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
	"project-dsh": "<仓库根>/.dsh/skills",
	"project-agents": "<仓库根>/.agents/skills",
	"openai-project": "<cwd 各层>/.agents/skills",
} as const;

/**
 * 每个来源标签的完整说明。
 *
 * 结构服务于界面：`path` 是符号写法，`note` 讲它是什么，`resolved` 给出当前环境的
 * 真实目录或无法解析的原因。项目级与运行时来源没有单一的绝对路径，因此
 * `resolved` 留空、由 `unresolved` 说明它是随会话变化的。
 */
function sourceRoots(): SkillRootInfo[] {
	const dshHome = resolveDshHome();
	const agentsHome = resolveAgentsHome();
	const preset = resolvePresetSkillsDir();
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
			preset,
		),
		rootInfo(
			"$DSH_BUNDLED_SKILL_DIR",
			"bundled",
			"DSH 发行版自带的内置技能。优先级最低（rank 600），同名技能会被其他来源覆盖，通常无需改动。",
			{ path: process.env.DSH_BUNDLED_SKILL_DIR?.trim() || undefined, reason: "$DSH_BUNDLED_SKILL_DIR 未设置" },
		),
		rootInfo(
			PROJECT_ROOT_CANDIDATES["project-dsh"],
			"project-dsh",
			"项目级：DSH 从会话 cwd 向上找到含 .git 的目录作为仓库根，再扫它下面的 .dsh/skills。",
			{ reason: "随会话 cwd 变化，运行时解析出仓库根后才有绝对路径" },
		),
		rootInfo(
			PROJECT_ROOT_CANDIDATES["project-agents"],
			"project-agents",
			"项目级：DSH 扫仓库根下的 .agents/skills（只扫仓库根这一层，不逐层）。",
			{ reason: "随会话 cwd 变化，运行时解析出仓库根后才有绝对路径" },
		),
		rootInfo(
			PROJECT_ROOT_CANDIDATES["openai-project"],
			"openai-project",
			"项目级：本插件补充扫描 cwd 到仓库根之间每层的 .agents/skills（DSH 只扫仓库根一层）。",
			{ reason: "随会话 cwd 变化，每层目录在运行时逐层解析" },
		),
		rootInfo(
			"<本插件配置>/extraSkillRoots",
			"openai-custom",
			"本插件配置文件里的 extraSkillRoots，加上设置页「自定义根」追加的目录。",
			{ reason: "由插件配置与用户设置决定，见上方「自定义根」列表" },
		),
		rootInfo(
			"（无磁盘目录）",
			"runtime",
			"运行时注册的进程内技能：其他插件通过 ctx.skills.register() 注册，不对应磁盘目录。",
			{ reason: "进程内注册的技能没有对应目录" },
		),
	];
}

/** 每个来源标签的目录说明，按来源名索引。 */
export function skillSourceRoots(): Record<string, SkillRootInfo> {
	const table: Record<string, SkillRootInfo> = {};
	for (const root of sourceRoots()) table[root.source] = root;
	return table;
}

/**
 * 列出 DSH 提供的技能根（面板「DSH 提供的来源」区）。
 *
 * 只包含 DSH 自己扫描的根；插件补充的 `openai-*` 与运行时注册的 `runtime` 不在此列，
 * 它们出现在「排除来源」里并带同样的目录说明。
 *
 * @returns 面板展示用的来源行；顺序与 DSH 的优先级一致（先出现的优先）。
 */
export function hostSkillRoots(): SkillRootInfo[] {
	const order = ["user-agents", "user-dsh", "custom", "bundled"];
	const table = skillSourceRoots();
	return order.map((source) => table[source]!);
}
