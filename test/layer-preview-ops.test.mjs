/**
 * 作用域层预演 op 契约测试（无活跃 Agent）。
 *
 * 覆盖 `preview.prompt({scope})`、`catalog.agents({cwd})` 与 `preview.instructions({cwd})`：
 *   - 层不存在（新建草稿）时按空层 + 上层合并，返回 `unsaved:true`；
 *   - 草稿覆盖参与预演，但不写层文件；
 *   - 工作区层可由 `cwd` 推导 key（sha1 前 16 位）；
 *   - 无会话时 `cwd` 缺省用中性根 `$DSH_HOME`，不能把 dsh web 的启动目录当项目根；
 *   - 参数校验与 `not-active` 错误码。
 *
 * 用 duck-typed runtime/store 桩件，不装载 Cordis 宿主。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { resolveDshHome } from "@deepseek-ai/dsh-home-paths";
import { registerRuntimeOps } from "../src/runtime/ops.ts";
import { OpError } from "../src/http.ts";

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

/** 与 `src/shared.ts` 的 workspaceKey 一致：sha1(cwd) 前 16 位。 */
function workspaceKeyOf(cwd) {
	return createHash("sha1").update(cwd, "utf8").digest("hex").slice(0, 16);
}

/** 人设档案：独立段（3050）有正文，三处人设保持宿主默认。 */
const PROMPT = {
	id: "p1",
	name: "预演档案",
	description: "",
	body: "# 预演 {{cwd}}",
	mode: "append",
	tags: [],
	placement: {
		prefix: { action: "keep", body: "" },
		profile: { enabled: true, body: "# 预演 {{cwd}}" },
		suffix: { action: "keep", body: "" },
	},
	createdAt: "2026-01-01T00:00:00.000Z",
	updatedAt: "2026-01-01T00:00:00.000Z",
};

/**
 * 存储桩件：只读层与档案；任何写操作都记为失败，用于断言「预览不写配置」。
 */
function fakeStore(layers = []) {
	const writes = [];
	return {
		writes,
		listLayers: () => layers,
		getLayer: (scope, key) => layers.find((layer) => layer.scope === scope && layer.key === key),
		getPrompt: (id) => (id === PROMPT.id ? PROMPT : undefined),
		getPlan: () => undefined,
		listPrompts: () => [PROMPT],
		setLayer: () => {
			writes.push("setLayer");
			throw new Error("预览不应写层");
		},
	};
}

/** 运行时桩件：记录无会话预演收到的 cwd 与禁用名单。 */
function fakeRuntime() {
	const calls = [];
	const runtime = {
		calls,
		agentsFileItemsForCwd: async (cwd, disabled) => {
			calls.push(["agentsFileItemsForCwd", cwd, disabled]);
			return [{ displayPath: "AGENTS.md", absolutePath: `${cwd}/AGENTS.md`, enabled: true, step: 3, source: "project" }];
		},
		previewInstructionsForCwd: async (cwd, disabled) => {
			calls.push(["previewInstructionsForCwd", cwd, disabled]);
			return {
				messages: [{ label: "host", text: `<system-reminder>\n${cwd}\n</system-reminder>` }],
				files: [{ displayPath: "AGENTS.md", content: "# rule", step: 3 }],
				chars: 24,
				tokens: 6,
			};
		},
		previewInstructions: async (agent, disabled) => {
			calls.push(["previewInstructions", String(agent.id), disabled]);
			return { messages: [], files: [], chars: 0, tokens: 0 };
		},
		liveAgentOf: (id) => (id === "live" ? { id: "live", session: { header: { cwd: "/tmp/live" } } } : undefined),
	};
	return runtime;
}

/** 建 op 注册表并返回调用器。 */
function setupOps(runtime = fakeRuntime(), store = fakeStore()) {
	const handlers = new Map();
	const registry = {
		register(op, handler) {
			handlers.set(op, handler);
		},
		get: (op) => handlers.get(op),
		list: () => [...handlers.keys()].sort(),
	};
	registerRuntimeOps(registry, { runtime, config: BASE_CONFIG, store, dataDir: "/tmp/pscope" });
	return (op, args = {}) => handlers.get(op)(args);
}

test("preview.prompt(scope): 未保存层按上层合并，返回 layer 模式与 unsaved", async () => {
	const global = { scope: "global", key: "global", planId: null, promptId: "p1", overrides: {}, updatedAt: "" };
	const call = setupOps(fakeRuntime(), fakeStore([global]));
	const result = await call("preview.prompt", { scope: "workspace", cwd: "/tmp/work" });

	assert.equal(result.mode, "layer");
	assert.equal(result.unsaved, true, "层文件不存在时必须标记 unsaved");
	assert.equal(result.effective?.promptId, "p1", "跟随态要给出继承后的合并结果（人设档案直接绑定在层上）");
	assert.equal(result.sections.length, 1, "层预演只投射本插件贡献的段");
	assert.equal(result.sections[0].name, "prompt-scope:profile");
	assert.equal(result.sections[0].order, 3050, "order 是真实段顺序值，不是数组下标");
	assert.equal(result.sections[0].readonly, false);
	assert.match(result.rendered, /\/tmp\/work/u, "{{cwd}} 必须按传入的 cwd 渲染");
	assert.ok(result.tokens > 0, "层预演要给出 token 估算");
	assert.equal(typeof result.note, "string");
});

test("preview.prompt(scope): 草稿覆盖参与预演，但不写层", async () => {
	const workspace = {
		scope: "workspace",
		key: workspaceKeyOf("/tmp/work"),
		planId: null,
		cwd: "/tmp/work",
		overrides: { skills: { mode: "only", enabled: ["saved"], disabled: [] } },
		updatedAt: "",
	};
	const store = fakeStore([workspace]);
	const call = setupOps(fakeRuntime(), store);
	const result = await call("preview.prompt", {
		scope: "workspace",
		cwd: "/tmp/work",
		draft: { skills: { mode: "only", enabled: ["draft"], disabled: [] } },
	});

	assert.equal(result.unsaved, undefined, "已保存层不应标记 unsaved");
	assert.deepEqual(result.effective.skills.enabled, ["draft"], "草稿整块替换已保存的覆盖");
	assert.deepEqual(store.writes, [], "预览不得写层");
});

test("preview.prompt(scope): 草稿人设档案参与预演，但不写层", async () => {
	const workspace = {
		scope: "workspace",
		key: workspaceKeyOf("/tmp/work"),
		planId: null,
		cwd: "/tmp/work",
		promptId: "p1",
		overrides: {},
		updatedAt: "",
	};
	const store = fakeStore([workspace]);
	const call = setupOps(fakeRuntime(), store);

	const cleared = await call("preview.prompt", {
		scope: "workspace",
		cwd: "/tmp/work",
		draftPromptId: null,
	});
	assert.equal(cleared.effective?.promptId, null, "草稿选择跟随上层时应按草稿重算人设档案");
	assert.equal(cleared.sections.length, 0, "草稿未选任何档案时不应渲染本插件段");

	const chosen = await call("preview.prompt", {
		scope: "workspace",
		cwd: "/tmp/work",
		draftPromptId: "p1",
	});
	assert.equal(chosen.effective?.promptId, "p1", "草稿选择档案时应按它预演");
	assert.ok(chosen.sections.length > 0, "草稿选中的档案应进入预演段落");
	assert.deepEqual(store.writes, [], "预览不得写层");
});

test("preview.prompt(scope): 工作区 key 可由 cwd 推导，缺 key 与 cwd 报 bad-request", async () => {
	const cwd = "/tmp/derived";
	const workspace = {
		scope: "workspace",
		key: workspaceKeyOf(cwd),
		planId: null,
		cwd,
		promptId: "p1",
		overrides: {},
		updatedAt: "",
	};
	const call = setupOps(fakeRuntime(), fakeStore([workspace]));
	const derived = await call("preview.prompt", { scope: "workspace", cwd });
	assert.equal(derived.effective?.promptId, "p1", "按 cwd 推导的 key 必须命中该层");

	await assert.rejects(
		() => call("preview.prompt", { scope: "workspace" }),
		(error) => error instanceof OpError && error.code === "bad-request",
		"工作区层预览既没有 key 也没有 cwd 时应拒绝",
	);
	await assert.rejects(
		() => call("preview.prompt", { scope: "session", cwd }),
		(error) => error instanceof OpError && error.code === "bad-request",
		"scope 只支持 global / workspace",
	);
});

test("catalog.agents(cwd): 无会话按 cwd 解析，缺省用中性根", async () => {
	const runtime = fakeRuntime();
	const call = setupOps(runtime, fakeStore());
	const scoped = await call("catalog.agents", { cwd: "/tmp/work", disabled: ["AGENTS.md"] });
	assert.equal(scoped.items.length, 1);
	assert.deepEqual(runtime.calls.at(-1), ["agentsFileItemsForCwd", "/tmp/work", ["AGENTS.md"]], "cwd 与禁用名单要原样传给运行时");

	const neutral = await call("catalog.agents", {});
	assert.deepEqual(neutral.items.length, 1);
	assert.equal(runtime.calls.at(-1)[1], resolveDshHome(), "无 cwd 时必须用中性根，不能落到进程 cwd");

	await assert.rejects(
		() => call("catalog.agents", { sessionId: "gone" }),
		(error) => error instanceof OpError && error.code === "not-active",
	);
});

test("preview.instructions(cwd): 无会话按 cwd 解析，缺省用中性根", async () => {
	const runtime = fakeRuntime();
	const call = setupOps(runtime, fakeStore());
	const scoped = await call("preview.instructions", { cwd: "/tmp/work", disabled: ["AGENTS.md"] });
	assert.equal(scoped.files[0].displayPath, "AGENTS.md");
	assert.deepEqual(runtime.calls.at(-1), ["previewInstructionsForCwd", "/tmp/work", ["AGENTS.md"]]);
	assert.ok(scoped.chars > 0 && scoped.tokens > 0, "指令预览要给出字数与 token");

	const neutral = await call("preview.instructions", {});
	assert.equal(runtime.calls.at(-1)[1], resolveDshHome(), "无 cwd 时必须用中性根");

	const live = await call("preview.instructions", { sessionId: "live" });
	assert.equal(live.files.length, 0);
	assert.deepEqual(runtime.calls.at(-1), ["previewInstructions", "live", undefined], "有会话时按会话生效配置推算");

	await assert.rejects(
		() => call("preview.instructions", { sessionId: "gone" }),
		(error) => error instanceof OpError && error.code === "not-active",
	);
});
