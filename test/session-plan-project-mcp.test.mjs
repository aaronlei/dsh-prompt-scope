/**
 * 复现并锁定：切换能力方案（继承 ⇄ 显式）时，项目 MCP 的启动/连接状态不能被丢弃。
 *
 * 现场操作序列：
 *   1. 新会话处于「继承工作区」；用户把方案下拉切到 laravel（草稿），
 *      此时会话层 `planId` 还是 null —— 点「连接」写进会话层的是继承语义
 *      （`started: []`、`connected: [name]`）；
 *   2. 用户点应用：`session.set` 同时写 `planId=laravel` 与整份覆盖；
 *   3. 旧实现 `preserveProjectMcp` 认为「换了方案就丢弃状态」，且不把
 *      `connected` 升级为 `started`；保存后显式方案读 `started=[]`，连接失效，
 *      用户必须再点一次「启动并连接」再保存一次才成功。
 *
 * 运行：node --test test/session-plan-project-mcp.test.mjs
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SessionRuntime } from "../src/runtime/session-runtime.ts";
import { ProjectMcpRuntime } from "../src/runtime/project-mcp-runtime.ts";
import { workspaceKey } from "../src/shared.ts";

const PLAN = {
	id: "laravel",
	name: "laravel",
	description: "",
	promptId: null,
	skills: { enabled: [], disabled: [] },
	mcp: { mode: "all", servers: [], disabled: [], disabledTools: {} },
	pluginTools: { mode: "all", groups: [], disabled: [], disabledTools: {} },
	agentsMd: { disabled: [] },
	createdAt: "",
	updatedAt: "",
};

/** 会话第一次打开时的空快照。 */
const EMPTY_SNAPSHOT = {
	promptId: null,
	promptAppend: "",
	skills: { enabled: [], disabled: [] },
	mcp: { mode: "all", servers: [], disabled: [], disabledTools: {} },
	pluginTools: { mode: "all", groups: [], disabled: [], disabledTools: {} },
	agentsMd: { disabled: [] },
};

/** 内存 store：项目 MCP 运行时与生命周期方法共用同一份层。 */
function fakeStore(initial) {
	const layers = new Map();
	for (const layer of initial) layers.set(`${layer.scope}:${layer.key}`, { ...layer });
	return {
		getLayer(scope, key) {
			const layer = layers.get(`${scope}:${key}`);
			return layer === undefined ? null : { ...layer };
		},
		setLayer(input) {
			const layer = {
				scope: input.scope,
				key: input.key,
				planId: input.planId,
				...(input.cwd !== undefined ? { cwd: input.cwd } : {}),
				overrides: input.overrides ?? {},
				...(input.snapshot !== undefined ? { snapshot: input.snapshot } : {}),
				...(input.derived !== undefined ? { derived: input.derived } : {}),
				updatedAt: "2026-01-01T00:00:00.000Z",
			};
			layers.set(`${input.scope}:${input.key}`, layer);
			return { ...layer };
		},
		getPlan: (id) => (id === PLAN.id ? PLAN : undefined),
		getSkillSettings: () => ({
			projectMcp: { enabled: true },
			skillRoots: [],
			agentsRoots: [],
			disabledSkillSources: [],
			disabledPluginToolSources: [],
			updatedAt: "",
		}),
	};
}

/** 只带生命周期方法与会话运行所需的假 this。 */
function fakeRuntime(store) {
	const runtime = {
		deps: { store, logger: { warn: () => {} } },
		bindings: new Map(),
		effectiveOverrides: new Map(),
		pending: new Map(),
		cwdOf: (agent) => agent.session.header.cwd,
		promptById: () => undefined,
		projectMcp: { freezeState: () => undefined },
	};
	for (const name of [
		"sessionLayerOf", "readLayer", "snapshotOf", "mergedFor", "mergeLayers",
		"setSessionLayer", "ensureSessionLayer", "materialize", "refreshSnapshot",
		"pinPlanForProjectMcp",
	]) {
		runtime[name] = SessionRuntime.prototype[name];
	}
	return runtime;
}

/** 建临时项目目录、.mcp.json 与两个层的公共输入。 */
function setup(t) {
	const dir = mkdtempSync(join(tmpdir(), "pscope-plan-project-mcp-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const text = JSON.stringify({ mcpServers: { srv: { command: "/bin/echo", args: ["hi"] } } });
	writeFileSync(join(dir, ".mcp.json"), text);
	const hash = createHash("sha256").update(text).digest("hex");
	const agent = { id: "session-1", session: { header: { cwd: dir } } };
	const projectMcp = (started, connected) => ({ root: dir, fileHash: hash, started, connected });
	return { dir, hash, agent, projectMcp };
}

test("项目 MCP：继承会话已连接后保存显式方案，连接要转成「启动并连接」", (t) => {
	const { dir, agent, projectMcp } = setup(t);
	const store = fakeStore([
		// 工作区层：显式方案 + 项目已启动（未连）。
		{ scope: "workspace", key: workspaceKey(dir), planId: PLAN.id, cwd: dir, overrides: { projectMcp: projectMcp(["srv"], []) }, updatedAt: "" },
		// 会话层：仍是继承方案；刚才在继承模式下点了「连接」。
		{ scope: "session", key: "session-1", planId: null, cwd: dir, overrides: { projectMcp: projectMcp([], ["srv"]) }, snapshot: EMPTY_SNAPSHOT, updatedAt: "" },
	]);
	const runtime = fakeRuntime(store);

	// 前端保存：overridesOf 以现有会话覆盖为底，因此带上继承形态的 projectMcp。
	const layer = runtime.setSessionLayer(agent, PLAN.id, { projectMcp: projectMcp([], ["srv"]) });

	assert.deepEqual(layer.overrides.projectMcp.started, ["srv"], "切成显式方案后，已连接的 server 必须同时算作已启动");
	assert.deepEqual(layer.overrides.projectMcp.connected, ["srv"], "连接状态不能丢");

	// 保存后的真实读取路径：显式方案会话应当连接并可用。
	const project = new ProjectMcpRuntime({
		store,
		logger: { warn: () => {} },
		cwdOf: () => dir,
		toolDefinitions: () => [],
		saveSessionState: () => {},
	});
	const view = project.view(agent);
	assert.equal(view.mode, "plan");
	assert.equal(view.items[0].started, true);
	assert.equal(view.items[0].shouldConnect, true);
});

test("项目 MCP：显式方案已启动连接后切回继承，保留连接覆盖、启动交还工作区", (t) => {
	const { dir, agent, projectMcp } = setup(t);
	const store = fakeStore([
		{ scope: "workspace", key: workspaceKey(dir), planId: null, cwd: dir, overrides: { projectMcp: projectMcp(["srv"], []) }, updatedAt: "" },
		{ scope: "session", key: "session-1", planId: PLAN.id, cwd: dir, overrides: { projectMcp: projectMcp(["srv"], ["srv"]) }, snapshot: EMPTY_SNAPSHOT, updatedAt: "" },
	]);
	const runtime = fakeRuntime(store);

	const layer = runtime.setSessionLayer(agent, null, { projectMcp: projectMcp(["srv"], ["srv"]) });

	assert.deepEqual(layer.overrides.projectMcp.started, [], "继承模式下启动只能由工作区层决定");
	assert.deepEqual(layer.overrides.projectMcp.connected, ["srv"], "本会话的连接覆盖要保留，否则切方案后要重新点一次");
});

test("项目 MCP：操作前固化方案，继承层的连接升级为显式方案的启动", (t) => {
	const { dir, agent, projectMcp } = setup(t);
	const store = fakeStore([
		{ scope: "session", key: "session-1", planId: null, cwd: dir, overrides: { projectMcp: projectMcp([], ["srv"]) }, snapshot: EMPTY_SNAPSHOT, updatedAt: "" },
	]);
	const runtime = fakeRuntime(store);

	assert.equal(runtime.pinPlanForProjectMcp(agent, PLAN.id), true, "面板选中显式方案后操作项目 MCP，要先把方案写入会话层");
	const layer = store.getLayer("session", "session-1");
	assert.equal(layer.planId, PLAN.id);
	assert.deepEqual(layer.overrides.projectMcp.started, ["srv"], "切到显式方案后，已连接要算作已启动");
	assert.deepEqual(layer.overrides.projectMcp.connected, ["srv"]);

	// 方案已经是目标值：不再重复写层。
	assert.equal(runtime.pinPlanForProjectMcp(agent, PLAN.id), false);
});

test("项目 MCP：面板不提交 projectMcp 时也要按目标方案归一化保留", (t) => {
	const { dir, agent, projectMcp } = setup(t);
	const store = fakeStore([
		{ scope: "session", key: "session-1", planId: null, cwd: dir, overrides: { projectMcp: projectMcp([], ["srv"]) }, snapshot: EMPTY_SNAPSHOT, updatedAt: "" },
	]);
	const runtime = fakeRuntime(store);

	const layer = runtime.setSessionLayer(agent, PLAN.id, {});

	assert.ok(layer.overrides.projectMcp !== undefined, "切换方案不能把项目 MCP 状态整份丢掉");
	assert.deepEqual(layer.overrides.projectMcp.started, ["srv"]);
	assert.deepEqual(layer.overrides.projectMcp.connected, ["srv"]);
});
