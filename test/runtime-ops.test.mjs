/**
 * 运行时 op 契约测试：活性与接管是两个维度，分别由宿主注册表与插件绑定回答。
 *
 * 覆盖：
 *   1. `overview` / `session.agents` 的列表来自宿主存活集合，并逐项标注 `bound`；
 *   2. `session.state` 的三种合法组合（不活 / 存活未接管 / 存活且接管）；
 *   3. `preview.prompt` 用 `not-active` 与 `not-bound` 区分「不在跑」和「在跑但没挂上」。
 *
 * 用 duck-typed runtime 桩件，不装载 Cordis 宿主：这些 op 的外部契约就是它们读取的形状。
 *
 * 运行：node --test test/runtime-ops.test.mjs（或 pnpm test）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { registerRuntimeOps } from "../src/runtime/ops.ts";
import { OpError, createOpRegistry } from "../src/http.ts";
import { SessionRuntime } from "../src/runtime/session-runtime.ts";

const BASE_CONFIG = {
	storageDir: "",
	promptMode: "append",
	exposeTools: false,
	maxBackups: 5,
	locked: false,
	ignoreAgentsMd: true,
	sessionCacheMax: 200,
	disabledSkillSources: [],
	pendingSelectionTtlMs: 120_000,
	extraSkillRoots: [],
	extraAgentsRoots: [],
};

/** 一个 Agent 的替身：只需要 id 与 session.header，够 cwdOf/session 层用。 */
function fakeAgent(sessionId) {
	return {
		id: sessionId,
		session: { header: { cwd: `/tmp/${sessionId}` } },
	};
}

/**
 * 造一个 runtime 桩件。
 *
 * @param agents - 存活 Agent 列表（宿主注册表口径）。
 * @param boundIds - 其中已被接管的会话 id。
 * @param staleBoundIds - 已登记绑定但已不在存活集合里的会话 id，模拟宿主先删
 *   注册表、`agent/disposed` 尚未送达的窗口。
 * @param frozenIds - 已冻结（用户已发过消息）的会话 id。
 */
function fakeRuntime(agents, boundIds, staleBoundIds = [], frozenIds = []) {
	const bound = new Set(boundIds);
	const frozen = new Set(frozenIds);
	const calls = [];
	const presence = { known: true, ids: new Set(agents.map((agent) => agent.id)) };
	const runtime = {
		calls,
		presence,
		sessionPresence: async () => runtime.presence,
		invalidateSessionPresence: () => {},
		liveAgents: () => agents,
		liveAgentOf: (sessionId) => agents.find((agent) => agent.id === sessionId),
		isBound: (agent) => bound.has(agent.id),
		isFrozen: (sessionId) => frozen.has(sessionId),
		boundSessionIds: () => [...bound, ...staleBoundIds],
		setSessionLayer: (agent, planId, promptId, overrides) => {
			calls.push(["setSessionLayer", agent.id, planId, promptId, overrides]);
			return { scope: "session", key: agent.id, planId, promptId, overrides, updatedAt: "" };
		},
		refreshSnapshot: (agent, planId, derived) => {
			calls.push(["refreshSnapshot", agent.id, planId, derived]);
		},
		refreshSession: (sessionId) => {
			calls.push(["refreshSession", sessionId]);
		},
		notifyClientSkillCatalog: (sessionId, planId) => {
			calls.push(["notifyClientSkillCatalog", sessionId, planId]);
		},
		effective: (agent) => ({
			cwd: agent.session.header.cwd,
			prompt: undefined,
			config: { promptId: null, sources: { planId: null, sessionLayer: true } },
		}),
		cwdOf: (agent) => agent.session.header.cwd,
		projectMcp: {
			view(agent, planId) {
				calls.push(["projectMcp.view", agent.id, planId]);
				return {
					enabled: true,
					mode: planId === null || planId === undefined ? "inherited" : "plan",
					cwd: agent.session.header.cwd,
					pending: false,
					stale: false,
					items: [],
				};
			},
			async retry(agent, names) {
				calls.push(["projectMcp.retry", agent.id, names]);
			},
			async awaitPending(agent) {
				calls.push(["projectMcp.awaitPending", agent.id]);
			},
		},
	};
	return runtime;
}

/** 空存储；本组 op 只读 layers。 */
const EMPTY_STORE = {
	listLayers: () => [],
	getLayer: () => undefined,
	listPrompts: () => [],
	getPrompt: () => undefined,
	getPlan: () => undefined,
};

/** 建 op 注册表并收集 handler。 */
function setupOps(runtime, store = EMPTY_STORE, config = BASE_CONFIG) {
	const handlers = new Map();
	const registry = {
		register(op, handler) {
			handlers.set(op, handler);
		},
		get: (op) => handlers.get(op),
		list: () => [...handlers.keys()].sort(),
	};
	registerRuntimeOps(registry, {
		runtime,
		config,
		store,
		dataDir: "/tmp/pscope",
	});
	return (op, args = {}) => handlers.get(op)(args);
}

test("overview: agents 取自宿主存活集合，bound 为其中已接管数量", async () => {
	const agentA = fakeAgent("session-a");
	const agentB = fakeAgent("session-b");
	const call = setupOps(fakeRuntime([agentA, agentB], ["session-a"]));

	const result = await call("overview");
	assert.equal(result.agents.length, 2, "存活会话应按宿主注册表返回两条");
	assert.equal(result.bound, 1, "bound 应等于已接管数量");
	assert.deepEqual(
		result.agents.map((agent) => [agent.sessionId, agent.bound]),
		[["session-a", true], ["session-b", false]],
		"每个存活会话都要标注自己是否已被接管",
	);
});

test("overview: bound 与存活集合求交，已结束会话的残留绑定不计入", async () => {
	// 宿主先删注册表再派发 agent/disposed：此刻 bindings 里还有 session-a，
	// 但它已不在存活集合。直接数 bindings 会让「已接管」短暂超过「运行中」。
	const call = setupOps(fakeRuntime([fakeAgent("session-b")], [], ["session-a"]));
	const result = await call("overview");
	assert.equal(result.agents.length, 1, "只剩 session-b 存活");
	assert.equal(result.bound, 0, "残留绑定不得计入 bound，否则会超过运行中会话数");
});

test("overview: 找不到会话的会话层标记 orphaned，并返回对账状态", async () => {
	const orphan = { scope: "session", key: "session-gone", planId: null, overrides: {}, snapshot: {}, updatedAt: "" };
	const live = { scope: "session", key: "session-a", planId: null, overrides: {}, snapshot: {}, updatedAt: "" };
	const store = { ...EMPTY_STORE, listLayers: () => [orphan, live] };
	const call = setupOps(fakeRuntime([fakeAgent("session-a")], []), store);
	const result = await call("overview");
	assert.equal(result.reconcile, "ok");
	assert.deepEqual(result.orphaned, ["session-gone"], "只有找不到对应会话的层才是孤儿");
	assert.equal(result.layers.find((layer) => layer.key === "session-gone")?.orphaned, true);
	assert.equal(result.layers.find((layer) => layer.key === "session-a")?.orphaned, undefined);
});

test("overview: 无法读取会话清单时不做孤儿判定", async () => {
	const runtime = fakeRuntime([], []);
	runtime.presence = { known: false, ids: new Set() };
	const store = { ...EMPTY_STORE, listLayers: () => [{ scope: "session", key: "session-x", planId: null, overrides: {}, updatedAt: "" }] };
	const result = await setupOps(runtime, store)("overview");
	assert.equal(result.reconcile, "unknown");
	assert.deepEqual(result.orphaned, [], "清单不可用时宁可漏判，不能误标");
	assert.equal(result.layers[0].orphaned, undefined);
});

/** 只提供 session.prune 需要的 store 桩件。 */
function layerStore(layers) {
	const cleaned = [];
	return {
		cleaned,
		listLayers: () => layers,
		getLayer: (scope, key) => layers.find((layer) => layer.scope === scope && layer.key === key),
		moveLayerToTrash: (scope, key) => {
			const index = layers.findIndex((layer) => layer.scope === scope && layer.key === key);
			if (index === -1) return false;
			layers.splice(index, 1);
			cleaned.push(key);
			return true;
		},
	};
}

test("session.prune: 只清理无主会话层，仍在或正在运行的会话拒绝", async () => {
	const layers = [
		{ scope: "session", key: "session-gone", planId: null, overrides: {}, updatedAt: "" },
		{ scope: "session", key: "session-restored", planId: null, overrides: {}, updatedAt: "" },
		{ scope: "session", key: "session-live", planId: null, overrides: {}, updatedAt: "" },
	];
	const runtime = fakeRuntime([fakeAgent("session-live")], ["session-live"]);
	runtime.presence = { known: true, ids: new Set(["session-live", "session-restored"]) };
	const store = layerStore(layers);
	const result = await setupOps(runtime, store)("session.prune", {
		sessionIds: ["session-gone", "session-restored", "session-live", "session-missing"],
	});
	assert.deepEqual(result.cleaned, ["session-gone"], "只有确认无主的层可以清理");
	assert.deepEqual(store.cleaned, ["session-gone"]);
	const reasons = Object.fromEntries(result.skipped.map((entry) => [entry.sessionId, entry.reason]));
	assert.equal(reasons["session-restored"], "exists");
	assert.equal(reasons["session-live"], "running");
	assert.equal(reasons["session-missing"], "missing");
});

test("session.prune: 清单不可用或只读时拒绝清理", async () => {
	const layers = [{ scope: "session", key: "session-gone", planId: null, overrides: {}, updatedAt: "" }];
	const runtime = fakeRuntime([], []);
	runtime.presence = { known: false, ids: new Set() };
	await assert.rejects(
		() => setupOps(runtime, layerStore(layers))("session.prune", { sessionIds: ["session-gone"] }),
		(error) => error instanceof OpError && error.code === "unavailable",
		"无法确认会话清单时不得清理",
	);
	const locked = { ...BASE_CONFIG, locked: true };
	await assert.rejects(
		() => setupOps(fakeRuntime([], []), layerStore(layers), locked)("session.prune", { sessionIds: ["session-gone"] }),
		(error) => error instanceof OpError && error.code === "locked",
	);
});

test("session.agents: 逐项给出 bound，未接管也照常列出", () => {
	const call = setupOps(fakeRuntime([fakeAgent("session-a"), fakeAgent("session-b")], []));
	const result = call("session.agents");
	assert.equal(result.items.length, 2, "未接管的存活会话不能被过滤掉");
	assert.ok(result.items.every((item) => item.bound === false), "全部为未接管时 bound 应为 false");
});

test("session.state: 不存活时 active=false、bound=false，只给 layers", () => {
	const call = setupOps(fakeRuntime([], []));
	const result = call("session.state", { sessionId: "session-x" });
	assert.equal(result.active, false);
	assert.equal(result.bound, false);
	assert.equal(result.effective, undefined, "没有存活 Agent 时不应给出合并结果");
});

test("session.state: 存活未接管时 active=true、bound=false，仍给出 effective", () => {
	const call = setupOps(fakeRuntime([fakeAgent("session-a")], []));
	const result = call("session.state", { sessionId: "session-a" });
	assert.equal(result.active, true);
	assert.equal(result.bound, false);
	assert.equal(result.effective?.sources.sessionLayer, true, "未接管也要能读到已保存的层配置");
});

test("session.state: 存活且接管时两个维度都为 true", () => {
	const call = setupOps(fakeRuntime([fakeAgent("session-a")], ["session-a"]));
	const result = call("session.state", { sessionId: "session-a" });
	assert.equal(result.active, true);
	assert.equal(result.bound, true);
});

test("preview.prompt: 不在跑返回 not-active，在跑但未接管返回 not-bound", async () => {
	const call = setupOps(fakeRuntime([fakeAgent("session-a")], []));

	await assert.rejects(
		() => call("preview.prompt", { sessionId: "session-x" }),
		(error) => error instanceof OpError && error.code === "not-active",
		"没有存活 Agent 时应报 not-active",
	);
	await assert.rejects(
		() => call("preview.prompt", { sessionId: "session-a" }),
		(error) => error instanceof OpError && error.code === "not-bound",
		"存活但未接管时应报 not-bound，不能用「未运行」混淆",
	);
});

test("catalog.*: 会话不在运行时报 not-active", async () => {
	const call = setupOps(fakeRuntime([], []));
	for (const op of ["catalog.skills", "catalog.mcp", "catalog.agents"]) {
		await assert.rejects(
			() => call(op, { sessionId: "session-x" }),
			(error) => error instanceof OpError && error.code === "not-active",
			`${op} 应对不在运行的会话报 not-active`,
		);
	}
});

test("preview.prompt: 草稿预览参数必须搭配 sessionId", async () => {
	const call = setupOps(fakeRuntime([fakeAgent("session-a")], ["session-a"]));
	await assert.rejects(
		() => call("preview.prompt", { promptId: "p1", draft: { skills: { enabled: [], disabled: [] } } }),
		(error) => error instanceof OpError && error.code === "bad-request",
		"没有 sessionId 时草稿预览应返回 bad-request",
	);
});

test("session.set: 冻结后拒绝修改，提示新建会话", async () => {
	const call = setupOps(fakeRuntime([fakeAgent("session-a")], ["session-a"], [], ["session-a"]));
	await assert.rejects(
		() => call("session.set", { sessionId: "session-a", planId: null }),
		(error) => error instanceof OpError && error.code === "locked",
		"已开始对话的会话不得再修改配置",
	);
});

test("session.set: 冻结前允许修改，且写后重算快照", async () => {
	const runtime = fakeRuntime([fakeAgent("session-a")], ["session-a"]);
	const call = setupOps(runtime);
	const result = await call("session.set", { sessionId: "session-a", planId: null });
	assert.ok(result.layer !== undefined, "冻结前应正常写入");
	const order = runtime.calls.map((entry) => entry[0]);
	assert.ok(
		order.indexOf("refreshSnapshot") > order.indexOf("setSessionLayer"),
		"写层之后必须重算快照，否则装配仍读旧值、用户的操作等于没生效",
	);
});

test("session.set: 独立保存人设档案并校验档案存在", async () => {
	const runtime = fakeRuntime([fakeAgent("session-a")], ["session-a"]);
	const known = { "prompt-a": { id: "prompt-a", name: "A" } };
	const call = setupOps(runtime, { ...EMPTY_STORE, getPrompt: (id) => known[id] });

	await call("session.set", { sessionId: "session-a", planId: null, promptId: "prompt-a" });
	const written = runtime.calls.find((entry) => entry[0] === "setSessionLayer");
	assert.deepEqual(
		written.slice(0, 4),
		["setSessionLayer", "session-a", null, "prompt-a"],
		"人设档案与能力方案分别传给会话层写入",
	);

	await assert.rejects(
		() => call("session.set", { sessionId: "session-a", promptId: "missing" }),
		(error) => error instanceof OpError && error.code === "not-found",
		"选择不存在的人设档案必须拒绝",
	);
});

test("session.prepare: 可预选能力方案与人设档案", () => {
	const runtime = fakeRuntime([], []);
	runtime.prepareSelection = (input) => ({ ...input, createdAt: "" });
	const call = setupOps(runtime, {
		...EMPTY_STORE,
		getPlan: (id) => (id === "laravel" ? { id, promptId: null } : undefined),
		getPrompt: (id) => (id === "prompt-a" ? { id: "prompt-a" } : undefined),
	});

	const { item } = call("session.prepare", { cwd: "/tmp/new", planId: "laravel", promptId: "prompt-a" });
	assert.equal(item.planId, "laravel");
	assert.equal(item.promptId, "prompt-a");

	assert.throws(
		() => call("session.prepare", { cwd: "/tmp/new", promptId: "missing" }),
		(error) => error instanceof OpError && error.code === "not-found",
		"预选不存在的人设档案必须拒绝",
	);
});

test("mcp.discovery: 带草稿方案时按该模式预览（null＝继承），不写层", () => {
	const runtime = fakeRuntime([fakeAgent("session-a")], ["session-a"]);
	const call = setupOps(runtime);

	const inherited = call("mcp.discovery", { sessionId: "session-a", planId: null });
	assert.deepEqual(runtime.calls.at(-1), ["projectMcp.view", "session-a", null]);
	assert.equal(inherited.discovery.mode, "inherited");

	const plan = call("mcp.discovery", { sessionId: "session-a", planId: "laravel" });
	assert.deepEqual(runtime.calls.at(-1), ["projectMcp.view", "session-a", "laravel"]);
	assert.equal(plan.discovery.mode, "plan");

	// 不带 planId：按已保存方案（旧客户端）。
	call("mcp.discovery", { sessionId: "session-a" });
	assert.deepEqual(runtime.calls.at(-1), ["projectMcp.view", "session-a", undefined]);
});

test("session.set: 项目 MCP 状态随覆盖一起写入，并等对账结束再返回", async () => {
	const runtime = fakeRuntime([fakeAgent("session-a")], ["session-a"]);
	const call = setupOps(runtime, { ...EMPTY_STORE, getPlan: (id) => ({ id }) });
	const projectMcp = { root: "/tmp/session-a", fileHash: "a".repeat(64), started: ["srv"], connected: ["srv"] };
	await call("session.set", { sessionId: "session-a", planId: "laravel", overrides: { projectMcp } });

	const written = runtime.calls.find((entry) => entry[0] === "setSessionLayer");
	assert.deepEqual(written[4].projectMcp, projectMcp, "面板保存的开关状态必须原样写进会话层");
	const order = runtime.calls.map((entry) => entry[0]);
	assert.ok(
		order.indexOf("refreshSession") < order.indexOf("projectMcp.awaitPending"),
		"保存先触发对账，再等它结束：面板刷新看到的是连接结果而不是「进行中」",
	);
});

test("session.reset: 冻结后拒绝恢复默认", () => {
	const call = setupOps(fakeRuntime([], [], [], ["session-a"]));
	assert.throws(
		() => call("session.reset", { sessionId: "session-a" }),
		(error) => error instanceof OpError && error.code === "locked",
		"允许重置等于允许绕过冻结",
	);
});

test("session.state: 冻结与会话活性无关，不存活时也返回 frozen", () => {
	const call = setupOps(fakeRuntime([], [], [], ["session-done"]));
	const result = call("session.state", { sessionId: "session-done" });
	assert.equal(result.active, false);
	assert.equal(result.frozen, true, "会话已结束，但冻结状态必须保留");
});

/**
 * 给 runtime 桩件补上 catalog.mcp 需要的表面：context / 排除名单 / 工具名 / 生效配置。
 *
 * 这些方法只服务于 `mcpCatalog`，加在这个用例里而不是全局桩件上，避免其它 op 测试
 * 被无关字段干扰。
 */
function stubMcpRuntime({ names, excluded = [], mcp, pluginTools = { mode: "all", groups: [], disabled: [], disabledTools: {} }, sections = [] }) {
	const runtime = fakeRuntime([fakeAgent("session-mcp")], ["session-mcp"]);
	runtime.disabledPluginToolSources = () => excluded;
	runtime.mcpToolNames = () => names;
	runtime.mcpToolDefinitions = () => names.map((name) => ({ name }));
	runtime.isPtcSession = () => false;
	runtime.isServerEnabled = (effective, server) => !effective.mcp.disabled.includes(server);
	// `catalog.mcp` 现在按「有无 Agent」分流项目 server 与宿主 MCP；桩件沿用旧判定即可。
	runtime.isServerEnabledForAgent = (_agent, effective, server) => runtime.isServerEnabled(effective, server);
	runtime.isToolEnabledForAgent = (_agent, effective, publicName, excluded) => (
		SessionRuntime.isToolEnabled(effective, publicName, excluded)
	);
	runtime.effective = (agent) => ({
		cwd: agent.session.header.cwd,
		prompt: undefined,
		config: {
			promptId: null,
			promptAppend: "",
			skills: { enabled: [], disabled: [] },
			mcp,
			pluginTools,
			agentsMd: { disabled: [] },
			sources: { planId: null, sessionLayer: true, workspaceLayer: false, globalLayer: false },
		},
	});
	runtime.context = () => ({
		tools: { getAll: () => names.map((name) => ({ name })) },
		systemPrompt: { assemble: async () => ({ sections }) },
	});
	return runtime;
}

test("catalog.mcp: 非 mcp__ 工具自动按首段聚成伪 server，停用态随配置", async () => {
	const names = ["mcp__github__list_issues", "mcp_connector_tool_search", "mcp_connector_status", "read_file"];
	const runtime = stubMcpRuntime({
		names,
		mcp: { mode: "all", servers: [], disabled: [], disabledTools: {} },
		pluginTools: {
			mode: "all",
			groups: [],
			disabled: ["mcp_connector"],
			disabledTools: { mcp_connector: ["mcp_connector_status"] },
		},
		sections: [{ name: "mcp:github" }],
	});
	const result = await setupOps(runtime)("catalog.mcp", { sessionId: "session-mcp" });

	const plugin = result.servers.find((server) => server.name === "plugin:mcp_connector");
	assert.ok(plugin !== undefined, "插件工具应自动出现，无需登记");
	assert.equal(plugin.kind, "plugin");
	assert.equal(plugin.group, "mcp_connector");
	assert.deepEqual(plugin.tools.map((tool) => tool.name), ["mcp_connector_status", "mcp_connector_tool_search"]);
	assert.equal(plugin.enabled, false, "server 级停用应反映到目录");
	assert.equal(plugin.tools.every((tool) => tool.enabled === false), true, "server 停用时其下工具也视为停用");

	const read = result.servers.find((server) => server.name === "plugin:read_file");
	assert.deepEqual(read.tools.map((tool) => tool.name), ["read_file"], "两段名自成一组，不与其它工具混排");
	assert.equal(read.enabled, true);

	const github = result.servers.find((server) => server.name === "github");
	assert.equal(github.kind, undefined, "真实 MCP server 不携带插件字段");
	assert.deepEqual(github.tools.map((tool) => tool.publicName), ["mcp__github__list_issues"]);
	assert.equal(github.tools[0].enabled, true);
});

test("catalog.mcp: 管理页返回已排除组并标为停用，会话面板不返回", async () => {
	const names = ["mcp_connector_tool_search", "read_file"];
	const runtime = stubMcpRuntime({
		names,
		excluded: ["mcp_connector"],
		mcp: { mode: "all", servers: [], disabled: [], disabledTools: {} },
	});

	const admin = await setupOps(runtime)("catalog.mcp", {});
	const excludedGroup = admin.servers.find((server) => server.name === "plugin:mcp_connector");
	assert.ok(excludedGroup !== undefined, "管理页要能看到已排除的组，否则无法取消排除");
	assert.equal(excludedGroup.enabled, false);
	assert.equal(excludedGroup.tools.every((tool) => tool.enabled === false), true);

	const session = await setupOps(runtime)("catalog.mcp", { sessionId: "session-mcp" });
	assert.equal(session.servers.some((server) => server.name === "plugin:mcp_connector"), false, "已排除的组不进入会话目录");
	assert.equal(session.servers.some((server) => server.name === "plugin:read_file"), true);
});

test("catalog.mcp: 会话视图带上按 Agent 注册的工具，并报告是否 PTC 根", async () => {
	const runtime = stubMcpRuntime({
		names: ["read_file"],
		mcp: { mode: "all", servers: [], disabled: [], disabledTools: {} },
	});
	// 会话视图（父 scope ∪ agent scope）比 deny 名单用的父视图多出按 Agent 注册的工具。
	runtime.mcpToolDefinitions = () => [{ name: "read_file" }, { name: "team_task_create" }];
	runtime.isPtcSession = () => true;

	const session = await setupOps(runtime)("catalog.mcp", { sessionId: "session-mcp" });
	assert.equal(session.ptc, true, "PTC 根要告诉面板，好提示「其余工具在程序里调用」");
	assert.equal(session.servers.some((server) => server.name === "plugin:team_task"), true, "只在 agent scope 注册的工具也要进目录");
	assert.equal((await setupOps(runtime)("catalog.mcp")).ptc, false, "管理页没有会话，不报 PTC");
});

test("catalog.plugin-tools: 独立 op 返回来源与工具说明", async () => {
	const runtime = {
		context: () => ({
			tools: {
				getAll: () => [
					{ name: "mcp_connector_tool_search", description: "搜索已连接服务的工具" },
					{ name: "mcp__github__list_issues", description: "MCP 工具不应出现在这里" },
				],
			},
		}),
		disabledPluginToolSources: () => [],
		allToolDefinitions: async () => [
			{ name: "mcp_connector_tool_search", description: "搜索已连接服务的工具" },
			{ name: "mcp__github__list_issues", description: "MCP 工具不应出现在这里" },
		],
	};
	const result = await setupOps(runtime)("catalog.plugin-tools");
	const item = result.items.find((source) => source.groups.some((group) => group.group === "mcp_connector"));
	assert.ok(item !== undefined, "插件工具应出现在独立 op 的返回里");
	assert.deepEqual(item.groups[0].tools, [{ name: "mcp_connector_tool_search", description: "搜索已连接服务的工具" }]);
	assert.equal(
		result.items.some((source) => source.groups.some((group) => group.tools.some((tool) => tool.name.startsWith("mcp__")))),
		false,
		"MCP 工具不得混入插件工具页",
	);
});

test("catalog.plugin-tools: 取全集（全局 + 各预设），不按会话收窄", async () => {
	const runtime = {
		context: () => ({ tools: { getAll: () => [{ name: "read_file", description: "全局视图" }] } }),
		disabledPluginToolSources: () => [],
		// 全集：全局 + 各预设；核心工具只在预设层。
		allToolDefinitions: async () => [
			{ name: "read_file", description: "全局视图" },
			{ name: "list_mcp_resources", description: "预设层" },
		],
	};
	const groupsOf = (result) => result.items.flatMap((item) => item.groups.map((group) => group.group));

	const all = await setupOps(runtime)("catalog.plugin-tools");
	assert.deepEqual(groupsOf(all).sort(), ["list_mcp", "read_file"], "管理页、能力方案与会话面板共用全集");
});

test("op 注册: 运行时 op 名全部符合真实注册表的命名约束", () => {
	// `setupOps` 用的是不校验名字的桩件；真实 `createOpRegistry()` 只接受
	// `/^[a-z][a-z0-9]*(?:\.[a-z][a-z0-9-]*)*$/`，驼峰会在插件加载期直接抛错。
	const registry = createOpRegistry();
	assert.doesNotThrow(
		() => registerRuntimeOps(registry, {
			runtime: fakeRuntime([], []),
			config: BASE_CONFIG,
			store: EMPTY_STORE,
			dataDir: "/tmp/pscope",
		}),
		"新增 op 名含大写或非法字符会在 DSH 启动时打不开管理界面",
	);
	assert.ok(registry.list().includes("catalog.plugin-tools"));
});

test("op 注册: 项目 MCP 只暴露只读发现与不改配置的重试", () => {
	const registry = createOpRegistry();
	registerRuntimeOps(registry, {
		runtime: fakeRuntime([], []),
		config: BASE_CONFIG,
		store: EMPTY_STORE,
		dataDir: "/tmp/pscope",
	});
	const ops = registry.list();
	assert.ok(ops.includes("mcp.discovery") && ops.includes("mcp.discovery.retry"));
	assert.ok(!ops.includes("mcp.discovery.connect"), "连接必须随 session.set 保存，不能单独写层");
	assert.ok(!ops.includes("mcp.discovery.disconnect"), "断开必须随 session.set 保存，不能单独写层");
});

test("mcp.discovery.retry: 冻结会话返回 locked，不触碰运行时连接", async () => {
	const runtime = fakeRuntime([fakeAgent("session-a")], [], [], ["session-a"]);
	const call = setupOps(runtime);
	await assert.rejects(
		() => call("mcp.discovery.retry", { sessionId: "session-a", names: ["srv"] }),
		(error) => error instanceof OpError && error.code === "locked",
		"会话开始后应拒绝",
	);
	assert.equal(
		runtime.calls.some(([name]) => String(name).startsWith("projectMcp.")),
		false,
		"被冻结守卫拒绝时不得再调用运行时",
	);
});

test("mcp.discovery.retry: 未冻结会话只重试，不写层", async () => {
	const runtime = fakeRuntime([fakeAgent("session-a")], []);
	const call = setupOps(runtime);
	const result = await call("mcp.discovery.retry", { sessionId: "session-a", names: ["srv"] });
	assert.equal(result.discovery.mode, "inherited");
	assert.deepEqual(runtime.calls, [
		["projectMcp.retry", "session-a", ["srv"]],
		["projectMcp.view", "session-a", undefined],
	]);
	await assert.rejects(
		() => call("mcp.discovery.retry", { sessionId: "session-a", names: [] }),
		(error) => error instanceof OpError && error.code === "bad-request",
		"空名单没有可重试的对象",
	);
});
