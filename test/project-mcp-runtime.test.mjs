/**
 * 项目 MCP 会话运行时测试：发现视图、显式连接、自动连接、断开与信任撤销。
 *
 * 用假 Agent（ctx.plugin 只记录配置）与假 store，不启动真实 MCP 进程。
 *
 * 运行：node --test test/project-mcp-runtime.test.mjs（或 pnpm test）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ProjectMcpRuntime } from "../src/runtime/project-mcp-runtime.ts";

/** 建临时项目目录并写 .mcp.json；返回路径、hash 与运行时。 */
function setup(t, options = {}) {
	const dir = mkdtempSync(join(tmpdir(), "pscope-project-mcp-runtime-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const file = join(dir, ".mcp.json");
	const text = JSON.stringify({ mcpServers: { srv: { command: "/bin/echo", args: ["hi"] } } });
	writeFileSync(file, text);
	const hash = createHash("sha256").update(text).digest("hex");
	const mounted = [];
	const saved = [];
	// 信任记录默认按当前文件 hash 生成；`trustHash` 可覆盖为不匹配的值。
	let settings = {
		enabled: options.enabled === true,
		trusted: options.trust === true
			? [{ root: dir, fileHash: options.trustHash ?? hash, servers: ["srv"] }]
			: [],
	};
	let toolDefinitions = options.toolDefinitions ?? [];
	const store = {
		getSkillSettings: () => ({ projectMcp: settings, skillRoots: [], agentsRoots: [], disabledSkillSources: [], disabledPluginToolSources: [], updatedAt: "" }),
		saveSkillSettings: (input) => {
			saved.push(input);
			if (input.projectMcp?.trusted !== undefined) settings = { ...settings, trusted: input.projectMcp.trusted };
			if (input.projectMcp?.enabled !== undefined) settings = { ...settings, enabled: input.projectMcp.enabled };
			return { projectMcp: settings };
		},
	};
	const disposed = [];
	const agent = {
		id: "session-a",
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
	const runtime = new ProjectMcpRuntime({
		store,
		logger: { warn: () => {} },
		cwdOf: () => dir,
		toolDefinitions: () => toolDefinitions,
	});
	// 让测试可以在挂载后注入新的工具视图。
	const setToolDefinitions = (definitions) => {
		toolDefinitions = definitions;
	};
	return { dir, file, hash, runtime, agent, mounted, saved, disposed, setToolDefinitions };
}

test("project-mcp-runtime: 开关关闭时只发现不连接", (t) => {
	const { runtime, agent, mounted } = setup(t);
	const view = runtime.view(agent);
	assert.equal(view.enabled, false);
	assert.equal(view.file, join(view.root, ".mcp.json"));
	assert.equal(view.items[0].status, "pending");
	assert.equal(view.items[0].trusted, false);
	assert.equal(mounted.length, 0);
});

test("project-mcp-runtime: 显式 connect 挂载并写入信任", async (t) => {
	const { runtime, agent, mounted, saved, hash } = setup(t);
	await runtime.connect(agent, ["srv"]);
	assert.equal(mounted.length, 1, "应只挂载一次");
	assert.equal(mounted[0].serverName, "srv");
	const view = runtime.view(agent);
	assert.equal(view.items[0].status, "connected");
	assert.equal(view.trusted, true);
	assert.equal(saved.length, 1, "应写入一次信任记录");
	const trusted = saved[0].projectMcp.trusted;
	assert.equal(trusted[0].fileHash, hash);
	assert.deepEqual(trusted[0].servers, ["srv"]);
});

test("project-mcp-runtime: 自动连接只连接已信任且 hash 匹配的 server", async (t) => {
	const { runtime, agent, mounted } = setup(t, { enabled: true, trust: true });
	runtime.autoConnect(agent);
	await runtime.awaitPending(agent, 1000);
	assert.equal(mounted.length, 1);
	assert.equal(runtime.view(agent).items[0].status, "connected");
});

test("project-mcp-runtime: 文件变化后自动连接不触发（旧 hash 失效）", async (t) => {
	const { runtime, agent, mounted } = setup(t, { enabled: true, trust: true, trustHash: "0".repeat(64) });
	runtime.autoConnect(agent);
	await runtime.awaitPending(agent, 1000);
	assert.equal(mounted.length, 0);
	assert.equal(runtime.view(agent).trusted, false);
});

test("project-mcp-runtime: disconnect 释放 fiber 并从视图移除", async (t) => {
	const { runtime, agent, mounted, disposed } = setup(t);
	await runtime.connect(agent, ["srv"]);
	assert.equal(runtime.view(agent).items[0].status, "connected");
	await runtime.disconnect(agent, ["srv"]);
	assert.equal(runtime.view(agent).items[0].status, "pending");
	assert.equal(mounted.length, 1);
	assert.deepEqual(disposed, ["srv"]);
});

test("project-mcp-runtime: forgetProject 移除该项目的信任", async (t) => {
	const { runtime, agent, saved } = setup(t, { enabled: true, trust: true });
	runtime.forgetProject(agent);
	assert.equal(saved.length, 1);
	assert.deepEqual(saved[0].projectMcp.trusted, []);
});

test("project-mcp-runtime: 与宿主同名 server 标记冲突，不自动连接", async (t) => {
	const { runtime, agent, mounted } = setup(t, {
		enabled: true,
		trust: true,
		toolDefinitions: [{ name: "mcp__srv__host_tool" }],
	});
	const view = runtime.view(agent);
	assert.equal(view.items[0].status, "conflict");
	runtime.autoConnect(agent);
	await runtime.awaitPending(agent, 200);
	assert.equal(mounted.length, 0, "冲突项不应挂载");
});

test("project-mcp-runtime: 子代理继承父会话已挂载的项目 MCP", async (t) => {
	const { runtime, agent, mounted, setToolDefinitions } = setup(t);
	await runtime.connect(agent, ["srv"]);
	const child = {
		id: "session-child",
		ctx: {
			plugin(_plugin, config) {
				mounted.push(config);
				return { dispose: async () => {}, then: (resolve) => resolve() };
			},
		},
	};
	// 子代理的 scope 是父的兄弟：工具视图里没有父挂载的同名工具。
	setToolDefinitions([]);
	runtime.inherit(agent, child);
	await runtime.awaitPending(child, 1000);
	assert.equal(mounted.length, 2, "父会话挂载一次 + 子代理继承一次");
	const view = runtime.view(child);
	assert.equal(view.items[0].status, "connected", "子代理视图应显示继承的 server");
	assert.equal(view.items[0].trusted, true, "子代理沿用父会话的项目信任态");
});

test("project-mcp-runtime: 父未挂载时子代理不继承", async (t) => {
	const { runtime, agent, mounted } = setup(t);
	const child = {
		id: "session-child",
		ctx: {
			plugin(_plugin, config) {
				mounted.push(config);
				return { dispose: async () => {}, then: (resolve) => resolve() };
			},
		},
	};
	runtime.inherit(agent, child);
	await runtime.awaitPending(child, 200);
	assert.equal(mounted.length, 0);
	assert.equal(runtime.view(child).items[0].status, "pending");
});
