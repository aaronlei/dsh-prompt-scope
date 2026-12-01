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
