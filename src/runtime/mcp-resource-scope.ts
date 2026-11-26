/**
 * 会话级 MCP 资源能力边界。
 *
 * `dsh-mcp-resources` 贡献一段共享的 `mcp-resource-servers` 提示和三个共享资源工具，
 * 它们按 server 名分发，不带 `mcp__<server>__` 前缀，因此 `prompt-scope` 的
 * `mcp:` 段过滤与 `tools.restrict()` 都不能覆盖这里。本模块提供两处纯函数：
 * 提示词段文本按会话禁用名单去掉 server 名，工具调用按 server 参数兜底拒绝。
 *
 * @module dsh-prompt-scope/runtime/mcp-resource-scope
 */

/** 共享提示段名；值取自宿主 `@deepseek-ai/dsh-mcp-resources`。 */
export const MCP_RESOURCE_SECTION = "mcp-resource-servers";

/** 使用这些名字作为 server 参数的工具。 */
export const MCP_RESOURCE_TOOLS = [
	"list_mcp_resources",
	"list_mcp_resource_templates",
	"read_mcp_resource",
] as const;

/** 提示段里 server 名单的 JSON 数组形式，如 `["dw", "github"]`。 */
const SERVER_LIST = /(\[\s*(?:"(?:[^"\\]|\\.)*"\s*(?:,\s*)?)*\])/;

/**
 * 从共享提示段文本中移除被禁用的 server 名。
 *
 * 文本形如：`Use list_mcp_resources ... as the server argument: ["dw"].`
 * 只改名单数组，不改段名、不改其它措辞，避免无谓的 model-visible 变化。
 *
 * @param text - 宿主装配出的段文本。
 * @param enabled - 判断 server 在本会话是否启用的函数。
 * @returns 过滤后的文本；名单为空时返回空串（保留段名以正确撤回已准入指令）。
 */
export function filterMcpResourceSection(text: string, enabled: (server: string) => boolean): string {
	const match = SERVER_LIST.exec(text);
	if (match === null || match.index === undefined) return text;
	let names: unknown;
	try {
		names = JSON.parse(match[1]!);
	}
	catch {
		return text;
	}
	if (!Array.isArray(names) || !names.every((name) => typeof name === "string")) return text;
	const kept = (names as string[]).filter(enabled);
	if (kept.length === names.length) return text;
	return kept.length === 0
		? ""
		: text.slice(0, match.index) + JSON.stringify(kept) + text.slice(match.index + match[1]!.length);
}

/**
 * 读取一次资源工具调用里的 server 参数。
 *
 * @param args - 工具调用的原始参数。
 * @returns server 名；参数形状不符时返回 undefined（交由工具自身的 schema 校验处理）。
 */
export function resourceToolServer(args: unknown): string | undefined {
	if (args === null || typeof args !== "object" || Array.isArray(args)) return undefined;
	const server = (args as { server?: unknown }).server;
	return typeof server === "string" ? server : undefined;
}
