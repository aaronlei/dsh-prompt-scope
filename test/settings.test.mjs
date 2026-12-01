/**
 * 技能来源设置：持久化、校验与部署配置合并。
 *
 * 运行：node --test test/settings.test.mjs（或 pnpm test）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PromptScopeStore } from "../src/store/store.ts";
import { StoreError } from "../src/store/validate.ts";
import { mergeSkillSources, mergeSkillSourceLabels } from "../src/runtime/settings.ts";

/** 最小插件配置。 */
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
	openaiSkills: true,
	extraSkillRoots: [],
};

/** 建一个临时数据目录。 */
function withStore(fn, config = {}) {
	const root = mkdtempSync(join(tmpdir(), "pscope-settings-"));
	const store = new PromptScopeStore(root, { ...BASE_CONFIG, ...config });
	try {
		fn(store, root);
	}
	finally {
		rmSync(root, { recursive: true, force: true });
	}
}

/** 建一个可用的技能根目录。 */
function makeRoot(base, name) {
	const root = join(base, name);
	mkdirSync(root, { recursive: true });
	return root;
}

/** 断言抛 StoreError 且 code 匹配。 */
function throwsCode(fn, code) {
	assert.throws(fn, (error) => error instanceof StoreError && error.code === code);
}

test("settings: 未保存时读取 null", () => {
	withStore((store) => {
		assert.equal(store.getSkillSettings(), null);
	});
});

test("settings: 保存后读取，路径规范化为绝对路径", () => {
	withStore((store, root) => {
		const skillRoot = makeRoot(root, "skills-a");
		// 旧客户端仍会传 openaiSkills：接受但不再落盘（该开关已移除）。
		const saved = store.saveSkillSettings({
			openaiSkills: false,
			skillRoots: [skillRoot],
			disabledSkillSources: ["openai-user"],
		});
		assert.equal(Object.hasOwn(saved, "openaiSkills"), false, "废弃字段不应写回磁盘");
		assert.deepEqual(saved.skillRoots, [skillRoot]);
		assert.deepEqual(saved.disabledSkillSources, ["openai-user"]);
		assert.equal(typeof saved.updatedAt, "string");
		assert.deepEqual(store.getSkillSettings(), saved);
	});
});

test("settings: 相对路径、缺失目录、文件路径与未知字段被拒绝", () => {
	withStore((store, root) => {
		throwsCode(() => store.saveSkillSettings({
			openaiSkills: true,
			skillRoots: ["./relative"],
			disabledSkillSources: [],
		}), "bad-request");
		throwsCode(() => store.saveSkillSettings({
			openaiSkills: true,
			skillRoots: [join(root, "missing")],
			disabledSkillSources: [],
		}), "bad-request");
		const file = join(root, "not-a-dir");
		writeFileSync(file, "x", "utf8");
		throwsCode(() => store.saveSkillSettings({
			openaiSkills: true,
			skillRoots: [file],
			disabledSkillSources: [],
		}), "bad-request");
		throwsCode(() => store.saveSkillSettings({
			openaiSkills: true,
			skillRoots: [],
			disabledSkillSources: [],
			unknown: true,
		}), "bad-request");
	});
});

test("settings: 重复路径去重，非法来源标签被拒绝", () => {
	withStore((store, root) => {
		const skillRoot = makeRoot(root, "skills-a");
		const saved = store.saveSkillSettings({
			openaiSkills: true,
			skillRoots: [skillRoot, skillRoot],
			disabledSkillSources: ["openai-user", "openai-user"],
		});
		assert.deepEqual(saved.skillRoots, [skillRoot]);
		assert.deepEqual(saved.disabledSkillSources, ["openai-user"]);
		throwsCode(() => store.saveSkillSettings({
			openaiSkills: true,
			skillRoots: [],
			disabledSkillSources: ["Bad Source!"],
		}), "bad-request");
	});
});

test("settings: 按字段部分更新，任一页签保存不清空另一页签的配置", () => {
	withStore((store, root) => {
		const skillRoot = makeRoot(root, "skills-a");
		const agentsRoot = makeRoot(root, "agents-a");
		store.saveSkillSettings({ skillRoots: [skillRoot], disabledSkillSources: ["bundled"] });
		// 「指令来源」页签只提交指令文件目录。
		const saved = store.saveSkillSettings({ agentsRoots: [agentsRoot] });
		assert.deepEqual(saved.skillRoots, [skillRoot], "保存指令目录不应清空技能根");
		assert.deepEqual(saved.agentsRoots, [agentsRoot]);
		assert.deepEqual(saved.disabledSkillSources, ["bundled"], "保存指令目录不应清空排除来源");
		// 「技能来源」页签只提交技能根与排除来源。
		const back = store.saveSkillSettings({ skillRoots: [], disabledSkillSources: [] });
		assert.deepEqual(back.agentsRoots, [agentsRoot], "保存技能来源不应清空指令目录");
	});
});

test("settings: locked 时拒绝写入，读取仍可用", () => {
	withStore((store) => {
		assert.equal(store.getSkillSettings(), null);
		throwsCode(() => store.saveSkillSettings({
			openaiSkills: true,
			skillRoots: [],
			disabledSkillSources: [],
		}), "locked");
	}, { locked: true });
});

test("settings: 损坏文件读取为 null 且不抛错", () => {
	withStore((store, root) => {
		writeFileSync(join(root, "settings.json"), "{not-json", "utf8");
		const warnings = [];
		const original = console.warn;
		console.warn = (message) => warnings.push(String(message));
		try {
			assert.equal(store.getSkillSettings(), null);
		}
		finally {
			console.warn = original;
		}
		assert.equal(warnings.length, 1);
		assert.match(warnings[0], /settings\.json/);
	});
});

test("settings: purgeAll 同时清理 settings.json", () => {
	withStore((store, root) => {
		store.saveSkillSettings({
			openaiSkills: true,
			skillRoots: [],
			disabledSkillSources: [],
		});
		assert.equal(existsSync(join(root, "settings.json")), true);
		store.purgeAll();
		assert.equal(existsSync(join(root, "settings.json")), false);
		assert.equal(store.getSkillSettings(), null);
	});
});

test("mergeSkillSources: 用户设置覆盖排除来源，根合并去重", () => {
	const config = {
		extraSkillRoots: ["/deployment/skills"],
		extraAgentsRoots: [],
		disabledSkillSources: ["bundled"],
	};
	assert.deepEqual(mergeSkillSources(config, null), {
		extraRoots: ["/deployment/skills"],
		extraAgentsRoots: [],
		disabledSkillSources: ["bundled"],
	});
	assert.deepEqual(mergeSkillSources(config, {
		skillRoots: ["/user/skills", "/deployment/skills"],
		agentsRoots: [],
		disabledSkillSources: [],
		updatedAt: "2026-01-01T00:00:00.000Z",
	}), {
		extraRoots: ["/deployment/skills", "/user/skills"],
		extraAgentsRoots: [],
		disabledSkillSources: [],
	});
});

test("mergeSkillSources: 两组追加路径各自合并去重，互不干扰", () => {
	const config = {
		extraSkillRoots: ["/deploy/skills"],
		extraAgentsRoots: ["/deploy/agents"],
		disabledSkillSources: [],
	};
	const merged = mergeSkillSources(config, {
		skillRoots: ["/user/skills"],
		agentsRoots: ["/deploy/agents", "/user/agents"],
		disabledSkillSources: [],
		updatedAt: "2026-01-01T00:00:00.000Z",
	});
	assert.deepEqual(merged.extraRoots, ["/deploy/skills", "/user/skills"]);
	// 部署项排在前且去重：/deploy/agents 重复出现只保留一次。
	assert.deepEqual(merged.extraAgentsRoots, ["/deploy/agents", "/user/agents"]);
});

test("mergeSkillSourceLabels: 固定标签与发现标签排序去重", () => {
	const labels = mergeSkillSourceLabels(["custom-remote", "openai-user"]);
	assert.deepEqual(labels, [...new Set(labels)].sort());
	assert.ok(labels.includes("openai-user"));
	assert.ok(labels.includes("openai-project"));
	assert.ok(labels.includes("bundled"));
	assert.ok(labels.includes("custom-remote"));
});
