/**
 * 插件工具分组测试：伪 server 如何按插件来源归并成卡，以及「当前视图未提供」的小组。
 *
 * 归属只来自 `catalog.plugin-tools` 的来源表（全集）；视图里有、来源表里查不到的小组
 * 不做猜测，退回一组一卡，版式与 MCP server 卡一致（面板仍可逐组、逐工具勾选）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { groupPluginServers, pluginGroupOf, pluginHeadState, pluginTotals } from "../src/client/plugin-groups.ts";

/** 构造一个伪 server。 */
function pluginServer(group, tools = []) {
	return { name: `plugin:${group}`, kind: "plugin", group, tools: tools.map((name) => ({ name })) };
}

/** 构造一个来源。 */
function source(key, groups, plugin, excluded = []) {
	return {
		key,
		...(plugin === undefined ? {} : { plugin }),
		builtin: plugin === undefined,
		excluded: false,
		groups: groups.map((group) => ({
			group,
			excluded: excluded.includes(group),
			tools: [{ name: `${group}_tool`, description: "" }],
		})),
	};
}

/** DSH 内建包。 */
const dshPackage = { packageName: "@deepseek-ai/dsh-tool-terminal", path: "/pkg", origin: "dsh" };

/** 取分组里的小组名。 */
function groupNames(group) {
	return group.groups.map((entry) => pluginGroupOf(entry.server));
}

test("groupPluginServers: 同一插件的多个小组并成一张卡，顺序沿用来源表", () => {
	const groups = groupPluginServers(
		[pluginServer("terminal_close"), pluginServer("terminal_open")],
		[source("dsh-mcp-resources", ["list_mcp", "read_mcp"]), source("@deepseek-ai/dsh-tool-terminal", ["terminal_close", "terminal_open"], dshPackage)],
	);
	// 来源表是全集：视图里一个小组都没有的来源仍然成卡，全部标为未提供。
	assert.deepEqual(groups.map((group) => group.key), ["dsh-mcp-resources", "@deepseek-ai/dsh-tool-terminal"]);
	assert.deepEqual(groupNames(groups[0]), ["list_mcp", "read_mcp"]);
	assert.equal(groups[0].groups.every((entry) => entry.inView === false), true);
	assert.deepEqual(groupNames(groups[1]), ["terminal_close", "terminal_open"]);
	assert.equal(groups[1].source?.plugin?.packageName, "@deepseek-ai/dsh-tool-terminal");
	assert.equal(groups[1].groups.every((entry) => entry.inView), true);
});

test("groupPluginServers: 视图里没有的小组由全集合成并标为未提供", () => {
	const groups = groupPluginServers(
		[pluginServer("terminal_open")],
		[source("@deepseek-ai/dsh-tool-terminal", ["terminal_close", "terminal_open"], dshPackage)],
	);
	assert.deepEqual(groupNames(groups[0]), ["terminal_close", "terminal_open"]);
	const missing = groups[0].groups.find((entry) => pluginGroupOf(entry.server) === "terminal_close");
	assert.equal(missing?.inView, false, "当前视图不提供该小组");
	assert.deepEqual(missing?.server.tools.map((tool) => tool.name), ["terminal_close_tool"], "展示用工具来自全集");
	assert.deepEqual(missing?.tools, [{ name: "terminal_close_tool", description: "" }], "浮层清单带说明");
	assert.equal(groups[0].groups.find((entry) => pluginGroupOf(entry.server) === "terminal_open")?.inView, true);
});

test("groupPluginServers: 来源表里没有的小组退回一组一卡并排在最后", () => {
	const groups = groupPluginServers(
		[pluginServer("zzz_unknown"), pluginServer("terminal_open")],
		[source("@deepseek-ai/dsh-tool-terminal", ["terminal_open"], dshPackage)],
	);
	assert.deepEqual(groups.map((group) => group.key), ["@deepseek-ai/dsh-tool-terminal", "plugin:zzz_unknown"]);
	assert.equal(groups[1].source, undefined);
	assert.deepEqual(groupNames(groups[1]), ["zzz_unknown"]);
});

test("groupPluginServers: 来源表缺省时全部退回一组一卡", () => {
	const groups = groupPluginServers([pluginServer("bash"), pluginServer("edit")]);
	assert.deepEqual(groups.map((group) => group.key), ["plugin:bash", "plugin:edit"]);
	assert.ok(groups.every((group) => group.source === undefined));
	assert.ok(groups.every((group) => group.groups.every((entry) => entry.inView)));
});

test("groupPluginServers: 真实 MCP server 不参与分组", () => {
	const servers = [{ name: "datawarehouse", tools: [{ name: "dw_query" }] }, pluginServer("bash")];
	assert.deepEqual(groupPluginServers(servers).map((group) => group.key), ["plugin:bash"]);
});

test("groupPluginServers: hideExcluded 时跳过全局排除的小组，不让来源卡变空", () => {
	const servers = [pluginServer("read_mcp")];
	const sources = [source("dsh-mcp-resources", ["list_mcp", "read_mcp"], undefined, ["list_mcp"])];
	assert.deepEqual(groupPluginServers(servers, sources, { hideExcluded: true }).map((group) => group.key), ["dsh-mcp-resources"]);
	assert.deepEqual(groupPluginServers(servers, sources, { hideExcluded: true }).flatMap(groupNames), ["read_mcp"]);
	// 配置页不隐藏：否则无法取消排除。
	assert.deepEqual(groupPluginServers(servers, sources).flatMap(groupNames), ["list_mcp", "read_mcp"]);
});

test("pluginTotals: 插件数只算归属到包的来源，未归属的小组单独计数", () => {
	const groups = groupPluginServers(
		[pluginServer("bash"), pluginServer("orphan")],
		[
			source("@deepseek-ai/dsh-tool-terminal", ["bash"], dshPackage),
			source("runtime:orphan", ["orphan"]),
		],
	);
	assert.deepEqual(pluginTotals(groups), { plugins: 1, groupCount: 2, toolCount: 0, unattributed: 1 });
});

test("pluginGroupOf: 优先用服务端给的 group，缺失时从伪 server 名去掉前缀", () => {
	assert.equal(pluginGroupOf({ name: "plugin:bash", kind: "plugin", group: "bash", tools: [] }), "bash");
	assert.equal(pluginGroupOf({ name: "plugin:bash", kind: "plugin", tools: [] }), "bash");
	assert.equal(pluginGroupOf({ name: "datawarehouse", tools: [] }), "datawarehouse");
});

test("pluginHeadState: 能力方案不按视图过滤，只在预设层注册的小组也能勾选", () => {
	// 全局视图里一个小组都没有（核心工具注册在 Agent 预设层）。
	const [group] = groupPluginServers([], [source("@deepseek-ai/dsh-tool-fs", ["apply_patch", "edit", "read"], dshPackage)]);
	const state = pluginHeadState(group, () => true);
	assert.deepEqual(state, { pickable: 3, enabled: 3, checked: true, indeterminate: false, disabled: false });
	const partial = pluginHeadState(group, (server) => pluginGroupOf(server) !== "edit");
	assert.deepEqual(partial, { pickable: 3, enabled: 2, checked: false, indeterminate: true, disabled: false });
});

test("pluginHeadState: 会话面板只统计本会话提供的小组，全部未提供时组头只读", () => {
	const [group] = groupPluginServers(
		[pluginServer("read")],
		[source("@deepseek-ai/dsh-tool-fs", ["apply_patch", "edit", "read"], dshPackage)],
	);
	// 草稿默认把未记录的小组当勾选；未提供的小组不参与统计，否则组头会误显示为全选。
	const state = pluginHeadState(group, () => true, { dimMissing: true });
	assert.deepEqual(state, { pickable: 1, enabled: 1, checked: true, indeterminate: false, disabled: false });

	const [missing] = groupPluginServers([], [source("@deepseek-ai/dsh-tool-web", ["web_fetch", "web_search"], dshPackage)]);
	const locked = pluginHeadState(missing, () => true, { dimMissing: true });
	assert.deepEqual(locked, { pickable: 0, enabled: 0, checked: false, indeterminate: false, disabled: true });
});
