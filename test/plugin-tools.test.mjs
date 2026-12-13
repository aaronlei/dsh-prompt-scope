/**
 * 插件工具治理测试：自动分组、伪 server 命名、会话级启停判定与设置持久化。
 *
 * 运行：node --test test/plugin-tools.test.mjs（或 pnpm test）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { domainWordsOf, matchInstalledPlugin, pluginKeyOf, pluginToolSources } from "../src/runtime/plugin-inventory.ts";
import { pluginToolGroupOf, pluginToolServer, pluginToolServerOf } from "../src/plugin-tools.ts";
import { SessionRuntime } from "../src/runtime/session-runtime.ts";
import { PromptScopeStore } from "../src/store/store.ts";

/** 构造真实 MCP 选择。 */
function mcp(overrides = {}) {
	return { mode: "all", servers: [], disabled: [], disabledTools: {}, ...overrides };
}

/** 构造插件工具组选择。 */
function pluginTools(overrides = {}) {
	return { mode: "all", groups: [], disabled: [], disabledTools: {}, ...overrides };
}

/** 最小生效配置。 */
function effective(mcpSelection = mcp(), pluginSelection = pluginTools()) {
	return {
		promptId: null,
		promptAppend: "",
		skills: { enabled: [], disabled: [] },
		mcp: mcpSelection,
		pluginTools: pluginSelection,
		agentsMd: { disabled: [] },
		sources: { planId: null, sessionLayer: false, workspaceLayer: false, globalLayer: false },
	};
}

/** 建临时数据目录与 store。 */
function setup(t) {
	const dataDir = mkdtempSync(join(tmpdir(), "pscope-plugin-tools-"));
	t.after(() => rmSync(dataDir, { recursive: true, force: true }));
	const store = new PromptScopeStore(dataDir, {
		storageDir: "",
		promptMode: "append",
		exposeTools: false,
		maxBackups: 5,
		locked: false,
		ignoreAgentsMd: true,
	});
	return { dataDir, store };
}

test("plugin-tools: 按工具名前两段自动分组，MCP 命名空间不参与", () => {
	assert.equal(pluginToolGroupOf("mcp_connector_tool_search"), "mcp_connector");
	assert.equal(pluginToolGroupOf("mcp_connector_session_tools"), "mcp_connector");
	assert.equal(pluginToolGroupOf("mcp_connector_status"), "mcp_connector");
	assert.equal(pluginToolGroupOf("read_file"), "read_file");
	assert.equal(pluginToolGroupOf("write_file"), "write_file");
	assert.equal(pluginToolGroupOf("shell"), "shell");
	assert.equal(pluginToolGroupOf("mcp__github__list_issues"), undefined);
	assert.equal(pluginToolGroupOf(""), undefined);
});

test("plugin-tools: 组名派生伪 server 名", () => {
	assert.equal(pluginToolServer("mcp_connector"), "plugin:mcp_connector");
	assert.equal(pluginToolServerOf("mcp_connector_tool_search"), "plugin:mcp_connector");
	assert.equal(pluginToolServerOf("shell"), "plugin:shell");
	assert.equal(pluginToolServerOf("mcp__github__list_issues"), undefined);
});

test("SessionRuntime.isToolEnabled: 全局排除优先，其余按插件组配置停用", () => {
	const name = "mcp_connector_tool_search";

	assert.equal(SessionRuntime.isToolEnabled(effective(), name), true);
	assert.equal(
		SessionRuntime.isToolEnabled(effective(), name, ["mcp_connector"]),
		false,
		"全局排除的组应整组停用",
	);
	assert.equal(
		SessionRuntime.isToolEnabled(
			effective(mcp(), pluginTools({ disabledTools: { mcp_connector: [name] } })),
			name,
		),
		false,
		"tool 级黑名单只停用命中的工具",
	);
	assert.equal(
		SessionRuntime.isToolEnabled(
			effective(mcp(), pluginTools({ disabled: ["mcp_connector"] })),
			name,
		),
		false,
		"组级黑名单应停用整组",
	);
	assert.equal(
		SessionRuntime.isToolEnabled(
			effective(mcp(), pluginTools({ mode: "only", groups: ["read_file"] })),
			name,
		),
		false,
		"only 名单外的组应停用",
	);
	assert.equal(
		SessionRuntime.isToolEnabled(effective(), "mcp_connector_status", ["mcp_connector"]),
		false,
		"同组其它工具同样被全局排除",
	);
	assert.equal(
		SessionRuntime.isToolEnabled(effective(), "read_file", ["mcp_connector"]),
		true,
		"排除一个组不影响另一个组",
	);
});

test("SessionRuntime.isToolEnabled: MCP 工具判定不受插件分组影响", () => {
	const config = effective(mcp({ disabledTools: { github: ["list_issues"] } }), pluginTools({ disabled: ["mcp_connector"] }));
	assert.equal(SessionRuntime.isToolEnabled(config, "mcp__github__list_issues", ["mcp_connector"]), false);
	assert.equal(SessionRuntime.isToolEnabled(config, "mcp__github__create_issue", ["mcp_connector"]), true);
	assert.equal(
		SessionRuntime.isToolEnabled(effective(mcp({ mode: "all" })), "mcp__github__list_issues", ["mcp_connector"]),
		true,
		"插件组白名单/黑名单不影响真实 MCP server 工具",
	);
});

/** 已安装插件清单桩件：与 `listInstalledPlugins()` 的返回形状一致。 */
const PLUGINS = [
	{
		packageName: "dsh-mcp-connector",
		version: "0.2.125",
		description: "MCP Connector",
		path: "/tmp/node_modules/dsh-mcp-connector",
		origin: "profile",
	},
	{
		packageName: "@wxg-prc-cpg/browser-skill-dsh-plugin",
		version: "0.6.0",
		description: "Browser skill",
		path: "/tmp/node_modules/@wxg-prc-cpg/browser-skill-dsh-plugin",
		origin: "profile",
	},
];

test("plugin-inventory: 包名与工具组按规范化键匹配", () => {
	assert.equal(pluginKeyOf("dsh-mcp-connector"), "mcpconnector");
	assert.equal(pluginKeyOf("mcp_connector"), "mcpconnector");
	assert.equal(matchInstalledPlugin("mcp_connector", ["mcp_connector_tool_search"], PLUGINS)?.packageName, "dsh-mcp-connector");
	assert.equal(matchInstalledPlugin("browserskill", ["browserskill_click"], PLUGINS)?.packageName, "@wxg-prc-cpg/browser-skill-dsh-plugin");
	assert.equal(matchInstalledPlugin("read_file", ["read_file"], PLUGINS), undefined, "通用工具名不得误配到不相关的包");
});

test("plugin-inventory: 包名对不上时按包内 JS 文本归属（DSH 内建）", (t) => {
	const dir = mkdtempSync(join(tmpdir(), "pscope-dsh-pkg-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	mkdirSync(join(dir, "lib"), { recursive: true });
	writeFileSync(join(dir, "lib", "index.js"), "export const tool = { name: 'list_mcp', description: '列出 MCP server' };", "utf8");
	const pkg = {
		packageName: "@deepseek-ai/dsh-tool-mcp",
		version: "0.2.3",
		path: dir,
		origin: "dsh",
	};
	const matched = matchInstalledPlugin("list_mcp", ["list_mcp"], [pkg]);
	assert.equal(matched?.packageName, "@deepseek-ai/dsh-tool-mcp", "核心工具名在 DSH 包内是字面量，应能归属");
	assert.equal(matched?.origin, "dsh");
});

test("plugin-inventory: 第三方插件按包名词根归属（dsh-blender-plugin）", () => {
	const packages = [
		{ packageName: "@deepseek-ai/dsh-session", version: "1", path: "/tmp/none-dsh-session", origin: "dsh" },
		{ packageName: "dsh-blender-plugin", version: "3.1.0", path: "/tmp/none-blender", origin: "profile" },
	];
	assert.deepEqual(domainWordsOf("dsh-blender-plugin"), ["blender"]);
	assert.deepEqual(domainWordsOf("@deepseek-ai/dsh-tool-web"), [], "通用词不构成领域词根");
	assert.equal(
		matchInstalledPlugin("blender_inspect", ["blender_inspect"], packages)?.packageName,
		"dsh-blender-plugin",
		"包名没有与工具名相同的规范化键，靠词根前缀归属",
	);
	assert.equal(
		matchInstalledPlugin("blender_session", ["blender_session"], packages)?.packageName,
		"dsh-blender-plugin",
		"`session` 后缀不得把该组抢给 dsh-session",
	);
});

test("plugin-inventory: 包名前缀包含不得误配通用工具名", () => {
	const packages = [
		{ packageName: "@deepseek-ai/dsh-read-aloud", version: "1", path: "/tmp/none-read", origin: "dsh" },
		{ packageName: "@deepseek-ai/dsh-app", version: "1", path: "/tmp/none-app", origin: "dsh" },
		{ packageName: "@deepseek-ai/dsh-timeline", version: "1", path: "/tmp/none-timeline", origin: "dsh" },
	];
	assert.equal(matchInstalledPlugin("read_file", ["read_file"], packages), undefined, "read_file 不得被 dsh-read-aloud 抢走");
	assert.equal(matchInstalledPlugin("apply_patch", ["apply_patch"], packages), undefined, "apply_patch 不得被 dsh-app 抢走");
	assert.equal(
		matchInstalledPlugin("timeline_pull", ["timeline_pull"], packages)?.packageName,
		"@deepseek-ai/dsh-timeline",
		"包名是组名前缀时仍应归属",
	);
});

test("plugin-inventory: 来源卡片带插件信息、工具说明与排除态", () => {
	const runtime = {
		disabledPluginToolSources: () => ["read_file"],
		context: () => ({
			tools: {
				getAll: () => [
					{ name: "mcp_connector_tool_search", description: "搜索已连接服务的工具" },
					{ name: "read_file", description: "读取文件" },
					{ name: "mcp__github__list_issues", description: "MCP 工具" },
					{ name: "pscope_save", description: "本插件管理工具" },
				],
			},
		}),
	};
	const items = pluginToolSources(runtime, PLUGINS);
	assert.deepEqual(items.map((item) => item.key), ["dsh-mcp-connector", "runtime:read_file"]);

	const connector = items.find((item) => item.key === "dsh-mcp-connector");
	assert.equal(connector.builtin, false);
	assert.equal(connector.plugin?.packageName, "dsh-mcp-connector");
	assert.equal(connector.plugin?.version, "0.2.125");
	assert.equal(connector.plugin?.origin, "profile");
	assert.deepEqual(connector.groups, [{
		group: "mcp_connector",
		excluded: false,
		tools: [{ name: "mcp_connector_tool_search", description: "搜索已连接服务的工具" }],
	}]);

	const read = items.find((item) => item.key === "runtime:read_file");
	assert.equal(read.builtin, true, "匹配不到包时标为运行时注册");
	assert.equal(read.plugin, undefined);
	assert.equal(read.excluded, true, "排除态来自全局设置");
	assert.equal(read.groups[0].excluded, true);
});

test("plugin-inventory: 传入工具定义时按该视图建表（会话 agent 视图）", () => {
	const runtime = {
		disabledPluginToolSources: () => [],
		context: () => ({
			tools: {
				// 全局注册表里只有连接器工具；核心工具注册在 Agent 预设层，不在这里。
				getAll: () => [{ name: "mcp_connector_tool_search", description: "搜索已连接服务的工具" }],
			},
		}),
	};
	// 会话面板传入 agent 父 scope 视图：多出来的组必须同样进入归属表，而不是只在面板里显示成未归属。
	const definitions = [
		{ name: "mcp_connector_tool_search", description: "搜索已连接服务的工具" },
		{ name: "list_mcp_resources", description: "列出 MCP 资源" },
	];
	const items = pluginToolSources(runtime, PLUGINS, definitions);
	assert.deepEqual(
		items.flatMap((item) => item.groups.map((group) => group.group)),
		["mcp_connector", "list_mcp"],
		"归属表按传入视图枚举，全局视图里没有的组也要出现",
	);
	assert.equal(items.find((item) => item.key === "dsh-mcp-connector")?.builtin, false, "能匹配到包的组照常归属");
});

test("plugin-inventory: 用户安装的插件在前，DSH 内建其次，运行时注册最后", () => {
	const packages = [
		{ packageName: "@deepseek-ai/dsh-timeline", version: "1", path: "/tmp/dsh-timeline", origin: "dsh" },
		{ packageName: "dsh-mcp-connector", version: "1", path: "/tmp/connector", origin: "profile" },
	];
	const runtime = {
		disabledPluginToolSources: () => [],
		context: () => ({ tools: { getAll: () => [] } }),
	};
	const definitions = [
		{ name: "timeline_pull" },
		{ name: "mcp_connector_tool_search" },
		{ name: "zzz_unknown_tool" },
	];
	const items = pluginToolSources(runtime, packages, definitions);
	assert.deepEqual(items.map((item) => item.key), [
		"dsh-mcp-connector",
		"@deepseek-ai/dsh-timeline",
		"runtime:zzz_unknown",
	]);
});

test("store: disabledPluginToolSources 往返、部分更新与非法值", (t) => {
	const { dataDir, store } = setup(t);
	const saved = store.saveSkillSettings({ disabledPluginToolSources: ["mcp_connector", "read_file"] });
	assert.deepEqual(saved.disabledPluginToolSources, ["mcp_connector", "read_file"]);

	// 新实例从磁盘读取：字段缺失的旧文件按空列表处理。
	const reopened = new PromptScopeStore(dataDir, {
		storageDir: "",
		promptMode: "append",
		exposeTools: false,
		maxBackups: 5,
		locked: false,
		ignoreAgentsMd: true,
	});
	assert.deepEqual(reopened.getSkillSettings()?.disabledPluginToolSources, ["mcp_connector", "read_file"]);

	// 只提交其它字段时不清空排除名单。
	const partial = store.saveSkillSettings({ disabledSkillSources: [] });
	assert.deepEqual(partial.disabledPluginToolSources, ["mcp_connector", "read_file"]);

	assert.throws(() => store.saveSkillSettings({ disabledPluginToolSources: ["mcp__x"] }), /非法工具组/);
	assert.throws(() => store.saveSkillSettings({ disabledPluginToolSources: [""] }), /非法工具组/);
});
