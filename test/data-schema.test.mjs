/**
 * 数据目录 schema 版本检测测试。
 *
 * 覆盖：全新目录补写版本、旧版结构告警、版本过高/过低、版本标记损坏，
 * 以及旧结构目录里正常数据不被误判。
 *
 * 运行：node --test test/data-schema.test.mjs（或 pnpm test）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	DATA_SCHEMA_VERSION,
	DATA_STATE_FILE,
	dataSchemaWarning,
	inspectDataSchema,
	writeDataSchema,
} from "../src/store/schema.ts";
import { PromptScopeStore } from "../src/store/store.ts";

/** 基线配置。 */
const BASE_CONFIG = {
	storageDir: "",
	promptMode: "append",
	exposeTools: false,
	maxBackups: 5,
	locked: false,
	ignoreAgentsMd: true,
};

/** 建临时数据目录，测试结束自动清理。 */
function setup(t) {
	const dataDir = mkdtempSync(join(tmpdir(), "pscope-schema-"));
	t.after(() => rmSync(dataDir, { recursive: true, force: true }));
	return dataDir;
}

/** 写一个 JSON 文件，自动建父目录。 */
function writeJson(dataDir, relativePath, value) {
	const file = join(dataDir, relativePath);
	mkdirSync(join(dataDir, relativePath, ".."), { recursive: true });
	writeFileSync(file, JSON.stringify(value));
	return file;
}

/** 一份 0.2.3 当前格式的人设档案。 */
function currentPrompt(id) {
	return {
		id,
		name: id,
		description: "",
		placement: {
			prefix: { action: "keep", body: "" },
			profile: { enabled: true, body: "body" },
			suffix: { action: "keep", body: "" },
		},
		body: "body",
		mode: "append",
		tags: [],
		createdAt: "2026-01-01T00:00:00.000Z",
		updatedAt: "2026-01-01T00:00:00.000Z",
	};
}

/** 一份 0.2.3 当前格式的能力方案。 */
function currentPlan(id) {
	return {
		id,
		name: id,
		description: "",
		promptId: null,
		skills: { enabled: [], disabled: [] },
		mcp: { mode: "all", servers: [], disabled: [], disabledTools: {} },
		pluginTools: { mode: "all", groups: [], disabled: [], disabledTools: {} },
		createdAt: "2026-01-01T00:00:00.000Z",
		updatedAt: "2026-01-01T00:00:00.000Z",
	};
}

test("schema: 全新目录视为 fresh，补写版本后可读回 current", (t) => {
	const dataDir = setup(t);
	assert.deepEqual(inspectDataSchema(dataDir), { kind: "fresh" });
	writeDataSchema(dataDir);
	assert.deepEqual(inspectDataSchema(dataDir), { kind: "current", version: DATA_SCHEMA_VERSION });
	const state = JSON.parse(readFileSync(join(dataDir, DATA_STATE_FILE), "utf8"));
	assert.equal(state.schemaVersion, DATA_SCHEMA_VERSION);
	assert.match(state.updatedAt, /^\d{4}-\d{2}-\d{2}T/);
});

test("schema: 无版本标记但已是当前结构的数据目录按 fresh 补写（不误报旧版本）", (t) => {
	const dataDir = setup(t);
	writeJson(dataDir, "prompts/alpha.json", currentPrompt("alpha"));
	writeJson(dataDir, "plans/base.json", currentPlan("base"));
	writeJson(dataDir, "layers/global-global.json", {
		scope: "global", key: "global", planId: null, overrides: {},
		updatedAt: "2026-01-01T00:00:00.000Z",
	});
	assert.deepEqual(inspectDataSchema(dataDir), { kind: "fresh" });
	assert.equal(dataSchemaWarning({ kind: "fresh" }), undefined);
});

test("schema: 旧版结构（缺 placement / 缺 pluginTools / presets 目录 / presetId）告警过旧", (t) => {
	const dataDir = setup(t);
	writeJson(dataDir, "prompts/legacy.json", { ...currentPrompt("legacy"), placement: undefined });
	writeJson(dataDir, "plans/legacy.json", { ...currentPlan("legacy"), pluginTools: undefined });
	writeJson(dataDir, "layers/global-global.json", {
		scope: "global", key: "global", presetId: null, overrides: {},
		updatedAt: "2026-01-01T00:00:00.000Z",
	});
	mkdirSync(join(dataDir, "presets"), { recursive: true });
	writeFileSync(join(dataDir, "presets", "old.json"), JSON.stringify({}));

	const status = inspectDataSchema(dataDir);
	assert.equal(status.kind, "outdated");
	assert.ok(status.evidence.some((item) => item === "presets/"), "应记录 presets/ 目录");
	assert.ok(status.evidence.some((item) => item.startsWith("prompts/")), "应记录旧版提示词");
	assert.ok(status.evidence.some((item) => item.startsWith("plans/")), "应记录旧版方案");
	assert.ok(status.evidence.some((item) => item.startsWith("layers/")), "应记录旧版作用域层");
	const warning = dataSchemaWarning(status);
	assert.ok(warning.includes("数据版本过旧"));
	assert.ok(warning.includes("迁移或清空"));
});

test("schema: 旧结构目录里的当前格式数据仍可正常读取（不被误判损坏）", (t) => {
	const dataDir = setup(t);
	writeJson(dataDir, "prompts/alpha.json", currentPrompt("alpha"));
	writeJson(dataDir, "plans/legacy.json", { ...currentPlan("legacy"), pluginTools: undefined });
	writeJson(dataDir, "plans/base.json", currentPlan("base"));
	const status = inspectDataSchema(dataDir);
	assert.equal(status.kind, "outdated");
	assert.deepEqual(status.evidence, ["plans/legacy.json"]);

	const store = new PromptScopeStore(dataDir, { ...BASE_CONFIG });
	assert.deepEqual(store.listPrompts().map((item) => item.id), ["alpha"]);
	// 旧结构方案被忽略，但同目录的当前格式方案照常读取。
	assert.deepEqual(store.listPlans().map((item) => item.id), ["base"]);
});

test("schema: schemaVersion 低于当前版本告警过旧", (t) => {
	const dataDir = setup(t);
	writeJson(dataDir, DATA_STATE_FILE, { schemaVersion: 0, updatedAt: "2026-01-01T00:00:00.000Z" });
	const status = inspectDataSchema(dataDir);
	assert.deepEqual(status, { kind: "legacy", version: 0 });
	const warning = dataSchemaWarning(status);
	assert.ok(warning.includes("数据版本过旧"));
	assert.ok(warning.includes("schemaVersion=0"));
});

test("schema: schemaVersion 高于当前版本提示插件需升级", (t) => {
	const dataDir = setup(t);
	writeJson(dataDir, DATA_STATE_FILE, { schemaVersion: DATA_SCHEMA_VERSION + 1, updatedAt: "2026-01-01T00:00:00.000Z" });
	const status = inspectDataSchema(dataDir);
	assert.deepEqual(status, { kind: "newer", version: DATA_SCHEMA_VERSION + 1 });
	const warning = dataSchemaWarning(status);
	assert.ok(warning.includes("数据版本过新"));
	assert.ok(warning.includes("升级插件"));
});

test("schema: 版本标记损坏时明确告警（非法 JSON / 缺 schemaVersion）", (t) => {
	const dataDir = setup(t);
	writeFileSync(join(dataDir, DATA_STATE_FILE), "{ not json");
	const broken = inspectDataSchema(dataDir);
	assert.equal(broken.kind, "corrupt");
	assert.ok(dataSchemaWarning(broken).includes("数据版本标记损坏"));

	writeJson(dataDir, DATA_STATE_FILE, { updatedAt: "2026-01-01T00:00:00.000Z" });
	const missing = inspectDataSchema(dataDir);
	assert.equal(missing.kind, "corrupt");
	assert.ok(dataSchemaWarning(missing).includes("schemaVersion"));
});
