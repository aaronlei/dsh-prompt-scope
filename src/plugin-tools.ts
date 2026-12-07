/**
 * 插件工具（由其它插件注册、名字不以 `mcp__` 开头的宿主工具）的归组规则。
 *
 * 这类工具不是 MCP server 工具，没有 `mcp__<server>__<tool>` 结构，但同样注册在
 * 宿主工具表里、同样会占用模型的工具清单。宿主不提供「工具属于哪个插件」的元数据，
 * 因此按工具名聚合成伪 server `plugin:<组名>`，复用能力方案与会话面板的
 * 「server / tool」启用语义。
 *
 * 分组取**前两段**（至少三段时才截断）：`mcp_connector_tool_search` 与
 * `mcp_connector_status` 都归到 `mcp_connector`；`read_file` 这类两段名保留整名
 * （各自一组）；无下划线的 `shell` 自成一组。取首段会把 `mcp_connector_*` 误归到
 * 宽泛的 `mcp`，取全名则同插件的每个工具各自一组，都无法成组排除。
 *
 * 纯函数，store 的入参校验与运行时采集共用同一份命名规则。
 *
 * @module dsh-prompt-scope/plugin-tools
 */

/** 伪 server 名前缀。 */
export const PLUGIN_TOOL_SERVER_PREFIX = "plugin:";

/** 工具名分组分隔符。 */
const GROUP_SEPARATOR = "_";

/**
 * 由工具名推导所属组。
 *
 * @param publicName - 宿主工具名。
 * @returns 组名；空名或 MCP 命名空间（`mcp__*`）返回 undefined。
 */
export function pluginToolGroupOf(publicName: string): string | undefined {
	if (publicName === "" || publicName.startsWith("mcp__")) return undefined;
	const parts = publicName.split(GROUP_SEPARATOR).filter((part) => part !== "");
	return parts.length >= 3 ? `${parts[0]}_${parts[1]}` : publicName;
}

/**
 * 由组名派生伪 server 名。
 *
 * @param group - 工具名首段（如 `mcp_connector`）。
 * @returns 伪 server 名（如 `plugin:mcp_connector`）。
 */
export function pluginToolServer(group: string): string {
	return `${PLUGIN_TOOL_SERVER_PREFIX}${group}`;
}

/**
 * 找出工具名归属的伪 server。
 *
 * @param publicName - 宿主工具名。
 * @returns 伪 server 名；属于 MCP 命名空间时返回 undefined。
 */
export function pluginToolServerOf(publicName: string): string | undefined {
	const group = pluginToolGroupOf(publicName);
	return group === undefined ? undefined : pluginToolServer(group);
}
