/**
 * 作用域合并纯函数测试。
 *
 * 运行：node --test test/merge.test.mjs（或 pnpm test）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
	cloneToolMap,
	isAllowed,
	mergeEffective,
	normalizeLayers,
	normalizeOverrides,
	resolveEnabled,
	workspaceKey,
} from "../src/store/merge.ts";
import { isMcpServerEnabled, isMcpToolEnabled } from "../src/runtime/merge.ts";

/** 构造一层记录。 */
function layer(scope, key, planId, overrides = {}) {
	return { scope, key, planId, overrides, updatedAt: "2026-01-01T00:00:00.000Z" };
}

/** 构造能力方案。 */
function plan(id, overrides = {}) {
	return {
		id,
		name: id,
		description: "",
		promptId: null,
		skills: { enabled: [], disabled: [] },
		mcp: { servers: [], disabledTools: {} },
		createdAt: "2026-01-01T00:00:00.000Z",
		updatedAt: "2026-01-01T00:00:00.000Z",
		...overrides,
	};
}

/** 构造提示词档案。 */
function prompt(id, mode = "append") {
	return {
		id,
		name: id,
		description: "",
		body: "body",
		mode,
		tags: [],
		createdAt: "2026-01-01T00:00:00.000Z",
		updatedAt: "2026-01-01T00:00:00.000Z",
	};
}

/** 简化调用。 */
function merge(layers, extra = {}) {
	return mergeEffective({ layers, promptMode: "append", ...extra });
}

test("merge: workspaceKey 是 sha1(cwd) 前 16 位且随路径变化", () => {
	const first = workspaceKey("/work/a");
	assert.match(first, /^[0-9a-f]{16}$/);
	assert.equal(first, workspaceKey("/work/a"));
	assert.notEqual(first, workspaceKey("/work/b"));
});

test("merge: 无任何层时返回默认值", () => {
	const result = merge([], { promptMode: "replace-both" });
	assert.deepEqual(result, {
		promptId: null,
		promptMode: "replace-both",
		promptAppend: "",
		skills: { enabled: [], disabled: [] },
		mcp: { servers: [], disabled: [], disabledTools: {} },
		agentsMd: { disabled: [] },
		source: { planId: null, sessionLayer: false, workspaceLayer: false, globalLayer: false },
	});
	assert.equal(result.mcp.knownTools, undefined);
});

test("merge: session > workspace > global 的 planId 优先级", () => {
	const layers = [
		layer("global", "global", "plan-global"),
		layer("workspace", "0123456789abcdef", "plan-workspace"),
		layer("session", "s1", "plan-session"),
	];
	const result = merge(layers, {
		plans: [plan("plan-global"), plan("plan-workspace"), plan("plan-session")],
	});
	assert.equal(result.source.planId, "plan-session");
	assert.deepEqual(result.source, {
		planId: "plan-session",
		sessionLayer: true,
		workspaceLayer: true,
		globalLayer: true,
	});
});

test("merge: 缺 session 层时回退到 workspace 能力方案", () => {
	const result = merge(
		[layer("global", "global", "plan-global"), layer("workspace", "0123456789abcdef", "plan-workspace")],
		{ plans: [plan("plan-global"), plan("plan-workspace", { promptId: "prompt-w" })] },
	);
	assert.equal(result.source.planId, "plan-workspace");
	assert.equal(result.promptId, "prompt-w");
	assert.equal(result.source.sessionLayer, false);
});

test("merge: 最具体层 planId=null 表示显式无能力方案", () => {
	const result = merge(
		[layer("session", "s1", null), layer("workspace", "0123456789abcdef", "plan-workspace")],
		{ plans: [plan("plan-workspace", { promptId: "prompt-w" })] },
	);
	assert.equal(result.source.planId, null);
	assert.equal(result.promptId, null);
});

test("merge: promptMode 来自档案，无档案时用回退值", () => {
	const withProfile = merge([layer("global", "global", "p1")], {
		plans: [plan("p1", { promptId: "prompt-replace" })],
		prompts: [prompt("prompt-replace", "replace-prefix")],
		promptMode: "append",
	});
	assert.equal(withProfile.promptMode, "replace-prefix");
	const dangling = merge([layer("global", "global", "p1")], {
		plans: [plan("p1", { promptId: "missing-prompt" })],
		prompts: [],
		promptMode: "append",
	});
	assert.equal(dangling.promptId, "missing-prompt");
	assert.equal(dangling.promptMode, "append");
});

test("merge: overrides 逐字段覆盖能力方案，null 显式清空", () => {
	const base = plan("p1", {
		promptId: "prompt-base",
		skills: { enabled: ["base-skill"], disabled: ["skip"] },
		mcp: { servers: ["github"], disabledTools: { github: ["create_issue"] } },
	});
	const result = merge(
		[
			layer("global", "global", "p1"),
			layer("session", "s1", "p1", {
				promptId: null,
				promptAppend: "临时补充",
				skills: { disabled: ["extra"] },
				mcp: { servers: ["filesystem"] },
			}),
		],
		{ plans: [base] },
	);
	assert.equal(result.promptId, null);
	assert.equal(result.promptAppend, "临时补充");
	// session 覆盖了 skills.disabled，enabled 继续继承能力方案。
	assert.deepEqual(result.skills, { enabled: ["base-skill"], disabled: ["extra"] });
	// 数组整体替换；disabledTools 未覆盖时继承能力方案。
	assert.deepEqual(result.mcp.servers, ["filesystem"]);
	assert.deepEqual(result.mcp.disabledTools, { github: ["create_issue"] });
});

test("merge: 覆盖从粗到细累计，mcp 工具映射按 server 合并", () => {
	const base = plan("p1", {
		skills: { enabled: [], disabled: ["plan-skill"] },
		mcp: { servers: ["github"], disabledTools: { github: ["a"] }, knownTools: { github: ["a", "b"] } },
	});
	const result = merge(
		[
			layer("global", "global", "p1", {
				mcp: { disabledTools: { github: ["b"], filesystem: ["x"] }, knownTools: { github: ["b", "c"] } },
				skills: { enabled: ["global-skill"] },
			}),
			layer("session", "s1", "p1", {
				mcp: { disabledTools: { filesystem: ["y"] }, knownTools: { filesystem: ["z"] } },
				skills: { disabled: ["session-skill"] },
			}),
		],
		{ plans: [base] },
	);
	assert.deepEqual(result.skills, { enabled: ["global-skill"], disabled: ["session-skill"] });
	// 键级取最具体的 servers；disabledTools/knownTools 按 server 合并（后者覆盖同名 server）。
	assert.deepEqual(result.mcp.servers, ["github"]);
	assert.deepEqual(result.mcp.disabledTools, { github: ["b"], filesystem: ["y"] });
	assert.deepEqual(result.mcp.knownTools, { github: ["b", "c"], filesystem: ["z"] });
});

test("merge: promptAppend 为 null 时清空", () => {
	const result = merge([
		layer("global", "global", null, { promptAppend: "global" }),
		layer("session", "s1", null, { promptAppend: null }),
	]);
	assert.equal(result.promptAppend, "");
});

test("merge: 能力方案不存在时安全回退，不抛错", () => {
	const result = merge([layer("session", "s1", "missing")], { plans: [], promptMode: "append" });
	assert.equal(result.source.planId, "missing");
	assert.equal(result.promptId, null);
	assert.deepEqual(result.skills, { enabled: [], disabled: [] });
});

test("merge: 结果数组与映射不与输入共享引用", () => {
	const base = plan("p1", {
		skills: { enabled: ["a"], disabled: [] },
		mcp: { servers: ["github"], disabledTools: { github: ["a"] }, knownTools: { github: ["a"] } },
	});
	const result = merge([layer("global", "global", "p1")], { plans: [base] });
	result.skills.enabled.push("mutated");
	result.mcp.servers.push("mutated");
	result.mcp.disabledTools.github.push("mutated");
	result.mcp.knownTools.github.push("mutated");
	assert.deepEqual(base.skills.enabled, ["a"]);
	assert.deepEqual(base.mcp.servers, ["github"]);
	assert.deepEqual(base.mcp.disabledTools, { github: ["a"] });
	assert.deepEqual(base.mcp.knownTools, { github: ["a"] });
});

test("normalizeLayers: 去重、按具体程度排序、克隆 overrides", () => {
	const global = layer("global", "global", "g", { promptAppend: "g" });
	const session = layer("session", "s1", "s", { skills: { enabled: ["x"] } });
	const duplicateSession = layer("session", "s2", "dup", {});
	const normalized = normalizeLayers([global, session, duplicateSession]);
	assert.deepEqual(normalized.map((item) => item.scope), ["session", "global"]);
	assert.deepEqual(normalized[0].overrides.skills, { enabled: ["x"] });
	normalized[0].overrides.skills.enabled.push("mutated");
	assert.deepEqual(session.overrides.skills.enabled, ["x"]);
});

test("normalizeOverrides: 丢弃 undefined 并克隆嵌套结构", () => {
	const raw = { promptId: null, promptAppend: undefined, mcp: { servers: ["a"], disabledTools: { a: ["t"] } } };
	const normalized = normalizeOverrides(raw);
	assert.equal("promptAppend" in normalized, false);
	normalized.mcp.servers.push("b");
	normalized.mcp.disabledTools.a.push("u");
	assert.deepEqual(raw.mcp.servers, ["a"]);
	assert.deepEqual(raw.mcp.disabledTools.a, ["t"]);
});

test("cloneToolMap: 深拷贝到工具名数组", () => {
	const source = { github: ["a"] };
	const cloned = cloneToolMap(source);
	cloned.github.push("b");
	assert.deepEqual(source, { github: ["a"] });
	assert.deepEqual(cloneToolMap(undefined), {});
});

test("isAllowed / resolveEnabled: disabled 优先，enabled 空表示全集", () => {
	assert.equal(isAllowed("a", { enabled: [], disabled: [] }), true);
	assert.equal(isAllowed("a", { enabled: ["a"], disabled: [] }), true);
	assert.equal(isAllowed("a", { enabled: ["b"], disabled: [] }), false);
	assert.equal(isAllowed("a", { enabled: ["a"], disabled: ["a"] }), false);
	assert.deepEqual(resolveEnabled(["a", "b", "c"], { enabled: [], disabled: ["b"] }), ["a", "c"]);
	assert.deepEqual(resolveEnabled(["a", "b", "c"], { enabled: ["c", "b"], disabled: ["b"] }), ["c"]);
});

// ---------------------------------------------------------------- MCP 停用名单

test("merge: 空白名单=不限，disabled 黑名单生效且被更具体的层整份替换", () => {
	const base = plan("p1", { mcp: { servers: [], disabled: ["alpha"], disabledTools: {} } });
	const plain = merge([layer("session", "s1", "p1")], { plans: [base] });
	assert.deepEqual(plain.mcp.disabled, ["alpha"]);
	const overridden = merge([layer("session", "s1", "p1", { mcp: { disabled: ["beta"] } })], { plans: [base] });
	assert.deepEqual(overridden.mcp.disabled, ["beta"]);
});

test("mcp: isMcpServerEnabled 的黑名单优先语义", () => {
	const empty = { servers: [], disabledTools: {} };
	assert.equal(isMcpServerEnabled(empty, "dw"), true, "无记录=全部启用");
	assert.equal(isMcpServerEnabled({ servers: [], disabled: ["dw"], disabledTools: {} }, "dw"), false, "黑名单命中=停用");
	assert.equal(isMcpServerEnabled({ servers: ["dw", "gh"], disabled: ["gh"], disabledTools: {} }, "gh"), false, "黑名单优先于白名单");
	assert.equal(isMcpServerEnabled({ servers: ["gh"], disabledTools: {} }, "dw"), false, "白名单外=停用");
});

test("mcp: server 停用后其工具全部不可用", () => {
	assert.equal(isMcpToolEnabled({ servers: [], disabled: ["dw"], disabledTools: {} }, "dw", "query"), false);
});
