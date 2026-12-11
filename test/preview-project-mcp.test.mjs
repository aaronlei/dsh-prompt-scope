/**
 * 项目 MCP 的预览段过滤契约测试。
 *
 * 草稿里关掉、但当前已挂载的项目 server 不能真的断开（会让运行中的会话闪断），
 * 预览只把它的 `mcp:<server>` / `mcp:<server>:tools` 段从结果里排除；共享资源段
 * `mcp-resource-servers` 的 server 名单同步去掉它。
 *
 * 草稿里打开但未挂载的 server 由 `ProjectMcpRuntime.withPreviewServers()` 临时连接，
 * 走真实宿主装配（真机检查覆盖）；这里只验证纯过滤逻辑。
 *
 * 运行：node --test test/preview-project-mcp.test.mjs（或 pnpm test）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { previewPrompt } from "../src/runtime/inspect.ts";

/** 最小 runtime 桩件：只提供预览用到的 `context()`。 */
function fakeRuntime(sections) {
	return {
		context: () => ({
			systemPrompt: { assemble: async () => ({ sections }) },
		}),
	};
}

test("preview: hiddenMcpServers 排除该 server 的 instructions 段与工具段", async () => {
	const runtime = fakeRuntime([
		{ name: "mcp:laravel-boost", order: 3100, text: "### MCP server: laravel-boost\n\nBOOST" },
		{ name: "mcp:laravel-boost:tools", order: 3100, text: "BOOST TOOLS" },
		{ name: "mcp:datawarehouse", order: 3100, text: "DW" },
	]);
	const result = await previewPrompt(runtime, undefined, undefined, { hiddenMcpServers: ["laravel-boost"] });

	assert.deepEqual(result.sections.map((section) => section.name), ["mcp:datawarehouse"]);
	assert.ok(!result.rendered.includes("BOOST"), "被排除的 server 不应出现在渲染全文里");
	assert.ok(result.rendered.includes("DW"), "其它 server 的段照常保留");
});

test("preview: 共享资源段按 hiddenMcpServers 去掉 server 名", async () => {
	const text = 'Use list_mcp_resources with the server argument: ["laravel-boost", "dw"].';
	const runtime = fakeRuntime([{ name: "mcp-resource-servers", order: 3100, text }]);
	const result = await previewPrompt(runtime, undefined, undefined, { hiddenMcpServers: ["laravel-boost"] });

	assert.equal(result.sections[0].text, 'Use list_mcp_resources with the server argument: ["dw"].');
	assert.ok(result.rendered.includes('["dw"]'));
	assert.ok(!result.rendered.includes("laravel-boost"));
});

test("preview: 不传 hiddenMcpServers 时保持真实装配（不过滤）", async () => {
	const sections = [
		{ name: "mcp:laravel-boost", order: 3100, text: "BOOST" },
		{ name: "prompt-scope:profile", order: 3050, text: "PROFILE" },
	];
	const result = await previewPrompt(fakeRuntime(sections));
	assert.deepEqual(result.sections.map((section) => section.name), ["mcp:laravel-boost", "prompt-scope:profile"]);
	assert.ok(result.rendered.includes("BOOST"));
});
