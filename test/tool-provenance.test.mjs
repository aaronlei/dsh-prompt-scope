/**
 * 插件工具归属增强测试：字面量工具名扫描、运行时注册捕获与分层优先级。
 *
 * 运行：node --test test/tool-provenance.test.mjs（或 pnpm test）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pluginToolSources, resetPluginInventoryCache } from "../src/runtime/plugin-inventory.ts";
import { installToolProvenanceCapture, RuntimeToolProvenance } from "../src/runtime/tool-provenance.ts";
import { scanToolNames } from "../src/runtime/tool-scan.ts";

/** 造一个带 lib/index.js 的临时插件包目录。 */
function packageDir(t, source) {
	const dir = mkdtempSync(join(tmpdir(), "pscope-tool-provenance-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	mkdirSync(join(dir, "lib"), { recursive: true });
	writeFileSync(join(dir, "lib", "index.js"), source, "utf8");
	return dir;
}

test("tool-scan: 只提取 defineTool 字面量工具名，忽略注释、字符串与嵌套属性", () => {
	const source = [
		'// defineTool({ name: "commented_out" })',
		'/* defineTool({ name: "block_commented" }) */',
		'const text = "defineTool({ name: \'quoted_out\' })";',
		'const re = /defineTool\\(\\{ name: "regex_out" \\}\\)/;',
		'import { defineTool as makeTool } from "@deepseek-ai/dsh-tools";',
		'const a = makeTool({ name: "ego_status", description: "x", parameters: { name: { type: "string" } } });',
		'const b = defineTool({',
		'  description: "x",',
		'  name: \'ego_captcha\',',
		'  output: { schema: { type: "string" }, render: () => [] },',
		'});',
		'const c = defineTool({ name: `ego_${suffix}` });',
		'const d = defineTool({ description: "no name" });',
		'const wrapped = (opts) => opts;',
		'const e = wrapped({ name: "ego_click", description: "x", buildScript: () => "" });',
		'const record = { name: "not_a_tool", description: "just a record" };',
		'const command = { name: "workbuddy", description: "x", handler: () => {} };',
	].join("\n");
	assert.deepEqual(scanToolNames(source).sort(), ["ego_captcha", "ego_click", "ego_status"]);
});

test("tool-provenance: 包装 register 记录调用方入口包名，并按 disposer 回收", () => {
	const calls = [];
	const original = function (tool, options) {
		calls.push({ tool: tool.name, caller: this.ctx?.fiber?.entry?.options?.name });
		assert.equal(typeof options?.when, "function", "其余参数必须原样转发");
		return () => { calls.push({ disposed: tool.name }); };
	};
	const raw = { register: original };
	const capture = installToolProvenanceCapture({ tools: raw });
	const caller = { ctx: { fiber: { entry: { options: { name: "dsh-ego-browser" } } } } };
	const dispose = raw.register.call(caller, { name: "ego_status" }, { when: () => true });
	assert.equal(capture.provenance.packageOf("ego_status"), "dsh-ego-browser");
	assert.equal(calls[0].caller, "dsh-ego-browser");

	// 没有 Loader 入口的编程式注册不算归属，但原 register 仍要正常执行。
	const anonymous = raw.register.call({ ctx: {} }, { name: "ephemeral_tool" }, { when: () => true });
	assert.equal(capture.provenance.packageOf("ephemeral_tool"), undefined);
	assert.equal(calls[1].caller, undefined);
	anonymous();

	dispose();
	assert.equal(capture.provenance.packageOf("ego_status"), undefined);
	capture.dispose();
	assert.equal(Object.getOwnPropertyDescriptor(raw, "register")?.value, original, "卸载应恢复原 register");
});

test("tool-provenance: 同名后注册覆盖，释放后回退到先前注册", () => {
	const provenance = new RuntimeToolProvenance();
	const releaseA = provenance.record("t", "pkg-a");
	const releaseB = provenance.record("t", "pkg-b");
	assert.equal(provenance.packageOf("t"), "pkg-b");
	releaseB();
	assert.equal(provenance.packageOf("t"), "pkg-a");
	releaseA();
	assert.equal(provenance.packageOf("t"), undefined);
});

test("plugin-inventory: 静态扫描包内 defineTool 字面量即可归属，无需包名规则", (t) => {
	const dir = packageDir(t, [
		'import { defineTool } from "@deepseek-ai/dsh-tools";',
		'export const t = defineTool({ name: "ego_status", description: "x", output: { schema: { type: "string" }, render: () => [] } });',
	].join("\n"));
	resetPluginInventoryCache();
	t.after(() => resetPluginInventoryCache());
	const packages = [{ packageName: "dsh-ego-browser", version: "0.17.3", path: dir, origin: "profile" }];
	const runtime = {
		disabledPluginToolSources: () => [],
		context: () => ({ tools: { getAll: () => [] } }),
	};
	const items = pluginToolSources(runtime, packages, [{ name: "ego_status", description: "x" }]);
	assert.equal(items.length, 1);
	assert.equal(items[0].key, "dsh-ego-browser");
	assert.equal(items[0].plugin?.packageName, "dsh-ego-browser");
	assert.equal(items[0].builtin, false);
});

test("plugin-inventory: 运行时捕获优先于静态扫描与名称启发式", (t) => {
	const staticDir = packageDir(t, [
		'import { defineTool } from "@deepseek-ai/dsh-tools";',
		'export const t = defineTool({ name: "ego_status", description: "x", output: { schema: { type: "string" }, render: () => [] } });',
	].join("\n"));
	resetPluginInventoryCache();
	t.after(() => resetPluginInventoryCache());
	const packages = [
		{ packageName: "dsh-runtime-owner", version: "1.0.0", path: join(staticDir, "missing"), origin: "profile" },
		{ packageName: "dsh-static-owner", version: "1.0.0", path: staticDir, origin: "profile" },
	];
	const provenance = new RuntimeToolProvenance();
	provenance.record("ego_status", "dsh-runtime-owner");
	const runtime = {
		disabledPluginToolSources: () => [],
		context: () => ({ tools: { getAll: () => [] } }),
		toolProvenance: () => provenance,
	};
	const items = pluginToolSources(runtime, packages, [{ name: "ego_status", description: "x" }]);
	assert.equal(items.length, 1);
	assert.equal(items[0].key, "dsh-runtime-owner");
	assert.equal(items[0].plugin?.packageName, "dsh-runtime-owner");
});
