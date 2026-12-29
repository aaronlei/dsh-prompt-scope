/**
 * 项目 MCP 会话运行时测试。
 *
 * 用假 Agent（ctx.plugin 只记录配置）与假 store，不启动真实 MCP 进程。
 * 启动/连接状态都由测试直接写会话层（等同 `session.set` 保存）再调 `sync()` 对账：
 * 运行时自己从不写层。覆盖：工作区启动+默认连接、继承会话只读启动、显式方案合并开关、
 * 文件 hash 失效、保存关闭后的卸载、冻结恢复、重试与子代理继承。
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
	const previewState = { attempts: 0, disposed: 0 };
	let releaseGate;
	const gate = new Promise((resolve) => {
		releaseGate = resolve;
	});
	let failMount = options.failMount === true;
	const agent = makeAgent("session-a", mounted, disposed, () => (options.gated === true ? gate : undefined), () => failMount);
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
		ctx: options.ctx ?? fakePreviewCtx(previewState),
		store,
		logger: { warn: () => {} },
		cwdOf: () => dir,
		toolDefinitions: () => toolDefinitions,
	});
	return {
		dir,
		hash,
		runtime,
		agent,
		child,
		mounted,
		disposed,
		workspace,
		session,
		sessions,
		previewState,
		releaseGate,
		setFailMount: (value) => {
			failMount = value;
		},
		setToolDefinitions: (items) => {
			toolDefinitions = items;
		},
	};
}

/**
 * 预览用的插件 ctx 桩件：`createScope` 用 `ctx.use()` 创建作用域 fiber，
 * 随后只用到返回 fiber 的 `ctx.extend()` / `dispose()`；预览里的临时挂载
 * 一律记为一次尝试并失败。
 */
function fakePreviewCtx(state) {
	return {
		use() {
			return {
				ctx: {
					extend: () => ({
						plugin() {
							state.attempts += 1;
							throw new Error("preview mount failed");
						},
					}),
				},
				dispose: async () => {
					state.disposed += 1;
				},
			};
		},
	};
}

/**
 * 假 Agent：ctx.plugin 记录配置并返回可 dispose 的 fiber。
 *
 * `gateOf` 返回 Promise 时挂载会等它放行（模拟慢连接）；`failOf` 为真时挂载失败。
 */
function makeAgent(id, mounted, disposed, gateOf = () => undefined, failOf = () => false) {
	return {
		id,
		ctx: {
			plugin(_plugin, config) {
				mounted.push(config);
				return {
					dispose: async () => {
						disposed.push(config.serverName);
					},
					then: (resolve, reject) => {
						const gate = gateOf();
						(gate === undefined ? Promise.resolve() : gate).then(
							() => (failOf() ? reject(new Error("boom")) : resolve()),
							reject,
						);
					},
				};
			},
		},
	};
}

/** 把会话层的项目 MCP 状态写成「已保存」的样子（等同 session.set 落盘）。 */
function saveSessionState(session, view, started, connected) {
	session.overrides.projectMcp = { root: view.root, fileHash: view.fileHash, started, connected };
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
});

test("项目 MCP：工作区只启动未连接时，继承会话默认待命；保存连接后挂载", async (t) => {
	const { runtime, agent, mounted, session } = setup(t, { started: true, connected: false });
	runtime.sync(agent);
	await runtime.awaitPending(agent, 1000);
	assert.equal(mounted.length, 0, "未连接默认值时不应自动连");
	assert.equal(runtime.view(agent).items[0].started, true);
	assert.equal(runtime.view(agent).items[0].shouldConnect, false);

	// 保存会话配置（写会话层）后对账：本会话的连接覆盖让 srv 挂上。
	saveSessionState(session, runtime.view(agent), [], ["srv"]);
	runtime.sync(agent);
	await runtime.awaitPending(agent, 1000);
	assert.equal(mounted.length, 1);
	assert.equal(runtime.view(agent).items[0].status, "connected");
});

test("项目 MCP：工作区启动并连接时，继承会话自动连接", async (t) => {
	const { runtime, agent, mounted, session } = setup(t, { started: true, connected: true });
	runtime.sync(agent);
	await runtime.awaitPending(agent, 1000);
	assert.equal(mounted.length, 1);
	assert.equal(runtime.view(agent).items[0].status, "connected");
});

test("项目 MCP：工作区未启动时，继承会话保存了连接也不会挂载", async (t) => {
	const { runtime, agent, mounted, session } = setup(t, { started: false, connected: false });
	saveSessionState(session, runtime.view(agent), [], ["srv"]);
	runtime.sync(agent);
	await runtime.awaitPending(agent, 1000);
	assert.equal(mounted.length, 0);
	assert.equal(runtime.view(agent).items[0].shouldConnect, false);
});

test("项目 MCP：显式方案会话使用一个启动+连接开关", async (t) => {
	const { runtime, agent, mounted, session } = setup(t, { plan: true });
	const view = runtime.view(agent);
	assert.equal(view.mode, "plan");
	assert.equal(view.items[0].started, false);

	// 保存「启动并连接」：会话层同时写 started + connected，对账后挂载。
	saveSessionState(session, view, ["srv"], ["srv"]);
	runtime.sync(agent);
	await runtime.awaitPending(agent, 1000);
	assert.equal(mounted.length, 1);
	assert.equal(runtime.view(agent).items[0].started, true);
	assert.equal(runtime.view(agent).items[0].status, "connected");

	// 保存关闭：两项一起清空，对账后卸载。
	saveSessionState(session, view, [], []);
	runtime.sync(agent);
	await runtime.awaitPending(agent, 1000);
	assert.equal(runtime.view(agent).items[0].started, false);
	assert.deepEqual(runtime.mountedNames(agent), []);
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

test("项目 MCP：保存关闭后释放 fiber 并回到待命", async (t) => {
	const { runtime, agent, mounted, disposed, session } = setup(t, { started: true, connected: true });
	runtime.sync(agent);
	await runtime.awaitPending(agent, 1000);
	assert.equal(runtime.view(agent).items[0].status, "connected");
	saveSessionState(session, runtime.view(agent), [], []);
	runtime.sync(agent);
	await runtime.awaitPending(agent, 1000);
	assert.equal(runtime.view(agent).items[0].status, "pending");
	assert.equal(mounted.length, 1);
	assert.deepEqual(disposed, ["srv"]);
});

test("项目 MCP：继承会话保存断开后，不被工作区默认重新连上", async (t) => {
	const { runtime, agent, mounted, session } = setup(t, { started: true, connected: true });
	runtime.sync(agent);
	await runtime.awaitPending(agent, 1000);
	saveSessionState(session, runtime.view(agent), [], []);
	runtime.sync(agent);
	await runtime.awaitPending(agent, 1000);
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
	const { runtime, agent, session } = setup(t, { plan: true });
	saveSessionState(session, runtime.view(agent), ["srv"], ["srv"]);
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

test("项目 MCP：会话层里的未知 server 名不会被挂载", async (t) => {
	const { runtime, agent, mounted, session } = setup(t, { started: true, connected: false });
	saveSessionState(session, runtime.view(agent), [], ["nope"]);
	runtime.sync(agent);
	await runtime.awaitPending(agent, 1000);
	assert.equal(mounted.length, 0);
});

test("项目 MCP：对账任务串行执行，前一次未结束时再保存不会被丢弃", async (t) => {
	const { runtime, agent, mounted, disposed, session, releaseGate } = setup(t, {
		started: true,
		connected: false,
		gated: true,
	});
	// 第一次保存：开始挂载但被 gate 卡住。
	saveSessionState(session, runtime.view(agent), [], ["srv"]);
	runtime.sync(agent);
	// 第二次保存（关闭）：前一次对账还没结束，这次不能被丢掉。
	saveSessionState(session, runtime.view(agent), [], []);
	runtime.sync(agent);
	releaseGate();
	await runtime.awaitPending(agent, 1000);
	assert.deepEqual(runtime.mountedNames(agent), [], "第二次保存的关闭必须落地");
	assert.deepEqual(disposed, ["srv"]);
	assert.equal(mounted.length, 1);
});

test("项目 MCP：重试只清失败记录并重新对账，不写任何层", async (t) => {
	const { runtime, agent, mounted, session, setFailMount } = setup(t, {
		started: true,
		connected: true,
		failMount: true,
	});
	runtime.sync(agent);
	await runtime.awaitPending(agent, 1000);
	assert.equal(runtime.view(agent).items[0].status, "failed");
	assert.deepEqual(session.overrides, {}, "连接失败不写层");

	// 普通对账跳过失败项：不会反复执行坏命令。
	runtime.sync(agent);
	await runtime.awaitPending(agent, 1000);
	assert.equal(mounted.length, 1, "失败项不会自动重试");

	setFailMount(false);
	await runtime.retry(agent, ["srv"]);
	assert.equal(runtime.view(agent).items[0].status, "connected");
	assert.equal(mounted.length, 2);
	assert.deepEqual(session.overrides, {}, "重试不改配置");
});

test("项目 MCP：预览不真的断开已挂载项，只把它们从结果里排除", async (t) => {
	const { runtime, agent, mounted } = setup(t, { started: true, connected: true });
	runtime.sync(agent);
	await runtime.awaitPending(agent, 1000);
	assert.equal(runtime.view(agent).items[0].status, "connected");

	const preview = await runtime.withPreviewServers(agent, [], async (hidden) => hidden);
	assert.deepEqual(preview.hidden, ["srv"], "草稿关掉但已挂载的项要排除");
	assert.deepEqual(preview.result, ["srv"]);
	assert.deepEqual(preview.connected, []);
	assert.equal(mounted.length, 1, "预览不得真的断开");
	assert.equal(runtime.view(agent).items[0].status, "connected");
});

test("项目 MCP：不是草稿预览或已冻结时按真实装配，不排除也不连接", async (t) => {
	const { runtime, agent, session } = setup(t, { started: true, connected: true });
	const seen = [];
	const plain = await runtime.withPreviewServers(agent, undefined, async (hidden) => {
		seen.push(hidden);
		return "plain";
	});
	assert.equal(plain.result, "plain");
	assert.deepEqual(plain.hidden, []);
	assert.deepEqual(seen, [[]], "未提供草稿开关时不排除任何段");

	session.frozenAt = "2026-01-01T00:00:00.000Z";
	const frozenSeen = [];
	await runtime.withPreviewServers(agent, ["srv"], async (hidden) => {
		frozenSeen.push(hidden);
		return "frozen";
	});
	assert.deepEqual(frozenSeen, [[]], "冻结会话没有「保存后」，按真实装配预览");
});

test("项目 MCP：预览临时连接失败不阻断装配，作用域会被回收", async (t) => {
	const { runtime, agent, previewState } = setup(t, { started: true, connected: false });
	const preview = await runtime.withPreviewServers(agent, ["srv"], async (hidden) => ({ hidden }));
	assert.deepEqual(preview.result.hidden, [], "没有已挂载项可排除");
	assert.equal(previewState.attempts, 1, "草稿打开且未挂载的项要尝试临时连接");
	assert.equal(preview.failed.length, 1);
	assert.equal(preview.failed[0].name, "srv");
	assert.equal(previewState.disposed, 1, "预览作用域必须回收");
	assert.equal(runtime.isProjectServer(agent, "srv"), false, "预览结束后不再算项目 server");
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
	saveSessionState(session, current, [], ["srv"]);
	runtime.sync(agent);
	await runtime.awaitPending(agent, 1000);
	assert.equal(runtime.view(agent).items[0].status, "connected");

	const preview = runtime.view(agent, "p1");
	assert.equal(preview.mode, "plan");
	assert.equal(preview.items[0].started, true, "已连接的 server 在「启动并连接」里必须算已启动");
	assert.equal(preview.items[0].shouldConnect, true);
});
