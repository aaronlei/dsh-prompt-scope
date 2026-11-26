/**
 * 共享 MCP 资源段的会话级过滤测试。
 *
 * `mcp-resource-servers` 是共享段，名字不带 `mcp:` 前缀；资源工具也没有
 * `mcp__<server>__` 前缀。本测试锁定这两处的过滤口径。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
	filterMcpResourceSection,
	MCP_RESOURCE_TOOLS,
	resourceToolServer,
} from "../src/runtime/mcp-resource-scope.ts";

const SECTION = (names) => `## MCP resource servers\n\nUse list_mcp_resources, list_mcp_resource_templates, or read_mcp_resource with one of these names as the server argument: ${JSON.stringify(names)}.`;

test("移除被禁用的 server，仅改名单数组", () => {
	const text = SECTION(["dw", "github"]);
	const result = filterMcpResourceSection(text, (name) => name !== "dw");
	assert.equal(result, SECTION(["github"]));
});

test("全部 server 被禁用时返回空串以撤回已准入段", () => {
	assert.equal(filterMcpResourceSection(SECTION(["dw"]), () => false), "");
});

test("没有禁用项时原文原样返回", () => {
	const text = SECTION(["dw", "github"]);
	assert.equal(filterMcpResourceSection(text, () => true), text);
});

test("名单为空或格式不符时不改动文本", () => {
	for (const text of [
		"## MCP resource servers\n\nNo servers.",
		"names: not-json",
		"names: [1, 2]",
	]) {
		assert.equal(filterMcpResourceSection(text, () => false), text);
	}
});

test("三个共享资源工具按 server 参数识别", () => {
	assert.deepEqual([...MCP_RESOURCE_TOOLS], [
		"list_mcp_resources",
		"list_mcp_resource_templates",
		"read_mcp_resource",
	]);
	assert.equal(resourceToolServer({ server: "dw" }), "dw");
	assert.equal(resourceToolServer({ server: "dw", uri: "x" }), "dw");
	assert.equal(resourceToolServer({ uri: "x" }), undefined);
	assert.equal(resourceToolServer({ server: 42 }), undefined);
	assert.equal(resourceToolServer(null), undefined);
	assert.equal(resourceToolServer("dw"), undefined);
});
