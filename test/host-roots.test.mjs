/**
 * 技能来源说明测试：每个来源标签都要能解释自己对应什么。
 *
 * 运行：node --test test/host-roots.test.mjs（或 pnpm test）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { hostSkillRoots, SKILL_SOURCE_NOTES } from "../src/runtime/host-roots.ts";
import { mergeSkillSourceLabels } from "../src/runtime/settings.ts";

test("SKILL_SOURCE_NOTES: 面板列出的每个来源标签都有说明", () => {
	const labels = mergeSkillSourceLabels([]);
	assert(labels.length > 0, "候选标签不应为空");
	for (const label of labels) {
		const note = SKILL_SOURCE_NOTES[label];
		assert(typeof note === "string" && note.trim() !== "", `来源标签 ${label} 缺少说明`);
	}
});

test("SKILL_SOURCE_NOTES: 说明覆盖 DSH 侧与插件侧的全部来源", () => {
	// DSH `skill-filesystem` 的 source 取值 + 本插件的 openai-* + 运行时注册。
	const expected = [
		"project-dsh",
		"project-agents",
		"custom",
		"user-dsh",
		"user-agents",
		"bundled",
		"openai-project",
		"openai-custom",
		"runtime",
	];
	for (const source of expected) {
		const note = SKILL_SOURCE_NOTES[source];
		assert(typeof note === "string" && note.trim() !== "", `缺少 ${source} 的说明`);
	}
});

test("hostSkillRoots: 每行都有说明，且要么给出真实目录要么说明原因", () => {
	const roots = hostSkillRoots();
	assert.equal(roots.length, 4, "当前应列出 4 个 DSH 提供的技能根");
	for (const root of roots) {
		assert(typeof root.path === "string" && root.path !== "", "符号写法不能为空");
		assert(typeof root.source === "string" && root.source !== "", "来源标签不能为空");
		assert(typeof root.note === "string" && root.note.trim() !== "", `${root.path} 缺少说明`);
		const hasReal = typeof root.resolvedPath === "string" && root.resolvedPath.startsWith("/");
		const hasReason = typeof root.unresolved === "string" && root.unresolved !== "";
		assert(hasReal || hasReason, `${root.path} 既没有真实目录也没有说明原因`);
		if (hasReal) {
			assert.equal(typeof root.exists, "boolean", `${root.path} 的真实目录要标注是否存在`);
		}
	}
});

test("hostSkillRoots: $DSH_HOME 与 $DSH_AGENTS_HOME 影响解析出的真实目录", () => {
	const before = hostSkillRoots();
	const userDsh = before.find((root) => root.source === "user-dsh");
	const userAgents = before.find((root) => root.source === "user-agents");
	assert(userDsh !== undefined && userAgents !== undefined, "应包含 user-dsh 与 user-agents");

	const originalDsh = process.env.DSH_HOME;
	const originalAgents = process.env.DSH_AGENTS_HOME;
	try {
		process.env.DSH_HOME = "/tmp/pscope-home-probe";
		process.env.DSH_AGENTS_HOME = "/tmp/pscope-agents-probe";
		const after = hostSkillRoots();
		assert.equal(
			after.find((root) => root.source === "user-dsh")?.resolvedPath,
			"/tmp/pscope-home-probe/skills",
			"$DSH_HOME 应改变 user-dsh 的真实目录",
		);
		assert.equal(
			after.find((root) => root.source === "user-agents")?.resolvedPath,
			"/tmp/pscope-agents-probe/skills",
			"$DSH_AGENTS_HOME 应改变 user-agents 的真实目录",
		);
	}
	finally {
		if (originalDsh === undefined) delete process.env.DSH_HOME;
		else process.env.DSH_HOME = originalDsh;
		if (originalAgents === undefined) delete process.env.DSH_AGENTS_HOME;
		else process.env.DSH_AGENTS_HOME = originalAgents;
	}
});

test("hostSkillRoots: 找不到预设包时给出原因而不是抛错", () => {
	const original = process.env.DSH_INSTALL_DIR;
	try {
		process.env.DSH_INSTALL_DIR = "/nonexistent-install-dir";
		const roots = hostSkillRoots();
		const custom = roots.find((root) => root.source === "custom");
		assert(custom !== undefined, "custom 这一行应始终存在");
		const hasReal = typeof custom.resolvedPath === "string";
		const hasReason = typeof custom.unresolved === "string" && custom.unresolved !== "";
		assert(hasReal || hasReason, "custom 要么解析出目录，要么说明原因");
	}
	finally {
		if (original === undefined) delete process.env.DSH_INSTALL_DIR;
		else process.env.DSH_INSTALL_DIR = original;
	}
});
