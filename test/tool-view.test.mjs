/**
 * 工具视图测试：按 Agent 注册的工具与 PTC 根的程序绑定如何进入会话视图。
 *
 * 宿主 `ctx.tools.getAll(scope)` 只给「模型能直接调用的条目」；面板要的是
 * 「会话实际能用哪些工具」，两者的差距由 `tool-view` 补齐。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { toolViewOf, unionToolViews } from "../src/runtime/tool-view.ts";

/** 父 scope 与 agent scope 的替身（ScopeKey 只要求是对象）。 */
const parent = { name: "parent" };
const agent = { name: "agent" };

/** 取名字列表。 */
const names = (definitions) => definitions.map((definition) => definition.name);

test("toolViewOf: 没有 PTC 根时就是 getAll(scope)，按 Agent 注册的工具只在 agent scope 出现", () => {
	const tools = {
		getAll: (scope) => (scope === agent
			? [{ name: "bash" }, { name: "team_task_create" }]
			: [{ name: "bash" }]),
	};
	assert.deepEqual(names(toolViewOf(tools, parent).definitions), ["bash"]);
	assert.equal(toolViewOf(tools, parent).ptc, false);
	assert.deepEqual(names(toolViewOf(tools, agent).definitions), ["bash", "team_task_create"]);
});

test("toolViewOf: PTC 根补上程序绑定，条目仍在前", () => {
	const tools = {
		getAll: () => [{ name: "run_code" }],
		selectRoot: () => ({
			bindings: (scope) => (scope === agent
				? [{ name: "bash" }, { name: "team_task_create" }]
				: [{ name: "bash" }]),
		}),
	};
	const view = toolViewOf(tools, agent);
	assert.equal(view.ptc, true);
	assert.deepEqual(names(view.definitions), ["bash", "team_task_create", "run_code"]);
	assert.deepEqual(names(toolViewOf(tools, parent).definitions), ["bash", "run_code"]);
});

test("toolViewOf: 宿主没有 selectRoot 或根没有 bindings 时退回旧行为", () => {
	const entries = [{ name: "run_code" }];
	assert.deepEqual(toolViewOf({ getAll: () => entries }, agent).definitions, entries);
	const withoutBindings = { getAll: () => entries, selectRoot: () => ({}) };
	assert.deepEqual(toolViewOf(withoutBindings, agent).definitions, entries);
	assert.equal(toolViewOf(withoutBindings, agent).ptc, false);
});

test("unionToolViews: 靠前的视图优先，按名字去重", () => {
	const merged = unionToolViews([
		{ definitions: [{ name: "bash", description: "父" }], ptc: false },
		{ definitions: [{ name: "bash", description: "agent" }, { name: "team_task_create" }], ptc: false },
	]);
	assert.deepEqual(merged, [{ name: "bash", description: "父" }, { name: "team_task_create" }]);
});
