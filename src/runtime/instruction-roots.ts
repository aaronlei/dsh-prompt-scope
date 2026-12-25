/**
 * 指令来源表：DSH 到底从哪里读 `AGENTS.md` 这类指令文件。
 *
 * 与 `host-roots.ts`（技能来源）同一套做法：能解析出真实路径就给真实路径，
 * 解析不出来就给候选写法与原因，不留只有名字的裸条目。内容取自宿主
 * `@deepseek-ai/dsh-agent-instructions` 的实现（`config.ts` 的默认候选名、
 * `files.ts` 的 `discoverInstructionFiles`、`state.ts` 的动态补读）：
 *
 *   1. user-global：`<dshHome>/AGENTS.md`，然后 `<agentsHome>/AGENTS.md`
 *      （两条根同属一个候选组，内容相同只下发一次）；
 *   2. 项目链：从 cwd 向上找到第一个含 `.git` 的目录作为仓库根，再从仓库根
 *      逐层向下到 cwd，每层先读 `AGENTS.md` / `CLAUDE.md`，再读
 *      `AGENTS.local.md` / `CLAUDE.local.md` 覆盖层；
 *   3. 会话内动态：模型经 fs 工具读写某个子目录时，补读该目录的同一组候选名；
 *   4. 本插件补充：`extraAgentsRoots` 各目录顶层（不递归），DSH 不会读这些位置。
 *
 * 这里的编号只是**读取序号**（1、2、3…），与另外两套编号无关：
 * 技能来源用 skill 注册表的 `rank`（100 起、数值小者胜出），system prompt 段用
 * `order`（「顺序值」0 / 3050 / 10200）。宿主 `agent-instructions` 两者都没有——
 * 顺序完全由 `discoverInstructionFiles` 的遍历决定——所以不复用、也不仿造这两套数字，
 * 免得 100/300 被读成技能 rank、或被读成某个 system 段的顺序值。
 *
 * @module dsh-prompt-scope/runtime/instruction-roots
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { resolveAgentsHome, resolveDshHome } from "@deepseek-ai/dsh-home-paths";
import type { InstructionSourceInfo, LocalizedText, TextRef } from "../client/types.ts";

/** 构造一条 Host 文案引用，交给客户端按当前语言从 locale 字典求值。 */
function text(key: string): TextRef {
	return { key };
}

/**
 * 读取序号（1 起的连续整数，与 `docs/development-guide.md` §3.1 的「读取序号」一致）。
 *
 * 不是 rank、不是顺序值：见本模块开头的说明。
 */
const STEP_USER_DSH = 1;
const STEP_USER_AGENTS = 2;
const STEP_PROJECT = 3;
const STEP_SESSION_NESTED = 4;
const STEP_PLUGIN_EXTRA = 5;

/** 宿主的基础候选名（`DEFAULT_INSTRUCTION_FILE_CANDIDATES`）。 */
const HOST_FILE_NAMES = ["AGENTS.md", "CLAUDE.md"] as const;

/** 宿主的本地覆盖候选名（`DEFAULT_LOCAL_INSTRUCTION_FILE_CANDIDATES`）。 */
const HOST_LOCAL_FILE_NAMES = ["AGENTS.local.md", "CLAUDE.local.md"] as const;

/** 项目链每层实际读的候选名：基础文件在前，`.local` 覆盖层在后。 */
const PROJECT_FILE_NAMES = [...HOST_FILE_NAMES, ...HOST_LOCAL_FILE_NAMES];

/** 本插件补充目录读取的候选名；与宿主的默认基础候选一致，不含 `.local`。 */
const PLUGIN_FILE_NAMES = HOST_FILE_NAMES;

/** 项目级与动态来源都无法在服务端给出固定绝对路径，统一的解释。 */
const PROJECT_UNRESOLVED = text("instruction.unresolved.project");

/** 探测路径是否存在；权限类错误按不存在处理，不阻断页面。 */
function pathExists(path: string): boolean {
	try {
		return existsSync(path);
	}
	catch {
		return false;
	}
}

/** 构造一行指令来源。 */
function sourceInfo(spec: {
	source: string;
	step: number;
	path: LocalizedText;
	files: readonly string[];
	owner: "host" | "plugin";
	note: LocalizedText;
	/** 真实文件路径；缺省表示无法解析。 */
	resolvedPath?: string;
	/** 无法解析真实路径时的原因。 */
	unresolved?: LocalizedText;
}): InstructionSourceInfo {
	const base = {
		source: spec.source,
		step: spec.step,
		path: spec.path,
		files: [...spec.files],
		owner: spec.owner,
		note: spec.note,
	};
	if (spec.resolvedPath === undefined) return { ...base, unresolved: spec.unresolved ?? text("instruction.unresolved.noPath") };
	return { ...base, resolvedPath: spec.resolvedPath, exists: pathExists(spec.resolvedPath) };
}

/**
 * 全部指令来源，按读取序号升序。
 *
 * @returns 面板展示用的来源行。
 */
export function instructionSourceList(): InstructionSourceInfo[] {
	const dshHome = resolveDshHome();
	const agentsHome = resolveAgentsHome();
	return [
		sourceInfo({
			source: "user-dsh",
			step: STEP_USER_DSH,
			path: text("instruction.userDsh.path"),
			files: ["AGENTS.md"],
			owner: "host",
			note: text("instruction.userDsh.note"),
			resolvedPath: join(dshHome, "AGENTS.md"),
		}),
		sourceInfo({
			source: "user-agents",
			step: STEP_USER_AGENTS,
			path: text("instruction.userAgents.path"),
			files: ["AGENTS.md"],
			owner: "host",
			note: text("instruction.userAgents.note"),
			resolvedPath: join(agentsHome, "AGENTS.md"),
		}),
		sourceInfo({
			source: "project",
			step: STEP_PROJECT,
			path: text("instruction.project.path"),
			files: PROJECT_FILE_NAMES,
			owner: "host",
			note: text("instruction.project.note"),
			unresolved: PROJECT_UNRESOLVED,
		}),
		sourceInfo({
			source: "session-nested",
			step: STEP_SESSION_NESTED,
			path: text("instruction.sessionNested.path"),
			files: PROJECT_FILE_NAMES,
			owner: "host",
			note: text("instruction.sessionNested.note"),
			unresolved: text("instruction.unresolved.sessionNested"),
		}),
		sourceInfo({
			source: "plugin-extra",
			step: STEP_PLUGIN_EXTRA,
			path: text("instruction.pluginExtra.path"),
			files: PLUGIN_FILE_NAMES,
			owner: "plugin",
			note: text("instruction.pluginExtra.note"),
			unresolved: text("instruction.unresolved.pluginExtra"),
		}),
	];
}
