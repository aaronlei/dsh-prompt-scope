/**
 * 草稿预览的三段定制位回归测试。
 *
 * 现象：会话面板切到一个未保存的能力方案（绑定了「人设结尾＝自定义」的提示词档案），
 * 点「预览提示词」时 `deployment:persona-suffix`（#10200）字数 0，草稿正文没出现。
 *
 * 原因：段「是否注册」是作用域内的注册状态，由 `syncSegments()` 按生效配置决定；
 * `withDraftConfig()` 只改了配置读取，没重算注册状态，于是草稿里新启用的段不在装配
 * 结果里，只剩宿主自带的空段。修复后装配前后各同步一次注册状态。
 *
 * 用 duck-typed `this` 直接调 `SessionRuntime.prototype` 上的方法，不装载 Cordis 宿主。
 *
 * 运行：node --test test/draft-preview-sections.test.mjs（或 pnpm test）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { SessionRuntime } from "../src/runtime/session-runtime.ts";

const AGENT = {
	id: "s1",
	session: { header: { cwd: "/tmp/draft-preview" } },
};

/** 一段「人设结尾＝自定义」的提示词档案。 */
const PROMPT = {
	id: "prompt-1",
	name: "中文思维链",
	description: "",
	placement: {
		prefix: { action: "keep", body: "" },
		profile: { enabled: false, body: "" },
		suffix: { action: "custom", body: "使用汉语（中文）思考" },
	},
	body: "",
	mode: "append",
	tags: [],
	createdAt: "",
	updatedAt: "",
};

const PLAN = {
	id: "dsh-plug",
	name: "dsh-plug",
	description: "",
	promptId: null,
	skills: { enabled: [], disabled: [] },
	mcp: { servers: [], disabled: [], disabledTools: {} },
	createdAt: "",
	updatedAt: "",
};

/** 会话层：已保存配置没有绑定方案（草稿才绑）。 */
const SESSION_LAYER = {
	scope: "session",
	key: AGENT.id,
	planId: null,
	cwd: AGENT.session.header.cwd,
	overrides: {},
	updatedAt: "",
};

/**
 * 造一个足以驱动 `withDraftConfig` / `effective` / `renderSegments` 的假 this。
 *
 * @param syncCalls - 收集 `syncSections` 调用序号，用于断言同步时机。
 */
function fakeRuntime(syncCalls) {
	const store = {
		getLayer: (scope, key) => (scope === "session" && key === AGENT.id ? SESSION_LAYER : undefined),
		getPlan: (id) => (id === PLAN.id ? PLAN : undefined),
		getPrompt: (id) => (id === PROMPT.id ? PROMPT : undefined),
	};
	const runtime = {
		deps: { store, logger: { warn: () => {} } },
		effectiveOverrides: new Map(),
		bindings: new Map([[AGENT, { syncSections: () => syncCalls.push("sync") }]]),
		cwdOf: (agent) => agent.session.header.cwd,
		promptById: (id) => store.getPrompt(id),
	};
	// 把需要互相调用的原型方法挂到同一个对象上，让 `this` 一致。
	runtime.readLayer = SessionRuntime.prototype.readLayer;
	runtime.effectiveWith = SessionRuntime.prototype.effectiveWith;
	runtime.effective = SessionRuntime.prototype.effective;
	runtime.renderSegments = SessionRuntime.prototype.renderSegments;
	runtime.templateVars = SessionRuntime.prototype.templateVars;
	return runtime;
}

test("草稿预览：装配前按草稿重算段注册，装配后恢复已保存配置", async () => {
	const syncCalls = [];
	const runtime = fakeRuntime(syncCalls);
	let insideSuffix;
	const result = await SessionRuntime.prototype.withDraftConfig.call(
		runtime,
		AGENT,
		PLAN.id,
		PROMPT.id,
		{},
		async () => {
			// 草稿期：段正文必须已经能被读到，且注册状态已按草稿同步过一次。
			insideSuffix = runtime.renderSegments(AGENT).suffix;
			assert.equal(syncCalls.length, 1, "装配前必须同步一次段注册，否则草稿新启用的段不在装配结果里");
			return "ok";
		},
	);
	assert.equal(result, "ok");
	assert.equal(insideSuffix, "使用汉语（中文）思考", "草稿应把 suffix(10200) 渲染成自定义正文");
	// 预览结束：回到已保存配置，段重新变为「不动」。
	assert.equal(syncCalls.length, 2, "预览结束必须再同步一次，恢复已保存配置的注册状态");
	assert.equal(runtime.renderSegments(AGENT).suffix, undefined, "恢复后 suffix 不应残留草稿正文");
	assert.equal(runtime.effective(AGENT).prompt, undefined, "恢复后不应残留草稿的提示词档案");
});

test("草稿预览：装配抛错也要恢复段注册", async () => {
	const syncCalls = [];
	const runtime = fakeRuntime(syncCalls);
	await assert.rejects(
		SessionRuntime.prototype.withDraftConfig.call(runtime, AGENT, PLAN.id, PROMPT.id, {}, async () => {
			throw new Error("assemble failed");
		}),
		/assemble failed/,
	);
	assert.equal(syncCalls.length, 2, "异常路径同样要执行恢复同步");
	assert.equal(runtime.renderSegments(AGENT).suffix, undefined);
});

test("模板变量：model/provider 取会话当前模型，缺失时回退 options", () => {
	const runtime = fakeRuntime([]);
	const selected = {
		...AGENT,
		options: { provider: "fallback-provider", model: "fallback-model" },
		model: { current: () => ({ provider: "current-provider", model: "current-model" }) },
	};
	const vars = runtime.templateVars(selected, "/tmp/draft-preview");
	assert.equal(vars.model, "current-model");
	assert.equal(vars.provider, "current-provider");

	const fallback = {
		...AGENT,
		options: { provider: "fallback-provider", model: "fallback-model" },
		model: { current: () => undefined },
	};
	const fallbackVars = runtime.templateVars(fallback, "/tmp/draft-preview");
	assert.equal(fallbackVars.model, "fallback-model");
	assert.equal(fallbackVars.provider, "fallback-provider");
});

test("人设开头自定义：{{model}}/{{provider}} 按当前会话模型渲染", () => {
	const prompt = {
		...PROMPT,
		id: "prompt-prefix",
		placement: {
			prefix: { action: "custom", body: "You are a coding agent powered by the {{model}} ({{provider}}) model." },
			profile: { enabled: false, body: "" },
			suffix: { action: "keep", body: "" },
		},
	};
	const plan = { ...PLAN, id: "plan-prefix" };
	const layer = { ...SESSION_LAYER, planId: plan.id, promptId: prompt.id };
	const store = {
		getLayer: (scope, key) => (scope === "session" && key === AGENT.id ? layer : undefined),
		getPlan: (id) => (id === plan.id ? plan : undefined),
		getPrompt: (id) => (id === prompt.id ? prompt : undefined),
	};
	const runtime = {
		deps: { store, logger: { warn: () => {} } },
		effectiveOverrides: new Map(),
		bindings: new Map(),
		cwdOf: (agent) => agent.session.header.cwd,
		promptById: (id) => store.getPrompt(id),
	};
	for (const name of ["readLayer", "effectiveWith", "effective", "renderSegments", "templateVars"]) {
		runtime[name] = SessionRuntime.prototype[name];
	}
	const agent = {
		...AGENT,
		options: { provider: "fallback-provider", model: "fallback-model" },
		model: { current: () => ({ provider: "current-provider", model: "current-model" }) },
	};

	assert.equal(
		runtime.renderSegments(agent).prefix,
		"You are a coding agent powered by the current-model (current-provider) model.",
	);
});
