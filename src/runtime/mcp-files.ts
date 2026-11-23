/**
 * 用户追加的 MCP 配置文件解析。
 *
 * 文件格式与常见 MCP 配置一致：
 *
 * ```yaml
 * servers:
 *   github:
 *     transport: stdio        # 省略时按 command/url 推断
 *     command: npx
 *     args: ["-y", "@modelcontextprotocol/server-github"]
 *     env: { GITHUB_TOKEN: "..." }
 *   remote:
 *     url: https://example.com/mcp
 *     headers: { Authorization: "Bearer ..." }
 * ```
 *
 * 解析只做形状校验与归一化，不连接服务器——连接由运行时的挂载层负责。
 * 单个文件出错时记录原因并跳过该文件，不拖垮整个面板。
 *
 * @module dsh-prompt-scope/runtime/mcp-files
 */
import { readFileSync } from "node:fs";
import { extname } from "node:path";
import { load as parseYaml } from "js-yaml";

/** 归一化后的一个 MCP server 定义。 */
export interface McpFileServer {
	/** server 名（工具名前缀 `mcp__<name>__`）。 */
	name: string;
	/** 定义来自哪个文件（诊断用）。 */
	file: string;
	/** 完整配置，可直接交给 `mcp-client`。 */
	config: Record<string, unknown>;
}

/** 一个文件的解析结果。 */
export interface McpFileResult {
	servers: McpFileServer[];
	/** 解析失败的原因；失败时 servers 为空。 */
	error?: string;
}

/** server 名允许的字符：与 `mcp-client` 的 serverName 约束一致。 */
const SERVER_NAME_PATTERN = /^[A-Za-z0-9_-]{1,32}$/u;

/** 判断是否为普通对象（数组与 null 不算）。 */
function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** 按扩展名解析文本：`.json` 用 JSON，其余按 YAML（YAML 是 JSON 的超集）。 */
function parseText(text: string, file: string): unknown {
	if (extname(file).toLowerCase() === ".json") return JSON.parse(text) as unknown;
	return parseYaml(text);
}

/**
 * 归一化一个 server 条目：补默认值、推断 transport。
 *
 * @param name - server 名。
 * @param raw - 文件里的原始条目。
 * @returns 可直接挂载的配置，或无法使用的原因。
 */
function normalizeServer(name: string, raw: unknown): { config?: Record<string, unknown>; error?: string } {
	if (!isRecord(raw)) return { error: `server ${name} 必须是对象` };
	const hasCommand = typeof raw.command === "string" && raw.command !== "";
	const hasUrl = typeof raw.url === "string" && raw.url !== "";
	if (!hasCommand && !hasUrl) return { error: `server ${name} 需要 command 或 url` };
	const transport = raw.transport ?? (hasCommand ? "stdio" : "streamable-http");
	if (transport !== "stdio" && transport !== "streamable-http") {
		return { error: `server ${name} 的 transport 只能是 stdio 或 streamable-http` };
	}
	if (transport === "stdio" && !hasCommand) return { error: `server ${name} 使用 stdio 但缺少 command` };
	if (transport === "streamable-http" && !hasUrl) return { error: `server ${name} 使用 streamable-http 但缺少 url` };

	const config: Record<string, unknown> = {
		...raw,
		transport,
		// 追加文件的 server 一律加前缀，避免与宿主已注册的 server 重名冲突。
		serverName: name,
		// 连不上不应让插件加载失败——用户配置可能暂时不可达。
		failOnStartupError: false,
	};
	if (transport === "stdio") {
		config.command = raw.command;
		config.args = Array.isArray(raw.args) ? raw.args.map(String) : [];
		config.env = isRecord(raw.env) ? raw.env : {};
		config.cwd = typeof raw.cwd === "string" ? raw.cwd : process.cwd();
	}
	else {
		config.url = raw.url;
		config.headers = isRecord(raw.headers) ? raw.headers : {};
	}
	return { config };
}

/**
 * 读取并解析一个 MCP 配置文件。
 *
 * @param file - 绝对路径。
 * @returns 解析出的 server 列表；文件不存在或格式错误时带 `error`。
 */
export function readMcpFile(file: string): McpFileResult {
	let text: string;
	try {
		text = readFileSync(file, "utf8");
	}
	catch (error) {
		return { servers: [], error: `读取失败：${error instanceof Error ? error.message : String(error)}` };
	}
	let parsed: unknown;
	try {
		parsed = parseText(text, file);
	}
	catch (error) {
		return { servers: [], error: `解析失败：${error instanceof Error ? error.message : String(error)}` };
	}
	if (!isRecord(parsed)) return { servers: [], error: "文件顶层必须是对象" };
	const servers = parsed.servers;
	if (!isRecord(servers)) return { servers: [], error: "缺少 servers 映射（应为 servers: { <name>: <条目> }）" };

	const result: McpFileServer[] = [];
	const problems: string[] = [];
	for (const [name, raw] of Object.entries(servers)) {
		if (!SERVER_NAME_PATTERN.test(name)) {
			problems.push(`${name}：名字只能包含字母数字下划线短横线，长度 1..32`);
			continue;
		}
		const normalized = normalizeServer(name, raw);
		if (normalized.config === undefined) {
			problems.push(normalized.error ?? `${name}：配置无效`);
			continue;
		}
		result.push({ name, file, config: normalized.config });
	}
	return problems.length === 0 ? { servers: result } : { servers: result, error: problems.join("；") };
}

/**
 * 读取全部追加的 MCP 配置文件，后者覆盖同名前者。
 *
 * @param files - 配置文件绝对路径，按优先级从低到高。
 * @returns 按名字去重后的 server 列表，以及每个文件的错误。
 */
export function readMcpFiles(files: readonly string[]): { servers: McpFileServer[]; errors: Record<string, string> } {
	const byName = new Map<string, McpFileServer>();
	const errors: Record<string, string> = {};
	for (const file of files) {
		const result = readMcpFile(file);
		if (result.error !== undefined) errors[file] = result.error;
		for (const server of result.servers) byName.set(server.name, server);
	}
	return { servers: [...byName.values()], errors };
}
