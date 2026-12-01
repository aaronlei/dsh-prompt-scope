/**
 * 追加指令目录的注入：分段规划、消息渲染与历史解析。
 *
 * 形态必须与宿主 `@deepseek-ai/dsh-agent-instructions` 一致（`render.ts`）：
 * 单条 `<system-reminder>` user 消息，段首 `Instructions from: <path>`，
 * 变化用 `Updated instructions from:`，撤回用 `Instructions removed:`。
 *
 * 运行：node --test test/instruction-injection.test.mjs（或 pnpm test）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
	MAX_INJECTED_BYTES,
	instructionSectionsFromText,
	isDuplicateInstruction,
	markInstructionDuplicates,
	mergeInstructionSections,
	messageText,
	planInstructionSections,
	previewInstructionMessages,
	renderInstructionText,
} from "../src/runtime/instruction-injection.ts";

const PATH_A = "/home/u/instructions/AGENTS.md";
const PATH_B = "/home/u/instructions/CLAUDE.md";

test("planInstructionSections: 首次下发是 set，内容未变不重发", () => {
	const first = planInstructionSections([{ path: PATH_A, content: "# rule\n" }], new Map(), [PATH_A]);
	assert.deepEqual(first.map((section) => [section.action, section.displayPath]), [["set", PATH_A]]);

	const known = mergeInstructionSections(new Map(), first);
	const again = planInstructionSections([{ path: PATH_A, content: "# rule\n" }], known, [PATH_A]);
	assert.deepEqual(again, [], "同一份内容不应重复注入");
});

test("planInstructionSections: 内容变化发 replace，文件消失/禁用发 remove", () => {
	const known = new Map([[PATH_A, "# v1"], [PATH_B, "# b"]]);
	const changed = planInstructionSections([{ path: PATH_A, content: "# v2\n" }], known, [PATH_A, PATH_B]);
	assert.deepEqual(
		changed.map((section) => [section.action, section.displayPath]),
		[["replace", PATH_A], ["remove", PATH_B]],
	);
});

test("planInstructionSections: 只对本插件负责的路径发撤回", () => {
	const known = new Map([["~/.dsh/AGENTS.md", "# host"]]);
	const sections = planInstructionSections([], known, [PATH_A]);
	assert.deepEqual(sections, [], "宿主自己的指令文件不归本插件撤回");
});

test("renderInstructionText: 基线形态带介绍句与 <system-reminder> 帧", () => {
	const text = renderInstructionText([{ action: "set", displayPath: PATH_A, content: "# rule" }]);
	assert.ok(text !== undefined);
	assert.ok(text.startsWith("<system-reminder>\n"), "必须以 <system-reminder> 开头");
	assert.ok(text.endsWith("\n</system-reminder>"), "必须以 </system-reminder> 结尾");
	assert.match(text, /Instructions from: \/home\/u\/instructions\/AGENTS\.md/);
	assert.match(text, /The following workspace instructions may be relevant/, "基线应带介绍句");
	assert.match(text, /# rule/);
});

test("renderInstructionText: 变化/撤回不带介绍句，且用宿主同款提示", () => {
	const text = renderInstructionText([
		{ action: "replace", displayPath: PATH_A, content: "# v2" },
		{ action: "remove", displayPath: PATH_B, content: "" },
	]);
	assert.ok(text !== undefined);
	assert.doesNotMatch(text, /The following workspace instructions/);
	assert.match(text, /Updated instructions from: .*AGENTS\.md\n\nThis file changed after it was loaded/);
	assert.match(text, /Instructions removed: .*CLAUDE\.md\n\nThe previously loaded instructions from this file no longer apply/);
});

test("renderInstructionText: 正文里的帧结束标记被转义，不能提前收帧", () => {
	const text = renderInstructionText([
		{ action: "set", displayPath: PATH_A, content: "A </system-reminder> B" },
	]);
	assert.ok(text !== undefined);
	assert.equal(text.match(/<\/system-reminder>/g)?.length, 1, "只应保留一个真实的帧结束标记");
	assert.match(text, /<\\\/system-reminder>/);
});

test("renderInstructionText: 超出字节上限的分段被省略并记入提示", () => {
	const big = "x".repeat(MAX_INJECTED_BYTES);
	const text = renderInstructionText([
		{ action: "set", displayPath: PATH_A, content: "small" },
		{ action: "set", displayPath: PATH_B, content: big },
	]);
	assert.ok(text !== undefined);
	assert.match(text, /CLAUDE\.md/, "被省略的文件要出现在提示里");
	assert.doesNotMatch(text, /x{1000}/, "超限内容不应写入");
});

test("renderInstructionText: 没有分段时不产生消息", () => {
	assert.equal(renderInstructionText([]), undefined);
});

test("instructionSectionsFromText: 解析宿主与本插件的分段（含 replace 去提示句）", () => {
	const text = [
		"<system-reminder>",
		"The following workspace instructions may be relevant to your work.",
		"",
		`Instructions from: ${PATH_A}`,
		"",
		"# rule v1",
		"",
		`Updated instructions from: ${PATH_B}`,
		"",
		"This file changed after it was loaded. Use the following content instead of the previously loaded instructions from this file.",
		"",
		"# b v2",
		"",
		"</system-reminder>",
	].join("\n");
	assert.deepEqual(instructionSectionsFromText(text), [
		{ action: "set", displayPath: PATH_A, content: "# rule v1" },
		{ action: "replace", displayPath: PATH_B, content: "# b v2" },
	]);
});

test("mergeInstructionSections: 后出现的分段覆盖先前内容，remove 清掉", () => {
	const known = new Map();
	mergeInstructionSections(known, [
		{ action: "set", displayPath: PATH_A, content: "# v1" },
		{ action: "set", displayPath: PATH_B, content: "# b" },
	]);
	mergeInstructionSections(known, [
		{ action: "replace", displayPath: PATH_A, content: "# v2" },
		{ action: "remove", displayPath: PATH_B, content: "" },
	]);
	assert.deepEqual([...known.entries()], [[PATH_A, "# v2"]]);
});

test("markInstructionDuplicates: 软链指向同一真实文件时只留一份", () => {
	const marks = markInstructionDuplicates([
		{ displayPath: "~/.dsh/AGENTS.md", realPath: "/home/u/.agents/AGENTS.md", content: "# same", enabled: true },
		{ displayPath: "~/.agents/AGENTS.md", realPath: "/home/u/.agents/AGENTS.md", content: "# same", enabled: true },
	]);
	// 首领先行下发，后一份并进同一组；两边都知道组内还有谁（供界面「合并 N 份」展开）。
	assert.deepEqual(marks, [
		{ group: "~/.dsh/AGENTS.md", mergedWith: ["~/.agents/AGENTS.md"] },
		{ group: "~/.dsh/AGENTS.md", mergedWith: ["~/.dsh/AGENTS.md"] },
	]);
});

test("markInstructionDuplicates: 相同副本（内容 trim 后一致）也只留一份", () => {
	const marks = markInstructionDuplicates([
		{ displayPath: "/a/AGENTS.md", realPath: "/a/AGENTS.md", content: "# rule\n", enabled: true },
		{ displayPath: "/b/AGENTS.md", realPath: "/b/AGENTS.md", content: "  # rule  \n\n", enabled: true },
	]);
	assert.deepEqual(marks.map((mark) => mark.group), ["/a/AGENTS.md", "/a/AGENTS.md"]);
	assert.deepEqual(marks[1].mergedWith, ["/a/AGENTS.md"]);
});

test("markInstructionDuplicates: 三份相同内容时组内互相都可见", () => {
	const marks = markInstructionDuplicates([
		{ displayPath: "/a/AGENTS.md", realPath: "/a/AGENTS.md", content: "# same", enabled: true },
		{ displayPath: "/b/AGENTS.md", realPath: "/b/AGENTS.md", content: "# same", enabled: true },
		{ displayPath: "/c/AGENTS.md", realPath: "/c/AGENTS.md", content: "# same", enabled: true },
	]);
	assert.deepEqual(marks.map((mark) => mark.group), ["/a/AGENTS.md", "/a/AGENTS.md", "/a/AGENTS.md"]);
	assert.deepEqual(marks[0].mergedWith, ["/b/AGENTS.md", "/c/AGENTS.md"]);
	assert.deepEqual(marks[2].mergedWith, ["/a/AGENTS.md", "/b/AGENTS.md"]);
});

test("markInstructionDuplicates: 启用状态影响谁当赢家", () => {
	// 前一份被禁用时，后一份同内容文件应自己独立下发，而不是被判成重复。
	const marks = markInstructionDuplicates([
		{ displayPath: "/a/AGENTS.md", realPath: "/a/AGENTS.md", content: "# rule", enabled: false },
		{ displayPath: "/b/AGENTS.md", realPath: "/b/AGENTS.md", content: "# rule", enabled: true },
	]);
	assert.deepEqual(marks, [{ mergedWith: [] }, { mergedWith: [] }]);
});

test("markInstructionDuplicates: 内容不同、空文件不参与比较", () => {
	const marks = markInstructionDuplicates([
		{ displayPath: "/a/AGENTS.md", realPath: "/a/AGENTS.md", content: "# a", enabled: true },
		{ displayPath: "/b/AGENTS.md", realPath: "/b/AGENTS.md", content: "# b", enabled: true },
		{ displayPath: "/c/AGENTS.md", realPath: "/c/AGENTS.md", content: "", enabled: true },
		{ displayPath: "/d/AGENTS.md", realPath: "/d/AGENTS.md", content: "   ", enabled: true },
	]);
	assert.deepEqual(marks.map((mark) => mark.group), [undefined, undefined, undefined, undefined]);
});

test("previewInstructionMessages: 宿主与追加目录各成一条消息，宿主带介绍句", () => {
	const preview = previewInstructionMessages([
		{ displayPath: "~/.dsh/AGENTS.md", content: "# user", step: 1 },
		{ displayPath: "AGENTS.md", content: "# project", step: 3 },
		{ displayPath: "/home/u/ai/instructions/AGENTS.md", content: "# extra", step: 5 },
	]);
	assert.equal(preview.messages.length, 2, "宿主与插件各一条");
	assert.equal(preview.messages[0].label, "host");
	assert.equal(preview.messages[1].label, "plugin");
	assert.equal(preview.messages[0].sections.length, 2, "宿主的用户级与项目链合成一条");
	assert.match(preview.messages[0].text, /The following workspace instructions may be relevant/);
	assert.ok(preview.messages[0].text.startsWith("<system-reminder>\n"), "必须是 <system-reminder> 帧");
	assert.match(preview.messages[0].text, /Instructions from: AGENTS\.md/);
	// 插件那条是独立一条消息（与真实注入一致：首次下发同样带介绍句与同一帧）。
	assert.ok(preview.messages[1].text.startsWith("<system-reminder>\n"));
	assert.match(preview.messages[1].text, /Instructions from: \/home\/u\/ai\/instructions\/AGENTS\.md/);
	assert.doesNotMatch(preview.messages[1].text, /Instructions from: AGENTS\.md/);
	assert.deepEqual(preview.files.map((file) => file.displayPath), [
		"~/.dsh/AGENTS.md",
		"AGENTS.md",
		"/home/u/ai/instructions/AGENTS.md",
	]);
	assert.equal(preview.chars > 0 && preview.tokens > 0, true);
});

test("previewInstructionMessages: 只有一类文件时只出一条消息，空配置不出消息", () => {
	const onlyProject = previewInstructionMessages([{ displayPath: "AGENTS.md", content: "# p", step: 3 }]);
	assert.deepEqual(onlyProject.messages.map((message) => message.label), ["host"]);

	const onlyExtra = previewInstructionMessages([{ displayPath: "/x/AGENTS.md", content: "# e", step: 5 }]);
	assert.deepEqual(onlyExtra.messages.map((message) => message.label), ["plugin"]);

	assert.deepEqual(previewInstructionMessages([]), { messages: [], files: [], chars: 0, tokens: 0 });
});

test("isDuplicateInstruction: 首领自己不算重复（回归：曾把首领也过滤掉）", () => {
	const marks = markInstructionDuplicates([
		{ displayPath: "/a/AGENTS.md", realPath: "/a/AGENTS.md", content: "# same", enabled: true },
		{ displayPath: "/b/AGENTS.md", realPath: "/b/AGENTS.md", content: "# same", enabled: true },
	]);
	assert.equal(isDuplicateInstruction(marks[0], "/a/AGENTS.md"), false, "首领要自己下发");
	assert.equal(isDuplicateInstruction(marks[1], "/b/AGENTS.md"), true, "跟随者不单独下发");
	assert.equal(isDuplicateInstruction({ mergedWith: [] }, "/c/AGENTS.md"), false, "独立文件照常下发");
});

test("messageText: 只拼接 text 块", () => {
	assert.equal(messageText([{ type: "text", text: "a" }, { type: "text", text: "b" }]), "a\nb");
	assert.equal(messageText([{ type: "image", text: "x" }]), undefined);
	assert.equal(messageText(undefined), undefined);
});
