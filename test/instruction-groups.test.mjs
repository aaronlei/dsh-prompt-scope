/**
 * 会话面板「AGENTS.md」分区：按读取序号分组、整组启停。
 *
 * 序号与「指令来源」页一致（1 用户级 $DSH_HOME、2 $DSH_AGENTS_HOME、3 项目链、5 追加目录），
 * 既不是技能 rank，也不是 system prompt 的顺序值。
 *
 * 运行：node --test test/instruction-groups.test.mjs（或 pnpm test）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
	disabledInstructionPaths,
	groupInstructionFiles,
	linkedInstructionPaths,
	selectableInstructionFiles,
	toggleInstructionGroup,
	toggleLinkedInstruction,
	visibleInstructionFiles,
} from "../src/client/instruction-groups.ts";

/** 造一条清单项。 */
function file(displayPath, step, source, extra = {}) {
	return { displayPath, absolutePath: displayPath, enabled: true, step, source, ...extra };
}

test("groupInstructionFiles: 按读取序号分组并升序", () => {
	const groups = groupInstructionFiles([
		file("~/.dsh/AGENTS.md", 1, "user-dsh"),
		file("~/.agents/AGENTS.md", 2, "user-agents"),
		file("AGENTS.md", 3, "project"),
		file("src/AGENTS.md", 3, "project"),
		file("/home/u/ai/instructions/CLAUDE.md", 5, "plugin-extra"),
	]);
	assert.deepEqual(groups.map((group) => [group.step, group.source]), [
		[1, "user-dsh"],
		[2, "user-agents"],
		[3, "project"],
		[5, "plugin-extra"],
	]);
	assert.deepEqual(groups[2].files.map((item) => item.displayPath), ["AGENTS.md", "src/AGENTS.md"]);
});

test("groupInstructionFiles: 旧版 Host 缺 step/source 时归入未标注组并排最后", () => {
	const groups = groupInstructionFiles([
		{ displayPath: "legacy/AGENTS.md", absolutePath: "legacy/AGENTS.md", enabled: true },
		file("~/.dsh/AGENTS.md", 1, "user-dsh"),
	]);
	assert.deepEqual(groups.map((group) => group.step), [1, undefined]);
	assert.equal(groups[1].source, undefined);
});

test("toggleInstructionGroup: 整组统一设为勾选/取消", () => {
	const groups = groupInstructionFiles([
		file("AGENTS.md", 3, "project"),
		file("src/AGENTS.md", 3, "project"),
		file("/x/AGENTS.md", 5, "plugin-extra"),
	]);
	const off = toggleInstructionGroup({ "AGENTS.md": true, "src/AGENTS.md": false }, groups[0], true);
	assert.deepEqual(off, { "AGENTS.md": true, "src/AGENTS.md": true });
	const cleared = toggleInstructionGroup(off, groups[0], false);
	assert.equal(cleared["AGENTS.md"], false);
	assert.equal(cleared["src/AGENTS.md"], false);
	// 其它组不受影响。
	assert.equal(cleared["/x/AGENTS.md"], undefined);
});

test("selectableInstructionFiles: 来源被全局排除的文件不参与本会话勾选", () => {
	const files = [
		file("~/.dsh/AGENTS.md", 1, "user-dsh", { sourceExcluded: true }),
		file("AGENTS.md", 3, "project"),
	];
	assert.deepEqual(selectableInstructionFiles(files).map((item) => item.displayPath), ["AGENTS.md"]);
});

test("disabledInstructionPaths: 被排除来源的路径不写进会话/层覆盖", () => {
	const files = [
		file("~/.dsh/AGENTS.md", 1, "user-dsh", { sourceExcluded: true }),
		file("AGENTS.md", 3, "project"),
		file("src/AGENTS.md", 3, "project"),
	];
	const disabled = disabledInstructionPaths(files, {
		"~/.dsh/AGENTS.md": false,
		"AGENTS.md": false,
		"src/AGENTS.md": true,
	});
	assert.deepEqual(disabled, ["AGENTS.md"], "只记录非来源排除且未勾选的路径");
});

test("groupInstructionFiles: 合并组文件保留在各自分组并带 mergeLeader", () => {
	const groups = groupInstructionFiles([
		file("~/.dsh/AGENTS.md", 1, "user-dsh", { mergeLeader: "~/.dsh/AGENTS.md", mergedWith: ["~/.agents/AGENTS.md"] }),
		file("~/.agents/AGENTS.md", 2, "user-agents", { mergeLeader: "~/.dsh/AGENTS.md", mergedWith: ["~/.dsh/AGENTS.md"] }),
	]);
	assert.equal(groups[1].files[0].mergeLeader, "~/.dsh/AGENTS.md");
});

test("linkedInstructionPaths: 同组合并文件的勾选联动", () => {
	const files = [
		file("~/.dsh/AGENTS.md", 1, "user-dsh", { mergeLeader: "~/.dsh/AGENTS.md", mergedWith: ["~/.agents/AGENTS.md"] }),
		file("~/.agents/AGENTS.md", 2, "user-agents", { mergeLeader: "~/.dsh/AGENTS.md", mergedWith: ["~/.dsh/AGENTS.md"] }),
		file("AGENTS.md", 3, "project"),
	];
	assert.deepEqual(linkedInstructionPaths(files, "~/.agents/AGENTS.md"), ["~/.dsh/AGENTS.md", "~/.agents/AGENTS.md"]);
	assert.deepEqual(linkedInstructionPaths(files, "AGENTS.md"), ["AGENTS.md"], "独立文件不联动");

	const on = toggleLinkedInstruction({ "~/.dsh/AGENTS.md": false, "~/.agents/AGENTS.md": false }, files, "~/.agents/AGENTS.md", true);
	assert.deepEqual(on, { "~/.dsh/AGENTS.md": true, "~/.agents/AGENTS.md": true });
	const off = toggleLinkedInstruction(on, files, "~/.dsh/AGENTS.md", false);
	assert.equal(off["~/.dsh/AGENTS.md"], false);
	assert.equal(off["~/.agents/AGENTS.md"], false, "取消任意一份=整组取消");
});

test("visibleInstructionFiles: 合并组只留实际下发的那一份（首领）", () => {
	const files = [
		file("~/.dsh/AGENTS.md", 1, "user-dsh", { mergeLeader: "~/.dsh/AGENTS.md", mergedWith: ["~/.agents/AGENTS.md"] }),
		file("~/.agents/AGENTS.md", 2, "user-agents", { mergeLeader: "~/.dsh/AGENTS.md", mergedWith: ["~/.dsh/AGENTS.md"] }),
		file("AGENTS.md", 3, "project"),
	];
	assert.deepEqual(
		visibleInstructionFiles(files).map((item) => item.displayPath),
		["~/.dsh/AGENTS.md", "AGENTS.md"],
		"同组只显示一条，且是真正下发的那份，分组标题才对得上",
	);
});

test("visibleInstructionFiles: 独立文件不受影响，同 step 时保留靠前那条", () => {
	const files = [
		file("/a/AGENTS.md", 5, "plugin-extra", { mergeLeader: "/a/AGENTS.md", mergedWith: ["/b/AGENTS.md"] }),
		file("/b/AGENTS.md", 5, "plugin-extra", { mergeLeader: "/a/AGENTS.md", mergedWith: ["/a/AGENTS.md"] }),
		file("/c/AGENTS.md", 5, "plugin-extra"),
	];
	assert.deepEqual(visibleInstructionFiles(files).map((item) => item.displayPath), ["/a/AGENTS.md", "/c/AGENTS.md"]);
});
