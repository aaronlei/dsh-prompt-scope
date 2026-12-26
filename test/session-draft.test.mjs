/**
 * 会话面板纯数据推导测试。
 *
 * 回归重点：`session.set` 会用提交的 overrides 整份替换会话层。保存时必须把
 * 未改动的既有覆盖一并带上，否则第二次保存（dirty 已复位）或只改一个字段
 * 都会把技能禁用名单清空，表现为“再点一次保存就回到保存前”。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { draftOf, inheritedPlanOf, inheritedPromptOf, isDraftDirty, isProjectMcpDirty, overridesOf, previewDraft, withProjectMcp } from "../src/client/session-draft.ts";

/** 构造生效配置。 */
function effective(overrides = {}) {
	return {
		promptId: null,
		promptMode: "append",
		promptAppend: "",
		skills: { mode: "all", enabled: [], disabled: [] },
		mcp: { mode: "all", servers: [], disabled: [], disabledTools: {} },
		pluginTools: { mode: "all", groups: [], disabled: [], disabledTools: {} },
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
function panelData({ state, skills = [], servers = [], instructionFiles = [], plans = [], sources = [], projectMcp } = {}) {
	return {
		state: state ?? { active: true, effective: effective() },
		plans,
		prompts: [],
		skills,
		sources,
		servers,
		pending: [],
		agents: [],
		instructionFiles,
		...(projectMcp === undefined ? {} : { projectMcp }),
	};
}

/** 构造一份项目 MCP 视图（`shouldConnect` 即已保存状态解析出的开关基线）。 */
function projectView(items, mode = "inherited") {
	return {
		enabled: true,
		mode,
		cwd: "/repo",
		file: "/repo/.mcp.json",
		root: "/repo",
		fileHash: "a".repeat(64),
		pending: false,
		stale: false,
		items: items.map((item) => ({
			name: item.name,
			transport: "stdio",
			target: "php artisan boost:mcp",
			status: "pending",
			started: item.started ?? false,
			shouldConnect: item.shouldConnect ?? false,
			connected: item.shouldConnect ?? false,
			canConnect: true,
		})),
	};
}

/** 构造一套能力方案。 */
function plan(id, {
	skills = { mode: "all", enabled: [], disabled: [] },
	mcp = { mode: "all", servers: [], disabled: [], disabledTools: {} },
	pluginTools = { mode: "all", groups: [], disabled: [], disabledTools: {} },
} = {}) {
	return {
		id,
		name: id,
		description: "",
		promptId: null,
		skills,
		mcp,
		pluginTools,
		createdAt: "2026-01-01T00:00:00.000Z",
		updatedAt: "2026-01-01T00:00:00.000Z",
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
		skills: { mode: "all", enabled: [], disabled: ["a", "b"] },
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
	assert.deepEqual(overridesOf(data, draft), { skills: { mode: "only", enabled: ["a"], disabled: [] } });
});

test("draftOf: 会话层不存在时草稿保持未绑定，继承来源交给界面标识", () => {
	const state = {
		active: true,
		layers: { workspace: { ...layer({}, "plan-workspace"), scope: "workspace", key: "hash" } },
		effective: effective({
			sources: { planId: "plan-workspace", sessionLayer: false, workspaceLayer: true, globalLayer: false },
		}),
	};
	const draft = draftOf(panelData({ state }), "");
	assert.equal(draft.planId, "", "未显式绑定会话方案时，草稿不能把继承方案当成已绑定");
});

test("inheritedPlanOf: 工作区方案优先于全局方案", () => {
	const data = panelData({
		state: {
			active: true,
			layers: {
				workspace: { ...layer({}, "plan-workspace"), scope: "workspace", key: "hash" },
				global: { ...layer({}, "plan-global"), scope: "global", key: "global" },
			},
		},
	});
	assert.deepEqual(inheritedPlanOf(data), { scope: "workspace", planId: "plan-workspace" });
});

test("inheritedPlanOf: 工作区未配方案时回退到全局方案", () => {
	const data = panelData({
		state: {
			active: true,
			layers: {
				workspace: { ...layer({}, null), scope: "workspace", key: "hash" },
				global: { ...layer({}, "plan-global"), scope: "global", key: "global" },
			},
		},
	});
	assert.deepEqual(inheritedPlanOf(data), { scope: "global", planId: "plan-global" });
});

test("inheritedPlanOf: 两层都没配方案时没有继承来源", () => {
	const data = panelData({
		state: {
			active: true,
			layers: {
				workspace: { ...layer({}, null), scope: "workspace", key: "hash" },
				global: { ...layer({}, null), scope: "global", key: "global" },
			},
		},
	});
	assert.equal(inheritedPlanOf(data), undefined);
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

test("agentsMd: 全局来源排除的路径不写进会话禁用名单", () => {
	const data = panelData({
		instructionFiles: [
			{ displayPath: "~/.dsh/AGENTS.md", absolutePath: "/home/u/.dsh/AGENTS.md", enabled: false, sourceExcluded: true },
			{ displayPath: "AGENTS.md", absolutePath: "/repo/AGENTS.md", enabled: true },
		],
	});
	const draft = draftOf(data, "");
	assert.equal(draft.instructionEnabled["~/.dsh/AGENTS.md"], false, "Host 已把被排除来源标成未启用");
	const next = { ...draft, dirty: { ...draft.dirty, agentsMd: true } };
	// 全局排除优先：只提交用户真正取消勾选的其它文件，不把来源排除写进会话层，
	// 否则取消全局排除后仍会被历史覆盖挡住。
	assert.deepEqual(overridesOf(data, next)?.agentsMd, { disabled: [] });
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

test("previewDraft: 切换能力方案后技能/MCP 立即按目标方案显示，切回恢复", () => {
	const data = panelData({
		plans: [plan("plan-white", {
			skills: { enabled: ["a"], disabled: [] },
			mcp: { mode: "only", servers: ["dw"], disabled: [], disabledTools: {} },
		})],
		skills: [{ name: "a" }, { name: "b" }],
		servers: [
			{ name: "dw", tools: [{ name: "query" }] },
			{ name: "github", tools: [{ name: "list" }] },
		],
	});
	const before = draftOf(data, "");
	assert.equal(before.planId, "");
	assert.equal(before.skillEnabled.b, true, "未绑定方案时默认全部启用");
	assert.equal(before.serverEnabled.github, true);

	const preview = previewDraft(data, before, "plan-white");
	assert.equal(preview.planId, "plan-white");
	assert.equal(preview.skillEnabled.a, true);
	assert.equal(preview.skillEnabled.b, false, "白名单外的技能应显示为未启用");
	assert.equal(preview.serverEnabled.dw, true);
	assert.equal(preview.serverEnabled.github, false, "白名单外的 server 应显示为停用");
	assert.equal(preview.toolEnabled.dw.query, true);

	const back = previewDraft(data, preview, "");
	assert.equal(back.skillEnabled.b, true, "切回不绑定应恢复默认");
	assert.equal(back.serverEnabled.github, true);
});

test("previewDraft: 三层覆盖叠加到目标方案（工作区追加文本 + 会话技能覆盖）", () => {
	const state = {
		active: true,
		layers: {
			workspace: {
				scope: "workspace",
				key: "w",
				planId: null,
				overrides: { promptAppend: "from-workspace" },
				updatedAt: "2026-01-01T00:00:00.000Z",
			},
			session: {
				scope: "session",
				key: "s",
				planId: null,
				overrides: { skills: { enabled: [], disabled: ["a"] } },
				updatedAt: "2026-01-01T00:00:00.000Z",
			},
		},
		effective: effective({ promptAppend: "from-workspace", skills: { enabled: [], disabled: ["a"] } }),
	};
	const data = panelData({ state, skills: [{ name: "a" }, { name: "b" }] });
	const draft = draftOf(data, "");
	assert.equal(draft.promptAppend, "from-workspace", "初始草稿应显示三层合并后的追加文本");
	const preview = previewDraft(data, draft, "");
	assert.equal(preview.promptAppend, "from-workspace");
	assert.equal(preview.skillEnabled.a, false, "会话层技能覆盖优先于方案默认");
});

test("previewDraft: 切换方案时丢弃未保存的字段改动", () => {
	const data = panelData({ plans: [plan("plan-x")] });
	const base = draftOf(data, "");
	const draft = {
		...base,
		promptAppend: "typed",
		dirty: { ...base.dirty, promptAppend: true },
	};
	const preview = previewDraft(data, draft, "plan-x");
	assert.equal(preview.promptAppend, "", "切换方案时应回到目标方案的追加文本，旧改动不参与预览");
	assert.equal(preview.dirty.promptAppend, false, "切换后未保存标记复位");
});

test("previewDraft: 改了技能后切换会话域方案，技能按新方案显示", () => {
	const data = panelData({
		plans: [
			plan("plan-a", { skills: { enabled: ["a"], disabled: [] } }),
			plan("plan-b", { skills: { enabled: ["b"], disabled: [] } }),
		],
		skills: [{ name: "a" }, { name: "b" }],
	});
	const base = draftOf(data, "");
	// 先选 plan-a，再手动改技能（未保存），然后切到 plan-b。
	const changed = {
		...base,
		planId: "plan-a",
		skillEnabled: { a: false, b: true },
		dirty: { ...base.dirty, skills: true },
	};
	const preview = previewDraft(data, changed, "plan-b");
	assert.equal(preview.planId, "plan-b");
	assert.equal(preview.skillEnabled.a, false, "plan-b 的白名单外技能应显示未启用");
	assert.equal(preview.skillEnabled.b, true, "plan-b 的白名单内技能应显示启用");
	assert.equal(preview.dirty.skills, false, "切换方案后旧的技能改动不应继续作为覆盖");
});

test("previewDraft: 改了 MCP 与 AGENTS.md 后切换方案，按目标方案显示", () => {
	const data = panelData({
		plans: [{
			...plan("plan-off", { mcp: { mode: "all", servers: [], disabled: ["dw"], disabledTools: {} } }),
			agentsMd: { disabled: ["AGENTS.md"] },
		}],
		servers: [{ name: "dw", tools: [{ name: "query" }] }, { name: "gh", tools: [] }],
		instructionFiles: [{ displayPath: "AGENTS.md", absolutePath: "/repo/AGENTS.md", enabled: true }],
	});
	const base = draftOf(data, "");
	const changed = {
		...base,
		serverEnabled: { dw: true, gh: true },
		toolEnabled: { dw: { query: true }, gh: {} },
		instructionEnabled: { "AGENTS.md": true },
		dirty: { ...base.dirty, mcp: true, agentsMd: true },
	};
	const preview = previewDraft(data, changed, "plan-off");
	assert.equal(preview.serverEnabled.dw, false, "方案停用 dw 应体现在预览里，不被旧改动覆盖");
	assert.equal(preview.instructionEnabled["AGENTS.md"], false, "方案停用 AGENTS.md 应体现在预览里");
	assert.equal(preview.dirty.mcp, false);
	assert.equal(preview.dirty.agentsMd, false);
});

test("previewDraft: 方案级 AGENTS.md 禁用名单进入预览", () => {
	const instructionFiles = [
		{ displayPath: "AGENTS.md", absolutePath: "/repo/AGENTS.md", enabled: true },
		{ displayPath: "~/.dsh/AGENTS.md", absolutePath: "/home/u/.dsh/AGENTS.md", enabled: true },
	];
	const data = panelData({
		instructionFiles,
		plans: [{ ...plan("plan-md"), agentsMd: { disabled: ["AGENTS.md"] } }],
	});
	const preview = previewDraft(data, draftOf(data, ""), "plan-md");
	assert.equal(preview.instructionEnabled["AGENTS.md"], false);
	assert.equal(preview.instructionEnabled["~/.dsh/AGENTS.md"], true);
});

test("overridesOf: all 模式取消勾选写入停用名单", () => {
	const data = panelData({ servers: [{ name: "dw", tools: [{ name: "query" }] }] });
	const draft = draftOf(data, "");
	assert.equal(draft.serverEnabled.dw, true);
	assert.equal(draft.mcpMode, "all");
	draft.serverEnabled.dw = false;
	draft.dirty.mcp = true;
	assert.deepEqual(overridesOf(data, draft)?.mcp, { mode: "all", servers: [], disabled: ["dw"], disabledTools: {} });
});

test("overridesOf: all 模式部分取消只停用被取消项", () => {
	const data = panelData({ servers: [{ name: "dw", tools: [] }, { name: "gh", tools: [] }] });
	const draft = draftOf(data, "");
	draft.serverEnabled.dw = false;
	draft.dirty.mcp = true;
	assert.deepEqual(overridesOf(data, draft)?.mcp, { mode: "all", servers: [], disabled: ["dw"], disabledTools: {} });
});

test("overridesOf: only 模式写名单，空名单=全部停用", () => {
	const data = panelData({ servers: [{ name: "dw", tools: [] }, { name: "gh", tools: [] }] });
	const draft = draftOf(data, "");
	draft.mcpMode = "only";
	draft.dirty.mcp = true;
	draft.serverEnabled.dw = false;
	assert.deepEqual(overridesOf(data, draft)?.mcp, { mode: "only", servers: ["gh"], disabled: [], disabledTools: {} });
	draft.serverEnabled.gh = false;
	assert.deepEqual(overridesOf(data, draft)?.mcp, { mode: "only", servers: [], disabled: [], disabledTools: {} });
});

test("overridesOf: 插件工具组与真实 MCP 独立保存", () => {
	const data = panelData({
		servers: [
			{ name: "dw", tools: [] },
			{ name: "plugin:bash", kind: "plugin", group: "bash", tools: [{ name: "bash" }] },
		],
	});
	const draft = draftOf(data, "");
	assert.equal(draft.pluginEnabled.bash, true);
	draft.serverEnabled.dw = false;
	draft.dirty.mcp = true;
	const withMcp = overridesOf(data, draft);
	assert.deepEqual(withMcp?.mcp?.disabled, ["dw"], "真实 server 的停用不影响插件组");
	assert.equal(withMcp?.pluginTools, undefined, "未改插件组时不写 pluginTools");

	draft.pluginEnabled.bash = false;
	draft.dirty.pluginTools = true;
	const withBoth = overridesOf(data, draft);
	assert.deepEqual(withBoth?.pluginTools, { mode: "all", groups: [], disabled: ["bash"], disabledTools: {} });
});

test("draftOf/previewDraft: 停用名单体现为取消勾选", () => {
	const state = {
		active: true,
		layers: { session: layer({ mcp: { mode: "all", disabled: ["dw"] } }) },
		effective: effective({ mcp: { mode: "all", servers: [], disabled: ["dw"], disabledTools: {} } }),
	};
	const data = panelData({
		state,
		servers: [{ name: "dw", tools: [{ name: "query", enabled: false }] }],
	});
	const draft = draftOf(data, "");
	assert.equal(draft.serverEnabled.dw, false);
	assert.equal(draft.toolEnabled.dw.query, false);
	assert.equal(previewDraft(data, draft, "").serverEnabled.dw, false);
});

test("previewDraft: 方案级停用名单让对应 server 取消勾选", () => {
	const data = panelData({
		plans: [{ ...plan("plan-off"), mcp: { mode: "all", servers: [], disabled: ["dw"], disabledTools: {} } }],
		servers: [{ name: "dw", tools: [] }, { name: "gh", tools: [] }],
	});
	const preview = previewDraft(data, draftOf(data, ""), "plan-off");
	assert.equal(preview.serverEnabled.dw, false);
	assert.equal(preview.serverEnabled.gh, true);
});

test("isDraftDirty: 继承来的方案不算未保存改动", () => {
	const state = {
		active: true,
		layers: { workspace: { ...layer({}, "plan-workspace"), scope: "workspace", key: "hash" } },
		effective: effective({
			sources: { planId: "plan-workspace", sessionLayer: false, workspaceLayer: true, globalLayer: false },
		}),
	};
	const data = panelData({
		state,
		plans: [plan("plan-workspace")],
		skills: [{ name: "a" }],
		servers: [{ name: "dw", tools: [] }],
	});
	const draft = draftOf(data, "");
	assert.equal(draft.planId, "", "继承不写入草稿的 planId");
	assert.equal(isDraftDirty(draft, data), false, "继承状态不应提示「已修改，尚未保存」");
});

test("isDraftDirty: 初始草稿不算改动，字段或方案变化才算", () => {
	const state = {
		active: true,
		layers: { session: layer({}, "plan-a") },
		effective: effective({ sources: { planId: "plan-a", sessionLayer: true } }),
	};
	const data = panelData({
		state,
		plans: [plan("plan-a"), plan("plan-b")],
		skills: [{ name: "a" }],
		servers: [{ name: "dw", tools: [] }],
	});
	const draft = draftOf(data, "");
	assert.equal(isDraftDirty(draft, data), false, "刚加载的草稿不应提示未保存");

	const switched = previewDraft(data, draft, "plan-b");
	assert.equal(isDraftDirty(switched, data), true, "切换能力方案属于未保存改动");

	const edited = { ...draft, promptAppend: "hello", dirty: { ...draft.dirty, promptAppend: true } };
	assert.equal(isDraftDirty(edited, data), true, "编辑配置字段属于未保存改动");
});

test("isDraftDirty: 改动后再还原到已保存值，提醒自动消失", () => {
	const state = {
		active: true,
		layers: { session: layer({ skills: { enabled: [], disabled: ["a"] } }) },
		effective: effective({ skills: { enabled: [], disabled: ["a"] } }),
	};
	const data = panelData({
		state,
		skills: [{ name: "a" }, { name: "b" }],
		servers: [{ name: "dw", tools: [{ name: "query" }] }],
		instructionFiles: [{ displayPath: "AGENTS.md", enabled: true }],
	});
	const original = draftOf(data, "");
	assert.equal(isDraftDirty(original, data), false);

	const modified = { ...original, skillEnabled: { ...original.skillEnabled, a: true }, dirty: { ...original.dirty, skills: true } };
	assert.equal(isDraftDirty(modified, data), true, "取消技能禁用应判定为未保存");

	const reverted = { ...modified, skillEnabled: { ...original.skillEnabled } };
	assert.equal(isDraftDirty(reverted, data), false, "勾选回原值后，虽然 dirty 标记仍在，也不应提醒");

	const appended = { ...original, promptAppend: "tmp", dirty: { ...original.dirty, promptAppend: true } };
	assert.equal(isDraftDirty(appended, data), true, "修改追加文本应判定为未保存");
	assert.equal(isDraftDirty({ ...appended, promptAppend: "" }, data), false, "清空回原值后提醒消失");
});

test("skills: 旧 Host 无显式 mode 时按 enabled 非空推断", () => {
	const state = { active: true, effective: effective({ skills: { enabled: ["a"], disabled: [] } }) };
	const data = panelData({ state, skills: [{ name: "a" }, { name: "b" }] });
	const draft = draftOf(data, "");
	assert.equal(draft.skillMode, "only");
	assert.equal(draft.skillEnabled.a, true);
	assert.equal(draft.skillEnabled.b, false);
});

test("skills: only + 空名单=全部停用，all 模式用停用名单表达排除项", () => {
	const data = panelData({ skills: [{ name: "a" }, { name: "b" }] });
	const draft = draftOf(data, "");
	assert.equal(draft.skillMode, "all");
	assert.equal(draft.skillEnabled.a, true, "all 模式新技能默认启用");

	draft.skillMode = "only";
	draft.skillEnabled = { a: false, b: false };
	draft.dirty.skills = true;
	assert.deepEqual(overridesOf(data, draft), { skills: { mode: "only", enabled: [], disabled: [] } });

	draft.skillMode = "all";
	assert.deepEqual(overridesOf(data, draft), { skills: { mode: "all", enabled: [], disabled: ["a", "b"] } });
});

test("isDraftDirty: 只切换技能模式也算未保存改动", () => {
	const data = panelData({ skills: [{ name: "a" }] });
	const draft = draftOf(data, "");
	assert.equal(isDraftDirty(draft, data), false);
	const switched = { ...draft, skillMode: "only" };
	assert.equal(isDraftDirty(switched, data), true, "技能模式变化应提示未保存");
});
test("previewDraft: 已绑定方案的会话切回「继承」，不能被会话层 planId 拉回去", () => {
	const laravel = plan("laravel", { skills: { mode: "only", enabled: ["a"], disabled: [] } });
	const state = {
		active: true,
		layers: {
			session: layer({}, "laravel"),
			workspace: { ...layer({}, "laravel"), scope: "workspace", key: "ws" },
		},
		effective: effective(),
	};
	const data = panelData({ state, plans: [laravel], skills: [{ name: "a" }, { name: "b" }] });
	const draft = draftOf(data, "");
	assert.equal(draft.planId, "laravel");

	const next = previewDraft(data, draft, "");
	assert.equal(next.planId, "", "切回继承必须停在空串，否则下拉会被已保存的方案拉回去");
	assert.equal(next.skillMode, "only", "继承态按工作区方案展示配置");
	assert.equal(next.skillEnabled.a, true);
	assert.equal(next.skillEnabled.b, false);
	assert.equal(isDraftDirty(next, data), true, "切回继承本身是一条待保存的方案切换");
	assert.equal(overridesOf(data, next), undefined, "没有字段改动时不提交覆盖，只改方案绑定");
});

test("项目 MCP：勾选只改草稿，保存才把开关状态写进会话层", () => {
	const data = panelData({ projectMcp: projectView([{ name: "srv", started: true }]) });
	const draft = draftOf(data, "");
	assert.deepEqual(draft.projectMcp.switches, { srv: false }, "基线取已保存状态解析出的 shouldConnect");
	assert.equal(isDraftDirty(draft, data), false);
	assert.equal(overridesOf(data, draft), undefined, "未改动时不提交 projectMcp，会话层保持原样");

	// 勾选「连接」：只改草稿。
	const toggled = {
		...draft,
		projectMcp: { ...draft.projectMcp, switches: { srv: true } },
		dirty: { ...draft.dirty, projectMcp: true },
	};
	assert.equal(isProjectMcpDirty(toggled), true);
	assert.equal(isDraftDirty(toggled, data), true, "开关改动要提示「已修改，尚未保存」");
	assert.deepEqual(overridesOf(data, toggled)?.projectMcp, {
		root: "/repo",
		fileHash: "a".repeat(64),
		started: [],
		connected: ["srv"],
	}, "继承模式只写本会话的连接覆盖");

	// 勾回原值：提醒消失，即使 dirty 标记还在。
	const reverted = { ...toggled, projectMcp: { ...toggled.projectMcp, switches: { srv: false } } };
	assert.equal(isProjectMcpDirty(reverted), false);
	assert.equal(isDraftDirty(reverted, data), false);
});

test("项目 MCP：显式方案下保存「启动并连接」，关闭则两项一起清空", () => {
	const data = panelData({ plans: [plan("laravel")], projectMcp: projectView([{ name: "srv" }], "plan") });
	const base = draftOf(data, "");
	const on = {
		...base,
		planId: "laravel",
		projectMcp: { switches: { srv: true }, saved: { srv: false }, file: base.projectMcp.file },
		dirty: { ...base.dirty, projectMcp: true },
	};
	assert.deepEqual(overridesOf(data, on)?.projectMcp, {
		root: "/repo",
		fileHash: "a".repeat(64),
		started: ["srv"],
		connected: ["srv"],
	});

	const off = { ...on, projectMcp: { ...on.projectMcp, switches: { srv: false } } };
	assert.deepEqual(overridesOf(data, off)?.projectMcp, {
		root: "/repo",
		fileHash: "a".repeat(64),
		started: [],
		connected: [],
	});
});

test("项目 MCP：切换方案丢弃未保存的开关，预览到货后按目标方案重建", () => {
	const data = panelData({
		plans: [plan("laravel")],
		projectMcp: projectView([{ name: "srv", started: true, shouldConnect: true }]),
	});
	const draft = draftOf(data, "");
	const toggled = {
		...draft,
		projectMcp: { ...draft.projectMcp, switches: { srv: false } },
		dirty: { ...draft.dirty, projectMcp: true },
	};
	assert.equal(isProjectMcpDirty(toggled), true);

	const switched = previewDraft(data, toggled, "laravel");
	assert.deepEqual(switched.projectMcp, { switches: {}, saved: {} }, "目标方案下的基线要等 Host 重算");
	assert.equal(isProjectMcpDirty(switched), false);

	const arrived = withProjectMcp(switched, projectView([{ name: "srv" }], "plan"));
	assert.deepEqual(arrived.projectMcp.switches, { srv: false }, "显式方案不继承工作区：未保存的开关已丢弃");
	assert.equal(isProjectMcpDirty(arrived), false);
	assert.equal(overridesOf(data, arrived), undefined, "只切方案、没动开关时不提交 projectMcp");
});

test("项目 MCP：没有项目文件时草稿为空，保存不写 projectMcp", () => {
	const data = panelData({});
	const draft = draftOf(data, "");
	assert.deepEqual(draft.projectMcp, { switches: {}, saved: {} });
	const toggled = {
		...draft,
		projectMcp: { switches: { srv: true }, saved: {} },
		dirty: { ...draft.dirty, projectMcp: true },
	};
	assert.equal(overridesOf(data, toggled), undefined, "没有文件绑定就不能凭空写状态");
});

test("人设档案：会话未指定时按工作区 → 全局解析继承来源", () => {
	const state = {
		active: true,
		layers: {
			session: { ...layer({}), promptId: null },
			workspace: { scope: "workspace", key: "h", planId: null, promptId: "prompt-w", overrides: {}, updatedAt: "" },
			global: { scope: "global", key: "global", planId: null, promptId: "prompt-g", overrides: {}, updatedAt: "" },
		},
		effective: effective({ promptId: "prompt-w" }),
	};
	const data = panelData({ state });
	const draft = draftOf(data, "");
	assert.equal(draft.promptId, "", "会话层未显式指定时草稿留空");
	assert.deepEqual(inheritedPromptOf(data), { scope: "workspace", promptId: "prompt-w" });
	assert.equal(isDraftDirty(draft, data), false);

	draft.promptId = "prompt-x";
	assert.equal(isDraftDirty(draft, data), true, "会话独立选择人设档案应算未保存改动");
});

test("人设档案：会话显式选择时草稿记录，切换方案不重置选择", () => {
	const state = {
		active: true,
		layers: {
			session: { ...layer({}, "p1"), promptId: "prompt-s" },
			global: { scope: "global", key: "global", planId: null, promptId: "prompt-g", overrides: {}, updatedAt: "" },
		},
		effective: effective({ promptId: "prompt-s" }),
	};
	const data = panelData({ state, plans: [plan("p1"), plan("p2")] });
	const draft = draftOf(data, "");
	assert.equal(draft.promptId, "prompt-s");
	assert.equal(draft.planId, "p1");
	const switched = previewDraft(data, draft, "p2");
	assert.equal(switched.planId, "p2");
	assert.equal(switched.promptId, "prompt-s", "切换能力方案保留会话自己选的人设档案");
});
