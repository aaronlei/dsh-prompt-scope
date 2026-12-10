/**
 * 会话配置冻结、快照物化与启动迁移的回归测试。
 *
 * 覆盖需求书 `docs/requirements-session-freeze.md`：
 *   1. 会话层在接管时建档并物化快照，此后装配只读快照（上层改动不穿透）；
 *   2. 会话开始后配置冻结：写操作被拒绝，且冻结不可撤销；
 *   3. 启动迁移幂等、方案缺失时不阻断加载；
 *   4. 会话层不能由用户手工创建（`layer.set` 拒绝 session）。
 *
 * 用 duck-typed `this` 直接调 `SessionRuntime.prototype` 上的方法，不装载 Cordis 宿主。
 *
 * 运行：node --test test/session-freeze.test.mjs（或 pnpm test）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { SessionRuntime } from "../src/runtime/session-runtime.ts";
import { validateLayerSetInput } from "../src/store/validate.ts";

/** 收集告警的 logger。 */
function fakeLogger(warnings) {
	return { warn: (message) => warnings.push(String(message)) };
}

/** 内存版 store：只实现冻结/快照路径用到的接口。 */
function fakeStore(initial) {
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
				...(input.cwd !== undefined ? { cwd: input.cwd } : {}),
				overrides: input.overrides ?? {},
				...(input.snapshot !== undefined ? { snapshot: input.snapshot } : {}),
				...(input.derived !== undefined ? { derived: input.derived } : {}),
				...(input.frozenAt !== undefined ? { frozenAt: input.frozenAt } : {}),
				// 与真实 store 一致：preserveUpdatedAt 用于迁移，保留原值。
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
		getPlan: (id) => (id === "plan-a" ? PLAN_A : undefined),
	};
}

const PLAN_A = {
	id: "plan-a",
	name: "方案 A",
	description: "",
	promptId: null,
	skills: { mode: "only", enabled: ["skill-x"], disabled: [] },
	mcp: { mode: "only", servers: ["server-a"], disabled: [], disabledTools: {} },
	pluginTools: { mode: "all", groups: [], disabled: [], disabledTools: {} },
	createdAt: "",
	updatedAt: "",
};

const AGENT = { id: "session-1", session: { header: { cwd: "/tmp/freeze" } } };

/** 造一个足以驱动建档/冻结/迁移的假 this。 */
function fakeRuntime(store, warnings = []) {
	const runtime = {
		deps: { store, logger: fakeLogger(warnings) },
		bindings: new Map(),
		effectiveOverrides: new Map(),
		pending: new Map(),
		cwdOf: (agent) => agent.session.header.cwd,
		promptById: () => undefined,
		projectMcp: {
			sync: () => {},
			restore: () => {},
			freezeState: () => undefined,
			inherit: () => {},
			disposeAgent: async () => {},
			awaitPending: async () => {},
			mountedNames: () => [],
			isProjectServer: () => false,
			disconnect: async () => {},
		},
		effective: () => ({ config: { mcp: { mode: "all", servers: [], disabled: [], disabledTools: {} } } }),
	};
	for (const name of [
		"sessionLayerOf", "readLayer", "snapshotOf", "materialize", "refreshSnapshot", "mergedFor", "mergeLayers",
		"ensureSessionLayer", "isFrozen", "freeze", "migrateSessionLayers", "mergedForLayer",
		"effectiveWith", "setSessionLayerOffline", "freezeIfStarted", "hasUserMessage",
		"sessionArchiveIndex", "archiveHasUserMessage", "syncProjectMcp",
		"isServerEnabledForAgent", "isToolEnabledForAgent",
	]) {
		runtime[name] = SessionRuntime.prototype[name];
	}
	return runtime;
}

test("建档：接管时为会话写一份已物化的快照", () => {
	const store = fakeStore([
		{ scope: "global", key: "global", planId: "plan-a", overrides: {}, updatedAt: "" },
	]);
	const runtime = fakeRuntime(store);
	runtime.ensureSessionLayer(AGENT);

	const layer = store.getLayer("session", "session-1");
	assert.ok(layer !== null, "接管后必须存在会话层文件");
	assert.ok(layer.snapshot !== undefined, "会话层必须带物化快照");
	assert.deepEqual(layer.snapshot.skills, { mode: "only", enabled: ["skill-x"], disabled: [] }, "快照应记录展开后的技能名单");
	assert.deepEqual(layer.snapshot.mcp.servers, ["server-a"], "快照应记录展开后的 MCP 白名单");
});

test("建档：未绑定任何方案也要建档，快照为空配置而非缺失", () => {
	const store = fakeStore([]);
	const runtime = fakeRuntime(store);
	runtime.ensureSessionLayer(AGENT);

	const layer = store.getLayer("session", "session-1");
	assert.ok(layer !== null, "空配置同样要建档，否则又回到「没有配置却被覆盖」");
	assert.deepEqual(layer.snapshot.skills, { mode: "all", enabled: [], disabled: [] });
	assert.equal(layer.snapshot.promptAppend, "");
});

test("快照不漂移：冻结后上层方案改动不影响会话生效配置", () => {
	const store = fakeStore([
		{ scope: "global", key: "global", planId: "plan-a", overrides: {}, updatedAt: "" },
	]);
	const runtime = fakeRuntime(store);
	runtime.ensureSessionLayer(AGENT);
	// 配置在发出第一条消息时定型：先冻结，再改上层。
	assert.equal(runtime.freeze(AGENT), true);
	const before = runtime.effectiveWith(AGENT).config;
	assert.deepEqual(before.skills.enabled, ["skill-x"]);

	// 模拟用户后来改了全局层：换方案、清空技能。
	store.setLayer({ scope: "global", key: "global", planId: null, overrides: {} });
	const after = runtime.effectiveWith(AGENT).config;
	assert.deepEqual(
		after.skills.enabled,
		["skill-x"],
		"会话已冻结并物化快照，全局层改动不得穿透——否则该会话的系统提示词会变、缓存全失效",
	);
	assert.equal(after.sources.workspaceLayer, false, "快照态不再合并上层，来源标记应为 false");
});

test("未冻结：上层方案改动穿透到会话生效配置", () => {
	const store = fakeStore([
		{ scope: "global", key: "global", planId: "plan-a", overrides: {}, updatedAt: "" },
	]);
	const runtime = fakeRuntime(store);
	runtime.ensureSessionLayer(AGENT);
	assert.deepEqual(runtime.effectiveWith(AGENT).config.skills.enabled, ["skill-x"]);

	// 还没开始对话：配置未定型，跟随上层变化。
	store.setLayer({ scope: "global", key: "global", planId: null, overrides: {} });
	const after = runtime.effectiveWith(AGENT).config;
	assert.deepEqual(after.skills.enabled, [], "未冻结的会话应按实时合并，而不是沿用建档快照");
});

test("项目 MCP：未冻结会话的配置变化交给运行时同步", () => {
	const runtime = fakeRuntime(fakeStore([]));
	let synced = 0;
	runtime.projectMcp.sync = () => {
		synced += 1;
	};
	runtime.syncProjectMcp(AGENT);
	assert.equal(synced, 1, "SessionRuntime 只负责触发，启动/连接判定由 ProjectMcpRuntime 负责");
});

test("项目 MCP 判定：已挂载的项目 server 不受宿主 MCP 名单二次过滤", () => {
	const runtime = fakeRuntime(fakeStore([]));
	runtime.projectMcp.isProjectServer = (_agent, name) => name === "server-a";
	const config = { mcp: { mode: "only", servers: [], disabled: ["server-a"], disabledTools: {} } };
	assert.equal(runtime.isServerEnabledForAgent(AGENT, config, "server-a"), true, "项目 server 已由运行时裁决");
	assert.equal(runtime.isServerEnabledForAgent(AGENT, config, "host-a"), false, "宿主 server 仍按 config.mcp");
});

test("冻结：首次见到用户消息后写入 frozenAt，此后不可撤销", () => {
	const store = fakeStore([]);
	const runtime = fakeRuntime(store);
	runtime.ensureSessionLayer(AGENT);
	assert.equal(runtime.isFrozen("session-1"), false, "建档后尚未开始对话，不应冻结");

	assert.equal(runtime.freeze(AGENT), true, "首次冻结应生效");
	assert.equal(runtime.isFrozen("session-1"), true);
	assert.equal(runtime.freeze(AGENT), false, "重复冻结应无操作");

	// 普通写入不得清除冻结标记。
	store.setLayer({ scope: "session", key: "session-1", planId: null, overrides: {} });
	assert.equal(runtime.isFrozen("session-1"), true, "冻结不可逆，普通写入不能把它清掉");
});

test("冻结：冻结后不再重算快照", () => {
	const store = fakeStore([
		{ scope: "global", key: "global", planId: "plan-a", overrides: {}, updatedAt: "" },
	]);
	const runtime = fakeRuntime(store);
	runtime.ensureSessionLayer(AGENT);
	runtime.freeze(AGENT);
	const frozenSnapshot = store.getLayer("session", "session-1").snapshot;

	store.setLayer({ scope: "global", key: "global", planId: null, overrides: {} });
	runtime.refreshSnapshot(AGENT, null, false);

	assert.deepEqual(
		store.getLayer("session", "session-1").snapshot,
		frozenSnapshot,
		"冻结后配置已定型，重算快照必须被拒绝",
	);
});

test("启动迁移：历史会话层补物化快照", () => {
	const warnings = [];
	const store = fakeStore([
		{ scope: "global", key: "global", planId: "plan-a", overrides: {}, updatedAt: "" },
		// 旧版会话层：绑定了方案但没有快照。
		{ scope: "session", key: "old-session", planId: "plan-a", cwd: "/tmp/freeze", overrides: {}, updatedAt: "" },
	]);
	const runtime = fakeRuntime(store, warnings);
	runtime.migrateSessionLayers();

	const migrated = store.getLayer("session", "old-session");
	assert.ok(migrated.snapshot !== undefined, "历史会话层必须在启动时物化");
	assert.deepEqual(migrated.snapshot.skills.enabled, ["skill-x"], "应按迁移时的上层配置展开");
});

test("启动迁移：引用的方案已删除时按空配置建档，不丢会话层", () => {
	const warnings = [];
	const store = fakeStore([
		// planId 指向不存在的方案：合并结果为「无方案」，不该让迁移失败。
		{ scope: "session", key: "orphan", planId: "plan-gone", cwd: "/tmp/freeze", overrides: {}, updatedAt: "" },
	]);
	const runtime = fakeRuntime(store, warnings);
	runtime.migrateSessionLayers();

	const migrated = store.getLayer("session", "orphan");
	assert.ok(migrated !== null, "方案缺失时仍保留会话层，不丢用户的会话记录");
	assert.ok(migrated.snapshot !== undefined, "缺失方案的层也要有快照");
	assert.deepEqual(migrated.snapshot.skills.enabled, []);
});

test("启动迁移：幂等，已有快照的层跳过", () => {
	const warnings = [];
	const store = fakeStore([
		{ scope: "session", key: "done", planId: null, overrides: {}, snapshot: {
			promptId: null, promptAppend: "kept", skills: { enabled: [], disabled: [] },
			mcp: { mode: "all", servers: [], disabled: [], disabledTools: {} }, pluginTools: { mode: "all", groups: [], disabled: [], disabledTools: {} }, agentsMd: { disabled: [] },
		}, updatedAt: "" },
	]);
	const runtime = fakeRuntime(store, warnings);
	runtime.migrateSessionLayers();

	assert.equal(
		store.getLayer("session", "done").snapshot.promptAppend,
		"kept",
		"已有快照的层应原样保留，不能被重复迁移覆盖",
	);
	assert.equal(warnings.length, 0);
});

test("启动迁移：读取失败不阻断加载", () => {
	const warnings = [];
	const store = {
		listLayers: () => { throw new Error("disk gone"); },
		getLayer: () => null,
		setLayer: () => { throw new Error("should not write"); },
		getPlan: () => undefined,
	};
	const runtime = fakeRuntime(store, warnings);
	runtime.migrateSessionLayers();

	assert.equal(warnings.length, 1, "迁移失败要记录告警");
	assert.match(warnings[0], /跳过会话层迁移/, "告警应说明迁移被跳过而不是崩溃");
});

test("session.set 契约：会话层不能由用户手工创建", () => {
	assert.throws(
		() => validateLayerSetInput({ scope: "session", key: "s1", planId: null }),
		/会话层由插件在接管会话时自动创建/,
		"layer.set 必须拒绝 session 作用域",
	);
	// 运行时内部写入放行。
	assert.doesNotThrow(() => validateLayerSetInput({ scope: "session", key: "s1", planId: null }, { allowSession: true }));
});

test("非运行会话写层：必须带快照，不能留下「有层无快照」的中间态", () => {
	const store = fakeStore([
		{ scope: "global", key: "global", planId: "plan-a", overrides: {}, updatedAt: "" },
	]);
	const runtime = fakeRuntime(store);

	const layer = runtime.setSessionLayerOffline("offline-1", "plan-a", {}, "/tmp/freeze");

	assert.ok(layer.snapshot !== undefined, "离线写层同样要物化快照，否则装配读不到、下次补绑还会按新上层重算");
	assert.deepEqual(layer.snapshot.skills.enabled, ["skill-x"]);

	// 写完之后改全局层，该会话不应漂移。
	store.setLayer({ scope: "global", key: "global", planId: null, overrides: {} });
	const agent = { id: "offline-1", session: { header: { cwd: "/tmp/freeze" } } };
	const after = runtime.effectiveWith(agent).config;
	assert.deepEqual(after.skills.enabled, ["skill-x"], "离线写入的会话也必须冻结在保存时的配置");
});

test("写盘契约：内部字段必须能穿过校验器落盘（真实校验路径）", async () => {
	// 回归：validateLayerSetInput 曾用白名单拒绝 snapshot/frozenAt，
	// 导致建档与冻结在 catch 里静默失败，层文件永远是旧格式。
	const { validateLayerSetInput } = await import("../src/store/validate.ts");
	const clean = validateLayerSetInput({
		scope: "session",
		key: "s1",
		planId: null,
		overrides: {},
		snapshot: {
			promptId: null,
			promptAppend: "",
			skills: { enabled: [], disabled: [] },
			mcp: { mode: "all", servers: [], disabled: [], disabledTools: {} },
			pluginTools: { mode: "all", groups: [], disabled: [], disabledTools: {} },
			agentsMd: { disabled: [] },
		},
		frozenAt: "2026-01-01T00:00:00.000Z",
		derived: false,
	}, { allowSession: true });

	assert.ok(clean.snapshot !== undefined, "内部写入必须保留 snapshot，否则建档等于没建");
	assert.equal(clean.frozenAt, "2026-01-01T00:00:00.000Z", "内部写入必须保留 frozenAt，否则冻结等于没冻");
	assert.equal(clean.derived, false);
});

test("写盘契约：用户侧既不能建会话层，也不能注入 snapshot", async () => {
	const { validateLayerSetInput } = await import("../src/store/validate.ts");
	assert.throws(
		() => validateLayerSetInput({ scope: "session", key: "s1", planId: null }),
		/会话层由插件在接管会话时自动创建/,
	);
	assert.throws(
		() => validateLayerSetInput({
			scope: "global", key: "global", planId: null,
			snapshot: { promptId: null, promptAppend: "", skills: { enabled: [], disabled: [] }, mcp: { mode: "all", servers: [], disabled: [], disabledTools: {} }, pluginTools: { mode: "all", groups: [], disabled: [], disabledTools: {} }, agentsMd: { disabled: [] } },
		}),
		/snapshot/,
		"用户侧不得注入派生数据",
	);
});

test("建档与冻结的全链路：真实校验器下落盘字段完整", async () => {
	const { validateLayerSetInput } = await import("../src/store/validate.ts");
	// 用真实校验器替身 store，确保测试覆盖的正是生产路径。
	const layers = new Map();
	const store = {
		getLayer: (scope, key) => layers.get(`${scope}:${key}`) ?? null,
		setLayer: (input) => {
			const clean = validateLayerSetInput(input, { allowSession: true });
			const layer = { ...clean, updatedAt: "now" };
			layers.set(`${input.scope}:${input.key}`, layer);
			return layer;
		},
		listLayers: () => [...layers.values()],
		getPlan: () => undefined,
	};
	const runtime = fakeRuntime(store);
	const agent = { id: "e2e", session: { header: { cwd: "/tmp/e2e" } } };

	runtime.ensureSessionLayer(agent);
	runtime.freeze(agent);

	const layer = store.getLayer("session", "e2e");
	assert.ok(layer.snapshot !== undefined, "建档后必须落盘快照");
	assert.ok(layer.frozenAt !== undefined, "冻结后必须落盘 frozenAt");
	assert.equal(runtime.isFrozen("e2e"), true);
});

test("历史会话补判：接管时按历史用户消息立即冻结，不等下一次发言", () => {
	const store = fakeStore([]);
	const runtime = fakeRuntime(store);
	const answered = { id: "old-session", session: { header: { cwd: "/tmp/x" }, snapshotEvents: () => [{ type: "user/message" }] } };

	assert.equal(runtime.freezeIfStarted(answered), true, "已有用户消息的历史会话必须在接管时冻结");
	assert.equal(runtime.isFrozen("old-session"), true);
	assert.ok(store.getLayer("session", "old-session").snapshot !== undefined, "冻结前必须先建档带快照");
});

test("历史会话补判：从未发过消息的会话保持可编辑", () => {
	const store = fakeStore([]);
	const runtime = fakeRuntime(store);
	const idle = { id: "fresh", session: { header: { cwd: "/tmp/x" }, snapshotEvents: () => [] } };

	assert.equal(runtime.freezeIfStarted(idle), false, "没发过消息就不该锁定");
	assert.equal(runtime.isFrozen("fresh"), false);
});

test("历史会话补判：读不到历史时按未开始处理，不误锁", () => {
	const store = fakeStore([]);
	const runtime = fakeRuntime(store);
	const broken = { id: "broken", session: { header: { cwd: "/tmp/x" } } };

	assert.equal(runtime.freezeIfStarted(broken), false, "无法判断时不能把用户未使用的会话锁死");
});

test("历史会话补判：已冻结的会话不重复处理", () => {
	const store = fakeStore([
		{ scope: "session", key: "already", planId: null, overrides: {}, frozenAt: "2026-01-01T00:00:00.000Z", updatedAt: "" },
	]);
	const runtime = fakeRuntime(store);
	const agent = { id: "already", session: { header: { cwd: "/tmp/x" }, snapshotEvents: () => [{ type: "user/message" }] } };

	assert.equal(runtime.freezeIfStarted(agent), false, "已冻结不应再报告变化");
	assert.equal(store.getLayer("session", "already").frozenAt, "2026-01-01T00:00:00.000Z", "原冻结时刻不得被覆盖");
});

test("迁移补快照时必须保留原 updatedAt，不把列表时间打平", () => {
	const warnings = [];
	const original = "2026-11-20T03:22:12.847Z";
	const store = fakeStore([
		{ scope: "global", key: "global", planId: "plan-a", overrides: {}, updatedAt: "" },
		// 历史层：绑定方案但没有快照，updatedAt 是它自己的时间。
		{ scope: "session", key: "old", planId: "plan-a", cwd: "/tmp/freeze", overrides: {}, updatedAt: original },
	]);
	const runtime = fakeRuntime(store, warnings);
	runtime.migrateSessionLayers();

	const migrated = store.getLayer("session", "old");
	assert.ok(migrated.snapshot !== undefined, "迁移应补齐快照");
	assert.equal(
		migrated.updatedAt,
		original,
		"迁移不是用户行为，不得把「配置更新于」刷成启动时刻——否则列表按时间排序会被一次性打平",
	);
});

test("冻结是真实状态变化，仍应刷新 updatedAt（不与迁移混为一谈）", () => {
	const store = fakeStore([
		{ scope: "session", key: "s1", planId: null, overrides: {}, updatedAt: "2026-11-20T00:00:00.000Z" },
	]);
	const runtime = fakeRuntime(store);
	const agent = { id: "s1", session: { header: { cwd: "/tmp/x" } } };

	assert.equal(runtime.freeze(agent), true);
	assert.notEqual(
		store.getLayer("session", "s1").updatedAt,
		"2026-11-20T00:00:00.000Z",
		"冻结改变了层内容（写入 frozenAt），时间应当刷新",
	);
});

test("快照往返：mcp 可选字段不得在转换中丢失", () => {
	// 回归：snapshotOf 与 snapshotToEffective 曾各维护一份字段拷贝，
	// mcp 有 5 个字段（mode/servers/disabled/disabledTools/knownTools），pluginTools 另有 4 个，漏一个就是静默丢数据。
	const store = fakeStore([
		{ scope: "global", key: "global", planId: "plan-a", overrides: {}, updatedAt: "" },
	]);
	const runtime = fakeRuntime(store);
	const agent = { id: "rt", session: { header: { cwd: "/tmp/freeze" } } };
	runtime.ensureSessionLayer(agent);

	const snapshot = store.getLayer("session", "rt").snapshot;
	const effective = runtime.effectiveWith(agent).config;

	assert.deepEqual(effective.skills, snapshot.skills, "技能名单往返后应一致");
	assert.deepEqual(effective.mcp, snapshot.mcp, "MCP 名单往返后应一致（含可选字段）");
	assert.deepEqual(effective.agentsMd, snapshot.agentsMd, "AGENTS.md 禁用名单往返后应一致");
	assert.equal(effective.sources.sessionLayer, true, "快照态应标记为会话层生效");
	assert.equal(effective.sources.workspaceLayer, false, "快照态不再合并工作区层");
});
