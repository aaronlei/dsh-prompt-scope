/**
 * 会话运行时生命周期的回归测试。
 *
 * 覆盖：
 *   1. 插件卸载时单条 `scope.dispose()` 抛错不得阻断其余回收，索引必须清空；
 *   2. `detach` 留在途回收句柄，卸载时一并等待，失败只记录；
 *   3. `start()` 对已存活 Agent 补绑，且补绑不消费对话前选择。
 *
 * 用 duck-typed `this` 直接调 `SessionRuntime.prototype` 上的方法，不装载 Cordis 宿主：
 * 这些方法的契约就是它们读取的字段形状。
 *
 * 运行：node --test test/runtime-lifecycle.test.mjs（或 pnpm test）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { SessionRuntime } from "../src/runtime/session-runtime.ts";

/** 收集告警的最小 logger。 */
function fakeLogger(warnings) {
	return { warn: (message) => warnings.push(String(message)) };
}

/** 一个作用域替身；`outcome` 为 "throw" 时 dispose 拒绝。 */
function fakeScope(id, outcome = "ok", disposed = []) {
	return {
		ctx: {},
		dispose: async () => {
			if (outcome === "throw") throw new Error(`dispose failed: ${id}`);
			disposed.push(id);
		},
	};
}

/**
 * 造一个足以驱动 `dispose` / `recycle` 的假 this。
 *
 * @param scopes - 以 Agent 为键的绑定表条目。
 */
function fakeRuntime(scopes, warnings) {
	const runtime = {
		deps: { logger: fakeLogger(warnings) },
		bindings: new Map(scopes.map(([agent, scope]) => [agent, { agent, scope, ready: true }])),
		effectiveOverrides: new Map(scopes.map(([agent]) => [agent, [{ config: {}, cwd: "/tmp" }]])),
		recycling: new Set(),
		liveAgents: () => [],
		// 项目 MCP 的回收在 dispose 里也会执行；测试不关心挂载，给一个空实现。
		projectMcp: { disposeAgent: async () => {} },
	};
	runtime.recycle = SessionRuntime.prototype.recycle;
	runtime.dispose = SessionRuntime.prototype.dispose;
	return runtime;
}

const AGENT_A = { id: "session-a", session: { header: { cwd: "/tmp/a" } } };
const AGENT_B = { id: "session-b", session: { header: { cwd: "/tmp/b" } } };

test("dispose: 一条作用域回收抛错不影响其余，索引仍被清空", async () => {
	const disposed = [];
	const warnings = [];
	const runtime = fakeRuntime([
		[AGENT_A, fakeScope("session-a", "throw", disposed)],
		[AGENT_B, fakeScope("session-b", "ok", disposed)],
	], warnings);

	await runtime.dispose();

	assert.deepEqual(disposed, ["session-b"], "抛错的那条之外，其余作用域必须照常回收");
	assert.equal(runtime.bindings.size, 0, "无论成败都必须清空绑定索引");
	assert.equal(runtime.effectiveOverrides.size, 0, "预览覆盖也必须清空，避免持有已结束 Agent");
	assert.equal(warnings.length, 1, "失败的回收要记录一次告警");
	assert.match(warnings[0], /回收会话作用域失败/);
});

test("dispose: 等待 detach 留下的在途回收", async () => {
	const disposed = [];
	const warnings = [];
	const runtime = fakeRuntime([], warnings);
	let finished = false;
	runtime.recycling.add(
		Promise.resolve().then(() => {
			disposed.push("in-flight");
			finished = true;
		}),
	);

	await runtime.dispose();

	assert.equal(finished, true, "卸载必须等在途回收结束，否则注册可能残留到进程结束");
	assert.deepEqual(disposed, ["in-flight"]);
	assert.equal(runtime.recycling.size, 0);
});

test("recycle: 失败只记录告警，并从在途集合移除", async () => {
	const warnings = [];
	const runtime = fakeRuntime([], warnings);

	runtime.recycle(fakeScope("broken", "throw"));
	assert.equal(runtime.recycling.size, 1, "同步阶段应登记在途句柄");
	await Promise.all([...runtime.recycling]);

	assert.equal(warnings.length, 1);
	assert.equal(runtime.recycling.size, 0, "完成后必须自行移出在途集合");
});

test("start: 补绑已存活 Agent，且不消费对话前选择", () => {
	const ctx = { on: () => {} };
	const live = [AGENT_A, AGENT_B];
	const consumed = [];
	const runtime = {
		deps: { ctx, logger: fakeLogger([]), store: { listLayers: () => [] } },
		bindings: new Map(),
		pending: new Map([["token-1", { token: "token-1", cwd: "/tmp/a", planId: null, overrides: {}, createdAt: "" }]]),
		started: false,
		migrateLegacyPromptBindings: SessionRuntime.prototype.migrateLegacyPromptBindings,
		migrateSessionLayers: SessionRuntime.prototype.migrateSessionLayers,
		sessionArchiveIndex: () => ({ answered: () => false }),
		liveAgents: () => live,
		attach: (agent, consumePending) => {
			consumed.push([agent.id, consumePending]);
		},
	};
	SessionRuntime.prototype.start.call(runtime);

	assert.deepEqual(
		consumed,
		[["session-a", false], ["session-b", false]],
		"补绑必须覆盖全部已存活会话，且不能消费用户为新会话准备的待应用选择",
	);
	assert.equal(runtime.started, true);
});

test("start: 重复调用只补绑一次", () => {
	const ctx = { on: () => {} };
	const consumed = [];
	const runtime = {
		deps: { ctx, logger: fakeLogger([]), store: { listLayers: () => [] } },
		bindings: new Map(),
		pending: new Map(),
		started: false,
		migrateLegacyPromptBindings: SessionRuntime.prototype.migrateLegacyPromptBindings,
		migrateSessionLayers: SessionRuntime.prototype.migrateSessionLayers,
		sessionArchiveIndex: () => ({ answered: () => false }),
		liveAgents: () => [AGENT_A],
		attach: (agent) => consumed.push(agent.id),
	};
	SessionRuntime.prototype.start.call(runtime);
	SessionRuntime.prototype.start.call(runtime);

	assert.deepEqual(consumed, ["session-a"], "started 标记应拦住重复订阅与重复补绑");
});
