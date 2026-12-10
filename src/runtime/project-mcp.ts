/**
 * 项目 `.mcp.json` 的发现、解析与映射。
 *
 * 只做纯函数：不连接、不写盘、不读本插件设置。调用方负责：
 *   - 用 {@link findProjectMcpFile} 定位项目文件；
 *   - 读取文本后交给 {@link parseProjectMcp}；
 *   - 按用户的显式确认决定是否连接（这里不自动执行任何命令）。
 *
 * 支持的范围：
 *   - stdio（`command` / `args` / `env` / `cwd`）；
 *   - streamable-http（`url` / 静态 `headers`）。
 * 不支持：`sse` 等其它 transport、OAuth 授权、`${...}` 变量/凭据展开。
 * 这些项会以 `reason` 标记，面板只展示、不挂载。
 *
 * @module dsh-prompt-scope/runtime/project-mcp
 */
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import type { ConfigInput } from "@deepseek-ai/dsh-mcp-client";
import { isPlainObject } from "../shared.ts";

/** 项目 MCP 声明文件名。 */
export const PROJECT_MCP_FILE = ".mcp.json";

/** 读取上限：超过后不解析（避免误读大文件）。 */
export const PROJECT_MCP_MAX_BYTES = 256 * 1024;

/** 向上查找的最大层数（防御异常路径）。 */
const MAX_LOOKUP_DEPTH = 20;

/** mcp-client 的 serverName 约束。 */
const SERVER_NAME = /^[A-Za-z0-9_-]{1,32}$/;

/** 任何 `${...}` 都视为不支持的模板（本版本不展开变量或凭据）。 */
const TEMPLATE_TOKEN = /\$\{[^}]*\}/;

/** 面板展示的目标摘要上限。 */
const TARGET_MAX = 240;

/** 一个可发现的项目 MCP server。 */
export interface ProjectMcpItem {
	/** mcp-client 的 serverName（工具前缀 `mcp__<name>__`）。 */
	name: string;
	transport: "stdio" | "streamable-http";
	/** 面板展示的目标摘要：stdio 为命令 + 参数，HTTP 为 URL。 */
	target: string;
	/** 可直接交给 mcp-client 的配置；不可用时缺省。 */
	config?: ConfigInput;
	/** 不可用原因（不支持的 transport、变量展开、字段非法等）。 */
	reason?: string;
}

/** 一次项目文件发现结果。 */
export interface ProjectMcpDiscovery {
	/** `.mcp.json` 绝对路径。 */
	file: string;
	/** 文件所在目录（自动连接记录的作用域键）。 */
	root: string;
	/** 文件内容 sha256（内容变化后旧自动连接失效）。 */
	hash: string;
	items: ProjectMcpItem[];
	/** 文件级错误（JSON 损坏、缺少 mcpServers 等）；此时 items 为空。 */
	error?: string;
}

/** 从 cwd 向上查找最近的 `.mcp.json`；遇到 `.git` 或文件系统根停止。 */
export function findProjectMcpFile(cwd: string): string | undefined {
	let current = resolve(cwd);
	for (let depth = 0; depth < MAX_LOOKUP_DEPTH; depth += 1) {
		const file = join(current, PROJECT_MCP_FILE);
		if (existsSync(file)) return file;
		// 仓库根没有声明就停止：不能再拿父目录（可能是另一个项目）的配置。
		if (existsSync(join(current, ".git"))) return undefined;
		const parent = dirname(current);
		if (parent === current) return undefined;
		current = parent;
	}
	return undefined;
}

/** 解析项目文件；不抛错，所有问题都落到 `error` / `reason`。 */
export function parseProjectMcp(text: string, file: string, sessionCwd: string): ProjectMcpDiscovery {
	const base = {
		file,
		root: dirname(file),
		hash: createHash("sha256").update(text, "utf8").digest("hex"),
	};
	let raw: unknown;
	try {
		raw = JSON.parse(text);
	}
	catch (error) {
		return { ...base, items: [], error: `JSON 解析失败：${String((error as Error).message)}` };
	}
	if (!isPlainObject(raw)) return { ...base, items: [], error: "顶层必须是对象" };
	const servers = raw.mcpServers;
	if (!isPlainObject(servers)) return { ...base, items: [], error: "缺少 mcpServers 对象" };
	const items = Object.entries(servers).map(([name, value]) => mapServer(name, value, base.root, sessionCwd));
	return { ...base, items };
}

/** 一个声明的映射结果。 */
function mapServer(name: string, value: unknown, root: string, sessionCwd: string): ProjectMcpItem {
	if (!SERVER_NAME.test(name)) {
		return { name, transport: "stdio", target: name, reason: "服务器名必须是 1~32 位字母、数字、下划线或连字符" };
	}
	if (!isPlainObject(value)) {
		return { name, transport: "stdio", target: name, reason: "声明必须是对象" };
	}
	const type = value.type === undefined ? "stdio" : value.type;
	if (type === "stdio") return mapStdio(name, value, root, sessionCwd);
	if (type === "http" || type === "streamable-http") return mapHttp(name, value);
	return {
		name,
		transport: "stdio",
		target: name,
		reason: `不支持的 transport：${String(type)}（仅支持 stdio 与 streamable-http）`,
	};
}

/** stdio 声明。 */
function mapStdio(
	name: string,
	value: Record<string, unknown>,
	root: string,
	sessionCwd: string,
): ProjectMcpItem {
	const command = value.command;
	if (typeof command !== "string" || command.trim() === "") {
		return { name, transport: "stdio", target: name, reason: "缺少非空 command" };
	}
	if (TEMPLATE_TOKEN.test(command)) {
		return { name, transport: "stdio", target: command, reason: "不支持 ${...} 变量或凭据展开" };
	}
	const args = readStringArray(value.args);
	if (args === undefined) return { name, transport: "stdio", target: command, reason: "args 必须是字符串数组" };
	const env = readStringMap(value.env);
	if (env === undefined) return { name, transport: "stdio", target: command, reason: "env 必须是字符串映射" };
	const rawCwd = value.cwd;
	if (rawCwd !== undefined && typeof rawCwd !== "string") {
		return { name, transport: "stdio", target: command, reason: "cwd 必须是字符串" };
	}
	const cwd = rawCwd === undefined || rawCwd === ""
		? sessionCwd
		: (isAbsolute(rawCwd) ? rawCwd : resolve(root, rawCwd));
	const target = truncate([command, ...args].join(" "));
	const templateField = [...args, ...Object.values(env), cwd].find((text) => TEMPLATE_TOKEN.test(text));
	if (templateField !== undefined) {
		return { name, transport: "stdio", target, reason: "不支持 ${...} 变量或凭据展开" };
	}
	return {
		name,
		transport: "stdio",
		target,
		config: {
			transport: "stdio",
			serverName: name,
			command,
			args,
			env,
			cwd,
			failOnStartupError: true,
		},
	};
}

/** streamable-http 声明。 */
function mapHttp(name: string, value: Record<string, unknown>): ProjectMcpItem {
	const url = value.url;
	if (typeof url !== "string" || url === "") {
		return { name, transport: "streamable-http", target: name, reason: "缺少非空 url" };
	}
	if (TEMPLATE_TOKEN.test(url)) {
		return { name, transport: "streamable-http", target: url, reason: "不支持 ${...} 变量或凭据展开" };
	}
	let parsed: URL;
	try {
		parsed = new URL(url);
	}
	catch {
		return { name, transport: "streamable-http", target: url, reason: "url 不是合法 URL" };
	}
	if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
		return { name, transport: "streamable-http", target: url, reason: "url 必须是 http(s)" };
	}
	const headers = readStringMap(value.headers);
	if (headers === undefined) return { name, transport: "streamable-http", target: url, reason: "headers 必须是字符串映射" };
	const templateField = Object.values(headers).find((text) => TEMPLATE_TOKEN.test(text));
	if (templateField !== undefined) {
		return { name, transport: "streamable-http", target: url, reason: "不支持 ${...} 变量或凭据展开" };
	}
	return {
		name,
		transport: "streamable-http",
		target: url,
		config: {
			transport: "streamable-http",
			serverName: name,
			url,
			headers,
			failOnStartupError: true,
		},
	};
}

/** 读取可选字符串数组；字段缺省返回空数组，类型非法返回 undefined。 */
function readStringArray(value: unknown): string[] | undefined {
	if (value === undefined) return [];
	if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) return undefined;
	return [...value];
}

/** 读取可选字符串映射；字段缺省返回空对象，类型非法返回 undefined。 */
function readStringMap(value: unknown): Record<string, string> | undefined {
	if (value === undefined) return {};
	if (!isPlainObject(value)) return undefined;
	const output: Record<string, string> = {};
	for (const [key, item] of Object.entries(value)) {
		if (typeof item !== "string") return undefined;
		output[key] = item;
	}
	return output;
}

/** 截断展示文本。 */
function truncate(value: string): string {
	return value.length <= TARGET_MAX ? value : `${value.slice(0, TARGET_MAX - 1)}…`;
}
