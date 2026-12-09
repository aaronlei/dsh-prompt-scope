/**
 * 项目 `.mcp.json` 发现与映射测试。
 *
 * 运行：node --test test/project-mcp.test.mjs（或 pnpm test）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findProjectMcpFile, parseProjectMcp } from "../src/runtime/project-mcp.ts";

/** 建临时目录，测试结束自动清理。 */
function setup(t) {
	const root = mkdtempSync(join(tmpdir(), "pscope-project-mcp-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	return root;
}

/** 写文件（自动建父目录）。 */
function write(root, relative, content) {
	const file = join(root, relative);
	mkdirSync(join(file, ".."), { recursive: true });
	writeFileSync(file, content, "utf8");
	return file;
}

/** 解析一份内容。 */
function parse(servers, file = "/repo/.mcp.json", cwd = "/repo") {
	return parseProjectMcp(JSON.stringify({ mcpServers: servers }), file, cwd);
}

test("project-mcp: findProjectMcpFile 优先当前目录，其次向上", (t) => {
	const root = setup(t);
	write(root, "app/src/index.ts", "");
	assert.equal(findProjectMcpFile(join(root, "app/src")), undefined);
	const file = write(root, "app/.mcp.json", "{}");
	assert.equal(findProjectMcpFile(join(root, "app/src")), file);
	const nested = write(root, "app/src/.mcp.json", "{}");
	assert.equal(findProjectMcpFile(join(root, "app/src")), nested);
});

test("project-mcp: 遇到 .git 后不再向父目录找", (t) => {
	const root = setup(t);
	write(root, ".mcp.json", "{}");
	mkdirSync(join(root, "repo/.git"), { recursive: true });
	write(root, "repo/src/a.ts", "");
	assert.equal(findProjectMcpFile(join(root, "repo/src")), undefined);
});

test("project-mcp: 映射 stdio 与默认值", () => {
	const discovery = parse({
		boost: { command: "php", args: ["artisan", "boost:mcp"], env: { APP_ENV: "local" } },
	});
	assert.equal(discovery.items.length, 1);
	const item = discovery.items[0];
	assert.equal(item.name, "boost");
	assert.equal(item.transport, "stdio");
	assert.equal(item.reason, undefined);
	assert.deepEqual(item.config, {
		transport: "stdio",
		serverName: "boost",
		command: "php",
		args: ["artisan", "boost:mcp"],
		env: { APP_ENV: "local" },
		// 未声明 cwd 时用会话 cwd。
		cwd: "/repo",
		failOnStartupError: true,
	});
	assert.equal(item.target, "php artisan boost:mcp");
});

test("project-mcp: 相对 cwd 按 .mcp.json 所在目录解析", () => {
	const discovery = parse({
		srv: { command: "node", cwd: "tools" },
	}, "/repo/sub/.mcp.json", "/session/cwd");
	assert.equal(discovery.root, "/repo/sub");
	assert.equal(discovery.items[0].config.cwd, "/repo/sub/tools");
});

test("project-mcp: 映射 streamable-http 静态 headers", () => {
	const discovery = parse({
		remote: { type: "http", url: "https://example.com/mcp", headers: { Authorization: "Bearer abc" } },
		also: { type: "streamable-http", url: "http://127.0.0.1:3000/mcp" },
	});
	const remote = discovery.items.find((item) => item.name === "remote");
	const also = discovery.items.find((item) => item.name === "also");
	assert.deepEqual(remote.config, {
		transport: "streamable-http",
		serverName: "remote",
		url: "https://example.com/mcp",
		headers: { Authorization: "Bearer abc" },
		failOnStartupError: true,
	});
	assert.deepEqual(also.config, {
		transport: "streamable-http",
		serverName: "also",
		url: "http://127.0.0.1:3000/mcp",
		headers: {},
		failOnStartupError: true,
	});
});

test("project-mcp: 非法或不支持的声明给出原因且不产出 config", () => {
	const discovery = parse({
		"bad name": { command: "node" },
		"no-command": { args: ["x"] },
		"bad-args": { command: "node", args: "x" },
		"bad-env": { command: "node", env: { A: 1 } },
		"bad-url": { type: "http", url: "ftp://example.com" },
		"bad-headers": { type: "http", url: "https://example.com", headers: { A: 1 } },
		"templated": { command: "node", args: ["${TOKEN}"] },
		"sse-server": { type: "sse", url: "https://example.com/sse" },
	});
	assert.deepEqual(
		discovery.items.map((item) => item.name),
		["bad name", "no-command", "bad-args", "bad-env", "bad-url", "bad-headers", "templated", "sse-server"],
	);
	for (const item of discovery.items) {
		assert.equal(item.config, undefined, `${item.name} 不应产出可挂载配置`);
		assert.equal(typeof item.reason, "string", `${item.name} 应说明原因`);
	}
});

test("project-mcp: 文件级错误单独返回", () => {
	assert.equal(parseProjectMcp("{not json", "/repo/.mcp.json", "/repo").error.includes("JSON 解析失败"), true);
	assert.equal(parseProjectMcp("[]", "/repo/.mcp.json", "/repo").error, "顶层必须是对象");
	assert.equal(parseProjectMcp("{}", "/repo/.mcp.json", "/repo").error, "缺少 mcpServers 对象");
});

test("project-mcp: hash 随内容变化，用于让旧信任失效", () => {
	const first = parseProjectMcp(JSON.stringify({ mcpServers: { a: { command: "node" } } }), "/repo/.mcp.json", "/repo");
	const second = parseProjectMcp(JSON.stringify({ mcpServers: { a: { command: "node", args: ["--x"] } } }), "/repo/.mcp.json", "/repo");
	assert.match(first.hash, /^[0-9a-f]{64}$/);
	assert.notEqual(first.hash, second.hash);
	assert.equal(first.root, "/repo");
	assert.equal(first.file, "/repo/.mcp.json");
});
