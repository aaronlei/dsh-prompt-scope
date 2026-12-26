/**
 * 会话配置生命周期回归测试：未冻结实时合并、冻结时物化快照。
 *
 * 复现并锁定本轮修复的核心行为：
 *   1. 会话层 `planId` 为 null 时不再阻断上层方案（继承工作区/全局）；
 *   2. 未冻结的会话每次装配都实时合并，上层方案后配也能生效；
 *   3. 冻结（发出第一条消息）时用当前实时结果物化快照，之后不再漂移；
 *   4. 预览与保存走同一条合并规则，冻结后预览直接展示真实装配。
 *
 * 用 duck-typed `this` 直接调 `SessionRuntime.prototype` 上的方法，不装载 Cordis 宿主。
 *
 * 运行：node --test test/session-lifecycle.test.mjs（或 pnpm test）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { SessionRuntime } from "../src/runtime/session-runtime.ts";
import { ForkSourceTracker } from "../src/runtime/fork-lineage.ts";
import { mergeEffective } from "../src/runtime/merge.ts";

/** 收集告警的 logger。 */
function fakeLogger(warnings) {
	return { warn: (message) => warnings.push(String(message)) };
}

/** 内存版 store：只实现生命周期路径用到的接口。 */
function fakeStore(initial, plans = { "plan-a": PLAN_A }) {
	const layers = new Map();
	for (const layer of initial) layers.set(`${layer.scope}:${layer.key}`, { ...layer });
	return {
		layers,
		getLayer(scope, key) {
			const layer = layers.get(`${scope}:${key}`);
			return layer === undefined ? null : { ...layer };
		},
		setLayer(input, options) {
			const previous = layers.get(`${input.scope}:${input.key}`);
			const layer = {
				scope: input.scope,
				key: input.key,
				planId: input.planId,
				promptId: input.promptId ?? null,
				...(input.cwd !== undefined ? { cwd: input.cwd } : {}),
				overrides: input.overrides ?? {},
				...(input.snapshot !== undefined ? { snapshot: input.snapshot } : {}),
				...(input.derived !== undefined ? { derived: input.derived } : {}),
				...(input.frozenAt !== undefined ? { frozenAt: input.frozenAt } : {}),
				updatedAt: options?.preserveUpdatedAt === true && previous?.updatedAt !== undefined
					? previous.updatedAt
					: "2026-01-01T00:00:00.000Z",
			};
			// 与真实 store 一致：冻结不可逆。
			if (layer.frozenAt === undefined && previous?.frozenAt !== undefined) layer.frozenAt = previous.frozenAt;
			layers.set(`${input.scope}:${input.key}`, layer);
			return { ...layer };
		},
		listLayers: () => [...layers.values()].map((layer) => ({ ...layer })),
		getPlan: (id) => plans[id],
	};
}

const PLAN_A = {
	id: "plan-a",
	name: "方案 A",
	description: "",
	// 人设档案已不再随能力方案保存；旧字段不再参与运行时合并。
	promptId: null,
	skills: { enabled: ["skill-x"], disabled: [] },
	mcp: { mode: "only", servers: ["server-a"], disabled: ["dw"], disabledTools: {} },
	pluginTools: { mode: "all", groups: [], disabled: [], disabledTools: {} },
	agentsMd: { disabled: [] },
	createdAt: "",
	updatedAt: "",
};

/** 空配置快照：会话第一次打开时上层还没有方案。 */
const EMPTY_SNAPSHOT = {
	promptId: null,
	promptAppend: "",
	skills: { enabled: [], disabled: [] },
	mcp: { mode: "all", servers: [], disabled: [], disabledTools: {} },
	pluginTools: { mode: "all", groups: [], disabled: [], disabledTools: {} },
	agentsMd: { disabled: [] },
};

const CWD = "/tmp/session-lifecycle";
const AGENT = { id: "session-1", session: { header: { cwd: CWD } } };

/** 造一个足以驱动合并/建档/冻结/预览的假 this。 */
function fakeRuntime(store, warnings = []) {
	const runtime = {
		deps: { store, logger: fakeLogger(warnings) },
		bindings: new Map(),
		effectiveOverrides: new Map(),
		pending: new Map(),
		cwdOf: (agent) => agent.session.header.cwd,
		promptById: () => undefined,
		projectMcp: { freezeState: () => undefined },
		forkSources: new ForkSourceTracker(),
	};
	for (const name of [
		"sessionLayerOf", "readLayer", "snapshotOf", "materialize", "refreshSnapshot", "mergedFor", "mergeLayers",
		"ensureSessionLayer", "isFrozen", "freeze", "migrateLegacyPromptBindings", "migrateSessionLayers", "mergedForLayer",
		"effectiveWith", "setSessionLayerOffline", "freezeIfStarted", "hasUserMessage",
		"sessionArchiveIndex", "archiveHasUserMessage", "withDraftConfig", "setSessionLayer",
		"inheritSessionLayer", "isInheritedSession", "forkParentOf",
	]) {
		runtime[name] = SessionRuntime.prototype[name];
	}
	return runtime;
}

/** 一个「先打开会话（空快照）、后配全局方案」的初始状态。 */
function openedBeforePlan() {
	return fakeStore([
		{ scope: "session", key: "session-1", planId: null, cwd: CWD, overrides: {}, snapshot: EMPTY_SNAPSHOT, updatedAt: "" },
	]);
}

test("合并：planId 为 null 的层不阻断上层方案", () => {
	const global = { scope: "global", key: "global", planId: "plan-a", promptId: "prompt-a", overrides: {}, updatedAt: "" };
	const workspace = { scope: "workspace", key: "hash", planId: null, overrides: {}, updatedAt: "" };
	const session = { scope: "session", key: "session-1", planId: null, overrides: {}, updatedAt: "" };
	const config = mergeEffective({
		global,
		workspace,
		session,
		getPlan: (id) => (id === "plan-a" ? PLAN_A : undefined),
	});
	assert.equal(config.promptId, "prompt-a", "会话层/工作区层未指定时继承全局层的人设档案");
	assert.deepEqual(config.skills.enabled, ["skill-x"]);
	assert.equal(config.sources.planId, "plan-a", "来源方案应指向实际生效的全局层");
});

test("未冻结：打开会话后配置的全局方案立即生效", () => {
	const store = openedBeforePlan();
	const runtime = fakeRuntime(store);

	// 打开会话时还没有方案，装配结果为空配置。
	const before = runtime.effectiveWith(AGENT).config;
	assert.equal(before.promptId, null);
	assert.deepEqual(before.mcp.servers, []);

	// 之后才给全局层绑定方案：未冻结的会话必须跟随。
	store.setLayer({ scope: "global", key: "global", planId: "plan-a", promptId: "prompt-a", overrides: {} });
	const after = runtime.effectiveWith(AGENT).config;
	assert.equal(after.promptId, "prompt-a", "未冻结的会话不能沿用建档时的空快照");
	assert.deepEqual(after.mcp.disabled, ["dw"], "MCP 停用名单必须来自继承的方案");
});

test("未冻结：上层方案改动继续穿透，直到冻结为止", () => {
	const store = fakeStore([
		{ scope: "global", key: "global", planId: "plan-a", promptId: "prompt-a", overrides: {}, updatedAt: "" },
		{ scope: "session", key: "session-1", planId: null, cwd: CWD, overrides: {}, snapshot: EMPTY_SNAPSHOT, updatedAt: "" },
	]);
	const runtime = fakeRuntime(store);
	assert.equal(runtime.effectiveWith(AGENT).config.promptId, "prompt-a");

	store.setLayer({ scope: "global", key: "global", planId: null, promptId: null, overrides: {} });
	assert.equal(runtime.effectiveWith(AGENT).config.promptId, null, "未冻结时应跟随上层变化");
});

test("冻结：用当前实时合并结果物化快照，而不是建档时的旧快照", () => {
	const store = openedBeforePlan();
	const runtime = fakeRuntime(store);
	// 会话打开后、发第一条消息前，用户才给全局层配方案。
	store.setLayer({ scope: "global", key: "global", planId: "plan-a", promptId: "prompt-a", overrides: {} });

	assert.equal(runtime.freeze(AGENT), true);

	const layer = store.getLayer("session", "session-1");
	assert.ok(layer.frozenAt !== undefined, "冻结必须写入 frozenAt");
	assert.equal(layer.snapshot.promptId, "prompt-a", "冻结快照必须是当时的实时配置，不能是建档时的空值");
	assert.deepEqual(layer.snapshot.mcp.disabled, ["dw"]);
	assert.equal(runtime.effectiveWith(AGENT).config.promptId, "prompt-a", "冻结后装配读快照");
});

test("冻结后：上层方案变化不再穿透", () => {
	const store = fakeStore([
		{ scope: "global", key: "global", planId: "plan-a", promptId: "prompt-a", overrides: {}, updatedAt: "" },
		{ scope: "session", key: "session-1", planId: null, cwd: CWD, overrides: {}, snapshot: EMPTY_SNAPSHOT, updatedAt: "" },
	]);
	const runtime = fakeRuntime(store);
	runtime.freeze(AGENT);

	store.setLayer({ scope: "global", key: "global", planId: null, promptId: null, overrides: {} });
	const config = runtime.effectiveWith(AGENT).config;
	assert.equal(config.promptId, "prompt-a", "冻结后配置已定型，上层改动不得穿透");
	assert.deepEqual(config.mcp.disabled, ["dw"]);
});

test("保存：未冻结会话写层时按实时合并物化快照", () => {
	const store = fakeStore([
		{ scope: "global", key: "global", planId: "plan-a", promptId: "prompt-a", overrides: {}, updatedAt: "" },
		{ scope: "session", key: "session-1", planId: null, cwd: CWD, overrides: {}, snapshot: EMPTY_SNAPSHOT, updatedAt: "" },
	]);
	const runtime = fakeRuntime(store);

	const layer = runtime.setSessionLayer(AGENT, null, null, {});
	assert.equal(layer.snapshot.promptId, "prompt-a", "保存不能把继承来的方案写没");
	assert.deepEqual(layer.snapshot.mcp.disabled, ["dw"]);
});

test("保存：未运行会话写层同样按实时合并物化快照", () => {
	const store = fakeStore([
		{ scope: "global", key: "global", planId: "plan-a", promptId: "prompt-a", overrides: {}, updatedAt: "" },
		{ scope: "session", key: "session-1", planId: null, cwd: CWD, overrides: {}, snapshot: EMPTY_SNAPSHOT, updatedAt: "" },
	]);
	const runtime = fakeRuntime(store);

	const layer = runtime.setSessionLayerOffline("session-1", null, null, {}, CWD);
	assert.equal(layer.snapshot.promptId, "prompt-a");
	assert.deepEqual(layer.snapshot.mcp.disabled, ["dw"]);
});

test("预览：未冻结时草稿为空也继承上层方案", async () => {
	const store = fakeStore([
		{ scope: "global", key: "global", planId: "plan-a", promptId: "prompt-a", overrides: {}, updatedAt: "" },
		{ scope: "session", key: "session-1", planId: null, cwd: CWD, overrides: {}, snapshot: EMPTY_SNAPSHOT, updatedAt: "" },
	]);
	const runtime = fakeRuntime(store);

	const seen = await runtime.withDraftConfig(AGENT, "", undefined, undefined, async () => runtime.effectiveWith(AGENT).config);
	assert.equal(seen.promptId, "prompt-a", "预览不能把继承来的提示词档案算丢");
	assert.deepEqual(seen.mcp.disabled, ["dw"], "预览不能把继承来的 MCP 停用名单算丢");
});

test("会话可独立选择人设档案：不随能力方案切换，保存后写入会话层", () => {
	const store = fakeStore([
		{ scope: "global", key: "global", planId: "plan-a", promptId: "prompt-a", overrides: {}, updatedAt: "" },
		{ scope: "session", key: "session-1", planId: null, cwd: CWD, overrides: {}, snapshot: EMPTY_SNAPSHOT, updatedAt: "" },
	]);
	const runtime = fakeRuntime(store);

	// 会话显式选择另一个人设档案，能力方案仍继承全局。
	const layer = runtime.setSessionLayer(AGENT, null, "prompt-b", {});
	assert.equal(layer.promptId, "prompt-b");
	assert.equal(layer.snapshot.promptId, "prompt-b");
	const config = runtime.effectiveWith(AGENT).config;
	assert.equal(config.promptId, "prompt-b");
	assert.equal(config.sources.planId, "plan-a", "人设档案独立选择不影响能力方案继承");

	// 切回「跟随上层」：会话层恢复 null，继续继承全局层档案。
	const inherited = runtime.setSessionLayer(AGENT, null, null, {});
	assert.equal(inherited.promptId, null);
	assert.equal(runtime.effectiveWith(AGENT).config.promptId, "prompt-a");
});

test("迁移：能力方案里的旧人设档案下放到作用域层，保持原效果", () => {
	const legacyPlan = { ...PLAN_A, promptId: "prompt-a" };
	const store = fakeStore([
		{ scope: "global", key: "global", planId: "plan-a", overrides: {}, updatedAt: "u-global" },
		{ scope: "workspace", key: "hash", cwd: CWD, planId: null, overrides: { promptId: "prompt-w" }, updatedAt: "u-ws" },
		{
			scope: "session",
			key: "s-old",
			cwd: CWD,
			planId: "plan-a",
			overrides: {},
			snapshot: EMPTY_SNAPSHOT,
			frozenAt: "2026-01-02T00:00:00.000Z",
			updatedAt: "u-s-old",
		},
		{ scope: "session", key: "s-inherit", cwd: CWD, planId: null, overrides: {}, snapshot: EMPTY_SNAPSHOT, updatedAt: "u-s-inh" },
	], { "plan-a": legacyPlan });
	const runtime = fakeRuntime(store);

	let writes = 0;
	const write = store.setLayer;
	store.setLayer = (...args) => {
		writes += 1;
		return write(...args);
	};
	runtime.migrateLegacyPromptBindings();

	const globalLayer = store.getLayer("global", "global");
	assert.equal(globalLayer.promptId, "prompt-a", "旧全局方案的人设档案下放到全局层");
	assert.equal("promptId" in globalLayer.overrides, false, "旧 overrides.promptId 要移除");
	assert.equal(globalLayer.updatedAt, "u-global", "迁移不刷新配置更新时间");

	const workspaceLayer = store.getLayer("workspace", "hash");
	assert.equal(workspaceLayer.promptId, "prompt-w", "旧 overrides.promptId 优先于方案绑定");
	assert.equal("promptId" in workspaceLayer.overrides, false);

	const sessionOld = store.getLayer("session", "s-old");
	assert.equal(sessionOld.promptId, "prompt-a", "显式绑定方案的旧会话直接固定该方案的人设档案");
	assert.equal(sessionOld.frozenAt, "2026-01-02T00:00:00.000Z", "迁移保留冻结标记");
	assert.deepEqual(sessionOld.snapshot, EMPTY_SNAPSHOT, "迁移不改写已物化快照");

	const sessionInherit = store.getLayer("session", "s-inherit");
	assert.equal(sessionInherit.promptId, null, "未绑定方案的层写 null（继续继承上层）");

	assert.equal(writes, 4, "四个旧层各写一次");
	runtime.migrateLegacyPromptBindings();
	assert.equal(writes, 4, "迁移幂等：已带 promptId 的层不再写");
});

test("预览：冻结后忽略草稿，直接展示真实装配", async () => {
	const store = fakeStore([
		{ scope: "global", key: "global", planId: "plan-a", promptId: "prompt-a", overrides: {}, updatedAt: "" },
		{ scope: "session", key: "session-1", planId: null, cwd: CWD, overrides: {}, snapshot: EMPTY_SNAPSHOT, updatedAt: "" },
	]);
	const runtime = fakeRuntime(store);
	runtime.freeze(AGENT);

	// 草稿声称「不绑定方案 + 换掉人设档案 + 关闭全部技能/MCP」，冻结后不能生效。
	const seen = await runtime.withDraftConfig(AGENT, "", null, { skills: { enabled: [], disabled: ["skill-x"] } }, async () => runtime.effectiveWith(AGENT).config);
	assert.equal(seen.promptId, "prompt-a", "冻结后预览必须展示快照，而不是草稿");
	assert.deepEqual(seen.skills.enabled, ["skill-x"]);
});

test("子会话：父会话已冻结时连同快照与冻结标记一起继承", () => {
	const frozenAt = "2026-01-01T00:00:00.000Z";
	const planSnapshot = {
		promptId: "prompt-a",
		promptAppend: "",
		skills: { enabled: ["skill-x"], disabled: [] },
		mcp: { mode: "only", servers: ["server-a"], disabled: ["dw"], disabledTools: {} },
		pluginTools: { mode: "all", groups: [], disabled: [], disabledTools: {} },
		agentsMd: { disabled: [] },
	};
	const store = fakeStore([
		{ scope: "global", key: "global", planId: "plan-a", overrides: {}, updatedAt: "" },
		{ scope: "session", key: "parent", planId: null, cwd: CWD, overrides: {}, snapshot: planSnapshot, frozenAt, updatedAt: "" },
	]);
	const runtime = fakeRuntime(store);
	const child = { id: "child", session: { header: { cwd: CWD, parentSession: "parent" } } };

	runtime.inheritSessionLayer(child);

	const layer = store.getLayer("session", "child");
	assert.deepEqual(layer.snapshot, planSnapshot, "子会话必须继承父会话的定型快照");
	assert.equal(layer.frozenAt, frozenAt, "父会话已冻结时，子会话配置同样定型");
	assert.equal(runtime.effectiveWith(child).config.promptId, "prompt-a", "子会话装配读父快照");
});

test("普通分叉：header 带 parentSession 且 isSeeded 时复制父会话层", () => {
	const frozenAt = "2026-01-01T00:00:00.000Z";
	const overrides = { skills: { mode: "only", enabled: ["skill-x"], disabled: [] } };
	const snapshot = {
		promptId: "prompt-a",
		promptAppend: "",
		skills: { mode: "only", enabled: ["skill-x"], disabled: [] },
		mcp: { mode: "only", servers: ["server-a"], disabled: [], disabledTools: {} },
		pluginTools: { mode: "all", groups: [], disabled: [], disabledTools: {} },
		agentsMd: { disabled: [] },
	};
	const store = fakeStore([
		{ scope: "session", key: "parent", planId: "plan-a", cwd: CWD, overrides, snapshot, frozenAt, derived: true, updatedAt: "" },
	]);
	const runtime = fakeRuntime(store);
	const child = { id: "child", session: { header: { cwd: CWD, parentSession: "parent", isSeeded: true } } };

	assert.equal(runtime.isInheritedSession(child), true);
	const parent = runtime.forkParentOf(child);
	assert.equal(parent, "parent");
	runtime.inheritSessionLayer(child, parent);

	const layer = store.getLayer("session", "child");
	assert.equal(layer.planId, "plan-a", "普通分叉应沿用父会话的方案绑定");
	assert.deepEqual(layer.overrides, overrides, "普通分叉应沿用父会话的覆盖项");
	assert.deepEqual(layer.snapshot, snapshot, "普通分叉应沿用父会话的定型快照");
	assert.equal(layer.frozenAt, frozenAt, "普通分叉应沿用父会话的冻结标记");
	assert.equal(layer.derived, true, "普通分叉应沿用父会话的 derived 溯源");
});

test("普通分叉：header 无来源时消费捕获的父会话记录", () => {
	const store = fakeStore([
		{ scope: "session", key: "parent", planId: null, cwd: CWD, overrides: {}, snapshot: EMPTY_SNAPSHOT, updatedAt: "" },
	]);
	const runtime = fakeRuntime(store);
	runtime.forkSources.remember("child", "parent");
	const child = { id: "child", session: { header: { cwd: CWD, isSeeded: true } } };

	assert.equal(runtime.forkParentOf(child), "parent", "应使用 sessionData.create 捕获的父会话");
	assert.equal(runtime.forkParentOf(child), undefined, "捕获记录只消费一次");
});

test("只有 parentSession 且非派生的普通会话不算继承来源", () => {
	const runtime = fakeRuntime(fakeStore([]));
	const child = { id: "child", session: { header: { cwd: CWD, parentSession: "parent" } } };

	assert.equal(runtime.isInheritedSession(child), false);
	assert.equal(runtime.forkParentOf(child), undefined);
});

test("子 agent 仍按 origin=subagent 识别继承来源", () => {
	const runtime = fakeRuntime(fakeStore([]));
	const child = { id: "child", session: { header: { cwd: CWD, parentSession: "parent", origin: "subagent" } } };

	assert.equal(runtime.isInheritedSession(child), true);
	assert.equal(runtime.forkParentOf(child), "parent");
});
