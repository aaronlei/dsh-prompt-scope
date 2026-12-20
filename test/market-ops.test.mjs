/**
 * Skills 市场 op 测试：目录查询、安装/卸载、只读锁与运行时刷新通知。
 *
 * 运行：node --test test/market-ops.test.mjs（或 pnpm test）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createOpRegistry } from "../src/http.ts";
import { registerMarketOps } from "../src/runtime/market-ops.ts";
import { normalizeSkillMarketSource } from "../src/skill-market-source.ts";

/** 最小插件配置。 */
function baseConfig(overrides = {}) {
	return {
		storageDir: "",
		promptMode: "append",
		exposeTools: false,
		maxBackups: 5,
		locked: false,
		ignoreAgentsMd: true,
		sessionCacheMax: 200,
		disabledSkillSources: [],
		disabledInstructionSources: [],
		pendingSelectionTtlMs: 120_000,
		extraSkillRoots: [],
		extraAgentsRoots: [],
		...overrides,
	};
}

/** 搭一个 op 注册表与依赖。 */
function setup({ locked = false } = {}) {
	const dir = mkdtempSync(join(tmpdir(), "pscope-market-ops-"));
	const lib = join(dir, "lib");
	mkdirSync(join(lib, "alpha"), { recursive: true });
	writeFileSync(join(lib, "alpha", "SKILL.md"), "---\nname: alpha-skill\ndescription: Alpha skill\n---\nbody\n", "utf8");
	const dataDir = join(dir, "data");
	mkdirSync(dataDir, { recursive: true });
	const source = normalizeSkillMarketSource({ kind: "local", location: lib });
	let refreshes = 0;
	const settings = {
		skillRoots: [],
		agentsRoots: [],
		disabledSkillSources: [],
		disabledInstructionSources: [],
		disabledPluginToolSources: [],
		projectMcp: { enabled: false },
		skillMarkets: [source],
		updatedAt: "2026-01-01T00:00:00.000Z",
	};
	const store = { getSkillSettings: () => settings };
	const registry = createOpRegistry();
	registerMarketOps(registry, {
		dataDir,
		config: baseConfig({ locked }),
		store,
		runtime: { refreshAllSkillCatalogs: () => { refreshes += 1; } },
	});
	const call = async (op, args = {}) => {
		const handler = registry.get(op);
		if (handler === undefined) throw new Error(`missing op ${op}`);
		return await handler(args);
	};
	return { dir, dataDir, source, settings, registry, call, refreshes: () => refreshes, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

test("market ops: 注册目录、安装与卸载 op，并在写操作后刷新技能目录", async () => {
	const ctx = setup();
	try {
		assert.deepEqual(ctx.registry.list(), ["market.catalog", "market.detail", "market.install", "market.installed", "market.uninstall"]);
		assert.deepEqual(await ctx.call("market.installed"), { items: [] });
		const catalog = await ctx.call("market.catalog", { sourceId: ctx.source.id, page: 1, pageSize: 10 });
		assert.equal(catalog.source.id, ctx.source.id);
		assert.equal(catalog.page, 1);
		assert.equal(catalog.pageSize, 10);
		assert.equal(catalog.total, 1);
		assert.deepEqual(catalog.items.map((item) => item.name), ["alpha-skill"]);
		assert.equal(catalog.items[0].installed, false);
		const detail = await ctx.call("market.detail", { sourceId: ctx.source.id, skillId: "alpha" });
		assert.match(detail.skillMd, /name: alpha-skill/);
		assert.deepEqual(detail.files, ["SKILL.md"]);

		const installed = await ctx.call("market.install", { sourceId: ctx.source.id, skillId: "alpha" });
		assert.equal(installed.item.name, "alpha-skill");
		assert.ok(existsSync(join(ctx.dataDir, "skills", "alpha-skill", "SKILL.md")));
		assert.equal(ctx.refreshes(), 1, "安装后应刷新技能目录");
		const installedList = await ctx.call("market.installed");
		assert.deepEqual(installedList.items.map((item) => item.name), ["alpha-skill"]);

		await assert.rejects(
			() => ctx.call("market.install", { sourceId: ctx.source.id, skillId: "alpha" }),
			(error) => error?.code === "conflict",
		);
		await ctx.call("market.install", { sourceId: ctx.source.id, skillId: "alpha", overwrite: true });
		assert.equal(ctx.refreshes(), 2);

		await ctx.call("market.uninstall", { name: "alpha-skill" });
		assert.equal(ctx.refreshes(), 3, "卸载后应刷新技能目录");
		assert.deepEqual((await ctx.call("market.installed")).items, []);
	}
	finally { ctx.cleanup(); }
});

test("market ops: 未知来源返回 not-found，参数非法返回 bad-request", async () => {
	const ctx = setup();
	try {
		await assert.rejects(() => ctx.call("market.catalog", { sourceId: "market-missing000" }), (error) => error?.code === "not-found");
		await assert.rejects(() => ctx.call("market.catalog", {}), (error) => error?.code === "bad-request");
		await assert.rejects(() => ctx.call("market.catalog", { sourceId: ctx.source.id, page: 0 }), (error) => error?.code === "bad-request");
		await assert.rejects(() => ctx.call("market.catalog", { sourceId: ctx.source.id, pageSize: 201 }), (error) => error?.code === "bad-request");
		await assert.rejects(() => ctx.call("market.install", { sourceId: ctx.source.id }), (error) => error?.code === "bad-request");
		await assert.rejects(() => ctx.call("market.detail", { sourceId: "market-missing000", skillId: "alpha" }), (error) => error?.code === "not-found");
		await assert.rejects(() => ctx.call("market.detail", { sourceId: ctx.source.id }), (error) => error?.code === "bad-request");
		await assert.rejects(() => ctx.call("market.uninstall", { name: "../x" }), (error) => error?.code === "bad-request");
	}
	finally { ctx.cleanup(); }
});

test("market ops: locked 时拒绝安装与卸载，读取仍可用", async () => {
	const ctx = setup({ locked: true });
	try {
		const catalog = await ctx.call("market.catalog", { sourceId: ctx.source.id });
		assert.equal(catalog.items.length, 1);
		const detail = await ctx.call("market.detail", { sourceId: ctx.source.id, skillId: "alpha" });
		assert.match(detail.skillMd, /name: alpha-skill/);
		await assert.rejects(() => ctx.call("market.install", { sourceId: ctx.source.id, skillId: "alpha" }), (error) => error?.code === "locked");
		await assert.rejects(() => ctx.call("market.uninstall", { name: "alpha-skill" }), (error) => error?.code === "locked");
		assert.equal(ctx.refreshes(), 0);
	}
	finally { ctx.cleanup(); }
});

test("market ops: 来源改名后已安装技能展示新的来源名称", async () => {
	const ctx = setup();
	try {
		await ctx.call("market.install", { sourceId: ctx.source.id, skillId: "alpha" });
		const before = (await ctx.call("market.installed")).items[0];
		assert.equal(before.sourceName, ctx.source.name);
		// 改名不改变来源 id；settings.save 之后重新查询应展示新名称。
		ctx.settings.skillMarkets = [{ ...ctx.source, name: "改名后的技能库" }];
		const after = (await ctx.call("market.installed")).items[0];
		assert.equal(after.sourceName, "改名后的技能库");
	}
	finally { ctx.cleanup(); }
});
