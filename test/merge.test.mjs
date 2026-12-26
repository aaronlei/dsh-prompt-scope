/**
 * 作用域合并、名单判定与映射工具测试。
 *
 * 运行：node --test test/merge.test.mjs（或 pnpm test）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { cloneToolMap } from "../src/store/merge.ts";
import {
	isMcpServerEnabled,
	isMcpToolEnabled,
	isSkillEnabled,
	mergeEffective,
} from "../src/runtime/merge.ts";
import { isAllowed, workspaceKey } from "../src/shared.ts";

/** 构造一层记录。 */
function layer(scope, key, planId, overrides = {}, promptId = undefined) {
	return {
		scope,
		key,
		planId,
		...(promptId !== undefined ? { promptId } : {}),
		overrides,
		updatedAt: "2026-01-01T00:00:00.000Z",
	};
}

/** 构造真实 MCP 选择。 */
function mcp(overrides = {}) {
	return { mode: "all", servers: [], disabled: [], disabledTools: {}, ...overrides };
}

/** 构造插件工具组选择。 */
function pluginTools(overrides = {}) {
	return { mode: "all", groups: [], disabled: [], disabledTools: {}, ...overrides };
}

/** 构造能力方案。 */
function plan(id, overrides = {}) {
	return {
		id,
		name: id,
		description: "",
		promptId: null,
		skills: { mode: "all", enabled: [], disabled: [] },
		mcp: mcp(),
		pluginTools: pluginTools(),
		createdAt: "2026-01-01T00:00:00.000Z",
		updatedAt: "2026-01-01T00:00:00.000Z",
		...overrides,
	};
}

/** 简化调用：把层数组与方案列表转成 runtime/merge 的入参形状。 */
function merge(layers, extra = {}) {
	const plans = extra.plans ?? [];
	const byScope = new Map(layers.map((item) => [item.scope, item]));
	return mergeEffective({
		global: byScope.get("global"),
		workspace: byScope.get("workspace"),
		session: byScope.get("session"),
		getPlan: (id) => plans.find((candidate) => candidate.id === id),
	});
}

test("workspaceKey 是 sha1(cwd) 前 16 位且随路径变化", () => {
	const first = workspaceKey("/work/a");
	assert.match(first, /^[0-9a-f]{16}$/);
	assert.equal(first, workspaceKey("/work/a"));
	assert.notEqual(first, workspaceKey("/work/b"));
});

test("merge: 无任何层时返回默认值", () => {
	const result = merge([]);
	assert.deepEqual(result, {
		promptId: null,
		promptAppend: "",
		skills: { mode: "all", enabled: [], disabled: [] },
		mcp: mcp(),
		pluginTools: pluginTools(),
		agentsMd: { disabled: [] },
		sources: { planId: null, sessionLayer: false, workspaceLayer: false, globalLayer: false },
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
	assert.equal(result.sources.planId, "plan-session");
	assert.deepEqual(result.sources, {
		planId: "plan-session",
		sessionLayer: true,
		workspaceLayer: true,
		globalLayer: true,
	});
});

test("merge: 缺 session 层时回退到 workspace 能力方案", () => {
	const result = merge(
		[
			layer("global", "global", "plan-global"),
			layer("workspace", "0123456789abcdef", "plan-workspace", {}, "prompt-w"),
		],
		{ plans: [plan("plan-global"), plan("plan-workspace")] },
	);
	assert.equal(result.sources.planId, "plan-workspace");
	assert.equal(result.promptId, "prompt-w");
	assert.equal(result.sources.sessionLayer, false);
});

test("merge: 最具体层 planId=null 表示未绑定方案，继续继承上层", () => {
	const result = merge(
		[
			layer("session", "s1", null),
			layer("workspace", "0123456789abcdef", "plan-workspace", {}, "prompt-w"),
		],
		{ plans: [plan("plan-workspace")] },
	);
	assert.equal(result.sources.planId, "plan-workspace", "null 不阻断继承，来源指向实际方案");
	assert.equal(result.promptId, "prompt-w");
});

test("merge: 各层都未绑定方案时结果为空配置", () => {
	const result = merge(
		[layer("session", "s1", null), layer("workspace", "0123456789abcdef", null), layer("global", "global", null)],
		{ plans: [] },
	);
	assert.equal(result.sources.planId, null);
	assert.equal(result.promptId, null);
});

test("merge: overrides 逐字段覆盖能力方案，人设档案按层独立继承", () => {
	const base = plan("p1", {
		skills: { mode: "only", enabled: ["base-skill"], disabled: ["skip"] },
		mcp: mcp({ mode: "only", servers: ["github"], disabledTools: { github: ["create_issue"] } }),
	});
	const result = merge(
		[
			layer("global", "global", "p1", {}, "prompt-base"),
			layer("session", "s1", "p1", {
				promptAppend: "临时补充",
				skills: { disabled: ["extra"] },
				mcp: { mode: "only", servers: ["filesystem"] },
			}),
		],
		{ plans: [base] },
	);
	assert.equal(result.promptId, "prompt-base", "会话层未指定人设档案时继承全局层");
	assert.equal(result.promptAppend, "临时补充");
	// session 覆盖了 skills.disabled，enabled 继续继承能力方案。
	assert.deepEqual(result.skills, { mode: "only", enabled: ["base-skill"], disabled: ["extra"] });
	// 数组整体替换；disabledTools 未覆盖时继承能力方案。
	assert.deepEqual(result.mcp.servers, ["filesystem"]);
	assert.deepEqual(result.mcp.disabledTools, { github: ["create_issue"] });
});

test("merge: 人设档案独立于能力方案来源层，会话选方案不影响继承", () => {
	const result = merge(
		[
			layer("global", "global", "plan-global", {}, "prompt-g"),
			layer("workspace", "0123456789abcdef", "plan-workspace", {}, "prompt-w"),
			layer("session", "s1", "plan-session"),
		],
		{
			plans: [
				plan("plan-global"),
				plan("plan-workspace"),
				plan("plan-session", { promptId: "prompt-plan" }),
			],
		},
	);
	assert.equal(result.sources.planId, "plan-session");
	assert.equal(result.promptId, "prompt-w", "会话显式选方案时，人设档案仍按三层继承工作区层");
});

test("merge: 更细层的人设档案覆盖上层，null 与缺省继续继承", () => {
	const result = merge([
		layer("global", "global", null, {}, "prompt-g"),
		layer("workspace", "0123456789abcdef", null, {}, null),
		layer("session", "s1", null),
	]);
	assert.equal(result.promptId, "prompt-g", "更细层未指定（null/缺省）时继续向更宽层取");

	const overridden = merge([
		layer("global", "global", null, {}, "prompt-g"),
		layer("session", "s1", null, {}, "prompt-s"),
	]);
	assert.equal(overridden.promptId, "prompt-s", "会话层可直接覆盖人设档案");
});

test("merge: 覆盖从粗到细累计，mcp 工具映射按 server 合并", () => {
	const base = plan("p1", {
		skills: { mode: "all", enabled: [], disabled: ["plan-skill"] },
		mcp: mcp({ mode: "only", servers: ["github"], disabledTools: { github: ["a"] }, knownTools: { github: ["a", "b"] } }),
	});
	const result = merge(
		[
			layer("global", "global", "p1", {
				mcp: { disabledTools: { github: ["b"], filesystem: ["x"] }, knownTools: { github: ["b", "c"] } },
				skills: { enabled: ["global-skill"] },
			}),
			// 会话不显式绑定方案：plan 来源是 global，global 的覆盖才参与累计。
			layer("session", "s1", null, {
				mcp: { disabledTools: { filesystem: ["y"] }, knownTools: { filesystem: ["z"] } },
				skills: { disabled: ["session-skill"] },
			}),
		],
		{ plans: [base] },
	);
	assert.deepEqual(result.skills, { mode: "only", enabled: ["global-skill"], disabled: ["session-skill"] });
	// 键级取最具体的 servers；disabledTools/knownTools 按 server 合并（后者覆盖同名 server）。
	assert.deepEqual(result.mcp.servers, ["github"]);
	assert.deepEqual(result.mcp.disabledTools, { github: ["b"], filesystem: ["y"] });
	assert.deepEqual(result.mcp.knownTools, { github: ["b", "c"], filesystem: ["z"] });
});

test("merge: 覆盖只从方案来源层开始累计", () => {
	// 工作区层绑定 laravel 方案，且 MCP 块切成本层覆盖、取消勾选 laravel-boost 后保存为空名单。
	const laravel = plan("laravel", { mcp: mcp({ mode: "only", servers: ["laravel-boost"] }) });
	const workspace = layer("workspace", "0123456789abcdef", "laravel", {
		mcp: { mode: "only", servers: [], disabled: [], disabledTools: {} },
	});
	// 继承工作区：方案来源是 workspace，workspace 覆盖生效。
	const inherited = merge([workspace, layer("session", "s1", null)], { plans: [laravel] });
	assert.equal(inherited.sources.planId, "laravel", "方案仍从工作区继承");
	assert.equal(isMcpServerEnabled(inherited.mcp, "laravel-boost"), false, "继承时工作区覆盖生效");

	// 显式选方案：方案来源是 session，工作区覆盖不参与。
	const ownPlan = merge([workspace, layer("session", "s2", "laravel")], { plans: [laravel] });
	assert.equal(ownPlan.sources.planId, "laravel");
	assert.equal(isMcpServerEnabled(ownPlan.mcp, "laravel-boost"), true, "显式选方案时不叠工作区覆盖");
});

test("merge: promptAppend 为 null 时清空", () => {
	const result = merge([
		layer("global", "global", null, { promptAppend: "global" }),
		layer("session", "s1", null, { promptAppend: null }),
	]);
	assert.equal(result.promptAppend, "");
});

test("merge: promptAppend 只采纳会话层，非会话层的旧值忽略", () => {
	const legacy = merge([
		layer("global", "global", null, { promptAppend: "global 旧值" }),
		layer("workspace", "0123456789abcdef", null, { promptAppend: "workspace 旧值" }),
	]);
	assert.equal(legacy.promptAppend, "");
	const withSession = merge([
		layer("global", "global", null, { promptAppend: "global 旧值" }),
		layer("session", "s1", null, { promptAppend: "会话临时要求" }),
	]);
	assert.equal(withSession.promptAppend, "会话临时要求");
});

test("merge: 能力方案不存在时安全回退，不抛错", () => {
	const result = merge([layer("session", "s1", "missing")], { plans: [] });
	assert.equal(result.sources.planId, "missing");
	assert.equal(result.promptId, null);
	assert.deepEqual(result.skills, { mode: "all", enabled: [], disabled: [] });
});

test("merge: 名单数组不与能力方案共享引用，可安全修改", () => {
	// skills.enabled / mcp.servers / mcp.disabled 都是拷贝；消费方修改结果不应污染层与方案数据。
	const base = plan("p1", {
		skills: { mode: "only", enabled: ["a"], disabled: [] },
		mcp: mcp({ mode: "only", servers: ["github"], disabled: ["alpha"], disabledTools: { github: ["a"] } }),
	});
	const result = merge([layer("global", "global", "p1")], { plans: [base] });
	assert.notEqual(result.skills.enabled, base.skills.enabled);
	assert.notEqual(result.mcp.servers, base.mcp.servers);
	assert.notEqual(result.mcp.disabled, base.mcp.disabled);

	result.skills.enabled.push("mutated");
	result.mcp.servers.push("mutated");
	result.mcp.disabled.push("mutated");
	assert.deepEqual(base.skills.enabled, ["a"]);
	assert.deepEqual(base.mcp.servers, ["github"]);
	assert.deepEqual(base.mcp.disabled, ["alpha"]);
});

test("merge: overrides 提供新名单时用覆盖值，且不改动层数据", () => {
	const base = plan("p1", { skills: { mode: "only", enabled: ["a"], disabled: [] } });
	const session = layer("session", "s1", "p1", { skills: { enabled: ["b"] } });
	const result = merge([layer("global", "global", "p1"), session], { plans: [base] });
	assert.deepEqual(result.skills.enabled, ["b"]);
	assert.equal(result.skills.mode, "only");
	assert.notEqual(result.skills.enabled, session.overrides.skills.enabled);
	result.skills.enabled.push("mutated");
	assert.deepEqual(session.overrides.skills.enabled, ["b"]);
	assert.deepEqual(base.skills.enabled, ["a"]);
});

test("cloneToolMap: 深拷贝到工具名数组", () => {
	const source = { github: ["a"] };
	const cloned = cloneToolMap(source);
	cloned.github.push("b");
	assert.deepEqual(source, { github: ["a"] });
	assert.deepEqual(cloneToolMap(undefined), {});
});

test("isAllowed: disabled 优先，enabled 空表示全集", () => {
	assert.equal(isAllowed("a", { enabled: [], disabled: [] }), true);
	assert.equal(isAllowed("a", { enabled: ["a"], disabled: [] }), true);
	assert.equal(isAllowed("a", { enabled: ["b"], disabled: [] }), false);
	assert.equal(isAllowed("a", { enabled: ["a"], disabled: ["a"] }), false);
});

test("isAllowed: 显式 mode=all 忽略名单、mode=only 只认名单", () => {
	assert.equal(isAllowed("a", { mode: "all", enabled: ["b"], disabled: [] }), true);
	assert.equal(isAllowed("a", { mode: "all", enabled: [], disabled: ["a"] }), false);
	assert.equal(isAllowed("a", { mode: "only", enabled: [], disabled: [] }), false);
	assert.equal(isAllowed("a", { mode: "only", enabled: ["a"], disabled: [] }), true);
	assert.equal(isAllowed("a", { mode: "only", enabled: ["a"], disabled: ["a"] }), false);
});

test("skills: all 模式新技能默认启用，only 空名单=全部停用，disabled 恒优先", () => {
	assert.equal(isSkillEnabled({ mode: "all", enabled: [], disabled: [] }, "new-skill"), true);
	assert.equal(isSkillEnabled({ mode: "all", enabled: [], disabled: ["hidden"] }, "hidden"), false);
	assert.equal(isSkillEnabled({ mode: "only", enabled: [], disabled: [] }, "any"), false);
	assert.equal(isSkillEnabled({ mode: "only", enabled: ["x"], disabled: [] }, "x"), true);
	assert.equal(isSkillEnabled({ mode: "only", enabled: ["x"], disabled: [] }, "y"), false);
});

test("skills: 旧数据没有 mode 时按 enabled 是否非空兜底（不破坏旧语义）", () => {
	const legacyOnly = plan("p-legacy", { skills: { enabled: ["x"], disabled: [] } });
	const only = merge([layer("global", "global", "p-legacy")], { plans: [legacyOnly] });
	assert.equal(only.skills.mode, "only");
	assert.equal(isSkillEnabled(only.skills, "x"), true);
	assert.equal(isSkillEnabled(only.skills, "y"), false);

	const legacyAll = plan("p-legacy", { skills: { enabled: [], disabled: [] } });
	const all = merge([layer("global", "global", "p-legacy")], { plans: [legacyAll] });
	assert.equal(all.skills.mode, "all");
	assert.equal(isSkillEnabled(all.skills, "new-skill"), true);
});

// ---------------------------------------------------------------- MCP 停用名单

test("merge: 空白名单=不限，disabled 黑名单生效且被更具体的层整份替换", () => {
	const base = plan("p1", { mcp: mcp({ disabled: ["alpha"] }) });
	const plain = merge([layer("session", "s1", "p1")], { plans: [base] });
	assert.deepEqual(plain.mcp.disabled, ["alpha"]);
	const overridden = merge([layer("session", "s1", "p1", { mcp: { disabled: ["beta"] } })], { plans: [base] });
	assert.deepEqual(overridden.mcp.disabled, ["beta"]);
});

test("mcp: mode=all 全部启用（新 server 默认开），disabled 恒优先", () => {
	assert.equal(isMcpServerEnabled(mcp(), "dw"), true, "无记录=全部启用");
	assert.equal(isMcpServerEnabled(mcp({ disabled: ["dw"] }), "dw"), false, "disabled 命中=停用");
	assert.equal(isMcpServerEnabled(mcp(), "laravel-boost"), true, "新接入的 server 默认启用");
});

test("mcp: mode=only 只启用名单，空名单=全部停用", () => {
	assert.equal(isMcpServerEnabled(mcp({ mode: "only", servers: ["gh"] }), "gh"), true, "名单内=启用");
	assert.equal(isMcpServerEnabled(mcp({ mode: "only", servers: ["gh"] }), "dw"), false, "名单外=停用");
	assert.equal(isMcpServerEnabled(mcp({ mode: "only" }), "dw"), false, "空名单=全部停用");
	assert.equal(
		isMcpServerEnabled(mcp({ mode: "only", servers: ["gh"], disabled: ["gh"] }), "gh"),
		false,
		"disabled 优先于 only 名单",
	);
});

test("merge: 覆盖只给 mode=all 时清空上层白名单", () => {
	const base = plan("p1", {
		mcp: mcp({ mode: "only", servers: ["github"] }),
		pluginTools: pluginTools({ mode: "only", groups: ["bash"] }),
	});
	const result = merge([layer("session", "s1", "p1", { mcp: { mode: "all" }, pluginTools: { mode: "all" } })], { plans: [base] });
	assert.equal(result.mcp.mode, "all");
	assert.deepEqual(result.mcp.servers, [], "all 模式下列表恒空");
	assert.equal(result.pluginTools.mode, "all");
	assert.deepEqual(result.pluginTools.groups, [], "插件组同理");
});

test("mcp: server 停用后其工具全部不可用", () => {
	assert.equal(isMcpToolEnabled(mcp({ disabled: ["dw"] }), "dw", "query"), false);
});
