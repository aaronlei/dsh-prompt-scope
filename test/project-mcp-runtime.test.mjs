/**
 * 项目 MCP 会话运行时测试。
 *
 * 用假 Agent（ctx.plugin 只记录配置）与假 store，不启动真实 MCP 进程。
 * 覆盖：工作区启动+默认连接、继承会话只读启动、显式方案合并开关、文件 hash 失效、
 * 断开、冻结恢复与子代理继承。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ProjectMcpRuntime } from "../src/runtime/project-mcp-runtime.ts";
import { workspaceKey } from "../src/shared.ts";

/** 建临时项目目录、假层与假 Agent。 */
function setup(t, options = {}) {
	const dir = mkdtempSync(join(tmpdir(), "pscope-project-mcp-runtime-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const text = JSON.stringify({ mcpServers: { srv: { command: "/bin/echo", args: ["hi"] } } });
	writeFileSync(join(dir, ".mcp.json"), text);
	const hash = createHash("sha256").update(text).digest("hex");
	const workspace = {
		scope: "workspace",
		key: workspaceKey(dir),
		planId: null,
		cwd: dir,
		overrides: {
			...(options.workspace === false
				? {}
				: {
					projectMcp: {
						root: dir,
						fileHash: options.staleHash ?? hash,
						started: options.started === true ? ["srv"] : [],
						connected: options.connected === true ? ["srv"] : [],
					},
				}),
		},
		updatedAt: "",
	};
	const session = {
		scope: "session",
		key: "session-a",
		planId: options.plan === true ? "p1" : null,
		cwd: dir,
		overrides: {},
		updatedAt: "",
	};
	const sessions = new Map([["session-a", session]]);
	const saved = [];
	const store = {
		getSkillSettings: () => ({
			projectMcp: { enabled: options.enabled !== false },
			skillRoots: [],
			agentsRoots: [],
			disabledSkillSources: [],
			disabledPluginToolSources: [],
			updatedAt: "",
		}),
		getLayer(scope, key) {
			if (scope === "workspace" && key === workspace.key) return workspace;
			if (scope === "session") return sessions.get(key);
			return undefined;
		},
	};
	const mounted = [];
	const disposed = [];
	const agent = makeAgent("session-a", mounted, disposed);
	const child = makeAgent("session-child", mounted, disposed);
	sessions.set("session-child", {
		scope: "session",
		key: "session-child",
		planId: null,
		cwd: dir,
		overrides: {},
		updatedAt: "",
	});
	let toolDefinitions = options.toolDefinitions ?? [];
	const runtime = new ProjectMcpRuntime({
		store,
		logger: { warn: () => {} },
		cwdOf: () => dir,
		toolDefinitions: () => toolDefinitions,
		saveSessionState(target, state) {
			saved.push({ id: target.id, state });
			const layer = sessions.get(String(target.id));
			if (layer === undefined) throw new Error("no session layer");
			layer.overrides = { ...layer.overrides, ...(state === undefined ? {} : { projectMcp: state }) };
			if (state === undefined) delete layer.overrides.projectMcp;
		},
	});
	return {
		dir,
		hash,
		runtime,
		agent,
		child,
		mounted,
		disposed,
		saved,
		workspace,
		session,
		sessions,
		setToolDefinitions: (items) => {
			toolDefinitions = items;
		},
	};
}

/** 假 Agent：ctx.plugin 记录配置并返回可 dispose 的 fiber。 */
function makeAgent(id, mounted, disposed) {
	return {
		id,
		ctx: {
			plugin(_plugin, config) {
				mounted.push(config);
				return {
					dispose: async () => {
						disposed.push(config.serverName);
					},
					then: (resolve) => resolve(),
				};
			},
		},
	};
}

test("项目 MCP：发现开关关闭时只发现不连接", async (t) => {
	const { runtime, agent, mounted } = setup(t, { enabled: false, started: true, connected: true });
	const view = runtime.view(agent);
	assert.equal(view.enabled, false);
	assert.equal(view.file, join(view.root, ".mcp.json"));
	assert.equal(view.items[0].started, true);
	assert.equal(view.items[0].shouldConnect, false);
	runtime.sync(agent);
	await runtime.awaitPending(agent, 1000);
	assert.equal(mounted.length, 0);
	await assert.rejects(() => runtime.connect(agent, ["srv"]), /发现开关未打开/);
});

test("项目 MCP：工作区只启动未连接时，继承会话默认待命，可手动连接", async (t) => {
	const { runtime, agent, mounted, saved, session } = setup(t, { started: true, connected: false });
	runtime.sync(agent);
	await runtime.awaitPending(agent, 1000);
	assert.equal(mounted.length, 0, "未连接默认值时不应自动连");
	assert.equal(runtime.view(agent).items[0].started, true);
	assert.equal(runtime.view(agent).items[0].shouldConnect, false);

	await runtime.connect(agent, ["srv"]);
	assert.equal(mounted.length, 1);
	assert.equal(runtime.view(agent).items[0].status, "connected");
	assert.deepEqual(saved.at(-1).state, {
		root: session.cwd,
		fileHash: runtime.view(agent).fileHash,
		started: [],
		connected: ["srv"],
	});
});

test("项目 MCP：工作区启动并连接时，继承会话自动连接", async (t) => {
	const { runtime, agent, mounted, session } = setup(t, { started: true, connected: true });
	runtime.sync(agent);
	await runtime.awaitPending(agent, 1000);
	assert.equal(mounted.length, 1);
	assert.equal(runtime.view(agent).items[0].status, "connected");
});

test("项目 MCP：工作区未启动时，继承会话不能连接", async (t) => {
	const { runtime, agent, mounted } = setup(t, { started: false, connected: false });
	runtime.sync(agent);
	await runtime.awaitPending(agent, 1000);
	assert.equal(mounted.length, 0);
	await assert.rejects(() => runtime.connect(agent, ["srv"]), /未在工作区启动/);
});

test("项目 MCP：显式方案会话使用一个启动+连接开关", async (t) => {
	const { runtime, agent, mounted, saved } = setup(t, { plan: true });
	const view = runtime.view(agent);
	assert.equal(view.mode, "plan");
	assert.equal(view.items[0].started, false);

	await runtime.connect(agent, ["srv"]);
	assert.equal(mounted.length, 1);
	assert.deepEqual(saved.at(-1).state.started, ["srv"]);
	assert.deepEqual(saved.at(-1).state.connected, ["srv"]);
	assert.equal(runtime.view(agent).items[0].started, true);

	await runtime.disconnect(agent, ["srv"]);
	assert.deepEqual(saved.at(-1).state.started, []);
	assert.deepEqual(saved.at(-1).state.connected, []);
	assert.equal(runtime.view(agent).items[0].started, false);
});

test("项目 MCP：文件内容变化后旧状态失效，需要重新启动", async (t) => {
	const { runtime, agent, mounted } = setup(t, {
		started: true,
		connected: true,
		staleHash: "0".repeat(64),
	});
	const view = runtime.view(agent);
	assert.equal(view.stale, true);
	assert.equal(view.items[0].started, false);
	runtime.sync(agent);
	await runtime.awaitPending(agent, 1000);
	assert.equal(mounted.length, 0);
	await assert.rejects(() => runtime.connect(agent, ["srv"]), /未在工作区启动/);
});

test("项目 MCP：与宿主同名 server 标记冲突，不连接", async (t) => {
	const { runtime, agent, mounted } = setup(t, {
		started: true,
		connected: true,
		toolDefinitions: [{ name: "mcp__srv__host_tool" }],
	});
	assert.equal(runtime.view(agent).items[0].status, "conflict");
	runtime.sync(agent);
	await runtime.awaitPending(agent, 1000);
	assert.equal(mounted.length, 0);
});

test("项目 MCP：disconnect 释放 fiber 并回到待命", async (t) => {
	const { runtime, agent, mounted, disposed } = setup(t, { started: true, connected: true });
	runtime.sync(agent);
	await runtime.awaitPending(agent, 1000);
	assert.equal(runtime.view(agent).items[0].status, "connected");
	await runtime.disconnect(agent, ["srv"]);
	assert.equal(runtime.view(agent).items[0].status, "pending");
	assert.equal(mounted.length, 1);
	assert.deepEqual(disposed, ["srv"]);
});

test("项目 MCP：继承会话断开后写入本会话覆盖，不被工作区默认重新连上", async (t) => {
	const { runtime, agent, mounted } = setup(t, { started: true, connected: true });
	runtime.sync(agent);
	await runtime.awaitPending(agent, 1000);
	await runtime.disconnect(agent, ["srv"]);
	assert.equal(mounted.length, 1);
	assert.equal(runtime.view(agent).items[0].shouldConnect, false);
	runtime.sync(agent);
	await runtime.awaitPending(agent, 1000);
	assert.equal(mounted.length, 1, "会话覆盖应压过工作区默认连接");
});

test("项目 MCP：冻结时保存解析后的连接状态，restore 按它恢复", async (t) => {
	const { runtime, agent, mounted, session } = setup(t, { started: true, connected: true });
	runtime.sync(agent);
	await runtime.awaitPending(agent, 1000);
	const state = runtime.freezeState(agent);
	assert.deepEqual(state, {
		root: runtime.view(agent).root,
		fileHash: runtime.view(agent).fileHash,
		started: [],
		connected: ["srv"],
	});
	// SessionRuntime.freeze 会把 freezeState 的结果写回会话层。
	session.overrides.projectMcp = state;

	await runtime.disposeAgent(agent);
	assert.deepEqual(runtime.mountedNames(agent), []);
	runtime.restore(agent);
	await runtime.awaitPending(agent, 1000);
	assert.equal(mounted.length, 2, "dispose 后 restore 重新挂载一次");
	assert.equal(runtime.view(agent).items[0].status, "connected");
});

test("项目 MCP：冻结的显式方案会话保存启动名单", async (t) => {
	const { runtime, agent } = setup(t, { plan: true });
	await runtime.connect(agent, ["srv"]);
	const state = runtime.freezeState(agent);
	assert.deepEqual(state.started, ["srv"]);
	assert.deepEqual(state.connected, ["srv"]);
});

test("项目 MCP：子代理继承父会话已挂载的项目 MCP", async (t) => {
	const { runtime, agent, child, mounted } = setup(t, { started: true, connected: true });
	runtime.sync(agent);
	await runtime.awaitPending(agent, 1000);
	runtime.inherit(agent, child);
	await runtime.awaitPending(child, 1000);
	assert.equal(mounted.length, 2, "父会话挂载一次 + 子代理继承一次");
	assert.equal(runtime.view(child).items[0].status, "connected");
});

test("项目 MCP：父未挂载时子代理不继承", async (t) => {
	const { runtime, agent, child, mounted } = setup(t, { started: true, connected: false });
	runtime.inherit(agent, child);
	await runtime.awaitPending(child, 1000);
	assert.equal(mounted.length, 0);
	assert.equal(runtime.view(child).items[0].status, "pending");
});

test("项目 MCP：connect 拒绝未知 server", async (t) => {
	const { runtime, agent, mounted } = setup(t, { started: true, connected: false });
	await assert.rejects(() => runtime.connect(agent, ["nope"]), /项目里没有 server/);
	assert.equal(mounted.length, 0);
});

test("项目 MCP：工作区预演只读发现，不返回启动/连接态", (t) => {
	const { runtime, dir } = setup(t, { started: true, connected: true });
	const view = runtime.viewForCwd(dir);
	assert.equal(view.items[0].status, "pending");
	assert.equal(view.items[0].started, false);
	assert.equal(view.items[0].connected, false);
});

test("项目 MCP：按草稿方案预览——已绑定方案的会话切回继承时回到「未启动」", async (t) => {
	const { runtime, agent, session } = setup(t, { plan: true });
	const current = runtime.view(agent);
	session.overrides.projectMcp = {
		root: current.root,
		fileHash: current.fileHash,
		started: ["srv"],
		connected: ["srv"],
	};
	runtime.sync(agent);
	await runtime.awaitPending(agent, 1000);
	assert.equal(runtime.view(agent).items[0].status, "connected");

	// 面板切回继承（尚未保存）：工作区没启动，所以应当是未启动、不连接。
	const preview = runtime.view(agent, null);
	assert.equal(preview.mode, "inherited");
	assert.equal(preview.items[0].started, false);
	assert.equal(preview.items[0].shouldConnect, false);
	assert.equal(preview.items[0].connected, false, "预览要按保存后的结果算，不能拿真实挂载冒充");
	assert.equal(preview.items[0].status, "pending");
});

test("项目 MCP：按草稿方案预览——继承下已连接的 server 在显式方案里算已启动", async (t) => {
	const { runtime, agent, session } = setup(t, { started: true, connected: false });
	const current = runtime.view(agent);
	session.overrides.projectMcp = {
		root: current.root,
		fileHash: current.fileHash,
		started: [],
		connected: ["srv"],
	};
	await runtime.connect(agent, ["srv"]);

	const preview = runtime.view(agent, "p1");
	assert.equal(preview.mode, "plan");
	assert.equal(preview.items[0].started, true, "已连接的 server 在「启动并连接」里必须算已启动");
	assert.equal(preview.items[0].shouldConnect, true);
});
