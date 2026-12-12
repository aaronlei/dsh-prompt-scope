/**
 * 指令文件分组：把会话面板的 `AGENTS.md` 清单按**读取序号**切组。
 *
 * 序号与「指令来源」页同一套（1 用户级 `$DSH_HOME`、2 `$DSH_AGENTS_HOME`、3 项目链、
 * 5 本插件追加目录），既不是技能的 `rank`，也不是 system prompt 的「顺序值」。
 * 旧版 Host 不返回 `step` / `source` 时归入「未标注来源」组，排最后。
 *
 * 与 React 解耦，便于单元测试。
 *
 * @module dsh-prompt-scope/client/instruction-groups
 */
import type { AgentsFileInfo } from "./types.ts";

/** 一个指令文件分组。 */
export interface InstructionGroup {
	/** 分组键：`step:source`。 */
	key: string;
	/** 读取序号；未知缺省。 */
	step?: number;
	/** 来源标签；未知缺省。 */
	source?: string;
	/** 组内文件，保持 Host 返回的顺序。 */
	files: AgentsFileInfo[];
}

/** 分组排序用的序号：未知组排最后。 */
function stepOf(group: InstructionGroup): number {
	return group.step ?? Number.MAX_SAFE_INTEGER;
}

/**
 * 按读取序号把指令文件分组。
 *
 * @param files - Host 返回的清单（已按读取顺序排列）。
 * @returns 分组列表，组顺序按读取序号升序。
 */
export function groupInstructionFiles(files: readonly AgentsFileInfo[]): InstructionGroup[] {
	const buckets = new Map<string, InstructionGroup>();
	for (const file of files) {
		const step = typeof file.step === "number" ? file.step : undefined;
		const source = typeof file.source === "string" && file.source !== "" ? file.source : undefined;
		const key = `${step === undefined ? "" : String(step)}:${source ?? ""}`;
		const existing = buckets.get(key);
		const group = existing ?? {
			key,
			...(step === undefined ? {} : { step }),
			...(source === undefined ? {} : { source }),
			files: [],
		};
		group.files.push(file);
		if (existing === undefined) buckets.set(key, group);
	}
	return [...buckets.values()].sort((left, right) => stepOf(left) - stepOf(right));
}

/**
 * 整组启用/取消：返回新的「displayPath → 是否启用」表。
 *
 * @param current - 当前勾选表。
 * @param group - 目标分组。
 * @param checked - 新的勾选状态。
 */
export function toggleInstructionGroup(
	current: Readonly<Record<string, boolean>>,
	group: InstructionGroup,
	checked: boolean,
): Record<string, boolean> {
	const next: Record<string, boolean> = { ...current };
	for (const file of group.files) next[file.displayPath] = checked;
	return next;
}

/**
 * 组内可以按会话/层勾选的文件。
 *
 * 来源已被全局排除的文件由全局设置决定，勾了也不会生效；把它们从组统计与
 * 整组勾选里剔除，避免界面给出「勾上就能恢复」的假象。
 *
 * @param files - 组内文件。
 */
export function selectableInstructionFiles(files: readonly AgentsFileInfo[]): AgentsFileInfo[] {
	return files.filter((file) => file.sourceExcluded !== true);
}

/**
 * 本次勾选结果里应写入禁用名单的路径。
 *
 * 全局来源排除优先于会话/作用域层：被排除来源的路径不写进层覆盖，
 * 否则取消全局排除后仍会被历史覆盖挡住。
 *
 * @param files - 指令清单。
 * @param enabled - displayPath → 是否勾选。
 */
export function disabledInstructionPaths(
	files: readonly AgentsFileInfo[],
	enabled: Readonly<Record<string, boolean>>,
): string[] {
	return files
		.filter((file) => file.sourceExcluded !== true && enabled[file.displayPath] === false)
		.map((file) => file.displayPath);
}

/**
 * 与某个文件「合并下发」的全部路径（含自己）。
 *
 * 同一份内容（软链或完全一样的副本）DSH 只下发一份，勾选联动才能表达
 * 「这份内容要还是不要」；不联动的行会出现「勾着却无效」。
 *
 * @param files - 当前清单。
 * @param displayPath - 被点击的文件。
 * @returns 同一合并组的路径；独立文件返回只含自己的数组。
 */
export function linkedInstructionPaths(
	files: readonly AgentsFileInfo[],
	displayPath: string,
): string[] {
	const self = files.find((file) => file.displayPath === displayPath);
	if (self?.mergeLeader === undefined) return [displayPath];
	const leader = self.mergeLeader;
	return files.filter((file) => file.mergeLeader === leader).map((file) => file.displayPath);
}

/**
 * 联动勾选：把同组文件一起设为 `checked`。
 *
 * @param current - 当前勾选表。
 * @param files - 当前清单。
 * @param displayPath - 被点击的文件。
 * @param checked - 新的勾选状态。
 */
export function toggleLinkedInstruction(
	current: Readonly<Record<string, boolean>>,
	files: readonly AgentsFileInfo[],
	displayPath: string,
	checked: boolean,
): Record<string, boolean> {
	const next: Record<string, boolean> = { ...current };
	for (const path of linkedInstructionPaths(files, displayPath)) next[path] = checked;
	return next;
}

/**
 * 只保留合并组的代表行：同组只显示**实际下发**的那一份（首领）。
 *
 * 同一份内容可能在多个读取位置出现（`~/.dsh/AGENTS.md` 与 `~/.agents/AGENTS.md`
 * 互为软链/副本）。若两行都留在面板里，用户会看到「读取顺序 1」「读取顺序 2」各一条，
 * 误以为是两份不同的指令。这里按组折叠成一条，代表行取首领：勾选框落在真正下发的那份上，
 * 分组标题也对应它的读取序号；组内其它路径收在「合并 N 份」里并标明「不单独下发」。
 * 勾选仍是联动的，禁用会同时写进组内全部路径。
 *
 * @param files - 完整清单。
 * @returns 折叠后的清单，顺序保持输入顺序。
 */
export function visibleInstructionFiles(files: readonly AgentsFileInfo[]): AgentsFileInfo[] {
	const representative = new Map<string, AgentsFileInfo>();
	for (const file of files) {
		const leader = file.mergeLeader;
		if (leader === undefined) continue;
		// 首领行优先；首领不在清单里时退回组内第一条（`files` 已按读取顺序排列，靠前者赢）。
		const current = representative.get(leader);
		if (current === undefined || file.displayPath === leader) representative.set(leader, file);
	}
	return files.filter((file) => {
		const leader = file.mergeLeader;
		if (leader === undefined) return true;
		return representative.get(leader)?.displayPath === file.displayPath;
	});
}
