/**
 * 浏览器端技能目录失效通知测试。
 *
 * 只验证事件的形状与失败处理：真实转发链路由 DSH 的 api-remotes 与 ui-skill
 * 承担，不能用手写 mock 替代真实装载验证。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { CLIENT_SKILL_CATALOG_EVENT, invalidateClientSkillCatalog } from "../src/runtime/notify.ts";

test("invalidateClientSkillCatalog: 按会话发出 agent-preset/selected", () => {
	const calls = [];
	const ctx = {
		emit(event, ...args) {
			calls.push([event, args]);
		},
	};
	invalidateClientSkillCatalog(ctx, "session-a", "plan-b", { warn() {} });
	assert.deepEqual(calls, [[CLIENT_SKILL_CATALOG_EVENT, ["session-a", "plan-b"]]]);
});

test("invalidateClientSkillCatalog: 未绑定能力方案时传空串", () => {
	const calls = [];
	invalidateClientSkillCatalog({ emit: (...args) => calls.push(args) }, "session-a", null, { warn() {} });
	assert.deepEqual(calls, [[CLIENT_SKILL_CATALOG_EVENT, "session-a", ""]]);
});

test("invalidateClientSkillCatalog: emit 失败只告警，不影响保存", () => {
	const warnings = [];
	const ctx = {
		emit() {
			throw new Error("boom");
		},
	};
	assert.doesNotThrow(() => {
		invalidateClientSkillCatalog(ctx, "session-a", null, { warn: (message) => warnings.push(message) });
	});
	assert.equal(warnings.length, 1);
	assert.match(warnings[0], /boom/);
});
