/**
 * 追加 MCP 配置文件解析测试。
 *
 * 运行：node --test test/mcp-files.test.mjs（或 pnpm test）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mountNameOf, shouldMountExtraServer } from "../src/runtime/mcp-mount.ts";
import { readMcpFile, readMcpFiles } from "../src/runtime/mcp-files.ts";

/** 在临时目录写一个文件并返回路径。 */
function withFile(t, name, content) {
	const dir = mkdtempSync(join(tmpdir(), "pscope-mcp-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const file = join(dir, name);
	writeFileSync(file, content, "utf8");
	return file;
}

test("readMcpFile: 解析 YAML 的 stdio server 并补默认值", (t) => {
	const file = withFile(t, "mcp.yaml", [
		"servers:",
		"  github:",
		"    command: npx",
		'    args: ["-y", "server-github"]',
		"    env:",
		"      TOKEN: abc",
		"",
	].join("\n"));
	const result = readMcpFile(file);
	assert.equal(result.error, undefined);
	assert.equal(result.servers.length, 1);
	const [server] = result.servers;
	assert.equal(server.name, "github");
	assert.equal(server.config.transport, "stdio");
	assert.equal(server.config.command, "npx");
	assert.deepEqual(server.config.args, ["-y", "server-github"]);
	assert.deepEqual(server.config.env, { TOKEN: "abc" });
	// 连不上不应让插件加载失败。
	assert.equal(server.config.failOnStartupError, false);
});

test("readMcpFile: 有 url 时推断为 streamable-http", (t) => {
	const file = withFile(t, "mcp.yaml", [
		"servers:",
		"  remote:",
		"    url: https://example.com/mcp",
		"    headers:",
		'      Authorization: "Bearer x"',
		"",
	].join("\n"));
	const result = readMcpFile(file);
	assert.equal(result.error, undefined);
	assert.equal(result.servers[0].config.transport, "streamable-http");
	assert.equal(result.servers[0].config.url, "https://example.com/mcp");
});

test("readMcpFile: 解析 JSON 文件", (t) => {
	const file = withFile(t, "mcp.json", JSON.stringify({
		servers: { local: { command: "node", args: ["server.js"] } },
	}));
	const result = readMcpFile(file);
	assert.equal(result.error, undefined);
	assert.equal(result.servers[0].name, "local");
	assert.equal(result.servers[0].config.transport, "stdio");
});

test("readMcpFile: 缺少 servers 映射时报错而不是抛异常", (t) => {
	const file = withFile(t, "bad.yaml", "not-servers: 1\n");
	const result = readMcpFile(file);
	assert.equal(result.servers.length, 0);
	assert.match(result.error, /servers/);
});

test("readMcpFile: 语法错误时报错而不是抛异常", (t) => {
	const file = withFile(t, "broken.yaml", "servers: [unclosed\n");
	const result = readMcpFile(file);
	assert.equal(result.servers.length, 0);
	assert.match(result.error, /解析失败/);
});

test("readMcpFile: 文件不存在时报错而不是抛异常", () => {
	const result = readMcpFile("/nonexistent/path/mcp.yaml");
	assert.equal(result.servers.length, 0);
	assert.match(result.error, /读取失败/);
});

test("readMcpFile: 非法 server 名被拒绝，合法的仍保留", (t) => {
	const file = withFile(t, "mcp.yaml", [
		"servers:",
		'  "bad name!":',
		"    command: npx",
		"  good:",
		"    command: npx",
		"",
	].join("\n"));
	const result = readMcpFile(file);
	assert.equal(result.servers.length, 1);
	assert.equal(result.servers[0].name, "good");
	assert.match(result.error, /bad name!/);
});

test("readMcpFile: 缺少 command 与 url 的条目被拒绝", (t) => {
	const file = withFile(t, "mcp.yaml", [
		"servers:",
		"  empty:",
		"    args: []",
		"",
	].join("\n"));
	const result = readMcpFile(file);
	assert.equal(result.servers.length, 0);
	assert.match(result.error, /command 或 url/);
});

test("readMcpFiles: 后者覆盖同名前者，错误按文件归集", (t) => {
	const first = withFile(t, "a.yaml", [
		"servers:",
		"  shared:",
		"    command: first",
		"",
	].join("\n"));
	const second = withFile(t, "b.yaml", [
		"servers:",
		"  shared:",
		"    command: second",
		"",
	].join("\n"));
	const broken = withFile(t, "c.yaml", "servers: [unclosed\n");
	const result = readMcpFiles([first, second, broken]);
	assert.equal(result.servers.length, 1);
	assert.equal(result.servers[0].config.command, "second");
	assert.ok(result.errors[broken] !== undefined, "损坏的文件应记录错误");
	assert.equal(result.errors[first], undefined);
});

test("mountNameOf: 加 ps- 前缀，且不超过 32 字符", () => {
	assert.equal(mountNameOf("github"), "ps-github");
	const long = "a".repeat(60);
	const mounted = mountNameOf(long);
	assert.ok(mounted.startsWith("ps-"));
	assert.ok(mounted.length <= 32, `挂载名超长：${mounted}`);
});

test("mountNameOf: 非法字符被替换为短横线", () => {
	assert.equal(mountNameOf("a b.c"), "ps-a-b-c");
});

test("shouldMountExtraServer: 追加 server 默认不挂载，显式列出才挂载", () => {
	// 宿主 server 的语义是"白名单为空=全部启用"；追加项必须相反，
	// 否则加一个配置文件就会悄悄挂到所有会话上。
	assert.equal(shouldMountExtraServer([], "extraprobe"), false, "空名单时追加项不应挂载");
	assert.equal(shouldMountExtraServer(["other"], "extraprobe"), false, "只列了别的 server 时不应挂载");
	assert.equal(shouldMountExtraServer(["extraprobe"], "extraprobe"), true, "显式列出时应挂载");
	assert.equal(shouldMountExtraServer(["a", "extraprobe"], "extraprobe"), true, "名单中包含即可");
});
