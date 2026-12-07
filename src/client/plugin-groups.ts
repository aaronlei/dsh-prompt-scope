/**
 * 插件工具分组：把伪 server `plugin:<组名>` 按「插件工具」页的来源归属并成一张卡。
 *
 * 来源表（`catalog.plugin-tools`）是**全集**：全局 + 所有 DSH 预设 + 存活 Agent 的工具，
 * 因此会话面板里能看到的每个小组都能归属到插件包。具体会话只提供其中一部分（所选预设的
 * 交集），`servers` 里没有的小组由全集合成一条只读条目，界面据此标出「当前预设未提供」。
 *
 * 归属表缺失或查不到该小组时不做猜测：退回「一个小组一张卡」，版式与 MCP server 卡一致。
 *
 * 与 React 解耦，便于单元测试。
 *
 * @module dsh-prompt-scope/client/plugin-groups
 */
import { PLUGIN_TOOL_SERVER_PREFIX, pluginToolServer } from "../plugin-tools.ts";
import type { McpServerInfo, PluginToolGroupInfo, PluginToolInfo, PluginToolSourceInfo, Translate } from "./types.ts";

/** 一个工具小组（伪 server）及其在当前视图里的可用性。 */
export interface PluginGroupEntry {
	/** 该小组对应的伪 server；视图里没有时由全集合成，仅供展示。 */
	server: McpServerInfo;
	/** `servers` 里是否有该小组；缺省表示当前视图（会话所选预设）不提供它。 */
	inView: boolean;
	/** 浮层展示用的工具清单：名字取当前视图，说明取归属表。 */
	tools: PluginToolInfo[];
}

/** 一个插件来源下的小组。 */
export interface PluginSourceGroup {
	/** 分组键：插件包名、`runtime:<组名>`，或未归属时的伪 server 名。 */
	key: string;
	/** 匹配到的插件来源；来源表不可用或查不到该小组时缺省。 */
	source?: PluginToolSourceInfo;
	/** 该来源下的小组，顺序沿用来源表。 */
	groups: PluginGroupEntry[];
}

/** 伪 server 对应的工具小组名：优先用服务端给的 `group`，退回从名字去掉前缀。 */
export function pluginGroupOf(server: McpServerInfo): string {
	if (server.group !== undefined && server.group !== "") return server.group;
	return server.name.startsWith(PLUGIN_TOOL_SERVER_PREFIX)
		? server.name.slice(PLUGIN_TOOL_SERVER_PREFIX.length)
		: server.name;
}

/** 由来源表里的一个小组合成伪 server（当前视图不提供该小组时用于展示）。 */
function synthesizeServer(group: PluginToolGroupInfo): McpServerInfo {
	return {
		name: pluginToolServer(group.group),
		kind: "plugin",
		group: group.group,
		tools: group.tools.map((tool) => ({ name: tool.name, publicName: tool.name })),
	};
}

/**
 * 按插件来源给伪 server 分组。
 *
 * @param servers - 当前视图的 server 清单；只有 `kind === "plugin"` 的参与分组。
 * @param sources - `catalog.plugin-tools` 返回的来源表（全集）；缺省时全部退回「一组一卡」。
 * @param options.hideExcluded - 是否跳过已被全局排除的小组（会话面板用；配置页要看到才能取消排除）。
 * @returns 分组列表：先按来源表顺序（插件包在前、运行时注册在后），视图里有、来源表里没有的排在最后。
 */
export function groupPluginServers(
	servers: readonly McpServerInfo[],
	sources: readonly PluginToolSourceInfo[] = [],
	options: { hideExcluded?: boolean } = {},
): PluginSourceGroup[] {
	const byGroup = new Map<string, McpServerInfo>();
	for (const server of servers) {
		if (server.kind !== "plugin") continue;
		byGroup.set(pluginGroupOf(server), server);
	}

	const groups: PluginSourceGroup[] = [];
	const claimed = new Set<string>();
	for (const source of sources) {
		const bucket: PluginGroupEntry[] = [];
		for (const info of source.groups) {
			if (claimed.has(info.group)) continue;
			if (options.hideExcluded === true && info.excluded) continue;
			claimed.add(info.group);
			const descriptions = new Map(info.tools.map((tool) => [tool.name, tool.description]));
			const server = byGroup.get(info.group);
			if (server === undefined) {
				bucket.push({ server: synthesizeServer(info), inView: false, tools: info.tools });
				continue;
			}
			// 视图里的工具名是权威（预设可能只带其中一部分），说明从归属表补。
			bucket.push({
				server,
				inView: true,
				tools: server.tools.map((tool) => ({ name: tool.name, description: descriptions.get(tool.name) ?? "" })),
			});
		}
		if (bucket.length > 0) groups.push({ key: source.key, source, groups: bucket });
	}
	// 视图里有、来源表里查不到的小组（来源表不可用或动态注册）保持一组一卡，不并进任何来源。
	for (const server of servers) {
		if (server.kind !== "plugin") continue;
		const group = pluginGroupOf(server);
		if (claimed.has(group)) continue;
		claimed.add(group);
		groups.push({
			key: server.name,
			groups: [{ server, inView: true, tools: server.tools.map((tool) => ({ name: tool.name, description: "" })) }],
		});
	}
	return groups;
}

/** 插件级组头的三态统计。 */
export interface PluginHeadState {
	/** 可勾选的小组数。 */
	pickable: number;
	/** 其中当前勾选的小组数。 */
	enabled: number;
	/** 全部勾选。 */
	checked: boolean;
	/** 部分勾选。 */
	indeterminate: boolean;
	/** 没有可勾选的小组：组头只能只读。 */
	disabled: boolean;
}

/**
 * 插件级组头的勾选态：按「可勾选的小组」统计三态。
 *
 * 会话面板（`dimMissing`）只统计当前会话提供的小组：没提供的小组勾了也不生效，
 * 全部未提供时组头只能只读。能力方案不绑定会话，来源表里的小组都能勾选——
 * `bash` 这类核心工具只注册在 Agent 预设层、不在全局视图里，按视图过滤会让
 * 组头变成不可勾选，而卡内小组却显示为勾选。
 *
 * @param group - 插件来源分组。
 * @param checkedOf - 小组当前是否勾选。
 * @param options.dimMissing - 是否把当前视图不提供的小组排除在统计之外（会话面板用）。
 * @returns 组头的三态与可勾选数量。
 */
export function pluginHeadState(
	group: PluginSourceGroup,
	checkedOf: (server: McpServerInfo) => boolean,
	options: { dimMissing?: boolean } = {},
): PluginHeadState {
	const pickable = options.dimMissing === true
		? group.groups.filter((entry) => entry.inView)
		: group.groups;
	const enabled = pickable.filter((entry) => checkedOf(entry.server)).length;
	return {
		pickable: pickable.length,
		enabled,
		checked: pickable.length > 0 && enabled === pickable.length,
		indeterminate: enabled > 0 && enabled < pickable.length,
		disabled: pickable.length === 0,
	};
}

/** 来源徽章：插件 / DSH 内建（醒目警示色）/ 运行时注册。 */
export function sourceBadge(item: PluginToolSourceInfo, t: Translate): { label: string; tone: "brand" | "warn" | "default" } {
	if (item.plugin === undefined) return { label: t("pluginTools.runtime"), tone: "default" };
	return item.plugin.origin === "dsh"
		? { label: t("pluginTools.fromDsh"), tone: "warn" }
		: { label: t("pluginTools.fromPlugin"), tone: "brand" };
}

/** 来源标题：插件用包名，运行时注册用小组名。 */
export function sourceTitle(item: PluginToolSourceInfo): string {
	return item.plugin?.packageName ?? item.groups[0]?.group ?? item.key;
}

/** 统计来源下的工具数。 */
export function toolCountOf(item: PluginToolSourceInfo): number {
	return item.groups.reduce((total, group) => total + group.tools.length, 0);
}

/** 统计分组列表的口径：插件数（归属到包）、工具组数、工具数与未归属到包的工具组数。 */
export function pluginTotals(groups: readonly PluginSourceGroup[]): {
	plugins: number;
	groupCount: number;
	toolCount: number;
	unattributed: number;
} {
	let plugins = 0;
	let groupCount = 0;
	let toolCount = 0;
	let unattributed = 0;
	for (const group of groups) {
		if (group.source?.plugin !== undefined) plugins += 1;
		groupCount += group.groups.length;
		for (const entry of group.groups) toolCount += entry.server.tools.length;
		// 运行时注册（来源表里有、但没匹配到包）与来源表里查不到的小组都算未归属。
		if (group.source?.plugin === undefined) unattributed += group.groups.length;
	}
	return { plugins, groupCount, toolCount, unattributed };
}

/** 同一口径的来源表统计（「插件工具」页直接用来源表，不经过分组）。 */
export function sourceTotals(items: readonly PluginToolSourceInfo[]): {
	plugins: number;
	groupCount: number;
	toolCount: number;
	unattributed: number;
} {
	let plugins = 0;
	let groupCount = 0;
	let toolCount = 0;
	let unattributed = 0;
	for (const item of items) {
		if (item.plugin !== undefined) plugins += 1;
		groupCount += item.groups.length;
		toolCount += toolCountOf(item);
		if (item.plugin === undefined) unattributed += item.groups.length;
	}
	return { plugins, groupCount, toolCount, unattributed };
}
