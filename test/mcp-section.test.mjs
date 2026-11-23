/**
 * MCP 段名解析测试。
 *
 * `mcp-client` 会为同一 server 贡献 `mcp:<server>` 与 `mcp:<server>:tools` 两种段，
 * 二者必须映射到同一个 server，否则禁用 server 时 on-demand 目录段会残留。
 *
 * 运行：node --test test/mcp-section.test.mjs（或 pnpm test）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mcpSectionServer } from "../src/runtime/session-runtime.ts";

test("mcp:<server> 解析出 server", () => {
	assert.equal(mcpSectionServer("mcp:github"), "github");
});

test("mcp:<server>:tools 解析出同一 server（回归：曾误判为 github:tools）", () => {
	assert.equal(mcpSectionServer("mcp:github:tools"), "github");
	assert.equal(mcpSectionServer("mcp:github:tools"), mcpSectionServer("mcp:github"));
});

test("server 名自身含冒号时保持原样", () => {
	assert.equal(mcpSectionServer("mcp:my:server"), "my:server");
});

test("非 MCP 段返回 undefined", () => {
	for (const name of ["harness:identity", "prompt-scope:profile", "tool:read", ""]) {
		assert.equal(mcpSectionServer(name), undefined, `段 ${JSON.stringify(name)} 不应被当成 MCP 段`);
	}
});

test("只有前缀没有 server 名时返回 undefined", () => {
	assert.equal(mcpSectionServer("mcp:"), undefined);
	assert.equal(mcpSectionServer("mcp::tools"), undefined);
});
