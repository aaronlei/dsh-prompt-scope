/**
 * 技能分组测试：分组维度、组顺序与组说明。
 *
 * 分组只按来源标签切；组顺序沿用 Host 来源表的 rank，配置页的组说明也来自
 * 同一张表，避免「分组」和「技能来源」两个页面出现两套事实。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { groupSkills, UNSOURCED_SKILL_GROUP } from "../src/client/skill-groups.ts";

/** Host 来源表样本（rank 升序）。 */
const sources = [
	{ path: "p1", source: "project-dsh", rank: 100, note: "项目 .dsh/skills" },
	{ path: "p2", source: "custom", rank: 300, note: "预设 customSkillDirs" },
	{ path: "p3", source: "user-agents", rank: 500, note: "用户 ~/.agents/skills" },
	{ path: "p4", source: "bundled", rank: 600, note: "内置技能" },
];

test("groupSkills: 按来源分组，组内保持输入顺序", () => {
	const groups = groupSkills([
		{ name: "b", source: "custom" },
		{ name: "a", source: "project-dsh" },
		{ name: "c", source: "custom" },
	], sources);
	assert.deepEqual(groups.map((group) => group.source), ["project-dsh", "custom"]);
	assert.deepEqual(groups[1].skills.map((skill) => skill.name), ["b", "c"]);
	// 组标题沿用来源表的 rank，与「技能来源」页签一致。
	assert.deepEqual(groups.map((group) => group.rank), [100, 300]);
});

test("groupSkills: 组顺序按 rank 升序，未知来源与空来源排在最后", () => {
	const groups = groupSkills([
		{ name: "z", source: "third-party" },
		{ name: "n", source: "user-agents" },
		{ name: "u" },
		{ name: "b", source: "bundled" },
	], sources);
	assert.deepEqual(
		groups.map((group) => group.source),
		["user-agents", "bundled", "third-party", UNSOURCED_SKILL_GROUP],
	);
});

test("groupSkills: 组说明取自来源表 note，未知来源没有说明", () => {
	const groups = groupSkills([{ name: "a", source: "custom" }], sources);
	assert.equal(groups[0].hint, "预设 customSkillDirs");
	const unknown = groupSkills([{ name: "x", source: "third-party" }], sources);
	assert.equal(unknown[0].hint, undefined);
	assert.equal(unknown[0].rank, undefined);
});

test("groupSkills: 来源表缺省时按来源名排序", () => {
	const groups = groupSkills([
		{ name: "x", source: "b-source" },
		{ name: "y", source: "a-source" },
	]);
	assert.deepEqual(groups.map((group) => group.source), ["a-source", "b-source"]);
});

test("groupSkills: 空列表返回空分组", () => {
	assert.deepEqual(groupSkills([]), []);
});
