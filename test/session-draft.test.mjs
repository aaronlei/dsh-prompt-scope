/**
 * 会话面板纯数据推导测试。
 *
 * 回归重点：`session.set` 会用提交的 overrides 整份替换会话层。保存时必须把
 * 未改动的既有覆盖一并带上，否则第二次保存（dirty 已复位）或只改一个字段
 * 都会把技能禁用名单清空，表现为“再点一次保存就回到保存前”。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { draftOf, overridesOf } from "../src/client/session-draft.ts";

/** 构造生效配置。 */
function effective(overrides = {}) {
	return {
		promptId: null,
		promptMode: "append",
		promptAppend: "",
		skills: { enabled: [], disabled: [] },
		mcp: { servers: [], disabledTools: {} },
		sources: { planId: null, sessionLayer: false, workspaceLayer: false, globalLayer: false },
		...overrides,
	};
}

/** 构造一个作用域层。 */
function layer(overrides, planId = null) {
	return {
		scope: "session",
		key: "session-a",
		planId,
		overrides,
		updatedAt: "2026-01-01T00:00:00.000Z",
	};
}

/** 构造面板数据。 */
function panelData({ state, skills = [], servers = [], instructionFiles = [] } = {}) {
	return {
		state: state ?? { active: true, effective: effective() },
		plans: [],
		prompts: [],
		skills,
		servers,
		pending: [],
		agents: [],
		instructionFiles,
	};
}

test("overridesOf: 无改动时保留既有覆盖（第二次保存不回滚）", () => {
	const existing = { skills: { enabled: [], disabled: ["a"] } };
	const state = {
		active: true,
		layers: { session: layer(existing) },
		effective: effective({ skills: { enabled: [], disabled: ["a"] } }),
	};
	const data = panelData({ state, skills: [{ name: "a" }, { name: "b" }] });
	const draft = draftOf(data, "");
	assert.equal(draft.skillEnabled.a, false);
	assert.equal(draft.skillEnabled.b, true);
	assert.deepEqual(overridesOf(data, draft), existing);
});

test("overridesOf: 只改临时追加文本时保留技能覆盖", () => {
	const state = {
		active: true,
		layers: { session: layer({ skills: { enabled: [], disabled: ["a"] } }) },
		effective: effective({ skills: { enabled: [], disabled: ["a"] } }),
	};
	const data = panelData({ state, skills: [{ name: "a" }] });
	const draft = draftOf(data, "");
	draft.promptAppend = "hello";
	draft.dirty.promptAppend = true;
	const result = overridesOf(data, draft);
	assert.deepEqual(result.skills, { enabled: [], disabled: ["a"] });
	assert.equal(result.promptAppend, "hello");
});

test("overridesOf: 追加文本清空写成 null，并保留技能覆盖", () => {
	const state = {
		active: true,
		layers: { session: layer({ promptAppend: "old", skills: { enabled: [], disabled: ["a"] } }) },
		effective: effective({ promptAppend: "old", skills: { enabled: [], disabled: ["a"] } }),
	};
	const data = panelData({ state, skills: [{ name: "a" }] });
	const draft = draftOf(data, "");
	draft.promptAppend = "";
	draft.dirty.promptAppend = true;
	assert.deepEqual(overridesOf(data, draft), {
		promptAppend: null,
		skills: { enabled: [], disabled: ["a"] },
	});
});

test("overridesOf: 取消勾选生成完整禁用名单并保留其他覆盖", () => {
	const state = {
		active: true,
		layers: { session: layer({ promptAppend: "keep", skills: { enabled: [], disabled: ["a"] } }) },
		effective: effective({ promptAppend: "keep", skills: { enabled: [], disabled: ["a"] } }),
	};
	const data = panelData({ state, skills: [{ name: "a" }, { name: "b" }, { name: "c" }] });
	const draft = draftOf(data, "");
	draft.skillEnabled.b = false;
	draft.dirty.skills = true;
	assert.deepEqual(overridesOf(data, draft), {
		promptAppend: "keep",
		skills: { enabled: [], disabled: ["a", "b"] },
	});
});

test("overridesOf: 无既有覆盖且无改动时不写 overrides", () => {
	const data = panelData({ skills: [{ name: "a" }] });
	const draft = draftOf(data, "");
	assert.equal(overridesOf(data, draft), undefined);
});

test("overridesOf: 白名单模式下取消勾选生成 enabled 名单", () => {
	const state = {
		active: true,
		effective: effective({ skills: { enabled: ["a", "b"], disabled: [] } }),
	};
	const data = panelData({ state, skills: [{ name: "a" }, { name: "b" }, { name: "c" }] });
	const draft = draftOf(data, "");
	assert.equal(draft.skillEnabled.c, false);
	draft.skillEnabled.b = false;
	draft.dirty.skills = true;
	assert.deepEqual(overridesOf(data, draft), { skills: { enabled: ["a"], disabled: [] } });
});

test("draftOf: 会话层未绑定时回填合并来源里的能力方案", () => {
	const state = {
		active: true,
		effective: effective({
			sources: { planId: "plan-workspace", sessionLayer: false, workspaceLayer: true, globalLayer: false },
		}),
	};
	const draft = draftOf(panelData({ state }), "");
	assert.equal(draft.planId, "plan-workspace");
});

test("draftOf: 会话层显式不绑定能力方案时不回填上层能力方案", () => {
	const state = {
		active: true,
		layers: { session: layer({}, null) },
		effective: effective({
			sources: { planId: "plan-workspace", sessionLayer: true, workspaceLayer: true, globalLayer: false },
		}),
	};
	const draft = draftOf(panelData({ state }), "");
	assert.equal(draft.planId, "");
});

test("agentsMd: 取消勾选生成禁用名单，重新勾选则清空", () => {
	const instructionFiles = [
		{ displayPath: "~/.dsh/AGENTS.md", absolutePath: "/home/u/.dsh/AGENTS.md", enabled: true },
		{ displayPath: "AGENTS.md", absolutePath: "/repo/AGENTS.md", enabled: true },
	];
	const data = panelData({ instructionFiles });
	const draft = draftOf(data, "");
	assert.equal(draft.instructionEnabled["~/.dsh/AGENTS.md"], true);
	assert.equal(draft.instructionEnabled["AGENTS.md"], true);

	// 取消勾选第二份
	const next = {
		...draft,
		instructionEnabled: { ...draft.instructionEnabled, "AGENTS.md": false },
		dirty: { ...draft.dirty, agentsMd: true },
	};
	assert.deepEqual(overridesOf(data, next)?.agentsMd, { disabled: ["AGENTS.md"] });

	// 全部重新勾选：写空名单（显式"都不禁用"）
	const allOn = {
		...draft,
		instructionEnabled: { "~/.dsh/AGENTS.md": true, "AGENTS.md": true },
		dirty: { ...draft.dirty, agentsMd: true },
	};
	assert.deepEqual(overridesOf(data, allOn)?.agentsMd, { disabled: [] });
});

test("agentsMd: 未改动时不写 agentsMd，保留既有覆盖", () => {
	const existing = { agentsMd: { disabled: ["AGENTS.md"] } };
	const state = {
		active: true,
		layers: { session: layer(existing) },
		effective: effective(),
	};
	const data = panelData({
		state,
		instructionFiles: [{ displayPath: "AGENTS.md", absolutePath: "/repo/AGENTS.md", enabled: false }],
	});
	// 会话层是整份替换：未改动时应把既有 agentsMd 原样带回，而不是抹掉。
	const result = overridesOf(data, draftOf(data, ""));
	assert.deepEqual(result?.agentsMd, { disabled: ["AGENTS.md"] }, "既有禁用名单应被保留");
});
