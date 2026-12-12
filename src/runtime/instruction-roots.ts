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
import type { InstructionSourceInfo } from "../client/types.ts";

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
const PROJECT_UNRESOLVED = "随会话 cwd 变化：运行时从仓库根（含 .git 的目录）逐层解析到 cwd 才有绝对路径";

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
	path: string;
	files: readonly string[];
	owner: "host" | "plugin";
	note: string;
	/** 真实文件路径；缺省表示无法解析。 */
	resolvedPath?: string;
	/** 无法解析真实路径时的原因。 */
	unresolved?: string;
}): InstructionSourceInfo {
	const base = {
		source: spec.source,
		step: spec.step,
		path: spec.path,
		files: [...spec.files],
		owner: spec.owner,
		note: spec.note,
	};
	if (spec.resolvedPath === undefined) return { ...base, unresolved: spec.unresolved ?? "当前环境没有对应的路径" };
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
			path: "$DSH_HOME/AGENTS.md",
			files: ["AGENTS.md"],
			owner: "host",
			note: "用户级：harness home 下的单个 AGENTS.md，对所有会话生效。$DSH_HOME 未设置时就是 ~/.dsh。",
			resolvedPath: join(dshHome, "AGENTS.md"),
		}),
		sourceInfo({
			source: "user-agents",
			step: STEP_USER_AGENTS,
			path: "~/.agents/AGENTS.md",
			files: ["AGENTS.md"],
			owner: "host",
			note: "跨工具共享的用户级指令文件（$DSH_AGENTS_HOME，默认 ~/.agents）。与上一条的内容相同则只下发一次；改环境变量会整体改到别处。",
			resolvedPath: join(agentsHome, "AGENTS.md"),
		}),
		sourceInfo({
			source: "project",
			step: STEP_PROJECT,
			path: "<仓库根>…<cwd>",
			files: PROJECT_FILE_NAMES,
			owner: "host",
			note: "项目级：从会话 cwd 向上找到含 .git 的目录作为仓库根，再逐层向下到 cwd；每层先读 AGENTS.md / CLAUDE.md，再读 AGENTS.local.md / CLAUDE.local.md 覆盖层。越靠近 cwd 越具体，内容冲突时后者优先。",
			unresolved: PROJECT_UNRESOLVED,
		}),
		sourceInfo({
			source: "session-nested",
			step: STEP_SESSION_NESTED,
			path: "<cwd 下的子目录>",
			files: PROJECT_FILE_NAMES,
			owner: "host",
			note: "会话内动态：模型经 fs 工具读写某个子目录时，补读该目录的同组候选文件（提示词里以 Additional instructions 出现），不限于启动时的仓库根→cwd 链。",
			unresolved: "只在会话内按工具实际触达的目录解析",
		}),
		sourceInfo({
			source: "plugin-extra",
			step: STEP_PLUGIN_EXTRA,
			path: "<本插件配置>/extraAgentsRoots",
			files: PLUGIN_FILE_NAMES,
			owner: "plugin",
			note: "本插件补充的指令目录：每个目录顶层的这两个文件，不递归；已出现在 DSH 清单里的文件跳过。DSH 自己不会读这些位置。",
			unresolved: "由插件配置与用户设置决定，见下方「指令文件目录」列表",
		}),
	];
}
