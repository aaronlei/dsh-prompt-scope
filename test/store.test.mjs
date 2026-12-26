/**
 * 存储层与 CRUD op 测试：CRUD、原子写、备份、软删除/回收站、作用域层、locked、路径安全。
 *
 * 运行：node --test test/store.test.mjs（或 pnpm test）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PromptScopeStore } from "../src/store/store.ts";
import { StoreError } from "../src/store/validate.ts";
import { registerStoreOps } from "../src/ops/store-ops.ts";
import { workspaceKey } from "../src/shared.ts";
import * as opsTypes from "../src/ops/types.ts";

/** 基线配置。 */
const BASE_CONFIG = {
	storageDir: "",
	promptMode: "append",
	exposeTools: false,
	maxBackups: 5,
	locked: false,
	ignoreAgentsMd: true,
};

/** 建一个临时数据目录与 store，测试结束自动清理。 */
function setup(t, overrides = {}) {
	const dataDir = mkdtempSync(join(tmpdir(), "pscope-test-"));
	t.after(() => rmSync(dataDir, { recursive: true, force: true }));
	const config = { ...BASE_CONFIG, ...overrides };
	return { dataDir, config, store: new PromptScopeStore(dataDir, config) };
}

/** 断言抛 StoreError 且 code 匹配。 */
function assertStoreError(action, code) {
	assert.throws(action, (error) => {
		assert.ok(error instanceof StoreError, `期望 StoreError，实际：${error}`);
		assert.equal(error.code, code);
		return true;
	});
}

/** 读目录下所有 .json 文件名。 */
function jsonFiles(dir) {
	if (!existsSync(dir)) return [];
	return readdirSync(dir).filter((name) => name.endsWith(".json"));
}

/** 建一个收集 handler 的 op 注册表。 */
function setupOps(t, overrides = {}) {
	const { dataDir, config, store } = setup(t, overrides);
	const handlers = new Map();
	const registry = {
		register(op, handler) {
			handlers.set(op, handler);
		},
		get(op) {
			return handlers.get(op);
		},
		list() {
			return [...handlers.keys()];
		},
	};
	registerStoreOps(registry, { dataDir, config, store });
	const call = (op, args = {}) => {
		const handler = handlers.get(op);
		assert.ok(handler !== undefined, `op 未注册：${op}`);
		return handler(args);
	};
	return { call, handlers, dataDir, config, store };
}

// ---------------------------------------------------------------- 提示词 CRUD

test("store: createPrompt 填默认值并持久化到 prompts/<id>.json", (t) => {
	const { dataDir, store } = setup(t);
	const item = store.createPrompt({ name: "  Alpha  ", body: "# 你好" });
	assert.equal(item.id, "alpha");
	assert.equal(item.name, "Alpha");
	assert.equal(item.description, "");
	assert.equal(item.mode, "append");
	assert.deepEqual(item.tags, []);
	assert.match(item.createdAt, /^\d{4}-\d{2}-\d{2}T/);
	const file = join(dataDir, "prompts", "alpha.json");
	assert.ok(existsSync(file));
	assert.deepEqual(JSON.parse(readFileSync(file, "utf8")).body, "# 你好");

	// 新实例读文件，验证无内存态依赖。
	const reopened = new PromptScopeStore(dataDir, { ...BASE_CONFIG });
	assert.equal(reopened.getPrompt("alpha").body, "# 你好");
});

test("store: 旧 mode=replace 在加载时幂等迁移为 replace-both（活动档案与回收站）", (t) => {
	const dataDir = mkdtempSync(join(tmpdir(), "pscope-migrate-mode-"));
	t.after(() => rmSync(dataDir, { recursive: true, force: true }));
	const legacy = {
		id: "legacy", name: "Legacy", description: "", body: "old body", mode: "replace",
		tags: [], createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
	};
	const legacyTrash = { ...legacy, id: "trashed", deletedAt: "2026-02-01T00:00:00.000Z" };
	mkdirSync(join(dataDir, "prompts"), { recursive: true });
	mkdirSync(join(dataDir, "trash"), { recursive: true });
	writeFileSync(join(dataDir, "prompts", "legacy.json"), JSON.stringify(legacy));
	writeFileSync(join(dataDir, "trash", "prompt-trashed-1000.json"), JSON.stringify(legacyTrash));

	// 只读模式下迁移仍执行（数据格式升级不受 locked 限制）。
	const store = new PromptScopeStore(dataDir, { ...BASE_CONFIG, locked: true });
	assert.equal(store.getPrompt("legacy").mode, "replace-both");
	assert.equal(store.listPrompts(true).find((item) => item.id === "trashed").mode, "replace-both");
	assert.equal(JSON.parse(readFileSync(join(dataDir, "prompts", "legacy.json"), "utf8")).mode, "replace-both");

	// 二次加载不产生新备份、值稳定。
	const reopened = new PromptScopeStore(dataDir, { ...BASE_CONFIG });
	assert.equal(reopened.getPrompt("legacy").mode, "replace-both");
});

test("store: 三段 placement 独立持久化；旧 mode+body 幂等迁移为 placement", (t) => {
	const { store, dataDir } = setup(t);
	const placement = {
		prefix: { action: "custom", body: "PREFIX {{model}}" },
		profile: { enabled: true, body: "PROFILE" },
		suffix: { action: "remove", body: "" },
	};
	const item = store.createPrompt({ name: "Segments", placement });
	assert.deepEqual(item.placement, placement);
	assert.equal(item.body, "PROFILE");
	const reopened = new PromptScopeStore(dataDir, { ...BASE_CONFIG });
	assert.deepEqual(reopened.getPrompt("segments").placement, placement);

	// 旧档案（无 placement）：按 mode+body 派生。replace-prefix → prefix remove，正文进 profile。
	const legacyDir = mkdtempSync(join(tmpdir(), "pscope-legacy-placement-"));
	t.after(() => rmSync(legacyDir, { recursive: true, force: true }));
	mkdirSync(join(legacyDir, "prompts"), { recursive: true });
	writeFileSync(join(legacyDir, "prompts", "old.json"), JSON.stringify({
		id: "old", name: "Old", description: "", body: "OLD BODY", mode: "replace-prefix",
		tags: [], createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
	}));
	const migrated = new PromptScopeStore(legacyDir, { ...BASE_CONFIG });
	const old = migrated.getPrompt("old");
	assert.deepEqual(old.placement, {
		prefix: { action: "remove", body: "" },
		profile: { enabled: true, body: "OLD BODY" },
		suffix: { action: "keep", body: "" },
	});
});

test("store: placement 非法字段被拒绝", (t) => {
	const { store } = setup(t);
	assert.throws(() => store.createPrompt({
		name: "Bad",
		placement: {
			prefix: { action: "bogus", body: "" },
			profile: { enabled: true, body: "" },
			suffix: { action: "keep", body: "" },
		},
	}), (error) => error instanceof StoreError && error.code === "bad-request");
});

test("store: createPrompt 从名称生成唯一 slug，同名追加序号，中文名用时间兜底", (t) => {
	const { store } = setup(t);
	const first = store.createPrompt({ name: "Code Review", body: "" });
	const second = store.createPrompt({ name: "Code Review", body: "" });
	assert.equal(first.id, "code-review");
	assert.equal(second.id, "code-review-2");
	const chinese = store.createPrompt({ name: "代码审查", body: "" });
	assert.match(chinese.id, /^[a-z0-9][a-z0-9-]{0,63}$/);
	assert.equal(store.listPrompts().length, 3);
});

test("store: updatePrompt 部分更新且保留其余字段", (t) => {
	const { store } = setup(t);
	const created = store.createPrompt({ name: "Alpha", description: "旧说明", body: "v1", tags: ["x"] });
	const updated = store.updatePrompt("alpha", { body: "v2" });
	assert.equal(updated.body, "v2");
	assert.equal(updated.description, "旧说明");
	assert.deepEqual(updated.tags, ["x"]);
	assert.equal(updated.createdAt, created.createdAt);
	assert.equal(updated.updatedAt >= created.updatedAt, true);
	assert.equal(store.getPrompt("alpha").body, "v2");
});

test("store: createPrompt/updatePrompt 校验入参与未知字段", (t) => {
	const { store } = setup(t);
	assertStoreError(() => store.createPrompt({ name: "  ", body: "" }), "bad-request");
	assertStoreError(() => store.createPrompt({ name: "a", body: "x".repeat(200_001) }), "bad-request");
	assertStoreError(() => store.createPrompt({ name: "a", body: "", tags: new Array(11).fill("t") }), "bad-request");
	assertStoreError(() => store.createPrompt({ name: "a", body: "", bogus: 1 }), "bad-request");
	assertStoreError(() => store.createPrompt({ name: "a" }), "bad-request");
	assertStoreError(() => store.createPrompt({ name: "a", body: "", mode: "nope" }), "bad-request");
	store.createPrompt({ name: "a", body: "" });
	assertStoreError(() => store.getPrompt("Bad_ID"), "bad-request");
	assertStoreError(() => store.getPrompt("../evil"), "bad-request");
	assertStoreError(() => store.updatePrompt("a", {}), "bad-request");
	assertStoreError(() => store.updatePrompt("missing", { body: "x" }), "not-found");
});

test("store: duplicatePrompt 生成独立副本", (t) => {
	const { store } = setup(t);
	const source = store.createPrompt({ name: "Alpha", body: "body", tags: ["a"] });
	const copy = store.duplicatePrompt(source.id);
	assert.notEqual(copy.id, source.id);
	assert.equal(copy.name, "Alpha (copy)");
	assert.equal(copy.body, "body");
	copy.tags.push("mutated");
	assert.deepEqual(store.getPrompt(source.id).tags, ["a"]);
});

// ---------------------------------------------------------------- 软删除与回收站

test("store: deletePrompt 移入回收站，list 默认不含、includeDeleted 含", (t) => {
	const { dataDir, store } = setup(t);
	store.createPrompt({ name: "Alpha", body: "b" });
	const deleted = store.deletePrompt("alpha");
	assert.match(deleted.deletedAt, /^\d{4}-\d{2}-\d{2}T/);
	assert.equal(existsSync(join(dataDir, "prompts", "alpha.json")), false);
	assert.equal(jsonFiles(join(dataDir, "trash")).length, 1);

	assert.deepEqual(store.listPrompts(), []);
	const withDeleted = store.listPrompts(true);
	assert.equal(withDeleted.length, 1);
	assert.equal(withDeleted[0].id, "alpha");
	assert.ok(withDeleted[0].deletedAt !== undefined);
	assertStoreError(() => store.getPrompt("alpha"), "not-found");
});

test("store: trashRestore 恢复提示词并删除回收站文件", (t) => {
	const { dataDir, store } = setup(t);
	const created = store.createPrompt({ name: "Alpha", body: "body", tags: ["x"] });
	store.deletePrompt(created.id);
	const entries = store.trashList();
	assert.equal(entries.length, 1);
	assert.equal(entries[0].kind, "prompt");
	assert.equal(entries[0].id, "alpha");
	assert.match(entries[0].ref, /^prompt-alpha-\d+\.json$/);

	const restored = store.trashRestore(entries[0].ref);
	assert.equal(restored.kind, "prompt");
	assert.equal(restored.item.id, "alpha");
	assert.equal(restored.item.body, "body");
	assert.deepEqual(restored.item.tags, ["x"]);
	assert.deepEqual(store.trashList(), []);
	assert.ok(existsSync(join(dataDir, "prompts", "alpha.json")));
	assert.equal(store.getPrompt("alpha").body, "body");
});

test("store: trashRestore 同 ID 活动对象存在时冲突", (t) => {
	const { store } = setup(t);
	store.createPrompt({ name: "Alpha", body: "" });
	store.deletePrompt("alpha");
	const ref = store.trashList()[0].ref;
	store.createPrompt({ name: "Alpha", body: "new" });
	assertStoreError(() => store.trashRestore(ref), "conflict");
});

test("store: trashRestore 拒绝非法 ref 与不存在的快照", (t) => {
	const { store } = setup(t);
	assertStoreError(() => store.trashRestore("../../etc/passwd"), "bad-request");
	assertStoreError(() => store.trashRestore("prompt-ok-1/../../evil.json"), "bad-request");
	assertStoreError(() => store.trashRestore("prompt-alpha.json"), "bad-request");
	assertStoreError(() => store.trashRestore("prompt-alpha-1.json"), "not-found");
});

test("store: trashClear 清空回收站", (t) => {
	const { dataDir, store } = setup(t);
	store.createPrompt({ name: "A", body: "" });
	store.createPrompt({ name: "B", body: "" });
	store.deletePrompt("a");
	store.deletePrompt("b");
	assert.equal(store.trashList().length, 2);
	assert.equal(store.trashClear(), 2);
	assert.equal(store.trashList().length, 0);
	assert.equal(jsonFiles(join(dataDir, "trash")).length, 0);
});

test("store: trashDelete 只删除指定条目，其余保留", (t) => {
	const { dataDir, store } = setup(t);
	store.createPrompt({ name: "A", body: "" });
	store.createPrompt({ name: "B", body: "" });
	store.deletePrompt("a");
	store.deletePrompt("b");
	const entries = store.trashList();
	assert.equal(entries.length, 2);
	const target = entries.find((entry) => entry.id === "a");
	assert.deepEqual(store.trashDelete(target.ref), { ref: target.ref });
	assert.equal(store.trashList().length, 1);
	assert.equal(store.trashList()[0].id, "b");
	assert.equal(jsonFiles(join(dataDir, "trash")).length, 1);
	// 永久删除只删快照：对象本来就不在活动目录里，也不会被「恢复」回来。
	assertStoreError(() => store.getPrompt("a"), "not-found");
	// 同一 ref 再删一次：快照已不存在。
	assertStoreError(() => store.trashDelete(target.ref), "not-found");
	// ref 必须符合回收站命名，路径穿越在这里就被拒绝。
	assertStoreError(() => store.trashDelete("../../etc/passwd"), "bad-request");
});

test("store: 损坏的回收站快照被跳过且不静默崩溃", (t) => {
	const { dataDir, store } = setup(t);
	store.createPrompt({ name: "A", body: "" });
	store.deletePrompt("a");
	writeFileSync(join(dataDir, "trash", store.trashList()[0].ref), "{not json", "utf8");
	const warn = console.warn;
	console.warn = () => {};
	try {
		assert.deepEqual(store.trashList(), []);
	}
	finally {
		console.warn = warn;
	}
});

// ---------------------------------------------------------------- 能力方案

test("store: savePlan 新建/整份替换/复制/软删除恢复", (t) => {
	const { store } = setup(t);
	const created = store.savePlan({
		name: "评审",
		description: "d",
		tags: ["code", "评审"],
		promptId: "alpha",
		skills: { enabled: ["git-summary"], disabled: ["php-laravel"] },
		mcp: { mode: "only", servers: ["github"], disabled: [], disabledTools: { github: ["create_issue"] }, knownTools: { github: ["create_issue", "list_issues"] } },
	});
	assert.match(created.id, /^[a-z0-9][a-z0-9-]{0,63}$/);
	assert.equal(created.skills.enabled[0], "git-summary");
	assert.equal(created.promptId, null, "人设档案不再随能力方案保存；旧入参被忽略");
	assert.deepEqual(created.mcp.knownTools, { github: ["create_issue", "list_issues"] });
	assert.deepEqual(created.tags, ["code", "评审"]);

	const updated = store.savePlan({ id: created.id, name: "评审2", promptId: null });
	assert.equal(updated.name, "评审2");
	assert.equal(updated.createdAt, created.createdAt);
	assert.deepEqual(updated.skills, { mode: "all", enabled: [], disabled: [] });
	assert.equal(updated.mcp.knownTools, undefined);
	// 整份替换语义：未提交 tags 视为清空，与 description 一致。
	assert.deepEqual(updated.tags, []);

	const tagged = store.savePlan({ id: created.id, name: "评审2", tags: ["code"] });
	assert.deepEqual(tagged.tags, ["code"]);

	const copy = store.duplicatePlan(created.id);
	assert.notEqual(copy.id, created.id);
	assert.equal(copy.name, "评审2 (copy)");
	assert.deepEqual(copy.tags, ["code"], "复制应带上标签");

	const deleted = store.deletePlan(created.id);
	assert.ok(deleted.deletedAt !== undefined);
	assert.equal(store.listPlans().length, 1);
	assertStoreError(() => store.getPlan(created.id), "not-found");
	const entry = store.trashList().find((item) => item.kind === "plan");
	assert.ok(entry !== undefined);
	const restored = store.trashRestore(entry.ref);
	assert.equal(restored.kind, "plan");
	assert.equal(restored.item.name, "评审2");
	assert.deepEqual(restored.item.tags, ["code"], "恢复应保留标签");
	assert.equal(store.getPlan(created.id).name, "评审2");
});

test("store: savePlan 未知 id/未知字段/非法名称", (t) => {
	const { store } = setup(t);
	assertStoreError(() => store.savePlan({ id: "missing", name: "x" }), "not-found");
	assertStoreError(() => store.savePlan({ name: "x", bogus: true }), "bad-request");
	assertStoreError(() => store.savePlan({ name: "" }), "bad-request");
	assertStoreError(() => store.savePlan({ name: "x", promptId: "Bad_ID" }), "bad-request");
	assertStoreError(() => store.savePlan({ name: "x", tags: "a" }), "bad-request");
	assertStoreError(() => store.savePlan({ name: "x", tags: Array.from({ length: 11 }, (_, i) => `t${i}`) }), "bad-request");
});

test("store: 旧版 preset 数据在构造时迁移到 plan 布局", (t) => {
	const dataDir = mkdtempSync(join(tmpdir(), "pscope-migrate-"));
	t.after(() => rmSync(dataDir, { recursive: true, force: true }));
	mkdirSync(join(dataDir, "presets"), { recursive: true });
	mkdirSync(join(dataDir, "layers"), { recursive: true });
	mkdirSync(join(dataDir, "trash"), { recursive: true });
	const stamp = "2026-01-01T00:00:00.000Z";
	const plan = {
		id: "legacy",
		name: "旧方案",
		description: "",
		promptId: null,
		skills: { enabled: [], disabled: ["x"] },
		mcp: { mode: "all", servers: [], disabled: [], disabledTools: {} },
		pluginTools: { mode: "all", groups: [], disabled: [], disabledTools: {} },
		createdAt: stamp,
		updatedAt: stamp,
	};
	writeFileSync(join(dataDir, "presets", "legacy.json"), JSON.stringify(plan), "utf8");
	writeFileSync(join(dataDir, "layers", "session-s1.json"), JSON.stringify({
		scope: "session",
		key: "s1",
		presetId: "legacy",
		overrides: { skills: { disabled: ["x"] } },
		updatedAt: stamp,
	}), "utf8");
	const deleted = { ...plan, id: "old", deletedAt: stamp };
	writeFileSync(join(dataDir, "trash", "preset-old-123.json"), JSON.stringify(deleted), "utf8");

	const store = new PromptScopeStore(dataDir, BASE_CONFIG);
	assert.ok(!existsSync(join(dataDir, "presets")), "旧 presets 目录应被迁移并移除");
	assert.ok(existsSync(join(dataDir, "plans", "legacy.json")));
	assert.equal(store.getPlan("legacy").name, "旧方案");
	const layer = store.getLayer("session", "s1");
	assert.equal(layer.planId, "legacy");
	assert.equal("presetId" in JSON.parse(readFileSync(join(dataDir, "layers", "session-s1.json"), "utf8")), false);
	const entry = store.trashList().find((item) => item.kind === "plan");
	assert.equal(entry?.ref, "plan-old-123.json");
	assert.equal(store.trashRestore(entry.ref).kind, "plan");

	// 迁移幂等：再次构造不报错，仍是同一份数据。
	const again = new PromptScopeStore(dataDir, BASE_CONFIG);
	assert.equal(again.getPlan("legacy").name, "旧方案");
	assert.equal(again.getLayer("session", "s1").planId, "legacy");
});

// ---------------------------------------------------------------- 作用域层

test("store: setLayer/getLayer/clearLayer 与文件布局", (t) => {
	const { dataDir, store } = setup(t);
	const globalLayer = store.setLayer({ scope: "global", key: "global", planId: null });
	assert.equal(globalLayer.scope, "global");
	assert.equal(globalLayer.key, "global");
	assert.deepEqual(globalLayer.overrides, {});
	assert.ok(existsSync(join(dataDir, "layers", "global-global.json")));

	const loaded = store.getLayer("global", "global");
	assert.equal(loaded.scope, "global");
	assert.equal(store.getLayer("session", "missing"), null);

	assert.equal(store.clearLayer("global", "global"), true);
	assert.equal(store.clearLayer("global", "global"), false);
	assert.equal(store.getLayer("global", "global"), null);
});

test("store: workspace 层由 cwd 推导 key；session 层拒绝路径穿越", (t) => {
	const { dataDir, store } = setup(t);
	const workspace = store.setLayer({ scope: "workspace", key: "", cwd: "/work/demo", planId: null });
	assert.equal(workspace.cwd, "/work/demo");
	assert.match(workspace.key, /^[0-9a-f]{16}$/);
	assert.ok(existsSync(join(dataDir, "layers", `workspace-${workspace.key}.json`)));
	assert.deepEqual(store.getLayer("workspace", workspace.key).cwd, "/work/demo");

	// 显式 key 与 cwd 推导不一致 → 拒绝。
	assertStoreError(() => store.setLayer({ scope: "workspace", key: "0123456789abcdef", cwd: "/work/demo", planId: null }), "bad-request");
	// workspace key 形状不合法。
	assertStoreError(() => store.setLayer({ scope: "workspace", key: "not-a-hash", planId: null }), "bad-request");
	// session 层路径穿越。
	assertStoreError(() => store.setLayer({ scope: "session", key: "../evil", planId: null }), "bad-request");
	assertStoreError(() => store.setLayer({ scope: "session", key: "a/b", planId: null }), "bad-request");
	assertStoreError(() => store.getLayer("session", "a/b"), "bad-request");
	// 非法 scope。
	assertStoreError(() => store.setLayer({ scope: "org", key: "k", planId: null }), "bad-request");
});

test("store: setLayer 校验 planId 引用、必填与未知字段", (t) => {
	const { store } = setup(t);
	assertStoreError(() => store.setLayer({ scope: "global", key: "global", planId: "missing" }), "not-found");
	assertStoreError(() => store.setLayer({ scope: "global", key: "global" }), "bad-request");
	assertStoreError(() => store.setLayer({ scope: "global", key: "global", planId: null, bogus: 1 }), "bad-request");
	assertStoreError(() => store.setLayer({ scope: "global", key: "global", planId: null, overrides: { skills: { enabled: [1] } } }), "bad-request");

	const plan = store.savePlan({ name: "p" });
	const layer = store.setLayer({ scope: "session", key: "session-1", planId: plan.id, cwd: "/work/demo", overrides: { mcp: { knownTools: { github: ["a"] } } } });
	assert.equal(layer.planId, plan.id);
	assert.equal(layer.cwd, "/work/demo");
	assert.deepEqual(layer.overrides.mcp.knownTools, { github: ["a"] });
	assert.equal(store.getLayer("session", "session-1").cwd, "/work/demo");
});

test("store: 作用域层直接绑定人设档案（promptId）", (t) => {
	const { store } = setup(t);
	const prompt = store.createPrompt({ name: "Persona", body: "" });

	const globalLayer = store.setLayer({ scope: "global", key: "global", planId: null, promptId: prompt.id });
	assert.equal(globalLayer.promptId, prompt.id);
	assert.equal(store.getLayer("global", "global").promptId, prompt.id);

	const workspaceLayer = store.setLayer({ scope: "workspace", key: "", cwd: "/work/demo", planId: null });
	assert.equal(workspaceLayer.promptId, null, "未提供 promptId 写 null（不指定、跟随上层）");

	assertStoreError(
		() => store.setLayer({ scope: "global", key: "global", planId: null, promptId: "missing" }),
		"not-found",
	);
	assertStoreError(
		() => store.setLayer({ scope: "global", key: "global", planId: null, promptId: "Bad_ID" }),
		"bad-request",
	);
});

test("store: 非会话层写入 promptAppend 被拒（临时追加文本只属于会话层）", (t) => {
	const { store } = setup(t);
	assertStoreError(
		() => store.setLayer({ scope: "global", key: "global", planId: null, overrides: { promptAppend: "x" } }),
		"bad-request",
	);
	assertStoreError(
		() => store.setLayer({ scope: "workspace", key: "", cwd: "/work/demo", planId: null, overrides: { promptAppend: "x" } }),
		"bad-request",
	);
	// 会话层仍允许：会话抽屉的「临时追加文本」写在这里。
	const session = store.setLayer({ scope: "session", key: "s1", planId: null, overrides: { promptAppend: "x" } });
	assert.equal(session.overrides.promptAppend, "x");
});

test("store: listLayers 按 global→workspace→session 排序", (t) => {
	const { store } = setup(t);
	store.setLayer({ scope: "session", key: "s1", planId: null });
	store.setLayer({ scope: "global", key: "global", planId: null });
	store.setLayer({ scope: "workspace", key: "", cwd: "/work/demo", planId: null });
	const scopes = store.listLayers().map((layer) => layer.scope);
	assert.deepEqual(scopes, ["global", "workspace", "session"]);
});

test("store: moveLayerToTrash 软删除会话层并可从回收站恢复", (t) => {
	const { store } = setup(t);
	const snapshot = {
		promptId: null,
		promptAppend: "临时追加",
		skills: { enabled: ["skill-a"], disabled: [] },
		mcp: { mode: "all", servers: [], disabled: [], disabledTools: {} },
		pluginTools: { mode: "all", groups: [], disabled: [], disabledTools: {} },
		agentsMd: { disabled: [] },
	};
	store.setLayer({
		scope: "session",
		key: "session-orphan",
		planId: null,
		overrides: {},
		snapshot,
		frozenAt: "2026-01-01T00:00:00.000Z",
	});
	assert.equal(store.moveLayerToTrash("session", "session-orphan"), true, "层存在时应真正删除");
	assert.equal(store.getLayer("session", "session-orphan"), null, "活动层文件应已移除");
	assert.deepEqual(store.listLayers(), []);
	const entry = store.trashList().find((item) => item.kind === "layer");
	assert.ok(entry !== undefined, "回收站应出现层条目");
	assert.equal(entry.id, "session-orphan");
	assert.equal(entry.scope, "session");
	assert.equal(entry.name, "session-orphan");

	const restored = store.trashRestore(entry.ref);
	assert.equal(restored.kind, "layer");
	assert.equal(restored.item.key, "session-orphan");
	const layer = store.getLayer("session", "session-orphan");
	assert.equal(layer.frozenAt, "2026-01-01T00:00:00.000Z", "恢复后冻结标记必须保留");
	assert.equal(layer.snapshot.promptAppend, "临时追加", "恢复后快照内容必须保留");
	assert.equal(store.trashList().length, 0, "恢复后回收站条目应消失");
});

test("store: 恢复旧回收站层时迁移旧人设档案绑定", (t) => {
	const { dataDir, store } = setup(t);
	const prompt = store.createPrompt({ name: "Old", body: "" });
	store.setLayer({ scope: "session", key: "session-old", planId: null });
	assert.equal(store.moveLayerToTrash("session", "session-old"), true);
	const entry = store.trashList().find((item) => item.kind === "layer");
	// 模拟旧版本写入的回收站快照：没有层顶层 promptId，人设档案在 overrides 里。
	const file = join(dataDir, "trash", entry.ref);
	const raw = JSON.parse(readFileSync(file, "utf8"));
	delete raw.promptId;
	raw.overrides = { promptId: prompt.id };
	writeFileSync(file, JSON.stringify(raw), "utf8");

	const restored = store.trashRestore(entry.ref);
	assert.equal(restored.kind, "layer");
	assert.equal(restored.item.promptId, prompt.id, "旧 overrides.promptId 要迁移到层顶层");
	assert.equal("promptId" in restored.item.overrides, false, "旧覆盖字段要移除");
});

test("store: 同一 key 的层已存在时拒绝从回收站恢复", (t) => {
	const { store } = setup(t);
	store.setLayer({ scope: "session", key: "session-dup", planId: null });
	assert.equal(store.moveLayerToTrash("session", "session-dup"), true);
	const entry = store.trashList().find((item) => item.kind === "layer");
	store.setLayer({ scope: "session", key: "session-dup", planId: null });
	assertStoreError(() => store.trashRestore(entry.ref), "conflict");
	assert.equal(store.trashList().length, 1, "恢复失败时回收站条目不能被删除");
});

test("store: 损坏的层文件读取返回 null 并告警", (t) => {
	const { dataDir, store } = setup(t);
	store.setLayer({ scope: "global", key: "global", planId: null });
	writeFileSync(join(dataDir, "layers", "global-global.json"), "{broken", "utf8");
	const warn = console.warn;
	console.warn = () => {};
	try {
		assert.equal(store.getLayer("global", "global"), null);
		assert.deepEqual(store.listLayers(), []);
	}
	finally {
		console.warn = warn;
	}
});

// ---------------------------------------------------------------- 原子写与备份

test("store: 写入原子且无临时文件残留，备份按 maxBackups 保留", async (t) => {
	const { dataDir, store } = setup(t, { maxBackups: 3 });
	store.createPrompt({ name: "Alpha", body: "v0" });
	for (let index = 1; index <= 5; index += 1) {
		store.updatePrompt("alpha", { body: `v${index}` });
		// 备份文件名精确到毫秒，拉开间隔避免同毫秒覆盖导致件数不确定。
		await new Promise((resolve) => setTimeout(resolve, 3));
	}

	const promptDir = join(dataDir, "prompts");
	const leftovers = readdirSync(promptDir).filter((name) => name.includes(".tmp-"));
	assert.deepEqual(leftovers, []);
	assert.equal(JSON.parse(readFileSync(join(promptDir, "alpha.json"), "utf8")).body, "v5");

	const backupRoot = join(dataDir, "backups");
	const hashDirs = readdirSync(backupRoot);
	assert.equal(hashDirs.length, 1);
	const backups = jsonFiles(join(backupRoot, hashDirs[0]));
	assert.equal(backups.length, 3);
	for (const name of backups) {
		const parsed = JSON.parse(readFileSync(join(backupRoot, hashDirs[0], name), "utf8"));
		assert.match(parsed.body, /^v[0-9]+$/);
	}
});

test("store: maxBackups=0 时不产生备份", (t) => {
	const { dataDir, store } = setup(t, { maxBackups: 0 });
	store.createPrompt({ name: "Alpha", body: "v0" });
	store.updatePrompt("alpha", { body: "v1" });
	const backupRoot = join(dataDir, "backups");
	assert.deepEqual(existsSync(backupRoot) ? readdirSync(backupRoot) : [], []);
});

// ---------------------------------------------------------------- locked

test("store: locked=true 时所有写操作被拒绝，读操作可用", (t) => {
	const { store } = setup(t);
	store.createPrompt({ name: "Alpha", body: "b" });
	store.setLayer({ scope: "global", key: "global", planId: null });
	const lockedStore = new PromptScopeStore(store.dataDir, { ...BASE_CONFIG, locked: true });

	assert.equal(lockedStore.listPrompts().length, 1);
	assert.equal(lockedStore.getPrompt("alpha").body, "b");
	assert.equal(lockedStore.getLayer("global", "global").scope, "global");

	assertStoreError(() => lockedStore.createPrompt({ name: "B", body: "" }), "locked");
	assertStoreError(() => lockedStore.updatePrompt("alpha", { body: "x" }), "locked");
	assertStoreError(() => lockedStore.deletePrompt("alpha"), "locked");
	assertStoreError(() => lockedStore.duplicatePrompt("alpha"), "locked");
	assertStoreError(() => lockedStore.savePlan({ name: "p" }), "locked");
	assertStoreError(() => lockedStore.deletePlan("p"), "locked");
	assertStoreError(() => lockedStore.setLayer({ scope: "global", key: "global", planId: null }), "locked");
	assertStoreError(() => lockedStore.clearLayer("global", "global"), "locked");
	assertStoreError(() => lockedStore.trashRestore("prompt-x-1.json"), "locked");
	assertStoreError(() => lockedStore.trashClear(), "locked");
	assertStoreError(() => lockedStore.purgeAll(), "locked");
});

// ---------------------------------------------------------------- 数据清理

test("store: purgeAll 清空全部数据且之后仍可写入", (t) => {
	const { dataDir, store } = setup(t);
	store.createPrompt({ name: "Alpha", body: "" });
	store.deletePrompt("alpha");
	store.savePlan({ name: "p" });
	store.setLayer({ scope: "global", key: "global", planId: null });
	assert.ok(store.purgeAll() > 0);
	assert.deepEqual(store.listPrompts(), []);
	assert.deepEqual(store.listPrompts(true), []);
	assert.deepEqual(store.listPlans(), []);
	assert.deepEqual(store.listLayers(), []);
	assert.deepEqual(store.trashList(), []);
	assert.ok(existsSync(join(dataDir, "prompts")));
	assert.equal(store.createPrompt({ name: "Again", body: "" }).id, "again");
});

// ---------------------------------------------------------------- op 注册

test("ops: registerStoreOps 注册全部存储层 op，且不含 session/catalog/preview/ping", (t) => {
	const { handlers } = setupOps(t);
	assert.deepEqual([...handlers.keys()].sort(), [
		"layer.clear",
		"layer.list",
		"layer.set",
		"plan.delete",
		"plan.duplicate",
		"plan.get",
		"plan.list",
		"plan.save",
		"prompt.create",
		"prompt.delete",
		"prompt.duplicate",
		"prompt.get",
		"prompt.list",
		"prompt.update",
		"trash.clear",
		"trash.delete",
		"trash.list",
		"trash.restore",
	]);
	assert.equal(opsTypes.registerStoreOps, registerStoreOps);
});

test("ops: prompt.create/update 透传 placement 三段配置", (t) => {
	const { call } = setupOps(t);
	const placement = {
		prefix: { action: "custom", body: "PREFIX" },
		profile: { enabled: true, body: "MAIN" },
		suffix: { action: "remove", body: "" },
	};
	const created = call("prompt.create", { name: "Seg", placement }).item;
	assert.deepEqual(created.placement, placement);
	const updated = call("prompt.update", {
		id: created.id,
		patch: { placement: { ...placement, suffix: { action: "keep", body: "" } } },
	}).item;
	assert.deepEqual(updated.placement.suffix, { action: "keep", body: "" });
});

test("ops: 提示词/能力方案/作用域/回收站 op 端到端", (t) => {
	const { call } = setupOps(t);
	const created = call("prompt.create", { name: "Alpha", body: "# hi", tags: ["a"] }).item;
	assert.equal(created.id, "alpha");

	assert.equal(call("prompt.get", { id: "alpha" }).item.body, "# hi");
	assert.equal(call("prompt.update", { id: "alpha", patch: { body: "# v2" } }).item.body, "# v2");
	assert.equal(call("prompt.list", {}).items.length, 1);
	assert.equal(call("prompt.list", { includeDeleted: true }).items.length, 1);
	const copy = call("prompt.duplicate", { id: "alpha" }).item;
	assert.notEqual(copy.id, "alpha");
	const deleted = call("prompt.delete", { id: copy.id }).item;
	assert.ok(deleted.deletedAt !== undefined);

	const plan = call("plan.save", { name: "p", promptId: "alpha", skills: { enabled: [], disabled: [] }, mcp: { mode: "all", servers: [], disabled: [], disabledTools: {} } }).item;
	assert.equal(call("plan.get", { id: plan.id }).item.name, "p");
	assert.equal(call("plan.list", {}).items.length, 1);
	assert.equal(call("plan.duplicate", { id: plan.id }).item.id !== plan.id, true);

	call("layer.set", { scope: "global", planId: plan.id });
	assert.equal(call("layer.list", {}).items.length, 1);
	assert.deepEqual(call("layer.clear", { scope: "global" }), { ok: true });
	assert.deepEqual(call("layer.list", {}).items, []);

	const trash = call("trash.list", {}).items;
	assert.equal(trash.length, 1);
	assert.equal(call("trash.restore", { ref: trash[0].ref }).item.id, copy.id);

	// 单条永久删除：只删指定 ref，回收站里其它条目不受影响。
	call("prompt.delete", { id: copy.id });
	const planDeleted = call("plan.delete", { id: plan.id }).item;
	assert.ok(planDeleted.deletedAt !== undefined);
	const beforeDelete = call("trash.list", {}).items;
	assert.equal(beforeDelete.length, 2);
	const target = beforeDelete.find((entry) => entry.kind === "plan");
	assert.deepEqual(call("trash.delete", { ref: target.ref }), { ref: target.ref });
	assert.deepEqual(call("trash.list", {}).items.map((entry) => entry.kind), ["prompt"]);

	assert.deepEqual(call("trash.clear", {}), { ok: true });
	assert.deepEqual(call("trash.list", {}).items, []);
});

test("ops: 非法 args（未知字段/缺参/非对象）返回 bad-request", (t) => {
	const { call } = setupOps(t);
	assertStoreError(() => call("prompt.create", { name: "a", body: "", extra: 1 }), "bad-request");
	assertStoreError(() => call("prompt.get", {}), "bad-request");
	assertStoreError(() => call("prompt.list", { bogus: true }), "bad-request");
	assertStoreError(() => call("prompt.create", null), "bad-request");
	assertStoreError(() => call("plan.list", { page: 1 }), "bad-request");
	assertStoreError(() => call("layer.set", { scope: "global" }), "bad-request");
	assertStoreError(() => call("trash.restore", { ref: "evil" }), "bad-request");
	assertStoreError(() => call("trash.delete", { ref: "evil" }), "bad-request");
	assertStoreError(() => call("trash.delete", {}), "bad-request");
});

test("ops: locked=true 时写 op 抛 locked，读 op 正常", (t) => {
	const { call, store } = setupOps(t);
	store.createPrompt({ name: "Alpha", body: "" });
	const lockedConfig = { ...BASE_CONFIG, locked: true };
	const lockedStore = new PromptScopeStore(store.dataDir, lockedConfig);
	const { call: lockedCall } = (() => {
		const handlers = new Map();
		const registry = { register: (op, handler) => handlers.set(op, handler), get: (op) => handlers.get(op), list: () => [...handlers.keys()] };
		registerStoreOps(registry, { dataDir: store.dataDir, config: lockedConfig, store: lockedStore });
		return { call: (op, args = {}) => handlers.get(op)(args) };
	})();
	assert.equal(lockedCall("prompt.list", {}).items.length, 1);
	assertStoreError(() => lockedCall("prompt.create", { name: "B", body: "" }), "locked");
	assertStoreError(() => lockedCall("prompt.delete", { id: "alpha" }), "locked");
	assertStoreError(() => lockedCall("layer.set", { scope: "global", planId: null }), "locked");
	assertStoreError(() => lockedCall("trash.clear", {}), "locked");
});

test("ops: deps 未传 store 时内部自建实例", (t) => {
	const { dataDir, config } = setup(t);
	const handlers = new Map();
	registerStoreOps({ register: (op, handler) => handlers.set(op, handler) }, { dataDir, config });
	const created = handlers.get("prompt.create")({ name: "Solo", body: "" });
	assert.equal(created.item.id, "solo");
	assert.equal(JSON.parse(readFileSync(join(dataDir, "prompts", "solo.json"), "utf8")).name, "Solo");
});

test("store: setLayer 接受 agentsMd 覆盖项并持久化", (t) => {
	const { store } = setup(t);
	const layer = store.setLayer({
		scope: "session",
		key: "session-agents-md",
		planId: null,
		overrides: { agentsMd: { disabled: ["AGENTS.md", "src/AGENTS.md"] } },
	});
	assert.deepEqual(layer.overrides.agentsMd, { disabled: ["AGENTS.md", "src/AGENTS.md"] });
	const read = store.getLayer("session", "session-agents-md");
	assert.deepEqual(read?.overrides.agentsMd, { disabled: ["AGENTS.md", "src/AGENTS.md"] });
});

test("store: agentsMd 只允许 disabled 字段", (t) => {
	const { store } = setup(t);
	assert.throws(
		() => store.setLayer({
			scope: "session",
			key: "session-bad",
			planId: null,
			overrides: { agentsMd: { enabled: ["x"] } },
		}),
		(error) => error instanceof StoreError && error.code === "bad-request",
	);
});

test("store: 能力方案技能的启用/禁用名单不能交叉重名", (t) => {
	const { store } = setup(t);
	assert.throws(
		() => store.savePlan({
			name: "mixed",
			description: "",
			promptId: null,
			skills: { enabled: ["alpha", "beta"], disabled: ["beta"] },
			mcp: { mode: "all", servers: [], disabled: [], disabledTools: {} },
		}),
		(error) => error instanceof StoreError && error.code === "bad-request",
	);
});

test("store: 覆盖项技能的启用/禁用名单不能交叉重名", (t) => {
	const { store } = setup(t);
	assert.throws(
		() => store.setLayer({
			scope: "session",
			key: "session-mixed",
			planId: null,
			overrides: { skills: { enabled: ["alpha"], disabled: ["alpha"] } },
		}),
		(error) => error instanceof StoreError && error.code === "bad-request",
	);
});

test("store: 单一方向名单正常保存", (t) => {
	const { store } = setup(t);
	const onlyEnabled = store.savePlan({
		name: "only-enabled",
		description: "",
		promptId: null,
		skills: { enabled: ["alpha"], disabled: [] },
		mcp: { mode: "all", servers: [], disabled: [], disabledTools: {} },
	});
	assert.deepEqual(onlyEnabled.skills, { mode: "only", enabled: ["alpha"], disabled: [] });
	const onlyDisabled = store.setLayer({
		scope: "session",
		key: "session-only-disabled",
		planId: null,
		overrides: { skills: { enabled: [], disabled: ["beta"] } },
	});
	assert.deepEqual(onlyDisabled.overrides.skills, { enabled: [], disabled: ["beta"] });
});

test("store: 技能显式 mode 保存并持久化；all 模式清空 enabled", (t) => {
	const { store, dataDir } = setup(t);
	const only = store.savePlan({
		name: "only-mode",
		description: "",
		promptId: null,
		skills: { mode: "only", enabled: ["alpha"], disabled: [] },
	});
	assert.deepEqual(only.skills, { mode: "only", enabled: ["alpha"], disabled: [] });
	assert.equal(JSON.parse(readFileSync(join(dataDir, "plans", `${only.id}.json`), "utf8")).skills.mode, "only");

	const all = store.savePlan({
		name: "all-mode",
		description: "",
		promptId: null,
		skills: { mode: "all", enabled: [], disabled: ["hidden"] },
	});
	assert.deepEqual(all.skills, { mode: "all", enabled: [], disabled: ["hidden"] });
	const reopened = new PromptScopeStore(dataDir, { ...BASE_CONFIG });
	assert.deepEqual(reopened.getPlan(only.id).skills, { mode: "only", enabled: ["alpha"], disabled: [] });
	assert.deepEqual(reopened.getPlan(all.id).skills, { mode: "all", enabled: [], disabled: ["hidden"] });
});

test("store: 旧方案缺 skills.mode 时读取归一化，不写回磁盘", (t) => {
	const dataDir = mkdtempSync(join(tmpdir(), "pscope-legacy-plan-"));
	t.after(() => rmSync(dataDir, { recursive: true, force: true }));
	const legacy = {
		id: "legacy-plan", name: "Legacy", description: "", promptId: null,
		skills: { enabled: ["alpha"], disabled: [] },
		mcp: { mode: "all", servers: [], disabled: [], disabledTools: {} },
		pluginTools: { mode: "all", groups: [], disabled: [], disabledTools: {} },
		createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
	};
	mkdirSync(join(dataDir, "plans"), { recursive: true });
	const file = join(dataDir, "plans", "legacy-plan.json");
	writeFileSync(file, JSON.stringify(legacy));

	const store = new PromptScopeStore(dataDir, { ...BASE_CONFIG });
	assert.deepEqual(store.getPlan("legacy-plan").skills, { mode: "only", enabled: ["alpha"], disabled: [] });
	assert.deepEqual(store.listPlans()[0].skills, { mode: "only", enabled: ["alpha"], disabled: [] });
	// 读取只做内存归一化，不改写用户文件。
	assert.deepEqual(JSON.parse(readFileSync(file, "utf8")).skills, { enabled: ["alpha"], disabled: [] });
});

test("store: mode=all 时 enabled 必须为空，非法 mode 被拒绝", (t) => {
	const { store } = setup(t);
	assertStoreError(
		() => store.savePlan({
			name: "bad-mode",
			description: "",
			promptId: null,
			skills: { mode: "all", enabled: ["alpha"], disabled: [] },
		}),
		"bad-request",
	);
	assertStoreError(
		() => store.savePlan({
			name: "bad-mode-2",
			description: "",
			promptId: null,
			skills: { mode: "some", enabled: [], disabled: [] },
		}),
		"bad-request",
	);
});

test("store: settings 支持 agentsRoots，并校验存在性", (t) => {
	const { store } = setup(t);
	const agentsDir = mkdtempSync(join(tmpdir(), "pscope-agents-"));
	try {
		const saved = store.saveSkillSettings({
			skillRoots: [],
			agentsRoots: [agentsDir],
			disabledSkillSources: [],
		});
		assert.deepEqual(saved.agentsRoots, [agentsDir]);
	}
	finally {
		rmSync(agentsDir, { recursive: true, force: true });
	}
});

test("store: agentsRoots 指向文件时报错（必须是目录）", (t) => {
	const { store } = setup(t);
	const dir = mkdtempSync(join(tmpdir(), "pscope-agents-file-"));
	const file = join(dir, "AGENTS.md");
	try {
		writeFileSync(file, "# x\n", "utf8");
		assert.throws(
			() => store.saveSkillSettings({ skillRoots: [], agentsRoots: [file], disabledSkillSources: [] }),
			(error) => error instanceof StoreError && error.code === "bad-request",
		);
	}
	finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("store: 旧 settings.json 缺少 agentsRoots 时按空列表读取", (t) => {
	const { store, dataDir } = setup(t);
	// 直接写一份旧格式文件，模拟升级前的数据。
	writeFileSync(join(dataDir, "settings.json"), JSON.stringify({
		skillRoots: [],
		disabledSkillSources: ["bundled"],
		updatedAt: "2026-01-01T00:00:00.000Z",
	}), "utf8");
	const read = store.getSkillSettings();
	assert.ok(read !== null, "旧文件应仍可读取");
	assert.deepEqual(read.agentsRoots, []);
	assert.deepEqual(read.disabledSkillSources, ["bundled"]);
});

test("store: 能力方案与会话覆盖支持 MCP server 停用名单", (t) => {
	const { store } = setup(t);
	const saved = store.savePlan({
		name: "停用 MCP",
		mcp: { mode: "all", servers: [], disabled: ["dw"], disabledTools: {} },
	});
	assert.deepEqual(saved.mcp.disabled, ["dw"]);
	const layer = store.setLayer({
		scope: "session",
		key: "mcp-off",
		planId: null,
		overrides: { mcp: { mode: "all", servers: [], disabled: ["dw", "gh"] } },
	});
	assert.deepEqual(layer.overrides.mcp.disabled, ["dw", "gh"]);
});

test("store: 同一 server 不能同时出现在 MCP 白名单与停用名单", (t) => {
	const { store } = setup(t);
	assertStoreError(
		() => store.savePlan({ name: "冲突", mcp: { mode: "only", servers: ["dw"], disabled: ["dw"] } }),
		"bad-request",
	);
});

test("ops: 影响会话生效配置的写入会通知运行时刷新", (t) => {
	const { dataDir, config, store } = setup(t);
	const handlers = new Map();
	let calls = 0;
	registerStoreOps(
		{ register: (op, handler) => handlers.set(op, handler) },
		{ dataDir, config, store, onConfigChanged: () => { calls += 1; } },
	);
	const call = (op, args = {}) => {
		const handler = handlers.get(op);
		assert.ok(handler !== undefined, `op 未注册：${op}`);
		return handler(args);
	};

	const prompt = call("prompt.create", { name: "草稿", body: "" }).item;
	assert.equal(calls, 0, "新建提示词不影响运行中会话，不应触发刷新");
	call("prompt.update", { id: prompt.id, patch: { body: "正文" } });
	assert.equal(calls, 1, "提示词正文会进入系统提示词，必须刷新");
	call("plan.save", { name: "新方案" });
	assert.equal(calls, 2, "能力方案会被未冻结会话实时继承，必须刷新");
	call("layer.set", { scope: "global", key: "global", planId: null, overrides: {} });
	assert.equal(calls, 3, "作用域层变化会改变继承来的配置，必须刷新");
});

test("store: 工作区层的项目 MCP 启动/连接状态可持久化", (t) => {
	const { dataDir, store } = setup(t);
	const fileHash = "a".repeat(64);
	const layer = store.setLayer({
		scope: "workspace",
		key: workspaceKey(dataDir),
		cwd: dataDir,
		planId: null,
		overrides: {
			projectMcp: {
				root: dataDir,
				fileHash,
				started: ["srv"],
				connected: ["srv"],
			},
		},
	});
	assert.deepEqual(layer.overrides.projectMcp, {
		root: dataDir,
		fileHash,
		started: ["srv"],
		connected: ["srv"],
	});
});

test("store: 项目 MCP 状态拒绝非法 hash", (t) => {
	const { dataDir, store } = setup(t);
	assertStoreError(
		() => store.setLayer({
			scope: "workspace",
			key: workspaceKey(dataDir),
			cwd: dataDir,
			planId: null,
			overrides: {
				projectMcp: { root: dataDir, fileHash: "nope", started: [], connected: [] },
			},
		}),
		"bad-request",
	);
});

test("store: 旧 settings.json 的 projectMcp.trusted 被忽略，只保留发现开关", (t) => {
	const { dataDir, store } = setup(t);
	writeFileSync(join(dataDir, "settings.json"), JSON.stringify({
		skillRoots: [],
		disabledSkillSources: [],
		updatedAt: "2026-01-01T00:00:00.000Z",
		projectMcp: {
			enabled: true,
			trusted: [{ root: dataDir, fileHash: "a".repeat(64), servers: ["srv"] }],
		},
	}));
	assert.deepEqual(store.getSkillSettings()?.projectMcp, { enabled: true });
});
