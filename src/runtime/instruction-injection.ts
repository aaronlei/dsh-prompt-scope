/**
 * 追加指令目录的注入：把 `<root>/AGENTS.md` / `CLAUDE.md` 变成一条
 * `<system-reminder>` 包裹的 durable user 消息。
 *
 * 与宿主 `@deepseek-ai/dsh-agent-instructions` 同形态（`render.ts`）：
 * 一条 user 消息内用 `Instructions from: <path>` 分段；文件内容变化用
 * `Updated instructions from: <path>`，文件被删除或禁用用
 * `Instructions removed: <path>`。形态一致才能让本插件自己的
 * `Instructions from: ` 前缀裁剪（会话级禁用）继续生效。
 *
 * 纯函数，便于单测；读写文件与发消息在 `session-runtime.ts`。
 *
 * @module dsh-prompt-scope/runtime/instruction-injection
 */
import type { InstructionSection, InstructionSectionAction } from "./types.ts";
import { estimateTokens } from "./util.ts";

/** `<system-reminder>` 帧（与宿主渲染一致）。 */
const FRAME_OPEN = "<system-reminder>";
const FRAME_CLOSE = "</system-reminder>";

/** 段首前缀；与宿主的 `sectionText` 保持一致，裁剪逻辑按它切段。 */
export const INSTRUCTION_SECTION_PREFIX = "Instructions from: ";

/** 本插件注入内容的总体上限；宿主对每条指令链也是 65536 字节。 */
export const MAX_INJECTED_BYTES = 65_536;

/** 单个指令文件的读取上限；超过则跳过（宿主同类限制）。 */
export const MAX_SOURCE_BYTES = 1_048_576;

/** 基线形态的介绍句，取自宿主 `render.ts` 的 `AGENT_INSTRUCTIONS_INTRO`。 */
const INTRO = "The following workspace instructions may be relevant to your work. "
	+ "Use them as guidance when applicable. More specific instructions take precedence over broader ones. "
	+ "They do not override system, developer, or direct user instructions.";

/** 文件变化时的提示句，取自宿主 `render.ts`。 */
const UPDATE_TEXT = "This file changed after it was loaded. "
	+ "Use the following content instead of the previously loaded instructions from this file.";

/** 文件被删除/禁用时的提示句，取自宿主 `render.ts`。 */
const REMOVE_TEXT = "The previously loaded instructions from this file no longer apply.";

/** 转义帧结束标记，避免文件内容提前截断 `<system-reminder>`。 */
function escapeFrameBody(body: string): string {
	return body.replaceAll(FRAME_CLOSE, "<\\/system-reminder>");
}

/** 从消息 content 块里拼出文本（与宿主的 `textOfContent` 同口径）。 */
export function messageText(content: unknown): string | undefined {
	if (!Array.isArray(content)) return undefined;
	const parts: string[] = [];
	for (const block of content) {
		const record = block as { type?: string; text?: unknown };
		if (record?.type === "text" && typeof record.text === "string") parts.push(record.text);
	}
	return parts.length === 0 ? undefined : parts.join("\n");
}

/**
 * 解析一段指令消息文本里的分段。
 *
 * @param text - 指令消息的完整文本（含 `<system-reminder>` 帧）。
 * @returns 按出现顺序的分段；`replace` 的内容已去掉变化提示句。
 */
export function instructionSectionsFromText(text: string): InstructionSection[] {
	const sections: InstructionSection[] = [];
	let current: { action: InstructionSectionAction; displayPath: string; lines: string[] } | undefined;
	const flush = (): void => {
		if (current === undefined) return;
		const body = current.lines.join("\n").trim();
		const content = current.action === "replace" && body.startsWith(UPDATE_TEXT)
			? body.slice(UPDATE_TEXT.length).trim()
			: body;
		sections.push({ action: current.action, displayPath: current.displayPath, content });
	};
	for (const line of text.split("\n")) {
		if (line.trim() === FRAME_CLOSE) {
			flush();
			current = undefined;
			continue;
		}
		const header = /^(Instructions from|Updated instructions from|Instructions removed): (.+)$/.exec(line.trim());
		if (header !== null) {
			flush();
			const action: InstructionSectionAction = header[1] === "Instructions from"
				? "set"
				: (header[1] === "Updated instructions from" ? "replace" : "remove");
			current = { action, displayPath: header[2].trim(), lines: [] };
			continue;
		}
		if (current !== undefined) current.lines.push(line);
	}
	flush();
	return sections;
}

/** 已知内容表：把历史里的分段折叠成「路径 → 当前生效内容」。 */
export function mergeInstructionSections(
	target: Map<string, string>,
	sections: readonly InstructionSection[],
): Map<string, string> {
	for (const section of sections) {
		if (section.action === "remove") target.delete(section.displayPath);
		else target.set(section.displayPath, section.content.trim());
	}
	return target;
}

/**
 * 规划本次要发送的分段。
 *
 * @param desired - 当前启用且存在的文件（绝对路径 + 原文）。
 * @param known - 会话历史里已下发的「路径 → 内容」。
 * @param managed - 本插件负责的全部候选路径（含已删除/被禁用的，用于发撤回）。
 * @returns 需要发送的分段；空数组表示无需注入。
 */
export function planInstructionSections(
	desired: readonly { path: string; content: string }[],
	known: ReadonlyMap<string, string>,
	managed: readonly string[],
): InstructionSection[] {
	const sections: InstructionSection[] = [];
	const desiredPaths = new Set<string>();
	for (const item of desired) {
		desiredPaths.add(item.path);
		const previous = known.get(item.path);
		if (previous !== undefined && previous === item.content.trim()) continue;
		sections.push({
			action: previous === undefined ? "set" : "replace",
			displayPath: item.path,
			content: item.content,
		});
	}
	for (const path of managed) {
		if (desiredPaths.has(path)) continue;
		if (!known.has(path)) continue;
		sections.push({ action: "remove", displayPath: path, content: "" });
	}
	return sections;
}

/** 一节候选文件：用于「同一份内容/同一个真实文件只下发一次」的判定。 */
export interface InstructionDedupeInput {
	displayPath: string;
	/** 解析符号链接后的真实路径；解析失败时用绝对路径。 */
	realPath: string;
	/** 文件正文（比较时 trim）；读不到时缺省。 */
	content?: string;
	/** 本会话是否启用；禁用的文件不参与「谁赢」的判定。 */
	enabled: boolean;
}

/** 一个文件的去重关系：它属于哪个合并组、组内还有谁。 */
export interface InstructionMergeMark {
	/**
	 * 合并组键 = 组内实际下发那一份的 displayPath；不属于任何合并组时缺省。
	 *
	 * 首领自己的 `group` 就是它自己（组内互相可见）；判「重复、不单独下发」要用
	 * `group !== undefined && group !== displayPath`，不能只看 `group` 是否存在。
	 */
	group?: string;
	/** 组内除自己以外的其它路径；没有合并时为空数组。 */
	mergedWith: string[];
}

/**
 * 标记指令文件的合并关系（靠前者赢）。
 *
 * 两种重复都要合并：同一个真实文件（`~/.dsh/AGENTS.md` 软链到 `~/.agents/AGENTS.md`）
 * 与同一份内容（两份相同副本）。宿主的去重只发生在同一个候选组内，这里按整条链去重，
 * 因为追加目录注入的文本如果和宿主已下发的内容重复，模型会收到两遍。
 *
 * 实现约定：内容或真实路径比较都用「靠前且启用」的文件当赢家；禁用的文件既不参与比较，
 * 也不会被并进任何组（用户禁用后，同内容的另一份应当能顶上）。空文件不参与内容比较。
 *
 * @param files - 按读取顺序排列的候选文件。
 * @returns 与 `files` 等长的合并关系；`group` 缺省表示它自己独立下发。
 */
export function markInstructionDuplicates(files: readonly InstructionDedupeInput[]): InstructionMergeMark[] {
	const winnersByRealPath = new Map<string, string>();
	const winnersByContent = new Map<string, string>();
	const leaders: (string | undefined)[] = [];
	for (const file of files) {
		if (!file.enabled) {
			leaders.push(undefined);
			continue;
		}
		const content = file.content?.trim();
		const duplicate = winnersByRealPath.get(file.realPath)
			?? (content === undefined || content === "" ? undefined : winnersByContent.get(content));
		leaders.push(duplicate === file.displayPath ? undefined : duplicate);
		if (duplicate !== undefined) continue;
		winnersByRealPath.set(file.realPath, file.displayPath);
		if (content !== undefined && content !== "") winnersByContent.set(content, file.displayPath);
	}
	// 只有「有人跟随」的赢家才成组：独立文件不必出现在任何合并关系里。
	const followerLeaders = new Set(leaders.filter((leader): leader is string => leader !== undefined));
	const groupOf = files.map((file, index) => leaders[index]
		?? (followerLeaders.has(file.displayPath) ? file.displayPath : undefined));
	const members = new Map<string, string[]>();
	groupOf.forEach((group, index) => {
		if (group === undefined) return;
		const bucket = members.get(group);
		if (bucket === undefined) members.set(group, [files[index].displayPath]);
		else bucket.push(files[index].displayPath);
	});
	return files.map((file, index) => {
		const group = groupOf[index];
		if (group === undefined) return { mergedWith: [] };
		// 组内成员（含首领）互相可见，界面据此展开「合并 N 份」。
		const others = (members.get(group) ?? []).filter((path) => path !== file.displayPath);
		return others.length === 0 ? { mergedWith: [] } : { group, mergedWith: others };
	});
}

/** 预览用的一份指令文件：已按「启用 + 去重」过滤，按读取顺序排列。 */
export interface PreviewInstructionFile {
	displayPath: string;
	content: string;
	/** 读取序号（1..5）；5 = 本插件追加目录，其余是宿主读取的位置。 */
	step: number;
}

/** 一条预计下发的指令消息。 */
export interface PreviewInstructionMessage {
	/** 消息归属：宿主基线（用户级 + 项目链）或本插件追加目录。 */
	label: "host" | "plugin";
	sections: { displayPath: string; chars: number; tokens: number }[];
	text: string;
	chars: number;
	tokens: number;
}

/** 指令预览结果：按当前配置推算「会下发什么」，不依赖会话是否已经发过请求。 */
export interface PreviewInstructionResult {
	messages: PreviewInstructionMessage[];
	/** 将下发的文件（已去重），按读取顺序。 */
	files: { displayPath: string; chars: number; tokens: number }[];
	chars: number;
	tokens: number;
}

/** 本插件追加目录的读取序号；面板分组与「宿主/插件」消息拆分都用它。 */
export const PLUGIN_STEP = 5;

/** 不在基线清单里的指令路径（宿主会话内动态补读的子目录）的来源标签。 */
export const SESSION_NESTED_INSTRUCTION_SOURCE = "session-nested";

/**
 * 一份指令文件属于哪个来源。
 *
 * 基线清单（宿主发现 + 本插件追加目录）里的路径直接查表；动态补读的子目录文件
 * 不在清单里，按「会话内动态」归类——这是排除 `session-nested` 的判定依据。
 *
 * @param sourceByPath - displayPath → 来源标签。
 * @param displayPath - 待判定的模型可见路径。
 * @returns 来源标签。
 */
export function instructionSourceOf(
	sourceByPath: ReadonlyMap<string, string>,
	displayPath: string,
): string {
	return sourceByPath.get(displayPath) ?? SESSION_NESTED_INSTRUCTION_SOURCE;
}

/**
 * 这份指令文件是否因所属来源被全局排除而不应下发。
 *
 * @param sourceByPath - displayPath → 来源标签。
 * @param disabledSources - 被全局排除的来源标签。
 * @param displayPath - 待判定的模型可见路径。
 */
export function isInstructionExcludedBySource(
	sourceByPath: ReadonlyMap<string, string>,
	disabledSources: ReadonlySet<string>,
	displayPath: string,
): boolean {
	if (disabledSources.size === 0) return false;
	return disabledSources.has(instructionSourceOf(sourceByPath, displayPath));
}

/**
 * 按当前配置推算指令消息（**预览**，不等会话先发一次请求）。
 *
 * 形态与真实下发一致：宿主读取的文件合成一条 `<system-reminder>`（带介绍句），
 * 本插件追加目录再合成一条，段首都是 `Instructions from: <路径>`。
 * 调用方负责先过滤「禁用」与「合并组里不下发的那几份」，这里的 `files` 就是要发的内容。
 *
 * @param files - 将下发的文件（按读取顺序，已去重）。
 * @returns 每条消息的原文与文件清单。
 */
export function previewInstructionMessages(files: readonly PreviewInstructionFile[]): PreviewInstructionResult {
	const hostFiles = files.filter((file) => file.step !== PLUGIN_STEP);
	const pluginFiles = files.filter((file) => file.step === PLUGIN_STEP);
	const messages: PreviewInstructionMessage[] = [];
	for (const [label, group] of [["host", hostFiles], ["plugin", pluginFiles]] as const) {
		if (group.length === 0) continue;
		const sections = group.map((file) => ({
			action: "set" as const,
			displayPath: file.displayPath,
			content: file.content,
		}));
		const text = renderInstructionText(sections);
		if (text === undefined) continue;
		messages.push({
			label,
			sections: group.map((file) => ({
				displayPath: file.displayPath,
				chars: file.content.length,
				tokens: estimateTokens(file.content),
			})),
			text,
			chars: text.length,
			tokens: estimateTokens(text),
		});
	}
	return {
		messages,
		files: files.map((file) => ({
			displayPath: file.displayPath,
			chars: file.content.length,
			tokens: estimateTokens(file.content),
		})),
		chars: files.reduce((sum, file) => sum + file.content.length, 0),
		tokens: files.reduce((sum, file) => sum + estimateTokens(file.content), 0),
	};
}

/**
 * 这份文件是否需要单独下发（`false` = 它已被组内更靠前的一份代表）。
 *
 * 首领的 `group` 等于自己，所以不能只看 `group` 是否存在——这是「合并组互相可见」之后
 * 最容易踩的坑：写错会把首领也当成重复，结果一条都不发。
 *
 * @param mark - 去重关系。
 * @param displayPath - 这份文件自己的路径。
 */
export function isDuplicateInstruction(mark: InstructionMergeMark, displayPath: string): boolean {
	return mark.group !== undefined && mark.group !== displayPath;
}

/** 单段文本。 */
function sectionText(section: InstructionSection): string {
	switch (section.action) {
		case "set":
			return `${INSTRUCTION_SECTION_PREFIX}${section.displayPath}\n\n${section.content}`;
		case "replace":
			return `Updated instructions from: ${section.displayPath}\n\n${UPDATE_TEXT}\n\n${section.content}`;
		case "remove":
			return `Instructions removed: ${section.displayPath}\n\n${REMOVE_TEXT}`;
	}
}

/**
 * 把分段渲染成一条 `<system-reminder>` 消息文本。
 *
 * 全部是首次下发（`set`）时带上宿主那句介绍；只要有变化或撤回就不带，
 * 与宿主「基线带介绍、增量不带」的行为一致。
 *
 * @param sections - 分段列表。
 * @param maxBytes - 本帧的总字节上限；超出的分段被略过并记入提示。
 * @returns 消息文本；没有可发送的分段时 undefined。
 */
export function renderInstructionText(sections: readonly InstructionSection[], maxBytes = MAX_INJECTED_BYTES): string | undefined {
	if (sections.length === 0) return undefined;
	const allSet = sections.every((section) => section.action === "set");
	const blocks: string[] = [];
	const omitted: string[] = [];
	let bytes = 0;
	for (const section of sections) {
		const block = sectionText(section);
		const size = Buffer.byteLength(block, "utf8");
		if (bytes + size > maxBytes) {
			omitted.push(section.displayPath);
			continue;
		}
		bytes += size;
		blocks.push(block);
	}
	if (blocks.length === 0) return undefined;
	const marker = omitted.length === 0
		? ""
		: `Workspace instruction budget ${String(maxBytes)} bytes: omitted ${omitted.join(", ")}`;
	const body = [marker, allSet ? INTRO : "", ...blocks].filter((block) => block !== "").join("\n\n");
	return [FRAME_OPEN, escapeFrameBody(body), FRAME_CLOSE].join("\n");
}
