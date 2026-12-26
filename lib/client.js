window.__ModuleLoader__.load({
	id: "dsh-prompt-scope",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		let react = require("react");
		let react_jsx_runtime = require("react/jsx-runtime");
		// src/client/consts.ts
		/**
		* Client 半的常量：loader id、locale 命名空间与 Host 端点。
		*
		* @module dsh-prompt-scope/client/consts
		*/
		/** 稳定插件 id，必须与包名及 Host 侧一致；同时用作槽位注册 id。 */
		const ID = "dsh-prompt-scope";
		/** 本插件全部文案的 locale 命名空间。 */
		const NS = "dshPromptScope";
		/** Host 侧管理接口；同源 POST，浏览器自动携带会话 cookie。 */
		const API_URL = "/api/prompt-scope";
		// src/client/locale.ts
		/**
		* 把 Host 下发的文案引用按当前语言求值。
		*
		* 纯文本原样返回，兼容旧版 Host 与第三方插件注册的直接文本。
		*/
		function localizeText(t, text) {
			if (text === void 0) return void 0;
			if (typeof text === "string") return text;
			return t(text.key, text.params);
		}
		/** 中文文案。 */
		const zh = {
			title: "提示词与能力作用域",
			description: "按会话选择模型收到的系统提示词、技能与 MCP。",
			loading: "加载中…",
			loadFailed: "加载失败：{error}",
			retry: "重试",
			cancel: "取消",
			close: "关闭",
			confirm: "确定",
			"modeOnly.title": "切换到「仅启用勾选」？",
			"modeOnly.generic": "切换后只有勾选项会生效，未勾选项和以后新增的{item}都不再启用。",
			"modeOnly.empty": "当前没有勾选任何{item}；切换并保存后将全部停用。",
			"modeOnly.apply": "切换",
			save: "保存",
			saving: "保存中…",
			create: "新建",
			edit: "编辑",
			delete: "删除",
			duplicate: "复制",
			refresh: "刷新",
			search: "搜索",
			"search.placeholder": "搜索名称、描述或标签",
			"search.empty": "没有匹配「{keyword}」的结果",
			"search.clear": "清除搜索",
			none: "无",
			unknown: "未知",
			actions: "操作",
			copy: "复制",
			copied: "已复制",
			copyFailed: "复制失败",
			enabled: "启用",
			disabled: "禁用",
			stateDefault: "默认",
			empty: "暂无数据",
			advanced: "高级",
			"rules.title": "读取规则",
			name: "名称",
			descriptionLabel: "描述",
			tags: "标签",
			updatedAt: "更新时间",
			createdAt: "创建时间",
			status: "状态",
			apply: "应用",
			confirmDelete: "确认删除",
			unnamed: "未命名",
			deleted: "已删除",
			"path.add": "添加",
			"path.addTitle": "添加路径",
			"path.remove": "移除",
			"path.invalid": "请填写非空的绝对路径。",
			"path.duplicate": "该路径已在列表中。",
			"path.deploymentReadonly": "（部署配置，只读）",
			"error.network": "无法连接到 Host，请确认插件已加载后重试。",
			"error.locked": "插件处于只读（locked）模式，写入被拒绝。",
			"error.badRequest": "请求参数不合法。",
			"error.notFound": "目标不存在或已被删除。",
			"error.internal": "Host 内部错误。",
			"error.badResponse": "Host 返回了无法解析的响应。",
			"error.conflict": "操作冲突，请刷新后重试。",
			"error.notActive": "会话尚未运行，无法执行该操作。",
			"error.notBound": "会话在运行，但本插件尚未接管它，真实装配暂不可预览。",
			"error.unknownOp": "Host 不支持该操作（可能是插件版本不匹配）。",
			"error.unknown": "未知错误。",
			"tab.prompts": "人设档案",
			"tab.plans": "能力方案",
			"tab.scopes": "作用域",
			"tab.trash": "回收站",
			"tab.intro.prompts": "管理可复用的人设档案：新建、编辑、复制、导入导出都在这里完成。每个档案包含人设开头、独立段与人设结尾三处定制。",
			"tab.intro.plans": "能力方案把技能、MCP 与插件工具组合成一套可复用的选择，可绑定到全局、工作区或会话层；人设档案在作用域层单独绑定。",
			"tab.intro.scopes": "作用域决定配置在哪里生效，合并优先级为 会话 > 工作区 > 全局；下方可切换层级查看与编辑。",
			"tab.intro.trash": "查看并恢复软删除的提示词、能力方案与会话配置；清空后不可恢复。",
			"nav.group.content": "内容",
			"nav.group.distribute": "分发",
			"nav.group.maintain": "维护",
			"tab.metricLayers": "配置层",
			"tab.metricManaged": "已接管",
			"tab.metricOrphans": "待清理",
			"settings.sidebarHint": "请在左侧栏「提示词与能力作用域」中设置人设档案、能力方案与作用域。",
			"settings.overview": "插件状态",
			"settings.dataDir": "数据目录",
			"settings.version": "版本",
			"settings.locked": "只读模式：Host 配置 locked=true，所有写入都会被拒绝。",
			"settings.writable": "可写",
			"settings.layers": "作用域层数",
			"settings.layersHint": "已保存的全局、工作区和会话配置；会话结束后仍会保留。",
			"settings.bound": "已接管会话 {count} 个",
			"overview.orphan": "已删除会话配置 {count} 条",
			"overview.orphanHint": "这些配置来自已不存在的会话。点击前往「作用域」页签清理；清理后移入回收站，可恢复。",
			"settings.boundHint": "本插件已为其装好会话级配置的会话数（这些会话必然在运行中）。接管失败的会话会在作用域列表中单独标出。",
			"card.guideTitle": "在设置中管理",
			"card.guideBody": "打开「设置 → 提示词与能力作用域」可管理人设档案、能力方案、技能来源与作用域；会话进行中点击输入框左侧按钮即可调整当前对话。",
			"card.stats": "数据统计",
			"card.prompts": "提示词：{count}",
			"card.plans": "能力方案：{count}",
			"card.layers": "已保存配置层：{count}",
			"card.shared": "会话内调整只影响当前对话；共享数据在设置页维护。",
			"prompt.new": "新建人设档案",
			"prompt.createTitle": "新建人设档案",
			"prompt.editTitle": "编辑人设档案",
			"prompt.name": "名称",
			"prompt.description": "描述",
			"prompt.body": "正文（Markdown）",
			"prompt.mode": "注入方式",
			"prompt.mode.append": "追加我的提示词（保留 DSH 人设）",
			"prompt.mode.replacePrefix": "我的提示词 + 去掉人设开头",
			"prompt.mode.replaceSuffix": "我的提示词 + 去掉人设结尾",
			"prompt.mode.replaceBoth": "我的提示词 + 完全接管人设",
			"prompt.modeHint": "旧版注入方式的兼容显示。新提示词请用下方三个定制位分别配置。",
			"placement.title": "系统提示词定制位",
			"placement.sectionHint": "三处可同时定制，各自独立；只有启用或自定义的位置会参与系统提示词。",
			"placement.intro": "DSH 按「顺序值」升序拼接系统提示词段。下面三处可同时配置：开头人设（顺序值 0）、独立段（顺序值 3050）、结尾人设（顺序值 10200）。每处三选一：「不动」保留 DSH 原有内容；「去掉」让这个位置变成空，不再发送任何内容；「自定义」用你写的文字替换原有内容。改动只作用于当前会话。",
			"placement.slot.prefix": "人设开头",
			"placement.slot.profile": "独立段",
			"placement.slot.suffix": "人设结尾",
			"placement.prefixHint": "顺序值 0 —— DSH 开头的身份声明（如「你是编码助手」）。不动=保留原文；去掉=此位置留空；自定义=用你的文字替换原文。",
			"placement.profileHint": "顺序值 3050 —— 插件自有的一段全新系统提示词，排在工具说明之后、MCP 段之前。勾选才生效，不勾则该段不存在。",
			"placement.suffixHint": "顺序值 10200 —— DSH 结尾的人设补充说明。不动=保留原文；去掉=此位置留空；自定义=用你的文字替换原文。",
			"placement.orderBadge": "顺序值 {order}",
			"placement.profileEnable": "启用这个独立段并填写正文",
			"placement.action.keep": "不动",
			"placement.action.remove": "去掉",
			"placement.action.custom": "自定义",
			"placement.action.off": "不填",
			"placement.bodyPlaceholder": "输入这一段要写进系统提示词的文字…",
			"prompt.tags": "标签（逗号分隔）",
			"prompt.empty": "还没有人设档案",
			"prompt.emptyHint": "新建一套人设档案，然后在作用域（全局/工作区）或会话里绑定它。",
			"prompt.count": "共 {count} 条",
			"prompt.nameRequired": "名称不能为空。",
			"prompt.saveFailed": "保存失败：{error}",
			"prompt.deleteConfirm": "删除提示词「{name}」？对象会移入回收站，可恢复。",
			"prompt.deleted": "已移入回收站。",
			"prompt.duplicated": "已复制提示词。",
			"prompt.export": "导出",
			"prompt.exportAll": "导出全部",
			"prompt.import": "导入 JSON",
			"prompt.importHint": "支持单个提示词对象、数组或 {items: [...]}；导入会新建档案。",
			"prompt.importDone": "已导入 {count} 条提示词。",
			"prompt.importFailed": "导入失败：{error}",
			"prompt.preview": "预览",
			"prompt.previewTitle": "提示词预览：{name}",
			"prompt.loadFailed": "提示词加载失败：{error}",
			"trash.hint": "软删除的提示词、能力方案与会话配置可恢复；恢复后重新出现在对应列表中，也可以单条永久删除。",
			"trash.empty": "回收站为空",
			"trash.restore": "恢复",
			"trash.restored": "已恢复。",
			"trash.trashedAt": "删除于 {time}",
			"trash.clear": "清空回收站",
			"trash.clearConfirm": "清空回收站？该操作不可恢复。",
			"trash.deleteConfirm": "永久删除「{name}」？该操作不可恢复。",
			"trash.deleteDone": "已永久删除。",
			"trash.kind.prompt": "提示词",
			"trash.kind.plan": "能力方案",
			"trash.kind.layer": "会话配置",
			"trash.layerName": "会话配置 · {id}",
			"trash.count": "共 {count} 条",
			"trash.emptyHint": "提示词、能力方案与会话配置的软删除记录都会出现在这里。",
			"trash.loadFailed": "回收站加载失败：{error}",
			"plan.new": "新建能力方案",
			"plan.createTitle": "新建能力方案",
			"plan.editTitle": "编辑能力方案",
			"plan.name": "名称",
			"plan.description": "描述",
			"plan.tags": "标签（逗号分隔）",
			"plan.skills": "技能",
			"plan.skillMode": "技能名单",
			"plan.skillModeHint": "全部启用=不限，可取消勾选单独排除；仅启用勾选=白名单，未勾选的技能将不可见。",
			"plan.skillsHint": "勾选即启用；「全部启用」模式下取消勾选写入停用名单，新技能仍默认启用。",
			"plan.skillModeAll": "全部启用",
			"plan.skillModeOnly": "仅启用勾选",
			"plan.mcpMode": "MCP server 名单",
			"plan.mcpModeHint": "全部启用=不限，新接入的 server 默认可用，可取消勾选单独排除；仅启用勾选=白名单，未勾选的 server 将不可见。",
			"plan.mcpModeAll": "全部启用",
			"plan.mcpModeOnly": "仅启用勾选",
			"plan.pluginToolsMode": "插件工具组名单",
			"plan.pluginToolsModeHint": "与真实 MCP server 完全独立。全部启用=不限，可取消勾选单独排除；仅启用勾选=白名单，未勾选的组不可见。",
			"plan.pluginToolsModeAll": "全部启用",
			"plan.pluginToolsModeOnly": "仅启用勾选",
			"plan.mcp": "MCP",
			"plan.mcpHint": "勾选即启用；「全部启用」模式下取消勾选写入停用名单，新接入的 server 仍默认可用。工具取消勾选即隐藏（新工具默认隐藏）。",
			"plan.mcpEmpty": "未发现可用的 MCP server。",
			"plan.pluginToolsHint": "与真实 MCP server 独立。插件自有工具按插件分组，一个插件一张卡；插件工具按组启停，不支持单独勾选某个工具，点「N个」可查看该组工具清单。方案不绑定会话，因此这里列出全部插件工具（全局 + 各 DSH 预设），具体会话只提供所选预设里的那些。",
			"plan.mcpDisabled": "停用 {count} 个",
			"plan.tools": "工具",
			"plan.noTools": "该 server 暂无已知工具。",
			"plan.empty": "还没有能力方案",
			"plan.emptyHint": "能力方案=技能名单+MCP 名单+插件工具组，可绑定到全局/工作区/会话。",
			"plan.count": "共 {count} 条",
			"plan.deleteConfirm": "删除能力方案「{name}」？对象会移入回收站，可恢复。",
			"plan.duplicated": "已复制能力方案。",
			"plan.saveFailed": "保存失败：{error}",
			"plan.loadFailed": "能力方案加载失败：{error}",
			"plan.nameRequired": "名称不能为空。",
			"plan.serverEnable": "启用该 server",
			"plan.toolEnable": "启用工具 {name}",
			"scope.newLayer": "新增作用域层",
			"scope.editLayer": "编辑作用域层",
			"scope.globalCreate": "添加全局层",
			"scope.globalCreateHint": "全局层是默认配置，对所有会话生效，且只能有一份。不添加时全部技能与 MCP 启用、不追加提示词。",
			"scope.scope": "作用域",
			"scope.global": "全局",
			"scope.workspace": "工作区",
			"scope.session": "会话",
			"scope.key": "键",
			"scope.globalKeyHint": "全局层 key 固定为 global。",
			"scope.workspaceKeyHint": "工作区 key 由 Host 按 cwd 哈希生成；可从已知目录中选择。",
			"scope.knownCwd": "已知工作区目录",
			"scope.plan": "能力方案",
			"scope.planNone": "无（不绑定能力方案）",
			"scope.planFollow": "跟随上层（不绑定）",
			"scope.prompt": "人设档案",
			"scope.promptNone": "不追加",
			"scope.promptFollow": "跟随上层",
			"scope.promptInherited": "继承自{scope}：{prompt}（已物化快照）",
			"scope.promptHint": "工作区层可直接绑定人设档案；留空则跟随全局层。",
			"scope.promptGlobalHint": "全局层的人设档案对所有会话生效；留空则不追加任何提示词。",
			"scope.blockFollowGlobal": "跟随方案 / 默认",
			"scope.overrideGroup": "覆盖方式",
			"scope.followCurrent": "当前生效内容来自：{source}",
			"scope.sourcePlan": "能力方案「{plan}」",
			"scope.sourceGlobal": "全局层",
			"scope.sourceDefault": "默认（全部启用）",
			"scope.skillMode": "技能启用模式",
			"scope.mcpMode": "MCP 启用模式",
			"scope.blockFollow": "跟随上层",
			"scope.blockOverride": "本层覆盖",
			"scope.followHint": "本块不写入该层，继续继承上层配置；上层变化会同步生效。",
			"scope.overrideHint": "本块整对象写入该层，之后上层变化不再影响这一项。",
			"scope.sectionAgents": "指令",
			"scope.sectionSkills": "技能",
			"scope.sectionMcp": "MCP",
			"scope.modeAll": "全部启用",
			"scope.modeOnly": "仅启用勾选",
			"scope.affected": "该目录下未冻结会话 {open} 个将受影响；已冻结会话 {frozen} 个不变。",
			"scope.cwdRequired": "请先填写工作区目录，才能解析项目级来源。",
			"scope.projectMcp": "项目 .mcp.json",
			"scope.projectMcpEmpty": "未发现项目 .mcp.json。",
			"scope.projectMcpDisabled": "项目 MCP 发现开关未打开；请到管理页「MCP」打开。",
			"scope.projectMcpHint": "工作区层决定项目 server 的启动与默认连接。「启动」让它待命；「连接」让继承本层的会话默认连上。真实连接只发生在会话面板。",
			"scope.projectMcpStale": "项目文件内容已变化，原来的启动/连接状态已失效，请重新勾选。",
			"scope.projectMcpStart": "启动",
			"scope.projectMcpStartHint": "启动：让这个 server 在本工作区待命；不启动则继承会话不能连接。",
			"scope.projectMcpConnect": "连接",
			"scope.projectMcpConnectHint": "连接：继承本层的会话默认连接该 server；会话里仍可自行断开。",
			"scope.projectMcpConnectionHint": "工作区层不建立真实连接；真实连接发生在会话面板。",
			"scope.projectMcpConflictHint": "与宿主已注册 server 同名，不能启动；请改名或改用官方连接器。",
			"scope.projectMcpUnsupportedHint": "不支持的 transport 或凭据引用，无法连接。",
			"scope.planInherited": "继承自{scope}：{plan}（已物化快照）",
			"scope.planSnapshotNone": "无（已物化快照）",
			"scope.empty": "还没有作用域层",
			"scope.emptyHint": "默认行为：全部技能与 MCP 启用、不追加提示词。",
			"scope.clear": "清除该层",
			"scope.configUpdatedAt": "配置更新于 {time}",
			"scope.configUpdatedAtHint": "该会话配置文件最后一次写入的时间，不是会话最近一次对话的时间。会话开始对话后配置锁定，这个时间不再变化。",
			"scope.clearConfirm": "清除作用域层 {scope} / {key}？该层配置将被删除。",
			"scope.clearDone": "已清除作用域层。",
			"scope.saved": "已保存作用域层。",
			"scope.saveFailed": "保存失败：{error}",
			"scope.keyRequired": "请填写 key。",
			"scope.loadFailed": "作用域加载失败：{error}",
			"scope.itemTitle": "{scope}层",
			"scope.group.sessionHint": "仅对单个会话生效，优先级最高。点标题打开会话，在「提示词与能力」浮层中修改；对话开始后配置锁定。",
			"scope.notSaved": "建档失败",
			"scope.notSavedHint": "该会话已被接管，但会话层未能写入磁盘（常见原因是数据目录不可写）。配置仍在本进程内生效，重启后会丢失，请检查数据目录权限。",
			"scope.group.workspaceHint": "对同一工作目录下的会话生效。",
			"scope.group.globalHint": "默认配置，对所有会话生效。",
			"scope.globalDefault": "全局默认配置",
			"scope.openSession": "打开该会话",
			"scope.openWorkspace": "打开该工作区目录",
			"scope.openWorkspaceFailed": "打开工作区失败：{error}",
			"scope.running": "已接管",
			"scope.liveOnly": "运行中·未接管",
			"scope.liveOnlyHint": "会话在运行，但本插件尚未完成接管；短暂出现正常，持续出现说明接管失败。",
			"pager.rowsPerPage": "条/页",
			"pager.jumpTo": "跳至",
			"pager.page": "页",
			"pager.prevPage": "上一页",
			"pager.nextPage": "下一页",
			"scope.orphanGroup": "已删除的会话（{count}）",
			"scope.orphanHint": "这些配置来自已不存在的会话，不会被任何对话使用。清理会移入回收站，可恢复；若会话以后被恢复，配置不会自动回来。",
			"scope.orphanBadge": "会话已删除",
			"scope.orphanTitle": "{id}",
			"scope.orphanClear": "清理配置",
			"scope.orphanClearAll": "清理全部已删除会话的配置",
			"scope.orphanConfirm": "清理已删除会话 {id} 的配置？配置会移到回收站，可恢复。",
			"scope.orphanConfirmAll": "清理 {count} 条已删除会话的配置？这些配置会移到回收站，可恢复。",
			"scope.orphanCleared": "已清理 {count} 条已删除会话的配置。",
			"scope.orphanNothing": "没有可清理的配置：会话仍存在或配置已不存在。",
			"scope.orphanUnknown": "暂时无法确认会话是否仍存在，本次不显示已删除会话的配置。",
			"scope.orphanOnly": "当前没有进行中的会话。",
			"scope.orphanTabHint": "其中 {count} 条来自已删除的会话",
			"scope.orphanSkipRunning": "会话正在运行，未清理。",
			"scope.orphanSkipExists": "该会话仍然存在，未清理。",
			"scope.orphanSkipMissing": "配置已不存在，无需清理。",
			"scope.orphanClearedPartial": "已清理 {count} 条；{skipped} 条未清理。",
			"tab.mcp": "MCP",
			"mcp.hint": "本页只读展示宿主当前可见的 MCP server 与工具；是否在本会话启用请在会话面板勾选。",
			"mcp.hostServers": "已接入的 MCP server",
			"mcp.hostServersHint": "当前宿主可见的全部 MCP server。插件自有工具在「插件工具」页管理；全局排除优先于能力方案与会话配置，MCP 页的勾选不能恢复被全局排除的组。",
			"mcp.toolCount": "{count} 个工具",
			"mcp.pluginTools": "插件工具",
			"mcp.projectDiscovery": "项目 .mcp.json",
			"mcp.projectDiscoveryHint": "默认关闭。打开后会从会话工作目录向上查找 .mcp.json。启动与连接状态由工作区层或会话面板管理；本页只控制是否允许发现。支持 stdio 与 streamable-http，不支持 OAuth 与 ${...}。",
			"mcp.projectDiscoveryEnabled": "允许在会话中发现项目 .mcp.json",
			"mcp.projectDiscoveryScopeHint": "启动/连接状态按工作区层保存；继承会话只能连接，显式方案会话使用合并开关。文件内容变化后需重新启动。",
			"mcp.projectDiscoverySaved": "项目 MCP 设置已保存",
			"tab.tools": "插件工具",
			"pluginTools.intro": "按已安装插件归属列出插件注册的工具，可整插件或按工具组排除。",
			"pluginTools.hint": "一个插件一张卡，卡内按工具小组展开；每张卡给出包名、版本、安装目录、包描述与工具清单。勾选「排除该插件」会排除其下所有小组，也可只排除某个小组。",
			"pluginTools.rules": "归属与生效规则",
			"pluginTools.foot": "归属优先取运行时捕获（插件注册工具时记录调用方入口包）与已安装包源码里的工具声明扫描；更早的注册再由 DSH 自带工具目录、profile 插件与 DSH 安装包名、包内工具名逐层推导（宿主不提供「工具由哪个插件注册」的元数据）；仍匹配不到静态包的标为「运行时注册」。排除是全局设置，优先级高于能力方案与会话配置：未排除的工具组仍以伪 server「plugin:<组名>」出现在会话面板与能力方案中，可按会话继续启停；已被排除的组不会出现在两者中，要恢复请在本页取消对应勾选（MCP 页不能覆盖全局排除）。",
			"pluginTools.summary": "共 {plugins} 个插件、{groups} 个工具组、{tools} 个工具",
			"pluginTools.summaryUnattributed": "另有 {count} 个工具组未归属到插件包",
			"pluginTools.fromPlugin": "插件",
			"pluginTools.fromDsh": "DSH 内建",
			"pluginTools.runtime": "运行时注册",
			"pluginTools.runtimeHint": "「{group}」未匹配到静态插件包，也不是本插件加载后捕获到的注册：通常由 MCP server/连接或会话中的临时注册产生，无法归属到具体插件包。",
			"pluginTools.toolCount": "{count}个",
			"pluginTools.groupCount": "{count}组",
			"pluginTools.excludePlugin": "排除该插件",
			"pluginTools.excludeGroup": "排除该组",
			"pluginTools.excluded": "已排除",
			"pluginTools.partiallyExcluded": "部分排除",
			"pluginTools.active": "生效中",
			"pluginTools.version": "v{version}",
			"pluginTools.noDescription": "插件包没有提供描述。",
			"pluginTools.toolsTitle": "工具（{count}）",
			"pluginTools.noTools": "该来源没有可见工具。",
			"pluginTools.empty": "当前宿主没有可管理的插件工具。",
			"pluginTools.saved": "已保存插件工具的排除设置。",
			"pluginTools.locked": "只读模式：可以查看，不能修改排除设置。",
			"pluginTools.dshExcludeTitle": "排除 DSH 内建插件？",
			"pluginTools.dshExcludeMessage": "「{name}」是 DSH 发行版自带的插件，包含 {count} 个工具。排除后这些工具不再提供给模型，DSH 的对应功能会直接不可用或报错（例如会话检索、时间线、计划任务、MCP 资源读取等）。这是全局设置，可随时取消排除恢复，但排除期间依赖这些工具的操作都会失败。",
			"pluginTools.dshExcludeGroupMessage": "「{name}」的 {group} 组属于 DSH 发行版自带的插件，包含 {count} 个工具。排除后这些工具不再提供给模型，DSH 的对应功能会直接不可用或报错（例如会话检索、时间线、计划任务、MCP 资源读取等）。这是全局设置，可随时取消排除恢复，但排除期间依赖这些工具的操作都会失败。",
			"pluginTools.dshExcludeConfirm": "仍要排除",
			"pluginTools.dshDisableTitle": "停用 DSH 内建插件工具？",
			"pluginTools.dshDisableMessage": "「{name}」是 DSH 发行版自带的插件，包含 {count} 个工具。停用后这些工具不再提供给模型，DSH 的对应功能会直接不可用或报错（例如会话检索、时间线、计划任务、MCP 资源读取等）。可随时重新勾选恢复，但停用期间依赖这些工具的操作都会失败。",
			"pluginTools.dshDisableGroupMessage": "「{name}」的 {group} 组属于 DSH 发行版自带的插件，包含 {count} 个工具。停用后这些工具不再提供给模型，DSH 的对应功能会直接不可用或报错（例如会话检索、时间线、计划任务、MCP 资源读取等）。可随时重新勾选恢复，但停用期间依赖这些工具的操作都会失败。",
			"pluginTools.dshDisableConfirm": "仍要停用",
			"tab.agents": "指令来源",
			"agents.hint": "本页列出宿主 agent-instructions 默认读取的指令位置，并管理本插件补充的指令目录；不改变宿主自己的扫描范围。勾选「排除此来源」后，该来源的指令文件不再下发到模型。",
			"agents.sourcesTitle": "DSH 读取的指令来源",
			"agents.sourcesHint": "按 DSH 的读取顺序由宽到窄排列（读取序号 1、2、3…，不是技能 rank，也不是系统提示词的顺序值）：序号小的先读、范围更宽，序号大的后读、更具体，内容冲突时后者优先。每行给出符号写法、当前环境下的真实路径，以及它读取哪些文件名。这些位置由宿主读取：勾选「排除此来源」不会阻止宿主读取，而是由本插件在每次请求前把这些来源的指令段从注入消息里裁掉，模型看不到内容（已经进入会话历史的内容不会回溯删除）。",
			"agents.step": "读取顺序 {step}",
			"agents.fromDsh": "DSH 读取",
			"agents.fromPlugin": "本插件补充",
			"agents.realPath": "真实路径：",
			"agents.exists": "（已存在，会下发）",
			"agents.missing": "（不存在，DSH 会跳过）",
			"agents.unresolved": "无法定位真实路径",
			"agents.unresolvedUnknown": "当前环境没有对应的路径。",
			"agents.files": "读取：{files}",
			"agents.groupUnknown": "未标注来源",
			"agents.sessionHint": "本页按来源整体排除，优先级高于会话抽屉与作用域层的逐份勾选：被排除来源的文件在两处都显示为不可勾选。某份文件是否在某个会话下发，在会话抽屉的 AGENTS.md 分区逐份勾选（只影响该会话）。",
			"agents.exclude": "排除此来源",
			"agents.excludedBadge": "来源已排除",
			"agents.title": "指令文件目录（AGENTS.md）",
			"agents.titleHint": "绝对路径且目录必须存在。读取每个目录顶层的 AGENTS.md 与 CLAUDE.md，不递归子目录。这些文件由本插件补充，DSH 自己不会读。",
			"agents.placeholder": "/absolute/path/to/instructions",
			"agents.empty": "还没有追加的指令文件目录。",
			"agents.saved": "指令来源设置已保存：新的目录从下一次读取起生效，来源排除从下一次请求起生效。",
			"tab.sources": "技能来源",
			"sources.hint": "本页只控制插件补充发现的技能目录与会话开关，不改变官方 Agent 预设内 skill-filesystem 的扫描。",
			"sources.builtin": "DSH 提供的来源",
			"sources.all": "全部来源",
			"sources.allHint": "按 rank 从小到大排列（数值小的优先，同名技能由它决定胜出）。每张卡片可展开查看当前从该来源发现的技能与真实路径；当前有技能的来源会用蓝色边框高亮。勾选即从本插件目录与模型可见技能中排除该来源。",
			"sources.rank": "rank {rank}",
			"sources.rankUnknown": "rank 未知（由其他插件注册）",
			"sources.fromDsh": "DSH 扫描",
			"sources.fromPlugin": "本插件补充",
			"sources.builtinHint": "下面每行先写来源的符号写法，再给出它在当前环境对应的真实目录；解析不出来的会说明原因。",
			"sources.realPath": "真实目录：",
			"sources.exists": "（已存在）",
			"sources.missing": "（不存在，DSH 会跳过）",
			"sources.unresolved": "无法定位真实目录",
			"sources.unresolvedUnknown": "当前环境没有对应的目录。",
			"sources.projectHint": "项目级：每个会话从 cwd 向上到仓库根的 .agents/skills（运行时按会话解析）。",
			"sources.deployment": "部署配置追加根（只读）",
			"sources.deploymentHint": "来自插件配置 extraSkillRoots；修改需调整 profile 配置。",
			"sources.custom": "自定义根",
			"sources.customHint": "绝对路径且目录必须存在，保存时校验。这些目录中的技能会进入本插件目录和会话开关。",
			"sources.rootPlaceholder": "/absolute/path/to/skills",
			"sources.emptyRoots": "还没有自定义根。",
			"sources.excluded": "排除来源",
			"sources.excludedHint": "勾选后这些来源的技能不会出现在本插件目录与模型可见技能中。每项给出它的目录规则与当前环境下的真实位置。",
			"sources.noSources": "没有可排除的来源。",
			"sources.inUse": "（当前有技能来自这里）",
			"sources.notInUse": "（当前没有技能来自这里）",
			"sources.noNote": "暂无说明。",
			"sources.pathUnknown": "（未知路径）",
			"sources.summary": "当前共发现 {skills} 个技能，来自 {sources} 个来源。",
			"sources.noSingleDir": "该来源没有单一目录：{count} 个技能的真实路径见下方「该来源的技能」。",
			"sources.skillsTitle": "该来源的技能（{count}）",
			"sources.skillsEmpty": "该来源当前没有发现技能。",
			"sources.exclude": "排除此来源",
			"sources.saved": "技能来源已保存，新的目录从下一次读取起生效。",
			"root.projectDsh.path": "<仓库根>/.dsh/skills",
			"root.projectDsh.note": "项目级：DSH 从会话 cwd 向上找到含 .git 的目录作为仓库根，再扫它下面的 .dsh/skills。",
			"root.openaiProject.path": "<cwd 各层>/.agents/skills",
			"root.openaiProject.note": "项目级：本插件补充扫描 cwd 到仓库根之间每层的 .agents/skills（DSH 只扫仓库根一层）。",
			"root.projectAgents.path": "<仓库根>/.agents/skills",
			"root.projectAgents.note": "项目级：DSH 扫仓库根下的 .agents/skills（只扫仓库根这一层，不逐层）。",
			"root.runtime.path": "（无磁盘目录）",
			"root.runtime.note": "运行时注册的进程内技能：其他插件通过 ctx.skills.register() 注册，不对应磁盘目录。",
			"root.custom.path": "<Agent 预设>/customSkillDirs",
			"root.custom.note": "当前生效预设的 customSkillDirs 配置项。web profile 的 standard/ptc/cordis 预设指向该预设包内的 skills 目录。",
			"root.userDsh.path": "$DSH_HOME/skills",
			"root.userDsh.note": "DSH 自己的用户级技能目录。$DSH_HOME 未设置时就是 ~/.dsh。",
			"root.openaiCustom.path": "<本插件配置>/extraSkillRoots",
			"root.openaiCustom.note": "本插件配置文件里的 extraSkillRoots，加上设置页「自定义根」追加的目录。",
			"root.userAgents.path": "~/.agents/skills",
			"root.userAgents.note": "跨工具共享的用户级技能目录。DSH 的 user-agents 来源，改 $DSH_AGENTS_HOME 会整体改到别处。",
			"root.skillMarket.path": "<插件数据目录>/skills",
			"root.skillMarket.note": "本插件「Skills 市场」安装的技能目录；在技能来源页的「自定义根」之外单独列出，可按来源排除。",
			"root.bundled.path": "$DSH_BUNDLED_SKILL_DIR 或插件包内置 assets",
			"root.bundled.note": "DSH 发行版与插件包内置的技能（如 @deepseek-ai/dsh-skill-office 的 assets）。优先级最低，同名技能会被其他来源覆盖；没有单一目录，技能真实路径见该来源的可展开技能清单。",
			"root.unresolved.sessionRepo": "随会话 cwd 变化，运行时解析出仓库根后才有绝对路径",
			"root.unresolved.sessionEachLevel": "随会话 cwd 变化，每层目录在运行时逐层解析",
			"root.unresolved.noDirectory": "进程内注册的技能没有对应目录",
			"root.unresolved.presetNotFound": "无法定位 {package}（已尝试：{tried}）",
			"root.unresolved.customRoots": "由插件配置与用户设置决定，见下方「自定义根」列表",
			"root.unresolved.bundled": "$DSH_BUNDLED_SKILL_DIR 未设置；内置技能由各插件包自带，真实路径见下方该来源的技能清单",
			"root.unresolved.noDirectoryGeneric": "当前环境没有对应的目录",
			"instruction.userDsh.path": "$DSH_HOME/AGENTS.md",
			"instruction.userDsh.note": "用户级：harness home 下的单个 AGENTS.md，对所有会话生效。$DSH_HOME 未设置时就是 ~/.dsh。",
			"instruction.userAgents.path": "~/.agents/AGENTS.md",
			"instruction.userAgents.note": "跨工具共享的用户级指令文件（$DSH_AGENTS_HOME，默认 ~/.agents）。与上一条的内容相同则只下发一次；改环境变量会整体改到别处。",
			"instruction.project.path": "<仓库根>…<cwd>",
			"instruction.project.note": "项目级：从会话 cwd 向上找到含 .git 的目录作为仓库根，再逐层向下到 cwd；每层先读 AGENTS.md / CLAUDE.md，再读 AGENTS.local.md / CLAUDE.local.md 覆盖层。越靠近 cwd 越具体，内容冲突时后者优先。",
			"instruction.sessionNested.path": "<cwd 下的子目录>",
			"instruction.sessionNested.note": "会话内动态：模型经 fs 工具读写某个子目录时，补读该目录的同组候选文件（提示词里以 Additional instructions 出现），不限于启动时的仓库根→cwd 链。",
			"instruction.pluginExtra.path": "<本插件配置>/extraAgentsRoots",
			"instruction.pluginExtra.note": "本插件补充的指令目录：每个目录顶层的这两个文件，不递归；已出现在 DSH 清单里的文件跳过。DSH 自己不会读这些位置。",
			"instruction.unresolved.project": "随会话 cwd 变化：运行时从仓库根（含 .git 的目录）逐层解析到 cwd 才有绝对路径",
			"instruction.unresolved.sessionNested": "只在会话内按工具实际触达的目录解析",
			"instruction.unresolved.pluginExtra": "由插件配置与用户设置决定，见下方「指令文件目录」列表",
			"instruction.unresolved.noPath": "当前环境没有对应的路径",
			"tab.market": "Skills 市场",
			"market.hint": "添加多个 Skills 市场或技能库，浏览并安装技能到本机；安装后的技能会出现在「技能来源」与会话技能开关中。",
			"market.sources": "市场与技能库",
			"market.summary": "{sources} 个来源 · 已安装 {installed} 个技能",
			"market.rules": "安装与信任说明",
			"market.warning": "市场与技能库中的技能是第三方提供的指令文本。本插件只下载文件，不执行其中的脚本；安装前请确认来源可信，安装后可在会话面板按需关闭。",
			"market.howItWorks": "技能安装到插件的「技能数据目录/skills」，来源标记为 skill-market。安装后可在「技能来源」页单独排除该来源；卸载只会删除本插件安装的副本。",
			"market.locked": "插件处于只读模式，无法添加来源、安装或卸载技能。",
			"market.addTitle": "添加来源",
			"market.editTitle": "编辑来源",
			"market.kind": "类型",
			"market.kind.skills-sh": "Skills 市场",
			"market.kind.github": "GitHub 技能库",
			"market.kind.local": "本地技能库",
			"market.name": "显示名称",
			"market.nameHint": "留空时按来源自动命名。",
			"market.namePlaceholder": "如：团队技能库",
			"market.location": "位置",
			"market.locationPlaceholder.skills-sh": "https://skills.sh",
			"market.locationPlaceholder.github": "owner/repo 或 https://github.com/owner/repo",
			"market.locationPlaceholder.local": "/absolute/path/to/skills",
			"market.locationHint.skills-sh": "兼容 skills.sh HTTP API 的市场地址；也可填 SkillsMP、Tessl Registry 的官网地址（默认已自带这三家）。同一个地址只会保存一次。",
			"market.locationHint.github": "公开 GitHub 仓库；可在地址中写 /tree/<ref>/<子目录> 限定分支与扫描范围。",
			"market.locationHint.local": "本机上的绝对路径目录，递归发现 <任意子目录>/SKILL.md 与顶层 <name>.md。",
			"market.locationRequired": "请填写来源位置。",
			"market.add": "添加来源",
			"market.save": "保存修改",
			"market.added": "来源已添加；在下方选择它即可浏览技能。",
			"market.updated": "来源已更新。",
			"market.remove": "移除来源",
			"market.removeTitle": "移除这个来源？",
			"market.removeMessage": "将移除来源「{name}」。已经安装的技能不会被删除，仍会留在本机并出现在技能来源中。",
			"market.removed": "来源已移除。",
			"market.emptySources": "还没有添加 Skills 市场或技能库。",
			"market.emptySourcesHint": "可以添加 skills.sh 兼容市场、GitHub 技能库或本地技能库；同一个页面可添加多个来源。",
			"market.browse": "浏览",
			"market.browsing": "正在浏览",
			"market.browseTitle": "浏览：{name}",
			"market.catalogCount": "共 {count} 个技能",
			"market.refresh": "刷新目录",
			"market.searchPlaceholder": "搜索技能名称或描述",
			"market.searchClear": "清除搜索",
			"market.search": "搜索",
			"market.searchMin": "搜索词至少需要 {count} 个字符。",
			"market.searchHint.skills-sh": "输入至少 2 个字符后点「搜索」；留空时显示安装热度榜单。",
			"market.searchHint.skillsmp": "输入关键词后点「搜索」；SkillsMP 只支持关键词搜索，没有留空榜单。",
			"market.searchHint.tessl": "输入关键词后点「搜索」；留空时列出 Tessl Registry 的全部技能。",
			"market.searchHint.library": "输入关键字即时过滤当前技能库。",
			"market.searchRequired": "该市场需要输入关键词后搜索。",
			"market.builtin": "默认",
			"market.catalogEmpty": "没有发现技能。",
			"market.catalogEmptyHint": "确认来源地址或路径正确，并包含合法的 SKILL.md（或顶层平铺 .md）。",
			"market.installedBadge": "已安装",
			"market.installedElsewhere": "同名技能已由其他来源安装",
			"market.version": "版本 {version}",
			"market.installs": "{count} 次安装",
			"market.preview": "预览",
			"market.previewFiles": "包含文件（{count}）",
			"market.install": "安装",
			"market.installing": "安装中…",
			"market.reinstall": "重新安装",
			"market.overwriteInstall": "覆盖安装",
			"market.uninstall": "卸载",
			"market.installSuccess": "已安装技能：{name}",
			"market.uninstallSuccess": "已卸载技能：{name}",
			"market.overwriteTitle": "覆盖同名技能？",
			"market.overwriteMessage": "本机已经安装了技能「{name}」。继续将用当前条目覆盖它，原文件不会保留。",
			"market.overwriteConfirm": "覆盖安装",
			"market.uninstallTitle": "卸载技能？",
			"market.uninstallMessage": "将从本插件安装目录删除技能「{name}」。如果它来自本地技能库，库中的原始文件不受影响。",
			"market.ref": "分支 {ref}",
			"market.subpath": "子目录 {path}",
			"market.installedTitle": "已安装技能",
			"market.installedHint": "这些技能由本插件安装，保存在插件数据目录的 skills 子目录，并作为 skill-market 来源参与技能开关。",
			"market.installedEmpty": "还没有通过 Skills 市场安装的技能。",
			"market.installedFrom": "来自 {source}",
			"skills.groupUnknown": "未标明来源",
			"skills.groupCount": "{count} 个",
			"skills.groupToggle": "整组启用/取消：{source}",
			"skills.groupUnknownHint": "来源「{source}」由当前装配中的技能 provider 提供，暂无内置说明。",
			"session.openPanel": "提示词与能力",
			"session.panelTitle": "当前会话能力",
			"session.tooltip": "管理本会话的提示词、技能与 MCP",
			"session.noSession": "无法获取会话标识，面板不可用。",
			"session.loading": "正在读取会话状态…",
			"session.loadFailed": "会话状态读取失败：{error}",
			"session.noLayer": "本会话尚未绑定能力方案",
			"session.noLayerHint": "可直接选择一个能力方案，或保持默认：全部技能与 MCP 启用、不追加提示词。",
			"session.plan": "能力方案",
			"session.planDefault": "默认（不绑定）",
			"session.planInheritedName": "继承自{scope}：{plan}",
			"session.inheritedLockedHint": "当前配置{source}，下方技能/MCP 等设置只读；人设档案可单独选择；要调整其它项请在上方选择一个会话域能力方案。",
			"session.promptAppend": "临时追加文本",
			"session.promptAppendHint": "追加在本插件提示词段末尾，仅本会话生效。",
			"session.skills": "技能",
			"session.mcp": "MCP",
			"session.agentsMd": "AGENTS.md",
			"session.agentsMdHint": "勾选=启用；取消勾选后本会话不再收到该文件的内容。按宿主读取顺序分组；同一份内容（软链或完全一样的副本）DSH 只下发一份，每组只显示实际下发的那一份，勾选联动。来源已在「指令来源」页被全局排除的文件不可勾选。",
			"session.agentsMdGroupToggle": "整组启用/取消：{label}",
			"session.agentsMdMerged": "合并 {count} 份",
			"session.agentsMdMergedHint": "这些文件内容相同（软链或完全一样的副本），DSH 只会下发其中一份，因此勾选联动：勾任意一份=整组启用。",
			"session.agentsMdMergedLeader": "实际下发：{path}",
			"session.agentsMdMergedSkipped": "不单独下发：{path}",
			"session.mcpEmpty": "本会话没有可用的 MCP server。",
			"session.pluginToolsHint": "按插件分组：一个插件一张卡，卡内每个工具小组默认收起，点「N个」可查看该组工具清单。插件工具按组启停，不支持单独勾选某个工具；取消勾选插件即本会话停用其下全部小组。标「当前会话未提供」的小组是宿主按条件注册的（预设未包含、Team 模式、PTC 模式、联网凭据等），当前会话拿不到，只读展示；全局排除优先于方案与会话配置，被排除的小组不在这里出现，需到管理页「插件工具」取消排除。",
			"session.pluginToggle": "整组启用/取消：{name}",
			"session.pluginMissing": "当前会话未提供",
			"session.pluginMissingHint": "宿主没有为当前会话注册这些工具：所选 DSH 预设可能未包含该插件，或插件按条件注册（Team 模式、PTC 模式、联网凭据等）而当前会话不满足条件。勾选也不会生效，因此只读展示。",
			"session.ptcHint": "本会话使用 PTC 模式：模型只能直接调用 run_code，其余工具都在程序里通过 SDK 调用；这里的勾选照常生效。",
			"session.tools": "工具",
			"session.effective": "当前生效",
			"session.profile": "人设档案",
			"session.profileInheritedName": "继承自{scope}：{name}",
			"session.promptProfileDefault": "不追加提示词",
			"session.promptProfileHint": "与能力方案独立：新会话可以单独选择人设档案；留空则继承工作区/全局层绑定的档案。",
			"session.promptMode": "提示词模式",
			"session.sourcePlan": "来源方案",
			"session.apply": "保存到本会话",
			"session.applied": "已保存：本会话尚未开始对话，配置将在发出第一条消息时定型。",
			"session.reset": "恢复默认",
			"session.resetDisabledHint": "这个会话没有单独保存过设置，无需恢复。",
			"session.resetConfirm": "确定忘掉这个会话里单独做的所有设置吗（能力方案、技能勾选、MCP 开关等）？忘掉后，这个会话会跟随当前工作区的设置；没有工作区设置就跟随全局设置；两者都没有就恢复为全部技能与 MCP 都启用、不追加提示词。其他会话不受影响。",
			"session.resetConfirmDirty": "确定放弃刚才没保存的改动，并忘掉这个会话里单独做的所有设置吗？之后这个会话会跟随当前工作区的设置；没有工作区设置就跟随全局设置；两者都没有就恢复为全部技能与 MCP 都启用、不追加提示词。其他会话不受影响。",
			"session.resetDone": "已恢复默认。",
			"session.resetToWorkspace": "已忘掉本会话设置，现在跟随当前工作区的配置。",
			"session.resetToGlobal": "已忘掉本会话设置，现在跟随全局配置。",
			"session.resetToInitial": "已忘掉本会话设置，现在全部技能与 MCP 都启用、不追加提示词。",
			"session.saveFailed": "保存失败：{error}",
			"session.preview": "预览提示词",
			"session.instructionPreview": "预览指令",
			"session.nextTurn": "保存后在本会话发出第一条消息时定型，此后不再变化。",
			"session.nextTurnShort": "下次生效",
			"session.frozenEffective": "配置已锁定，当前生效配置不再变化。",
			"session.frozenShort": "已锁定",
			"session.dirtyHint": "会话配置已修改，尚未保存；点「预览提示词」查看效果，点「保存并应用」写入本会话。",
			"session.dirtyShort": "已修改，尚未保存",
			"session.closeTitle": "放弃未保存的修改？",
			"session.closeConfirm": "当前能力方案配置尚未保存，关闭后将丢失这些修改。",
			"session.closeDiscard": "放弃并关闭",
			"session.skillsHint": "勾选=启用；取消勾选=本会话禁用。",
			"session.skillMode": "技能名单",
			"session.skillModeHint": "全部启用=不限，未列出的新技能默认启用，可取消勾选单独排除；仅启用勾选=白名单，未勾选的技能本会话不可见。",
			"session.skillModeAll": "全部启用",
			"session.skillModeOnly": "仅启用勾选",
			"session.skillModeEmptyHint": "启用名单为空：保存后将停用本会话的全部技能。",
			"session.mcpHint": "勾选即本会话启用；「全部启用」模式下取消勾选写入停用名单，新接入的 server 默认可用；工具取消勾选即隐藏。",
			"session.mcpMode": "MCP server 名单",
			"session.mcpModeHint": "全部启用=不限，本会话接纳新接入的 server，可取消勾选单独排除；仅启用勾选=白名单，未勾选的 server 不可见。",
			"session.mcpModeAll": "全部启用",
			"session.mcpModeOnly": "仅启用勾选",
			"session.projectMcp": "项目 .mcp.json",
			"session.projectMcpHint": "项目 MCP 来自当前工作目录的 .mcp.json。继承工作区的会话：启动继承工作区，本会话只能连接/断开；自己选能力方案的会话：启动与连接合并为一个开关。开关属于会话配置：点「保存到本会话」后才真正启动、连接或断开，保存前只是预览。会话发出第一条消息后，连接状态与其余配置一起定型。",
			"session.projectMcpDisabled": "项目 MCP 自动发现已关闭；如需使用，请到管理页「MCP」打开开关。",
			"session.projectMcpFrozenHint": "本会话已开始对话，项目 MCP 状态已锁定：不能再连接、断开或启动。",
			"session.projectMcpRefresh": "刷新项目状态",
			"session.projectMcpNoFile": "在 {cwd} 及上层目录没有找到 .mcp.json。",
			"session.projectMcpFile": "来源：{file}",
			"session.projectMcpEmpty": "文件里没有声明 mcpServers。",
			"session.projectMcpStatus.pending": "待命",
			"session.projectMcpStatus.connected": "已连接",
			"session.projectMcpStatus.failed": "连接失败",
			"session.projectMcpStatus.unsupported": "不支持",
			"session.projectMcpStatus.conflict": "名称冲突",
			"session.projectMcpInherited": "继承工作区：启动由工作区层决定，本会话只能连接/断开。",
			"session.projectMcpPlan": "显式选方案：项目 MCP 使用一个「启动并连接」开关。",
			"session.projectMcpStale": "项目文件内容已变化，原状态已失效；请到工作区层重新启动（显式方案会话请重新勾选并保存）。",
			"session.projectMcpPendingOn": "保存后打开",
			"session.projectMcpPendingOff": "保存后关闭",
			"session.projectMcpStarted": "已启动",
			"session.projectMcpNotStarted": "未启动",
			"session.projectMcpConnect": "连接",
			"session.projectMcpConnectHint": "连接只影响本会话，保存后生效；关闭并保存后回到待命。",
			"session.projectMcpMerged": "启动并连接",
			"session.projectMcpMergedHint": "打开并保存后启动并连接；关闭并保存后停止并断开。",
			"session.projectMcpRetry": "重试",
			"session.projectMcpRetryDirty": "有未保存的改动：先保存再重试，避免刷新时丢掉改动。",
			"session.projectMcpNotStartedHint": "工作区没有启动这个 server，本会话无法连接。",
			"session.projectMcpToolCount": "{count} 个工具",
			"session.pluginToolsMode": "插件工具组名单",
			"session.pluginToolsModeHint": "与真实 MCP server 独立；全部启用=不限，可取消勾选单独排除；仅启用勾选=白名单。",
			"session.pluginToolsModeAll": "全部启用",
			"session.pluginToolsModeOnly": "仅启用勾选",
			"session.locked": "只读模式：无法保存。",
			"session.openInSettings": "在设置中管理共享数据",
			"session.notActive": "该会话当前没有存活的 Agent（例如 DSH 刚重启、这个会话还没重新打开）。下面只显示已保存的作用域层配置；在这个会话里发送一条消息即可建立连接。",
			"session.notBound": "该会话在运行，但本插件尚未完成接管。若会话尚未开始，配置可先保存并在接管后生效；此时不提供真实装配预览。",
			"session.frozen": "本会话已开始对话，配置已锁定。中途修改会改变本插件负责的系统提示词段，因此只保留预览。如需不同配置，请新建会话。",
			"session.frozenHint": "本会话已开始对话，配置已锁定，不能再修改。",
			"session.layersTitle": "作用域层",
			"session.layerSession": "会话层",
			"session.layerWorkspace": "工作区层",
			"session.layerGlobal": "全局层",
			"session.prepareTitle": "会话开始前选择",
			"session.prepareHint": "当前会话没有活跃 Agent：可先为某个工作区目录预先选择能力方案与人设档案，Host 在该目录的新会话创建时消费一次。",
			"session.prepareCwd": "工作区目录（cwd）",
			"session.prepareSubmit": "预先选择",
			"session.prepareDone": "已记录会话前选择（token：{token}）。",
			"session.prepareFailed": "会话前选择失败：{error}",
			"session.pending": "待消费的会话前选择：{count}",
			"session.pendingEmpty": "没有待消费的会话前选择。",
			"session.planPreviewHint": "方案选择尚未保存（含切回继承）；下方配置已按目标方案显示，点击「保存并应用」写入本会话。",
			"preview.title": "预览提示词",
			"preview.section": "段落",
			"preview.order": "顺序值",
			"preview.orderHint": "DSH 按这个数值升序拼接系统提示词段；同号再按段名的代码单元顺序。它不渲染进提示词。",
			"preview.source": "来源",
			"preview.chars": "字数",
			"preview.tokens": "token 估算",
			"preview.rendered": "渲染全文",
			"preview.totalTokens": "合计 token 估算：{tokens}",
			"preview.totalChars": "合计字数：{chars}",
			"preview.emptySections": "没有可展示的段落。",
			"preview.loadFailed": "预览加载失败：{error}",
			"preview.loading": "正在生成预览…",
			"preview.disabled": "已停用",
			"preview.hostSection": "宿主固定",
			"preview.pluginSection": "本插件注入",
			"preview.refresh": "重新生成",
			"preview.copyRendered": "复制全文",
			"preview.noText": "（Host 未返回该段文本）",
			"preview.sessionDynamicHint": "此预览是当前时刻的真实装配。会话配置固化只锁定本插件管理的选择（能力方案、技能、MCP、插件工具组、人设），不会把系统提示词快照化；宿主或其他插件按运行状态动态生成的段（如 plugin:* 规则段在首次调用对应工具后才注入）之后可能出现、变空或变化，DSH 以追加的系统更新表达这些变化，实际提示词可能与此不同。",
			"preview.emptyNow": "当前为空",
			"preview.emptyNowHint": "该段此刻没有文本；若由插件或宿主按运行状态生成，开聊后可能出现内容。",
			"preview.pluginSourceHint": "该段由插件自行提供，可能随该插件的运行状态变化，不随本插件配置固化。",
			"instructions.title": "预览指令",
			"instructions.hint": "按当前配置推算：会话首轮请求时会收到这些指令消息（user 角色，`<system-reminder>` 帧），与上面的系统提示词是两个独立对象。面板里未保存的勾选同样生效；会话运行中按需补读的子目录指令不在这里。",
			"instructions.empty": "当前配置下没有可下发的指令文件（都被取消勾选，或目录里没有 AGENTS.md / CLAUDE.md）。",
			"instructions.summary": "{files} 份文件 → {messages} 条指令消息",
			"instructions.files": "将下发的指令文件",
			"instructions.file": "文件",
			"instructions.messages": "将下发的指令消息",
			"instructions.labelHost": "宿主读取（用户级 + 项目链）",
			"instructions.labelPlugin": "本插件追加目录",
			"instructions.messageFiles": "{count} 份文件",
			"instructions.toggleHint": "展开或收起「{label}」这条指令消息的原文",
			"preview.expand": "展开",
			"preview.collapse": "收起",
			"preview.expandAll": "全部展开",
			"preview.collapseAll": "全部收起",
			"preview.sectionList": "段落清单",
			"preview.summary": "{count} 个段落，约 {tokens} token"
		};
		/** 英文文案。 */
		const en = {
			title: "Prompt & capability scope",
			description: "Choose the system prompt, skills and MCP each conversation receives.",
			loading: "Loading…",
			loadFailed: "Failed to load: {error}",
			retry: "Retry",
			cancel: "Cancel",
			close: "Close",
			confirm: "Confirm",
			"modeOnly.title": "Switch to “only checked”?",
			"modeOnly.generic": "After switching, only checked items take effect; unchecked and newly added {item} stay disabled.",
			"modeOnly.empty": "Nothing is checked right now; switching and saving disables every {item}.",
			"modeOnly.apply": "Switch",
			save: "Save",
			saving: "Saving…",
			create: "New",
			edit: "Edit",
			delete: "Delete",
			duplicate: "Duplicate",
			refresh: "Refresh",
			search: "Search",
			"search.placeholder": "Search name, description or tags",
			"search.empty": "No results for “{keyword}”",
			"search.clear": "Clear search",
			none: "None",
			unknown: "Unknown",
			actions: "Actions",
			copy: "Copy",
			copied: "Copied",
			copyFailed: "Copy failed",
			enabled: "Enabled",
			disabled: "Disabled",
			stateDefault: "Default",
			empty: "No data yet",
			advanced: "Advanced",
			"rules.title": "Read rules",
			name: "Name",
			descriptionLabel: "Description",
			tags: "Tags",
			updatedAt: "Updated",
			createdAt: "Created",
			status: "Status",
			apply: "Apply",
			confirmDelete: "Confirm deletion",
			unnamed: "Untitled",
			deleted: "Deleted",
			"path.add": "Add",
			"path.addTitle": "Add path",
			"path.remove": "Remove",
			"path.invalid": "Enter a non-empty absolute path.",
			"path.duplicate": "That path is already in the list.",
			"path.deploymentReadonly": "(deployment config, read-only)",
			"error.network": "Cannot reach the host. Check that the plugin is loaded and try again.",
			"error.locked": "The plugin is locked (read-only); writes are rejected.",
			"error.badRequest": "Invalid request parameters.",
			"error.notFound": "The target does not exist or was deleted.",
			"error.internal": "Internal host error.",
			"error.badResponse": "The host returned an unreadable response.",
			"error.conflict": "Conflicting change; refresh and try again.",
			"error.notActive": "The session is not running yet; this operation is unavailable.",
			"error.notBound": "The session is running, but this plugin has not taken it over yet; the real assembly cannot be previewed.",
			"error.unknownOp": "The host does not support this operation (plugin version mismatch?).",
			"error.unknown": "Unknown error.",
			"tab.prompts": "Persona profiles",
			"tab.plans": "Capability plans",
			"tab.scopes": "Scopes",
			"tab.trash": "Trash",
			"tab.intro.prompts": "Manage reusable persona profiles: create, edit, duplicate, import and export. Each profile customizes the persona opener, an optional standalone section and the persona closer.",
			"tab.intro.plans": "A capability plan combines skills, MCP servers and plugin tool groups into one reusable selection you can bind to a global, workspace or session layer; persona profiles are bound separately on scope layers.",
			"tab.intro.scopes": "Scopes decide where a configuration applies. Merge priority is session > workspace > global; switch layers below to review or edit them.",
			"tab.intro.trash": "Review and restore soft-deleted prompts, capability plans and session settings; emptying the trash cannot be undone.",
			"nav.group.content": "Content",
			"nav.group.distribute": "Distribution",
			"nav.group.maintain": "Maintenance",
			"tab.metricLayers": "Layers",
			"tab.metricManaged": "Managed",
			"tab.metricOrphans": "To clean",
			"settings.sidebarHint": "Configure persona profiles, capability plans and scopes from “Prompt & capability scope” in the left sidebar.",
			"settings.overview": "Plugin status",
			"settings.dataDir": "Data directory",
			"settings.version": "Version",
			"settings.locked": "Read-only mode: host config sets locked=true, so every write is rejected.",
			"settings.writable": "Writable",
			"settings.layers": "Scope layers",
			"settings.layersHint": "Saved global, workspace and session settings. Session layers stay after a chat ends and can be cleared from Scopes.",
			"settings.bound": "{count} managed sessions",
			"overview.orphan": "{count} deleted-session settings",
			"overview.orphanHint": "These settings belong to sessions that no longer exist. Open the Scopes tab to clean them up; cleaned settings move to the trash and can be restored.",
			"settings.boundHint": "Sessions this plugin has set up with session-level configuration; each is necessarily running. Sessions that failed to be taken over are flagged individually in the Scope list.",
			"card.guideTitle": "Manage in Settings",
			"card.guideBody": "Open Settings → Prompt & capability scope to manage persona profiles, capability plans, skill sources and scopes; during a chat, use the button left of the composer to adjust the current conversation.",
			"card.stats": "Data overview",
			"card.prompts": "Prompts: {count}",
			"card.plans": "Capability plans: {count}",
			"card.layers": "Saved config layers: {count}",
			"card.shared": "Changes made in a conversation affect that conversation only; shared data lives in Settings.",
			"prompt.new": "New persona profile",
			"prompt.createTitle": "New persona profile",
			"prompt.editTitle": "Edit persona profile",
			"prompt.name": "Name",
			"prompt.description": "Description",
			"prompt.body": "Body (Markdown)",
			"prompt.mode": "Injection mode",
			"prompt.mode.append": "Append my prompt (keep DSH persona)",
			"prompt.mode.replacePrefix": "My prompt + drop persona opener",
			"prompt.mode.replaceSuffix": "My prompt + drop persona closer",
			"prompt.mode.replaceBoth": "My prompt + take over the persona",
			"prompt.modeHint": "Compatibility display of the legacy injection mode. Configure new prompts with the three placement slots below.",
			"placement.title": "System prompt placements",
			"placement.sectionHint": "All three slots can be configured independently; only enabled slots take part in the system prompt.",
			"placement.intro": "DSH concatenates prompt sections by ascending order value. Each of the three slots (persona opener 0, standalone section 3050, persona closer 10200) has three choices: Keep sends DSH's original text; Remove leaves that slot empty so nothing is sent there; Custom replaces the original text with your own. Changes apply to this session only.",
			"placement.slot.prefix": "Persona opener",
			"placement.slot.profile": "Standalone section",
			"placement.slot.suffix": "Persona closer",
			"placement.prefixHint": "Order value 0 — DSH's opening identity line (e.g. \"You are a coding agent\"). Keep = original text; Remove = leave this slot empty; Custom = replace the original with your text.",
			"placement.profileHint": "Order value 3050 — a brand-new system section owned by this plugin, after tool guidance and before MCP sections. Enable to include it; otherwise the section does not exist.",
			"placement.suffixHint": "Order value 10200 — DSH's closing persona note. Keep = original text; Remove = leave this slot empty; Custom = replace the original with your text.",
			"placement.orderBadge": "Order value {order}",
			"placement.profileEnable": "Enable this standalone section and write its body",
			"placement.action.keep": "Keep",
			"placement.action.remove": "Remove",
			"placement.action.custom": "Custom",
			"placement.action.off": "Not filled",
			"placement.bodyPlaceholder": "Enter the text for this section of the system prompt…",
			"prompt.tags": "Tags (comma separated)",
			"prompt.empty": "No persona profiles yet",
			"prompt.emptyHint": "Create a persona profile, then bind it on a scope layer (global/workspace) or in a session.",
			"prompt.count": "{count} prompt(s)",
			"prompt.nameRequired": "Name must not be empty.",
			"prompt.saveFailed": "Save failed: {error}",
			"prompt.deleteConfirm": "Delete prompt \"{name}\"? It moves to the trash and can be restored.",
			"prompt.deleted": "Moved to the trash.",
			"prompt.duplicated": "Prompt duplicated.",
			"prompt.export": "Export",
			"prompt.exportAll": "Export all",
			"prompt.import": "Import JSON",
			"prompt.importHint": "Accepts one prompt object, an array, or {items: [...]}; imports always create new profiles.",
			"prompt.importDone": "Imported {count} prompt(s).",
			"prompt.importFailed": "Import failed: {error}",
			"prompt.preview": "Preview",
			"prompt.previewTitle": "Prompt preview: {name}",
			"prompt.loadFailed": "Failed to load prompts: {error}",
			"trash.hint": "Soft-deleted prompts, capability plans, and session settings can be restored and reappear in their lists, or be permanently deleted one by one.",
			"trash.empty": "Trash is empty",
			"trash.restore": "Restore",
			"trash.restored": "Restored.",
			"trash.trashedAt": "Deleted {time}",
			"trash.clear": "Empty trash",
			"trash.clearConfirm": "Empty the trash? This cannot be undone.",
			"trash.deleteConfirm": "Permanently delete \"{name}\"? This cannot be undone.",
			"trash.deleteDone": "Permanently deleted.",
			"trash.kind.prompt": "Prompt",
			"trash.kind.plan": "Plan",
			"trash.kind.layer": "Session settings",
			"trash.layerName": "Session settings · {id}",
			"trash.count": "{count} item(s)",
			"trash.emptyHint": "Soft-deleted prompts, capability plans and session settings all appear here.",
			"trash.loadFailed": "Failed to load the trash: {error}",
			"plan.new": "New capability plan",
			"plan.createTitle": "New capability plan",
			"plan.editTitle": "Edit capability plan",
			"plan.name": "Name",
			"plan.description": "Description",
			"plan.tags": "Tags (comma separated)",
			"plan.skills": "Skills",
			"plan.skillMode": "Skill scope",
			"plan.skillModeHint": "All enabled = unrestricted, and unchecking an item excludes it; only checked = whitelist, unchecked skills become unavailable.",
			"plan.skillsHint": "Checked means enabled. In \"all enabled\" mode, unchecking writes a disable entry, so new skills still work by default.",
			"plan.skillModeAll": "All enabled",
			"plan.skillModeOnly": "Only checked",
			"plan.mcpMode": "MCP server scope",
			"plan.mcpModeHint": "All enabled = unrestricted, newly connected servers work by default and can be excluded individually; only checked = whitelist, unchecked servers become unavailable.",
			"plan.mcpModeAll": "All enabled",
			"plan.mcpModeOnly": "Only checked",
			"plan.pluginToolsMode": "Plugin tool group scope",
			"plan.pluginToolsModeHint": "Independent from real MCP servers. All enabled = unrestricted and items can be excluded individually; only checked = whitelist, unchecked groups become unavailable.",
			"plan.pluginToolsModeAll": "All enabled",
			"plan.pluginToolsModeOnly": "Only checked",
			"plan.mcp": "MCP",
			"plan.mcpHint": "Checked means enabled. In \"all enabled\" mode, unchecking writes a disable entry, so newly connected servers still work by default. Unchecking a tool hides it (new tools stay hidden).",
			"plan.mcpEmpty": "No MCP servers discovered.",
			"plan.pluginToolsHint": "Independent from real MCP servers. Plugin-owned tools are grouped by plugin, one card per plugin; they are enabled or disabled per group (individual tools cannot be toggled) and \"N tools\" lists the tools in a group. A plan is not bound to a session, so every plugin tool is listed here (global + all DSH presets); a conversation only offers the ones in the preset it uses.",
			"plan.mcpDisabled": "Disabled: {count}",
			"plan.tools": "Tools",
			"plan.noTools": "No known tools for this server.",
			"plan.empty": "No capability plans yet",
			"plan.emptyHint": "A capability plan = skill list + MCP list + plugin tool groups, bindable to global / workspace / session.",
			"plan.count": "{count} capability plan(s)",
			"plan.deleteConfirm": "Delete capability plan \"{name}\"? It moves to the trash and can be restored.",
			"plan.duplicated": "Capability plan duplicated.",
			"plan.saveFailed": "Save failed: {error}",
			"plan.loadFailed": "Failed to load capability plans: {error}",
			"plan.nameRequired": "Name must not be empty.",
			"plan.serverEnable": "Enable this server",
			"plan.toolEnable": "Enable tool {name}",
			"scope.newLayer": "Add scope layer",
			"scope.editLayer": "Edit scope layer",
			"scope.globalCreate": "Add global layer",
			"scope.globalCreateHint": "The global layer is the default configuration for every conversation, and there can only be one. Without it, all skills and MCP are enabled and no extra prompt is added.",
			"scope.scope": "Scope",
			"scope.global": "Global",
			"scope.workspace": "Workspace",
			"scope.session": "Session",
			"scope.key": "Key",
			"scope.globalKeyHint": "The global layer key is always global.",
			"scope.workspaceKeyHint": "The host derives the workspace key by hashing the cwd; pick a known directory.",
			"scope.knownCwd": "Known workspace directories",
			"scope.plan": "Capability plan",
			"scope.planNone": "None (no capability plan bound)",
			"scope.planFollow": "Follow upper layer (unbound)",
			"scope.prompt": "Persona profile",
			"scope.promptNone": "Do not add",
			"scope.promptFollow": "Follow upper layer",
			"scope.promptInherited": "Inherited from {scope}: {prompt} (snapshotted)",
			"scope.promptHint": "A workspace layer can bind a persona profile directly; leave empty to follow the global layer.",
			"scope.promptGlobalHint": "The global layer's persona profile applies to every session; leave empty to add no prompt.",
			"scope.blockFollowGlobal": "Follow plan / default",
			"scope.overrideGroup": "Override mode",
			"scope.followCurrent": "Effective content comes from {source}",
			"scope.sourcePlan": "capability plan “{plan}”",
			"scope.sourceGlobal": "the global layer",
			"scope.sourceDefault": "the default (everything enabled)",
			"scope.skillMode": "Skill mode",
			"scope.mcpMode": "MCP mode",
			"scope.blockFollow": "Follow upper layer",
			"scope.blockOverride": "Override in this layer",
			"scope.followHint": "This block is not written to the layer; it keeps inheriting. Upper-layer changes flow through.",
			"scope.overrideHint": "This block writes a complete object into the layer; later upper-layer changes no longer affect it.",
			"scope.sectionAgents": "Instructions",
			"scope.sectionSkills": "Skills",
			"scope.sectionMcp": "MCP",
			"scope.modeAll": "All enabled",
			"scope.modeOnly": "Only checked",
			"scope.affected": "{open} unfrozen session(s) in this directory will be affected; {frozen} frozen session(s) stay unchanged.",
			"scope.cwdRequired": "Enter a workspace directory first to resolve project-level sources.",
			"scope.projectMcp": "Project .mcp.json",
			"scope.projectMcpEmpty": "No project .mcp.json found.",
			"scope.projectMcpDisabled": "Project MCP discovery is off; enable it on the \"MCP\" page in Settings.",
			"scope.projectMcpHint": "The workspace layer controls each project server's start and default connection. \"Start\" makes it stand by; \"Connect\" makes sessions inheriting this layer connect by default. The real connection happens in the session panel.",
			"scope.projectMcpStale": "The project file changed, so the saved start/connect state is stale. Please check the states again.",
			"scope.projectMcpStart": "Start",
			"scope.projectMcpStartHint": "Start: make this server stand by in this workspace; inherited sessions cannot connect while it is not started.",
			"scope.projectMcpConnect": "Connect",
			"scope.projectMcpConnectHint": "Connect: sessions inheriting this layer connect this server by default; they can still disconnect in their own panel.",
			"scope.projectMcpConnectionHint": "The workspace layer does not establish a real connection; that happens in the session panel.",
			"scope.projectMcpConflictHint": "Same name as a registered host server; it cannot be started. Rename it or use the official connector.",
			"scope.projectMcpUnsupportedHint": "Unsupported transport or credential reference; cannot connect.",
			"scope.planInherited": "Inherited from {scope}: {plan} (snapshotted)",
			"scope.planSnapshotNone": "None (snapshotted)",
			"scope.empty": "No scope layers yet",
			"scope.emptyHint": "Default behaviour: all skills and MCP enabled, no extra prompt.",
			"scope.clear": "Clear layer",
			"scope.configUpdatedAt": "Config updated {time}",
			"scope.configUpdatedAtHint": "When this session's configuration file was last written, not when the conversation last ran. Once the conversation starts the configuration is locked and this time stops changing.",
			"scope.clearConfirm": "Clear scope layer {scope} / {key}? Its configuration is deleted.",
			"scope.clearDone": "Scope layer cleared.",
			"scope.saved": "Scope layer saved.",
			"scope.saveFailed": "Save failed: {error}",
			"scope.keyRequired": "Key is required.",
			"scope.loadFailed": "Failed to load scopes: {error}",
			"scope.itemTitle": "{scope} layer",
			"scope.group.sessionHint": "Applies to one conversation only, with the highest priority. Click the title to edit it in the Prompt & capability panel; configuration locks once the conversation starts.",
			"scope.notSaved": "Not persisted",
			"scope.notSavedHint": "This session is managed by the plugin, but its layer file could not be written (usually the data directory is not writable). Configuration still applies in this process but will be lost on restart; check the data directory permissions.",
			"scope.group.workspaceHint": "Applies to conversations in the same working directory.",
			"scope.group.globalHint": "Default configuration applied to every conversation.",
			"scope.globalDefault": "Global defaults",
			"scope.openSession": "Open this session",
			"scope.openWorkspace": "Open this workspace directory",
			"scope.openWorkspaceFailed": "Failed to open workspace: {error}",
			"scope.running": "Managed",
			"scope.liveOnly": "Running · not managed",
			"scope.liveOnlyHint": "The session is running but this plugin has not finished taking it over; a brief appearance is normal, a persistent one means the takeover failed.",
			"pager.rowsPerPage": "rows/page",
			"pager.jumpTo": "Go to",
			"pager.page": "page",
			"pager.prevPage": "Previous page",
			"pager.nextPage": "Next page",
			"scope.orphanGroup": "Deleted sessions ({count})",
			"scope.orphanHint": "These settings belong to sessions that no longer exist and are never used. Cleaning moves them to the trash, where they can be restored; if a session returns later, its settings are not restored automatically.",
			"scope.orphanBadge": "Session deleted",
			"scope.orphanTitle": "{id}",
			"scope.orphanClear": "Clean up",
			"scope.orphanClearAll": "Clean up all deleted-session settings",
			"scope.orphanConfirm": "Clean up the settings of deleted session {id}? They move to the trash and can be restored.",
			"scope.orphanConfirmAll": "Clean up settings for {count} deleted sessions? They move to the trash and can be restored.",
			"scope.orphanCleared": "Cleaned up settings for {count} deleted sessions.",
			"scope.orphanNothing": "Nothing to clean up: the session still exists or its settings are already gone.",
			"scope.orphanUnknown": "Cannot confirm which sessions still exist; deleted-session settings are not shown this time.",
			"scope.orphanOnly": "No active sessions.",
			"scope.orphanTabHint": "Includes {count} from deleted sessions",
			"scope.orphanSkipRunning": "The session is running; nothing was cleaned.",
			"scope.orphanSkipExists": "The session still exists; nothing was cleaned.",
			"scope.orphanSkipMissing": "The settings no longer exist; nothing to clean.",
			"scope.orphanClearedPartial": "Cleaned {count}; {skipped} skipped.",
			"tab.mcp": "MCP",
			"mcp.hint": "This page read-only lists the MCP servers and tools currently visible to the host. Use the session panel to choose what is enabled in a session.",
			"mcp.hostServers": "Connected MCP servers",
			"mcp.hostServersHint": "All MCP servers currently visible to the host. Plugin-owned tools are managed on the \"Plugin tools\" page; global exclusions take precedence over plans and session settings, and MCP checks cannot re-enable a globally excluded group.",
			"mcp.toolCount": "{count} tools",
			"mcp.pluginTools": "Plugin tools",
			"mcp.projectDiscovery": "Project .mcp.json",
			"mcp.projectDiscoveryHint": "Off by default. When enabled, the project .mcp.json is discovered from the session working directory upward. Start and connect states are managed in the workspace layer or the session panel; this page only controls discovery. Supports stdio and streamable-http; OAuth and ${...} expansion are not supported.",
			"mcp.projectDiscoveryEnabled": "Discover project .mcp.json in sessions",
			"mcp.projectDiscoveryScopeHint": "Start/connect states are saved per workspace layer; inherited sessions can only connect, while sessions with an explicit plan use one merged switch. Re-start after the file changes.",
			"mcp.projectDiscoverySaved": "Project MCP settings saved",
			"tab.tools": "Plugin tools",
			"pluginTools.intro": "Lists the tools registered by installed plugins, grouped by plugin; a whole plugin or a single tool group can be excluded.",
			"pluginTools.hint": "One card per plugin, with its tool groups expanded inside. Each card shows the package name, version, install directory, package description and tool list; \"Exclude this plugin\" excludes every group below it, and each group can also be excluded on its own.",
			"pluginTools.rules": "Attribution and scope",
			"pluginTools.foot": "Attribution prefers runtime capture (the caller's entry package recorded when a plugin registers a tool) and a scan of tool declarations in installed package sources; earlier registrations then fall back to the tool catalog shipped with DSH, profile/DSH package names, and tool names inside package JS (the host exposes no \"which plugin registers this tool\" metadata); tools with no static package are marked \"Runtime-registered\". Exclusion is a global setting with higher priority than plans and session settings: groups that are not excluded still appear in the session panel and plans as a pseudo-server \"plugin:<group>\", where they can be enabled or disabled per session; excluded groups do not appear there at all, and must be restored by clearing the check on this page (the MCP page cannot override a global exclusion).",
			"pluginTools.summary": "{plugins} plugins, {groups} groups, {tools} tools",
			"pluginTools.summaryUnattributed": "{count} more group(s) not attributed to a plugin package",
			"pluginTools.fromPlugin": "Plugin",
			"pluginTools.fromDsh": "DSH built-in",
			"pluginTools.runtime": "Runtime-registered",
			"pluginTools.runtimeHint": "\"{group}\" matches no static plugin package and was not captured after this plugin loaded: it is usually produced by an MCP server/connection or a temporary session registration, so it cannot be attributed to a plugin package.",
			"pluginTools.toolCount": "{count} tools",
			"pluginTools.groupCount": "{count} groups",
			"pluginTools.excludePlugin": "Exclude this plugin",
			"pluginTools.excludeGroup": "Exclude this group",
			"pluginTools.excluded": "Excluded",
			"pluginTools.partiallyExcluded": "Partially excluded",
			"pluginTools.active": "Active",
			"pluginTools.version": "v{version}",
			"pluginTools.noDescription": "The plugin package provides no description.",
			"pluginTools.toolsTitle": "Tools ({count})",
			"pluginTools.noTools": "This source has no visible tools.",
			"pluginTools.empty": "The host currently exposes no plugin tools to manage.",
			"pluginTools.saved": "Plugin tool exclusions saved.",
			"pluginTools.locked": "Read-only mode: you can inspect the list but cannot change exclusions.",
			"pluginTools.dshExcludeTitle": "Exclude a DSH built-in plugin?",
			"pluginTools.dshExcludeMessage": "\"{name}\" is shipped with DSH and provides {count} tools. Excluding it removes those tools from the model, so the corresponding DSH features will fail or be unavailable (for example session search, timeline, scheduled tasks, MCP resource reads). This is a global setting and can be undone at any time, but every operation that depends on these tools will fail while it is excluded.",
			"pluginTools.dshExcludeGroupMessage": "Group {group} of \"{name}\" belongs to a plugin shipped with DSH and provides {count} tools. Excluding it removes those tools from the model, so the corresponding DSH features will fail or be unavailable (for example session search, timeline, scheduled tasks, MCP resource reads). This is a global setting and can be undone at any time, but every operation that depends on these tools will fail while it is excluded.",
			"pluginTools.dshExcludeConfirm": "Exclude anyway",
			"pluginTools.dshDisableTitle": "Disable DSH built-in plugin tools?",
			"pluginTools.dshDisableMessage": "\"{name}\" is shipped with DSH and provides {count} tools. Disabling it removes those tools from the model, so the corresponding DSH features will fail or be unavailable (for example session search, timeline, scheduled tasks, MCP resource reads). You can re-check it at any time, but every operation that depends on these tools will fail while it is disabled.",
			"pluginTools.dshDisableGroupMessage": "Group {group} of \"{name}\" belongs to a plugin shipped with DSH and provides {count} tools. Disabling it removes those tools from the model, so the corresponding DSH features will fail or be unavailable (for example session search, timeline, scheduled tasks, MCP resource reads). You can re-check it at any time, but every operation that depends on these tools will fail while it is disabled.",
			"pluginTools.dshDisableConfirm": "Disable anyway",
			"tab.agents": "Instruction sources",
			"agents.hint": "This page lists where the host agent-instructions reads instruction files by default, and manages the plugin's supplementary directories; the host's own scan is unchanged. Checking \"Exclude this source\" keeps that source's instruction files out of the model.",
			"agents.sourcesTitle": "Instruction sources read by DSH",
			"agents.sourcesHint": "Ordered by how DSH reads them, broadest first (read steps 1, 2, 3… — not the skill rank and not the system prompt order value): lower steps load earlier and wider, higher steps load later and are more specific, so the later file wins on conflict. Each row shows the symbolic path, the real path in this environment, and which file names it reads. The host reads these locations: excluding a source does not stop the host, but this plugin strips those sections from the injected message before each request, so the model does not see the content (content already in the session history is not retracted).",
			"agents.step": "read step {step}",
			"agents.fromDsh": "read by DSH",
			"agents.fromPlugin": "added by this plugin",
			"agents.realPath": "Real path:",
			"agents.exists": "(exists, will be sent)",
			"agents.missing": "(missing, DSH skips it)",
			"agents.unresolved": "Cannot resolve the real path",
			"agents.unresolvedUnknown": "No matching path in this environment.",
			"agents.files": "Reads: {files}",
			"agents.groupUnknown": "Unlabeled source",
			"agents.sessionHint": "Exclusions here apply per source and take precedence over per-file checks in the session drawer or a scope layer: files from excluded sources are shown as uncheckable in both. Whether a specific file is sent in a conversation is controlled per file in the session drawer's AGENTS.md section (that session only).",
			"agents.exclude": "Exclude this source",
			"agents.excludedBadge": "Source excluded",
			"agents.title": "Instruction directories (AGENTS.md)",
			"agents.titleHint": "Absolute paths to existing directories. Reads AGENTS.md and CLAUDE.md at each directory's top level, without recursing. DSH itself does not read these.",
			"agents.placeholder": "/absolute/path/to/instructions",
			"agents.empty": "No extra instruction directories yet.",
			"agents.saved": "Instruction source settings saved: new directories apply on the next read, source exclusions on the next request.",
			"tab.sources": "Skill sources",
			"sources.hint": "This page only controls the plugin's supplementary discovery and session switches; it does not change the official agent preset's skill-filesystem roots.",
			"sources.builtin": "Sources provided by DSH",
			"sources.all": "All sources",
			"sources.allHint": "Ordered by rank ascending (lower wins for duplicate skill names). Expand a card to see the skills actually discovered from that source and their real paths; sources currently providing skills get a blue highlighted border. Checking a source excludes it from this plugin's catalog and from the model's visible skills.",
			"sources.rank": "rank {rank}",
			"sources.rankUnknown": "rank unknown (registered by another plugin)",
			"sources.fromDsh": "scanned by DSH",
			"sources.fromPlugin": "added by this plugin",
			"sources.builtinHint": "Each row shows the symbolic form of the source, then the real directory it maps to in this environment; rows that cannot be resolved say why.",
			"sources.realPath": "Real path:",
			"sources.exists": "(exists)",
			"sources.missing": "(missing, DSH skips it)",
			"sources.unresolved": "Cannot resolve the real directory",
			"sources.unresolvedUnknown": "No matching directory in this environment.",
			"sources.projectHint": "Project level: .agents/skills from each session's cwd up to the repository root (resolved per session at runtime).",
			"sources.deployment": "Deployment extra roots (read-only)",
			"sources.deploymentHint": "From the plugin config extraSkillRoots; change the profile configuration to edit.",
			"sources.custom": "Custom roots",
			"sources.customHint": "Absolute paths to existing directories, validated on save. Skills under these roots enter this plugin's catalog and session switches.",
			"sources.rootPlaceholder": "/absolute/path/to/skills",
			"sources.emptyRoots": "No custom roots yet.",
			"sources.excluded": "Excluded sources",
			"sources.excludedHint": "Skills from checked sources are hidden from this plugin's catalog and from the model's visible skills. Each entry shows its directory rule and the real location in this environment.",
			"sources.noSources": "No sources to exclude.",
			"sources.inUse": "(currently providing skills)",
			"sources.notInUse": "(currently providing no skills)",
			"sources.noNote": "No description available.",
			"sources.pathUnknown": "(unknown path)",
			"sources.summary": "Discovered {skills} skill(s) from {sources} source(s).",
			"sources.noSingleDir": "This source has no single directory; the real path of each of its {count} skill(s) is listed under the skills below.",
			"sources.skillsTitle": "Skills from this source ({count})",
			"sources.skillsEmpty": "No skills discovered from this source yet.",
			"sources.exclude": "Exclude this source",
			"sources.saved": "Skill sources saved; the new directories apply on the next read.",
			"root.projectDsh.path": "<repo root>/.dsh/skills",
			"root.projectDsh.note": "Project level: DSH walks up from the session's cwd to the first directory containing .git as the repository root, then scans .dsh/skills beneath it.",
			"root.openaiProject.path": "<each cwd level>/.agents/skills",
			"root.openaiProject.note": "Project level: this plugin additionally scans .agents/skills at each level from cwd up to the repository root (DSH only scans the repository root level).",
			"root.projectAgents.path": "<repo root>/.agents/skills",
			"root.projectAgents.note": "Project level: DSH scans .agents/skills under the repository root (only that level, not every level).",
			"root.runtime.path": "(no disk directory)",
			"root.runtime.note": "In-process skills registered at runtime: registered by other plugins via ctx.skills.register(), with no corresponding disk directory.",
			"root.custom.path": "<agent preset>/customSkillDirs",
			"root.custom.note": "The customSkillDirs setting of the active agent preset. The standard/ptc/cordis presets of the web profile point to the skills directory inside the preset package.",
			"root.userDsh.path": "$DSH_HOME/skills",
			"root.userDsh.note": "DSH's own user-level skills directory. Defaults to ~/.dsh when $DSH_HOME is unset.",
			"root.openaiCustom.path": "<this plugin's config>/extraSkillRoots",
			"root.openaiCustom.note": "The extraSkillRoots in this plugin's config file, plus directories added under \"Custom roots\" on the settings page.",
			"root.userAgents.path": "~/.agents/skills",
			"root.userAgents.note": "User-level skills directory shared across tools. This is DSH's user-agents source; changing $DSH_AGENTS_HOME moves it entirely.",
			"root.skillMarket.path": "<plugin data dir>/skills",
			"root.skillMarket.note": "Directory where skills installed from this plugin's \"Skills market\" live; listed separately from \"Custom roots\" on the Skill sources page and excludable by source.",
			"root.bundled.path": "$DSH_BUNDLED_SKILL_DIR or built-in package assets",
			"root.bundled.note": "Skills bundled with the DSH distribution and plugin packages (e.g. assets of @deepseek-ai/dsh-skill-office). Lowest priority; same-named skills are overridden by other sources. There is no single directory; see this source's expandable skills list for real paths.",
			"root.unresolved.sessionRepo": "Varies with the session's cwd; an absolute path is only available once the repository root is resolved at runtime",
			"root.unresolved.sessionEachLevel": "Varies with the session's cwd; each level is resolved at runtime",
			"root.unresolved.noDirectory": "In-process registered skills have no corresponding directory",
			"root.unresolved.presetNotFound": "Cannot locate {package} (tried: {tried})",
			"root.unresolved.customRoots": "Determined by the plugin config and user settings; see the \"Custom roots\" list below",
			"root.unresolved.bundled": "$DSH_BUNDLED_SKILL_DIR is unset; bundled skills ship with individual plugin packages. See this source's skills list below for their real paths",
			"root.unresolved.noDirectoryGeneric": "No matching directory in this environment",
			"instruction.userDsh.path": "$DSH_HOME/AGENTS.md",
			"instruction.userDsh.note": "User level: a single AGENTS.md under the harness home, applied to all sessions. Defaults to ~/.dsh when $DSH_HOME is unset.",
			"instruction.userAgents.path": "~/.agents/AGENTS.md",
			"instruction.userAgents.note": "User-level instruction file shared across tools ($DSH_AGENTS_HOME, default ~/.agents). If its content matches the previous source, it is delivered only once; changing the environment variable moves it entirely.",
			"instruction.project.path": "<repo root>…<cwd>",
			"instruction.project.note": "Project level: walks up from the session's cwd to the first directory containing .git as the repository root, then steps down level by level to cwd; at each level it reads AGENTS.md / CLAUDE.md first, followed by the AGENTS.local.md / CLAUDE.local.md overrides. Closer levels are more specific and win on conflicts.",
			"instruction.sessionNested.path": "<subdirectory under cwd>",
			"instruction.sessionNested.note": "Dynamic in-session: when the model reads or writes a subdirectory via fs tools, the same candidate files in that directory are loaded on demand (surfaced as Additional instructions in the prompt), not limited to the initial repo-root → cwd chain.",
			"instruction.pluginExtra.path": "<this plugin's config>/extraAgentsRoots",
			"instruction.pluginExtra.note": "Supplementary instruction directories added by this plugin: only these two files at the top level of each directory, non-recursive; files already in DSH's list are skipped. DSH itself does not read these locations.",
			"instruction.unresolved.project": "Varies with the session's cwd; an absolute path is only available once the runtime resolves level by level from the repository root (the directory containing .git) to cwd",
			"instruction.unresolved.sessionNested": "Resolved only within a session, for directories actually touched by tools",
			"instruction.unresolved.pluginExtra": "Determined by the plugin config and user settings; see the \"Instruction directories\" list below",
			"instruction.unresolved.noPath": "No matching path in this environment",
			"tab.market": "Skills market",
			"market.hint": "Add multiple Skills markets or skill libraries, browse and install skills locally; installed skills appear in Skill sources and session skill switches.",
			"market.sources": "Markets and skill libraries",
			"market.summary": "{sources} source(s) · {installed} installed",
			"market.rules": "Install and trust notes",
			"market.warning": "Skills from markets and libraries are third-party instruction text. This plugin only downloads files and never executes scripts inside them; confirm the source is trusted before installing, and disable installed skills per session when needed.",
			"market.howItWorks": "Skills are installed under the plugin's skill data directory/skills and scanned with the skill-market source. You can exclude that source on the Skill sources page; uninstalling removes only the copy installed by this plugin.",
			"market.locked": "The plugin is in read-only mode; sources cannot be added and skills cannot be installed or uninstalled.",
			"market.addTitle": "Add a source",
			"market.editTitle": "Edit source",
			"market.kind": "Type",
			"market.kind.skills-sh": "Skills market",
			"market.kind.github": "GitHub skill library",
			"market.kind.local": "Local skill library",
			"market.name": "Display name",
			"market.nameHint": "Leave empty to derive a name from the source.",
			"market.namePlaceholder": "e.g. Team skills",
			"market.location": "Location",
			"market.locationPlaceholder.skills-sh": "https://skills.sh",
			"market.locationPlaceholder.github": "owner/repo or https://github.com/owner/repo",
			"market.locationPlaceholder.local": "/absolute/path/to/skills",
			"market.locationHint.skills-sh": "A market URL compatible with the skills.sh HTTP API; SkillsMP and Tessl Registry official URLs also work (all three are built in by default). The same URL is saved once.",
			"market.locationHint.github": "A public GitHub repository; use /tree/<ref>/<subdir> in the URL to pin a branch and scanning subdirectory.",
			"market.locationHint.local": "An absolute local directory; recursively discovers <any subdir>/SKILL.md and top-level <name>.md.",
			"market.locationRequired": "Enter a source location.",
			"market.add": "Add source",
			"market.save": "Save changes",
			"market.added": "Source added; select it below to browse skills.",
			"market.updated": "Source updated.",
			"market.remove": "Remove source",
			"market.removeTitle": "Remove this source?",
			"market.removeMessage": "The source \"{name}\" will be removed. Installed skills are kept and remain available in Skill sources.",
			"market.removed": "Source removed.",
			"market.emptySources": "No Skills market or skill library added yet.",
			"market.emptySourcesHint": "Add a skills.sh-compatible market, a GitHub skill library or a local skill library; multiple sources are supported on this page.",
			"market.browse": "Browse",
			"market.browsing": "Browsing",
			"market.browseTitle": "Browse: {name}",
			"market.catalogCount": "{count} skill(s) total",
			"market.refresh": "Refresh catalog",
			"market.searchPlaceholder": "Search skill names or descriptions",
			"market.searchClear": "Clear search",
			"market.search": "Search",
			"market.searchMin": "Search requires at least {count} characters.",
			"market.searchHint.skills-sh": "Enter at least 2 characters and click Search; an empty query shows the install leaderboard.",
			"market.searchHint.skillsmp": "Enter a keyword and click Search; SkillsMP only supports keyword search and has no blank leaderboard.",
			"market.searchHint.tessl": "Enter a keyword and click Search; an empty query lists all skills in the Tessl Registry.",
			"market.searchHint.library": "Filter the current library as you type.",
			"market.searchRequired": "This market requires a keyword to search.",
			"market.builtin": "Default",
			"market.catalogEmpty": "No skills found.",
			"market.catalogEmptyHint": "Check the source location and make sure it contains valid SKILL.md files (or top-level flat .md skills).",
			"market.installedBadge": "Installed",
			"market.installedElsewhere": "Same-name skill installed from another source",
			"market.version": "version {version}",
			"market.installs": "{count} installs",
			"market.preview": "Preview",
			"market.previewFiles": "Bundled files ({count})",
			"market.install": "Install",
			"market.installing": "Installing…",
			"market.reinstall": "Reinstall",
			"market.overwriteInstall": "Overwrite install",
			"market.uninstall": "Uninstall",
			"market.installSuccess": "Installed skill: {name}",
			"market.uninstallSuccess": "Uninstalled skill: {name}",
			"market.overwriteTitle": "Overwrite the existing skill?",
			"market.overwriteMessage": "A skill named \"{name}\" is already installed. Continuing overwrites it with this entry; the old files are not kept.",
			"market.overwriteConfirm": "Overwrite",
			"market.uninstallTitle": "Uninstall skill?",
			"market.uninstallMessage": "The skill \"{name}\" will be removed from this plugin's install directory. Original files in a local skill library are not affected.",
			"market.ref": "ref {ref}",
			"market.subpath": "subdir {path}",
			"market.installedTitle": "Installed skills",
			"market.installedHint": "These skills are installed by this plugin under the skills subdirectory of its data directory and are toggled as the skill-market source.",
			"market.installedEmpty": "No skills installed from a market yet.",
			"market.installedFrom": "from {source}",
			"skills.groupUnknown": "Unlabeled source",
			"skills.groupCount": "{count} skill(s)",
			"skills.groupToggle": "Enable/disable the whole group: {source}",
			"skills.groupUnknownHint": "Source \"{source}\" is provided by a skill provider in the current composition; no built-in description is available.",
			"session.openPanel": "Prompt & capabilities",
			"session.panelTitle": "Current session capabilities",
			"session.tooltip": "Manage this conversation's prompt, skills and MCP",
			"session.noSession": "No session id available; the panel is unavailable.",
			"session.loading": "Reading session state…",
			"session.loadFailed": "Failed to read session state: {error}",
			"session.noLayer": "No capability plan is bound to this session",
			"session.noLayerHint": "Pick a capability plan, or keep the default: all skills and MCP enabled, no extra prompt.",
			"session.plan": "Capability plan",
			"session.planDefault": "Default (unbound)",
			"session.planInheritedName": "Inherited from {scope}: {plan}",
			"session.inheritedLockedHint": "Current configuration: {source}. Skills/MCP settings below are read-only; the persona profile can be chosen separately. Choose a session capability plan above to customize the other settings.",
			"session.promptAppend": "Temporary append text",
			"session.promptAppendHint": "Appended to the end of this plugin's prompt section for this session only.",
			"session.skills": "Skills",
			"session.mcp": "MCP",
			"session.agentsMd": "AGENTS.md",
			"session.agentsMdHint": "Checked = enabled; unchecked = this session no longer receives that file. Grouped by the DSH read order; DSH sends identical content (symlink or exact copy) once, so each group shows only the copy that is actually sent, with linked checkboxes. Files whose source is already excluded on the Instruction sources page cannot be checked.",
			"session.agentsMdGroupToggle": "Enable/disable the whole group: {label}",
			"session.agentsMdMerged": "merged: {count}",
			"session.agentsMdMergedHint": "These files have identical content (symlink or exact copy). DSH sends only one of them, so their checkboxes are linked: checking any one enables the whole set.",
			"session.agentsMdMergedLeader": "Actually sent: {path}",
			"session.agentsMdMergedSkipped": "Not sent separately: {path}",
			"session.mcpEmpty": "No MCP servers are available for this session.",
			"session.pluginToolsHint": "Grouped by plugin: one card per plugin, with every tool group collapsed — click \"N tools\" to see the tools in that group. Plugin tools are enabled or disabled per group; individual tools cannot be toggled. Unchecking a plugin disables all of its groups for this session; groups marked \"Not in this session\" are registered conditionally by the host (preset not included, Team mode, PTC mode, web credentials, …) and are not available to this session, so they are shown read-only; global exclusions take precedence over plans and session settings, so excluded groups do not appear here and must be restored on the \"Plugin tools\" page.",
			"session.pluginToggle": "Enable/disable the whole plugin: {name}",
			"session.pluginMissing": "Not in this session",
			"session.pluginMissingHint": "The host has not registered these tools for this session: the selected DSH preset may not include the plugin, or the plugin registers them conditionally (Team mode, PTC mode, web credentials, …) and this session does not meet the condition. Checking them would have no effect, so they are shown read-only.",
			"session.ptcHint": "This session uses PTC mode: the model can only call run_code directly and reaches every other tool from inside the program through the SDK; the checkboxes here still apply.",
			"session.tools": "Tools",
			"session.effective": "Effective now",
			"session.profile": "Persona profile",
			"session.profileInheritedName": "Inherited from {scope}: {name}",
			"session.promptProfileDefault": "No prompt",
			"session.promptProfileHint": "Independent of the capability plan: a new session can choose its own persona profile; leave empty to inherit the profile bound on the workspace/global layer.",
			"session.promptMode": "Prompt mode",
			"session.sourcePlan": "Source plan",
			"session.apply": "Save to session",
			"session.applied": "Saved: this session has not started yet, so the configuration will be fixed when the first message is sent.",
			"session.reset": "Restore default",
			"session.resetDisabledHint": "This session has no settings saved just for it; nothing to restore.",
			"session.resetConfirm": "Forget all settings made just for this session (capability plan, skill and MCP switches, etc.)? Afterwards this session follows the current workspace's settings; if there are none, it follows the global settings; if neither exists, all skills and MCP are enabled with no extra prompt. Other sessions are unaffected.",
			"session.resetConfirmDirty": "Discard your unsaved changes and forget all settings made just for this session? Afterwards this session follows the current workspace's settings; if there are none, it follows the global settings; if neither exists, all skills and MCP are enabled with no extra prompt. Other sessions are unaffected.",
			"session.resetDone": "Default restored.",
			"session.resetToWorkspace": "Forgot this session's settings; it now follows the current workspace configuration.",
			"session.resetToGlobal": "Forgot this session's settings; it now follows the global configuration.",
			"session.resetToInitial": "Forgot this session's settings; all skills and MCP are now enabled with no extra prompt.",
			"session.saveFailed": "Save failed: {error}",
			"session.preview": "Preview prompt",
			"session.instructionPreview": "Preview instructions",
			"session.nextTurn": "Saved now, fixed when this session sends its first message, then never changes.",
			"session.nextTurnShort": "Applies next",
			"session.frozenEffective": "Configuration is locked; the effective settings will not change.",
			"session.frozenShort": "Locked",
			"session.dirtyHint": "Session configuration changed but not saved yet. Preview shows the result; click \"Save & apply\" to write it to this session.",
			"session.dirtyShort": "Modified, not saved",
			"session.closeTitle": "Discard unsaved changes?",
			"session.closeConfirm": "Your capability plan changes have not been saved and will be lost if you close this panel.",
			"session.closeDiscard": "Discard & close",
			"session.skillsHint": "Checked = enabled; unchecked = disabled for this session.",
			"session.skillMode": "Skill scope",
			"session.skillModeHint": "All enabled = unrestricted, so newly discovered skills are enabled by default and can be excluded individually; only checked = whitelist, unchecked skills become unavailable in this session.",
			"session.skillModeAll": "All enabled",
			"session.skillModeOnly": "Only checked",
			"session.skillModeEmptyHint": "The whitelist is empty: saving disables every skill in this session.",
			"session.mcpHint": "Checked means enabled for this session. In \"all enabled\" mode, unchecking writes a disable entry, so newly connected servers still work by default. Unchecking a tool hides it.",
			"session.mcpMode": "MCP server scope",
			"session.mcpModeHint": "All enabled = unrestricted, so newly connected servers are accepted and can be excluded individually; only checked = whitelist, unchecked servers become unavailable.",
			"session.mcpModeAll": "All enabled",
			"session.mcpModeOnly": "Only checked",
			"session.projectMcp": "Project .mcp.json",
			"session.projectMcpHint": "Project MCP comes from the .mcp.json in this session's working directory. Sessions inheriting a workspace inherit the start state and can only connect/disconnect; sessions with an explicit plan use one merged start-and-connect switch. The switches are session configuration: nothing is started, connected or disconnected until you click \"Save to this session\"; before that it is only a preview. After the first message, the state is frozen with the rest of the session configuration.",
			"session.projectMcpDisabled": "Project MCP discovery is off; enable it on the \"MCP\" page in Settings.",
			"session.projectMcpFrozenHint": "This session has started, so project MCP state is locked: you can no longer connect, disconnect or start it.",
			"session.projectMcpRefresh": "Refresh project status",
			"session.projectMcpNoFile": "No .mcp.json found in {cwd} or its parent directories.",
			"session.projectMcpFile": "Source: {file}",
			"session.projectMcpEmpty": "The file declares no mcpServers.",
			"session.projectMcpStatus.pending": "Standby",
			"session.projectMcpStatus.connected": "Connected",
			"session.projectMcpStatus.failed": "Connection failed",
			"session.projectMcpStatus.unsupported": "Unsupported",
			"session.projectMcpStatus.conflict": "Name conflict",
			"session.projectMcpInherited": "Inherited from workspace: the workspace layer decides whether it is started; this session can only connect/disconnect.",
			"session.projectMcpPlan": "Explicit plan: project MCP uses one \"Start and connect\" switch.",
			"session.projectMcpStale": "The project file changed, so the saved state is stale. Restart it in the workspace layer (or check it again and save for explicit-plan sessions).",
			"session.projectMcpPendingOn": "Turned on after saving",
			"session.projectMcpPendingOff": "Turned off after saving",
			"session.projectMcpStarted": "Started",
			"session.projectMcpNotStarted": "Not started",
			"session.projectMcpConnect": "Connect",
			"session.projectMcpConnectHint": "Connecting affects this session only and takes effect after saving; turning it off and saving returns it to standby.",
			"session.projectMcpMerged": "Start and connect",
			"session.projectMcpMergedHint": "Turn on and save to start and connect; turn off and save to stop and disconnect.",
			"session.projectMcpRetry": "Retry",
			"session.projectMcpRetryDirty": "There are unsaved changes: save first, then retry, so the refresh does not discard them.",
			"session.projectMcpNotStartedHint": "This server is not started in the workspace, so this session cannot connect.",
			"session.projectMcpToolCount": "{count} tools",
			"session.pluginToolsMode": "Plugin tool group scope",
			"session.pluginToolsModeHint": "Independent from real MCP servers; all enabled = unrestricted and items can be excluded individually, only checked = whitelist.",
			"session.pluginToolsModeAll": "All enabled",
			"session.pluginToolsModeOnly": "Only checked",
			"session.locked": "Read-only mode: saving is disabled.",
			"session.openInSettings": "Manage shared data in Settings",
			"session.notActive": "This session has no live Agent right now (e.g. DSH was just restarted, or the session has not been reopened). Only saved scope layers are shown below; send a message in this session to establish the connection.",
			"session.notBound": "This session is running but the plugin has not finished taking it over. If the conversation has not started, the configuration can be saved and applies once the takeover completes; the real assembly preview is unavailable meanwhile.",
			"session.frozen": "This session has started and its configuration is locked. Changing it mid-conversation would alter the system-prompt sections managed by this plugin, so only preview remains available. Start a new session if you need different settings.",
			"session.frozenHint": "This session has started; its configuration is locked and can no longer be changed.",
			"session.layersTitle": "Scope layers",
			"session.layerSession": "Session layer",
			"session.layerWorkspace": "Workspace layer",
			"session.layerGlobal": "Global layer",
			"session.prepareTitle": "Choose before the conversation starts",
			"session.prepareHint": "This session has no active Agent: pre-select a capability plan and persona profile for a workspace directory; the host consumes it once when a new session is created in that directory.",
			"session.prepareCwd": "Workspace directory (cwd)",
			"session.prepareSubmit": "Pre-select",
			"session.prepareDone": "Pre-session selection recorded (token: {token}).",
			"session.prepareFailed": "Pre-session selection failed: {error}",
			"session.pending": "Pending pre-session selections: {count}",
			"session.pendingEmpty": "No pending pre-session selections.",
			"session.planPreviewHint": "The plan choice is not saved yet (including switching back to inherited); the controls below show the target plan. Click \"Save & apply\" to write it to this session.",
			"preview.title": "Preview prompt",
			"preview.section": "Section",
			"preview.order": "Order",
			"preview.orderHint": "DSH concatenates prompt sections by this value ascending, then by section name. It is never rendered into the prompt.",
			"preview.source": "Source",
			"preview.chars": "Chars",
			"preview.tokens": "Est. tokens",
			"preview.rendered": "Rendered prompt",
			"preview.totalTokens": "Total estimated tokens: {tokens}",
			"preview.totalChars": "Total characters: {chars}",
			"preview.emptySections": "No sections to show.",
			"preview.loadFailed": "Failed to load preview: {error}",
			"preview.loading": "Building preview…",
			"preview.disabled": "Disabled",
			"preview.hostSection": "Host",
			"preview.pluginSection": "Plugin",
			"preview.refresh": "Rebuild",
			"preview.copyRendered": "Copy text",
			"preview.noText": "(The host did not return this section's text)",
			"preview.sessionDynamicHint": "This preview is a live assembly snapshot. Freezing the session configuration locks only the choices managed by this plugin (plan, skills, MCP, plugin tool groups, persona); it does not snapshot the system prompt. Sections that the host or other plugins generate from runtime state — such as a plugin:* rules section injected after its tool is first called — may appear, empty out, or change later, and DSH records these changes as appended system updates, so the actual prompt may differ from this preview.",
			"preview.emptyNow": "empty now",
			"preview.emptyNowHint": "This section has no text at the moment; if it is generated by a plugin or the host from runtime state, content may appear once the conversation starts.",
			"preview.pluginSourceHint": "Provided by a plugin; its content may change with that plugin's runtime state and is not frozen by this plugin's session configuration.",
			"instructions.title": "Preview instructions",
			"instructions.hint": "Computed from the current configuration: these are the instruction messages the session will receive on its first request (user role, `<system-reminder>` frame) — a different object from the system prompt above. Unsaved checkbox changes apply; sub-directory instructions loaded on demand at runtime are not included.",
			"instructions.empty": "No instruction files to send under the current configuration (everything unchecked, or the directories hold no AGENTS.md / CLAUDE.md).",
			"instructions.summary": "{files} file(s) → {messages} instruction message(s)",
			"instructions.files": "Instruction files to send",
			"instructions.file": "File",
			"instructions.messages": "Instruction messages to send",
			"instructions.labelHost": "Read by the host (user level + project chain)",
			"instructions.labelPlugin": "Plugin extra directories",
			"instructions.messageFiles": "{count} file(s)",
			"instructions.toggleHint": "Expand or collapse the raw text of “{label}”",
			"preview.expand": "Expand",
			"preview.collapse": "Collapse",
			"preview.expandAll": "Expand all",
			"preview.collapseAll": "Collapse all",
			"preview.sectionList": "Sections",
			"preview.summary": "{count} sections, ~{tokens} tokens"
		};
		// src/client/styles.ts
		/**
		* 本插件的样式表与注入函数。
		*
		* 视觉约束：
		*   - 颜色一律经 `var(--dsw-*, 回退值)` 读取 DSH 主题 token（当前宿主是 `--dsw-alias-*` 语义层），
		*     宿主缺失变量时用自带的浅色回退值，保证独立可读；
		*   - 品牌色是插件自己的蓝紫锚点，不依赖宿主的 `--dsw-alias-brand-*`（那套在 DSH 是中性黑白）；
		*   - 深浅主题都通过颜色变量切换，不在组件里判断主题。
		*
		* 结构约定：管理页是「侧栏导航 + 主区」两栏，窄屏折叠成顶部横条。
		* 类名前缀统一 `dps-`，避免与宿主样式冲突。
		*
		* 注入只发生在 `apply()` 调用的 {@link injectStyles} 内，模块体本身没有副作用
		* （bundle 是 lazy-CJS，模块体可能在非渲染时机执行）。
		*
		* @module dsh-prompt-scope/client/styles
		*/
		/** 样式标签的稳定标识，用于幂等注入与卸载清理。 */
		const STYLE_TAG = "dsh-prompt-scope/styles";
		/** 全部 UI 样式（类名前缀 `dps-`）。 */
		const CSS = `
/* ============================================================================
 * 1. 设计变量
 * ========================================================================== */
.dps-root {
	/* 文字：主色尽量深，只用两级次要色，第三级只给真正的注释。 */
	--dps-text: var(--dsw-alias-label-primary, #16181d);
	--dps-text-2: var(--dsw-alias-label-secondary, #4d5563);
	--dps-text-3: var(--dsw-alias-label-tertiary, #6b7382);
	--dps-text-disabled: var(--dsw-alias-label-dimmed, #a7aeb9);

	/* 表面：page 是画布，surface 是卡片，subtle 是卡片内嵌区。 */
	--dps-page: var(--dsw-alias-bg-base, #ffffff);
	--dps-surface: var(--dsw-alias-bg-layer-2, #ffffff);
	--dps-surface-2: var(--dsw-alias-bg-layer-1, #f7f8fb);
	--dps-surface-3: var(--dsw-alias-bg-layer-3, #f1f3f8);
	--dps-canvas: color-mix(in srgb, #4d6bfe 2.2%, var(--dps-page));

	--dps-border: var(--dsw-alias-border-l2, #e4e8ef);
	--dps-border-strong: var(--dsw-alias-border-l3, #d3d9e4);
	--dps-border-subtle: var(--dsw-alias-border-l1, #eef1f6);

	/* 品牌：插件的识别色，按钮/选中/图标都用它。 */
	--dps-brand: #4d6bfe;
	--dps-brand-strong: #3a55e8;
	--dps-brand-2: #7c5cff;
	--dps-brand-ink: #ffffff;
	--dps-brand-soft: color-mix(in srgb, var(--dps-brand) 10%, transparent);
	--dps-brand-soft-2: color-mix(in srgb, var(--dps-brand) 18%, transparent);
	--dps-brand-line: color-mix(in srgb, var(--dps-brand) 42%, var(--dps-border));
	--dps-brand-grad: linear-gradient(135deg, #5b78ff 0%, #4d6bfe 52%, #6a5cff 100%);

	/* 语义色：成功 / 提醒 / 危险，背景是低饱和的浅色块。 */
	--dps-ok: var(--dsw-alias-state-success-primary, #0f9f6e);
	--dps-ok-soft: color-mix(in srgb, var(--dps-ok) 11%, transparent);
	--dps-warn: var(--dsw-alias-state-warn-primary, #b45309);
	--dps-warn-soft: color-mix(in srgb, var(--dps-warn) 13%, transparent);
	--dps-danger: var(--dsw-alias-state-error-primary, #d92d20);
	--dps-danger-soft: color-mix(in srgb, var(--dps-danger) 9%, transparent);
	--dps-info: #0b7bd4;
	--dps-info-soft: color-mix(in srgb, var(--dps-info) 10%, transparent);

	/* 尺寸与阴影。 */
	--dps-radius-xs: var(--dsw-radius-xs, 6px);
	--dps-radius-sm: var(--dsw-radius-sm, 8px);
	--dps-radius: var(--dsw-radius-md, 12px);
	--dps-radius-lg: var(--dsw-radius-lg, 16px);
	--dps-shadow-card: 0 1px 2px rgba(16, 24, 40, 0.04), 0 1px 3px rgba(16, 24, 40, 0.03);
	--dps-shadow-hover: 0 2px 4px rgba(16, 24, 40, 0.05), 0 10px 24px -12px rgba(16, 24, 40, 0.16);
	--dps-shadow-pop: var(--dsw-elevation-panel, 0 18px 48px rgba(16, 24, 40, 0.18));
	--dps-ring: 0 0 0 3px color-mix(in srgb, var(--dps-brand) 22%, transparent);

	/*
	 * 玻璃选中态：中间深、边缘浅的水晶质感——径向深蓝为底，浮一层底部绿光
	 * （只一点点），再用内侧白光带与顶部高光做出边缘透亮的玻璃感。
	 * 填充 / 文字 / 描边 / 外发光都拆成变量，调色不牵动品牌主按钮。
	 */
	--dps-glass-fill:
		radial-gradient(120% 130% at 50% 118%, rgba(96, 226, 196, 0.6) 0%, rgba(96, 226, 196, 0) 50%),
		radial-gradient(92% 92% at 50% 42%, #3a72d0 0%, #5a8ce4 42%, #98c1f2 74%, #e8f4ff 100%);
	--dps-glass-ink: #ffffff;
	--dps-glass-ink-shadow: 0 1px 2px rgba(12, 36, 92, 0.55);
	--dps-glass-border: rgba(222, 246, 255, 0.95);
	--dps-glass-glow: rgba(40, 90, 210, 0.42);
	--dps-glass-sheen:
		radial-gradient(105% 125% at 50% 48%, rgba(255, 255, 255, 0) 44%, rgba(168, 255, 222, 0.78) 94%, rgba(168, 255, 222, 0.9) 100%),
		linear-gradient(180deg, rgba(255, 255, 255, 0.7) 0%, rgba(255, 255, 255, 0.06) 42%, rgba(255, 255, 255, 0) 58%);
	--dps-glass-shadow:
		inset 0 1px 1px rgba(255, 255, 255, 1),
		inset 0 0 0 1px rgba(255, 255, 255, 0.34),
		inset 0 -2px 10px rgba(206, 255, 244, 0.58),
		0 3px 10px var(--dps-glass-glow);
	--dps-glass-chip-bg: rgba(255, 255, 255, 0.92);
	--dps-glass-chip-ink: #1f4aa8;

	/* 旧的别名保留给历史类名使用。 */
	--dps-muted: var(--dps-text-2);
	--dps-faint: var(--dps-text-3);
	--dps-bg: var(--dps-surface);
	--dps-primary: var(--dps-brand);
	--dps-primary-text: var(--dps-brand-ink);
	--dps-sidebar-width: 272px;
	--dps-font-mono: var(--dsw-font-family-mono, var(--dsh-font-family-mono, ui-monospace, "SF Mono", Consolas, monospace));

	color: var(--dps-text);
	font-size: 14px;
	line-height: 1.55;
	-webkit-font-smoothing: antialiased;
}
body[data-ds-dark-theme] .dps-root {
	--dps-text: var(--dsw-alias-label-primary, #eef0f4);
	--dps-text-2: var(--dsw-alias-label-secondary, #b3bac6);
	--dps-text-3: var(--dsw-alias-label-tertiary, #8c95a3);
	--dps-text-disabled: var(--dsw-alias-label-dimmed, #5c6472);
	--dps-page: var(--dsw-alias-bg-base, #151517);
	--dps-surface: var(--dsw-alias-bg-layer-2, #26272b);
	--dps-surface-2: var(--dsw-alias-bg-layer-1, #1e1f22);
	--dps-surface-3: var(--dsw-alias-bg-layer-3, #2e2f34);
	--dps-canvas: color-mix(in srgb, #4d6bfe 4.5%, var(--dps-page));
	--dps-border: var(--dsw-alias-border-l2, #3a3c42);
	--dps-border-strong: var(--dsw-alias-border-l3, #4a4c54);
	--dps-border-subtle: var(--dsw-alias-border-l1, #2b2d32);
	--dps-brand: #7c93ff;
	--dps-brand-strong: #6a80f5;
	--dps-brand-2: #a78bfa;
	--dps-brand-ink: #0e1220;
	--dps-brand-soft: color-mix(in srgb, var(--dps-brand) 16%, transparent);
	--dps-brand-soft-2: color-mix(in srgb, var(--dps-brand) 26%, transparent);
	--dps-brand-line: color-mix(in srgb, var(--dps-brand) 55%, var(--dps-border));
	--dps-brand-grad: linear-gradient(135deg, #8aa0ff 0%, #7c93ff 55%, #a78bfa 100%);
	--dps-ok: var(--dsw-alias-state-success-primary, #34d399);
	--dps-warn: var(--dsw-alias-state-warn-primary, #fbbf24);
	--dps-danger: var(--dsw-alias-state-error-primary, #f87171);
	--dps-info: #60a5fa;
	--dps-shadow-card: 0 1px 2px rgba(0, 0, 0, 0.22);
	--dps-shadow-hover: 0 2px 6px rgba(0, 0, 0, 0.28), 0 12px 28px -14px rgba(0, 0, 0, 0.5);
	--dps-glass-fill:
		radial-gradient(120% 120% at 50% 112%, rgba(96, 226, 196, 0.48) 0%, rgba(96, 226, 196, 0) 44%),
		radial-gradient(92% 92% at 50% 42%, #153a86 0%, #2b56b4 44%, #6c98d6 76%, #d3e8ff 100%);
	--dps-glass-ink: #ffffff;
	--dps-glass-ink-shadow: 0 1px 2px rgba(3, 10, 30, 0.65);
	--dps-glass-border: rgba(178, 215, 255, 0.88);
	--dps-glass-glow: rgba(20, 60, 150, 0.55);
	--dps-glass-sheen:
		radial-gradient(105% 125% at 50% 48%, rgba(255, 255, 255, 0) 44%, rgba(150, 255, 210, 0.68) 94%, rgba(150, 255, 210, 0.84) 100%),
		linear-gradient(180deg, rgba(255, 255, 255, 0.62) 0%, rgba(255, 255, 255, 0.05) 42%, rgba(255, 255, 255, 0) 58%);
	--dps-glass-shadow:
		inset 0 1px 1px rgba(255, 255, 255, 0.9),
		inset 0 0 0 1px rgba(255, 255, 255, 0.26),
		inset 0 -2px 10px rgba(196, 250, 240, 0.42),
		0 3px 10px var(--dps-glass-glow);
	--dps-glass-chip-bg: rgba(255, 255, 255, 0.9);
	--dps-glass-chip-ink: #1f4aa8;
}
body[data-ds-dark-theme] .dps-root { color-scheme: dark; }
.dps-root *, .dps-root *::before, .dps-root *::after { box-sizing: border-box; }
.dps-ico { display: inline-block; vertical-align: middle; flex: none; }
.dps-spin { animation: dps-spin 1s linear infinite; }
@keyframes dps-spin { to { transform: rotate(360deg); } }
.dps-chevronOpen { transform: rotate(180deg); }
.dps-chevronForward { transform: rotate(-90deg); }
.dps-root :is(button, a, input, select, textarea, summary):focus-visible {
	outline: 2px solid var(--dps-brand);
	outline-offset: 2px;
	border-radius: var(--dps-radius-xs);
}

/* ============================================================================
 * 2. 管理壳：侧栏 + 主区
 * ========================================================================== */
.dps-management {
	display: grid;
	grid-template-columns: var(--dps-sidebar-width) minmax(0, 1fr);
	height: 100%;
	min-height: 0;
	background: var(--dps-canvas);
	color: var(--dps-text);
}
.dps-sidebar {
	display: flex;
	flex-direction: column;
	gap: 18px;
	min-height: 0;
	overflow-y: auto;
	padding: 22px 16px 18px;
	border-right: 1px solid var(--dps-border);
	background:
		linear-gradient(180deg, color-mix(in srgb, var(--dps-brand) 5%, transparent), transparent 220px),
		var(--dps-surface-2);
	scrollbar-width: thin;
}
.dps-brand { display: flex; gap: 11px; align-items: flex-start; padding: 0 4px; }
.dps-brandMark {
	display: inline-flex; align-items: center; justify-content: center;
	flex: none; width: 38px; height: 38px; border-radius: 12px;
	background: var(--dps-surface);
	border: 1px solid var(--dps-border);
	box-shadow: 0 6px 16px -10px color-mix(in srgb, var(--dps-brand) 45%, transparent);
}
.dps-brandText { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.dps-brandTitle {
	margin: 0; font-size: 15px; font-weight: 650; line-height: 1.3; letter-spacing: 0.01em;
	color: var(--dps-text); text-wrap: balance;
}
.dps-brandSub { margin: 0; font-size: 12px; line-height: 1.5; color: var(--dps-text-3); }

.dps-nav { display: flex; flex-direction: column; gap: 18px; }
.dps-navGroup { display: flex; flex-direction: column; gap: 3px; }
.dps-navGroupTitle {
	padding: 0 10px 5px; font-size: 11px; font-weight: 600; letter-spacing: 0.09em;
	text-transform: uppercase; color: var(--dps-text-3);
}
.dps-navItem {
	position: relative;
	display: flex; align-items: center; gap: 10px; width: 100%;
	appearance: none; border: 1px solid transparent; background: transparent;
	padding: 8px 10px; border-radius: var(--dps-radius-sm);
	color: var(--dps-text-2); font: inherit; font-size: 13.5px; font-weight: 500;
	text-align: left; cursor: pointer; transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease;
}
.dps-navItem:hover { background: color-mix(in srgb, var(--dps-text) 5%, transparent); color: var(--dps-text); }
.dps-navItemActive {
	background: var(--dps-surface);
	border-color: var(--dps-border);
	color: var(--dps-text);
	font-weight: 600;
	box-shadow: var(--dps-shadow-card);
}
.dps-navItemActive::before {
	content: ""; position: absolute; left: -1px; top: 8px; bottom: 8px; width: 3px;
	border-radius: 0 3px 3px 0; background: var(--dps-brand-grad);
}
.dps-navItemActive .dps-navIcon { color: var(--dps-brand); }
.dps-navIcon { display: inline-flex; flex: none; color: var(--dps-text-3); transition: color 140ms ease; }
.dps-navItem:hover .dps-navIcon { color: var(--dps-text-2); }
.dps-navLabel { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dps-navBadge {
	flex: none; min-width: 20px; padding: 0 6px; border-radius: 999px;
	background: var(--dps-surface-3); color: var(--dps-text-3);
	font-size: 11px; line-height: 18px; text-align: center; font-variant-numeric: tabular-nums;
}
.dps-navBadgeWarn { background: var(--dps-danger-soft); color: var(--dps-danger); }

.dps-sidebarFoot {
	margin-top: auto; display: flex; flex-direction: column; gap: 10px;
	padding-top: 14px; border-top: 1px solid var(--dps-border);
}
.dps-metricGrid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
.dps-metricMini {
	appearance: none; border: 1px solid var(--dps-border); background: var(--dps-surface);
	border-radius: var(--dps-radius-sm); padding: 7px 8px;
	display: flex; flex-direction: column; gap: 1px; text-align: left; font: inherit;
	color: var(--dps-text); cursor: default;
}
button.dps-metricMini { cursor: pointer; transition: border-color 140ms ease, box-shadow 140ms ease; }
button.dps-metricMini:hover { border-color: var(--dps-brand-line); box-shadow: var(--dps-shadow-card); }
.dps-metricMiniValue { font-size: 16px; font-weight: 650; line-height: 1.25; font-variant-numeric: tabular-nums; }
.dps-metricMiniLabel { font-size: 11px; color: var(--dps-text-3); line-height: 1.3; }
.dps-metricMiniWarn .dps-metricMiniValue { color: var(--dps-danger); }

.dps-dataDir {
	display: flex; align-items: center; gap: 6px; min-width: 0;
	padding: 6px 8px; border-radius: var(--dps-radius-xs);
	background: color-mix(in srgb, var(--dps-text) 4%, transparent);
	color: var(--dps-text-3); font-size: 11px;
}
.dps-dataDirValue {
	min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
	font-family: var(--dps-font-mono); font-size: 11px; color: var(--dps-text-2);
	text-align: left;
}
.dps-dataDir .dps-iconBtn { width: 20px; height: 20px; }

.dps-main {
	min-width: 0; min-height: 0; overflow-y: auto;
	padding: 26px 30px 48px;
	scrollbar-width: thin;
}
.dps-pageHead {
	display: flex; align-items: flex-start; justify-content: space-between; gap: 20px;
	position: sticky; top: 0; z-index: 6;
	margin: -6px -6px 20px; padding: 10px 6px 14px;
	/* 不用 backdrop-filter：它会把吸顶页头提升为独立合成层，
	    在打开模态框时可能压住 fixed 遮罩；纯色 + 细线更可控。 */
	background: var(--dps-canvas);
	box-shadow: 0 1px 0 var(--dps-border-subtle);
}
.dps-pageHeadMain { min-width: 0; display: flex; flex-direction: column; gap: 5px; }
.dps-pageTitle {
	margin: 0; font-size: 22px; font-weight: 670; line-height: 1.25; letter-spacing: -0.01em;
	color: var(--dps-text); text-wrap: balance;
}
.dps-pageDesc { margin: 0; font-size: 13px; line-height: 1.6; color: var(--dps-text-2); }
.dps-pageMeta { display: flex; align-items: center; gap: 8px; flex: none; padding-top: 2px; }
.dps-pageContent { display: flex; flex-direction: column; gap: 16px; min-width: 0; }

/* 页签切换的轻微入场：只动 opacity/transform，减少重排。 */
.dps-tabPage { display: flex; flex-direction: column; gap: 16px; min-width: 0; padding-bottom: 8px; }
@keyframes dps-fade-in {
	from { opacity: 0; }
	to { opacity: 1; }
}

/* ============================================================================
 * 3. 基础控件
 * ========================================================================== */
.dps-stack { display: flex; flex-direction: column; gap: 14px; }
.dps-rowWrap { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; min-width: 0; }
.dps-inline { display: inline-flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.dps-grow { flex: 1 1 auto; min-width: 0; }
.dps-muted { color: var(--dps-text-2); }
.dps-faint { color: var(--dps-text-3); }
/* 安装目录等长路径：占满剩余宽度并省略，右侧徽章留在同一行；完整路径在 title 里。 */
.dps-pathText { flex: 1 1 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dps-hint { font-size: 12px; line-height: 1.6; color: var(--dps-text-3); }
.dps-warnText { color: var(--dps-warn); }
.dps-mono { font-family: var(--dps-font-mono); font-size: 12px; font-variant-ligatures: none; }
.dps-divider { height: 1px; background: var(--dps-border-subtle); margin: 14px 0; border: 0; }
.dps-error {
	color: var(--dps-danger); background: var(--dps-danger-soft);
	border: 1px solid color-mix(in srgb, var(--dps-danger) 30%, transparent);
	border-radius: var(--dps-radius-sm); padding: 9px 12px;
	font-size: 12.5px; white-space: pre-wrap; word-break: break-word;
}

/* 按钮：渐变为唯一的主操作，其余保持安静。 */
.dps-btn {
	appearance: none; border: 1px solid var(--dps-border-strong); background: var(--dps-surface);
	color: var(--dps-text); font: inherit; font-size: 13px; font-weight: 500; line-height: 20px;
	padding: 5px 12px; border-radius: var(--dps-radius-sm);
	display: inline-flex; align-items: center; justify-content: center; gap: 6px;
	cursor: pointer; white-space: nowrap;
	transition: border-color 140ms ease, background-color 140ms ease, color 140ms ease, box-shadow 140ms ease;
}
.dps-btn:hover:not(:disabled) { border-color: var(--dps-brand-line); color: var(--dps-brand); background: var(--dps-brand-soft); }
.dps-btn:active:not(:disabled) { transform: translateY(0.5px); }
.dps-btn:disabled { opacity: 0.45; cursor: not-allowed; }
.dps-btnPrimary {
	border-color: transparent; background: var(--dps-brand-grad); color: #fff;
	box-shadow: 0 6px 16px -8px color-mix(in srgb, var(--dps-brand) 70%, transparent);
}
.dps-btnPrimary:hover:not(:disabled) {
	color: #fff; filter: brightness(1.05); border-color: transparent;
	background: var(--dps-brand-grad); box-shadow: 0 8px 20px -8px color-mix(in srgb, var(--dps-brand) 75%, transparent);
}
.dps-btnDanger { color: var(--dps-danger); border-color: color-mix(in srgb, var(--dps-danger) 38%, var(--dps-border)); }
.dps-btnDanger:hover:not(:disabled) { color: var(--dps-danger); border-color: var(--dps-danger); background: var(--dps-danger-soft); }
.dps-btnGhost { border-color: transparent; background: transparent; color: var(--dps-text-2); }
.dps-btnGhost:hover:not(:disabled) { background: color-mix(in srgb, var(--dps-text) 6%, transparent); border-color: transparent; color: var(--dps-text); }
.dps-btnSmall { padding: 3px 10px; font-size: 12px; line-height: 18px; }
.dps-btnTiny { padding: 1px 7px; font-size: 12px; line-height: 18px; }
.dps-btnIcon { padding: 5px; width: 30px; height: 30px; }
.dps-btnIcon.dps-btnSmall { width: 26px; height: 26px; padding: 3px; }
.dps-iconBtn {
	appearance: none; border: 1px solid transparent; background: transparent; color: var(--dps-text-3);
	width: 30px; height: 30px; border-radius: var(--dps-radius-sm); cursor: pointer;
	display: inline-flex; align-items: center; justify-content: center; flex: none;
	transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease;
}
.dps-iconBtn:hover:not(:disabled) { background: var(--dps-surface-3); color: var(--dps-text); }
.dps-iconBtn:disabled { opacity: 0.35; cursor: not-allowed; }
.dps-iconBtnDanger:hover:not(:disabled) { background: var(--dps-danger-soft); color: var(--dps-danger); }
.dps-iconBtnActive { color: var(--dps-brand); background: var(--dps-brand-soft); }

/* 表单 */
.dps-field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.dps-fieldRow { display: flex; flex-wrap: wrap; gap: 16px; }
.dps-fieldRow > .dps-field { flex: 1 1 220px; }
.dps-label { font-size: 12.5px; font-weight: 550; color: var(--dps-text-2); }
.dps-input, .dps-textarea, .dps-select {
	width: 100%; font: inherit; font-size: 13px; color: var(--dps-text);
	background: var(--dps-surface); border: 1px solid var(--dps-border-strong);
	border-radius: var(--dps-radius-sm); padding: 7px 10px; outline: none;
	transition: border-color 140ms ease, box-shadow 140ms ease;
}
.dps-input:hover:not(:disabled), .dps-textarea:hover:not(:disabled), .dps-select:hover:not(:disabled) {
	border-color: color-mix(in srgb, var(--dps-brand) 40%, var(--dps-border-strong));
}
.dps-input:focus, .dps-textarea:focus, .dps-select:focus {
	border-color: var(--dps-brand); box-shadow: var(--dps-ring);
}
.dps-input:disabled, .dps-textarea:disabled, .dps-select:disabled {
	background: var(--dps-surface-2); color: var(--dps-text-3); cursor: not-allowed;
}
.dps-textarea { min-height: 84px; resize: vertical; line-height: 1.6; }
.dps-input::placeholder, .dps-textarea::placeholder { color: var(--dps-text-disabled); }
.dps-select { padding-right: 26px; }
.dps-search { max-width: 320px; }
.dps-check { display: inline-flex; gap: 8px; align-items: center; font-size: 13px; cursor: pointer; min-width: 0; }
.dps-check input { accent-color: var(--dps-brand); width: 15px; height: 15px; margin: 0; flex: none; cursor: pointer; }
.dps-checkName { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
/* 复选框标签内容保持一行：名字过长省略（完整名在 title 里），徽章不压缩、不换行 */
.dps-checkInline { display: flex; align-items: center; gap: 6px; min-width: 0; flex-wrap: nowrap; }
.dps-checkInline > .dps-mono { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.dps-checkInline > .dps-badge { flex: none; }
/* 「全部启用」模式下被排除的条目：灰色删除线。用次级文字色保证可读，不新增元素、不改变布局。 */
.dps-excluded { color: var(--dps-text-2); text-decoration: line-through; }

/* 工具栏与搜索 */
.dps-toolbar {
	display: flex; flex-wrap: wrap; align-items: center; gap: 8px;
	padding: 10px 12px; border: 1px solid var(--dps-border); border-radius: var(--dps-radius);
	background: var(--dps-surface); box-shadow: var(--dps-shadow-card);
}
.dps-toolbarMeta { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.dps-countChip {
	display: inline-flex; align-items: center; gap: 5px; padding: 2px 9px;
	border-radius: 999px; background: var(--dps-surface-2); color: var(--dps-text-2);
	font-size: 12px; line-height: 18px; white-space: nowrap; font-variant-numeric: tabular-nums;
}
.dps-searchField {
	position: relative; display: flex; align-items: center; min-width: 180px; flex: 1 1 220px; max-width: 340px;
}
.dps-searchField .dps-searchIcon {
	position: absolute; left: 10px; top: 50%; transform: translateY(-50%);
	color: var(--dps-text-3); pointer-events: none; display: inline-flex;
}
.dps-searchInput {
	width: 100%; appearance: none; font: inherit; font-size: 13px; color: var(--dps-text);
	background: var(--dps-surface-2); border: 1px solid transparent;
	border-radius: 999px; padding: 6px 30px 6px 32px; outline: none;
	transition: border-color 140ms ease, background-color 140ms ease, box-shadow 140ms ease;
}
.dps-searchInput::placeholder { color: var(--dps-text-disabled); }
.dps-searchInput::-webkit-search-cancel-button, .dps-searchInput::-webkit-search-decoration { display: none; }
.dps-searchInput:hover { background: var(--dps-surface-3); }
.dps-searchInput:focus { background: var(--dps-surface); border-color: var(--dps-brand); box-shadow: var(--dps-ring); }
.dps-searchClear {
	position: absolute; right: 6px; top: 50%; transform: translateY(-50%);
	appearance: none; border: none; background: transparent; color: var(--dps-text-3);
	width: 20px; height: 20px; border-radius: 50%; cursor: pointer;
	display: inline-flex; align-items: center; justify-content: center;
}
.dps-searchClear:hover { background: color-mix(in srgb, var(--dps-text) 10%, transparent); color: var(--dps-text); }

/* 徽章 */
.dps-badge {
	display: inline-flex; align-items: center; gap: 5px; padding: 1px 8px; border-radius: 999px;
	font-size: 11.5px; line-height: 18px; font-weight: 500; white-space: nowrap;
	border: 1px solid var(--dps-border); background: var(--dps-surface-2); color: var(--dps-text-2);
}
.dps-badgeOn { color: var(--dps-ok); border-color: color-mix(in srgb, var(--dps-ok) 32%, transparent); background: var(--dps-ok-soft); }
.dps-badgeOff { color: var(--dps-text-2); }
.dps-badgeWarn { color: var(--dps-warn); border-color: color-mix(in srgb, var(--dps-warn) 34%, transparent); background: var(--dps-warn-soft); }
.dps-badgeDanger { color: var(--dps-danger); border-color: color-mix(in srgb, var(--dps-danger) 32%, transparent); background: var(--dps-danger-soft); }
.dps-badgeBrand { color: var(--dps-brand); border-color: var(--dps-brand-line); background: var(--dps-brand-soft); }
.dps-dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; flex: none; }

/* 提示条 */
.dps-notice {
	padding: 10px 12px; border-radius: var(--dps-radius-sm); font-size: 12.5px; line-height: 1.6;
	background: var(--dps-info-soft); color: var(--dps-text-2);
	border: 1px solid color-mix(in srgb, var(--dps-info) 22%, transparent);
}
.dps-noticeWarn { color: var(--dps-warn); background: var(--dps-warn-soft); border-color: color-mix(in srgb, var(--dps-warn) 28%, transparent); }
.dps-tabIntro { margin: 0; }
.dps-statusItem { display: inline-flex; gap: 6px; align-items: center; min-width: 0; font-size: 12px; color: var(--dps-text-3); }
.dps-statusValue { color: var(--dps-text-2); font-family: var(--dps-font-mono); word-break: break-all; }

/* 空状态 */
.dps-empty {
	display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px;
	padding: 40px 20px; border: 1px dashed var(--dps-border-strong);
	border-radius: var(--dps-radius); background: color-mix(in srgb, var(--dps-text) 1.5%, transparent);
	color: var(--dps-text-2); text-align: center; font-size: 13px;
}
.dps-emptyIcon {
	display: inline-flex; align-items: center; justify-content: center;
	width: 40px; height: 40px; border-radius: 12px; margin-bottom: 2px;
	background: var(--dps-brand-soft); color: var(--dps-brand);
}
.dps-emptyTitle { font-size: 13.5px; font-weight: 550; color: var(--dps-text); }
.dps-emptyHint { display: block; max-width: 56ch; font-size: 12px; line-height: 1.6; color: var(--dps-text-3); }
.dps-emptyActions { margin-top: 10px; display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; }

/* ============================================================================
 * 4. 卡片 / 列表 / 表格
 * ========================================================================== */
.dps-card {
	position: relative;
	border: 1px solid var(--dps-border); border-radius: var(--dps-radius);
	background: var(--dps-surface); box-shadow: var(--dps-shadow-card);
	transition: border-color 140ms ease, box-shadow 140ms ease;
}
.dps-cardAccent::before {
	content: ""; position: absolute; inset: 0 0 auto; height: 3px;
	border-radius: var(--dps-radius) var(--dps-radius) 0 0;
	background: var(--dps-brand-grad); opacity: 0.9;
}
.dps-sourceCardActive { border-color: var(--dps-brand-line); box-shadow: var(--dps-shadow-card), 0 0 0 1px var(--dps-brand-soft); }
.dps-cardHead {
	display: flex; flex-wrap: wrap; gap: 10px; align-items: center; justify-content: space-between;
	padding: 14px 16px; border-bottom: 1px solid var(--dps-border-subtle);
}
.dps-cardTitleWrap { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.dps-cardTitle { margin: 0; font-size: 15px; font-weight: 620; color: var(--dps-text); }
.dps-cardSub { margin: 0; font-size: 12px; color: var(--dps-text-3); }
.dps-cardActions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.dps-cardBody { padding: 16px; }
.dps-subsection { margin-top: 6px; display: flex; flex-direction: column; gap: 10px; }
.dps-subTitle { margin: 0; font-size: 13px; font-weight: 620; color: var(--dps-text); display: flex; align-items: center; gap: 6px; }
.dps-subTitleRow { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
.dps-subTitleRow > .dps-subTitle { margin: 0; }
.dps-sectionIcon { color: var(--dps-brand); display: inline-flex; }

/* 页面内的分区（来源列表、MCP、技能等共用）。 */
.dps-panelSection { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.dps-panelSectionTitle {
	margin: 0; display: flex; align-items: center; justify-content: space-between; gap: 12px;
	font-size: 14.5px; font-weight: 620; color: var(--dps-text);
}
.dps-panelSectionTitle > span:first-child { display: inline-flex; align-items: center; gap: 7px; min-width: 0; }
.dps-sectionCount { color: var(--dps-text-3); font-weight: 500; font-size: 12px; }
/* 窄抽屉里长计数不溢出标题：允许在自身宽度内换行并保持右对齐。 */
.dps-panelSectionTitle > .dps-sectionCount { min-width: 0; text-align: right; }

.dps-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.dps-listItem {
	position: relative;
	display: flex; gap: 14px; align-items: flex-start; justify-content: space-between;
	padding: 14px 16px; border: 1px solid var(--dps-border); border-radius: var(--dps-radius);
	background: var(--dps-surface); box-shadow: var(--dps-shadow-card);
	transition: border-color 140ms ease, box-shadow 140ms ease, background-color 140ms ease;
}
.dps-listItem::before {
	content: ""; position: absolute; left: 0; top: 14px; bottom: 14px; width: 3px;
	border-radius: 0 3px 3px 0; background: var(--dps-kind-color, var(--dps-brand)); opacity: 0.55;
}
.dps-listItem:hover { border-color: var(--dps-border-strong); box-shadow: var(--dps-shadow-hover); }
.dps-listItem:hover::before { opacity: 1; }
.dps-listItemStack { flex-direction: column; gap: 6px; }
.dps-listMain { min-width: 0; flex: 1 1 auto; display: flex; flex-direction: column; gap: 4px; padding-left: 4px; }
.dps-listHeader { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-width: 0; }
.dps-listName {
	font-size: 14px; font-weight: 600; color: var(--dps-text);
	overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0;
}
.dps-listDesc { font-size: 12.5px; color: var(--dps-text-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dps-listMeta {
	font-size: 11.5px; color: var(--dps-text-2);
	display: flex; flex-wrap: wrap; gap: 4px 12px; align-items: center;
}
.dps-listMeta > span { display: inline-flex; align-items: center; gap: 4px; }
.dps-listActions { display: flex; flex-wrap: wrap; gap: 4px; flex: none; align-items: center; align-self: center; }
.dps-kindPrompt { --dps-kind-color: var(--dps-brand); }
.dps-kindPlan { --dps-kind-color: #7c5cff; }
.dps-kindLayer { --dps-kind-color: #0f9f6e; }
.dps-kindSource { --dps-kind-color: #0b7bd4; }
.dps-kindMcp { --dps-kind-color: #0f9f6e; }
.dps-kindTrash { --dps-kind-color: var(--dps-danger); }

.dps-tags { display: flex; flex-wrap: wrap; gap: 5px; }
.dps-tag {
	font-size: 11px; line-height: 17px; padding: 0 7px; border-radius: 5px;
	background: var(--dps-surface-2); color: var(--dps-text-3);
	border: 1px solid var(--dps-border-subtle);
}
.dps-tagAccent { background: var(--dps-brand-soft); color: var(--dps-brand); border-color: var(--dps-brand-line); }

.dps-details { margin-top: 2px; }
.dps-summary {
	cursor: pointer; color: var(--dps-text-2); font-size: 12.5px; user-select: none;
	display: inline-flex; align-items: center; gap: 4px; list-style: none;
}
.dps-summary::-webkit-details-marker { display: none; }
.dps-summary::before { content: "▸"; font-size: 10px; color: var(--dps-text-3); transition: transform 120ms ease; }
.dps-details[open] > .dps-summary::before { transform: rotate(90deg); }
.dps-summary:hover { color: var(--dps-text); }
.dps-detailsBody { padding: 10px 0 0; }

/* 附加信息浮层：展开不推挤文档流，点击外部 / Esc / 滚动自动收起。 */
.dps-disclosure { position: relative; display: inline-flex; max-width: 100%; }
.dps-disclosureBtn {
	appearance: none; border: 1px solid transparent; background: transparent;
	color: var(--dps-text-2); font: inherit; font-size: 12px; line-height: 18px;
	display: inline-flex; align-items: center; gap: 4px; padding: 1px 6px;
	border-radius: 6px; cursor: pointer; max-width: 100%;
	transition: background-color 140ms ease, color 140ms ease;
}
.dps-disclosureBtn:hover { background: var(--dps-surface-2); color: var(--dps-text); }
.dps-disclosureBtn[aria-expanded="true"] { color: var(--dps-brand); background: var(--dps-brand-soft); }
/* 计数本身即展开入口：外观与 .dps-badge 一致，只多了展开箭头与 hover/展开态。 */
.dps-disclosureBtnBadge {
	padding: 1px 8px; border-radius: 999px;
	border-color: var(--dps-border); background: var(--dps-surface-2); color: var(--dps-text-2);
	font-size: 11.5px; font-weight: 500; line-height: 18px; white-space: nowrap;
}
.dps-disclosureBtnBadge:hover { background: var(--dps-surface); color: var(--dps-text); }
.dps-disclosureBtnBadge[aria-expanded="true"] {
	color: var(--dps-brand); background: var(--dps-brand-soft);
	border-color: color-mix(in srgb, var(--dps-brand) 30%, transparent);
}
.dps-disclosurePanel {
	position: fixed; z-index: 1310; width: 360px; max-width: calc(100vw - 16px);
	max-height: min(320px, 60vh); overflow: auto; overscroll-behavior: contain;
	background: var(--dps-surface); color: var(--dps-text);
	border: 1px solid var(--dps-border); border-radius: var(--dps-radius);
	box-shadow: var(--dps-shadow-pop); padding: 10px 12px 12px;
	animation: dps-fade-in 140ms ease both;
	scrollbar-width: thin;
}
.dps-disclosureWide { width: 460px; }
.dps-disclosureTitle {
	font-size: 11.5px; font-weight: 600; letter-spacing: 0.03em; color: var(--dps-text-3);
	padding-bottom: 6px; margin-bottom: 8px; border-bottom: 1px solid var(--dps-border-subtle);
}
.dps-disclosureBody { display: flex; flex-direction: column; gap: 6px; font-size: 12.5px; }
.dps-disclosureBody .dps-hint { font-size: 12px; }
.dps-disclosureBody .dps-table { font-size: 11.5px; }
.dps-disclosureBody .dps-table th,
.dps-disclosureBody .dps-table td { padding: 6px 8px; }
.dps-disclosureBody .dps-table td:first-child { white-space: nowrap; }
.dps-disclosureBody .dps-table td:last-child { white-space: nowrap; font-variant-numeric: tabular-nums; }
.dps-popoverStack { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.dps-popoverStack .dps-mono { overflow-wrap: anywhere; }

.dps-tableWrap {
	overflow: auto; border: 1px solid var(--dps-border); border-radius: var(--dps-radius-sm);
	background: var(--dps-surface);
}
.dps-table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
.dps-table th, .dps-table td { text-align: left; padding: 8px 11px; border-bottom: 1px solid var(--dps-border-subtle); vertical-align: top; }
.dps-table th {
	background: var(--dps-surface-2); color: var(--dps-text-3); font-weight: 550; font-size: 11.5px;
	letter-spacing: 0.02em; white-space: nowrap; position: sticky; top: 0; z-index: 1;
}
.dps-table tbody tr:last-child td { border-bottom: none; }
.dps-table tbody tr:hover td { background: color-mix(in srgb, var(--dps-brand) 3%, transparent); }

/* ============================================================================
 * 5. 分段控件 / 技能组 / 网格勾选
 * ========================================================================== */
.dps-seg {
	display: inline-flex; flex-wrap: wrap; gap: 2px; padding: 3px;
	border: 1px solid var(--dps-border); border-radius: var(--dps-radius-sm);
	background: var(--dps-surface-2); align-self: flex-start;
	box-shadow: inset 0 1px 2px rgba(16, 24, 40, 0.05);
}
.dps-segBtn {
	appearance: none; border: 1px solid transparent; background: transparent;
	color: var(--dps-text-2); font: inherit; font-size: 12.5px; font-weight: 500;
	padding: 4px 11px; border-radius: calc(var(--dps-radius-sm) - 2px); cursor: pointer;
	transition: background-color 140ms ease, color 140ms ease, box-shadow 140ms ease, filter 140ms ease;
}
.dps-segBtn:hover:not(:disabled) { color: var(--dps-text); background: var(--dps-surface); }
.dps-segBtn.dps-segBtnOn {
	background: var(--dps-glass-sheen), var(--dps-glass-fill);
	border-color: var(--dps-glass-border);
	color: var(--dps-glass-ink); font-weight: 600;
	text-shadow: var(--dps-glass-ink-shadow);
	box-shadow: var(--dps-glass-shadow);
}
.dps-segBtn.dps-segBtnOn:hover:not(:disabled) {
	background: var(--dps-glass-sheen), var(--dps-glass-fill);
	color: var(--dps-glass-ink);
	filter: saturate(1.12) brightness(1.04);
}
.dps-segBtn.dps-segBtnOn:active:not(:disabled) { filter: brightness(0.96); }
.dps-segBtn:disabled { opacity: 0.5; cursor: not-allowed; }
.dps-segBtn.dps-segBtnOn:disabled { opacity: 0.55; }
/* 作用域层块头的紧凑分段：贴在标题右侧，比常规分段小一档；
   非当前态压到三级文字色，让当前态的玻璃填充成为唯一焦点。 */
.dps-segCompact { gap: 1px; padding: 2px; }
.dps-segCompact .dps-segBtn { padding: 2px 10px; font-size: 12px; line-height: 18px; }
.dps-segCompact .dps-segBtn:not(.dps-segBtnOn) { color: var(--dps-text-3); }
.dps-segCompact .dps-segBtn:not(.dps-segBtnOn):hover:not(:disabled) { color: var(--dps-text); }
/* 块头：标题 + 「跟随上层 / 本层覆盖」，两者紧挨着；放不下时整体换行。 */
.dps-blockHead { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; min-width: 0; }
/* 分段控件自带 align-self: flex-start，在行内要按整行居中，不跟着标题顶部跑。 */
.dps-blockHead > .dps-seg { align-self: center; }

.dps-skillGroups {
	display: flex; flex-direction: column; gap: 10px; max-height: 360px; overflow: auto;
	padding: 10px; border: 1px solid var(--dps-border); border-radius: var(--dps-radius-sm);
	background: var(--dps-surface-2); scrollbar-width: thin;
}
.dps-skillGroup {
	display: flex; flex-direction: column; gap: 4px;
	padding: 8px 10px; border-radius: var(--dps-radius-sm);
	background: var(--dps-surface); border: 1px solid var(--dps-border-subtle);
}
.dps-skillGroupHead { display: flex; flex-direction: column; gap: 2px; padding-bottom: 5px; border-bottom: 1px dashed var(--dps-border); }
.dps-skillGroupTitle { display: inline-flex; gap: 7px; align-items: baseline; font-weight: 550; }
.dps-skillGroupHint { margin-left: 23px; font-size: 11.5px; color: var(--dps-text-3); line-height: 1.5; }
.dps-skillGroupBody { display: flex; flex-wrap: wrap; gap: 2px 14px; padding: 4px 0 1px 23px; }
.dps-skillGroupBody .dps-check { padding: 1px 0; }
.dps-skillPath { font-size: 11px; word-break: break-all; }

/* 插件工具页：一个插件一张卡，工具小组按内容宽度并排，放不下才换行 */
.dps-toolGroups { display: flex; flex-wrap: wrap; gap: 8px; }
.dps-toolGroup {
	display: flex; align-items: center; max-width: 100%; min-width: 0;
	padding: 5px 10px; border: 1px solid var(--dps-border-subtle);
	border-radius: var(--dps-radius-sm); background: var(--dps-surface-2);
}
.dps-toolGroupHead {
	display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px;
}
.dps-toolGroupTitle { display: inline-flex; align-items: center; gap: 7px; font-weight: 550; }
.dps-toolGroupName { font-weight: 550; }
.dps-checkGrid {
	display: flex; flex-wrap: wrap; gap: 4px 14px; max-height: 240px; overflow: auto;
	padding: 9px 11px; border: 1px solid var(--dps-border); border-radius: var(--dps-radius-sm);
	background: var(--dps-surface-2); scrollbar-width: thin;
}

/* ============================================================================
 * 6. 作用域页
 * ========================================================================== */
.dps-scopeTabs {
	display: flex; flex-wrap: wrap; gap: 2px; padding: 3px;
	border: 1px solid var(--dps-border); border-radius: var(--dps-radius-sm);
	background: var(--dps-surface-2); align-self: flex-start;
	box-shadow: inset 0 1px 2px rgba(16, 24, 40, 0.05);
}
.dps-scopeTab {
	appearance: none; border: 1px solid transparent; background: transparent;
	color: var(--dps-text-2); font: inherit; font-size: 12.5px; font-weight: 500;
	padding: 5px 11px; border-radius: calc(var(--dps-radius-sm) - 2px);
	cursor: pointer; display: inline-flex; align-items: center; gap: 6px; white-space: nowrap;
	transition: background-color 140ms ease, color 140ms ease, box-shadow 140ms ease, filter 140ms ease;
}
.dps-scopeTab:hover { color: var(--dps-text); }
.dps-scopeTab.dps-scopeTabActive {
	background: var(--dps-glass-sheen), var(--dps-glass-fill);
	border-color: var(--dps-glass-border);
	color: var(--dps-glass-ink); font-weight: 600;
	text-shadow: var(--dps-glass-ink-shadow);
	box-shadow: var(--dps-glass-shadow);
}
.dps-scopeTab.dps-scopeTabActive:hover { color: var(--dps-glass-ink); }
.dps-scopeTabCount {
	padding: 0 6px; border-radius: 999px; background: var(--dps-surface-3); color: var(--dps-text-3);
	font-size: 10.5px; line-height: 16px; font-variant-numeric: tabular-nums;
}
.dps-scopeTab.dps-scopeTabActive .dps-scopeTabCount { color: var(--dps-glass-chip-ink); background: var(--dps-glass-chip-bg); }
.dps-scopeTabCountOrphan { color: var(--dps-danger); background: var(--dps-danger-soft); }
.dps-scopeTab.dps-scopeTabActive .dps-scopeTabCountOrphan { color: var(--dps-danger); background: var(--dps-glass-chip-bg); }
.dps-globalCreate {
	display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px;
	width: 100%; padding: 46px 20px;
	border: 1px dashed var(--dps-border-strong); border-radius: var(--dps-radius);
	background:
		radial-gradient(120% 100% at 50% 0%, color-mix(in srgb, var(--dps-brand) 8%, transparent), transparent 70%),
		var(--dps-surface);
	color: var(--dps-text); font: inherit; text-align: center; cursor: pointer;
	transition: border-color 140ms ease, box-shadow 140ms ease, background-color 140ms ease;
}
.dps-globalCreate:hover:not(:disabled) {
	border-color: var(--dps-brand);
	box-shadow: 0 12px 32px -18px color-mix(in srgb, var(--dps-brand) 55%, transparent);
}
.dps-globalCreate:disabled { cursor: not-allowed; opacity: 0.55; }
.dps-globalCreatePlus {
	display: inline-flex; align-items: center; justify-content: center;
	width: 48px; height: 48px; border-radius: 16px;
	color: #fff; background: var(--dps-brand-grad);
	box-shadow: 0 10px 24px -10px color-mix(in srgb, var(--dps-brand) 75%, transparent);
	transition: transform 160ms ease;
}
.dps-globalCreate:hover:not(:disabled) .dps-globalCreatePlus { transform: translateY(-1px) scale(1.04); }
.dps-globalCreateTitle { font-size: 14.5px; font-weight: 620; color: var(--dps-text); }
.dps-globalCreateHint { max-width: 52ch; font-size: 12px; line-height: 1.6; color: var(--dps-text-3); }
.dps-scopeRows { display: flex; flex-direction: column; gap: 8px; }
.dps-scopeRow {
	position: relative; display: flex; flex-direction: column; gap: 4px;
	padding: 11px 14px; border: 1px solid var(--dps-border); border-radius: var(--dps-radius);
	background: var(--dps-surface); box-shadow: var(--dps-shadow-card);
	transition: background-color 140ms ease, border-color 140ms ease, box-shadow 140ms ease;
}
.dps-scopeRow::before {
	content: ""; position: absolute; left: 0; top: 11px; bottom: 11px; width: 3px;
	border-radius: 0 3px 3px 0; background: var(--dps-kind-color, var(--dps-brand)); opacity: 0.5;
}
.dps-scopeRow:hover {
	background: var(--dps-surface);
	border-color: var(--dps-brand-line);
	box-shadow: var(--dps-shadow-hover);
}
.dps-scopeRow:hover::before { opacity: 1; }
.dps-scopeRowLive { border-style: dashed; }
.dps-scopeRowOrphan { background: color-mix(in srgb, var(--dps-danger) 2%, var(--dps-surface)); }
.dps-scopeRowOrphan::before { background: var(--dps-danger); }
.dps-orphanGroup { margin-top: 10px; }
.dps-scopeRowLine { display: flex; align-items: center; justify-content: space-between; gap: 10px; min-width: 0; }
.dps-scopeRowTitleLine { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; min-width: 0; }
.dps-scopeRowTitle {
	font-size: 13.5px; font-weight: 620; color: var(--dps-text);
	overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.dps-scopeTitleLink {
	appearance: none; border: none; background: transparent; padding: 0;
	color: var(--dps-text); font: inherit; font-size: 13.5px; font-weight: 620;
	cursor: pointer; display: inline-flex; align-items: center; gap: 5px; min-width: 0; max-width: 100%;
}
.dps-scopeTitleLink:hover { color: var(--dps-brand); }
.dps-scopeTitleLink svg { color: var(--dps-text-3); }
.dps-scopeTitleLink:hover svg { color: var(--dps-brand); }
.dps-scopeBadge {
	display: inline-flex; align-items: center; padding: 0 7px; border-radius: 999px;
	border: 1px solid var(--dps-border); background: var(--dps-surface-2);
	font-size: 10.5px; line-height: 17px; color: var(--dps-text-3); white-space: nowrap;
}
.dps-scopeBadgeLive { color: var(--dps-ok); border-color: color-mix(in srgb, var(--dps-ok) 34%, transparent); background: var(--dps-ok-soft); }
.dps-scopeBadgeWarn { color: var(--dps-warn); border-color: color-mix(in srgb, var(--dps-warn) 34%, transparent); background: var(--dps-warn-soft); }
.dps-scopeRowMeta {
	display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px;
	font-size: 11.5px; color: var(--dps-text-3); min-width: 0;
}
.dps-scopeRowMeta .dps-mono { color: var(--dps-text-3); font-size: 11px; }
.dps-scopePlan {
	padding: 0 7px; border-radius: 5px; border: 1px solid var(--dps-border-subtle);
	background: var(--dps-surface-2); font-size: 11px; line-height: 17px; color: var(--dps-text-2);
	max-width: 100%; overflow-wrap: anywhere;
}
.dps-scopePlanNone { color: var(--dps-text-3); background: transparent; }
.dps-scopeTime { font-size: 11px; color: var(--dps-text-3); }
.dps-scopeRowActions { display: flex; flex-wrap: nowrap; gap: 4px; flex: none; align-items: center; }
.dps-orphanToolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }

.dps-scopePager {
	display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 6px;
	padding-top: 6px;
}
.dps-scopePagerBtn {
	min-width: 28px; height: 28px; padding: 0 7px; border: 1px solid var(--dps-border);
	border-radius: var(--dps-radius-xs); background: var(--dps-surface); color: var(--dps-text-2);
	font: inherit; font-size: 12px; line-height: 20px; cursor: pointer; font-variant-numeric: tabular-nums;
	transition: border-color 140ms ease, color 140ms ease, background-color 140ms ease;
}
.dps-scopePagerBtn:hover:not(:disabled) { border-color: var(--dps-brand-line); color: var(--dps-brand); }
.dps-scopePagerBtnOn { border-color: transparent; background: var(--dps-brand-grad); color: #fff; font-weight: 600; }
.dps-scopePagerBtnOn:hover:not(:disabled) { color: #fff; }
.dps-scopePagerBtn:disabled { opacity: 0.4; cursor: not-allowed; }
.dps-scopePagerGap { padding: 0 2px; color: var(--dps-text-3); }
.dps-scopePagerSize, .dps-scopePagerJump {
	display: inline-flex; align-items: center; gap: 5px; font-size: 12px; color: var(--dps-text-3);
}
.dps-scopePageSize { width: auto; padding: 3px 7px; font-size: 12px; }
.dps-scopeJumpInput { width: 56px; padding: 3px 7px; font-size: 12px; text-align: center; }

/* ============================================================================
 * 7. 浮层：模态框 / 抽屉 / toast
 * ========================================================================== */
/* 弹窗外壳：用原生 dialog 的 top layer，避免 fixed 被宿主祖先的
   transform / overflow / z-index 限制。 */
.dps-dialog {
	position: fixed; inset: 0; margin: auto;
	width: fit-content; height: fit-content;
	max-width: calc(100vw - 20px); max-height: calc(100vh - 20px);
	padding: 0; border: 0; background: transparent; color: var(--dps-text);
	overflow: visible;
}
.dps-dialog::backdrop {
	background: rgba(12, 18, 30, 0.42);
	backdrop-filter: blur(2px);
}
.dps-dialog[open] { animation: dps-fade-in 140ms ease both; }

/* 抽屉（shell.overlay 根级）仍用 fixed 遮罩。 */
.dps-panelBackdrop {
	position: fixed; inset: 0; z-index: 1200; background: rgba(12, 18, 30, 0.42);
	backdrop-filter: blur(2px);
	display: flex; align-items: center; justify-content: center; padding: 20px;
	overscroll-behavior: contain;
}
.dps-modal {
	width: min(680px, calc(100vw - 40px)); max-height: calc(100vh - 40px); display: flex; flex-direction: column;
	background: var(--dps-surface); color: var(--dps-text); border-radius: var(--dps-radius-lg);
	box-shadow: var(--dps-shadow-pop); border: 1px solid var(--dps-border);
	overflow: hidden;
}
.dps-modalPreview { width: min(840px, calc(100vw - 40px)); height: min(680px, calc(100vh - 40px)); }
/* 新增 / 编辑表单弹层：比默认宽一档，高度按内容自适应（超长时 body 内滚动）。 */
.dps-modalWide { width: min(820px, calc(100vw - 40px)); }
.dps-modalSmall { width: min(480px, calc(100vw - 40px)); }
.dps-modalHead {
	display: flex; align-items: flex-start; justify-content: space-between; gap: 12px;
	padding: 15px 18px; border-bottom: 1px solid var(--dps-border-subtle);
	background: linear-gradient(180deg, color-mix(in srgb, var(--dps-brand) 6%, transparent), transparent);
}
.dps-modalTitleWrap { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.dps-modalTitle { margin: 0; font-size: 15.5px; font-weight: 650; color: var(--dps-text); }
.dps-modalSub { margin: 0; font-size: 12px; color: var(--dps-text-3); }
.dps-modalBody { padding: 18px; overflow: auto; min-height: 40px; overscroll-behavior: contain; scrollbar-width: thin; }
.dps-modalFooter {
	display: flex; justify-content: flex-end; gap: 8px; padding: 12px 18px;
	border-top: 1px solid var(--dps-border-subtle); background: var(--dps-surface-2);
}
.dps-closeIcon {
	appearance: none; border: 1px solid transparent; background: transparent; color: var(--dps-text-3); cursor: pointer;
	width: 28px; height: 28px; border-radius: var(--dps-radius-xs);
	display: inline-flex; align-items: center; justify-content: center; flex: none;
	transition: background-color 140ms ease, color 140ms ease;
}
.dps-closeIcon:hover { color: var(--dps-text); background: var(--dps-surface-3); }

.dps-drawerBackdrop {
	position: fixed; inset: 0; z-index: 1200; background: rgba(12, 18, 30, 0.32);
	display: flex; justify-content: flex-end; pointer-events: auto; overscroll-behavior: contain;
}
.dps-drawer {
	width: min(500px, 100vw); height: 100%; display: flex; flex-direction: column;
	background: var(--dps-surface); color: var(--dps-text);
	box-shadow: var(--dps-shadow-pop); border-left: 1px solid var(--dps-border);
}
.dps-drawerHead {
	display: flex; align-items: center; gap: 10px; justify-content: space-between;
	padding: 16px 18px; border-bottom: 1px solid var(--dps-border-subtle);
	background: linear-gradient(180deg, color-mix(in srgb, var(--dps-brand) 7%, transparent), transparent);
}
.dps-drawerTitleWrap { display: flex; align-items: center; gap: 9px; min-width: 0; }
.dps-drawerTitleMark {
	display: inline-flex; align-items: center; justify-content: center; flex: none;
	width: 30px; height: 30px; border-radius: 9px;
	background: var(--dps-brand-soft); color: var(--dps-brand);
}
.dps-drawerTitle { margin: 0; font-size: 15px; font-weight: 650; }
.dps-drawerSub { margin: 1px 0 0; font-size: 11.5px; color: var(--dps-text-3); }
.dps-drawerBody { flex: 1 1 auto; overflow: auto; padding: 16px 18px; display: flex; flex-direction: column; gap: 18px; overscroll-behavior: contain; scrollbar-width: thin; }
.dps-drawerFooter {
	display: flex; flex-direction: column; gap: 7px; padding: 12px 18px;
	border-top: 1px solid var(--dps-border); background: var(--dps-surface-2);
}
.dps-saveBar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: flex-start; }
.dps-saveBar .dps-btnPrimary { margin-left: auto; }
.dps-saveHint { font-size: 11.5px; color: var(--dps-text-3); text-align: left; }
.dps-saveDirty {
	font-size: 11.5px; color: var(--dps-warn); border: 1px solid color-mix(in srgb, var(--dps-warn) 32%, transparent);
	background: var(--dps-warn-soft); border-radius: 999px; padding: 1px 9px; line-height: 18px;
}
.dps-summaryCard {
	display: flex; flex-direction: column; gap: 10px; padding: 13px 14px;
	border: 1px solid var(--dps-brand-line); border-radius: var(--dps-radius);
	background:
		linear-gradient(135deg, color-mix(in srgb, var(--dps-brand) 7%, transparent), transparent 60%),
		var(--dps-surface);
}
.dps-summaryGrid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 14px; }
.dps-summaryItem { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.dps-summaryLabel { font-size: 10.5px; letter-spacing: 0.04em; color: var(--dps-text-3); }
.dps-summaryValue { font-size: 13px; font-weight: 550; color: var(--dps-text); overflow-wrap: anywhere; }
.dps-summaryHint { font-size: 11.5px; line-height: 1.55; color: var(--dps-text-3); }

.dps-toast {
	position: fixed; left: 50%; bottom: 30px; transform: translateX(-50%); z-index: 1300;
	max-width: min(560px, calc(100vw - 32px)); padding: 9px 14px; border-radius: 999px;
	background: var(--dsw-alias-toast-bg, #1e222b); color: var(--dsw-alias-toast-label, #f4f6fa);
	font-size: 12.5px; box-shadow: var(--dps-shadow-pop);
	display: inline-flex; align-items: center; gap: 8px;
	animation: dps-toast-in 200ms ease both;
}
@keyframes dps-toast-in {
	from { opacity: 0; transform: translate(-50%, 8px); }
	to { opacity: 1; transform: translate(-50%, 0); }
}

/* ============================================================================
 * 8. 会话输入框入口
 * ========================================================================== */
.dps-trigger {
	appearance: none; border: 1px solid transparent; background: transparent;
	color: var(--dsw-alias-label-secondary, #4d5563);
	cursor: pointer; display: inline-flex; align-items: center; gap: 5px; padding: 3px 8px;
	border-radius: 999px; font: inherit; font-size: 12.5px; line-height: 20px; flex: none; max-width: 180px;
	transition: background-color 140ms ease, color 140ms ease;
}
.dps-trigger:hover {
	color: var(--dsw-alias-label-primary, currentColor);
	background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.12));
}
.dps-triggerLabel { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dps-triggerDot {
	width: 6px; height: 6px; border-radius: 50%; flex: none;
	background: var(--dps-brand, #4d6bfe);
	box-shadow: 0 0 0 3px color-mix(in srgb, #4d6bfe 16%, transparent);
}

/* ============================================================================
 * 9. 预览
 * ========================================================================== */
.dps-previewMeta { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 4px; }
.dps-previewStat {
	display: inline-flex; align-items: baseline; gap: 5px; padding: 4px 10px;
	border-radius: var(--dps-radius-sm); background: var(--dps-surface-2);
	border: 1px solid var(--dps-border-subtle);
	font-size: 11.5px; color: var(--dps-text-3);
}
.dps-previewStat strong { font-size: 12.5px; font-weight: 650; color: var(--dps-text); font-variant-numeric: tabular-nums; }
.dps-sectionList { display: flex; flex-direction: column; gap: 8px; }
.dps-sectionRow {
	border: 1px solid var(--dps-border); border-radius: var(--dps-radius-sm);
	padding: 10px 12px; background: var(--dps-surface);
}
.dps-sectionRowOff { opacity: 0.55; }
.dps-sectionHead { display: flex; flex-wrap: wrap; gap: 4px 12px; align-items: baseline; font-size: 12.5px; }
.dps-sectionHead > .dps-btn { margin-left: auto; }
.dps-sectionName { font-weight: 600; overflow-wrap: anywhere; }
.dps-sectionMeta { font-size: 11.5px; color: var(--dps-text-3); display: flex; flex-wrap: wrap; gap: 4px 12px; }
.dps-sectionText {
	margin: 8px 0 0; max-height: 400px; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere;
	font-family: var(--dps-font-mono); font-size: 11.5px; line-height: 1.6;
	background: var(--dps-surface-2); border-radius: var(--dps-radius-xs); padding: 10px;
	color: var(--dps-text-2);
}
.dps-code {
	margin: 0; max-height: 46vh; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere;
	font-family: var(--dps-font-mono); font-size: 11.5px; line-height: 1.65;
	background: var(--dps-surface-2); border: 1px solid var(--dps-border-subtle);
	border-radius: var(--dps-radius-sm); padding: 12px; color: var(--dps-text-2);
}

/* ============================================================================
 * 10. 三段定制位编辑器
 * ========================================================================== */
.dps-placement { display: flex; flex-direction: column; gap: 12px; }
.dps-placementIntro { margin: 0; line-height: 1.55; }
.dps-slotCard {
	display: flex; flex-direction: column; gap: 9px; padding: 13px 14px;
	border: 1px solid var(--dps-border); border-radius: var(--dps-radius);
	background: var(--dps-surface);
	transition: border-color 140ms ease;
}
.dps-slotCardMuted { border-color: var(--dps-border-subtle); }
.dps-slotCardMuted .dps-slotTitle { color: var(--dps-text-2); }
.dps-slotCard:hover { border-color: var(--dps-border-strong); }
.dps-slotHead { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.dps-slotTitle { font-size: 13.5px; font-weight: 620; color: var(--dps-text); }
.dps-slotBadge {
	font-family: var(--dps-font-mono); font-size: 10.5px;
	padding: 1px 8px; border-radius: 999px; color: var(--dps-text-3);
	background: var(--dps-surface-2); border: 1px solid var(--dps-border-subtle); white-space: nowrap;
}
.dps-slotHint { margin: 0; font-size: 11.5px; color: var(--dps-text-3); line-height: 1.55; }

/* ============================================================================
 * 11. 设置页容器（插件卡片页仍用）
 * ========================================================================== */
.dps-settings {
	padding: 20px 24px 40px; min-width: 0; min-height: 0; height: 100%;
	box-sizing: border-box; overflow-y: auto;
}
.dps-pageHeader { margin-bottom: 16px; }
.dps-overview {
	display: flex; flex-direction: column; gap: 8px; padding: 12px 14px;
	border: 1px solid var(--dps-border); border-radius: var(--dps-radius);
	background: var(--dps-surface); box-shadow: var(--dps-shadow-card);
}
.dps-overviewStats { display: flex; flex-wrap: wrap; gap: 8px 14px; align-items: center; }
.dps-overviewMeta { display: flex; flex-wrap: wrap; gap: 4px 18px; font-size: 12px; color: var(--dps-text-3); }
.dps-pageTitleLegacy { margin: 0; font-size: 20px; font-weight: 650; color: var(--dps-text); }
.dps-pageSub { margin: 4px 0 0; color: var(--dps-text-2); font-size: 13px; }
.dps-statusBar {
	margin: 12px 0 18px; padding: 10px 12px; border: 1px solid var(--dps-border);
	border-radius: var(--dps-radius); background: var(--dps-surface);
	display: flex; flex-wrap: wrap; gap: 8px 20px; align-items: center; font-size: 12px; color: var(--dps-text-3);
}
.dps-tabs { display: flex; flex-wrap: wrap; gap: 4px; border-bottom: 1px solid var(--dps-border); margin-bottom: 0; }
.dps-tab {
	appearance: none; background: transparent; border: none; border-bottom: 2px solid transparent;
	color: var(--dps-text-3); font: inherit; font-size: 14px; padding: 8px 12px; cursor: pointer; margin-bottom: -1px;
	white-space: nowrap;
}
.dps-tab:hover { color: var(--dps-text); }
.dps-tabActive { color: var(--dps-text); border-bottom-color: var(--dps-brand); font-weight: 550; }

/* ============================================================================
 * 12. 响应式与动效降级
 * ========================================================================== */
@media (max-width: 980px) {
	.dps-management { display: flex; flex-direction: column; height: auto; min-height: 100%; }
	.dps-sidebar {
		position: sticky; top: 0; z-index: 20; flex: none;
		gap: 12px; padding: 12px 14px 10px; border-right: none;
		border-bottom: 1px solid var(--dps-border);
		background: var(--dps-surface);
		box-shadow: 0 8px 20px -18px rgba(16, 24, 40, 0.4);
		overflow: visible;
	}
	.dps-brandMark { width: 32px; height: 32px; border-radius: 10px; }
	.dps-brandTitle { font-size: 14px; }
	.dps-brandSub { display: none; }
	.dps-nav { flex-direction: row; gap: 12px; overflow-x: auto; padding-bottom: 2px; scrollbar-width: none; }
	.dps-nav::-webkit-scrollbar { display: none; }
	.dps-navGroup { flex-direction: row; gap: 4px; align-items: center; }
	.dps-navGroupTitle { display: none; }
	.dps-navItem { width: auto; padding: 6px 10px; font-size: 13px; white-space: nowrap; }
	.dps-navItemActive::before { display: none; }
	.dps-navLabel { max-width: 140px; }
	.dps-sidebarFoot {
		margin-top: 0; flex-direction: row; align-items: center; gap: 10px;
		padding-top: 8px;
	}
	.dps-metricGrid { flex: none; width: auto; display: flex; gap: 6px; }
	.dps-metricMini { flex-direction: row; align-items: baseline; gap: 5px; padding: 3px 8px; }
	.dps-metricMiniValue { font-size: 13px; }
	.dps-metricMiniLabel { font-size: 11px; }
	.dps-dataDir { flex: 1 1 auto; min-width: 0; }
	.dps-main { overflow: visible; padding: 18px 16px 40px; }
	.dps-pageHead {
		position: static; margin: 0 0 16px; padding: 0;
		background: none; box-shadow: none;
	}
	.dps-pageTitle { font-size: 19px; }
	.dps-pageDesc { font-size: 12.5px; }
}
@media (max-width: 640px) {
	.dps-sidebar { padding: 10px 12px 8px; }
	.dps-pageHead { flex-direction: column; gap: 10px; }
	.dps-pageMeta { width: 100%; }
	.dps-fieldRow > .dps-field { flex-basis: 100%; }
	.dps-listItem { flex-direction: column; }
	.dps-listActions { align-self: flex-end; }
	.dps-listItem::before { top: 12px; bottom: auto; height: 18px; }
	.dps-scopeRowLine { align-items: flex-start; }
	.dps-scopeRowActions { flex-wrap: wrap; justify-content: flex-end; }
	.dps-scopePlan { max-width: 100%; }
	.dps-scopePager { justify-content: flex-start; }
	.dps-drawer { width: 100vw; }
	.dps-modalBackdrop { padding: 10px; }
	.dps-modal { max-height: calc(100vh - 20px); }
	.dps-toolbar { padding: 8px 10px; }
	.dps-searchField { max-width: none; flex-basis: 100%; }
	/* 窄屏：分段控件换到标题下一行并占满整行，两个 segment 等分，点击区域更大。 */
	.dps-blockHead { flex-direction: column; align-items: stretch; gap: 6px; }
	.dps-blockHead > .dps-subTitle { align-self: flex-start; }
	.dps-blockHead > .dps-seg { align-self: stretch; }
	.dps-blockHead > .dps-seg > .dps-segBtn { flex: 1 1 0; }
	.dps-summaryGrid { grid-template-columns: 1fr; }
}
@media (prefers-reduced-motion: reduce) {
	.dps-root *, .dps-root *::before, .dps-root *::after {
		animation-duration: 0.01ms !important;
		animation-iteration-count: 1 !important;
		transition-duration: 0.01ms !important;
	}
}
`;
		/** 提取 Node 环境下的 `document`；SSR/非浏览器环境返回 `undefined`。 */
		function activeDocument() {
			return typeof document === "undefined" ? void 0 : document;
		}
		/**
		* 幂等注入样式表；重复调用不会重复插入。
		*
		* @returns 移除本次注入的 disposer；样式标签已存在或非浏览器环境时返回 `undefined`。
		*/
		function injectStyles() {
			const doc = activeDocument();
			if (doc === void 0) return void 0;
			const selector = `style[data-plugin-css="${STYLE_TAG}"]`;
			if (doc.querySelector(selector) !== null) return void 0;
			const style = doc.createElement("style");
			style.dataset.plugin = "dsh-prompt-scope";
			style.dataset.pluginCss = STYLE_TAG;
			style.textContent = CSS;
			doc.head.appendChild(style);
			return () => {
				if (style.parentNode !== null) style.parentNode.removeChild(style);
			};
		}
		// src/client/api.ts
		/**
		* Host 管理接口客户端。
		*
		* 所有数据只通过 `POST /api/prompt-scope {op,args}` 获取：同源请求由浏览器自动携带
		* 会话 cookie，Host 的共享 `/api` 通道负责门禁，这里不添加额外 header。
		* 失败统一归一成 `{ ok: false, code, error }`，UI 只根据 `code` 决定提示文案。
		*
		* @module dsh-prompt-scope/client/api
		*/
		/** 网络层失败的错误码。 */
		const NETWORK_CODE = "network";
		/** 响应体不是合法 JSON 的错误码。 */
		const BAD_RESPONSE_CODE = "bad-response";
		/** `undefined` 表示尚未探测。 */
		let lockSnapshot;
		/** 锁定状态订阅者。 */
		const lockListeners = /* @__PURE__ */ new Set();
		/** 更新锁定状态并通知 UI；未变化时静默。 */
		function setLocked(locked) {
			if (lockSnapshot === locked) return;
			lockSnapshot = locked;
			for (const listener of [...lockListeners]) listener();
		}
		/** 读取当前的只读快照；`undefined` 表示尚未探测。 */
		function getLockSnapshot() {
			return lockSnapshot;
		}
		/** 订阅只读状态变化。 */
		function subscribeLock(listener) {
			lockListeners.add(listener);
			return () => {
				lockListeners.delete(listener);
			};
		}
		/** 把任意 throw 值转成可读文本。 */
		function errorText(error) {
			return error instanceof Error ? error.message : String(error);
		}
		/** 判断响应体是否是 Host 的错误结构。 */
		function asFailure(payload) {
			if (payload === null || typeof payload !== "object") return void 0;
			const body = payload;
			if (body.ok !== false) return void 0;
			return {
				ok: false,
				code: typeof body.code === "string" && body.code !== "" ? body.code : BAD_RESPONSE_CODE,
				error: typeof body.error === "string" ? body.error : ""
			};
		}
		/**
		* 调用一个 Host op。
		*
		* @param op - Host 已注册的 op 名。
		* @param args - op 参数；`undefined` 字段会被 `JSON.stringify` 丢弃，符合"未提供"语义。
		* @returns 成功时 `{ok:true, ...}`；网络、解析、业务错误一律归一成 {@link ApiFailure}。
		*/
		async function postOp(op, args = {}) {
			let response;
			try {
				response = await fetch(API_URL, {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({
						op,
						args
					}),
					credentials: "same-origin"
				});
			} catch (error) {
				return {
					ok: false,
					code: NETWORK_CODE,
					error: errorText(error)
				};
			}
			let payload;
			try {
				payload = await response.json();
			} catch (error) {
				return {
					ok: false,
					code: BAD_RESPONSE_CODE,
					error: errorText(error)
				};
			}
			const failure = asFailure(payload);
			if (failure !== void 0) {
				if (failure.code === "locked") setLocked(true);
				return failure;
			}
			if (payload !== null && typeof payload === "object" && payload.ok === true) return payload;
			return {
				ok: false,
				code: `http-${response.status}`,
				error: `unexpected response (HTTP ${response.status})`
			};
		}
		/** 探针。 */
		async function ping() {
			const result = await postOp("ping");
			if (result.ok && result.locked !== void 0) setLocked(result.locked === true);
			return result;
		}
		/** 设置页概览：数据目录、锁定状态、提示词模式、已知会话与作用域层。 */
		async function overview() {
			const result = await postOp("overview");
			if (result.ok && result.locked !== void 0) setLocked(result.locked === true);
			return result;
		}
		/** 人设档案。 */
		const prompts = {
			list(includeDeleted = false) {
				return postOp("prompt.list", includeDeleted ? { includeDeleted: true } : {});
			},
			get(id) {
				return postOp("prompt.get", { id });
			},
			create(input) {
				return postOp("prompt.create", { ...input });
			},
			update(id, patch) {
				return postOp("prompt.update", {
					id,
					patch
				});
			},
			duplicate(id) {
				return postOp("prompt.duplicate", { id });
			},
			delete(id) {
				return postOp("prompt.delete", { id });
			}
		};
		/** 保存前预览：不写会话层，按当前草稿装配提示词。 */
		function previewPrompt(args) {
			const payload = {};
			if (args.sessionId !== void 0) payload.sessionId = args.sessionId;
			if (args.promptId !== void 0) payload.promptId = args.promptId;
			if (args.append !== void 0) payload.append = args.append;
			if (args.planId !== void 0) payload.planId = args.planId;
			if (args.draftPromptId !== void 0) payload.draftPromptId = args.draftPromptId;
			if (args.scope !== void 0) payload.scope = args.scope;
			if (args.key !== void 0 && args.key !== "") payload.key = args.key;
			if (args.cwd !== void 0) payload.cwd = args.cwd;
			if (args.overrides !== void 0) payload.draft = args.overrides;
			if (args.projectMcp !== void 0) payload.projectMcp = [...args.projectMcp];
			return postOp("preview.prompt", payload);
		}
		/**
		* 指令预览：按当前配置推算会下发的 `AGENTS.md` / `CLAUDE.md` 消息（与提示词预览分开）。
		*
		* @param sessionId - 目标会话。
		* @param disabled - 草稿里的禁用名单（面板未保存的勾选）；缺省用会话生效配置。
		*/
		function previewInstructions(sessionId, disabled, cwd) {
			const payload = {};
			if (sessionId !== void 0) payload.sessionId = sessionId;
			if (cwd !== void 0) payload.cwd = cwd;
			if (disabled !== void 0) payload.disabled = [...disabled];
			return postOp("preview.instructions", payload);
		}
		/** 能力方案。 */
		const plans = {
			list() {
				return postOp("plan.list", {});
			},
			get(id) {
				return postOp("plan.get", { id });
			},
			save(input) {
				return postOp("plan.save", { ...input });
			},
			delete(id) {
				return postOp("plan.delete", { id });
			},
			duplicate(id) {
				return postOp("plan.duplicate", { id });
			}
		};
		/** 作用域层。 */
		const layers = {
			list() {
				return postOp("layer.list", {});
			},
			set(input) {
				return postOp("layer.set", { ...input });
			},
			clear(scope, key) {
				return postOp("layer.clear", {
					scope,
					key
				});
			}
		};
		/** 会话状态与生效配置。 */
		const sessions = {
			state(sessionId) {
				return postOp("session.state", { sessionId });
			},
			set(input) {
				return postOp("session.set", { ...input });
			},
			reset(sessionId) {
				return postOp("session.reset", { sessionId });
			},
			/** 清理已删除会话留下的会话层：软删除进回收站，Host 会重新对账确认无主。 */
			prune(sessionIds) {
				return postOp("session.prune", { sessionIds });
			},
			agents() {
				return postOp("session.agents", {});
			},
			/** 对话开始前的选择（能力方案与人设档案）：绑定到 cwd，Host 在对应 agent 创建时消费一次。 */
			prepare(input) {
				return postOp("session.prepare", { ...input });
			},
			/** 列出尚未被消费的会话前选择。 */
			pending() {
				return postOp("session.pending", {});
			}
		};
		/** 技能来源设置。 */
		const settings = {
			skills() {
				return postOp("settings.get");
			},
			save(input) {
				return postOp("settings.save", { ...input });
			}
		};
		/** 项目 `.mcp.json`：发现与重试（开关状态随 `session.set` 一起保存；管理页开关走 settings.save）。 */
		const projectMcp = {
			/**
			* 按会话 cwd 返回发现结果与连接状态；不执行任何命令。
			*
			* @param planId - 面板里尚未保存的方案（`null`＝继承）：按它预览启动/连接状态，
			*   不写任何层。省略时按已保存的方案。
			*/
			discovery(sessionId, planId) {
				const payload = { sessionId };
				if (planId !== void 0) payload.planId = planId;
				return postOp("mcp.discovery", payload);
			},
			/** 重试连接失败的 server：只按已保存状态重新对账，不改任何配置。 */
			retry(sessionId, names) {
				return postOp("mcp.discovery.retry", {
					sessionId,
					names
				});
			}
		};
		/** 能力目录。 */
		const catalog = {
			/** 技能目录：有会话按会话 cwd 解析；配置页可传 cwd 核查项目级来源，缺省用 Host 的中性根。 */
			skills(sessionId, cwd) {
				const payload = {};
				if (sessionId !== void 0) payload.sessionId = sessionId;
				if (cwd !== void 0) payload.cwd = cwd;
				return postOp("catalog.skills", payload);
			},
			mcp(sessionId, cwd) {
				const payload = {};
				if (sessionId !== void 0) payload.sessionId = sessionId;
				if (cwd !== void 0) payload.cwd = cwd;
				return postOp("catalog.mcp", payload);
			},
			/**
			* 插件工具来源：按已安装插件包归属，带工具说明与全局排除态。
			*
			* 始终是全集（全局 + 所有 DSH 预设 + 存活 Agent）：核心工具注册在 Agent 预设层，
			* 只按全局注册表建表会让它们归属不到插件；会话面板再按 `catalog.mcp` 的会话视图
			* 标出本会话拿不到的小组。
			*/
			pluginTools() {
				return postOp("catalog.plugin-tools");
			},
			/** AGENTS.md 等指令文件清单（与 AGENTS.md 的"会话 agent 列表"无关）。 */
			instructionFiles(sessionId, cwd, disabled) {
				const payload = {};
				if (sessionId !== void 0) payload.sessionId = sessionId;
				if (cwd !== void 0) payload.cwd = cwd;
				if (disabled !== void 0) payload.disabled = [...disabled];
				return postOp("catalog.agents", payload);
			}
		};
		/** Skills 市场 / 技能库：来源列表走 settings（`skillMarkets`），这里负责浏览与安装。 */
		const market = {
			/** 已安装的技能（含来源记录）。 */
			installed() {
				return postOp("market.installed", {});
			},
			/** 浏览一个来源的目录；`query` 为空时返回默认目录（skills.sh 为榜单页）。 */
			catalog(input) {
				const payload = { sourceId: input.sourceId };
				if (input.query !== void 0 && input.query !== "") payload.query = input.query;
				if (input.page !== void 0) payload.page = input.page;
				if (input.pageSize !== void 0) payload.pageSize = input.pageSize;
				if (input.refresh === true) payload.refresh = true;
				return postOp("market.catalog", payload);
			},
			/** 读取一个条目的预览详情：SKILL.md 原文与文件清单（不安装）。 */
			detail(input) {
				return postOp("market.detail", {
					sourceId: input.sourceId,
					skillId: input.skillId
				});
			},
			/** 安装一个市场条目；同名技能已存在时需要 `overwrite: true` 覆盖。 */
			install(input) {
				const payload = {
					sourceId: input.sourceId,
					skillId: input.skillId
				};
				if (input.overwrite === true) payload.overwrite = true;
				return postOp("market.install", payload);
			},
			/** 卸载一个由本插件安装的技能。 */
			uninstall(name) {
				return postOp("market.uninstall", { name });
			}
		};
		/** 回收站。 */
		const trash = {
			list() {
				return postOp("trash.list", {});
			},
			restore(ref) {
				return postOp("trash.restore", { ref });
			},
			/** 永久删除一条（不可恢复）。 */
			delete(ref) {
				return postOp("trash.delete", { ref });
			},
			clear() {
				return postOp("trash.clear", {});
			}
		};
		// src/client/plan-selection.ts
		/** 由能力方案推导技能编辑模式与勾选态。 */
		function skillDraftOf(plan, skills) {
			const enabled = plan?.skills.enabled ?? [];
			const disabled = new Set(plan?.skills.disabled ?? []);
			const skillMode = plan?.skills.mode ?? (enabled.length > 0 ? "only" : "all");
			const enabledSet = new Set(enabled);
			const skillPicked = {};
			for (const skill of skills) skillPicked[skill.name] = skillMode === "only" ? enabledSet.has(skill.name) && !disabled.has(skill.name) : !disabled.has(skill.name);
			return {
				skillMode,
				skillPicked
			};
		}
		/** 原样复制技能名单，供目录不可用时写回。 */
		function cloneSkills(source) {
			return {
				mode: source.mode,
				enabled: [...source.enabled],
				disabled: [...source.disabled]
			};
		}
		/**
		* 由草稿与技能目录组装保存用的技能名单。
		*
		* `all`：名单为空，目录内未勾选的技能写入 `disabled`；
		* `only`：勾选项写入 `enabled`，`disabled` 只保留目录外既有停用项。
		* 技能目录为空（例如加载失败）时原样保留原名单，避免编辑保存把配置清空。
		*/
		function skillSelectionOf(draft, skills) {
			if (skills.length === 0) return cloneSkills(draft.rawSkills);
			const visible = new Set(skills.map((skill) => skill.name));
			const disabled = new Set(draft.rawSkills.disabled.filter((name) => !visible.has(name)));
			if (draft.skillMode === "only") return {
				mode: "only",
				enabled: skills.filter((skill) => draft.skillPicked[skill.name] === true).map((skill) => skill.name),
				disabled: [...disabled]
			};
			for (const skill of skills) if (draft.skillPicked[skill.name] === false) disabled.add(skill.name);
			return {
				mode: "all",
				enabled: [],
				disabled: [...disabled]
			};
		}
		/**
		* 来源表里查不到 rank 时的排序位（排在所有已知来源之后）。
		*
		* 这只是排序哨兵，不是真实 rank：来源由宿主技能注册表给出，第三方插件可以注册
		* 任意标签（如其它插件自定义的 `example-plugin`），本插件的来源表不可能穷举，界面也不应把它当数字展示。
		*/
		const UNKNOWN_SOURCE_RANK = Number.MAX_SAFE_INTEGER;
		/** 来源在排序中的位置：已知来源取 rank，未知与空来源排最后。 */
		function rankOf(source, ranks) {
			if (source === "") return UNKNOWN_SOURCE_RANK;
			return ranks.get(source) ?? UNKNOWN_SOURCE_RANK;
		}
		/**
		* 按来源把技能分组。
		*
		* @param skills - 技能目录（Host 已按名字排序，组内顺序保持不变）。
		* @param sources - Host 返回的来源表（rank + note）；可缺省。
		* @param t - 本地化函数；传入后按当前语言求值 Host 的文案引用。
		* @returns 分组列表，组顺序按 rank 升序，未知来源按标签名排在最后。
		*/
		function groupSkills(skills, sources = [], t) {
			const ranks = /* @__PURE__ */ new Map();
			const hints = /* @__PURE__ */ new Map();
			for (const source of sources) {
				if (!ranks.has(source.source)) ranks.set(source.source, source.rank);
				if (hints.has(source.source)) continue;
				const note = t === void 0 ? source.note : localizeText(t, source.note);
				if (typeof note === "string" && note.trim() !== "") hints.set(source.source, note);
			}
			const buckets = /* @__PURE__ */ new Map();
			for (const skill of skills) {
				const source = typeof skill.source === "string" ? skill.source : "";
				const bucket = buckets.get(source);
				if (bucket === void 0) buckets.set(source, [skill]);
				else bucket.push(skill);
			}
			return [...buckets.entries()].map(([source, items]) => {
				const hint = hints.get(source);
				const rank = ranks.get(source);
				return {
					source,
					...rank === void 0 ? {} : { rank },
					...hint === void 0 ? {} : { hint },
					skills: items
				};
			}).sort((left, right) => {
				const byRank = rankOf(left.source, ranks) - rankOf(right.source, ranks);
				if (byRank !== 0) return byRank;
				if (left.source === "") return 1;
				if (right.source === "") return -1;
				return left.source.localeCompare(right.source);
			});
		}
		// src/plugin-tools.ts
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
		const PLUGIN_TOOL_SERVER_PREFIX = "plugin:";
		/**
		* 由组名派生伪 server 名。
		*
		* @param group - 工具名首段（如 `mcp_connector`）。
		* @returns 伪 server 名（如 `plugin:mcp_connector`）。
		*/
		function pluginToolServer(group) {
			return `${PLUGIN_TOOL_SERVER_PREFIX}${group}`;
		}
		// src/client/plugin-groups.ts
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
		/** 伪 server 对应的工具小组名：优先用服务端给的 `group`，退回从名字去掉前缀。 */
		function pluginGroupOf(server) {
			if (server.group !== void 0 && server.group !== "") return server.group;
			return server.name.startsWith("plugin:") ? server.name.slice(7) : server.name;
		}
		/** 由来源表里的一个小组合成伪 server（当前视图不提供该小组时用于展示）。 */
		function synthesizeServer(group) {
			return {
				name: pluginToolServer(group.group),
				kind: "plugin",
				group: group.group,
				tools: group.tools.map((tool) => ({
					name: tool.name,
					publicName: tool.name
				}))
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
		function groupPluginServers(servers, sources = [], options = {}) {
			const byGroup = /* @__PURE__ */ new Map();
			for (const server of servers) {
				if (server.kind !== "plugin") continue;
				byGroup.set(pluginGroupOf(server), server);
			}
			const groups = [];
			const claimed = /* @__PURE__ */ new Set();
			for (const source of sources) {
				const bucket = [];
				for (const info of source.groups) {
					if (claimed.has(info.group)) continue;
					if (options.hideExcluded === true && info.excluded) continue;
					claimed.add(info.group);
					const descriptions = new Map(info.tools.map((tool) => [tool.name, tool.description]));
					const server = byGroup.get(info.group);
					if (server === void 0) {
						bucket.push({
							server: synthesizeServer(info),
							inView: false,
							tools: info.tools
						});
						continue;
					}
					bucket.push({
						server,
						inView: true,
						tools: server.tools.map((tool) => ({
							name: tool.name,
							description: descriptions.get(tool.name) ?? ""
						}))
					});
				}
				if (bucket.length > 0) groups.push({
					key: source.key,
					source,
					groups: bucket
				});
			}
			for (const server of servers) {
				if (server.kind !== "plugin") continue;
				const group = pluginGroupOf(server);
				if (claimed.has(group)) continue;
				claimed.add(group);
				groups.push({
					key: server.name,
					groups: [{
						server,
						inView: true,
						tools: server.tools.map((tool) => ({
							name: tool.name,
							description: ""
						}))
					}]
				});
			}
			return groups;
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
		function pluginHeadState(group, checkedOf, options = {}) {
			const pickable = options.dimMissing === true ? group.groups.filter((entry) => entry.inView) : group.groups;
			const enabled = pickable.filter((entry) => checkedOf(entry.server)).length;
			return {
				pickable: pickable.length,
				enabled,
				checked: pickable.length > 0 && enabled === pickable.length,
				indeterminate: enabled > 0 && enabled < pickable.length,
				disabled: pickable.length === 0
			};
		}
		/** 来源徽章：插件 / DSH 内建（醒目警示色）/ 运行时注册。 */
		function sourceBadge(item, t) {
			if (item.plugin === void 0) return {
				label: t("pluginTools.runtime"),
				tone: "default"
			};
			return item.plugin.origin === "dsh" ? {
				label: t("pluginTools.fromDsh"),
				tone: "warn"
			} : {
				label: t("pluginTools.fromPlugin"),
				tone: "brand"
			};
		}
		/** 来源标题：插件用包名，运行时注册用小组名。 */
		function sourceTitle(item) {
			return item.plugin?.packageName ?? item.groups[0]?.group ?? item.key;
		}
		/** 统计来源下的工具数。 */
		function toolCountOf(item) {
			return item.groups.reduce((total, group) => total + group.tools.length, 0);
		}
		/** 统计分组列表的口径：插件数（归属到包）、工具组数、工具数与未归属到包的工具组数。 */
		function pluginTotals(groups) {
			let plugins = 0;
			let groupCount = 0;
			let toolCount = 0;
			let unattributed = 0;
			for (const group of groups) {
				if (group.source?.plugin !== void 0) plugins += 1;
				groupCount += group.groups.length;
				for (const entry of group.groups) toolCount += entry.server.tools.length;
				if (group.source?.plugin === void 0) unattributed += group.groups.length;
			}
			return {
				plugins,
				groupCount,
				toolCount,
				unattributed
			};
		}
		/** 同一口径的来源表统计（「插件工具」页直接用来源表，不经过分组）。 */
		function sourceTotals(items) {
			let plugins = 0;
			let groupCount = 0;
			let toolCount = 0;
			let unattributed = 0;
			for (const item of items) {
				if (item.plugin !== void 0) plugins += 1;
				groupCount += item.groups.length;
				toolCount += toolCountOf(item);
				if (item.plugin === void 0) unattributed += item.groups.length;
			}
			return {
				plugins,
				groupCount,
				toolCount,
				unattributed
			};
		}
		// src/client/components/shared.tsx
		/**
		* 组件共用的基础件：异步加载 hook、API 结果归一化、按钮/表单/模态框等原生元素封装。
		*
		* 全部基于原生 HTML 元素 + 内联 className（样式集中在 `styles.ts`），不依赖宿主
		* `dsh-client-ui-primitives`，避免 baseline 之外的模块依赖。
		*
		* @module dsh-prompt-scope/client/components/shared
		*/
		/**
		* 图标路径表：统一 16×16 线性风格，由 {@link Icon} 以 currentColor 描边。
		*
		* 全部内联，不引入图标库——client bundle 只允许 baseline 的 React 模块。
		*/
		const ICONS = {
			search: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("circle", {
				cx: "7",
				cy: "7",
				r: "4.1"
			}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M10.1 10.1 13.5 13.5" })] }),
			plus: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M8 3v10M3 8h10" }),
			refresh: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M13 8a5 5 0 1 1-1.5-3.55" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M12.8 2.4v3.2H9.6" })] }),
			import: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M8 2.5v7.5M4.8 7 8 10.2 11.2 7" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M3 12.5h10" })] }),
			export: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M8 10.5V3M4.8 6.2 8 3l3.2 3.2" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M3 12.5h10" })] }),
			edit: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M10.4 2.6a1.4 1.4 0 0 1 2 2L5 12H2.8v-2.2l7.6-7.2Z" }),
			copy: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("rect", {
				x: "5.5",
				y: "5.5",
				width: "8",
				height: "8",
				rx: "1.4"
			}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M10.5 5.5v-1a1.5 1.5 0 0 0-1.5-1.5H4a1.5 1.5 0 0 0-1.5 1.5v5A1.5 1.5 0 0 0 4 11h1" })] }),
			trash: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M2.8 4.5h10.4M6.2 4.5V3h3.6v1.5M4 4.5l.7 8.2h6.6l.7-8.2" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M6.6 7v3.2M9.4 7v3.2" })] }),
			restore: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M3 8a5 5 0 1 0 1.5-3.55" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M3.2 2.4v3.2h3.2" })] }),
			preview: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M1.8 8S4.2 3.8 8 3.8 14.2 8 14.2 8 11.8 12.2 8 12.2 1.8 8 1.8 8Z" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("circle", {
				cx: "8",
				cy: "8",
				r: "1.9"
			})] }),
			close: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "m4.2 4.2 7.6 7.6M11.8 4.2l-7.6 7.6" }),
			chevron: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "m5.5 6.2 2.5 2.6 2.5-2.6" }),
			check: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "m3.2 8.4 3 3 6.4-6.6" }),
			alert: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M8 2.2 14.4 13H1.6L8 2.2Z" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M8 6.2v3.2M8 11.4v.01" })] }),
			info: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("circle", {
				cx: "8",
				cy: "8",
				r: "5.8"
			}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M8 7.4v3.2M8 5.3v.01" })] }),
			external: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M9.5 2.8h3.7v3.7M13.2 2.8 7.4 8.6M12 9.6v2.9a1.2 1.2 0 0 1-1.2 1.2H3.5a1.2 1.2 0 0 1-1.2-1.2V4.9a1.2 1.2 0 0 1 1.2-1.2h2.9" }),
			prompt: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M3 2.6h7.2A1.8 1.8 0 0 1 12 4.4v9H4.4A1.4 1.4 0 0 1 3 12V2.6Z" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M5.2 5.4h4.4M5.2 8h4.4M5.2 10.6h2.6" })] }),
			plan: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M8 1.8 14 5 8 8.2 2 5l6-3.2Z" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M2 8.2 8 11.4l6-3.2M2 11.2 8 14.4l6-3.2" })] }),
			scope: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)("circle", {
					cx: "8",
					cy: "8",
					r: "5.6"
				}),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)("circle", {
					cx: "8",
					cy: "8",
					r: "2.2"
				}),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M8 1v1.6M8 13.4V15M1 8h1.6M13.4 8H15" })
			] }),
			instruction: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M3.4 2.4h6.2l3 3v8.2H3.4V2.4Z" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M9.4 2.6v3.2h3.2M5.4 8.6h5M5.4 11h3.2" })] }),
			skill: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(react_jsx_runtime.Fragment, { children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M8 2.2 9.7 5.6l3.7.5-2.7 2.6.7 3.7L8 10.7l-3.4 1.7.7-3.7L2.6 6.1l3.7-.5L8 2.2Z" }) }),
			mcp: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)("rect", {
					x: "2.4",
					y: "2.4",
					width: "4.4",
					height: "4.4",
					rx: "1"
				}),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)("rect", {
					x: "9.2",
					y: "2.4",
					width: "4.4",
					height: "4.4",
					rx: "1"
				}),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)("rect", {
					x: "2.4",
					y: "9.2",
					width: "4.4",
					height: "4.4",
					rx: "1"
				}),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)("rect", {
					x: "9.2",
					y: "9.2",
					width: "4.4",
					height: "4.4",
					rx: "1"
				})
			] }),
			archive: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("rect", {
				x: "2.2",
				y: "3",
				width: "11.6",
				height: "3.2",
				rx: "0.9"
			}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M3.2 6.2v6.6h9.6V6.2M6.4 8.6h3.2" })] }),
			folder: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M2.2 4.2a1.2 1.2 0 0 1 1.2-1.2h2.6l1.2 1.4h4.6a1.2 1.2 0 0 1 1.2 1.2v5.8a1.2 1.2 0 0 1-1.2 1.2H3.4a1.2 1.2 0 0 1-1.2-1.2V4.2Z" }),
			sparkle: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M8 1.6 9.4 6.6 14.4 8 9.4 9.4 8 14.4 6.6 9.4 1.6 8l5-1.4L8 1.6Z" })
		};
		/** 线性图标：颜色跟随 currentColor，尺寸默认 16。 */
		function Icon(props) {
			const size = props.size ?? 16;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("svg", {
				width: size,
				height: size,
				viewBox: "0 0 16 16",
				fill: "none",
				stroke: "currentColor",
				strokeWidth: "1.35",
				strokeLinecap: "round",
				strokeLinejoin: "round",
				"aria-hidden": "true",
				className: props.className === void 0 ? "dps-ico" : `dps-ico ${props.className}`,
				children: ICONS[props.name]
			});
		}
		/**
		* 按依赖重新执行一次异步加载。
		*
		* @param loader - 产生数据的异步函数（调用方用 `useCallback` 固定，deps 由本 hook 驱动）。
		* @param deps - 触发重新加载的依赖列表。
		*/
		function useAsync(loader, deps) {
			const [state, setState] = (0, react.useState)({
				data: void 0,
				error: void 0,
				loading: true
			});
			const [revision, setRevision] = (0, react.useState)(0);
			(0, react.useEffect)(() => {
				let alive = true;
				setState((previous) => ({
					data: previous.data,
					error: void 0,
					loading: true
				}));
				loader().then((data) => {
					if (alive) setState({
						data,
						error: void 0,
						loading: false
					});
				}, (error) => {
					if (alive) setState({
						data: void 0,
						error: errorText(error),
						loading: false
					});
				});
				return () => {
					alive = false;
				};
			}, [...deps, revision]);
			const reload = (0, react.useCallback)(() => setRevision((value) => value + 1), []);
			return {
				...state,
				reload
			};
		}
		/** 判断明显的绝对路径（前端预检；最终以 Host 校验为准）。 */
		function isAbsolutePath(value) {
			return value.startsWith("/") || /^[A-Za-z]:[\\/]/u.test(value) || value.startsWith("\\\\");
		}
		/** 调用 op 并在失败时回调；成功返回展开的响应，失败返回 `undefined`。 */
		async function callApi(work, onFailure) {
			let result;
			try {
				result = await work;
			} catch (error) {
				onFailure({
					ok: false,
					code: "network",
					error: errorText(error)
				});
				return;
			}
			if (result.ok) return result;
			onFailure(result);
		}
		/** 把 API 失败码翻成用户可读文案；已知码用本地文案，其余附 Host 原文。 */
		function failureText(failure, t) {
			switch (failure.code) {
				case "network": return t("error.network");
				case "locked": return t("error.locked");
				case "bad-request": return failure.error === "" ? t("error.badRequest") : `${t("error.badRequest")} ${failure.error}`;
				case "not-found": return t("error.notFound");
				case "bad-response": return t("error.badResponse");
				case "internal": return failure.error === "" ? t("error.internal") : `${t("error.internal")} ${failure.error}`;
				case "conflict": return t("error.conflict");
				case "not-active": return t("error.notActive");
				case "not-bound": return t("error.notBound");
				case "unknown-op": return t("error.unknownOp");
				default: return failure.error !== "" ? failure.error : t("error.unknown");
			}
		}
		/** 格式化 ISO 时间；非法值原样返回。 */
		function formatTime(iso, t) {
			if (iso === void 0 || iso === "") return t("unknown");
			const date = new Date(iso);
			if (Number.isNaN(date.getTime())) return iso;
			return date.toLocaleString();
		}
		/** 提交前从输入框文本提取标签：逗号/空白分隔，去重去空。提示词与能力方案共用。 */
		function parseTags(text) {
			const seen = /* @__PURE__ */ new Set();
			for (const piece of text.split(/[,，\s]+/)) {
				const tag = piece.trim();
				if (tag !== "") seen.add(tag);
			}
			return [...seen];
		}
		/** 把标签数组还原成输入框文本。 */
		function tagsToText(tags) {
			return tags.join(", ");
		}
		/**
		* 列表搜索的匹配口径：多字段换行拼接后做不区分大小写的子串匹配。
		*
		* 人设档案与能力方案共用，避免两页的搜索行为（大小写、空关键字）各写一套。
		*
		* @param keyword - 搜索框原文；空串视为全部命中。
		* @param fields - 参与匹配的字段（名称、描述、标签…）。
		*/
		function matchesKeyword(keyword, ...fields) {
			const needle = keyword.trim().toLowerCase();
			if (needle === "") return true;
			return fields.join("\n").toLowerCase().includes(needle);
		}
		/** 复制文本到剪贴板；不支持时抛错由调用方提示。 */
		async function copyText(text) {
			if (typeof navigator !== "undefined" && navigator.clipboard !== void 0) {
				await navigator.clipboard.writeText(text);
				return;
			}
			throw new Error("clipboard unavailable");
		}
		/** 触发浏览器下载一个 JSON 文件。 */
		function downloadJson(filename, value) {
			const blob = new Blob([JSON.stringify(value, null, 2)], { type: "application/json" });
			const url = URL.createObjectURL(blob);
			const anchor = document.createElement("a");
			anchor.href = url;
			anchor.download = filename;
			anchor.click();
			URL.revokeObjectURL(url);
		}
		/** 读取用户选择的 JSON 文件。 */
		async function readJsonFile(file) {
			return JSON.parse(await file.text());
		}
		/** 轻量 toast：显示一条消息并在数秒后自动消失。 */
		function useToast() {
			const [message, setMessage] = (0, react.useState)(void 0);
			(0, react.useEffect)(() => {
				if (message === void 0) return;
				const timer = setTimeout(() => setMessage(void 0), 4e3);
				return () => clearTimeout(timer);
			}, [message]);
			return [message, (0, react.useCallback)((next) => setMessage(next), [])];
		}
		/** 只读状态探测：多个组件共享同一次 ping，结果写入 api 模块级快照。 */
		let lockProbe;
		/** 触发一次探测（已有快照或正在探测时跳过）。 */
		function ensureLockProbed() {
			if (getLockSnapshot() !== void 0 || lockProbe !== void 0) return;
			lockProbe = ping().then(() => {
				lockProbe = void 0;
			}, () => {
				lockProbe = void 0;
			});
		}
		/**
		* 组件内读取 Host 的只读（locked）状态。
		*
		* @returns `true` 表示 Host 处于 locked 模式，所有写按钮应禁用。
		*/
		function useLocked() {
			const [locked, setLocked] = (0, react.useState)(() => getLockSnapshot() === true);
			(0, react.useEffect)(() => {
				const sync = () => setLocked(getLockSnapshot() === true);
				sync();
				ensureLockProbed();
				return subscribeLock(sync);
			}, []);
			return locked;
		}
		/** 按钮。 */
		function Button(props) {
			const classes = ["dps-btn"];
			if (props.variant === "primary") classes.push("dps-btnPrimary");
			if (props.variant === "danger") classes.push("dps-btnDanger");
			if (props.variant === "ghost") classes.push("dps-btnGhost");
			if (props.size === "small") classes.push("dps-btnSmall");
			if (props.size === "tiny") classes.push("dps-btnTiny");
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
				type: props.type ?? "button",
				className: classes.join(" "),
				onClick: props.onClick,
				disabled: props.disabled === true,
				title: props.title,
				children: props.children
			});
		}
		/** 纯图标按钮：必须提供可读标签（title 同时作为提示与无障碍名）。 */
		function IconButton(props) {
			const classes = ["dps-iconBtn"];
			if (props.danger === true) classes.push("dps-iconBtnDanger");
			if (props.active === true) classes.push("dps-iconBtnActive");
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
				type: "button",
				className: classes.join(" "),
				title: props.label,
				"aria-label": props.label,
				disabled: props.disabled === true,
				onClick: props.onClick,
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
					name: props.icon,
					size: props.size ?? 16
				})
			});
		}
		/** 状态徽章；`tone` 决定语义配色。 */
		function Badge(props) {
			const tone = props.tone ?? "default";
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
				className: `dps-badge${tone === "ok" ? " dps-badgeOn" : tone === "warn" ? " dps-badgeWarn" : tone === "danger" ? " dps-badgeDanger" : tone === "brand" ? " dps-badgeBrand" : ""}`,
				title: props.title,
				children: props.children
			});
		}
		/** 工具栏：搜索、计数与页面级操作放在同一个亮色条里。 */
		function Toolbar(props) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: "dps-toolbar",
				children: props.children
			});
		}
		/** 计数胶囊。 */
		function CountChip(props) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
				className: "dps-countChip",
				title: props.title,
				children: props.children
			});
		}
		/** 带放大镜与清除按钮的搜索框。 */
		function SearchField(props) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: "dps-searchField",
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: "dps-searchIcon",
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
							name: "search",
							size: 14
						})
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
						type: "search",
						className: "dps-searchInput",
						value: props.value,
						placeholder: props.placeholder,
						"aria-label": props.label ?? props.placeholder,
						onChange: (event) => props.onChange(event.target.value)
					}),
					props.value === "" ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
						type: "button",
						className: "dps-searchClear",
						"aria-label": props.clearLabel ?? "clear",
						title: props.clearLabel ?? "clear",
						onClick: () => props.onChange(""),
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
							name: "close",
							size: 11
						})
					})
				]
			});
		}
		/** 轻量 toast 渲染：居中浮层，读屏会播报。 */
		function Toast(props) {
			if (props.message === void 0) return null;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: "dps-toast",
				role: "status",
				"aria-live": "polite",
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
					name: "check",
					size: 14
				}), props.message]
			});
		}
		/**
		* 附加信息浮层：触发按钮固定在原位，展开内容以 fixed 浮层覆盖在页面上。
		*
		* 不用原生 `<details>` 的原因：它会把下方内容整体推开，会话抽屉 / 长列表里
		* 一次展开就造成明显跳动。浮层不改变文档流高度，点击外部、按 Esc、滚动或
		* 改变窗口尺寸时自动收起；面板自身超长时内部滚动。
		*
		* @param props.label - 触发按钮文案（同时作为浮层无障碍名）。
		* @param props.title - 浮层标题，缺省用 label。
		* @param props.wide - 需要展示表格等宽内容时放宽面板。
		* @param props.children - 浮层内容。
		*/
		function Disclosure(props) {
			const [open, setOpen] = (0, react.useState)(false);
			const [position, setPosition] = (0, react.useState)(void 0);
			const container = (0, react.useRef)(null);
			const button = (0, react.useRef)(null);
			const panel = (0, react.useRef)(null);
			/**
			* 按触发按钮的视口位置重算浮层坐标：下方放得下就向下，否则向上；左右夹在视口内。
			*
			* 滚动时只重新定位、不收起：点击底部按钮往往伴随一次自动滚动，
			* 若把滚动当作收起信号，浮层会在打开瞬间被自己的定位滚动关掉。
			*/
			const place = (0, react.useCallback)(() => {
				const trigger = button.current;
				const layer = panel.current;
				if (trigger === null || layer === null) return;
				const triggerRect = trigger.getBoundingClientRect();
				const layerRect = layer.getBoundingClientRect();
				const gap = 6;
				const margin = 8;
				if (triggerRect.bottom < 0 || triggerRect.top > window.innerHeight) {
					setOpen(false);
					return;
				}
				const below = window.innerHeight - triggerRect.bottom;
				const top = Math.min(Math.max(margin, below >= layerRect.height + gap + margin ? triggerRect.bottom + gap : triggerRect.top - layerRect.height - gap), Math.max(margin, window.innerHeight - layerRect.height - margin));
				const left = Math.min(Math.max(margin, triggerRect.left), Math.max(margin, window.innerWidth - layerRect.width - margin));
				setPosition({
					left,
					top
				});
			}, []);
			(0, react.useLayoutEffect)(() => {
				if (!open) {
					setPosition(void 0);
					return;
				}
				place();
			}, [open, place]);
			(0, react.useEffect)(() => {
				if (!open) return;
				const onPointerDown = (event) => {
					if (container.current !== null && !container.current.contains(event.target)) setOpen(false);
				};
				const onKeyDown = (event) => {
					if (event.key !== "Escape") return;
					event.preventDefault();
					event.stopImmediatePropagation();
					setOpen(false);
				};
				const onScroll = () => place();
				const onResize = () => place();
				document.addEventListener("mousedown", onPointerDown);
				document.addEventListener("keydown", onKeyDown, true);
				window.addEventListener("scroll", onScroll, true);
				window.addEventListener("resize", onResize);
				return () => {
					document.removeEventListener("mousedown", onPointerDown);
					document.removeEventListener("keydown", onKeyDown, true);
					window.removeEventListener("scroll", onScroll, true);
					window.removeEventListener("resize", onResize);
				};
			}, [open, place]);
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
				className: "dps-disclosure",
				ref: container,
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
					ref: button,
					type: "button",
					className: props.badge === true ? "dps-disclosureBtn dps-disclosureBtnBadge" : "dps-disclosureBtn",
					"aria-expanded": open,
					"aria-haspopup": "dialog",
					title: props.label,
					onClick: () => setOpen(!open),
					children: [
						props.icon === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
							name: props.icon,
							size: 12
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: props.label }),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
							name: "chevron",
							size: 11,
							className: open ? "dps-chevronOpen" : void 0
						})
					]
				}), open ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					ref: panel,
					className: props.wide === true ? "dps-disclosurePanel dps-disclosureWide" : "dps-disclosurePanel",
					style: position === void 0 ? { visibility: "hidden" } : position,
					role: "dialog",
					"aria-label": props.title ?? props.label,
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: "dps-disclosureTitle",
						children: props.title ?? props.label
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: "dps-disclosureBody",
						children: props.children
					})]
				}) : null]
			});
		}
		/**
		* 区块的展开/收起按钮：`▸ 展开` / `▾ 收起`（`all` 时换成「全部」文案）。
		*
		* 两个预览弹窗里的几处折叠共用，箭头方向与文案只此一份，避免各处写法漂移。
		*/
		function ExpandButton(props) {
			const label = props.all ? props.open ? props.t("preview.collapseAll") : props.t("preview.expandAll") : props.open ? props.t("preview.collapse") : props.t("preview.expand");
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Button, {
				size: props.size ?? "small",
				onClick: props.onToggle,
				title: props.title,
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
					name: "chevron",
					size: 12,
					className: props.open ? "dps-chevronOpen" : void 0
				}), label]
			});
		}
		/** 单行文本输入。 */
		function TextInput(props) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
				type: props.type ?? "text",
				className: props.className === void 0 ? "dps-input" : `dps-input ${props.className}`,
				value: props.value,
				placeholder: props.placeholder,
				disabled: props.disabled === true,
				onChange: (event) => props.onChange(event.target.value)
			});
		}
		/** 多行文本输入。 */
		function TextArea(props) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("textarea", {
				className: "dps-textarea",
				value: props.value,
				rows: props.rows ?? 6,
				placeholder: props.placeholder,
				disabled: props.disabled === true,
				onChange: (event) => props.onChange(event.target.value)
			});
		}
		/** 下拉选择。 */
		function Select(props) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("select", {
				className: "dps-select",
				value: props.value,
				title: props.title,
				disabled: props.disabled === true,
				onChange: (event) => props.onChange(event.target.value),
				children: props.children
			});
		}
		/** 带标签与提示的表单行。 */
		function Field(props) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: "dps-field",
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: "dps-label",
						children: props.label
					}),
					props.children,
					props.hint === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: "dps-hint",
						children: props.hint
					})
				]
			});
		}
		/** 复选框行。 */
		function Checkbox(props) {
			const input = (0, react.useRef)(null);
			(0, react.useEffect)(() => {
				if (input.current !== null) input.current.indeterminate = props.indeterminate === true;
			}, [props.indeterminate]);
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
				className: "dps-check",
				title: props.title,
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
					ref: input,
					type: "checkbox",
					checked: props.checked,
					disabled: props.disabled === true,
					onChange: (event) => props.onChange(event.target.checked)
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					className: "dps-checkName",
					children: props.label
				})]
			});
		}
		/** 各管理页签共用的内容容器，统一主题变量与纵向间距。 */
		function TabPage(props) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: "dps-root dps-stack dps-tabPage",
				children: props.children
			});
		}
		/** 简单加载提示。 */
		function Loading(props) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: "dps-empty",
				role: "status",
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					className: "dps-emptyIcon",
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
						name: "refresh",
						size: 18,
						className: "dps-spin"
					})
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					className: "dps-emptyTitle",
					children: props.t("loading")
				})]
			});
		}
		/** 错误提示。 */
		function ErrorNotice(props) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: "dps-error",
				role: "alert",
				children: props.message
			});
		}
		/** 空状态；`children` 放主行动按钮，避免空页面只能看到说明。 */
		function EmptyState(props) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: "dps-empty",
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: "dps-emptyIcon",
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
							name: props.icon ?? "sparkle",
							size: 19
						})
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: "dps-emptyTitle",
						children: props.title
					}),
					props.hint === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: "dps-emptyHint",
						children: props.hint
					}),
					props.children === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: "dps-emptyActions",
						children: props.children
					})
				]
			});
		}
		/**
		* 模态框外壳：固定定位覆盖层 + 居中面板，Esc 关闭。
		*
		* 说明：用 React 组件树内的 fixed 容器而非 portal——bundle 只允许 baseline 的
		* `react` / `react/jsx-runtime`，不能引入 `react-dom`。
		*/
		function Modal(props) {
			const { open, onClose } = props;
			const dialog = (0, react.useRef)(null);
			(0, react.useEffect)(() => {
				const element = dialog.current;
				if (!open || element === null) return;
				if (!element.open) try {
					element.showModal();
				} catch {
					element.setAttribute("open", "");
				}
				return () => {
					if (element.open) element.close();
				};
			}, [open]);
			if (!open) return null;
			const panelClass = props.className === void 0 ? "dps-modal" : `dps-modal ${props.className}`;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("dialog", {
				ref: dialog,
				className: "dps-dialog",
				"aria-label": props.title,
				onCancel: (event) => {
					event.preventDefault();
					onClose();
				},
				onMouseDown: (event) => {
					if (event.target === event.currentTarget) onClose();
				},
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: panelClass,
					role: "dialog",
					"aria-modal": "true",
					"aria-label": props.title,
					children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "dps-modalHead",
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "dps-modalTitleWrap",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h3", {
									className: "dps-modalTitle",
									children: props.title
								}), props.subtitle === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
									className: "dps-modalSub",
									children: props.subtitle
								})]
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
								type: "button",
								className: "dps-closeIcon",
								"aria-label": props.title,
								onClick: onClose,
								children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
									name: "close",
									size: 14
								})
							})]
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: "dps-modalBody",
							children: props.children
						}),
						props.footer === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: "dps-modalFooter",
							children: props.footer
						})
					]
				})
			});
		}
		/** 二次确认对话框。 */
		function ConfirmDialog(props) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Modal, {
				open: props.open,
				title: props.title,
				onClose: props.onCancel,
				footer: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
					onClick: props.onCancel,
					disabled: props.busy === true,
					children: props.cancelLabel
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
					variant: props.danger === true ? "danger" : "primary",
					onClick: props.onConfirm,
					disabled: props.busy === true,
					children: props.busy === true ? "…" : props.confirmLabel
				})] }),
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
					style: { margin: 0 },
					children: props.message
				})
			});
		}
		// src/client/components/ServerCards.tsx
		/**
		* 停用 DSH 内建插件工具的确认弹窗（会话面板与能力方案共用）。
		*
		* 与「插件工具」页的排除确认同一套提示：DSH 自带工具被停用后对应功能会直接不可用，
		* 插件级与组级都必须先说明后果。
		*/
		function DshDisableConfirm(props) {
			const { t, pending } = props;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ConfirmDialog, {
				open: pending !== void 0,
				title: t("pluginTools.dshDisableTitle"),
				message: pending === void 0 ? "" : pending.group === void 0 ? t("pluginTools.dshDisableMessage", {
					name: pending.name,
					count: pending.count
				}) : t("pluginTools.dshDisableGroupMessage", {
					name: pending.name,
					group: pending.group,
					count: pending.count
				}),
				confirmLabel: t("pluginTools.dshDisableConfirm"),
				cancelLabel: t("cancel"),
				danger: true,
				onCancel: props.onCancel,
				onConfirm: props.onConfirm
			});
		}
		/** 工具清单（浮层内容）：名称 + 说明。「插件工具」页与会话面板共用，只读。 */
		function PluginToolList(props) {
			const { tools, t } = props;
			if (tools.length === 0) return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: "dps-hint",
				children: t("pluginTools.noTools")
			});
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: "dps-popoverStack",
				children: tools.map((tool) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: "dps-popoverStack",
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: "dps-tag dps-tagAccent dps-mono",
						children: tool.name
					}), tool.description === "" ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: "dps-faint dps-skillPath",
						children: tool.description
					})]
				}, tool.name))
			});
		}
		/** 组头勾选 + 工具勾选网格（MCP server 卡用）。 */
		function ToolBlock(props) {
			const { t, server } = props;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Checkbox, {
				checked: props.checked,
				disabled: props.disabled === true,
				label: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
					className: "dps-checkInline",
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: props.excluded === true ? "dps-label dps-mono dps-excluded" : "dps-label dps-mono",
						title: server.name,
						children: server.name
					}), props.badge]
				}),
				onChange: props.onToggle
			}), server.tools.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: "dps-faint",
				children: t("plan.noTools")
			}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: "dps-checkGrid",
				children: server.tools.map((tool) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Checkbox, {
					checked: props.checkedTool(tool),
					disabled: props.disabled === true || !props.checked,
					label: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: "dps-mono",
						children: tool.name
					}),
					onChange: (checked) => props.onToggleTool(tool, checked)
				}, tool.name))
			})] });
		}
		/** 一张 MCP server 卡（真实 server 用）。 */
		function McpServerCard(props) {
			const { t, server } = props;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: "dps-card",
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					className: "dps-cardBody dps-stack",
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ToolBlock, {
						t,
						server,
						checked: props.checked,
						checkedTool: props.checkedTool,
						disabled: props.disabled,
						excluded: props.excludeMode === true && !props.checked,
						badge: server.kind === "plugin" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Badge, {
							tone: "brand",
							children: t("mcp.pluginTools")
						}) : null,
						onToggle: props.onToggle,
						onToggleTool: props.onToggleTool
					})
				})
			});
		}
		/**
		* 一个工具小组：与「插件工具」页的 GroupRow 同一套版式——组勾选 + 组名 + 「N个」浮层入口。
		*
		* 插件工具**按组启停**：勾选只到组这一层，工具清单在 `Disclosure` 浮层里只读展示
		* （技能来源页、插件工具页同一做法），不向下撑开卡片，一行能并排多个小组。
		*/
		function PluginGroupBlock(props) {
			const { t, server } = props;
			const locked = props.disabled === true || props.missing === true;
			const excluded = props.excludeMode === true && !props.checked && props.missing !== true;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: "dps-toolGroup",
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: "dps-toolGroupHead",
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Checkbox, {
						checked: props.missing === true ? false : props.checked,
						disabled: locked,
						label: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
							className: "dps-checkInline",
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: excluded ? "dps-mono dps-toolGroupName dps-excluded" : "dps-mono dps-toolGroupName",
								title: pluginGroupOf(server),
								children: pluginGroupOf(server)
							}), props.missing === true ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Badge, {
								title: t("session.pluginMissingHint"),
								children: t("session.pluginMissing")
							}) : null]
						}),
						onChange: props.onToggle
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Disclosure, {
						badge: true,
						label: t("pluginTools.toolCount", { count: props.tools.length }),
						title: t("pluginTools.toolsTitle", { count: props.tools.length }),
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(PluginToolList, {
							tools: props.tools,
							t
						})
					})]
				})
			});
		}
		/** 插件级组头：三态复选框（未全选 → 补齐全选，已全选 → 全部取消）+ 包名 + 来源徽章 + 计数。 */
		function PluginSourceHead(props) {
			const { t, source, group } = props;
			const total = group.groups.length;
			const state = pluginHeadState(group, props.checkedOf, { dimMissing: props.dimMissing });
			const toolCount = group.groups.reduce((sum, entry) => sum + entry.server.tools.length, 0);
			const badge = sourceBadge(source, t);
			const title = sourceTitle(source);
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Checkbox, {
				checked: state.checked,
				indeterminate: state.indeterminate,
				disabled: props.disabled === true || state.disabled,
				title: t("session.pluginToggle", { name: title }),
				label: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
					className: "dps-checkInline",
					children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: "dps-label dps-mono",
							title,
							children: title
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Badge, {
							tone: badge.tone,
							children: badge.label
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Badge, { children: t("pluginTools.groupCount", { count: total }) }),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Badge, { children: t("pluginTools.toolCount", { count: toolCount }) })
					]
				}),
				onChange: props.onToggle
			});
		}
		/**
		* 一个插件来源一张卡。
		*
		* 归属表可用时卡头是插件级三态复选框；未归属的小组（来源表不可用或查不到）没有卡头，
		* 卡内同样是一行紧凑的折叠小组，版式与 MCP server 卡一致。
		*/
		function PluginSourceCard(props) {
			const { t, group } = props;
			const source = group.source;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: "dps-card",
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: "dps-cardBody dps-stack",
					children: [source === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(PluginSourceHead, {
						t,
						source,
						group,
						checkedOf: props.checkedOf,
						disabled: props.disabled,
						dimMissing: props.dimMissing,
						onToggle: (checked) => props.onToggleSource(group, checked)
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: "dps-toolGroups",
						children: group.groups.map((entry) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)(PluginGroupBlock, {
							t,
							server: entry.server,
							tools: entry.tools,
							checked: props.checkedOf(entry.server),
							onToggle: (checked) => props.onToggleServer(entry.server, checked),
							excludeMode: props.excludeMode,
							disabled: props.disabled,
							missing: props.dimMissing === true && !entry.inView
						}, entry.server.name))
					})]
				})
			});
		}
		/** 插件工具卡列表：按插件来源分组，组内小组按组启停、工具清单只读。 */
		function PluginSourceCards(props) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(react_jsx_runtime.Fragment, { children: props.groups.map((group) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)(PluginSourceCard, {
				t: props.t,
				group,
				checkedOf: props.checkedOf,
				onToggleServer: props.onToggleServer,
				onToggleSource: props.onToggleSource,
				excludeMode: props.excludeMode,
				disabled: props.disabled,
				dimMissing: props.dimMissing
			}, group.key)) });
		}
		// src/client/components/SkillGroups.tsx
		/** 统计一组里已勾选的数量。 */
		function countChecked(group, checkedOf) {
			let count = 0;
			for (const skill of group.skills) if (checkedOf(skill.name)) count += 1;
			return count;
		}
		/** 分组技能勾选区。 */
		function SkillGroups(props) {
			const { t, groups, checkedOf } = props;
			if (groups.length === 0) return props.empty;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: "dps-skillGroups",
				children: groups.map((group) => {
					const checked = countChecked(group, checkedOf);
					const total = group.skills.length;
					const label = group.source === "" ? t("skills.groupUnknown") : group.source;
					return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "dps-skillGroup",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "dps-skillGroupHead",
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Checkbox, {
								checked: checked === total,
								indeterminate: checked > 0 && checked < total,
								disabled: props.disabled === true,
								title: t("skills.groupToggle", { source: label }),
								label: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
									className: "dps-skillGroupTitle",
									children: [
										group.rank === void 0 ? group.source === "" ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Badge, { children: t("sources.rankUnknown") }) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Badge, {
											tone: "brand",
											children: t("sources.rank", { rank: group.rank })
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: "dps-mono",
											children: label
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Badge, { children: t("skills.groupCount", { count: total }) })
									]
								}),
								onChange: (next) => props.onToggleGroup(group, next)
							}), props.showHints === true ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: "dps-skillGroupHint",
								children: group.hint ?? t("skills.groupUnknownHint", { source: label })
							}) : null]
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: "dps-skillGroupBody",
							children: group.skills.map((skill) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Checkbox, {
								checked: checkedOf(skill.name),
								disabled: props.disabled === true,
								label: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: props.excludeMode === true && !checkedOf(skill.name) ? "dps-mono dps-excluded" : "dps-mono",
									children: skill.name
								}),
								onChange: (next) => props.onToggle(skill.name, next)
							}, skill.name))
						})]
					}, `group:${group.source}`);
				})
			});
		}
		// src/client/components/PlanEditor.tsx
		/**
		* 能力方案管理（设置页「能力方案」页签）。
		*
		* 一套能力方案 = 技能名单 + MCP server/工具名单（需求 FR-4）；人设档案改为直接
		* 绑定在作用域层，不再属于能力方案。技能、真实 MCP server 与插件工具组各自二选一：
		* `all` 全部启用（取消勾选即写入停用名单）或
		* `only` 只启用勾选项；MCP 另有工具勾选。保存只发 `plan.save`，不在本地拼装生效结果。
		*
		* @module dsh-prompt-scope/client/components/PlanEditor
		*/
		/** 由能力方案与 MCP 目录推导真实 server 勾选态（`disabled` 恒优先，`only` 模式看名单）。 */
		function serverChecksOf(plan, servers) {
			const mcp = plan?.mcp;
			const checks = {};
			for (const server of servers) {
				if (server.kind === "plugin") continue;
				checks[server.name] = mcp === void 0 ? true : !mcp.disabled.includes(server.name) && (mcp.mode === "all" || mcp.servers.includes(server.name));
			}
			return checks;
		}
		/** 由能力方案与 MCP 目录推导插件工具组勾选态（按组名）。 */
		function pluginChecksOf(plan, servers) {
			const pluginTools = plan?.pluginTools;
			const checks = {};
			for (const server of servers) {
				if (server.kind !== "plugin") continue;
				const group = pluginGroupOf(server);
				checks[group] = pluginTools === void 0 ? true : !pluginTools.disabled.includes(group) && (pluginTools.mode === "all" || pluginTools.groups.includes(group));
			}
			return checks;
		}
		/** 由能力方案与 MCP 目录推导工具勾选态（只处理真实 server）。 */
		function toolChecksOf(plan, servers) {
			const checks = {};
			for (const server of servers) {
				if (server.kind === "plugin") continue;
				const disabled = new Set(plan?.mcp.disabledTools[server.name] ?? []);
				const perTool = {};
				for (const tool of server.tools) perTool[tool.name] = !disabled.has(tool.name);
				checks[server.name] = perTool;
			}
			return checks;
		}
		/** 新建能力方案的空白草稿。 */
		function emptyDraft$1() {
			return {
				name: "",
				description: "",
				tagsText: "",
				skillMode: "all",
				skillPicked: {},
				rawSkills: {
					mode: "all",
					enabled: [],
					disabled: []
				},
				mcpMode: "all",
				serverChecks: {},
				toolChecks: {},
				pluginMode: "all",
				pluginChecks: {},
				rawMcp: {
					mode: "all",
					servers: [],
					disabled: [],
					disabledTools: {}
				},
				rawPluginTools: {
					mode: "all",
					groups: [],
					disabled: [],
					disabledTools: {}
				}
			};
		}
		/** 打开已有能力方案的编辑草稿。 */
		function draftOf$3(plan, skills, servers) {
			return {
				id: plan.id,
				name: plan.name,
				description: plan.description,
				tagsText: tagsToText(plan.tags ?? []),
				...skillDraftOf(plan, skills),
				rawSkills: cloneSkills(plan.skills),
				mcpMode: plan.mcp.mode,
				serverChecks: serverChecksOf(plan, servers),
				toolChecks: toolChecksOf(plan, servers),
				pluginMode: plan.pluginTools.mode,
				pluginChecks: pluginChecksOf(plan, servers),
				rawMcp: cloneMcp(plan.mcp),
				rawPluginTools: clonePluginTools(plan.pluginTools)
			};
		}
		/** 原样回写真实 MCP 配置：目录不可用时保留已有配置，避免误清空。 */
		function cloneMcp(source) {
			return {
				mode: source.mode,
				servers: [...source.servers],
				disabled: [...source.disabled],
				disabledTools: { ...source.disabledTools }
			};
		}
		/** 原样回写插件工具组配置。 */
		function clonePluginTools(source) {
			return {
				mode: source.mode,
				groups: [...source.groups],
				disabled: [...source.disabled],
				disabledTools: { ...source.disabledTools }
			};
		}
		/** 草稿的公共保存字段（除 MCP 名单外）。 */
		function planInputBase(draft, skills) {
			return {
				...draft.id === void 0 ? {} : { id: draft.id },
				name: draft.name.trim(),
				description: draft.description,
				tags: parseTags(draft.tagsText),
				skills
			};
		}
		/** 从草稿计算 `plan.save` 的入参。 */
		function saveInputOf(draft, skills, servers) {
			const skillsSelection = skillSelectionOf(draft, skills);
			const realServers = servers.filter((server) => server.kind !== "plugin");
			const pluginServers = servers.filter((server) => server.kind === "plugin");
			const disabledTools = {};
			for (const server of realServers) {
				const hidden = server.tools.filter((tool) => draft.toolChecks[server.name]?.[tool.name] === false).map((tool) => tool.name);
				if (hidden.length > 0) disabledTools[server.name] = hidden;
			}
			for (const [serverName, tools] of Object.entries(draft.rawMcp.disabledTools)) if (!realServers.some((server) => server.name === serverName)) disabledTools[serverName] = tools;
			const mcp = realServers.length === 0 ? cloneMcp(draft.rawMcp) : mcpOf(draft, realServers, disabledTools);
			const pluginTools = pluginServers.length === 0 ? clonePluginTools(draft.rawPluginTools) : pluginToolsOf(draft, pluginServers);
			return {
				...planInputBase(draft, skillsSelection),
				mcp,
				pluginTools
			};
		}
		/**
		* 组装真实 MCP 选择。
		*
		* `all` 模式下列表恒为空，未勾选的 server 写入 `disabled`；
		* `only` 模式走名单，目录外已禁用的 server 保留。
		*/
		function mcpOf(draft, servers, disabledTools) {
			if (draft.mcpMode === "only") return {
				mode: "only",
				servers: servers.filter((server) => draft.serverChecks[server.name] !== false).map((server) => server.name),
				disabled: draft.rawMcp.disabled.filter((name) => !servers.some((server) => server.name === name)),
				disabledTools
			};
			const known = new Set(servers.map((server) => server.name));
			for (const name of draft.rawMcp.servers) known.add(name);
			for (const name of draft.rawMcp.disabled) known.add(name);
			const disabled = new Set(draft.rawMcp.disabled.filter((name) => !servers.some((server) => server.name === name)));
			for (const name of known) if (draft.serverChecks[name] === false) disabled.add(name);
			return {
				mode: "all",
				servers: [],
				disabled: [...disabled],
				disabledTools
			};
		}
		/** 组装插件工具组选择。 */
		function pluginToolsOf(draft, servers) {
			const groups = servers.map((server) => pluginGroupOf(server));
			if (draft.pluginMode === "only") return {
				mode: "only",
				groups: groups.filter((group) => draft.pluginChecks[group] !== false),
				disabled: draft.rawPluginTools.disabled.filter((group) => !groups.includes(group)),
				disabledTools: { ...draft.rawPluginTools.disabledTools }
			};
			const known = new Set(groups);
			for (const group of draft.rawPluginTools.groups) known.add(group);
			for (const group of draft.rawPluginTools.disabled) known.add(group);
			const disabled = new Set(draft.rawPluginTools.disabled.filter((group) => !groups.includes(group)));
			for (const group of known) if (draft.pluginChecks[group] === false) disabled.add(group);
			return {
				mode: "all",
				groups: [],
				disabled: [...disabled],
				disabledTools: { ...draft.rawPluginTools.disabledTools }
			};
		}
		/** 组全选/取消：把组内技能的勾选态统一设为 `checked`。 */
		function pickGroup(current, group, checked) {
			const next = { ...current };
			for (const skill of group.skills) next[skill.name] = checked;
			return next;
		}
		/** 能力方案页签。 */
		function PlanEditor(props) {
			const { t } = props;
			const locked = useLocked();
			const [draft, setDraft] = (0, react.useState)(null);
			const [search, setSearch] = (0, react.useState)("");
			const [saving, setSaving] = (0, react.useState)(false);
			const [actionError, setActionError] = (0, react.useState)(void 0);
			const [confirm, setConfirm] = (0, react.useState)(void 0);
			const [busy, setBusy] = (0, react.useState)(false);
			const [toast, showToast] = useToast();
			/** 关闭编辑弹层；保存中不允许关闭。 */
			const closeDraft = () => {
				if (saving) return;
				setDraft(null);
			};
			/** 打开新建草稿：工具栏与空状态共用一个入口。 */
			const startCreate = () => {
				setActionError(void 0);
				setDraft(emptyDraft$1());
			};
			const load = (0, react.useCallback)(async () => {
				const [planResult, skillResult, mcpResult, pluginResult] = await Promise.all([
					plans.list(),
					catalog.skills(),
					catalog.mcp(),
					catalog.pluginTools()
				]);
				if (!planResult.ok) throw new Error(failureText(planResult, t));
				return {
					plans: planResult.items,
					skills: skillResult.ok ? skillResult.items : [],
					sources: skillResult.ok ? skillResult.sources ?? [] : [],
					servers: mcpResult.ok ? mcpResult.servers : [],
					pluginSources: pluginResult.ok ? pluginResult.items : [],
					...skillResult.ok ? {} : { skillsError: failureText(skillResult, t) },
					...mcpResult.ok ? {} : { mcpError: failureText(mcpResult, t) }
				};
			}, [t]);
			const state = useAsync(load, [load]);
			const data = state.data;
			const pluginGroups = (0, react.useMemo)(() => groupPluginServers(data?.servers ?? [], data?.pluginSources ?? []), [data?.servers, data?.pluginSources]);
			const pluginTotal = (0, react.useMemo)(() => pluginTotals(pluginGroups), [pluginGroups]);
			const mcpServers = (0, react.useMemo)(() => (data?.servers ?? []).filter((server) => server.kind !== "plugin"), [data?.servers]);
			/** 草稿与保存用的 server 清单：真实 MCP server + 全部插件小组（含只在预设层出现的小组）。 */
			const servers = (0, react.useMemo)(() => [...mcpServers, ...pluginGroups.flatMap((group) => group.groups.map((entry) => entry.server))], [mcpServers, pluginGroups]);
			/** 伪 server → 所属插件来源：判断停用的是不是 DSH 内建插件。 */
			const pluginSourceOf = (0, react.useMemo)(() => {
				const map = /* @__PURE__ */ new Map();
				for (const group of pluginGroups) for (const entry of group.groups) map.set(entry.server.name, group);
				return map;
			}, [pluginGroups]);
			/** 待确认的 DSH 内建停用：插件级或组级，确认后才写草稿。 */
			const [pendingDisable, setPendingDisable] = (0, react.useState)(void 0);
			/** 待确认的「仅启用勾选」切换：技能 / MCP / 插件工具组共用。 */
			const [pendingModeOnly, setPendingModeOnly] = (0, react.useState)(void 0);
			/** 确认切换到 only 后写入草稿；取消时不调用，草稿保持原样。 */
			const applyModeOnly = (kind) => {
				setDraft((current) => {
					if (current === null) return current;
					if (kind === "skill") return {
						...current,
						skillMode: "only"
					};
					if (kind === "mcp") return {
						...current,
						mcpMode: "only"
					};
					return {
						...current,
						pluginMode: "only"
					};
				});
			};
			/** 勾选/取消一个插件工具小组；停用 DSH 内建的小组先确认。 */
			const requestPluginGroupToggle = (server, checked) => {
				if (draft === null) return;
				const group = pluginGroupOf(server);
				const apply = () => setDraft({
					...draft,
					pluginChecks: {
						...draft.pluginChecks,
						[group]: checked
					}
				});
				const source = pluginSourceOf.get(server.name)?.source;
				if (!checked && source !== void 0 && source.plugin?.origin === "dsh") {
					setPendingDisable({
						name: sourceTitle(source),
						group,
						count: server.tools.length,
						apply
					});
					return;
				}
				apply();
			};
			/** 勾选/取消整个插件；停用 DSH 内建插件先确认。 */
			const requestPluginSourceToggle = (group, checked) => {
				if (draft === null) return;
				const apply = () => setDraft({
					...draft,
					pluginChecks: {
						...draft.pluginChecks,
						...Object.fromEntries(group.groups.map((entry) => [pluginGroupOf(entry.server), checked]))
					}
				});
				if (!checked && group.source !== void 0 && group.source.plugin?.origin === "dsh") {
					setPendingDisable({
						name: sourceTitle(group.source),
						count: group.groups.reduce((sum, entry) => sum + entry.server.tools.length, 0),
						apply
					});
					return;
				}
				apply();
			};
			const skillGroups = (0, react.useMemo)(() => groupSkills(data?.skills ?? [], data?.sources ?? [], t), [
				data?.skills,
				data?.sources,
				t
			]);
			/** 保存草稿（新建或更新）。 */
			const saveDraft = async () => {
				if (draft === null) return;
				if (draft.name.trim() === "") {
					setActionError(t("plan.nameRequired"));
					return;
				}
				const skills = data?.skills ?? [];
				setSaving(true);
				setActionError(void 0);
				const result = await callApi(plans.save(saveInputOf(draft, skills, servers)), (failure) => setActionError(failureText(failure, t)));
				setSaving(false);
				if (result === void 0) return;
				setDraft(null);
				state.reload();
				showToast(t("save"));
			};
			/** 复制能力方案。 */
			const duplicatePlan = async (id) => {
				if (await callApi(plans.duplicate(id), (failure) => setActionError(failureText(failure, t))) === void 0) return;
				state.reload();
				showToast(t("plan.duplicated"));
			};
			/** 删除能力方案（进回收站）。 */
			const deletePlan = async (id) => {
				setBusy(true);
				const result = await callApi(plans.delete(id), (failure) => setActionError(failureText(failure, t)));
				setBusy(false);
				setConfirm(void 0);
				if (result === void 0) return;
				state.reload();
				showToast(t("deleted"));
			};
			const items = data?.plans ?? [];
			const filtered = (0, react.useMemo)(() => items.filter((plan) => matchesKeyword(search, plan.name, plan.description, ...plan.tags ?? [])), [items, search]);
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(TabPage, { children: [
				/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Toolbar, { children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(SearchField, {
						value: search,
						onChange: setSearch,
						placeholder: t("search.placeholder"),
						clearLabel: t("search.clear")
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(CountChip, { children: t("plan.count", { count: search === "" ? items.length : filtered.length }) }),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: "dps-grow" }),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Button, {
						variant: "primary",
						disabled: locked,
						title: locked ? t("session.locked") : void 0,
						onClick: startCreate,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
							name: "plus",
							size: 14
						}), t("plan.new")]
					})
				] }),
				locked ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					className: "dps-notice dps-noticeWarn",
					children: t("session.locked")
				}) : null,
				actionError === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ErrorNotice, { message: actionError }),
				state.error === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(ErrorNotice, { message: t("plan.loadFailed", { error: state.error }) }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
					onClick: state.reload,
					children: t("retry")
				})] }),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Modal, {
					open: draft !== null,
					title: draft === null ? "" : draft.id === void 0 ? t("plan.createTitle") : t("plan.editTitle"),
					subtitle: `${t("plan.skills")} · ${t("plan.mcp")}`,
					className: "dps-modalWide",
					onClose: closeDraft,
					footer: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
						onClick: closeDraft,
						disabled: saving,
						children: t("cancel")
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
						variant: "primary",
						onClick: () => void saveDraft(),
						disabled: saving || locked,
						children: saving ? t("saving") : t("save")
					})] }),
					children: draft === null ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "dps-stack",
						children: [
							actionError === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ErrorNotice, { message: actionError }),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Field, {
								label: t("plan.name"),
								children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(TextInput, {
									value: draft.name,
									onChange: (name) => setDraft({
										...draft,
										name
									})
								})
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Field, {
								label: t("plan.description"),
								children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(TextArea, {
									value: draft.description,
									onChange: (description) => setDraft({
										...draft,
										description
									}),
									rows: 2
								})
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Field, {
								label: t("plan.tags"),
								children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(TextInput, {
									value: draft.tagsText,
									onChange: (tagsText) => setDraft({
										...draft,
										tagsText
									})
								})
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "dps-subsection",
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("h4", {
										className: "dps-subTitle",
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: "dps-sectionIcon",
											children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
												name: "skill",
												size: 14
											})
										}), t("plan.skills")]
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
										className: "dps-hint",
										children: t("plan.skillsHint")
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Field, {
										label: t("plan.skillMode"),
										hint: t("plan.skillModeHint"),
										children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Select, {
											value: draft.skillMode,
											onChange: (next) => {
												if (next !== "only") {
													setDraft({
														...draft,
														skillMode: "all"
													});
													return;
												}
												const checkedCount = (data?.skills ?? []).filter((skill) => draft.skillPicked[skill.name] === true).length;
												setPendingModeOnly({
													item: t("plan.skills"),
													empty: (data?.skills ?? []).length > 0 && checkedCount === 0,
													apply: () => applyModeOnly("skill")
												});
											},
											children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
												value: "all",
												children: t("plan.skillModeAll")
											}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
												value: "only",
												children: t("plan.skillModeOnly")
											})]
										})
									}),
									data?.skillsError === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ErrorNotice, { message: data.skillsError }),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)(SkillGroups, {
										t,
										groups: skillGroups,
										checkedOf: (name) => draft.skillPicked[name] === true,
										onToggle: (name, checked) => setDraft({
											...draft,
											skillPicked: {
												...draft.skillPicked,
												[name]: checked
											}
										}),
										onToggleGroup: (group, checked) => setDraft({
											...draft,
											skillPicked: pickGroup(draft.skillPicked, group, checked)
										}),
										excludeMode: draft.skillMode === "all",
										showHints: true,
										empty: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
											className: "dps-muted",
											children: t("empty")
										})
									})
								]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "dps-subsection",
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("h4", {
										className: "dps-subTitle",
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: "dps-sectionIcon",
											children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
												name: "mcp",
												size: 14
											})
										}), t("plan.mcp")]
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
										className: "dps-hint",
										children: t("plan.mcpHint")
									}),
									data?.mcpError === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ErrorNotice, { message: data.mcpError }),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Field, {
										label: t("plan.mcpMode"),
										hint: t("plan.mcpModeHint"),
										children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Select, {
											value: draft.mcpMode,
											onChange: (next) => {
												if (next !== "only") {
													setDraft({
														...draft,
														mcpMode: "all"
													});
													return;
												}
												const checkedCount = mcpServers.filter((server) => draft.serverChecks[server.name] !== false).length;
												setPendingModeOnly({
													item: t("plan.mcp"),
													empty: mcpServers.length > 0 && checkedCount === 0,
													apply: () => applyModeOnly("mcp")
												});
											},
											children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
												value: "all",
												children: t("plan.mcpModeAll")
											}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
												value: "only",
												children: t("plan.mcpModeOnly")
											})]
										})
									}),
									mcpServers.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
										className: "dps-muted",
										children: t("plan.mcpEmpty")
									}) : null,
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
										className: "dps-stack",
										children: mcpServers.map((server) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)(McpServerCard, {
											t,
											server,
											checked: draft.serverChecks[server.name] !== false,
											excludeMode: draft.mcpMode === "all",
											checkedTool: (tool) => draft.toolChecks[server.name]?.[tool.name] !== false,
											onToggle: (checked) => setDraft({
												...draft,
												serverChecks: {
													...draft.serverChecks,
													[server.name]: checked
												}
											}),
											onToggleTool: (tool, checked) => setDraft({
												...draft,
												toolChecks: {
													...draft.toolChecks,
													[server.name]: {
														...draft.toolChecks[server.name] ?? {},
														[tool.name]: checked
													}
												}
											})
										}, server.name))
									})
								]
							}),
							pluginGroups.length === 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "dps-subsection",
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("h4", {
										className: "dps-subTitle",
										children: [
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
												className: "dps-sectionIcon",
												children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
													name: "sparkle",
													size: 14
												})
											}),
											t("tab.tools"),
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
												className: "dps-sectionCount",
												children: t("pluginTools.summary", {
													plugins: pluginTotal.plugins,
													groups: pluginTotal.groupCount,
													tools: pluginTotal.toolCount
												})
											})
										]
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
										className: "dps-hint",
										children: t("plan.pluginToolsHint")
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Field, {
										label: t("plan.pluginToolsMode"),
										hint: t("plan.pluginToolsModeHint"),
										children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Select, {
											value: draft.pluginMode,
											onChange: (next) => {
												if (next !== "only") {
													setDraft({
														...draft,
														pluginMode: "all"
													});
													return;
												}
												const pluginServers = pluginGroups.flatMap((group) => group.groups.map((entry) => entry.server));
												const checkedCount = pluginServers.filter((server) => draft.pluginChecks[pluginGroupOf(server)] !== false).length;
												setPendingModeOnly({
													item: t("tab.tools"),
													empty: pluginServers.length > 0 && checkedCount === 0,
													apply: () => applyModeOnly("plugin")
												});
											},
											children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
												value: "all",
												children: t("plan.pluginToolsModeAll")
											}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
												value: "only",
												children: t("plan.pluginToolsModeOnly")
											})]
										})
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
										className: "dps-stack",
										children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(PluginSourceCards, {
											t,
											groups: pluginGroups,
											checkedOf: (server) => draft.pluginChecks[pluginGroupOf(server)] !== false,
											excludeMode: draft.pluginMode === "all",
											onToggleServer: requestPluginGroupToggle,
											onToggleSource: requestPluginSourceToggle
										})
									})
								]
							})
						]
					})
				}),
				state.loading ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Loading, { t }) : null,
				!state.loading && filtered.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(EmptyState, {
					icon: "plan",
					title: search === "" ? t("plan.empty") : t("search.empty", { keyword: search }),
					hint: search === "" ? t("plan.emptyHint") : void 0,
					children: search === "" ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Button, {
						variant: "primary",
						disabled: locked,
						onClick: startCreate,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
							name: "plus",
							size: 14
						}), t("plan.new")]
					}) : null
				}) : null,
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)("ul", {
					className: "dps-list",
					children: filtered.map((plan) => {
						const tags = plan.tags ?? [];
						const skillCount = (plan.skills.mode ?? (plan.skills.enabled.length > 0 ? "only" : "all")) === "only" ? t("plan.skillModeOnly") + ": " + String(plan.skills.enabled.length) : t("plan.skillModeAll");
						const disabledServerCount = plan.mcp.disabled.length;
						const mcpCount = plan.mcp.mode === "only" ? t("plan.skillModeOnly") + ": " + String(plan.mcp.servers.length) : disabledServerCount > 0 ? t("plan.mcpDisabled", { count: disabledServerCount }) : t("stateDefault");
						return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("li", {
							className: "dps-listItem dps-kindPlan",
							title: plan.id,
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "dps-listMain",
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: "dps-listHeader",
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: "dps-listName",
											children: plan.name
										}), tags.length === 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: "dps-tags",
											children: tags.map((tag) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
												className: "dps-tag",
												children: tag
											}, tag))
										})]
									}),
									plan.description === "" ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: "dps-listDesc",
										children: plan.description
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
										className: "dps-listMeta",
										children: [
											/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", { children: [
												t("plan.skills"),
												": ",
												skillCount
											] }),
											/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", { children: [
												t("plan.mcp"),
												": ",
												mcpCount
											] }),
											/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", { children: [
												t("updatedAt"),
												" ",
												formatTime(plan.updatedAt, t)
											] })
										]
									})
								]
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "dps-listActions",
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Button, {
										size: "small",
										onClick: () => {
											setActionError(void 0);
											setDraft(draftOf$3(plan, data?.skills ?? [], servers));
										},
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
											name: "edit",
											size: 13
										}), t("edit")]
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)(IconButton, {
										icon: "copy",
										label: t("duplicate"),
										disabled: locked,
										onClick: () => void duplicatePlan(plan.id)
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)(IconButton, {
										icon: "trash",
										label: t("delete"),
										danger: true,
										disabled: locked,
										onClick: () => setConfirm({
											id: plan.id,
											name: plan.name
										})
									})
								]
							})]
						}, plan.id);
					})
				}),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)(ConfirmDialog, {
					open: confirm !== void 0,
					title: t("confirmDelete"),
					message: confirm === void 0 ? "" : t("plan.deleteConfirm", { name: confirm.name }),
					confirmLabel: t("delete"),
					cancelLabel: t("cancel"),
					danger: true,
					busy,
					onCancel: () => setConfirm(void 0),
					onConfirm: () => {
						if (confirm !== void 0) deletePlan(confirm.id);
					}
				}),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)(ConfirmDialog, {
					open: pendingModeOnly !== void 0,
					title: t("modeOnly.title"),
					message: pendingModeOnly === void 0 ? "" : t(pendingModeOnly.empty ? "modeOnly.empty" : "modeOnly.generic", { item: pendingModeOnly.item }),
					confirmLabel: t("modeOnly.apply"),
					cancelLabel: t("cancel"),
					onCancel: () => setPendingModeOnly(void 0),
					onConfirm: () => {
						const pending = pendingModeOnly;
						setPendingModeOnly(void 0);
						pending?.apply();
					}
				}),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)(DshDisableConfirm, {
					t,
					pending: pendingDisable,
					onCancel: () => setPendingDisable(void 0),
					onConfirm: () => {
						const pending = pendingDisable;
						setPendingDisable(void 0);
						pending?.apply();
					}
				}),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Toast, { message: toast })
			] });
		}
		// src/client/modes.ts
		/** 默认：三处都不动、独立段不填。 */
		function defaultPlacement() {
			return {
				prefix: {
					action: "keep",
					body: ""
				},
				profile: {
					enabled: false,
					body: ""
				},
				suffix: {
					action: "keep",
					body: ""
				}
			};
		}
		/** 由旧 mode + body 派生三段配置（老档案在 UI 编辑时的兜底）。 */
		function placementFromLegacy(mode, body) {
			const placement = defaultPlacement();
			placement.profile = {
				enabled: true,
				body
			};
			const resolved = mode === "replace" ? "replace-both" : mode ?? "append";
			if (resolved === "replace-prefix" || resolved === "replace-both") placement.prefix.action = "remove";
			if (resolved === "replace-suffix" || resolved === "replace-both") placement.suffix.action = "remove";
			return placement;
		}
		/** 取档案的 placement：新档案直接用，老档案按 mode+body 派生。 */
		function placementOf(prompt) {
			return prompt.placement ?? placementFromLegacy(prompt.mode, prompt.body);
		}
		/** 克隆一份，避免改到原对象。 */
		function clonePlacement(placement) {
			return {
				prefix: { ...placement.prefix },
				profile: { ...placement.profile },
				suffix: { ...placement.suffix }
			};
		}
		/** 旧 mode（兼容字段）→ 展示文案的 locale key。 */
		function modeLabelKey(mode) {
			switch (mode) {
				case "replace-prefix": return "prompt.mode.replacePrefix";
				case "replace-suffix": return "prompt.mode.replaceSuffix";
				case "replace-both":
				case "replace": return "prompt.mode.replaceBoth";
				default: return "prompt.mode.append";
			}
		}
		/** 人设位状态 → 展示文案的 locale key。 */
		function actionLabelKey(action) {
			switch (action) {
				case "remove": return "placement.action.remove";
				case "custom": return "placement.action.custom";
				default: return "placement.action.keep";
			}
		}
		/** 档案的三段摘要（列表里显示，如「开头:自定义 · 独立段:填 · 结尾:不动」）。 */
		function placementSummary(prompt, t) {
			const p = placementOf(prompt);
			return [
				`${t("placement.slot.prefix")}:${t(actionLabelKey(p.prefix.action))}`,
				`${t("placement.slot.profile")}:${t(p.profile.enabled ? "placement.action.custom" : "placement.action.off")}`,
				`${t("placement.slot.suffix")}:${t(actionLabelKey(p.suffix.action))}`
			].join(" · ");
		}
		// src/client/components/Preview.tsx
		/**
		* 保存前提示词预览。
		*
		* 数据来自 Host 按当前草稿的装配结果（`preview.prompt`），UI 不做本地推断：按装配顺序展示
		* 段落名、order、来源、字数与 token 估算，并给出渲染全文与一键复制。既可用于会话面板
		* （`sessionId` + 草稿 planId/overrides），也可用于人设档案（`promptId` / `append`）。
		*
		* @module dsh-prompt-scope/client/components/Preview
		*/
		/** 单段落来源徽标：本插件注入的段落标注可编辑来源。 */
		function sourceLabel(t, source, readOnly) {
			return readOnly === true ? source : `${source} · ${t("preview.pluginSection")}`;
		}
		/** 段落表：名称/顺序/来源/字数/token。 */
		function SectionTable(props) {
			const { t, sections } = props;
			if (sections.length === 0) return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: "dps-muted",
				children: t("preview.emptySections")
			});
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: "dps-tableWrap",
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("table", {
					className: "dps-table",
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("thead", { children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("tr", { children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("th", {
							title: t("preview.orderHint"),
							children: t("preview.order")
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("th", { children: t("preview.section") }),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("th", { children: t("preview.source") }),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("th", { children: t("preview.chars") }),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("th", { children: t("preview.tokens") })
					] }) }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("tbody", { children: sections.map((section, index) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("tr", { children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("td", {
							className: "dps-mono",
							children: section.order === void 0 ? "—" : String(section.order)
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("td", { children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: "dps-sectionName",
								children: section.name
							}),
							section.chars === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
								className: "dps-faint",
								title: t("preview.emptyNowHint"),
								children: [" · ", t("preview.emptyNow")]
							}) : null,
							section.enabled === false ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
								className: "dps-faint",
								children: [" · ", t("preview.disabled")]
							}) : null
						] }),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("td", {
							title: section.source.startsWith("plugin:") ? t("preview.pluginSourceHint") : void 0,
							children: sourceLabel(t, section.source, section.readonly)
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("td", {
							className: "dps-mono",
							children: String(section.chars)
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("td", {
							className: "dps-mono",
							children: String(section.tokens)
						})
					] }, `${index}-${section.name}`)) })]
				})
			});
		}
		/** 段落文本明细（Host 返回 text 时才展示，最多逐段显示）。 */
		function SectionTexts(props) {
			const withText = props.sections.filter((section) => section.text !== void 0);
			if (withText.length === 0) return null;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: "dps-sectionList",
				children: withText.map((section, index) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: section.enabled === false ? "dps-sectionRow dps-sectionRowOff" : "dps-sectionRow",
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "dps-sectionHead",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: "dps-sectionName",
							children: section.name
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
							className: "dps-sectionMeta",
							children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", { children: ["#", section.order === void 0 ? "—" : String(section.order)] }),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: section.source }),
								/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", { children: [
									props.t("preview.chars"),
									": ",
									String(section.chars)
								] })
							]
						})]
					}), section.text === "" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: "dps-muted",
						children: props.t("preview.emptyNow")
					}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("pre", {
						className: "dps-sectionText",
						children: section.text
					})]
				}, `${index}-${section.name}`))
			});
		}
		/** 预览弹窗。 */
		function Preview(props) {
			const { t, open, onClose, sessionId, promptId, append, planId, draftPromptId, overrides, projectMcp, scope, layerKey, cwd } = props;
			const [toast, showToast] = useToast();
			const load = (0, react.useCallback)(async () => {
				if (!open) return void 0;
				const result = await previewPrompt({
					...sessionId === void 0 ? {} : { sessionId },
					...promptId === void 0 ? {} : { promptId },
					...append === void 0 ? {} : { append },
					...planId === void 0 ? {} : { planId },
					...draftPromptId === void 0 ? {} : { draftPromptId },
					...overrides === void 0 ? {} : { overrides },
					...projectMcp === void 0 ? {} : { projectMcp },
					...scope === void 0 ? {} : { scope },
					...layerKey === void 0 ? {} : { key: layerKey },
					...cwd === void 0 ? {} : { cwd }
				});
				if (!result.ok) throw new Error(failureText(result, t));
				return result;
			}, [
				open,
				sessionId,
				promptId,
				append,
				planId,
				draftPromptId,
				overrides,
				projectMcp,
				scope,
				layerKey,
				cwd,
				t
			]);
			const state = useAsync(load, [load]);
			const [sectionsOpen, setSectionsOpen] = (0, react.useState)(false);
			const [textsOpen, setTextsOpen] = (0, react.useState)(false);
			const title = props.subject === void 0 ? t("preview.title") : `${t("preview.title")} — ${props.subject}`;
			const copyRendered = () => {
				const rendered = state.data?.rendered;
				if (rendered === void 0) return;
				copyText(rendered).then(() => showToast(t("copied")), () => showToast(t("copyFailed")));
			};
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Modal, {
				open,
				title,
				onClose,
				className: "dps-modalPreview",
				footer: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
						onClick: state.reload,
						disabled: state.loading,
						children: t("preview.refresh")
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
						variant: "primary",
						onClick: copyRendered,
						disabled: state.data === void 0,
						children: t("preview.copyRendered")
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
						onClick: onClose,
						children: t("close")
					})
				] }),
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: "dps-root",
					children: [
						state.loading ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Loading, { t }) : null,
						state.error === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: "dps-error",
							role: "alert",
							children: state.error
						}),
						state.data === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "dps-stack",
							children: [
								state.data.note === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
									className: "dps-hint",
									children: state.data.note
								}),
								state.data.mode === "session" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
									className: "dps-hint",
									children: t("preview.sessionDynamicHint")
								}) : null,
								state.data.unsaved === true ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
									className: "dps-hint",
									children: t("preview.unsavedLayer")
								}) : null,
								/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
									className: "dps-previewMeta",
									children: [
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: "dps-previewStat",
											children: t("preview.summary", {
												count: state.data.sections.length,
												tokens: state.data.tokens
											})
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: "dps-previewStat",
											children: t("preview.totalTokens", { tokens: state.data.tokens })
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: "dps-previewStat",
											children: t("preview.totalChars", { chars: state.data.chars ?? state.data.totalChars ?? 0 })
										})
									]
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
									className: "dps-subTitleRow",
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h4", {
										className: "dps-subTitle",
										children: t("preview.sectionList")
									}), state.data.sections.length === 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ExpandButton, {
										t,
										open: sectionsOpen,
										onToggle: () => setSectionsOpen(!sectionsOpen)
									})]
								}), state.data.sections.length === 0 || sectionsOpen ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(SectionTable, {
									t,
									sections: state.data.sections
								}) : null] }),
								/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h4", {
									className: "dps-subTitle",
									children: t("preview.rendered")
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("pre", {
									className: "dps-code",
									children: state.data.rendered === "" ? t("preview.noText") : state.data.rendered
								})] }),
								state.data.sections.some((section) => section.text !== void 0) ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
									className: "dps-subTitleRow",
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h4", {
										className: "dps-subTitle",
										children: t("preview.section")
									}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ExpandButton, {
										t,
										open: textsOpen,
										onToggle: () => setTextsOpen(!textsOpen)
									})]
								}), textsOpen ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(SectionTexts, {
									t,
									sections: state.data.sections
								}) : null] }) : null
							]
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Toast, { message: toast })
					]
				})
			});
		}
		// src/client/components/PlacementEditor.tsx
		/** 人设位单选按钮（比下拉更直观：三态一眼可见）。 */
		function PersonaChoices(props) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: "dps-seg",
				role: "group",
				children: [
					{
						value: "keep",
						labelKey: "placement.action.keep"
					},
					{
						value: "remove",
						labelKey: "placement.action.remove"
					},
					{
						value: "custom",
						labelKey: "placement.action.custom"
					}
				].map((option) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
					type: "button",
					disabled: props.disabled === true,
					className: props.value === option.value ? "dps-segBtn dps-segBtnOn" : "dps-segBtn",
					"aria-pressed": props.value === option.value,
					onClick: () => props.onChange(option.value),
					children: props.t(option.labelKey)
				}, option.value))
			});
		}
		/** 单个定制位的卡片外壳。 */
		function SlotCard(props) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: props.muted === true ? "dps-slotCard dps-slotCardMuted" : "dps-slotCard",
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "dps-slotHead",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: "dps-slotTitle",
							children: props.title
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: "dps-slotBadge",
							children: props.badge
						})]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						className: "dps-slotHint",
						children: props.hint
					}),
					props.children
				]
			});
		}
		/** 三段编辑器本体。 */
		function PlacementEditor(props) {
			const { placement, onChange, t, disabled } = props;
			const patchPrefix = (next) => {
				onChange({
					...placement,
					prefix: {
						...placement.prefix,
						...next
					}
				});
			};
			const patchProfile = (next) => {
				onChange({
					...placement,
					profile: {
						...placement.profile,
						...next
					}
				});
			};
			const patchSuffix = (next) => {
				onChange({
					...placement,
					suffix: {
						...placement.suffix,
						...next
					}
				});
			};
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: "dps-placement",
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						className: "dps-hint dps-placementIntro",
						children: t("placement.intro")
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(SlotCard, {
						title: t("placement.slot.prefix"),
						badge: t("placement.orderBadge", { order: 0 }),
						hint: t("placement.prefixHint"),
						muted: placement.prefix.action === "keep",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(PersonaChoices, {
							value: placement.prefix.action,
							onChange: (action) => patchPrefix({ action }),
							t,
							disabled
						}), placement.prefix.action === "custom" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(TextArea, {
							value: placement.prefix.body,
							onChange: (body) => patchPrefix({ body }),
							rows: 5,
							placeholder: t("placement.bodyPlaceholder"),
							disabled
						}) : null]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(SlotCard, {
						title: t("placement.slot.profile"),
						badge: t("placement.orderBadge", { order: 3050 }),
						hint: t("placement.profileHint"),
						muted: !placement.profile.enabled,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
							className: "dps-check",
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
								type: "checkbox",
								checked: placement.profile.enabled,
								disabled,
								onChange: (event) => patchProfile({ enabled: event.target.checked })
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: "dps-checkName",
								children: t("placement.profileEnable")
							})]
						}), placement.profile.enabled ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(TextArea, {
							value: placement.profile.body,
							onChange: (body) => patchProfile({ body }),
							rows: 7,
							placeholder: t("placement.bodyPlaceholder"),
							disabled
						}) : null]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(SlotCard, {
						title: t("placement.slot.suffix"),
						badge: t("placement.orderBadge", { order: 10200 }),
						hint: t("placement.suffixHint"),
						muted: placement.suffix.action === "keep",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(PersonaChoices, {
							value: placement.suffix.action,
							onChange: (action) => patchSuffix({ action }),
							t,
							disabled
						}), placement.suffix.action === "custom" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(TextArea, {
							value: placement.suffix.body,
							onChange: (body) => patchSuffix({ body }),
							rows: 5,
							placeholder: t("placement.bodyPlaceholder"),
							disabled
						}) : null]
					})
				]
			});
		}
		// src/client/components/PromptLibrary.tsx
		/**
		* 人设档案（管理页「人设档案」页面）。
		*
		* 覆盖需求 FR-3 / FR-8：列表、搜索、新建、编辑、复制、软删除（回收站）、恢复、
		* 导入/导出 JSON、按档案预览最终提示词。所有数据来自 Host op，本地只保存表单草稿。
		*
		* @module dsh-prompt-scope/client/components/PromptLibrary
		*/
		/** 导出用的可移植提示词结构：去掉 id/时间戳/软删除标记。 */
		function serializePrompt(prompt) {
			return {
				name: prompt.name,
				description: prompt.description,
				placement: placementOf(prompt),
				tags: prompt.tags
			};
		}
		/** 从导入的任意 JSON 中取出提示词对象数组。 */
		function importedPromptList(value) {
			if (Array.isArray(value)) return value;
			if (value !== null && typeof value === "object") {
				const record = value;
				if (Array.isArray(record.items)) return record.items;
				if (Array.isArray(record.prompts)) return record.prompts;
				return [value];
			}
			return [];
		}
		/** 把一条导入数据规整成 `prompt.create` 入参；不合法时返回 undefined。 */
		function importedPromptInput(value) {
			if (value === null || typeof value !== "object") return void 0;
			const record = value;
			if (typeof record.name !== "string" || record.name.trim() === "") return void 0;
			const tags = Array.isArray(record.tags) ? record.tags.filter((tag) => typeof tag === "string") : [];
			const placement = record.placement !== void 0 ? clonePlacement(record.placement) : placementFromLegacy(record.mode, typeof record.body === "string" ? record.body : "");
			return {
				name: record.name.trim(),
				description: typeof record.description === "string" ? record.description : "",
				placement,
				tags
			};
		}
		/** 人设档案页面。 */
		function PromptLibrary(props) {
			const { t } = props;
			const [draft, setDraft] = (0, react.useState)(null);
			const [saving, setSaving] = (0, react.useState)(false);
			const [actionError, setActionError] = (0, react.useState)(void 0);
			const [search, setSearch] = (0, react.useState)("");
			const [confirm, setConfirm] = (0, react.useState)(void 0);
			const [busy, setBusy] = (0, react.useState)(false);
			const [preview, setPreview] = (0, react.useState)(void 0);
			const [toast, showToast] = useToast();
			const locked = useLocked();
			const fileInput = (0, react.useRef)(null);
			/** 关闭编辑弹层；保存中不允许关闭。 */
			const closeDraft = () => {
				if (saving) return;
				setDraft(null);
			};
			/** 打开新建草稿：工具栏与空状态共用一个入口。 */
			const startCreate = () => {
				setActionError(void 0);
				setDraft({
					name: "",
					description: "",
					placement: defaultPlacement(),
					tagsText: ""
				});
			};
			const load = (0, react.useCallback)(async () => {
				const list = await prompts.list(true);
				if (!list.ok) throw new Error(failureText(list, t));
				return { prompts: list.items };
			}, [t]);
			const state = useAsync(load, [load]);
			const items = state.data?.prompts ?? [];
			const active = (0, react.useMemo)(() => items.filter((prompt) => prompt.deletedAt === void 0), [items]);
			const filtered = (0, react.useMemo)(() => active.filter((prompt) => matchesKeyword(search, prompt.name, prompt.description, ...prompt.tags)), [active, search]);
			/** 保存草稿：新建走 `prompt.create`，编辑只提交改动字段。 */
			const saveDraft = async () => {
				if (draft === null) return;
				const name = draft.name.trim();
				if (name === "") {
					setActionError(t("prompt.nameRequired"));
					return;
				}
				const tags = parseTags(draft.tagsText);
				setSaving(true);
				setActionError(void 0);
				const common = {
					name,
					description: draft.description,
					placement: draft.placement,
					tags
				};
				const result = draft.id === void 0 ? await callApi(prompts.create(common), (failure) => setActionError(failureText(failure, t))) : await callApi(prompts.update(draft.id, common), (failure) => setActionError(failureText(failure, t)));
				setSaving(false);
				if (result === void 0) return;
				setDraft(null);
				state.reload();
				showToast(t("save"));
			};
			/** 删除提示词（进回收站）。 */
			const deletePrompt = async (id) => {
				setBusy(true);
				const result = await callApi(prompts.delete(id), (failure) => setActionError(failureText(failure, t)));
				setBusy(false);
				setConfirm(void 0);
				if (result === void 0) return;
				state.reload();
				showToast(t("prompt.deleted"));
			};
			/** 复制提示词。 */
			const duplicatePrompt = async (id) => {
				if (await callApi(prompts.duplicate(id), (failure) => setActionError(failureText(failure, t))) === void 0) return;
				state.reload();
				showToast(t("prompt.duplicated"));
			};
			/** 导入用户选择的 JSON 文件；逐条 create，统计成功数。 */
			const importFile = async (file) => {
				setActionError(void 0);
				let values;
				try {
					values = await readJsonFile(file);
				} catch (error) {
					setActionError(t("prompt.importFailed", { error: error instanceof Error ? error.message : String(error) }));
					return;
				}
				const candidates = importedPromptList(values);
				let imported = 0;
				let firstError;
				for (const candidate of candidates) {
					const input = importedPromptInput(candidate);
					if (input === void 0) continue;
					if (await callApi(prompts.create(input), (failure) => {
						firstError ??= failureText(failure, t);
					}) !== void 0) imported += 1;
				}
				if (firstError !== void 0) setActionError(t("prompt.importFailed", { error: firstError }));
				if (imported > 0) {
					state.reload();
					showToast(t("prompt.importDone", { count: imported }));
				}
			};
			/** 导出单条或全部（可移植结构，不含内部 id 与时间戳）。 */
			const exportSelected = () => {
				if (draft === null) return;
				const payload = {
					name: draft.name,
					description: draft.description,
					placement: draft.placement,
					tags: parseTags(draft.tagsText)
				};
				downloadJson(`prompt-${draft.name.trim().replace(/\s+/g, "-") || "untitled"}.json`, payload);
			};
			const exportOne = (prompt) => {
				downloadJson(`prompt-${prompt.id}.json`, serializePrompt(prompt));
			};
			const exportAll = () => {
				downloadJson("dsh-prompt-scope-prompts.json", {
					version: 1,
					prompts: active.map(serializePrompt)
				});
			};
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(TabPage, { children: [
				/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Toolbar, { children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(SearchField, {
						value: search,
						onChange: setSearch,
						placeholder: t("search.placeholder"),
						clearLabel: t("search.clear")
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(CountChip, { children: t("prompt.count", { count: search === "" ? active.length : filtered.length }) }),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: "dps-grow" }),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Button, {
						variant: "primary",
						disabled: locked,
						title: locked ? t("session.locked") : void 0,
						onClick: startCreate,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
							name: "plus",
							size: 14
						}), t("prompt.new")]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Button, {
						onClick: () => fileInput.current?.click(),
						disabled: locked,
						title: locked ? t("session.locked") : t("prompt.importHint"),
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
							name: "import",
							size: 14
						}), t("prompt.import")]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Button, {
						variant: "ghost",
						onClick: exportAll,
						disabled: active.length === 0,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
							name: "export",
							size: 14
						}), t("prompt.exportAll")]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
						ref: fileInput,
						type: "file",
						accept: "application/json,.json",
						style: { display: "none" },
						onChange: (event) => {
							const file = event.currentTarget.files?.[0];
							event.currentTarget.value = "";
							if (file !== void 0) importFile(file);
						}
					})
				] }),
				locked ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					className: "dps-notice dps-noticeWarn",
					children: t("session.locked")
				}) : null,
				actionError === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ErrorNotice, { message: actionError }),
				state.error === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(ErrorNotice, { message: t("prompt.loadFailed", { error: state.error }) }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
					onClick: state.reload,
					children: t("retry")
				})] }),
				state.loading ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Loading, { t }) : null,
				!state.loading && filtered.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(EmptyState, {
					icon: "prompt",
					title: search === "" ? t("prompt.empty") : t("search.empty", { keyword: search }),
					hint: search === "" ? t("prompt.emptyHint") : void 0,
					children: search === "" ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Button, {
						variant: "primary",
						disabled: locked,
						onClick: startCreate,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
							name: "plus",
							size: 14
						}), t("prompt.new")]
					}) : null
				}) : null,
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)("ul", {
					className: "dps-list",
					children: filtered.map((prompt) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("li", {
						className: "dps-listItem dps-kindPrompt",
						title: prompt.id,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "dps-listMain",
							children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
									className: "dps-listHeader",
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: "dps-listName",
										children: prompt.name
									}), prompt.tags.length === 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: "dps-tags",
										children: prompt.tags.map((tag) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: "dps-tag",
											children: tag
										}, tag))
									})]
								}),
								prompt.description === "" ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "dps-listDesc",
									children: prompt.description
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
									className: "dps-listMeta",
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: placementSummary(prompt, t) }), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", { children: [
										t("updatedAt"),
										" ",
										formatTime(prompt.updatedAt, t)
									] })]
								})
							]
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "dps-listActions",
							children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Button, {
									size: "small",
									onClick: () => {
										setActionError(void 0);
										setDraft({
											id: prompt.id,
											name: prompt.name,
											description: prompt.description,
											placement: clonePlacement(placementOf(prompt)),
											tagsText: tagsToText(prompt.tags)
										});
									},
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
										name: "edit",
										size: 13
									}), t("edit")]
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)(IconButton, {
									icon: "preview",
									label: t("prompt.preview"),
									onClick: () => setPreview({
										id: prompt.id,
										name: prompt.name
									})
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)(IconButton, {
									icon: "copy",
									label: t("duplicate"),
									disabled: locked,
									onClick: () => void duplicatePrompt(prompt.id)
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)(IconButton, {
									icon: "export",
									label: t("prompt.export"),
									onClick: () => exportOne(prompt)
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)(IconButton, {
									icon: "trash",
									label: t("delete"),
									danger: true,
									disabled: locked,
									onClick: () => setConfirm({
										kind: "prompt",
										id: prompt.id,
										name: prompt.name
									})
								})
							]
						})]
					}, prompt.id))
				}),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Modal, {
					open: draft !== null,
					title: draft === null ? "" : draft.id === void 0 ? t("prompt.createTitle") : t("prompt.editTitle"),
					subtitle: t("placement.sectionHint"),
					className: "dps-modalWide",
					onClose: closeDraft,
					footer: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Button, {
							variant: "ghost",
							onClick: exportSelected,
							disabled: draft === null || draft.name.trim() === "",
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
								name: "export",
								size: 14
							}), t("prompt.export")]
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: "dps-grow" }),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
							onClick: closeDraft,
							disabled: saving,
							children: t("cancel")
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
							variant: "primary",
							onClick: () => void saveDraft(),
							disabled: saving || locked,
							children: saving ? t("saving") : t("save")
						})
					] }),
					children: draft === null ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "dps-stack",
						children: [
							actionError === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ErrorNotice, { message: actionError }),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Field, {
								label: t("prompt.name"),
								children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(TextInput, {
									value: draft.name,
									onChange: (name) => setDraft({
										...draft,
										name
									}),
									placeholder: t("prompt.name")
								})
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Field, {
								label: t("prompt.description"),
								children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(TextArea, {
									value: draft.description,
									onChange: (description) => setDraft({
										...draft,
										description
									}),
									placeholder: t("descriptionLabel"),
									rows: 2
								})
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Field, {
								label: t("prompt.tags"),
								children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(TextInput, {
									value: draft.tagsText,
									onChange: (tagsText) => setDraft({
										...draft,
										tagsText
									})
								})
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Field, {
								label: t("placement.title"),
								hint: t("placement.sectionHint"),
								children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(PlacementEditor, {
									placement: draft.placement,
									onChange: (placement) => setDraft({
										...draft,
										placement
									}),
									t,
									disabled: locked
								})
							})
						]
					})
				}),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)(ConfirmDialog, {
					open: confirm !== void 0,
					title: t("confirmDelete"),
					message: confirm === void 0 ? "" : t("prompt.deleteConfirm", { name: confirm.name }),
					confirmLabel: t("delete"),
					cancelLabel: t("cancel"),
					danger: true,
					busy,
					onCancel: () => setConfirm(void 0),
					onConfirm: () => {
						if (confirm !== void 0) deletePrompt(confirm.id);
					}
				}),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Preview, {
					t,
					open: preview !== void 0,
					onClose: () => setPreview(void 0),
					promptId: preview?.id,
					subject: preview?.name
				}),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Toast, { message: toast })
			] });
		}
		// src/client/instruction-groups.ts
		/** 分组排序用的序号：未知组排最后。 */
		function stepOf(group) {
			return group.step ?? Number.MAX_SAFE_INTEGER;
		}
		/**
		* 按读取序号把指令文件分组。
		*
		* @param files - Host 返回的清单（已按读取顺序排列）。
		* @returns 分组列表，组顺序按读取序号升序。
		*/
		function groupInstructionFiles(files) {
			const buckets = /* @__PURE__ */ new Map();
			for (const file of files) {
				const step = typeof file.step === "number" ? file.step : void 0;
				const source = typeof file.source === "string" && file.source !== "" ? file.source : void 0;
				const key = `${step === void 0 ? "" : String(step)}:${source ?? ""}`;
				const existing = buckets.get(key);
				const group = existing ?? {
					key,
					...step === void 0 ? {} : { step },
					...source === void 0 ? {} : { source },
					files: []
				};
				group.files.push(file);
				if (existing === void 0) buckets.set(key, group);
			}
			return [...buckets.values()].sort((left, right) => stepOf(left) - stepOf(right));
		}
		/**
		* 整组启用/取消：返回新的「displayPath → 是否启用」表。
		*
		* @param current - 当前勾选表。
		* @param group - 目标分组。
		* @param checked - 新的勾选状态。
		*/
		function toggleInstructionGroup(current, group, checked) {
			const next = { ...current };
			for (const file of group.files) next[file.displayPath] = checked;
			return next;
		}
		/**
		* 组内可以按会话/层勾选的文件。
		*
		* 来源已被全局排除的文件由全局设置决定，勾了也不会生效；把它们从组统计与
		* 整组勾选里剔除，避免界面给出「勾上就能恢复」的假象。
		*
		* @param files - 组内文件。
		*/
		function selectableInstructionFiles(files) {
			return files.filter((file) => file.sourceExcluded !== true);
		}
		/**
		* 本次勾选结果里应写入禁用名单的路径。
		*
		* 全局来源排除优先于会话/作用域层：被排除来源的路径不写进层覆盖，
		* 否则取消全局排除后仍会被历史覆盖挡住。
		*
		* @param files - 指令清单。
		* @param enabled - displayPath → 是否勾选。
		*/
		function disabledInstructionPaths(files, enabled) {
			return files.filter((file) => file.sourceExcluded !== true && enabled[file.displayPath] === false).map((file) => file.displayPath);
		}
		/**
		* 与某个文件「合并下发」的全部路径（含自己）。
		*
		* 同一份内容（软链或完全一样的副本）DSH 只下发一份，勾选联动才能表达
		* 「这份内容要还是不要」；不联动的行会出现「勾着却无效」。
		*
		* @param files - 当前清单。
		* @param displayPath - 被点击的文件。
		* @returns 同一合并组的路径；独立文件返回只含自己的数组。
		*/
		function linkedInstructionPaths(files, displayPath) {
			const self = files.find((file) => file.displayPath === displayPath);
			if (self?.mergeLeader === void 0) return [displayPath];
			const leader = self.mergeLeader;
			return files.filter((file) => file.mergeLeader === leader).map((file) => file.displayPath);
		}
		/**
		* 联动勾选：把同组文件一起设为 `checked`。
		*
		* @param current - 当前勾选表。
		* @param files - 当前清单。
		* @param displayPath - 被点击的文件。
		* @param checked - 新的勾选状态。
		*/
		function toggleLinkedInstruction(current, files, displayPath, checked) {
			const next = { ...current };
			for (const path of linkedInstructionPaths(files, displayPath)) next[path] = checked;
			return next;
		}
		/**
		* 只保留合并组的代表行：同组只显示**实际下发**的那一份（首领）。
		*
		* 同一份内容可能在多个读取位置出现（`~/.dsh/AGENTS.md` 与 `~/.agents/AGENTS.md`
		* 互为软链/副本）。若两行都留在面板里，用户会看到「读取顺序 1」「读取顺序 2」各一条，
		* 误以为是两份不同的指令。这里按组折叠成一条，代表行取首领：勾选框落在真正下发的那份上，
		* 分组标题也对应它的读取序号；组内其它路径收在「合并 N 份」里并标明「不单独下发」。
		* 勾选仍是联动的，禁用会同时写进组内全部路径。
		*
		* @param files - 完整清单。
		* @returns 折叠后的清单，顺序保持输入顺序。
		*/
		function visibleInstructionFiles(files) {
			const representative = /* @__PURE__ */ new Map();
			for (const file of files) {
				const leader = file.mergeLeader;
				if (leader === void 0) continue;
				if (representative.get(leader) === void 0 || file.displayPath === leader) representative.set(leader, file);
			}
			return files.filter((file) => {
				const leader = file.mergeLeader;
				if (leader === void 0) return true;
				return representative.get(leader)?.displayPath === file.displayPath;
			});
		}
		// src/client/layer-selection.ts
		/** 技能在给定选择下是否启用。 */
		function isSkillOn(skills, name) {
			if (skills.disabled.includes(name)) return false;
			return skills.mode === "all" || skills.enabled.includes(name);
		}
		/** 真实 MCP server 在给定选择下是否启用。 */
		function isServerOn(mcp, server) {
			if (mcp.disabled.includes(server)) return false;
			return mcp.mode === "all" || mcp.servers.includes(server);
		}
		/** MCP 工具在给定选择下是否启用：server 被停用时其工具一并停用。 */
		function isToolOn(mcp, server, rawName) {
			return isServerOn(mcp, server) && !(mcp.disabledTools[server]?.includes(rawName) ?? false);
		}
		/** 路径归一化：只去尾部斜杠，用于影响范围比较。 */
		function normalizePath(path) {
			if (path === void 0) return "";
			return path.trim().replace(/\/+$/, "");
		}
		// src/client/components/InstructionPreview.tsx
		/**
		* 指令预览：按当前配置推算会话会收到哪些 `AGENTS.md` / `CLAUDE.md` 消息。
		*
		* 与「预览提示词」同一口径——**保存前就能看**，不等会话先发一次请求：
		* 宿主读取的文件（用户级 + 项目链）与本插件追加目录合成为 `<system-reminder>` 帧，
		* 面板里未保存的勾选改动也参与推算。
		*
		* 与提示词预览分开是刻意的：DSH 的系统提示词是 system 消息，指令文件是
		* `agent-instructions` 的 durable user 消息，在会话记录里是两个不同的对象。
		*
		* @module dsh-prompt-scope/client/components/InstructionPreview
		*/
		/** 消息归属的标签文案。 */
		function labelOf(t, label) {
			return label === "host" ? t("instructions.labelHost") : t("instructions.labelPlugin");
		}
		/** 指令预览弹窗。 */
		function InstructionPreview(props) {
			const { t, open, onClose, sessionId, cwd, disabled } = props;
			const [toast, showToast] = useToast();
			const disabledKey = (disabled ?? []).join("\0");
			const load = (0, react.useCallback)(async () => {
				if (!open) return void 0;
				const result = await previewInstructions(sessionId, disabled, cwd);
				if (!result.ok) throw new Error(failureText(result, t));
				return result;
			}, [
				open,
				sessionId,
				cwd,
				disabled,
				disabledKey,
				t
			]);
			const state = useAsync(load, [load]);
			const [expanded, setExpanded] = (0, react.useState)({});
			const keyOf = (index) => `instruction-message:${String(index)}`;
			const isOpen = (index) => expanded[keyOf(index)] ?? index === 0;
			const toggleOne = (index) => {
				const key = keyOf(index);
				const current = isOpen(index);
				setExpanded((prev) => ({
					...prev,
					[key]: !current
				}));
			};
			const messages = state.data?.messages ?? [];
			const allOpen = messages.length > 0 && messages.every((_, index) => isOpen(index));
			const toggleAll = () => {
				const next = {};
				messages.forEach((_, index) => {
					next[keyOf(index)] = !allOpen;
				});
				setExpanded(next);
			};
			const copyAll = () => {
				if (messages.length === 0) return;
				copyText(messages.map((message) => message.text).join("\n\n")).then(() => showToast(t("copied")), () => showToast(t("copyFailed")));
			};
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Modal, {
				open,
				title: t("instructions.title"),
				onClose,
				className: "dps-modalPreview",
				footer: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
						onClick: state.reload,
						disabled: state.loading,
						children: t("preview.refresh")
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
						variant: "primary",
						onClick: copyAll,
						disabled: messages.length === 0,
						children: t("preview.copyRendered")
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
						onClick: onClose,
						children: t("close")
					})
				] }),
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: "dps-root",
					children: [
						state.loading ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Loading, { t }) : null,
						state.error === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: "dps-error",
							role: "alert",
							children: state.error
						}),
						state.data === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "dps-stack",
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: "dps-hint",
								children: t("instructions.hint")
							}), state.data.files.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: "dps-empty",
								children: t("instructions.empty")
							}) : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
									className: "dps-previewMeta",
									children: [
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: "dps-previewStat",
											children: t("instructions.summary", {
												messages: messages.length,
												files: state.data.files.length
											})
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: "dps-previewStat",
											children: t("preview.totalTokens", { tokens: state.data.tokens })
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: "dps-previewStat",
											children: t("preview.totalChars", { chars: state.data.chars })
										})
									]
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h4", {
									className: "dps-subTitle",
									children: t("instructions.files")
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
									className: "dps-tableWrap",
									children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("table", {
										className: "dps-table",
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("thead", { children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("tr", { children: [
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("th", { children: t("instructions.file") }),
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("th", { children: t("preview.chars") }),
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("th", { children: t("preview.tokens") })
										] }) }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("tbody", { children: state.data.files.map((file) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("tr", { children: [
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("td", { children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
												className: "dps-mono",
												children: file.displayPath
											}) }),
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("td", {
												className: "dps-mono",
												children: String(file.chars)
											}),
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("td", {
												className: "dps-mono",
												children: String(file.tokens)
											})
										] }, file.displayPath)) })]
									})
								})] }),
								/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
									className: "dps-subTitleRow",
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h4", {
										className: "dps-subTitle",
										children: t("instructions.messages")
									}), messages.length === 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ExpandButton, {
										t,
										all: true,
										open: allOpen,
										onToggle: toggleAll
									})]
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
									className: "dps-sectionList",
									children: messages.map((message, index) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: "dps-sectionRow",
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
											className: "dps-sectionHead",
											children: [
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
													className: "dps-sectionName",
													children: labelOf(t, message.label)
												}),
												/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
													className: "dps-sectionMeta",
													children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("instructions.messageFiles", { count: message.sections.length }) }), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", { children: [
														t("preview.chars"),
														": ",
														String(message.chars)
													] })]
												}),
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)(ExpandButton, {
													t,
													size: "tiny",
													open: isOpen(index),
													onToggle: () => toggleOne(index),
													title: t("instructions.toggleHint", { label: labelOf(t, message.label) })
												})
											]
										}), isOpen(index) ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("pre", {
											className: "dps-sectionText",
											children: message.text
										}) : null]
									}, keyOf(index)))
								})] })
							] })]
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Toast, { message: toast })
					]
				})
			});
		}
		// src/client/components/LayerEditor.tsx
		/**
		* 作用域层结构化编辑（工作区层 / 全局层）。
		*
		* 每个块（指令 / 技能 / MCP）都用同一套结构：
		*   - 标题右侧是固定的「跟随上层 | 本层覆盖」分段控件，文字不随状态变化，切换时不左右跳动；
		*   - 跟随态不是只剩一行摘要：仍展示继承后的完整内容，只是只读；
		*   - 覆盖态在同一位置变为可编辑，保存时整对象写入该层。
		*
		* 没有裸 JSON 覆盖项与「临时追加文本」——后者只属于会话层。工作区层按 cwd 解析项目级来源
		* （技能 / 指令 / 项目 `.mcp.json`），并提供只含本插件段的提示词与指令预览。
		*
		* @module dsh-prompt-scope/client/components/LayerEditor
		*/
		/**
		* 分段切换：跟随上层 / 本层覆盖。
		*
		* 是同一轨道里的两个 segment，而不是两个独立按钮：
		*   - 文字与宽度固定（没有「恢复跟随」这类会变宽的动作文案），切换时不左右跳动；
		*   - 当前态用主色玻璃填充，非当前态是安静的文字，一眼能看出当前处于哪一种；
		*   - 点击当前态是空操作——重复点「本层覆盖」不应把未保存的编辑重置回继承值。
		*/
		function OverrideSegments(props) {
			const { t, active } = props;
			const options = [{
				override: false,
				label: props.followLabel,
				hint: t("scope.followHint")
			}, {
				override: true,
				label: t("scope.blockOverride"),
				hint: t("scope.overrideHint")
			}];
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: "dps-seg dps-segCompact",
				role: "group",
				"aria-label": t("scope.overrideGroup"),
				children: options.map((option) => {
					const on = active === option.override;
					return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
						type: "button",
						title: option.hint,
						className: on ? "dps-segBtn dps-segBtnOn" : "dps-segBtn",
						"aria-pressed": on,
						onClick: () => {
							if (!on) props.onChange(option.override);
						},
						children: option.label
					}, option.override ? "override" : "follow");
				})
			});
		}
		/** 作用域层编辑面板。 */
		function LayerEditor(props) {
			const { t, draft, plans, prompts, sessionLayers, knownCwds, locked, onPatch, onOverridesChange } = props;
			const workspace = draft.scope === "workspace";
			const cwd = workspace && draft.cwd.trim() !== "" ? draft.cwd.trim() : void 0;
			/** 目录数据：技能、MCP 与指令文件都按该 cwd 解析（全局层用中性视图）。 */
			const data = useAsync(async () => {
				if (workspace && cwd === void 0) return {
					skills: [],
					sources: [],
					servers: [],
					agents: [],
					project: void 0,
					skillsError: void 0,
					mcpError: void 0,
					agentsError: void 0
				};
				const [skillResult, mcpResult, agentResult] = await Promise.all([
					catalog.skills(void 0, cwd),
					catalog.mcp(void 0, cwd),
					catalog.instructionFiles(void 0, cwd)
				]);
				return {
					skills: skillResult.ok ? skillResult.items : [],
					sources: skillResult.ok ? skillResult.sources ?? [] : [],
					servers: mcpResult.ok ? mcpResult.servers : [],
					project: mcpResult.ok ? mcpResult.project : void 0,
					agents: agentResult.ok ? agentResult.items : [],
					skillsError: skillResult.ok ? void 0 : failureText(skillResult, t),
					mcpError: mcpResult.ok ? void 0 : failureText(mcpResult, t),
					agentsError: agentResult.ok ? void 0 : failureText(agentResult, t)
				};
			}, [
				t,
				workspace,
				cwd
			]);
			/** 该层（含上层）保存后的合并结果：跟随态的展示与「本层覆盖」初值都来自它。 */
			const merged = useAsync(async () => {
				const key = draft.scope === "global" ? "global" : draft.key.trim();
				if (workspace && key === "" && cwd === void 0) return void 0;
				const result = await previewPrompt({
					scope: draft.scope,
					...key === "" ? {} : { key },
					...cwd === void 0 ? {} : { cwd }
				});
				if (!result.ok) throw new Error(failureText(result, t));
				return result;
			}, [
				t,
				draft.scope,
				draft.key,
				cwd,
				workspace
			]);
			const effective = merged.data?.effective;
			const skillGroups = (0, react.useMemo)(() => groupSkills(data.data?.skills ?? [], data.data?.sources ?? [], t), [data.data, t]);
			const instructionGroups = (0, react.useMemo)(() => groupInstructionFiles(data.data?.agents ?? []), [data.data?.agents]);
			const mcpServers = (0, react.useMemo)(() => (data.data?.servers ?? []).filter((server) => server.kind !== "plugin"), [data.data?.servers]);
			const project = data.data?.project;
			/** 宿主已注册的 server 名：项目 `.mcp.json` 里的同名项运行时会跳过连接。 */
			const registeredNames = (0, react.useMemo)(() => new Set(mcpServers.map((server) => server.name)), [mcpServers]);
			/** 项目 `.mcp.json` 里可勾选的项：不支持的 transport 与同名冲突项不写名单。 */
			const projectSelectable = (0, react.useMemo)(() => (project?.items ?? []).filter((item) => item.status !== "unsupported" && !registeredNames.has(item.name)), [project, registeredNames]);
			const planNames = (0, react.useMemo)(() => {
				const names = /* @__PURE__ */ new Map();
				for (const plan of plans) names.set(plan.id, plan.name);
				return names;
			}, [plans]);
			/** 覆盖开关：以已保存的层字段为准（有该字段=本层覆盖）。 */
			const [block, setBlock] = (0, react.useState)(() => ({
				agents: draft.overrides.agentsMd !== void 0,
				skills: draft.overrides.skills !== void 0,
				mcp: draft.overrides.mcp !== void 0
			}));
			const [skillMode, setSkillMode] = (0, react.useState)("all");
			const [skillChecks, setSkillChecks] = (0, react.useState)({});
			const [mcpMode, setMcpMode] = (0, react.useState)("all");
			const [serverChecks, setServerChecks] = (0, react.useState)({});
			const [toolChecks, setToolChecks] = (0, react.useState)({});
			const [agentsEnabled, setAgentsEnabled] = (0, react.useState)({});
			const [previewOpen, setPreviewOpen] = (0, react.useState)(false);
			const [instructionPreviewOpen, setInstructionPreviewOpen] = (0, react.useState)(false);
			const [toast] = useToast();
			/** 项目 MCP：工作区层的启动与默认连接，保存在本层 overrides.projectMcp 里。 */
			const [projectStarted, setProjectStarted] = (0, react.useState)({});
			const [projectConnected, setProjectConnected] = (0, react.useState)({});
			const [projectNeedsRestart, setProjectNeedsRestart] = (0, react.useState)(false);
			const savedProject = draft.overrides.projectMcp;
			const savedProjectRef = (0, react.useRef)(savedProject);
			savedProjectRef.current = savedProject;
			const projectKey = project?.file === void 0 ? "" : `${project.file}\u0000${project.fileHash ?? ""}`;
			const initializedProjectRef = (0, react.useRef)("");
			/** 只在项目文件变化时从已保存状态初始化一次，避免父组件回传草稿时覆盖用户编辑。 */
			(0, react.useEffect)(() => {
				if (projectKey === "" || initializedProjectRef.current === projectKey) return;
				initializedProjectRef.current = projectKey;
				const state = savedProjectRef.current;
				const fresh = state !== void 0 && state.root === project?.root && state.fileHash === project?.fileHash;
				setProjectNeedsRestart(state !== void 0 && !fresh);
				const started = {};
				const connected = {};
				for (const item of project?.items ?? []) {
					const on = fresh && state !== void 0 && state.started.includes(item.name);
					started[item.name] = on;
					connected[item.name] = on && state !== void 0 && state.connected.includes(item.name);
				}
				setProjectStarted(started);
				setProjectConnected(connected);
			}, [
				projectKey,
				project?.fileHash,
				project?.items,
				project?.root
			]);
			/**
			* 把某一块的编辑态同步为当前合并结果。
			*
			* 用于两个时机：目录/合并结果首次到达，以及用户从「跟随」切到「本层覆盖」——
			* 后者保证编辑起点就是用户刚才看到的只读内容，不会出现「一切换值就变」。
			*/
			const syncBlock = (0, react.useCallback)((key) => {
				if (key === "skills") {
					const table = {};
					for (const skill of data.data?.skills ?? []) table[skill.name] = effective === void 0 ? true : isSkillOn(effective.skills, skill.name);
					setSkillChecks(table);
					setSkillMode(effective?.skills.mode ?? "all");
					return;
				}
				if (key === "mcp") {
					const servers = (data.data?.servers ?? []).filter((server) => server.kind !== "plugin");
					const serverTable = {};
					const toolTable = {};
					for (const server of servers) {
						serverTable[server.name] = effective === void 0 ? true : isServerOn(effective.mcp, server.name);
						const tools = {};
						for (const tool of server.tools) tools[tool.name] = effective === void 0 ? true : isToolOn(effective.mcp, server.name, tool.name);
						toolTable[server.name] = tools;
					}
					setServerChecks(serverTable);
					setToolChecks(toolTable);
					setMcpMode(effective?.mcp.mode ?? "all");
					return;
				}
				const table = {};
				for (const file of data.data?.agents ?? []) table[file.displayPath] = !(effective?.agentsMd.disabled.includes(file.displayPath) ?? false);
				setAgentsEnabled(table);
			}, [data.data, effective]);
			(0, react.useEffect)(() => {
				syncBlock("agents");
				syncBlock("skills");
				syncBlock("mcp");
			}, [syncBlock]);
			/** 工作区层的「未冻结会话将受影响」提示（只是提示，不是写入校验）。 */
			const affected = (0, react.useMemo)(() => {
				const path = normalizePath(draft.cwd);
				if (!workspace || path === "") return {
					open: 0,
					frozen: 0
				};
				const rows = sessionLayers.filter((layer) => layer.scope === "session" && normalizePath(layer.cwd) === path);
				return {
					open: rows.filter((layer) => layer.frozenAt === void 0).length,
					frozen: rows.filter((layer) => layer.frozenAt !== void 0).length
				};
			}, [
				sessionLayers,
				draft.cwd,
				workspace
			]);
			/** 当前勾选/覆盖状态对应的保存结果。 */
			const savedOverridesRef = (0, react.useRef)(draft.overrides);
			savedOverridesRef.current = draft.overrides;
			const buildOverrides = (0, react.useCallback)(() => {
				if (workspace && data.data === void 0) return savedOverridesRef.current;
				const next = {};
				const skills = data.data?.skills ?? [];
				if (block.skills) next.skills = skillMode === "all" ? {
					mode: "all",
					enabled: [],
					disabled: skills.filter((skill) => skillChecks[skill.name] !== true).map((skill) => skill.name)
				} : {
					mode: "only",
					enabled: skills.filter((skill) => skillChecks[skill.name] === true).map((skill) => skill.name),
					disabled: []
				};
				if (block.mcp) {
					const disabledTools = {};
					for (const server of mcpServers) {
						const off = server.tools.filter((tool) => serverChecks[server.name] === false || toolChecks[server.name]?.[tool.name] === false).map((tool) => tool.name);
						if (off.length > 0) disabledTools[server.name] = off;
					}
					const names = mcpServers.map((server) => server.name);
					next.mcp = mcpMode === "all" ? {
						mode: "all",
						servers: [],
						disabled: names.filter((name) => serverChecks[name] === false),
						disabledTools
					} : {
						mode: "only",
						servers: names.filter((name) => serverChecks[name] !== false),
						disabled: [],
						disabledTools
					};
				}
				const projectReady = projectKey !== "" && initializedProjectRef.current === projectKey;
				if (workspace && projectReady && project?.root !== void 0 && project.fileHash !== void 0) {
					const started = projectSelectable.filter((item) => projectStarted[item.name] === true).map((item) => item.name);
					next.projectMcp = {
						root: project.root,
						fileHash: project.fileHash,
						started,
						connected: started.filter((name) => projectConnected[name] === true)
					};
				} else if (workspace && savedOverridesRef.current.projectMcp !== void 0) next.projectMcp = savedOverridesRef.current.projectMcp;
				if (block.agents) next.agentsMd = { disabled: disabledInstructionPaths(data.data?.agents ?? [], agentsEnabled) };
				return next;
			}, [
				block,
				data.data,
				skillMode,
				skillChecks,
				mcpMode,
				serverChecks,
				toolChecks,
				agentsEnabled,
				mcpServers,
				projectSelectable,
				workspace,
				project,
				projectKey,
				projectStarted,
				projectConnected
			]);
			const draftOverrides = (0, react.useMemo)(() => buildOverrides(), [buildOverrides]);
			const reportRef = (0, react.useRef)(onOverridesChange);
			reportRef.current = onOverridesChange;
			(0, react.useEffect)(() => {
				if (workspace && data.data === void 0) return;
				reportRef.current(draftOverrides);
			}, [
				draftOverrides,
				data.data,
				workspace
			]);
			/** 切换一块的「跟随 / 覆盖」；切到覆盖前先用当前生效值填充编辑态。 */
			const changeOverride = (key, next) => {
				if (next) syncBlock(key);
				setBlock((current) => ({
					...current,
					[key]: next
				}));
			};
			/** 当前显示值：覆盖态读本地编辑态，跟随态直接读合并结果（只读展示）。 */
			/** 当前展示的模式：覆盖态看本层选择，跟随态看合并结果。 */
			const shownSkillMode = block.skills ? skillMode : effective?.skills.mode ?? "all";
			const shownMcpMode = block.mcp ? mcpMode : effective?.mcp.mode ?? "all";
			const skillOn = (name) => block.skills ? skillChecks[name] === true : effective === void 0 ? true : isSkillOn(effective.skills, name);
			const serverOn = (name) => block.mcp ? serverChecks[name] !== false : effective === void 0 ? true : isServerOn(effective.mcp, name);
			const toolOn = (server, tool) => block.mcp ? serverChecks[server] !== false && toolChecks[server]?.[tool] !== false : effective === void 0 ? true : isToolOn(effective.mcp, server, tool);
			/** 来源被全局排除的文件：本层勾选无效，也不写进覆盖。 */
			const sourceExcludedPaths = (0, react.useMemo)(() => new Set((data.data?.agents ?? []).filter((file) => file.sourceExcluded === true).map((file) => file.displayPath)), [data.data?.agents]);
			const agentOn = (displayPath) => block.agents ? !sourceExcludedPaths.has(displayPath) && agentsEnabled[displayPath] !== false : !sourceExcludedPaths.has(displayPath) && !(effective?.agentsMd.disabled.includes(displayPath) ?? false);
			/** 跟随时说明内容来自哪里（能力方案 / 工作区层 / 全局层 / 默认）。 */
			const inheritSource = effective === void 0 ? t("empty") : effective.sources.planId !== null ? t("scope.sourcePlan", { plan: planNames.get(effective.sources.planId) ?? effective.sources.planId }) : workspace && effective.sources.globalLayer ? t("scope.sourceGlobal") : t("scope.sourceDefault");
			const followLabel = workspace ? t("scope.blockFollow") : t("scope.blockFollowGlobal");
			/** 应用 cwd：工作区层换目录后由 Host 重新推导 key。 */
			const applyCwd = (value) => onPatch({
				cwd: value,
				...workspace ? { key: "" } : {}
			});
			/** 一块的公共头部：标题 + 固定分段控件，紧挨着。 */
			const blockHead = (label, key) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: "dps-blockHead",
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h4", {
					className: "dps-subTitle",
					children: label
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(OverrideSegments, {
					t,
					active: block[key],
					followLabel,
					onChange: (next) => changeOverride(key, next)
				})]
			}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: "dps-hint",
				children: block[key] ? t("scope.overrideHint") : `${t("scope.followHint")} ${t("scope.followCurrent", { source: inheritSource })}`
			})] });
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: "dps-stack",
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Field, {
						label: t("scope.plan"),
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Select, {
							value: draft.planId,
							onChange: (planId) => onPatch({ planId }),
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
								value: "",
								children: workspace ? t("scope.planFollow") : t("scope.planNone")
							}), plans.map((plan) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
								value: plan.id,
								children: plan.name
							}, plan.id))]
						})
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Field, {
						label: t("scope.prompt"),
						hint: workspace ? t("scope.promptHint") : t("scope.promptGlobalHint"),
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Select, {
							value: draft.promptId,
							onChange: (promptId) => onPatch({ promptId }),
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
								value: "",
								children: workspace ? t("scope.promptFollow") : t("scope.promptNone")
							}), prompts.map((prompt) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
								value: prompt.id,
								children: prompt.name
							}, prompt.id))]
						})
					}),
					workspace ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Field, {
							label: t("scope.knownCwd"),
							children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "dps-rowWrap",
								children: [knownCwds.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "dps-muted",
									children: t("empty")
								}) : null, knownCwds.map((value) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
									size: "small",
									onClick: () => applyCwd(value),
									children: value
								}, value))]
							})
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Field, {
							label: "cwd",
							hint: t("scope.workspaceKeyHint"),
							children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(TextInput, {
								value: draft.cwd,
								onChange: applyCwd,
								placeholder: "/path/to/workspace"
							})
						}),
						cwd === void 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: "dps-hint",
							children: t("scope.cwdRequired")
						}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: "dps-hint",
							children: t("scope.affected", {
								open: affected.open,
								frozen: affected.frozen
							})
						})
					] }) : null,
					data.loading || merged.loading ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Loading, { t }) : null,
					data.error === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ErrorNotice, { message: data.error }),
					merged.error === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ErrorNotice, { message: merged.error }),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
						className: "dps-subsection",
						children: [blockHead(t("scope.sectionAgents"), "agents"), instructionGroups.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: "dps-muted",
							children: t("empty")
						}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: "dps-skillGroups",
							children: instructionGroups.map((group) => {
								const selectable = selectableInstructionFiles(group.files);
								const enabledCount = selectable.filter((file) => agentOn(file.displayPath)).length;
								return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
									className: "dps-skillGroup",
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
										className: "dps-skillGroupHead",
										children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Checkbox, {
											checked: selectable.length > 0 && enabledCount === selectable.length,
											indeterminate: enabledCount > 0 && enabledCount < selectable.length,
											disabled: !block.agents || selectable.length === 0,
											label: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
												className: "dps-skillGroupTitle",
												children: [group.step === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Badge, {
													tone: "brand",
													children: t("agents.step", { step: group.step })
												}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
													className: "dps-mono",
													children: group.source ?? t("agents.groupUnknown")
												})]
											}),
											onChange: (checked) => setAgentsEnabled((current) => toggleInstructionGroup(current, {
												...group,
												files: selectable
											}, checked))
										})
									}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
										className: "dps-skillGroupBody",
										children: group.files.map((file) => {
											const sourceExcluded = file.sourceExcluded === true;
											return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
												className: "dps-rowWrap",
												children: [
													/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Checkbox, {
														checked: sourceExcluded ? false : agentOn(file.displayPath),
														disabled: !block.agents || sourceExcluded,
														label: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
															className: "dps-mono",
															children: file.displayPath
														}),
														onChange: (checked) => setAgentsEnabled((current) => toggleLinkedInstruction(current, data.data?.agents ?? [], file.displayPath, checked))
													}),
													file.mergeLeader === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
														className: "dps-faint",
														children: t("session.agentsMdMerged", { count: (file.mergedWith?.length ?? 0) + 1 })
													}),
													sourceExcluded ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Badge, {
														tone: "warn",
														children: t("agents.excludedBadge")
													}) : null
												]
											}, file.displayPath);
										})
									})]
								}, group.key);
							})
						})]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
						className: "dps-subsection",
						children: [
							blockHead(t("scope.sectionSkills"), "skills"),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Field, {
								label: t("scope.skillMode"),
								children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Select, {
									value: shownSkillMode,
									disabled: !block.skills,
									onChange: (mode) => setSkillMode(mode === "only" ? "only" : "all"),
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
										value: "all",
										children: t("scope.modeAll")
									}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
										value: "only",
										children: t("scope.modeOnly")
									})]
								})
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)(SkillGroups, {
								t,
								groups: skillGroups,
								checkedOf: skillOn,
								onToggle: (name, checked) => setSkillChecks((current) => ({
									...current,
									[name]: checked
								})),
								onToggleGroup: (group, checked) => {
									const next = { ...skillChecks };
									for (const skill of group.skills) next[skill.name] = checked;
									setSkillChecks(next);
								},
								disabled: !block.skills,
								excludeMode: shownSkillMode === "all",
								showHints: true,
								empty: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
									className: "dps-muted",
									children: t("empty")
								})
							})
						]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
						className: "dps-subsection",
						children: [
							blockHead(t("scope.sectionMcp"), "mcp"),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Field, {
								label: t("scope.mcpMode"),
								children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Select, {
									value: shownMcpMode,
									disabled: !block.mcp,
									onChange: (mode) => setMcpMode(mode === "only" ? "only" : "all"),
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
										value: "all",
										children: t("scope.modeAll")
									}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
										value: "only",
										children: t("scope.modeOnly")
									})]
								})
							}),
							mcpServers.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: "dps-muted",
								children: t("plan.mcpEmpty")
							}) : null,
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: "dps-stack",
								children: mcpServers.map((server) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)(McpServerCard, {
									t,
									server,
									checked: serverOn(server.name),
									excludeMode: shownMcpMode === "all",
									checkedTool: (tool) => toolOn(server.name, tool.name),
									disabled: !block.mcp,
									onToggle: (checked) => setServerChecks((current) => ({
										...current,
										[server.name]: checked
									})),
									onToggleTool: (tool, checked) => setToolChecks((current) => ({
										...current,
										[server.name]: {
											...current[server.name],
											[tool.name]: checked
										}
									}))
								}, server.name))
							}),
							workspace && project !== void 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Field, {
								label: t("scope.projectMcp"),
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
										className: "dps-hint",
										children: t("scope.projectMcpHint")
									}),
									projectNeedsRestart ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
										className: "dps-hint dps-warnText",
										children: t("scope.projectMcpStale")
									}) : null,
									project.file === void 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
										className: "dps-muted",
										children: t("scope.projectMcpEmpty")
									}) : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: "dps-stack",
										children: [
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
												className: "dps-mono dps-faint",
												title: project.file,
												children: project.file
											}),
											project.items.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
												className: "dps-muted",
												children: t("scope.projectMcpEmpty")
											}) : null,
											project.items.map((item) => {
												const registered = registeredNames.has(item.name);
												const selectable = !registered && item.status !== "unsupported";
												const started = projectStarted[item.name] === true;
												const configStatus = registered ? {
													tone: "warn",
													label: t("session.projectMcpStatus.conflict")
												} : item.status === "unsupported" ? {
													tone: "warn",
													label: t("session.projectMcpStatus.unsupported")
												} : void 0;
												return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
													className: "dps-rowWrap",
													children: [
														selectable ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Checkbox, {
															checked: started,
															disabled: locked,
															title: t("scope.projectMcpStartHint"),
															label: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", { children: [
																/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
																	className: "dps-faint",
																	children: t("scope.projectMcpStart")
																}),
																" ",
																/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
																	className: "dps-mono",
																	children: item.name
																})
															] }),
															onChange: (checked) => {
																setProjectStarted((current) => ({
																	...current,
																	[item.name]: checked
																}));
																if (checked) setProjectNeedsRestart(false);
																if (!checked) setProjectConnected((current) => ({
																	...current,
																	[item.name]: false
																}));
															}
														}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Checkbox, {
															checked: started && projectConnected[item.name] === true,
															disabled: locked || !started,
															title: t("scope.projectMcpConnectHint"),
															label: t("scope.projectMcpConnect"),
															onChange: (checked) => setProjectConnected((current) => ({
																...current,
																[item.name]: checked
															}))
														})] }) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
															className: "dps-mono",
															children: item.name
														}),
														/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Badge, { children: item.transport }),
														/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
															className: "dps-faint",
															title: item.target,
															children: item.target
														}),
														configStatus === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Badge, {
															tone: configStatus.tone,
															title: t("scope.projectMcpConnectionHint"),
															children: configStatus.label
														}),
														registered ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
															className: "dps-faint",
															children: t("scope.projectMcpConflictHint")
														}) : null,
														item.status === "unsupported" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
															className: "dps-faint",
															children: t("scope.projectMcpUnsupportedHint")
														}) : null
													]
												}, item.name);
											})
										]
									}),
									project.enabled ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
										className: "dps-hint",
										children: t("scope.projectMcpDisabled")
									})
								]
							}) : null
						]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "dps-rowWrap",
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
								onClick: () => setPreviewOpen(true),
								disabled: workspace && cwd === void 0,
								children: t("session.preview")
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
								onClick: () => setInstructionPreviewOpen(true),
								disabled: workspace && cwd === void 0,
								children: t("session.instructionPreview")
							}),
							workspace && cwd === void 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: "dps-faint",
								children: t("scope.cwdRequired")
							}) : null
						]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(InstructionPreview, {
						t,
						open: instructionPreviewOpen,
						onClose: () => setInstructionPreviewOpen(false),
						...workspace && cwd !== void 0 ? { cwd } : {},
						disabled: block.agents ? disabledInstructionPaths(data.data?.agents ?? [], agentsEnabled) : effective?.agentsMd.disabled ?? []
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Preview, {
						t,
						open: previewOpen,
						onClose: () => setPreviewOpen(false),
						subject: workspace ? draft.cwd : t("scope.global"),
						scope: draft.scope,
						...draft.scope === "global" ? { layerKey: "global" } : { layerKey: draft.key.trim() },
						...cwd === void 0 ? {} : { cwd },
						draftPromptId: draft.promptId === "" ? null : draft.promptId,
						overrides: draftOverrides
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Toast, { message: toast })
				]
			});
		}
		// src/client/pager.ts
		/**
		* 列表分页纯逻辑：页码序列与边界收敛。
		*
		* 「作用域」与「Skills 市场」两个列表共用，保证页码省略规则、最大/最小页处理
		* 与每页条数选项完全一致；UI 在 `components/Pager.tsx`。
		*
		* @module dsh-prompt-scope/client/pager
		*/
		/** 分页控件提供的每页条数选项。 */
		const PAGER_PAGE_SIZES = [
			10,
			20,
			50
		];
		/** 把页码收敛到 1..totalPages 的整数。 */
		function clampPage(page, totalPages) {
			const safeTotal = Math.max(1, Math.trunc(totalPages));
			return Math.min(Math.max(Number.isFinite(page) ? Math.trunc(page) : 1, 1), safeTotal);
		}
		/** 分页页码序列：首页、末页、当前页附近，省略处用 … 表示。 */
		function buildPages(current, total) {
			const pages = [.../* @__PURE__ */ new Set([
				1,
				2,
				3,
				4,
				5,
				total - 1,
				total,
				current - 2,
				current - 1,
				current,
				current + 1,
				current + 2
			])].filter((page) => page >= 1 && page <= total).sort((left, right) => left - right);
			const result = [];
			let previous = 0;
			for (const page of pages) {
				if (previous !== 0 && page - previous > 1) result.push("…");
				result.push(page);
				previous = page;
			}
			return result;
		}
		// src/client/components/Pager.tsx
		/**
		* 列表分页控件：页码、上一页/下一页、每页条数与跳页输入。
		*
		* 作用域列表与 Skills 市场共用同一套控件与样式（`dps-scopePager*`），
		* 避免两处分页交互、页码省略规则和每页条数选项各自演化。
		*
		* @module dsh-prompt-scope/client/components/Pager
		*/
		/** 共享分页控件。 */
		function Pager(props) {
			const { t, pageSize, onPageChange, onPageSizeChange } = props;
			const totalPages = Math.max(1, Math.trunc(props.totalPages));
			const currentPage = clampPage(props.page, totalPages);
			const [jump, setJump] = (0, react.useState)(String(currentPage));
			(0, react.useEffect)(() => {
				setJump(String(currentPage));
			}, [currentPage]);
			const pages = (0, react.useMemo)(() => buildPages(currentPage, totalPages), [currentPage, totalPages]);
			if (totalPages <= 1) return null;
			const goToPage = (target) => {
				onPageChange(clampPage(target, totalPages));
			};
			const commitJump = () => {
				if (jump.trim() === "" || !Number.isFinite(Number(jump))) {
					setJump(String(currentPage));
					return;
				}
				goToPage(Number(jump));
			};
			const options = props.pageSizeOptions ?? PAGER_PAGE_SIZES;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: "dps-scopePager",
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
						type: "button",
						className: "dps-scopePagerBtn",
						disabled: currentPage <= 1,
						"aria-label": t("pager.prevPage"),
						title: t("pager.prevPage"),
						onClick: () => goToPage(currentPage - 1),
						children: "‹"
					}),
					pages.map((item, index) => typeof item === "number" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
						type: "button",
						className: item === currentPage ? "dps-scopePagerBtn dps-scopePagerBtnOn" : "dps-scopePagerBtn",
						"aria-current": item === currentPage ? "page" : void 0,
						onClick: () => goToPage(item),
						children: item
					}, item) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: "dps-scopePagerGap",
						children: "…"
					}, `gap-${index}`)),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
						type: "button",
						className: "dps-scopePagerBtn",
						disabled: currentPage >= totalPages,
						"aria-label": t("pager.nextPage"),
						title: t("pager.nextPage"),
						onClick: () => goToPage(currentPage + 1),
						children: "›"
					}),
					onPageSizeChange === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
						className: "dps-scopePagerSize",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("select", {
							className: "dps-select dps-scopePageSize",
							"aria-label": t("pager.rowsPerPage"),
							value: pageSize,
							onChange: (event) => onPageSizeChange(Number(event.target.value)),
							children: options.map((size) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
								value: size,
								children: size
							}, size))
						}), t("pager.rowsPerPage")]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
						className: "dps-scopePagerJump",
						children: [
							t("pager.jumpTo"),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
								className: "dps-input dps-scopeJumpInput",
								type: "number",
								min: 1,
								max: totalPages,
								value: jump,
								"aria-label": t("pager.jumpTo"),
								onChange: (event) => setJump(event.target.value),
								onBlur: commitJump,
								onKeyDown: (event) => {
									if (event.key === "Enter") commitJump();
								}
							}),
							t("pager.page")
						]
					})
				]
			});
		}
		// src/client/components/ScopeManager.tsx
		/**
		* 作用域管理（管理界面「作用域」页签）。
		*
		* 三层作用域 global / workspace / session，优先级 session > workspace > global
		* （requirements FR-4）。页面展示 Host 的 `overview` 结果，编辑与清除分别走
		* `layer.set` / `layer.clear`；workspace 层的 key 按设计用 `sha1(cwd)` 前 16 位，
		* 浏览器可用 WebCrypto 时本地推导，不可用时允许手填。
		*
		* @module dsh-prompt-scope/client/components/ScopeManager
		*/
		/** 作用域下拉与列表分组的顺序：由具体到通用。 */
		const SCOPE_ORDER = [
			"session",
			"workspace",
			"global"
		];
		/**
		* 判定为「接管失败」所需的持续时长。
		*
		* 瞬时未接管是正常时序：宿主先写注册表、再串行派发 `agent/created`，
		* 排在前面的监听器可能 await 落盘，窗口可达数百毫秒。持续超过该阈值仍未被接管，
		* 才说明装配失败或补绑空转，值得在界面上告警。
		*/
		const TAKEOVER_FAILURE_MS = 3e3;
		/**
		* 跟踪「运行中但未接管」持续超阈值的会话。
		*
		* 正常窗口只有几百毫秒，因此短时间内出现不算故障、不打扰用户；
		* 只有跨过一次刷新仍然未接管，才判定为异常。
		*
		* @param activeIds - 宿主注册表里的存活会话。
		* @param boundIds - 已被本插件接管的会话。
		* @returns 确认接管失败的会话 id。
		*/
		function useStaleLiveOnly(activeIds, boundIds) {
			const sinceRef = (0, react.useRef)(/* @__PURE__ */ new Map());
			const [stale, setStale] = (0, react.useState)(() => /* @__PURE__ */ new Set());
			const signature = (0, react.useMemo)(() => `${[...activeIds].sort().join(",")}|${[...boundIds].sort().join(",")}`, [activeIds, boundIds]);
			(0, react.useEffect)(() => {
				const since = sinceRef.current;
				const now = Date.now();
				for (const id of activeIds) {
					if (boundIds.has(id)) {
						since.delete(id);
						continue;
					}
					if (!since.has(id)) since.set(id, now);
				}
				for (const id of [...since.keys()]) if (!activeIds.has(id) || boundIds.has(id)) since.delete(id);
				const deadline = Date.now() - TAKEOVER_FAILURE_MS;
				const settle = () => {
					const next = /* @__PURE__ */ new Set();
					for (const [id, at] of since) if (at <= deadline) next.add(id);
					setStale(next);
				};
				settle();
				if (since.size === 0) return void 0;
				const timer = setTimeout(settle, TAKEOVER_FAILURE_MS);
				return () => clearTimeout(timer);
			}, [signature]);
			return stale;
		}
		/** 分组说明文案。 */
		const GROUP_HINT_KEY = {
			session: "scope.group.sessionHint",
			workspace: "scope.group.workspaceHint",
			global: "scope.group.globalHint"
		};
		/** 空列表常量：服务缺失时保持稳定引用。 */
		const EMPTY_SESSION_LIST = {
			ids: [],
			byId: {}
		};
		const EMPTY_WORKSPACE_LIST = { items: [] };
		const EMPTY_AGENTS = [];
		const EMPTY_LAYERS = [];
		/** 读取会话列表快照并在宿主列表变化时刷新。 */
		function useSessionList(sessions) {
			const [version, setVersion] = (0, react.useState)(0);
			(0, react.useEffect)(() => {
				if (sessions === void 0) return;
				return sessions.list.subscribe(() => setVersion((value) => value + 1));
			}, [sessions]);
			return sessions?.list.getSnapshot() ?? EMPTY_SESSION_LIST;
		}
		/** 读取工作区列表快照并在宿主列表变化时刷新。 */
		function useWorkspaceList(workspaces) {
			const [version, setVersion] = (0, react.useState)(0);
			(0, react.useEffect)(() => {
				if (workspaces === void 0) return;
				return workspaces.list.subscribe(() => setVersion((value) => value + 1));
			}, [workspaces]);
			return workspaces?.list.getSnapshot() ?? EMPTY_WORKSPACE_LIST;
		}
		/** 去掉目录尾部斜杠，便于把作用域 cwd 与工作区 path 对齐。 */
		function normalizeDirectory(path) {
			if (path === void 0) return void 0;
			const trimmed = path.replace(/\/+$/, "");
			return trimmed === "" ? "/" : trimmed;
		}
		/** 可打开目标的标题按钮。 */
		function ScopeTitleButton(props) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
				type: "button",
				className: "dps-scopeTitleLink",
				title: props.hint,
				onClick: props.onClick,
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					className: "dps-scopeRowTitle",
					children: props.title
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
					name: "external",
					size: 11
				})]
			});
		}
		/**
		* 全局层的创建入口：全局层只有一个，缺省时在页面中间放一个醒目的「+」。
		*
		* 不复用「新增作用域层」表单：那份表单还允许再选一个作用域，而全局层没有「选哪一份」的余地。
		*/
		function GlobalCreateCard(props) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
				type: "button",
				className: "dps-globalCreate",
				disabled: props.disabled,
				title: props.disabled ? props.t("session.locked") : void 0,
				onClick: props.onClick,
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: "dps-globalCreatePlus",
						"aria-hidden": "true",
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
							name: "plus",
							size: 22
						})
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: "dps-globalCreateTitle",
						children: props.t("scope.globalCreate")
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: "dps-globalCreateHint",
						children: props.t("scope.globalCreateHint")
					})
				]
			});
		}
		/** 作用域中文名对应的 locale key。 */
		const SCOPE_LABEL_KEY = {
			session: "scope.session",
			workspace: "scope.workspace",
			global: "scope.global"
		};
		/** 会话 id 的短展示形式：去掉 `session-` 前缀，保留前 8 位。 */
		function shortSessionId(key) {
			const core = key.startsWith("session-") ? key.slice(8) : key;
			return core.length > 12 ? `${core.slice(0, 8)}…` : core;
		}
		/** 把已存在的层转成草稿。 */
		function draftOfLayer(layer) {
			const overrides = { ...layer.overrides ?? {} };
			delete overrides.promptAppend;
			return {
				scope: layer.scope === "global" ? "global" : "workspace",
				key: layer.key,
				cwd: layer.cwd ?? "",
				planId: layer.planId ?? "",
				promptId: layer.promptId ?? "",
				overrides
			};
		}
		/** 新建草稿。 */
		function emptyDraft(scope) {
			return {
				scope,
				key: scope === "global" ? "global" : "",
				cwd: "",
				planId: "",
				promptId: "",
				overrides: {}
			};
		}
		/** 作用域页签。 */
		function ScopeManager(props) {
			const { t, sessions: sessions$1, workspaces, openSession, openWorkspace } = props;
			const locked = useLocked();
			const [draft, setDraft] = (0, react.useState)(null);
			const [saving, setSaving] = (0, react.useState)(false);
			const [actionError, setActionError] = (0, react.useState)(void 0);
			const [confirm, setConfirm] = (0, react.useState)(void 0);
			/** 已删除会话的清理确认；存待清理的会话 id，单条与批量共用。 */
			const [orphanConfirm, setOrphanConfirm] = (0, react.useState)(void 0);
			/** 已删除会话清单弹窗：列表与批量操作都放在弹窗里，展开时不推挤主列表。 */
			const [orphanOpen, setOrphanOpen] = (0, react.useState)(false);
			const [busy, setBusy] = (0, react.useState)(false);
			const [toast, showToast] = useToast();
			const [scopeTab, setScopeTab] = (0, react.useState)("session");
			const [page, setPage] = (0, react.useState)(1);
			const [pageSize, setPageSize] = (0, react.useState)(10);
			const load = (0, react.useCallback)(async () => {
				const [overviewResult, planResult, promptResult] = await Promise.all([
					overview(),
					plans.list(),
					prompts.list()
				]);
				if (!overviewResult.ok) throw new Error(failureText(overviewResult, t));
				if (!planResult.ok) throw new Error(failureText(planResult, t));
				if (!promptResult.ok) throw new Error(failureText(promptResult, t));
				return {
					layers: [...overviewResult.layers].sort((left, right) => {
						const byScope = SCOPE_ORDER.indexOf(left.scope) - SCOPE_ORDER.indexOf(right.scope);
						return byScope !== 0 ? byScope : right.updatedAt.localeCompare(left.updatedAt);
					}),
					agents: overviewResult.agents,
					plans: planResult.items,
					prompts: promptResult.items,
					...overviewResult.reconcile !== void 0 ? { reconcile: overviewResult.reconcile } : {}
				};
			}, [t]);
			const state = useAsync(load, [load]);
			const data = state.data;
			const planNames = (0, react.useMemo)(() => {
				const names = /* @__PURE__ */ new Map();
				for (const plan of data?.plans ?? []) names.set(plan.id, plan.name);
				return names;
			}, [data?.plans]);
			const promptNames = (0, react.useMemo)(() => {
				const names = /* @__PURE__ */ new Map();
				for (const prompt of data?.prompts ?? []) names.set(prompt.id, prompt.name);
				return names;
			}, [data?.prompts]);
			const knownCwds = (0, react.useMemo)(() => {
				const cwds = /* @__PURE__ */ new Set();
				for (const agent of data?.agents ?? []) if (agent.cwd !== void 0) cwds.add(agent.cwd);
				for (const layer of data?.layers ?? []) if (layer.cwd !== void 0) cwds.add(layer.cwd);
				return [...cwds];
			}, [data?.agents, data?.layers]);
			const sessionList = useSessionList(sessions$1);
			const sessionTitles = (0, react.useMemo)(() => {
				const titles = /* @__PURE__ */ new Map();
				for (const id of sessionList.ids) {
					const row = sessionList.byId[id];
					if (row !== void 0) titles.set(id, row.displayTitle ?? row.title ?? id);
				}
				return titles;
			}, [sessionList]);
			const agents = data?.agents ?? EMPTY_AGENTS;
			const activeSessionIds = (0, react.useMemo)(() => new Set(agents.map((agent) => agent.sessionId)), [agents]);
			const boundSessionIds = (0, react.useMemo)(() => new Set(agents.filter((agent) => agent.bound === true).map((agent) => agent.sessionId)), [agents]);
			const liveOnlySessionIds = useStaleLiveOnly(activeSessionIds, boundSessionIds);
			const titleOfSession = (0, react.useCallback)((id) => sessionTitles.get(id) ?? id, [sessionTitles]);
			const workspaceList = useWorkspaceList(workspaces);
			const workspaceByPath = (0, react.useMemo)(() => {
				const rows = /* @__PURE__ */ new Map();
				for (const row of workspaceList.items) {
					const path = normalizeDirectory(row.path);
					if (path === void 0) continue;
					rows.set(path, {
						workspaceId: row.workspaceId,
						title: row.title
					});
				}
				return rows;
			}, [workspaceList]);
			const openWorkspaceFor = (workspaceId) => {
				if (openWorkspace === void 0) return;
				openWorkspace(workspaceId).catch((error) => {
					const message = error instanceof Error ? error.message : String(error);
					showToast(t("scope.openWorkspaceFailed", { error: message }));
				});
			};
			const workspaceLayerByPath = (0, react.useMemo)(() => {
				const rows = /* @__PURE__ */ new Map();
				for (const layer of data?.layers ?? []) {
					if (layer.scope !== "workspace") continue;
					const path = normalizeDirectory(layer.cwd);
					if (path !== void 0) rows.set(path, layer);
				}
				return rows;
			}, [data?.layers]);
			const globalLayer = (0, react.useMemo)(() => (data?.layers ?? []).find((layer) => layer.scope === "global"), [data?.layers]);
			/** 会话层已物化快照且未显式绑定方案时，说明它继承的是哪一层。 */
			const inheritedPlanLabel = (0, react.useCallback)((session) => {
				if (session.planId !== null || session.snapshot === void 0) return void 0;
				const path = normalizeDirectory(session.cwd);
				const workspacePlanId = path === void 0 ? null : workspaceLayerByPath.get(path)?.planId ?? null;
				if (workspacePlanId !== null) return t("scope.planInherited", {
					scope: t(SCOPE_LABEL_KEY.workspace),
					plan: planNames.get(workspacePlanId) ?? workspacePlanId
				});
				if (globalLayer?.planId !== null && globalLayer?.planId !== void 0) return t("scope.planInherited", {
					scope: t(SCOPE_LABEL_KEY.global),
					plan: planNames.get(globalLayer.planId) ?? globalLayer.planId
				});
				return t("scope.planSnapshotNone");
			}, [
				globalLayer,
				planNames,
				t,
				workspaceLayerByPath
			]);
			/** 会话层未指定人设档案时的继承来源（与能力方案同一继承规则）。 */
			const inheritedPromptLabel = (0, react.useCallback)((session) => {
				if (session.promptId !== null && session.promptId !== void 0) return void 0;
				if (session.snapshot === void 0) return void 0;
				const path = normalizeDirectory(session.cwd);
				const workspacePromptId = path === void 0 ? null : workspaceLayerByPath.get(path)?.promptId ?? null;
				if (workspacePromptId !== null) return t("scope.promptInherited", {
					scope: t(SCOPE_LABEL_KEY.workspace),
					prompt: promptNames.get(workspacePromptId) ?? workspacePromptId
				});
				const globalPromptId = globalLayer?.promptId ?? null;
				if (globalPromptId !== null) return t("scope.promptInherited", {
					scope: t(SCOPE_LABEL_KEY.global),
					prompt: promptNames.get(globalPromptId) ?? globalPromptId
				});
				return t("scope.promptNone");
			}, [
				globalLayer,
				promptNames,
				t,
				workspaceLayerByPath
			]);
			/** 修改草稿字段。 */
			const patchDraft = (patch) => {
				setDraft((current) => current === null ? current : {
					...current,
					...patch
				});
			};
			/** 关闭编辑弹层；保存中不允许关闭。 */
			const closeDraft = () => {
				if (saving) return;
				setDraft(null);
			};
			/** 打开全局层的创建草稿：全局层只有一个，入口是空状态里的「+」。 */
			const createGlobal = () => {
				setActionError(void 0);
				setDraft(emptyDraft("global"));
			};
			/** 保存草稿：overrides 由结构化面板按「跟随 / 覆盖」状态构造。 */
			const saveDraft = async (overrides) => {
				if (draft === null) return;
				setActionError(void 0);
				const cwd = draft.cwd.trim();
				const key = draft.scope === "global" ? "global" : draft.key.trim();
				const hostDerivesKey = draft.scope === "workspace" && cwd !== "" && key === "";
				if (key === "" && !hostDerivesKey) {
					setActionError(t("scope.keyRequired"));
					return;
				}
				const payload = {
					scope: draft.scope,
					...key === "" ? {} : { key },
					planId: draft.planId === "" ? null : draft.planId,
					promptId: draft.promptId === "" ? null : draft.promptId,
					...Object.keys(overrides).length === 0 ? {} : { overrides },
					...draft.scope === "workspace" && cwd !== "" ? { cwd } : {}
				};
				setSaving(true);
				const result = await callApi(layers.set(payload), (failure) => setActionError(failureText(failure, t)));
				setSaving(false);
				if (result === void 0) return;
				setDraft(null);
				state.reload();
				showToast(t("scope.saved"));
			};
			/** 清除作用域层。 */
			const clearLayer = async (scope, key) => {
				setBusy(true);
				const result = await callApi(layers.clear(scope, key), (failure) => setActionError(failureText(failure, t)));
				setBusy(false);
				setConfirm(void 0);
				if (result === void 0) return;
				state.reload();
				showToast(t("scope.clearDone"));
			};
			/** 清理被 Host 跳过时按原因给出可操作的提示。 */
			const orphanSkipText = (reason) => reason === "running" ? t("scope.orphanSkipRunning") : reason === "exists" ? t("scope.orphanSkipExists") : reason === "missing" ? t("scope.orphanSkipMissing") : t("scope.orphanNothing");
			/**
			* 清理已删除会话留下的会话层。
			*
			* Host 会重新对账并拒绝仍在的会话；客户端只负责收集用户勾选/点击的 id。
			*/
			const pruneOrphans = async (ids) => {
				setBusy(true);
				setActionError(void 0);
				const result = await callApi(sessions.prune(ids), (failure) => setActionError(failureText(failure, t)));
				setBusy(false);
				setOrphanConfirm(void 0);
				if (result === void 0) return;
				state.reload();
				if (result.cleaned.length === 0) {
					showToast(orphanSkipText(result.skipped?.[0]?.reason));
					return;
				}
				showToast(result.skipped === void 0 || result.skipped.length === 0 ? t("scope.orphanCleared", { count: result.cleaned.length }) : t("scope.orphanClearedPartial", {
					count: result.cleaned.length,
					skipped: result.skipped.length
				}));
			};
			const layerItems = data?.layers ?? EMPTY_LAYERS;
			const updatedDesc = (left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.key.localeCompare(left.key);
			const orphanRows = (0, react.useMemo)(() => layerItems.filter((layer) => layer.scope === "session" && layer.orphaned === true && !activeSessionIds.has(layer.key)).sort(updatedDesc), [layerItems, activeSessionIds]);
			const orphanIds = (0, react.useMemo)(() => new Set(orphanRows.map((layer) => layer.key)), [orphanRows]);
			const knownLayerItems = (0, react.useMemo)(() => layerItems.filter((layer) => !(layer.scope === "session" && orphanIds.has(layer.key))), [layerItems, orphanIds]);
			const liveRows = (0, react.useMemo)(() => {
				const configured = new Set(knownLayerItems.filter((layer) => layer.scope === "session").map((layer) => layer.key));
				return agents.filter((agent) => agent.bound === true && !configured.has(agent.sessionId)).map((agent) => ({
					kind: "live",
					agent
				}));
			}, [agents, knownLayerItems]);
			const activeCounts = {
				session: 0,
				workspace: 0,
				global: 0
			};
			for (const layer of knownLayerItems) activeCounts[layer.scope] += 1;
			activeCounts.session += liveRows.length;
			const counts = {
				...activeCounts,
				session: activeCounts.session + orphanRows.length
			};
			const activeScope = scopeTab;
			const activeRows = activeScope === "session" ? [...liveRows, ...knownLayerItems.filter((layer) => layer.scope === "session").sort(updatedDesc).map((layer) => ({
				kind: "layer",
				layer
			}))] : knownLayerItems.filter((layer) => layer.scope === activeScope).sort(updatedDesc).map((layer) => ({
				kind: "layer",
				layer
			}));
			const totalRows = layerItems.length + liveRows.length;
			const totalPages = Math.max(1, Math.ceil(activeRows.length / pageSize));
			const currentPage = Math.min(page, totalPages);
			const pageRows = activeRows.slice((currentPage - 1) * pageSize, currentPage * pageSize);
			const initialScopeReady = (0, react.useRef)(false);
			(0, react.useEffect)(() => {
				if (initialScopeReady.current || totalRows === 0) return;
				initialScopeReady.current = true;
				if (counts[scopeTab] !== 0) return;
				const first = SCOPE_ORDER.find((scope) => counts[scope] > 0);
				if (first !== void 0) setScopeTab(first);
			}, [
				counts,
				scopeTab,
				totalRows
			]);
			(0, react.useEffect)(() => {
				setPage(1);
			}, [activeScope, pageSize]);
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(TabPage, { children: [
				locked ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					className: "dps-notice dps-noticeWarn",
					children: t("session.locked")
				}) : null,
				actionError === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ErrorNotice, { message: actionError }),
				state.error === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(ErrorNotice, { message: t("scope.loadFailed", { error: state.error }) }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
					onClick: state.reload,
					children: t("retry")
				})] }),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Modal, {
					open: draft !== null,
					title: draft === null ? "" : draft.scope === "global" && globalLayer === void 0 ? t("scope.globalCreate") : t("scope.editLayer"),
					subtitle: draft === null ? void 0 : t(SCOPE_LABEL_KEY[draft.scope]),
					className: "dps-modalWide",
					onClose: closeDraft,
					footer: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
						onClick: closeDraft,
						disabled: saving,
						children: t("cancel")
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
						variant: "primary",
						onClick: () => {
							if (draft !== null) saveDraft(draft.overrides);
						},
						disabled: saving || locked,
						children: saving ? t("saving") : t("save")
					})] }),
					children: draft === null ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "dps-stack",
						children: [actionError === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ErrorNotice, { message: actionError }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(LayerEditor, {
							t,
							draft,
							plans: data?.plans ?? [],
							prompts: data?.prompts ?? [],
							sessionLayers: data?.layers ?? [],
							knownCwds,
							locked,
							onPatch: patchDraft,
							onOverridesChange: (overrides) => patchDraft({ overrides })
						})]
					})
				}),
				state.loading ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Loading, { t }) : null,
				!state.loading && totalRows === 0 && draft === null ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(GlobalCreateCard, {
					t,
					disabled: locked,
					onClick: createGlobal
				}) : null,
				totalRows === 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					className: "dps-scopeTabs",
					role: "tablist",
					"aria-label": t("scope.scope"),
					children: SCOPE_ORDER.map((scope) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
						type: "button",
						role: "tab",
						"aria-selected": activeScope === scope,
						className: activeScope === scope ? "dps-scopeTab dps-scopeTabActive" : "dps-scopeTab",
						onClick: () => {
							setScopeTab(scope);
							setDraft(null);
						},
						children: [
							t(SCOPE_LABEL_KEY[scope]),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: "dps-scopeTabCount",
								children: activeCounts[scope]
							}),
							scope === "session" && orphanRows.length > 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
								className: "dps-scopeTabCount dps-scopeTabCountOrphan",
								title: t("scope.orphanTabHint", { count: orphanRows.length }),
								children: ["+", orphanRows.length]
							}) : null
						]
					}, scope))
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: "dps-panelSection",
					children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("h3", {
							className: "dps-panelSectionTitle",
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: "dps-sectionIcon",
								children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
									name: "scope",
									size: 15
								})
							}), t("scope.itemTitle", { scope: t(SCOPE_LABEL_KEY[activeScope]) })] }), activeScope === "workspace" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
								variant: "primary",
								size: "small",
								disabled: locked,
								title: locked ? t("session.locked") : void 0,
								onClick: () => {
									setActionError(void 0);
									setDraft(emptyDraft("workspace"));
								},
								children: t("scope.newLayer")
							}) : null]
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: "dps-hint",
							children: t(GROUP_HINT_KEY[activeScope])
						}),
						activeScope === "session" && data?.reconcile === "unknown" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
							className: "dps-hint",
							children: t("scope.orphanUnknown")
						}) : null,
						activeRows.length === 0 ? activeScope === "global" ? draft === null ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(GlobalCreateCard, {
							t,
							disabled: locked,
							onClick: createGlobal
						}) : null : activeScope === "session" && orphanRows.length > 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: "dps-hint",
							children: t("scope.orphanOnly")
						}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(EmptyState, {
							title: t("scope.empty"),
							hint: t("scope.emptyHint")
						}) : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: "dps-scopeRows",
							children: pageRows.map((row) => {
								const layer = row.kind === "layer" ? row.layer : void 0;
								const live = row.kind === "live" ? row.agent : void 0;
								const scope = row.kind === "layer" ? row.layer.scope : "session";
								const key = row.kind === "layer" ? row.layer.key : row.agent.sessionId;
								const rowCwd = layer?.cwd ?? live?.cwd;
								const workspace = scope === "workspace" ? workspaceByPath.get(normalizeDirectory(layer?.cwd ?? key) ?? "") : void 0;
								const title = scope === "session" ? titleOfSession(key) : scope === "workspace" ? workspace?.title ?? layer?.cwd ?? key : t("scope.globalDefault");
								const inheritedPlan = scope === "session" && layer !== void 0 ? inheritedPlanLabel(layer) : void 0;
								const planLabel = inheritedPlan ?? (layer === void 0 || layer.planId === null ? t("scope.planNone") : planNames.get(layer.planId) ?? layer.planId);
								const promptLabel = layer === void 0 ? t("scope.promptNone") : layer.promptId !== null && layer.promptId !== void 0 ? promptNames.get(layer.promptId) ?? layer.promptId : scope === "session" ? inheritedPromptLabel(layer) ?? t("scope.promptNone") : scope === "workspace" ? globalLayer?.promptId !== null && globalLayer?.promptId !== void 0 ? t("scope.promptInherited", {
									scope: t(SCOPE_LABEL_KEY.global),
									prompt: promptNames.get(globalLayer.promptId) ?? globalLayer.promptId
								}) : t("scope.promptFollow") : t("scope.promptNone");
								const bound = scope === "session" && boundSessionIds.has(key);
								const liveOnly = scope === "session" && !bound && liveOnlySessionIds.has(key);
								return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("article", {
									className: layer === void 0 ? "dps-scopeRow dps-scopeRowLive" : "dps-scopeRow",
									title: key,
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: "dps-scopeRowLine",
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
											className: "dps-scopeRowTitleLine",
											children: [
												scope === "session" && openSession !== void 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ScopeTitleButton, {
													title,
													hint: t("scope.openSession"),
													onClick: () => openSession(key)
												}) : scope === "workspace" && workspace !== void 0 && openWorkspace !== void 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ScopeTitleButton, {
													title,
													hint: t("scope.openWorkspace"),
													onClick: () => openWorkspaceFor(workspace.workspaceId)
												}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
													className: "dps-scopeRowTitle",
													children: title
												}),
												bound ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
													className: "dps-scopeBadge dps-scopeBadgeLive",
													children: t("scope.running")
												}) : null,
												liveOnly ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
													className: "dps-scopeBadge dps-scopeBadgeWarn",
													title: t("scope.liveOnlyHint"),
													children: t("scope.liveOnly")
												}) : null,
												layer === void 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
													className: "dps-scopeBadge",
													title: t("scope.notSavedHint"),
													children: t("scope.notSaved")
												}) : null
											]
										}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
											className: "dps-scopeRowActions",
											children: [scope === "session" ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Button, {
												size: "tiny",
												onClick: () => {
													setActionError(void 0);
													setDraft(draftOfLayer(layer));
												},
												children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
													name: "edit",
													size: 12
												}), t("edit")]
											}), layer === void 0 || scope === "session" ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(IconButton, {
												icon: "trash",
												label: t("scope.clear"),
												danger: true,
												disabled: locked,
												onClick: () => setConfirm({
													scope: layer.scope,
													key: layer.key
												})
											})]
										})]
									}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: "dps-scopeRowMeta",
										children: [
											rowCwd === void 0 || scope === "workspace" ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
												name: "folder",
												size: 11
											}), rowCwd] }),
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
												className: layer === void 0 || layer.planId === null && inheritedPlan === void 0 ? "dps-scopePlan dps-scopePlanNone" : "dps-scopePlan",
												children: planLabel
											}),
											/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
												className: "dps-scopePlan",
												children: [
													t("scope.prompt"),
													": ",
													promptLabel
												]
											}),
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
												className: "dps-scopeTime",
												title: scope === "session" ? t("scope.configUpdatedAtHint") : void 0,
												children: layer === void 0 ? t("scope.notSaved") : scope === "session" ? t("scope.configUpdatedAt", { time: formatTime(layer.updatedAt, t) }) : formatTime(layer.updatedAt, t)
											})
										]
									})]
								}, `${scope}-${key}`);
							})
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Pager, {
							page: currentPage,
							totalPages,
							pageSize,
							onPageChange: setPage,
							onPageSizeChange: setPageSize,
							t
						})] }),
						activeScope === "session" && orphanRows.length > 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "dps-orphanToolbar",
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Button, {
								size: "small",
								onClick: () => setOrphanOpen(true),
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
									name: "archive",
									size: 13
								}), t("scope.orphanGroup", { count: orphanRows.length })]
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: "dps-hint",
								children: t("scope.orphanHint")
							})]
						}) : null
					]
				})] }),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Modal, {
					open: orphanOpen,
					title: t("scope.orphanGroup", { count: orphanRows.length }),
					subtitle: t("scope.orphanHint"),
					onClose: () => setOrphanOpen(false),
					footer: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
						onClick: () => setOrphanOpen(false),
						children: t("close")
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
						variant: "danger",
						disabled: locked || orphanRows.length === 0,
						onClick: () => setOrphanConfirm({ ids: orphanRows.map((layer) => layer.key) }),
						children: t("scope.orphanClearAll")
					})] }),
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: "dps-stack",
						children: orphanRows.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(EmptyState, { title: t("scope.orphanOnly") }) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: "dps-scopeRows",
							children: orphanRows.map((layer) => {
								const inherited = inheritedPlanLabel(layer);
								const planLabel = inherited ?? (layer.planId === null ? t("scope.planNone") : planNames.get(layer.planId) ?? layer.planId);
								const promptLabel = layer.promptId !== null && layer.promptId !== void 0 ? promptNames.get(layer.promptId) ?? layer.promptId : inheritedPromptLabel(layer) ?? t("scope.promptNone");
								return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("article", {
									className: "dps-scopeRow dps-scopeRowOrphan",
									title: layer.key,
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: "dps-scopeRowLine",
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
											className: "dps-scopeRowTitleLine",
											children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
												className: "dps-scopeRowTitle",
												children: t("scope.orphanTitle", { id: shortSessionId(layer.key) })
											}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
												className: "dps-scopeBadge dps-scopeBadgeWarn",
												children: t("scope.orphanBadge")
											})]
										}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
											className: "dps-scopeRowActions",
											children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(IconButton, {
												icon: "trash",
												label: t("scope.orphanClear"),
												danger: true,
												disabled: locked,
												onClick: () => setOrphanConfirm({ ids: [layer.key] })
											})
										})]
									}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: "dps-scopeRowMeta",
										children: [
											layer.cwd === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
												name: "folder",
												size: 11
											}), layer.cwd] }),
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
												className: inherited === void 0 && layer.planId === null ? "dps-scopePlan dps-scopePlanNone" : "dps-scopePlan",
												children: planLabel
											}),
											/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
												className: "dps-scopePlan",
												children: [
													t("scope.prompt"),
													": ",
													promptLabel
												]
											}),
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
												className: "dps-scopeTime",
												title: t("scope.configUpdatedAtHint"),
												children: t("scope.configUpdatedAt", { time: formatTime(layer.updatedAt, t) })
											})
										]
									})]
								}, `orphan-${layer.key}`);
							})
						})
					})
				}),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)(ConfirmDialog, {
					open: confirm !== void 0,
					title: t("scope.clear"),
					message: confirm === void 0 ? "" : t("scope.clearConfirm", {
						scope: t(SCOPE_LABEL_KEY[confirm.scope]),
						key: confirm.key
					}),
					confirmLabel: t("scope.clear"),
					cancelLabel: t("cancel"),
					danger: true,
					busy,
					onCancel: () => setConfirm(void 0),
					onConfirm: () => {
						if (confirm !== void 0) clearLayer(confirm.scope, confirm.key);
					}
				}),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)(ConfirmDialog, {
					open: orphanConfirm !== void 0,
					title: t("scope.orphanClear"),
					message: orphanConfirm === void 0 ? "" : orphanConfirm.ids.length === 1 ? t("scope.orphanConfirm", { id: orphanConfirm.ids[0] }) : t("scope.orphanConfirmAll", { count: orphanConfirm.ids.length }),
					confirmLabel: t("scope.orphanClear"),
					cancelLabel: t("cancel"),
					danger: true,
					busy,
					onCancel: () => setOrphanConfirm(void 0),
					onConfirm: () => {
						if (orphanConfirm !== void 0) pruneOrphans(orphanConfirm.ids);
					}
				}),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Toast, { message: toast })
			] });
		}
		// src/client/components/PathList.tsx
		/**
		* 「追加绝对路径列表」区块：只读的部署项 + 可增删的用户项；添加路径走弹层。
		*
		* 技能根（技能来源页）与指令文件目录（指令来源页）规则相同——绝对路径、目录必须存在、
		* 保存时由 Host 校验，因此共用同一个组件，避免两份实现各自演化。
		*
		* @module dsh-prompt-scope/client/components/PathList
		*/
		/** 追加路径列表区块。 */
		function PathListSection(props) {
			const { t, spec, values, locked } = props;
			const [open, setOpen] = (0, react.useState)(false);
			const [value, setValue] = (0, react.useState)("");
			const [error, setError] = (0, react.useState)(void 0);
			const openAdd = () => {
				setValue("");
				setError(void 0);
				setOpen(true);
			};
			const closeAdd = () => {
				setOpen(false);
				setValue("");
				setError(void 0);
			};
			const submitAdd = () => {
				const failure = props.onAdd(value);
				if (failure !== void 0) {
					setError(failure);
					return;
				}
				closeAdd();
			};
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: "dps-panelSection",
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("h3", {
						className: "dps-panelSectionTitle",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: "dps-sectionIcon",
							children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
								name: "folder",
								size: 15
							})
						}), spec.title] }), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Button, {
							disabled: locked,
							onClick: openAdd,
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
								name: "plus",
								size: 14
							}), t("path.add")]
						})]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: "dps-hint",
						children: spec.hint
					}),
					spec.deployment.length === 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: "dps-stack",
						children: spec.deployment.map((path) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: "dps-card",
							children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "dps-cardBody dps-rowWrap",
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: "dps-mono",
										children: path
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: "dps-grow" }),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Badge, { children: t("path.deploymentReadonly") })
								]
							})
						}, `deploy:${path}`))
					}),
					values.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(EmptyState, {
						icon: "folder",
						title: spec.empty
					}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: "dps-stack",
						children: values.map((path, index) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: "dps-card",
							children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "dps-cardBody dps-rowWrap",
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: "dps-mono",
										children: path
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: "dps-grow" }),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)(IconButton, {
										icon: "trash",
										label: t("path.remove"),
										danger: true,
										disabled: locked,
										onClick: () => props.onRemove(index)
									})
								]
							})
						}, `${path}:${String(index)}`))
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Modal, {
						open,
						title: t("path.addTitle"),
						className: "dps-modalSmall",
						onClose: closeAdd,
						footer: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
							onClick: closeAdd,
							children: t("cancel")
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
							variant: "primary",
							disabled: locked,
							onClick: submitAdd,
							children: t("path.add")
						})] }),
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "dps-stack",
							children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
									className: "dps-hint",
									children: spec.hint
								}),
								error === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ErrorNotice, { message: error }),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)(TextInput, {
									value,
									onChange: setValue,
									placeholder: spec.placeholder,
									disabled: locked
								})
							]
						})
					})
				]
			});
		}
		// src/client/components/AgentsSources.tsx
		/**
		* 指令来源（管理界面「指令来源」页签）。
		*
		* 全局设置，不是会话级开关：上半页按读取序号列出 DSH `agent-instructions` 默认
		* 从哪里发现指令文件（用户级两条根、仓库根到 cwd 的项目链与 `.local` 覆盖层、
		* 会话内动态补读），下半页管理本插件补充的指令文件目录（每个目录顶层的
		* `AGENTS.md` / `CLAUDE.md`，不递归）。
		*
		* 与「技能来源」页一致，每个来源可整体排除：被排除来源的指令文件仍由宿主读取，
		* 但本插件在请求前把它们从注入消息里裁掉，模型看不到内容。
		*
		* 序号用 1、2、3…，不是技能来源的 `rank`，也不是 system prompt 的「顺序值」：
		* 宿主 `agent-instructions` 没有这两套编号。
		*
		* @module dsh-prompt-scope/client/components/AgentsSources
		*/
		/** 由 Host 返回推导草稿：排除项取生效值（用户设置覆盖部署配置）。 */
		function draftOf$2(data) {
			return {
				agentsRoots: [...data.settings?.agentsRoots ?? []],
				disabledInstructionSources: [...data.effective.disabledInstructionSources ?? []]
			};
		}
		/**
		* 一行指令来源：与「技能来源」页的来源卡片同一套版式。
		*
		* 排除只影响本插件下发给模型的内容（宿主仍会读取这些位置），因此卡片同时展示
		* 位置、当前是否存在以及读取哪些候选名，勾选后由本插件在请求前裁掉对应段。
		*/
		function InstructionSourceRow(props) {
			const { source, t, excluded, locked, onToggle } = props;
			const classes = source.exists === true && !excluded ? "dps-card dps-sourceCardActive" : "dps-card";
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: classes,
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: "dps-cardBody dps-stack",
					children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "dps-rowWrap",
							children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Badge, {
									tone: "brand",
									children: t("agents.step", { step: source.step })
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "dps-mono dps-listName",
									children: source.source
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: "dps-grow" }),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Badge, {
									tone: source.exists === true ? "ok" : "warn",
									children: source.exists === true ? t("agents.exists") : t("agents.missing")
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "dps-faint",
									children: source.owner === "host" ? t("agents.fromDsh") : t("agents.fromPlugin")
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Checkbox, {
									checked: excluded,
									disabled: locked,
									label: t("agents.exclude"),
									onChange: onToggle
								})
							]
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "dps-rowWrap",
							children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "dps-mono dps-faint",
									children: localizeText(t, source.path)
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
									name: "chevron",
									size: 11,
									className: "dps-chevronForward"
								}),
								source.resolvedPath === void 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
									className: "dps-faint",
									children: [
										t("agents.unresolved"),
										"：",
										localizeText(t, source.unresolved) ?? t("agents.unresolvedUnknown")
									]
								}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "dps-mono",
									children: source.resolvedPath
								})
							]
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: "dps-hint",
							children: t("agents.files", { files: source.files.join(" · ") })
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: "dps-hint",
							children: localizeText(t, source.note)
						})
					]
				})
			});
		}
		/** 指令来源页签。 */
		function AgentsSources(props) {
			const { t } = props;
			const locked = useLocked();
			const [draft, setDraft] = (0, react.useState)(void 0);
			const [saving, setSaving] = (0, react.useState)(false);
			const [actionError, setActionError] = (0, react.useState)(void 0);
			const [toast, showToast] = useToast();
			const load = (0, react.useCallback)(async () => {
				const result = await settings.skills();
				if (!result.ok) throw new Error(failureText(result, t));
				return result;
			}, [t]);
			const state = useAsync(load, [load]);
			(0, react.useEffect)(() => {
				if (state.data === void 0) return;
				setDraft(draftOf$2(state.data));
			}, [state.data]);
			/** 追加一项；校验失败时不改动草稿。 */
			const addRoot = (raw) => {
				if (draft === void 0) return;
				const value = raw.trim();
				if (value === "" || !isAbsolutePath(value)) return t("path.invalid");
				if (draft.agentsRoots.includes(value)) return t("path.duplicate");
				setDraft({
					...draft,
					agentsRoots: [...draft.agentsRoots, value]
				});
				setActionError(void 0);
			};
			/** 移除第 index 项。 */
			const removeRoot = (index) => {
				if (draft === void 0) return;
				setDraft({
					...draft,
					agentsRoots: draft.agentsRoots.filter((_, current) => current !== index)
				});
			};
			/** 勾选/取消排除一个来源。 */
			const toggleSource = (source, checked) => {
				if (draft === void 0) return;
				const next = checked ? [.../* @__PURE__ */ new Set([...draft.disabledInstructionSources, source])] : draft.disabledInstructionSources.filter((item) => item !== source);
				setDraft({
					...draft,
					disabledInstructionSources: next
				});
			};
			const save = async () => {
				if (draft === void 0) return;
				setSaving(true);
				setActionError(void 0);
				const result = await callApi(settings.save({
					agentsRoots: draft.agentsRoots,
					disabledInstructionSources: draft.disabledInstructionSources
				}), (failure) => setActionError(failureText(failure, t)));
				setSaving(false);
				if (result === void 0) return;
				state.reload();
				showToast(t("agents.saved"));
			};
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(TabPage, { children: [
				state.loading && state.data === void 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Loading, { t }) : null,
				state.error === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(ErrorNotice, { message: t("loadFailed", { error: state.error }) }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
					onClick: state.reload,
					children: t("retry")
				})] }),
				actionError === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ErrorNotice, { message: actionError }),
				locked ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					className: "dps-notice dps-noticeWarn",
					children: t("session.locked")
				}) : null,
				state.data === void 0 || draft === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "dps-panelSection",
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h3", {
								className: "dps-panelSectionTitle",
								children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "dps-sectionIcon",
									children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
										name: "instruction",
										size: 15
									})
								}), t("agents.sourcesTitle")] })
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Disclosure, {
								label: t("rules.title"),
								title: t("rules.title"),
								icon: "info",
								children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
									className: "dps-hint",
									children: t("agents.sourcesHint")
								})
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: "dps-stack",
								children: (state.data.instructionSources ?? []).map((source) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)(InstructionSourceRow, {
									source,
									t,
									excluded: draft.disabledInstructionSources.includes(source.source),
									locked,
									onToggle: (checked) => toggleSource(source.source, checked)
								}, source.source))
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: "dps-hint",
								children: t("agents.sessionHint")
							})
						]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(PathListSection, {
						t,
						locked,
						spec: {
							title: t("agents.title"),
							hint: t("agents.titleHint"),
							placeholder: t("agents.placeholder"),
							empty: t("agents.empty"),
							deployment: state.data.deployment.extraAgentsRoots
						},
						values: draft.agentsRoots,
						onAdd: addRoot,
						onRemove: removeRoot
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: "dps-rowWrap",
						style: { justifyContent: "flex-end" },
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Button, {
							variant: "primary",
							disabled: locked || saving,
							onClick: () => void save(),
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
								name: "check",
								size: 14
							}), saving ? t("saving") : t("save")]
						})
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Toast, { message: toast })
				] })
			] });
		}
		// src/client/components/McpSources.tsx
		/**
		* MCP 页签：只读展示宿主已接入的 MCP server 与工具。
		*
		* 连接与授权由宿主的 MCP 接入方管理；是否在本会话启用某个 server 或工具，
		* 在会话面板里勾选。插件自有工具（非 `mcp__` 命名）单独在「插件工具」页签管理，
		* 这里只保留 `kind !== "plugin"` 的条目。
		*
		* @module dsh-prompt-scope/client/components/McpSources
		*/
		/** MCP 页签。 */
		function McpSources(props) {
			const { t } = props;
			const locked = useLocked();
			const [toast, showToast] = useToast();
			const load = (0, react.useCallback)(async () => {
				const [result, settingsResult] = await Promise.all([catalog.mcp(), settings.skills()]);
				if (!result.ok) throw new Error(failureText(result, t));
				return {
					servers: result.servers.filter((server) => server.kind !== "plugin"),
					...settingsResult.ok ? { projectMcp: settingsResult.settings?.projectMcp ?? { enabled: false } } : { projectMcpError: failureText(settingsResult, t) }
				};
			}, [t]);
			const state = useAsync(load, [load]);
			/** 保存项目发现设置（部分更新；store 会保留未提交的字段）。 */
			const saveProjectMcp = async (next) => {
				if (await callApi(settings.save({ projectMcp: { enabled: next.enabled ?? state.data?.projectMcp?.enabled ?? false } }), (failure) => showToast(failureText(failure, t))) === void 0) return;
				state.reload();
				showToast(t("mcp.projectDiscoverySaved"));
			};
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(TabPage, { children: [
				state.loading && state.data === void 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Loading, { t }) : null,
				state.error === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(ErrorNotice, { message: t("loadFailed", { error: state.error }) }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
					onClick: state.reload,
					children: t("retry")
				})] }),
				state.data === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: "dps-panelSection",
					children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h3", {
							className: "dps-panelSectionTitle",
							children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: "dps-sectionIcon",
								children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
									name: "folder",
									size: 15
								})
							}), t("mcp.projectDiscovery")] })
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: "dps-hint",
							children: t("mcp.projectDiscoveryHint")
						}),
						state.data.projectMcpError === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ErrorNotice, { message: state.data.projectMcpError }),
						state.data.projectMcp === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Checkbox, {
							checked: state.data.projectMcp.enabled,
							disabled: locked,
							label: t("mcp.projectDiscoveryEnabled"),
							onChange: (checked) => void saveProjectMcp({ enabled: checked })
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: "dps-hint",
							children: t("mcp.projectDiscoveryScopeHint")
						})] })
					]
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: "dps-panelSection",
					children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("h3", {
							className: "dps-panelSectionTitle",
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: "dps-sectionIcon",
								children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
									name: "mcp",
									size: 15
								})
							}), t("mcp.hostServers")] }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: "dps-sectionCount",
								children: t("mcp.toolCount", { count: state.data.servers.reduce((total, server) => total + server.tools.length, 0) })
							})]
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: "dps-hint",
							children: t("mcp.hostServersHint")
						}),
						state.data.servers.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(EmptyState, {
							icon: "mcp",
							title: t("plan.mcpEmpty")
						}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: "dps-list",
							children: state.data.servers.map((server) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "dps-listItem dps-listItemStack dps-kindMcp",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
									className: "dps-listHeader",
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: "dps-listName dps-mono",
										children: server.name
									}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Badge, {
										tone: server.tools.length > 0 ? "ok" : "default",
										children: t("mcp.toolCount", { count: server.tools.length })
									})]
								}), server.tools.length === 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
									className: "dps-tags",
									children: server.tools.map((tool) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: "dps-tag dps-mono",
										title: tool.name,
										children: tool.publicName ?? tool.name
									}, tool.name))
								})]
							}, server.name))
						})
					]
				})] }),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Toast, { message: toast })
			] });
		}
		// src/client/components/PluginTools.tsx
		/**
		* 「插件工具」页签：一个插件一张卡，卡内每个工具小组一行，点开展开浮层看工具说明。
		*
		* 宿主工具注册表不记录「工具由哪个插件注册」，Host 侧先按工具名分组，再用
		* DSH 自带的 `docs/tool-catalog.md`、profile/DSH 安装包名、包内 JS 文本还原归属。
		* 匹配不到静态包的（运行时按 MCP server 动态注册）单独成一张「运行时注册」卡。
		*
		* 排除是全局设置（`disabledPluginToolSources`，存工具小组名）：
		* 勾插件级会把该插件下所有小组一起排除，勾小组只影响该组。
		* 排除 DSH 内建插件会先弹确认框说明影响；未排除的小组仍以伪 server
		* `plugin:<组名>` 出现在会话面板与能力方案中。
		*
		* @module dsh-prompt-scope/client/components/PluginTools
		*/
		/** 一个工具小组：一行铺开（排除勾选 + 组名 + 计数 + 展开工具浮层）。 */
		function GroupRow(props) {
			const { item, group, t, locked } = props;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: "dps-toolGroup",
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: "dps-toolGroupHead",
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Checkbox, {
						checked: group.excluded,
						disabled: locked,
						title: t("pluginTools.excludeGroup"),
						label: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: "dps-mono dps-toolGroupName",
							children: group.group
						}),
						onChange: (checked) => props.onToggle(item, group, checked)
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Disclosure, {
						badge: true,
						label: t("pluginTools.toolCount", { count: group.tools.length }),
						title: t("pluginTools.toolsTitle", { count: group.tools.length }),
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(PluginToolList, {
							tools: group.tools,
							t
						})
					})]
				})
			});
		}
		/** 一张来源卡。 */
		function SourceCard(props) {
			const { item, t, locked } = props;
			const badge = sourceBadge(item, t);
			const someExcluded = item.groups.some((group) => group.excluded);
			const toolCount = toolCountOf(item);
			const plugin = item.plugin;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: item.excluded ? "dps-card" : "dps-card dps-sourceCardActive",
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: "dps-cardBody dps-stack",
					children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "dps-rowWrap",
							children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Badge, {
									tone: badge.tone,
									children: badge.label
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "dps-mono dps-listName",
									children: sourceTitle(item)
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Badge, {
									tone: item.excluded ? "warn" : someExcluded ? "default" : "ok",
									children: item.excluded ? t("pluginTools.excluded") : someExcluded ? t("pluginTools.partiallyExcluded") : t("pluginTools.active")
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: "dps-grow" }),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Checkbox, {
									checked: item.excluded,
									indeterminate: !item.excluded && someExcluded,
									disabled: locked,
									label: t("pluginTools.excludePlugin"),
									onChange: (checked) => props.onTogglePlugin(item, checked)
								})
							]
						}),
						plugin === void 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: "dps-hint",
							children: t("pluginTools.runtimeHint", { group: item.groups[0]?.group ?? item.key })
						}) : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "dps-rowWrap",
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: "dps-mono dps-faint dps-pathText",
										title: plugin.path,
										children: plugin.path
									}),
									plugin.version === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Badge, {
										tone: "default",
										children: t("pluginTools.version", { version: plugin.version })
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Badge, {
										tone: "default",
										children: t("pluginTools.groupCount", { count: item.groups.length })
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Badge, {
										tone: "default",
										children: t("pluginTools.toolCount", { count: toolCount })
									})
								]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: "dps-hint",
								children: plugin.description === void 0 || plugin.description === "" ? t("pluginTools.noDescription") : plugin.description
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: "dps-toolGroups",
								children: item.groups.map((group) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)(GroupRow, {
									item,
									group,
									t,
									locked,
									onToggle: props.onToggleGroup
								}, group.group))
							})
						] }),
						plugin === void 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Disclosure, {
							label: t("pluginTools.toolsTitle", { count: toolCount }),
							title: t("pluginTools.toolsTitle", { count: toolCount }),
							children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(PluginToolList, {
								tools: item.groups.flatMap((group) => group.tools),
								t
							})
						}) : null
					]
				})
			});
		}
		/** 「插件工具」页签。 */
		function PluginTools(props) {
			const { t } = props;
			const locked = useLocked();
			const [toast, showToast] = useToast();
			/**
			* 待确认的 DSH 内建排除：排除会影响 DSH 自身功能，必须先说明后果。
			*
			* 插件级（`group` 缺省）与组级都要确认——只提示其中一种等于默许另一种悄悄关掉核心功能。
			*/
			const [pendingExclude, setPendingExclude] = (0, react.useState)(void 0);
			const load = (0, react.useCallback)(async () => {
				const result = await catalog.pluginTools();
				if (!result.ok) throw new Error(failureText(result, t));
				return result;
			}, [t]);
			const state = useAsync(load, [load]);
			/** 当前所有被排除的小组名。 */
			const excludedGroups = () => (state.data?.items ?? []).flatMap((item) => item.groups.filter((group) => group.excluded).map((group) => group.group));
			/** 保存排除名单：勾选即生效。 */
			const saveExclusions = async (groups) => {
				if (await callApi(settings.save({ disabledPluginToolSources: [...new Set(groups)] }), (failure) => showToast(failureText(failure, t))) === void 0) return;
				state.reload();
				showToast(t("pluginTools.saved"));
			};
			const togglePlugin = (item, checked) => {
				const next = new Set(excludedGroups());
				for (const group of item.groups) if (checked) next.add(group.group);
				else next.delete(group.group);
				saveExclusions([...next]);
			};
			/** 插件级勾选：DSH 内建的排除先弹确认（会影响 DSH 自身功能）。 */
			const requestTogglePlugin = (item, checked) => {
				if (checked && item.plugin?.origin === "dsh") {
					setPendingExclude({ item });
					return;
				}
				togglePlugin(item, checked);
			};
			const toggleGroup = (_item, group, checked) => {
				const next = new Set(excludedGroups());
				if (checked) next.add(group.group);
				else next.delete(group.group);
				saveExclusions([...next]);
			};
			/** 组级勾选：DSH 内建的组同样先弹确认。 */
			const requestToggleGroup = (item, group, checked) => {
				if (checked && item.plugin?.origin === "dsh") {
					setPendingExclude({
						item,
						group
					});
					return;
				}
				toggleGroup(item, group, checked);
			};
			const items = state.data?.items ?? [];
			const totals = sourceTotals(items);
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(TabPage, { children: [
				state.loading && state.data === void 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Loading, { t }) : null,
				state.error === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(ErrorNotice, { message: t("loadFailed", { error: state.error }) }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
					onClick: state.reload,
					children: t("retry")
				})] }),
				locked ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					className: "dps-notice dps-noticeWarn",
					children: t("pluginTools.locked")
				}) : null,
				state.data === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: "dps-panelSection",
					children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("h3", {
							className: "dps-panelSectionTitle",
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: "dps-sectionIcon",
								children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
									name: "sparkle",
									size: 15
								})
							}), t("tab.tools")] }), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
								className: "dps-sectionCount",
								children: [t("pluginTools.summary", {
									plugins: totals.plugins,
									groups: totals.groupCount,
									tools: totals.toolCount
								}), totals.unattributed === 0 ? null : ` · ${t("pluginTools.summaryUnattributed", { count: totals.unattributed })}`]
							})]
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Disclosure, {
							label: t("pluginTools.rules"),
							title: t("pluginTools.rules"),
							icon: "info",
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: "dps-hint",
								children: t("pluginTools.hint")
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: "dps-hint",
								children: t("pluginTools.foot")
							})]
						}),
						items.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(EmptyState, {
							icon: "sparkle",
							title: t("pluginTools.empty")
						}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: "dps-stack",
							children: items.map((item) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)(SourceCard, {
								item,
								t,
								locked,
								onTogglePlugin: requestTogglePlugin,
								onToggleGroup: requestToggleGroup
							}, item.key))
						})
					]
				}),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)(ConfirmDialog, {
					open: pendingExclude !== void 0,
					title: t("pluginTools.dshExcludeTitle"),
					message: pendingExclude?.group === void 0 ? t("pluginTools.dshExcludeMessage", {
						name: pendingExclude?.item.plugin?.packageName ?? "",
						count: pendingExclude === void 0 ? 0 : toolCountOf(pendingExclude.item)
					}) : t("pluginTools.dshExcludeGroupMessage", {
						name: pendingExclude.item.plugin?.packageName ?? "",
						group: pendingExclude.group.group,
						count: pendingExclude.group.tools.length
					}),
					confirmLabel: t("pluginTools.dshExcludeConfirm"),
					cancelLabel: t("cancel"),
					danger: true,
					onCancel: () => setPendingExclude(void 0),
					onConfirm: () => {
						const pending = pendingExclude;
						setPendingExclude(void 0);
						if (pending === void 0) return;
						if (pending.group === void 0) togglePlugin(pending.item, true);
						else toggleGroup(pending.item, pending.group, true);
					}
				}),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Toast, { message: toast })
			] });
		}
		// src/client/components/SkillSources.tsx
		/**
		* 技能来源管理（管理界面「技能来源」页签）。
		*
		* 全局设置，不是会话级开关：控制本插件补充发现的技能扫描根与按来源排除。
		* 官方 Agent 预设内 `skill-filesystem` 的扫描根不在本页控制范围，页面顶部明确提示；
		* 指令文件目录（`AGENTS.md`）是另一件事，独立在「指令来源」页签。
		*
		* @module dsh-prompt-scope/client/components/SkillSources
		*/
		/** 由 Host 返回推导草稿（用户设置部分）。 */
		function draftOf$1(data) {
			return {
				skillRoots: [...data.settings?.skillRoots ?? []],
				disabledSkillSources: [...data.effective.disabledSkillSources]
			};
		}
		/**
		* 渲染一行来源说明：符号写法 + 真实目录 + 存在性 + 含义。
		*
		* 「DSH 提供的来源」与「排除来源」共用同一个渲染，避免两处字段各写一遍后走样。
		*/
		function SourceRow(props) {
			const { root, skills, t, extra, trailing } = props;
			const classes = skills.length > 0 ? "dps-card dps-sourceCardActive" : "dps-card";
			const inUse = skills.length > 0;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: classes,
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: "dps-cardBody dps-stack",
					children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "dps-rowWrap",
							children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Badge, {
									tone: "brand",
									children: root.rank === UNKNOWN_SOURCE_RANK ? t("sources.rankUnknown") : t("sources.rank", { rank: root.rank })
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "dps-mono dps-listName",
									children: root.source
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Badge, {
									tone: inUse ? "ok" : "default",
									children: inUse ? t("sources.inUse") : t("sources.notInUse")
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: "dps-grow" }),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Badge, {
									tone: root.exists === true ? "ok" : "warn",
									children: root.exists === true ? t("sources.exists") : t("sources.missing")
								}),
								trailing,
								extra
							]
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "dps-rowWrap",
							children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "dps-mono dps-faint",
									children: localizeText(t, root.path)
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
									name: "chevron",
									size: 11,
									className: "dps-chevronForward"
								}),
								root.resolvedPath === void 0 ? skills.length > 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "dps-faint",
									children: t("sources.noSingleDir", { count: skills.length })
								}) : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
									className: "dps-faint",
									children: [
										t("sources.unresolved"),
										"：",
										localizeText(t, root.unresolved) ?? t("sources.unresolvedUnknown")
									]
								}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "dps-mono",
									children: root.resolvedPath
								})
							]
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: "dps-hint",
							children: localizeText(t, root.note)
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Disclosure, {
							label: t("sources.skillsTitle", { count: skills.length }),
							title: t("sources.skillsTitle", { count: skills.length }),
							children: skills.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: "dps-hint",
								children: t("sources.skillsEmpty")
							}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: "dps-popoverStack",
								children: skills.map((skill) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
									className: "dps-popoverStack",
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: "dps-tag dps-tagAccent dps-mono",
										children: skill.name
									}), typeof skill.path === "string" && skill.path !== "" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: "dps-faint dps-mono dps-skillPath",
										children: skill.path
									}) : null]
								}, skill.name))
							})
						})
					]
				})
			});
		}
		/** 由 DSH 提供的来源（含运行时注册）；`openai-*` 是本插件补充发现的。 */
		const DSH_SOURCES = /* @__PURE__ */ new Set([
			"project-dsh",
			"project-agents",
			"custom",
			"user-dsh",
			"user-agents",
			"bundled",
			"runtime"
		]);
		/** 技能来源页签。 */
		function SkillSources(props) {
			const { t } = props;
			const locked = useLocked();
			const [draft, setDraft] = (0, react.useState)(void 0);
			const [saving, setSaving] = (0, react.useState)(false);
			const [actionError, setActionError] = (0, react.useState)(void 0);
			const [toast, showToast] = useToast();
			const load = (0, react.useCallback)(async () => {
				const [settingsResult, catalogResult] = await Promise.all([settings.skills(), catalog.skills()]);
				if (!settingsResult.ok) throw new Error(failureText(settingsResult, t));
				return {
					...settingsResult,
					catalogSkills: catalogResult.ok ? catalogResult.items : []
				};
			}, [t]);
			const state = useAsync(load, [load]);
			(0, react.useEffect)(() => {
				if (state.data === void 0) return;
				setDraft(draftOf$1(state.data));
			}, [state.data]);
			/** 当前目录发现的技能按来源分组；来源页据此展示每个来源的真实技能清单。 */
			const skillsBySource = (0, react.useMemo)(() => {
				const grouped = /* @__PURE__ */ new Map();
				for (const skill of state.data?.catalogSkills ?? []) {
					const key = typeof skill.source === "string" ? skill.source : "";
					const bucket = grouped.get(key);
					if (bucket === void 0) grouped.set(key, [skill]);
					else bucket.push(skill);
				}
				for (const items of grouped.values()) items.sort((left, right) => left.name.localeCompare(right.name));
				return grouped;
			}, [state.data?.catalogSkills]);
			const sourceOptions = (0, react.useMemo)(() => {
				const labels = /* @__PURE__ */ new Set([
					...state.data?.knownSources ?? [],
					...[...skillsBySource.keys()].filter((source) => source !== ""),
					...draft?.disabledSkillSources ?? []
				]);
				const rankOf = (source) => state.data?.sourceRoots[source]?.rank ?? UNKNOWN_SOURCE_RANK;
				return [...labels].sort((left, right) => rankOf(left) - rankOf(right) || left.localeCompare(right));
			}, [
				state.data,
				draft?.disabledSkillSources,
				skillsBySource
			]);
			/** 追加一个自定义技能根；校验失败时不改动草稿。 */
			const addSkillRoot = (raw) => {
				if (draft === void 0) return;
				const value = raw.trim();
				if (value === "" || !isAbsolutePath(value)) return t("path.invalid");
				if (draft.skillRoots.includes(value)) return t("path.duplicate");
				setDraft({
					...draft,
					skillRoots: [...draft.skillRoots, value]
				});
				setActionError(void 0);
			};
			/** 移除第 index 个自定义技能根。 */
			const removeSkillRoot = (index) => {
				if (draft === void 0) return;
				setDraft({
					...draft,
					skillRoots: draft.skillRoots.filter((_, current) => current !== index)
				});
			};
			const toggleSource = (source, checked) => {
				if (draft === void 0) return;
				const next = checked ? [.../* @__PURE__ */ new Set([...draft.disabledSkillSources, source])] : draft.disabledSkillSources.filter((item) => item !== source);
				setDraft({
					...draft,
					disabledSkillSources: next
				});
			};
			const save = async () => {
				if (draft === void 0) return;
				setSaving(true);
				setActionError(void 0);
				const result = await callApi(settings.save({
					skillRoots: draft.skillRoots,
					disabledSkillSources: draft.disabledSkillSources
				}), (failure) => setActionError(failureText(failure, t)));
				setSaving(false);
				if (result === void 0) return;
				state.reload();
				showToast(t("sources.saved"));
			};
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(TabPage, { children: [
				state.loading && state.data === void 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Loading, { t }) : null,
				state.error === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(ErrorNotice, { message: t("loadFailed", { error: state.error }) }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
					onClick: state.reload,
					children: t("retry")
				})] }),
				actionError === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ErrorNotice, { message: actionError }),
				locked ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					className: "dps-notice dps-noticeWarn",
					children: t("session.locked")
				}) : null,
				state.data === void 0 || draft === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "dps-panelSection",
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("h3", {
								className: "dps-panelSectionTitle",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "dps-sectionIcon",
									children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
										name: "skill",
										size: 15
									})
								}), t("sources.all")] }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "dps-sectionCount",
									children: t("sources.summary", {
										skills: state.data.catalogSkills.length,
										sources: [...skillsBySource.keys()].filter((source) => source !== "").length
									})
								})]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Disclosure, {
								label: t("rules.title"),
								title: t("rules.title"),
								icon: "info",
								children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
									className: "dps-hint",
									children: t("sources.allHint")
								})
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: "dps-stack",
								children: sourceOptions.map((source) => {
									const info = state.data?.sourceRoots[source] ?? {
										path: t("sources.pathUnknown"),
										source,
										rank: UNKNOWN_SOURCE_RANK,
										note: t("sources.noNote"),
										unresolved: t("sources.unresolvedUnknown")
									};
									const skills = skillsBySource.get(source) ?? [];
									const ownedByDsh = DSH_SOURCES.has(source);
									return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(SourceRow, {
										root: info,
										skills,
										t,
										extra: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Checkbox, {
											checked: draft.disabledSkillSources.includes(source),
											disabled: locked,
											label: t("sources.exclude"),
											onChange: (checked) => toggleSource(source, checked)
										}),
										trailing: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Badge, { children: ownedByDsh ? t("sources.fromDsh") : t("sources.fromPlugin") })
									}, source);
								})
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: "dps-hint",
								children: t("sources.projectHint")
							})
						]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(PathListSection, {
						t,
						locked,
						spec: {
							title: t("sources.custom"),
							hint: t("sources.customHint"),
							placeholder: t("sources.rootPlaceholder"),
							empty: t("sources.emptyRoots"),
							deployment: state.data.deployment.extraSkillRoots
						},
						values: draft.skillRoots,
						onAdd: addSkillRoot,
						onRemove: removeSkillRoot
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: "dps-rowWrap",
						style: { justifyContent: "flex-end" },
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Button, {
							variant: "primary",
							disabled: locked || saving,
							onClick: () => void save(),
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
								name: "check",
								size: 14
							}), saving ? t("saving") : t("save")]
						})
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Toast, { message: toast })
				] })
			] });
		}
		// src/skill-market-platform.ts
		/** 插件默认自带的三个远程技能市场（顺序即默认展示顺序）。 */
		const REMOTE_MARKETS = [
			{
				platform: "skills-sh",
				defaultLocation: "https://skills.sh",
				defaultName: "skills.sh",
				searchMin: 2,
				allowEmptyQuery: true
			},
			{
				platform: "skillsmp",
				defaultLocation: "https://skillsmp.com",
				defaultName: "SkillsMP",
				searchMin: 1,
				allowEmptyQuery: false
			},
			{
				platform: "tessl",
				defaultLocation: "https://tessl.io",
				defaultName: "Tessl Registry",
				searchMin: 1,
				allowEmptyQuery: true
			}
		];
		/** 取 URL 主机名；非法地址返回 undefined。 */
		function hostnameOf(location) {
			try {
				return new URL(location).hostname.toLowerCase();
			} catch {
				return;
			}
		}
		/** 平台匹配用的主机名集合（含常见别称与 API 域名）。 */
		const PLATFORM_HOSTS = {
			"skills-sh": ["skills.sh", "www.skills.sh"],
			skillsmp: ["skillsmp.com", "www.skillsmp.com"],
			tessl: [
				"tessl.io",
				"www.tessl.io",
				"api.tessl.io"
			]
		};
		/**
		* 按地址识别远程市场平台。
		*
		* 未知主机一律按 `skills-sh` 兼容协议处理，与改动前行为一致。
		*/
		function remoteMarketPlatform(location) {
			const host = hostnameOf(location);
			if (host === void 0) return "skills-sh";
			for (const platform of ["skillsmp", "tessl"]) if (PLATFORM_HOSTS[platform].includes(host)) return platform;
			return "skills-sh";
		}
		/** 取平台配置；未知主机按 skills.sh 兼容协议处理。 */
		function remoteMarketInfo(location) {
			const platform = remoteMarketPlatform(location);
			return REMOTE_MARKETS.find((market) => market.platform === platform) ?? REMOTE_MARKETS[0];
		}
		/**
		* 把内置平台地址规范成其固定基础地址。
		*
		* 例如 `https://tessl.io/registry`、`https://api.tessl.io` 都规范成
		* `https://tessl.io`；未知主机返回 undefined（沿用调用方的市场地址规范化）。
		*/
		function canonicalRemoteMarketLocation(location) {
			const host = hostnameOf(location);
			if (host === void 0) return void 0;
			for (const market of REMOTE_MARKETS) if (PLATFORM_HOSTS[market.platform].includes(host)) return market.defaultLocation;
		}
		/** 地址是否属于插件内置的默认市场。 */
		function isDefaultMarketLocation(location) {
			return canonicalRemoteMarketLocation(location) !== void 0;
		}
		// src/client/components/MarketPreview.tsx
		/**
		* Skills 市场条目预览：安装前查看 SKILL.md 原文与技能附带文件。
		*
		* 详情走 `market.detail`（只读，不写入安装目录）；弹层只展示文本，不执行技能内的
		* 任何脚本。条目基础信息（来源、安装次数等）直接取自目录列表，避免重复请求。
		*
		* @module dsh-prompt-scope/client/components/MarketPreview
		*/
		/** 技能预览弹窗。 */
		function MarketPreview(props) {
			const { t, open, onClose, source, item } = props;
			const itemId = item?.id;
			const load = (0, react.useCallback)(async () => {
				if (!open || itemId === void 0) return void 0;
				const result = await market.detail({
					sourceId: source.id,
					skillId: itemId
				});
				if (!result.ok) throw new Error(failureText(result, t));
				return result;
			}, [
				open,
				itemId,
				source.id,
				t
			]);
			const state = useAsync(load, [load]);
			const installedHere = item?.installed === true && item.installedSourceId === source.id;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Modal, {
				open,
				title: item === void 0 ? "" : `${t("market.preview")} — ${item.name}`,
				subtitle: item?.description,
				className: "dps-modalPreview",
				onClose,
				footer: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
					onClick: onClose,
					children: t("close")
				}),
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: "dps-root",
					children: [
						state.loading ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Loading, { t }) : null,
						state.error === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "dps-stack",
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(ErrorNotice, { message: t("loadFailed", { error: state.error }) }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
								onClick: state.reload,
								children: t("retry")
							})]
						}),
						item === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "dps-stack",
							children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
									className: "dps-rowWrap",
									children: [
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Badge, {
											tone: "brand",
											children: source.name
										}),
										item.origin === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Badge, { children: item.origin }),
										item.version === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Badge, { children: t("market.version", { version: item.version }) }),
										item.installs === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: "dps-faint",
											children: t("market.installs", { count: item.installs })
										}),
										item.installed === true ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Badge, {
											tone: installedHere ? "ok" : "warn",
											children: installedHere ? t("market.installedBadge") : t("market.installedElsewhere")
										}) : null
									]
								}),
								item.path === void 0 || item.path === "." ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "dps-mono dps-faint",
									children: item.path
								}),
								state.data === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h4", {
									className: "dps-subTitle",
									children: "SKILL.md"
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("pre", {
									className: "dps-code",
									children: state.data.skillMd
								})] }), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h4", {
									className: "dps-subTitle",
									children: t("market.previewFiles", { count: state.data.files.length })
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("pre", {
									className: "dps-code",
									children: state.data.files.join("\n")
								})] })] })
							]
						})
					]
				})
			});
		}
		// src/client/components/SkillsMarket.tsx
		/**
		* 「Skills 市场」页签：添加多个 Skills 市场 / 技能库，浏览并安装技能。
		*
		* 来源列表保存在全局设置 `skillMarkets`（settings.get/save）；目录与安装走
		* `market.*` ops。安装后的技能落在 `<插件数据目录>/skills`，由 Host 的补充
		* 技能发现以 `skill-market` 来源扫描，继续受「技能来源」页与各会话开关控制。
		*
		* @module dsh-prompt-scope/client/components/SkillsMarket
		*/
		/** 来源类型展示与输入提示。 */
		const KIND_META = {
			"skills-sh": {
				labelKey: "market.kind.skills-sh",
				placeholderKey: "market.locationPlaceholder.skills-sh",
				hintKey: "market.locationHint.skills-sh"
			},
			github: {
				labelKey: "market.kind.github",
				placeholderKey: "market.locationPlaceholder.github",
				hintKey: "market.locationHint.github"
			},
			local: {
				labelKey: "market.kind.local",
				placeholderKey: "market.locationPlaceholder.local",
				hintKey: "market.locationHint.local"
			}
		};
		/** 一个目录条目：展示元数据与安装 / 卸载入口。 */
		function MarketItemRow(props) {
			const { item, source, t, locked, busy } = props;
			const installedHere = item.installed === true && item.installedSourceId === source.id;
			const installedElsewhere = item.installed === true && !installedHere;
			const installLabel = installedHere ? t("market.reinstall") : installedElsewhere ? t("market.overwriteInstall") : t("market.install");
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: "dps-card",
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: "dps-cardBody dps-stack",
					children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "dps-rowWrap",
							children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "dps-mono dps-listName",
									children: item.name
								}),
								item.installed === true ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Badge, {
									tone: installedHere ? "ok" : "warn",
									children: installedHere ? t("market.installedBadge") : t("market.installedElsewhere")
								}) : null,
								item.origin !== void 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Badge, { children: item.origin }) : null,
								item.version !== void 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Badge, { children: t("market.version", { version: item.version }) }) : null,
								item.installs !== void 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "dps-faint",
									children: t("market.installs", { count: item.installs })
								}) : null,
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: "dps-grow" }),
								/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Button, {
									size: "small",
									onClick: () => props.onPreview(item),
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
										name: "preview",
										size: 13
									}), t("market.preview")]
								}),
								item.installed === true ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
									size: "small",
									disabled: locked || busy,
									onClick: () => props.onUninstall(item.name),
									children: t("market.uninstall")
								}) : null,
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
									size: "small",
									variant: item.installed === true ? "default" : "primary",
									disabled: locked || busy,
									onClick: () => props.onInstall(item),
									children: busy ? t("market.installing") : installLabel
								})
							]
						}),
						item.description === "" ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: "dps-hint",
							children: item.description
						}),
						item.path !== void 0 && item.path !== "." ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: "dps-mono dps-faint",
							children: item.path
						}) : null
					]
				})
			});
		}
		/** 一个来源的目录浏览区。 */
		function SourceBrowser(props) {
			const { source, t, locked, showToast } = props;
			const remoteInfo = source.kind === "skills-sh" ? remoteMarketInfo(source.location) : void 0;
			const needsKeyword = remoteInfo !== void 0 && !remoteInfo.allowEmptyQuery;
			const [queryDraft, setQueryDraft] = (0, react.useState)("");
			const [query, setQuery] = (0, react.useState)("");
			const [page, setPage] = (0, react.useState)(1);
			const [pageSize, setPageSize] = (0, react.useState)(10);
			const [refreshNonce, setRefreshNonce] = (0, react.useState)(0);
			const [busyId, setBusyId] = (0, react.useState)(void 0);
			const [pendingOverwrite, setPendingOverwrite] = (0, react.useState)(void 0);
			const [pendingUninstall, setPendingUninstall] = (0, react.useState)(void 0);
			/** 正在预览的技能条目；undefined = 预览弹层关闭。 */
			const [previewItem, setPreviewItem] = (0, react.useState)(void 0);
			(0, react.useEffect)(() => {
				setQueryDraft("");
				setQuery("");
				setPage(1);
			}, [source.id]);
			(0, react.useEffect)(() => {
				if (source.kind === "skills-sh") {
					if (queryDraft.trim() === "") {
						setQuery("");
						setPage(1);
					}
					return;
				}
				setQuery(queryDraft.trim());
				setPage(1);
			}, [queryDraft, source.kind]);
			const load = (0, react.useCallback)(async () => {
				if (needsKeyword && query === "") return {
					source,
					items: [],
					total: 0,
					hasMore: false,
					page: 1,
					pageSize
				};
				const result = await market.catalog({
					sourceId: source.id,
					...query === "" ? {} : { query },
					page,
					pageSize,
					...refreshNonce > 0 ? { refresh: true } : {}
				});
				if (!result.ok) throw new Error(failureText(result, t));
				return result;
			}, [
				source,
				needsKeyword,
				query,
				page,
				pageSize,
				refreshNonce,
				t
			]);
			const state = useAsync(load, [load, props.externalRevision]);
			const waitingForQuery = needsKeyword && query === "";
			const submitSearch = () => {
				const value = queryDraft.trim();
				if (remoteInfo !== void 0) {
					if (value === "") {
						if (!remoteInfo.allowEmptyQuery) {
							showToast(t("market.searchRequired"));
							return;
						}
						setQuery("");
						setPage(1);
						return;
					}
					if (value.length < remoteInfo.searchMin) {
						showToast(t("market.searchMin", { count: remoteInfo.searchMin }));
						return;
					}
					setQuery(value);
					setPage(1);
					return;
				}
				if (value === "") {
					setQuery("");
					setPage(1);
					return;
				}
				setQuery(value);
				setPage(1);
			};
			const install = async (item, overwrite) => {
				setBusyId(item.id);
				const result = await callApi(market.install({
					sourceId: source.id,
					skillId: item.id,
					overwrite
				}), (failure) => {
					if (failure.code === "conflict" && !overwrite) setPendingOverwrite(item);
					else showToast(failureText(failure, t));
				});
				setBusyId(void 0);
				if (result === void 0) return;
				setPendingOverwrite(void 0);
				showToast(t("market.installSuccess", { name: result.item.name }));
				props.onChanged();
			};
			const uninstall = async (name) => {
				if (await callApi(market.uninstall(name), (failure) => showToast(failureText(failure, t))) === void 0) return;
				setPendingUninstall(void 0);
				showToast(t("market.uninstallSuccess", { name }));
				props.onChanged();
			};
			const items = state.data?.items ?? [];
			const total = state.data?.total;
			const totalPages = Math.max(1, Math.ceil((total ?? items.length) / pageSize));
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: "dps-panelSection",
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("h3", {
						className: "dps-panelSectionTitle",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: "dps-sectionIcon",
							children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
								name: "skill",
								size: 15
							})
						}), t("market.browseTitle", { name: source.name })] }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: "dps-sectionCount",
							children: t("market.catalogCount", { count: total ?? items.length })
						})]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "dps-rowWrap",
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Badge, {
								tone: "brand",
								children: t(KIND_META[source.kind].labelKey)
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: "dps-mono dps-faint",
								children: source.location
							}),
							source.ref === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Badge, { children: t("market.ref", { ref: source.ref }) }),
							source.path === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Badge, { children: t("market.subpath", { path: source.path }) }),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: "dps-grow" }),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Button, {
								size: "small",
								disabled: state.loading,
								onClick: () => setRefreshNonce((value) => value + 1),
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
									name: "refresh",
									size: 13
								}), t("market.refresh")]
							})
						]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("form", {
						className: "dps-rowWrap",
						onSubmit: (event) => {
							event.preventDefault();
							submitSearch();
						},
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(SearchField, {
							value: queryDraft,
							onChange: setQueryDraft,
							placeholder: t("market.searchPlaceholder"),
							label: t("market.searchPlaceholder"),
							clearLabel: t("market.searchClear")
						}), source.kind === "skills-sh" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
							size: "small",
							type: "submit",
							children: t("market.search")
						}) : null]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: "dps-hint",
						children: remoteInfo === void 0 ? t("market.searchHint.library") : t(remoteInfo.platform === "skillsmp" ? "market.searchHint.skillsmp" : remoteInfo.platform === "tessl" ? "market.searchHint.tessl" : "market.searchHint.skills-sh")
					}),
					state.loading && state.data === void 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Loading, { t }) : null,
					state.error === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(ErrorNotice, { message: t("loadFailed", { error: state.error }) }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
						onClick: state.reload,
						children: t("retry")
					})] }),
					state.data !== void 0 && items.length === 0 ? waitingForQuery ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(EmptyState, {
						icon: "skill",
						title: t("market.searchRequired")
					}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(EmptyState, {
						icon: "skill",
						title: t("market.catalogEmpty"),
						hint: t("market.catalogEmptyHint")
					}) : null,
					items.length === 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: "dps-stack",
						children: items.map((item) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)(MarketItemRow, {
							item,
							source,
							t,
							locked,
							busy: busyId === item.id,
							onInstall: (current) => {
								const installedHere = current.installed === true && current.installedSourceId === source.id;
								install(current, installedHere);
							},
							onPreview: (current) => setPreviewItem(current),
							onUninstall: (name) => setPendingUninstall(name)
						}, `${item.id}\n${item.name}`))
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Pager, {
						page,
						totalPages,
						pageSize,
						onPageChange: setPage,
						onPageSizeChange: (size) => {
							setPageSize(size);
							setPage(1);
						},
						t
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(MarketPreview, {
						t,
						open: previewItem !== void 0,
						source,
						item: previewItem,
						onClose: () => setPreviewItem(void 0)
					}, previewItem?.id ?? "closed"),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(ConfirmDialog, {
						open: pendingOverwrite !== void 0,
						title: t("market.overwriteTitle"),
						message: pendingOverwrite === void 0 ? "" : t("market.overwriteMessage", { name: pendingOverwrite.name }),
						confirmLabel: t("market.overwriteConfirm"),
						cancelLabel: t("cancel"),
						busy: busyId !== void 0,
						onCancel: () => setPendingOverwrite(void 0),
						onConfirm: () => {
							if (pendingOverwrite !== void 0) install(pendingOverwrite, true);
						}
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(ConfirmDialog, {
						open: pendingUninstall !== void 0,
						title: t("market.uninstallTitle"),
						message: pendingUninstall === void 0 ? "" : t("market.uninstallMessage", { name: pendingUninstall }),
						confirmLabel: t("market.uninstall"),
						cancelLabel: t("cancel"),
						danger: true,
						onCancel: () => setPendingUninstall(void 0),
						onConfirm: () => {
							if (pendingUninstall !== void 0) uninstall(pendingUninstall);
						}
					})
				]
			});
		}
		/** 「Skills 市场」页签。 */
		function SkillsMarket(props) {
			const { t } = props;
			const locked = useLocked();
			const [toast, showToast] = useToast();
			const [selectedId, setSelectedId] = (0, react.useState)(void 0);
			const [kind, setKind] = (0, react.useState)("skills-sh");
			const [nameInput, setNameInput] = (0, react.useState)("");
			const [locationInput, setLocationInput] = (0, react.useState)("");
			const [saving, setSaving] = (0, react.useState)(false);
			const [actionError, setActionError] = (0, react.useState)(void 0);
			const [pendingRemove, setPendingRemove] = (0, react.useState)(void 0);
			const [pendingUninstall, setPendingUninstall] = (0, react.useState)(void 0);
			const [externalRevision, setExternalRevision] = (0, react.useState)(0);
			const [editingId, setEditingId] = (0, react.useState)(void 0);
			const [formOpen, setFormOpen] = (0, react.useState)(false);
			const load = (0, react.useCallback)(async () => {
				const [settingsResult, installedResult] = await Promise.all([settings.skills(), market.installed()]);
				if (!settingsResult.ok) throw new Error(failureText(settingsResult, t));
				if (!installedResult.ok) throw new Error(failureText(installedResult, t));
				return {
					sources: settingsResult.settings?.skillMarkets ?? [],
					installed: installedResult.items
				};
			}, [t]);
			const state = useAsync(load, [load]);
			const sources = state.data?.sources ?? [];
			const installed = state.data?.installed ?? [];
			const selected = sources.find((source) => source.id === selectedId) ?? sources[0];
			const saveSources = async (next, successMessage) => {
				setSaving(true);
				setActionError(void 0);
				const result = await callApi(settings.save({ skillMarkets: next }), (failure) => setActionError(failureText(failure, t)));
				setSaving(false);
				if (result === void 0) return false;
				state.reload();
				setExternalRevision((value) => value + 1);
				showToast(successMessage);
				return true;
			};
			const resetSourceForm = () => {
				setEditingId(void 0);
				setKind("skills-sh");
				setNameInput("");
				setLocationInput("");
				setFormOpen(false);
			};
			/** 关闭来源弹层；保存中不允许关闭。 */
			const closeSourceForm = () => {
				if (saving) return;
				resetSourceForm();
			};
			/** 打开「添加来源」弹层：清空上次编辑残留的字段。 */
			const startCreate = () => {
				setActionError(void 0);
				setEditingId(void 0);
				setKind("skills-sh");
				setNameInput("");
				setLocationInput("");
				setFormOpen(true);
			};
			const startEdit = (source) => {
				setActionError(void 0);
				setEditingId(source.id);
				setKind(source.kind);
				setNameInput(source.name);
				setLocationInput(source.location);
				setFormOpen(true);
			};
			const submitSource = async () => {
				const location = locationInput.trim();
				if (location === "") {
					setActionError(t("market.locationRequired"));
					return;
				}
				const trimmedName = nameInput.trim();
				const editing = editingId === void 0 ? void 0 : sources.find((source) => source.id === editingId);
				let next;
				if (editing === void 0) next = [...sources, {
					id: "",
					kind,
					name: trimmedName,
					location
				}];
				else {
					const keepIdentityExtras = editing.kind === kind && editing.location === location;
					next = sources.map((source) => source.id !== editingId ? source : {
						id: source.id,
						kind,
						name: trimmedName,
						location,
						...keepIdentityExtras && source.ref !== void 0 ? { ref: source.ref } : {},
						...keepIdentityExtras && source.path !== void 0 ? { path: source.path } : {}
					});
				}
				if (!await saveSources(next, t(editing === void 0 ? "market.added" : "market.updated"))) return;
				const editedId = editingId;
				resetSourceForm();
				if (editedId !== void 0) setSelectedId(editedId);
			};
			const removeSource = async (source) => {
				const next = sources.filter((item) => item.id !== source.id);
				if (!await saveSources(next, t("market.removed"))) return;
				setPendingRemove(void 0);
				if (selectedId === source.id) setSelectedId(void 0);
				if (editingId === source.id) resetSourceForm();
			};
			const uninstallSkill = async (name) => {
				if (await callApi(market.uninstall(name), (failure) => showToast(failureText(failure, t))) === void 0) return;
				setPendingUninstall(void 0);
				showToast(t("market.uninstallSuccess", { name }));
				state.reload();
				setExternalRevision((value) => value + 1);
			};
			const meta = KIND_META[kind];
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(TabPage, { children: [
				state.loading && state.data === void 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Loading, { t }) : null,
				state.error === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(ErrorNotice, { message: t("loadFailed", { error: state.error }) }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
					onClick: state.reload,
					children: t("retry")
				})] }),
				actionError === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ErrorNotice, { message: actionError }),
				locked ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					className: "dps-notice dps-noticeWarn",
					children: t("market.locked")
				}) : null,
				state.data === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "dps-panelSection",
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("h3", {
								className: "dps-panelSectionTitle",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "dps-sectionIcon",
									children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
										name: "skill",
										size: 15
									})
								}), t("market.sources")] }), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
									className: "dps-inline",
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: "dps-sectionCount",
										children: t("market.summary", {
											sources: sources.length,
											installed: installed.length
										})
									}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Button, {
										size: "small",
										variant: "primary",
										disabled: locked,
										title: locked ? t("session.locked") : void 0,
										onClick: startCreate,
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
											name: "plus",
											size: 14
										}), t("market.addTitle")]
									})]
								})]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Disclosure, {
								label: t("market.rules"),
								title: t("market.rules"),
								icon: "info",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
									className: "dps-hint",
									children: t("market.warning")
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
									className: "dps-hint",
									children: t("market.howItWorks")
								})]
							}),
							sources.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(EmptyState, {
								icon: "skill",
								title: t("market.emptySources"),
								hint: t("market.emptySourcesHint")
							}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: "dps-stack",
								children: sources.map((source) => {
									const active = selected?.id === source.id;
									const builtin = source.kind === "skills-sh" && isDefaultMarketLocation(source.location);
									return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
										className: active ? "dps-card dps-sourceCardActive" : "dps-card",
										children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
											className: "dps-cardBody dps-stack",
											children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
												className: "dps-rowWrap",
												children: [
													/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Badge, {
														tone: "brand",
														children: t(KIND_META[source.kind].labelKey)
													}),
													/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
														className: "dps-listName",
														children: source.name
													}),
													builtin ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Badge, { children: t("market.builtin") }) : null,
													/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: "dps-grow" }),
													/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
														size: "small",
														variant: active ? "default" : "ghost",
														onClick: () => setSelectedId(source.id),
														children: active ? t("market.browsing") : t("market.browse")
													}),
													builtin ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
														size: "small",
														disabled: locked || saving,
														onClick: () => startEdit(source),
														children: t("edit")
													}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
														size: "small",
														variant: "danger",
														disabled: locked || saving,
														onClick: () => setPendingRemove(source),
														children: t("market.remove")
													})] })
												]
											}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
												className: "dps-rowWrap",
												children: [
													/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
														className: "dps-mono dps-faint dps-pathText",
														title: source.location,
														children: source.location
													}),
													source.ref === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Badge, { children: t("market.ref", { ref: source.ref }) }),
													source.path === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Badge, { children: t("market.subpath", { path: source.path }) })
												]
											})]
										})
									}, source.id);
								})
							})
						]
					}),
					selected === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(SourceBrowser, {
						source: selected,
						t,
						locked,
						externalRevision,
						onChanged: () => {
							state.reload();
							setExternalRevision((value) => value + 1);
						},
						showToast
					}, selected.id),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "dps-panelSection",
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("h3", {
								className: "dps-panelSectionTitle",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "dps-sectionIcon",
									children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
										name: "archive",
										size: 15
									})
								}), t("market.installedTitle")] }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "dps-sectionCount",
									children: installed.length
								})]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: "dps-hint",
								children: t("market.installedHint")
							}),
							installed.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(EmptyState, {
								icon: "archive",
								title: t("market.installedEmpty")
							}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: "dps-stack",
								children: installed.map((item) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
									className: "dps-card",
									children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: "dps-cardBody dps-stack",
										children: [
											/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
												className: "dps-rowWrap",
												children: [
													/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
														className: "dps-mono dps-listName",
														children: item.name
													}),
													item.sourceName === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Badge, { children: t("market.installedFrom", { source: item.sourceName }) }),
													/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: "dps-grow" }),
													/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
														size: "small",
														disabled: locked,
														onClick: () => setPendingUninstall(item.name),
														children: t("market.uninstall")
													})
												]
											}),
											item.description === "" ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
												className: "dps-hint",
												children: item.description
											}),
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
												className: "dps-mono dps-faint dps-pathText",
												title: item.path,
												children: item.path
											})
										]
									})
								}, item.name))
							})
						]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(ConfirmDialog, {
						open: pendingRemove !== void 0,
						title: t("market.removeTitle"),
						message: pendingRemove === void 0 ? "" : t("market.removeMessage", { name: pendingRemove.name }),
						confirmLabel: t("market.remove"),
						cancelLabel: t("cancel"),
						danger: true,
						onCancel: () => setPendingRemove(void 0),
						onConfirm: () => {
							if (pendingRemove !== void 0) removeSource(pendingRemove);
						}
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Modal, {
						open: formOpen,
						title: editingId === void 0 ? t("market.addTitle") : t("market.editTitle"),
						onClose: closeSourceForm,
						footer: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
							onClick: closeSourceForm,
							disabled: saving,
							children: t("cancel")
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Button, {
							variant: "primary",
							disabled: locked || saving,
							onClick: () => void submitSource(),
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
								name: editingId === void 0 ? "plus" : "check",
								size: 14
							}), saving ? t("saving") : editingId === void 0 ? t("market.add") : t("market.save")]
						})] }),
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "dps-stack",
							children: [
								actionError === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ErrorNotice, { message: actionError }),
								/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
									className: "dps-fieldRow",
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Field, {
										label: t("market.kind"),
										children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Select, {
											value: kind,
											onChange: (value) => setKind(value),
											children: [
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
													value: "skills-sh",
													children: t("market.kind.skills-sh")
												}),
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
													value: "github",
													children: t("market.kind.github")
												}),
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
													value: "local",
													children: t("market.kind.local")
												})
											]
										})
									}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Field, {
										label: t("market.name"),
										hint: t("market.nameHint"),
										children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(TextInput, {
											value: nameInput,
											onChange: setNameInput,
											placeholder: t("market.namePlaceholder")
										})
									})]
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Field, {
									label: t("market.location"),
									hint: t(meta.hintKey),
									children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(TextInput, {
										value: locationInput,
										onChange: setLocationInput,
										placeholder: t(meta.placeholderKey)
									})
								})
							]
						})
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(ConfirmDialog, {
						open: pendingUninstall !== void 0,
						title: t("market.uninstallTitle"),
						message: pendingUninstall === void 0 ? "" : t("market.uninstallMessage", { name: pendingUninstall }),
						confirmLabel: t("market.uninstall"),
						cancelLabel: t("cancel"),
						danger: true,
						onCancel: () => setPendingUninstall(void 0),
						onConfirm: () => {
							if (pendingUninstall !== void 0) uninstallSkill(pendingUninstall);
						}
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Toast, { message: toast })
				] })
			] });
		}
		// src/client/components/TrashView.tsx
		/**
		* 回收站（管理界面「回收站」页签）。
		*
		* 提示词、能力方案与会话层共用同一个软删除目录；这里统一列出、恢复或清空。
		* 独立成页面是因为回收站已不只服务人设档案：再折叠在提示词页面底部，
		* 管理方案或会话配置的软删除记录还要先绕到「人设档案」才能找到。
		*
		* @module dsh-prompt-scope/client/components/TrashView
		*/
		/** 回收站条目种类的中文名；未知种类原样显示。 */
		function trashKindLabel(t, kind) {
			return kind === "layer" ? t("trash.kind.layer") : kind === "plan" ? t("trash.kind.plan") : kind === "prompt" ? t("trash.kind.prompt") : kind ?? "";
		}
		/** 回收站条目的展示名：会话层用短 id，避免一长串 session key 撑满列表。 */
		function trashDisplayName(t, entry) {
			if (entry.kind !== "layer") return entry.name ?? entry.id ?? t("unnamed");
			const key = String(entry.id ?? entry.name ?? "");
			const core = key.startsWith("session-") ? key.slice(8) : key;
			return t("trash.layerName", { id: core.length > 12 ? `${core.slice(0, 8)}…` : core });
		}
		/** 回收站页签。 */
		function TrashView(props) {
			const { t } = props;
			const locked = useLocked();
			const [busy, setBusy] = (0, react.useState)(false);
			/** 待确认的不可恢复操作：清空全部，或删除某一条；`undefined` 表示没有弹窗。 */
			const [confirm, setConfirm] = (0, react.useState)(void 0);
			const [actionError, setActionError] = (0, react.useState)(void 0);
			const [toast, showToast] = useToast();
			const load = (0, react.useCallback)(async () => {
				const result = await trash.list();
				if (!result.ok) throw new Error(failureText(result, t));
				return result.items;
			}, [t]);
			const state = useAsync(load, [load]);
			const entries = state.data ?? [];
			/** 从回收站恢复一条（`ref` 原样回传 Host）。 */
			const restore = async (entry) => {
				setActionError(void 0);
				if (await callApi(trash.restore(entry.ref), (failure) => setActionError(failureText(failure, t))) === void 0) return;
				state.reload();
				showToast(t("trash.restored"));
			};
			/** 永久删除一条（不可恢复操作，先确认）；其余条目保留。 */
			const removeOne = async (entry) => {
				setBusy(true);
				setActionError(void 0);
				const result = await callApi(trash.delete(entry.ref), (failure) => setActionError(failureText(failure, t)));
				setBusy(false);
				setConfirm(void 0);
				if (result === void 0) return;
				state.reload();
				showToast(t("trash.deleteDone"));
			};
			/** 清空回收站（不可恢复操作，先确认）。 */
			const clear = async () => {
				setBusy(true);
				setActionError(void 0);
				const result = await callApi(trash.clear(), (failure) => setActionError(failureText(failure, t)));
				setBusy(false);
				setConfirm(void 0);
				if (result === void 0) return;
				state.reload();
				showToast(t("trash.clear"));
			};
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(TabPage, { children: [
				/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Toolbar, { children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(CountChip, { children: t("trash.count", { count: entries.length }) }),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: "dps-grow" }),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Button, {
						variant: "danger",
						size: "small",
						disabled: locked || entries.length === 0,
						onClick: () => setConfirm({ kind: "all" }),
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
							name: "trash",
							size: 13
						}), t("trash.clear")]
					})
				] }),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					className: "dps-hint",
					children: t("trash.hint")
				}),
				locked ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					className: "dps-notice dps-noticeWarn",
					children: t("session.locked")
				}) : null,
				actionError === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ErrorNotice, { message: actionError }),
				state.error === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(ErrorNotice, { message: t("trash.loadFailed", { error: state.error }) }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
					onClick: state.reload,
					children: t("retry")
				})] }),
				state.loading ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Loading, { t }) : null,
				!state.loading && entries.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(EmptyState, {
					icon: "archive",
					title: t("trash.empty"),
					hint: t("trash.emptyHint")
				}) : null,
				entries.length === 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("ul", {
					className: "dps-list",
					children: entries.map((entry, index) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("li", {
						className: "dps-listItem dps-kindTrash",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "dps-listMain",
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "dps-listHeader",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "dps-listName",
									title: entry.kind === "layer" ? String(entry.name ?? entry.id ?? "") : void 0,
									children: trashDisplayName(t, entry)
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Badge, { children: trashKindLabel(t, entry.kind) })]
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: "dps-listMeta",
								children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("trash.trashedAt", { time: formatTime(entry.deletedAt, t) }) })
							})]
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "dps-listActions",
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Button, {
								size: "small",
								onClick: () => void restore(entry),
								disabled: locked || entry.ref === void 0,
								title: entry.ref === void 0 ? t("unknown") : void 0,
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
									name: "restore",
									size: 13
								}), t("trash.restore")]
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(IconButton, {
								icon: "trash",
								label: t("delete"),
								danger: true,
								onClick: () => setConfirm({
									kind: "entry",
									entry
								}),
								disabled: locked || entry.ref === void 0
							})]
						})]
					}, `${index}-${String(entry.id ?? entry.name ?? "")}`))
				}),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)(ConfirmDialog, {
					open: confirm !== void 0,
					title: t("confirmDelete"),
					message: confirm === void 0 ? "" : confirm.kind === "all" ? t("trash.clearConfirm") : t("trash.deleteConfirm", { name: trashDisplayName(t, confirm.entry) }),
					confirmLabel: confirm?.kind === "all" ? t("trash.clear") : t("delete"),
					cancelLabel: t("cancel"),
					danger: true,
					busy,
					onCancel: () => setConfirm(void 0),
					onConfirm: () => {
						if (confirm === void 0) return;
						if (confirm.kind === "all") clear();
						else removeOne(confirm.entry);
					}
				}),
				/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Toast, { message: toast })
			] });
		}
		// src/client/session-draft.ts
		/**
		* 由一份项目 MCP 视图推导开关草稿。
		*
		* 基线取 `shouldConnect`（已保存状态解析出的「本会话是否应当连接」）：继承会话的开关
		* 只覆盖工作区已启动的 server，显式方案会话的开关覆盖全部可连项。
		*/
		function projectMcpDraftOf(view) {
			if (view === void 0 || view.root === void 0 || view.fileHash === void 0) return {
				switches: {},
				saved: {}
			};
			const saved = {};
			for (const item of view.items) saved[item.name] = item.shouldConnect;
			return {
				switches: { ...saved },
				saved,
				file: {
					root: view.root,
					fileHash: view.fileHash
				}
			};
		}
		/** 用一份视图重置项目 MCP 草稿（方案切换后的预览到达时用）。 */
		function withProjectMcp(draft, view) {
			return {
				...draft,
				projectMcp: projectMcpDraftOf(view),
				dirty: {
					...draft.dirty,
					projectMcp: false
				}
			};
		}
		/** 项目 MCP 开关是否有未保存改动。 */
		function isProjectMcpDirty(draft) {
			return draft !== void 0 && !sameBoolMap(draft.projectMcp.switches, draft.projectMcp.saved);
		}
		/** 会话层：新返回结构优先 `layers.session`，兼容旧的 `layer` 字段。 */
		function sessionLayerOf(state) {
			return state.layers?.session ?? state.layer ?? null;
		}
		/** 空真实 MCP 选择。 */
		const EMPTY_MCP = {
			mode: "all",
			servers: [],
			disabled: [],
			disabledTools: {}
		};
		/** 空插件工具组选择。 */
		const EMPTY_PLUGIN_TOOLS = {
			mode: "all",
			groups: [],
			disabled: [],
			disabledTools: {}
		};
		/** 目录里的真实 MCP server。 */
		function realServersOf(data) {
			return data.servers.filter((server) => server.kind !== "plugin");
		}
		/** 目录里的插件工具组（伪 server）。 */
		function pluginServersOf(data) {
			return data.servers.filter((server) => server.kind === "plugin");
		}
		/** 真实 server 在当前选择下是否启用。 */
		function realServerChecked(mcp, name) {
			if (mcp.disabled.includes(name)) return false;
			if (mcp.mode === "all") return true;
			return mcp.servers.includes(name);
		}
		/** 插件组在当前选择下是否启用。 */
		function pluginGroupChecked(pluginTools, group) {
			if (pluginTools.disabled.includes(group)) return false;
			if (pluginTools.mode === "all") return true;
			return pluginTools.groups.includes(group);
		}
		/**
		* 草稿相对已保存配置是否有未保存改动。
		*
		* 除 dirty 字段外，`planId` / `promptId` 与初始值不同也算改动（切换能力方案走
		* previewDraft，不设置 dirty；人设档案独立选择）。`prepareCwd` 属于会话前选择，
		* 不是会话配置，不计入。
		*/
		function isDraftDirty(draft, data) {
			if (draft === void 0 || data === void 0) return false;
			const savedPlanId = sessionLayerOf(data.state)?.planId ?? "";
			if (draft.planId !== savedPlanId) return true;
			const savedPromptId = sessionLayerOf(data.state)?.promptId ?? "";
			if (draft.promptId !== savedPromptId) return true;
			const saved = draftOf(data, draft.prepareCwd);
			return draft.promptAppend !== saved.promptAppend || draft.skillMode !== saved.skillMode || !sameBoolMap(draft.skillEnabled, saved.skillEnabled) || draft.mcpMode !== saved.mcpMode || !sameBoolMap(draft.serverEnabled, saved.serverEnabled) || !sameNestedBoolMap(draft.toolEnabled, saved.toolEnabled) || draft.pluginMode !== saved.pluginMode || !sameBoolMap(draft.pluginEnabled, saved.pluginEnabled) || !sameBoolMap(draft.instructionEnabled, saved.instructionEnabled) || isProjectMcpDirty(draft);
		}
		/** 两张布尔表是否等价（键集合与值都相同）。 */
		function sameBoolMap(left, right) {
			const keys = /* @__PURE__ */ new Set([...Object.keys(left), ...Object.keys(right)]);
			for (const key of keys) if (left[key] !== right[key]) return false;
			return true;
		}
		/** 两层布尔表是否等价。 */
		function sameNestedBoolMap(left, right) {
			const keys = /* @__PURE__ */ new Set([...Object.keys(left), ...Object.keys(right)]);
			for (const key of keys) if (!sameBoolMap(left[key] ?? {}, right[key] ?? {})) return false;
			return true;
		}
		/**
		* 解析会话实际继承的能力方案来源。
		*
		* 只应在「会话没有显式绑定方案」时使用：优先级 workspace > global，与三层合并一致。
		* 某层的 `planId` 为空视为该层没配置方案，继续向上一层找。
		*/
		function inheritedPlanOf(data) {
			const layers = data.state.layers;
			const workspacePlanId = layers?.workspace?.planId;
			if (workspacePlanId !== null && workspacePlanId !== void 0) return {
				scope: "workspace",
				planId: workspacePlanId
			};
			const globalPlanId = layers?.global?.planId;
			if (globalPlanId !== null && globalPlanId !== void 0) return {
				scope: "global",
				planId: globalPlanId
			};
		}
		/**
		* 解析会话实际继承的人设档案来源。
		*
		* 与能力方案同一优先级：workspace > global；某层 promptId 为空视为未指定，继续向上。
		*/
		function inheritedPromptOf(data) {
			const layers = data.state.layers;
			const workspacePromptId = layers?.workspace?.promptId;
			if (workspacePromptId !== null && workspacePromptId !== void 0) return {
				scope: "workspace",
				promptId: workspacePromptId
			};
			const globalPromptId = layers?.global?.promptId;
			if (globalPromptId !== null && globalPromptId !== void 0) return {
				scope: "global",
				promptId: globalPromptId
			};
		}
		/** 由生效配置与目录推导草稿。 */
		function draftOf(data, previousCwd) {
			const effective = data.state.effective;
			const sessionLayer = sessionLayerOf(data.state);
			const layers = data.state.layers;
			const skillMode = effective?.skills.mode ?? ((effective?.skills.enabled ?? []).length > 0 ? "only" : "all");
			const skillEnabled = {};
			for (const skill of data.skills) {
				const enabledList = effective?.skills.enabled ?? [];
				const disabledList = effective?.skills.disabled ?? [];
				skillEnabled[skill.name] = skill.enabled ?? (disabledList.includes(skill.name) ? false : skillMode === "only" ? enabledList.includes(skill.name) : true);
			}
			const mcp = effective?.mcp ?? EMPTY_MCP;
			const pluginTools = effective?.pluginTools ?? EMPTY_PLUGIN_TOOLS;
			const serverEnabled = {};
			const toolEnabled = {};
			const pluginEnabled = {};
			for (const server of data.servers) {
				if (server.kind === "plugin") {
					const group = pluginGroupOf(server);
					pluginEnabled[group] = server.enabled ?? pluginGroupChecked(pluginTools, group);
					continue;
				}
				const checked = server.enabled ?? realServerChecked(mcp, server.name);
				serverEnabled[server.name] = checked;
				const disabledTools = new Set(mcp.disabledTools[server.name] ?? []);
				const perTool = {};
				for (const tool of server.tools) perTool[tool.name] = tool.enabled ?? (checked && !disabledTools.has(tool.name));
				toolEnabled[server.name] = perTool;
			}
			const instructionEnabled = {};
			for (const file of data.instructionFiles) instructionEnabled[file.displayPath] = file.enabled;
			normalizeInstructionGroups(data, instructionEnabled);
			return {
				instructionEnabled,
				planId: sessionLayer?.planId ?? "",
				promptId: sessionLayer?.promptId ?? "",
				promptAppend: effective?.promptAppend ?? "",
				skillMode,
				skillEnabled,
				mcpMode: mcp.mode,
				serverEnabled,
				toolEnabled,
				pluginMode: pluginTools.mode,
				pluginEnabled,
				projectMcp: projectMcpDraftOf(data.projectMcp),
				dirty: {
					promptAppend: false,
					skills: false,
					mcp: false,
					pluginTools: false,
					agentsMd: false,
					projectMcp: false
				},
				prepareCwd: layers?.workspace?.cwd ?? previousCwd
			};
		}
		/** 计算 `session.set` 的覆盖项：在既有覆盖上应用本次改动。 */
		function overridesOf(data, draft) {
			const overrides = { ...sessionLayerOf(data.state)?.overrides ?? {} };
			if (draft.dirty.promptAppend) overrides.promptAppend = draft.promptAppend === "" ? null : draft.promptAppend;
			if (draft.dirty.skills) {
				const checked = data.skills.filter((skill) => draft.skillEnabled[skill.name] !== false).map((skill) => skill.name);
				const unchecked = data.skills.filter((skill) => draft.skillEnabled[skill.name] === false).map((skill) => skill.name);
				overrides.skills = draft.skillMode === "only" ? {
					mode: "only",
					enabled: checked,
					disabled: []
				} : {
					mode: "all",
					enabled: [],
					disabled: unchecked
				};
			}
			if (draft.dirty.agentsMd) overrides.agentsMd = { disabled: disabledInstructionPaths(data.instructionFiles, draft.instructionEnabled) };
			if (draft.dirty.mcp) overrides.mcp = mcpOverrideOf(data, draft);
			if (draft.dirty.pluginTools) overrides.pluginTools = pluginToolsOverrideOf(data, draft);
			if (draft.dirty.projectMcp && draft.projectMcp.file !== void 0) {
				const on = Object.keys(draft.projectMcp.switches).filter((name) => draft.projectMcp.switches[name] === true);
				overrides.projectMcp = {
					root: draft.projectMcp.file.root,
					fileHash: draft.projectMcp.file.fileHash,
					started: draft.planId === "" ? [] : on,
					connected: on
				};
			}
			return Object.keys(overrides).length === 0 ? void 0 : overrides;
		}
		/** 真实 MCP 覆盖项：按 mode 生成名单；目录缺失时保留既有配置。 */
		function mcpOverrideOf(data, draft) {
			const real = realServersOf(data);
			const existing = data.state.effective?.mcp ?? EMPTY_MCP;
			const disabledTools = {};
			for (const server of real) {
				const hidden = server.tools.filter((tool) => draft.toolEnabled[server.name]?.[tool.name] === false).map((tool) => tool.name);
				if (hidden.length > 0) disabledTools[server.name] = hidden;
			}
			for (const [serverName, tools] of Object.entries(existing.disabledTools)) if (!real.some((server) => server.name === serverName)) disabledTools[serverName] = tools;
			if (real.length === 0) return {
				mode: existing.mode,
				servers: [...existing.servers],
				disabled: [...existing.disabled],
				disabledTools
			};
			if (draft.mcpMode === "only") return {
				mode: "only",
				servers: real.filter((server) => draft.serverEnabled[server.name] !== false).map((server) => server.name),
				disabled: existing.disabled.filter((name) => !real.some((server) => server.name === name)),
				disabledTools
			};
			const known = new Set(real.map((server) => server.name));
			for (const name of existing.servers) known.add(name);
			for (const name of existing.disabled) known.add(name);
			const disabled = new Set(existing.disabled.filter((name) => !real.some((server) => server.name === name)));
			for (const name of known) if (draft.serverEnabled[name] === false) disabled.add(name);
			return {
				mode: "all",
				servers: [],
				disabled: [...disabled],
				disabledTools
			};
		}
		/** 插件工具组覆盖项：按 mode 生成名单；目录缺失时保留既有配置。 */
		function pluginToolsOverrideOf(data, draft) {
			const plugins = pluginServersOf(data);
			const existing = data.state.effective?.pluginTools ?? EMPTY_PLUGIN_TOOLS;
			const groups = plugins.map((server) => pluginGroupOf(server));
			if (plugins.length === 0) return {
				mode: existing.mode,
				groups: [...existing.groups],
				disabled: [...existing.disabled],
				disabledTools: { ...existing.disabledTools }
			};
			if (draft.pluginMode === "only") return {
				mode: "only",
				groups: groups.filter((group) => draft.pluginEnabled[group] !== false),
				disabled: existing.disabled.filter((group) => !groups.includes(group)),
				disabledTools: { ...existing.disabledTools }
			};
			const known = new Set(groups);
			for (const group of existing.groups) known.add(group);
			for (const group of existing.disabled) known.add(group);
			const disabled = new Set(existing.disabled.filter((group) => !groups.includes(group)));
			for (const group of known) if (draft.pluginEnabled[group] === false) disabled.add(group);
			return {
				mode: "all",
				groups: [],
				disabled: [...disabled],
				disabledTools: { ...existing.disabledTools }
			};
		}
		/** 层合并顺序：从粗到细；与 Host 的三层覆盖累加规则一致。 */
		const LAYER_MERGE_ORDER = [
			"global",
			"workspace",
			"session"
		];
		/** 把一层 overrides 累加到目标（字段级；mcp 的工具映射按 server 合并）。 */
		function applyOverrides(target, next) {
			if (next === void 0) return;
			if (next.promptAppend !== void 0) target.promptAppend = next.promptAppend;
			if (next.skills !== void 0) {
				target.skills = {
					...target.skills,
					...next.skills
				};
				if (next.skills.mode === void 0 && next.skills.enabled !== void 0) target.skills.mode = next.skills.enabled.length > 0 ? "only" : "all";
			}
			if (next.agentsMd !== void 0) target.agentsMd = { disabled: [...next.agentsMd.disabled ?? []] };
			if (next.mcp !== void 0) target.mcp = {
				...target.mcp,
				...next.mcp,
				disabled: next.mcp.disabled ?? target.mcp?.disabled,
				disabledTools: {
					...target.mcp?.disabledTools,
					...next.mcp.disabledTools
				}
			};
			if (next.pluginTools !== void 0) target.pluginTools = {
				...target.pluginTools,
				...next.pluginTools,
				disabled: next.pluginTools.disabled ?? target.pluginTools?.disabled,
				disabledTools: {
					...target.pluginTools?.disabledTools,
					...next.pluginTools.disabledTools
				}
			};
		}
		/** 本地合并真实 MCP 选择：与 Host 的 `mergeMcp` 同规则，仅供面板预览。 */
		function mergeMcpLocal(base, override) {
			const mode = override?.mode ?? base.mode;
			return {
				mode,
				servers: mode === "all" ? [] : [...override?.servers ?? base.servers],
				disabled: [...override?.disabled ?? base.disabled],
				disabledTools: {
					...base.disabledTools,
					...override?.disabledTools
				}
			};
		}
		/** 本地合并插件工具组选择。 */
		function mergePluginToolsLocal(base, override) {
			const mode = override?.mode ?? base.mode;
			return {
				mode,
				groups: mode === "all" ? [] : [...override?.groups ?? base.groups],
				disabled: [...override?.disabled ?? base.disabled],
				disabledTools: {
					...base.disabledTools,
					...override?.disabledTools
				}
			};
		}
		/**
		* 按「目标能力方案 + 三层已保存覆盖」重算面板草稿。
		*
		* 切换能力方案是整体选择：**未保存的字段改动不参与预览**，否则切到新方案后
		* 技能 / MCP / AGENTS.md 仍被旧改动覆盖，看起来像「切了方案却没反应」。
		* 会话层只叠加已保存的 `overrides`，与保存后重算快照的输入保持一致——下面每个
		* 控件显示的就是「点保存后会生效的样子」，用户不用先保存再回看。
		* 项目 MCP 开关同样丢弃：目标方案下的基线要等 Host 按该方案重算（`mcp.discovery`
		* 带 `planId` 预览），到货后由 {@link withProjectMcp} 重建。
		*
		* @param data - 面板数据。
		* @param draft - 当前草稿（只取 `prepareCwd` 等非配置字段）；未保存改动会被丢弃。
		* @param planId - 目标能力方案；空串表示不绑定。
		* @returns 更新后的草稿（`planId`、各控件显示值；dirty 标记全部复位）。
		*/
		function previewDraft(data, draft, planId) {
			const resolvedPlanId = planId === "" ? inheritedPlanOf(data)?.planId ?? "" : planId;
			const plan = resolvedPlanId === "" ? void 0 : data.plans.find((candidate) => candidate.id === resolvedPlanId);
			const overrides = {};
			const layers = data.state.layers;
			const byScope = {
				global: layers?.global?.overrides,
				workspace: layers?.workspace?.overrides,
				session: layers?.session?.overrides
			};
			for (const scope of LAYER_MERGE_ORDER) applyOverrides(overrides, byScope[scope]);
			const baseSkills = plan?.skills ?? {
				mode: "all",
				enabled: [],
				disabled: []
			};
			const skillMode = overrides.skills?.mode ?? (overrides.skills?.enabled !== void 0 ? overrides.skills.enabled.length > 0 ? "only" : "all" : baseSkills.mode ?? (baseSkills.enabled.length > 0 ? "only" : "all"));
			const skillWhitelist = new Set(overrides.skills?.enabled ?? baseSkills.enabled);
			const skillBlacklist = new Set(overrides.skills?.disabled ?? baseSkills.disabled);
			const skillEnabled = {};
			for (const skill of data.skills) skillEnabled[skill.name] = skillBlacklist.has(skill.name) ? false : skillMode === "only" ? skillWhitelist.has(skill.name) : true;
			const mcp = mergeMcpLocal(plan?.mcp ?? EMPTY_MCP, overrides.mcp);
			const pluginTools = mergePluginToolsLocal(plan?.pluginTools ?? EMPTY_PLUGIN_TOOLS, overrides.pluginTools);
			const serverEnabled = {};
			const toolEnabled = {};
			const pluginEnabled = {};
			for (const server of data.servers) {
				if (server.kind === "plugin") {
					const group = pluginGroupOf(server);
					pluginEnabled[group] = pluginGroupChecked(pluginTools, group);
					continue;
				}
				const checked = realServerChecked(mcp, server.name);
				serverEnabled[server.name] = checked;
				const hidden = new Set(mcp.disabledTools[server.name] ?? []);
				const perTool = {};
				for (const tool of server.tools) perTool[tool.name] = checked && !hidden.has(tool.name);
				toolEnabled[server.name] = perTool;
			}
			const disabledInstructions = new Set(overrides.agentsMd?.disabled ?? plan?.agentsMd?.disabled ?? []);
			const instructionEnabled = {};
			for (const file of data.instructionFiles) instructionEnabled[file.displayPath] = !disabledInstructions.has(file.displayPath);
			normalizeInstructionGroups(data, instructionEnabled);
			return {
				...draft,
				planId,
				promptAppend: overrides.promptAppend ?? "",
				skillMode,
				skillEnabled,
				mcpMode: mcp.mode,
				serverEnabled,
				toolEnabled,
				pluginMode: pluginTools.mode,
				pluginEnabled,
				instructionEnabled,
				projectMcp: {
					switches: {},
					saved: {}
				},
				dirty: {
					promptAppend: false,
					skills: false,
					mcp: false,
					pluginTools: false,
					agentsMd: false,
					projectMcp: false
				}
			};
		}
		/**
		* 合并组（同内容/同真实路径只下发一份）的勾选状态必须一致。
		*
		* 以组内首领（实际下发的那份）为准，把同组其它路径拉齐：否则会出现
		* 「一份勾着、一份不勾」的假象——用户以为关掉了某份，其实 DSH 只认其中一份，
		* 保存后还会把不一致的禁用名单写进会话层。
		*
		* @param data - 面板数据（含指令清单与合并关系）。
		* @param map - 待归一化的「displayPath → 是否启用」表（原地修改）。
		*/
		function normalizeInstructionGroups(data, map) {
			for (const file of data.instructionFiles) {
				const leader = file.mergeLeader;
				if (leader === void 0) continue;
				const state = map[leader] ?? true;
				for (const path of [leader, ...file.mergedWith ?? []]) map[path] = state;
			}
		}
		// src/client/panel-state.ts
		/**
		* 会话面板的跨槽位开关状态。
		*
		* `conversation.input.left`（入口按钮）与 `shell.overlay`（浮层本体）是两次独立注册、
		* 独立渲染的槽位组件，需要共享"当前打开了哪个会话的面板"。状态放在模块级变量中，
		* 通过订阅通知两边的 React 组件更新；随插件 bundle 卸载自然消失。
		*
		* 浮层挂在 `shell.overlay`（root 作用域的 frame-wide floating layer），
		* 不受 composer 祖先 containing block 影响，`position: fixed` 相对视口定位。
		*
		* @module dsh-prompt-scope/client/panel-state
		*/
		/** 监听器集合。 */
		const listeners = /* @__PURE__ */ new Set();
		/** 当前打开面板的会话标识；同一时刻最多一个。 */
		let activeSessionId;
		/** 通知所有订阅者（复制一份，允许回调内反订阅）。 */
		function notify() {
			for (const listener of [...listeners]) listener();
		}
		/** 订阅开关变化。 */
		function subscribePanelState(listener) {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		}
		/** 打开某会话的面板。 */
		function openPanel(sessionId) {
			if (activeSessionId === sessionId) return;
			activeSessionId = sessionId;
			notify();
		}
		/** 关闭面板。 */
		function closePanel() {
			if (activeSessionId === void 0) return;
			activeSessionId = void 0;
			notify();
		}
		/** 订阅当前打开面板的会话标识。 */
		function useActivePanel() {
			const [sessionId, setSessionId] = (0, react.useState)(activeSessionId);
			(0, react.useEffect)(() => {
				const sync = () => setSessionId(activeSessionId);
				sync();
				return subscribePanelState(sync);
			}, []);
			return {
				sessionId,
				close: closePanel
			};
		}
		/**
		* 组件内绑定某会话的面板开关。
		*
		* @param sessionId - 会话标识；`undefined` 时恒为关闭且不可改。
		* @returns `[open, setOpen]`。
		*/
		function usePanelOpen(sessionId) {
			const [open, setOpen] = (0, react.useState)(() => sessionId === void 0 ? false : activeSessionId === sessionId);
			(0, react.useEffect)(() => {
				if (sessionId === void 0) return;
				const sync = () => setOpen(activeSessionId === sessionId);
				sync();
				return subscribePanelState(sync);
			}, [sessionId]);
			return [open, (next) => {
				if (sessionId === void 0) return;
				if (next) openPanel(sessionId);
				else closePanel();
			}];
		}
		// src/client/components/SessionPanel.tsx
		/**
		* 会话面板：`conversation.input.left` 的入口按钮 + `shell.overlay` 的右侧抽屉本体。
		*
		* 抽屉挂在 root 作用域的 frame-wide floating layer，`position: fixed` 相对视口，
		* 不受 composer 祖先 containing block 与滚动容器的裁剪。
		*
		* 面板数据来自 Host：`session.state` 给出三层作用域与合并结果，`catalog.skills` /
		* `catalog.mcp` 给出当前会话可选的技能与 MCP，`session.pending` 给出尚未消费的
		* 会话前选择。保存走 `session.set`，恢复默认走 `session.reset`；
		* 改动在会话发出第一条消息时定型，之后配置锁定。
		*
		* @module dsh-prompt-scope/client/components/SessionPanel
		*/
		/** 输入框左侧的入口按钮。 */
		function SessionTrigger(props) {
			const { t, sessionId } = props;
			const [open, setOpen] = usePanelOpen(sessionId);
			if (sessionId === void 0) return null;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
				type: "button",
				className: "dps-trigger",
				title: t("session.tooltip"),
				"aria-label": t("session.openPanel"),
				"aria-haspopup": "dialog",
				"aria-expanded": open,
				onClick: () => setOpen(!open),
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("svg", {
						width: "14",
						height: "14",
						viewBox: "0 0 16 16",
						fill: "none",
						"aria-hidden": "true",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("rect", {
							x: "2.5",
							y: "3",
							width: "11",
							height: "10",
							rx: "1.5",
							stroke: "currentColor",
							strokeWidth: "1.2"
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", {
							d: "M4.8 6.2h6.4M4.8 8.6h6.4M4.8 11h3.6",
							stroke: "currentColor",
							strokeWidth: "1.2",
							strokeLinecap: "round"
						})]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: "dps-triggerLabel",
						children: t("session.openPanel")
					}),
					open ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: "dps-triggerDot",
						"aria-hidden": "true"
					}) : null
				]
			});
		}
		/** 会话抽屉本体（注册在 `shell.overlay`）；未打开时渲染 `null`。 */
		function SessionOverlay(props) {
			const { t } = props;
			const { sessionId, close } = useActivePanel();
			if (sessionId === void 0) return null;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(SessionPanelBody, {
				t,
				sessionId,
				onClose: close
			});
		}
		/** 组全选/取消：把组内技能的会话勾选态统一设为 `checked`。 */
		function toggleSkillGroup(current, group, checked) {
			const next = { ...current };
			for (const skill of group.skills) next[skill.name] = checked;
			return next;
		}
		/** 勾选/取消一个真实 MCP server：连带把其下工具统一设为同一状态（勾 server 即全选工具）。 */
		function toggleServer(current, server, checked) {
			return {
				...current,
				serverEnabled: {
					...current.serverEnabled,
					[server.name]: checked
				},
				toolEnabled: {
					...current.toolEnabled,
					[server.name]: Object.fromEntries(server.tools.map((tool) => [tool.name, checked]))
				},
				dirty: {
					...current.dirty,
					mcp: true
				}
			};
		}
		/** 勾选/取消单个工具。 */
		function toggleTool(current, server, tool, checked) {
			return {
				...current,
				toolEnabled: {
					...current.toolEnabled,
					[server.name]: {
						...current.toolEnabled[server.name] ?? {},
						[tool.name]: checked
					}
				},
				dirty: {
					...current.dirty,
					mcp: true
				}
			};
		}
		/** 勾选/取消一个插件工具组（按组名，不碰真实 MCP 选择）。 */
		function togglePluginGroup(current, server, checked) {
			const group = pluginGroupOf(server);
			return {
				...current,
				pluginEnabled: {
					...current.pluginEnabled,
					[group]: checked
				},
				dirty: {
					...current.dirty,
					pluginTools: true
				}
			};
		}
		/**
		* 一组指令文件：与技能分组同一套版式——组头是「读取序号 + 来源 + 数量」的三态复选框。
		*
		* 内容重复的文件（软链到同一份，或相同副本）标出「与哪份相同、只下发一次」并禁用勾选：
		* 勾它不会改变下发内容，留着可点反而误导。
		*/
		function InstructionFileGroup(props) {
			const { t, group, locked } = props;
			const selectable = selectableInstructionFiles(group.files);
			const total = selectable.length;
			const checked = selectable.filter((file) => props.checkedOf(file.displayPath)).length;
			const label = group.source ?? t("agents.groupUnknown");
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: "dps-skillGroup",
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					className: "dps-skillGroupHead",
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Checkbox, {
						checked: total > 0 && checked === total,
						indeterminate: checked > 0 && checked < total,
						disabled: locked || total === 0,
						title: t("session.agentsMdGroupToggle", { label }),
						label: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
							className: "dps-skillGroupTitle",
							children: [
								group.step === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Badge, {
									tone: "brand",
									children: t("agents.step", { step: group.step })
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "dps-mono",
									children: label
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Badge, { children: t("skills.groupCount", { count: group.files.length }) })
							]
						}),
						onChange: (next) => props.onToggleGroup({
							...group,
							files: selectable
						}, next)
					})
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					className: "dps-skillGroupBody",
					children: group.files.map((file) => {
						const sourceExcluded = file.sourceExcluded === true;
						const mergedPaths = file.mergeLeader === void 0 ? [] : [
							file.displayPath,
							file.mergeLeader,
							...file.mergedWith ?? []
						].filter((path, index, all) => all.indexOf(path) === index);
						return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "dps-rowWrap",
							children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Checkbox, {
									checked: sourceExcluded ? false : props.checkedOf(file.displayPath),
									disabled: locked || sourceExcluded,
									label: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: "dps-mono",
										children: file.displayPath
									}),
									onChange: (next) => props.onToggle(file.displayPath, next)
								}),
								mergedPaths.length === 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Disclosure, {
									label: t("session.agentsMdMerged", { count: mergedPaths.length }),
									title: t("session.agentsMdMerged", { count: mergedPaths.length }),
									children: [
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
											className: "dps-hint",
											children: t("session.agentsMdMergedHint")
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
											className: "dps-mono",
											children: t("session.agentsMdMergedLeader", { path: file.mergeLeader ?? "" })
										}),
										mergedPaths.filter((path) => path !== file.mergeLeader).map((path) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
											className: "dps-faint",
											children: t("session.agentsMdMergedSkipped", { path })
										}, path))
									]
								}),
								sourceExcluded ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Badge, {
									tone: "warn",
									children: t("agents.excludedBadge")
								}) : null
							]
						}, file.displayPath);
					})
				})]
			});
		}
		/** 浮层内容（打开时挂载，关闭即卸载以刷新数据）。 */
		function SessionPanelBody(props) {
			const { t, sessionId, onClose } = props;
			const locked = useLocked();
			const [draft, setDraft] = (0, react.useState)(void 0);
			const [saving, setSaving] = (0, react.useState)(false);
			const [preparing, setPreparing] = (0, react.useState)(false);
			const [actionError, setActionError] = (0, react.useState)(void 0);
			const [confirmReset, setConfirmReset] = (0, react.useState)(false);
			const [resetBusy, setResetBusy] = (0, react.useState)(false);
			const [previewOpen, setPreviewOpen] = (0, react.useState)(false);
			const [instructionPreviewOpen, setInstructionPreviewOpen] = (0, react.useState)(false);
			const [confirmClose, setConfirmClose] = (0, react.useState)(false);
			const [toast, showToast] = useToast();
			const load = (0, react.useCallback)(async () => {
				const [stateResult, planResult, promptResult, skillResult, mcpResult, pendingResult, agentResult, instructionsResult, pluginResult, projectMcpResult] = await Promise.all([
					sessions.state(sessionId),
					plans.list(),
					prompts.list(),
					catalog.skills(sessionId),
					catalog.mcp(sessionId),
					sessions.pending(),
					sessions.agents(),
					catalog.instructionFiles(sessionId),
					catalog.pluginTools(),
					projectMcp.discovery(sessionId)
				]);
				if (!stateResult.ok) throw new Error(failureText(stateResult, t));
				if (!planResult.ok) throw new Error(failureText(planResult, t));
				return {
					state: stateResult,
					plans: planResult.items,
					prompts: promptResult.ok ? promptResult.items : [],
					skills: skillResult.ok ? skillResult.items : [],
					sources: skillResult.ok ? skillResult.sources ?? [] : [],
					servers: mcpResult.ok ? mcpResult.servers : [],
					mcpPtc: mcpResult.ok && mcpResult.ptc === true,
					pending: pendingResult.ok ? pendingResult.items : [],
					agents: agentResult.ok ? agentResult.items : [],
					instructionFiles: instructionsResult.ok ? instructionsResult.items : [],
					pluginSources: pluginResult.ok ? pluginResult.items : [],
					...projectMcpResult.ok ? { projectMcp: projectMcpResult.discovery } : { projectMcpError: failureText(projectMcpResult, t) },
					...skillResult.ok ? {} : { skillsError: failureText(skillResult, t) },
					...mcpResult.ok ? {} : { mcpError: failureText(mcpResult, t) },
					...pendingResult.ok ? {} : { pendingError: failureText(pendingResult, t) }
				};
			}, [sessionId, t]);
			const state = useAsync(load, [load]);
			/**
			* 「刷新项目状态」只重读项目 `.mcp.json` 的发现结果，不该把用户已经选好的方案
			* 重置回已保存值（否则下拉看起来自己跳回「继承工作区」）。
			*/
			const keepPlanOnReloadRef = (0, react.useRef)(false);
			(0, react.useEffect)(() => {
				if (state.data === void 0) return;
				const keepPlan = keepPlanOnReloadRef.current;
				keepPlanOnReloadRef.current = false;
				setDraft((previous) => {
					const next = draftOf(state.data, previous?.prepareCwd ?? "");
					return keepPlan && previous !== void 0 ? {
						...next,
						planId: previous.planId
					} : next;
				});
			}, [state.data]);
			const data = state.data;
			const active = data?.state.active !== false && data?.state.effective !== void 0;
			const bound = active && data?.state.bound !== false;
			/**
			* frozen=本会话已开始对话，配置已定型、此后只读。
			*
			* 与 active/bound 都不同维度：会话结束、插件重启后仍保持冻结。
			* 冻结后唯一可用的操作是预览，保存与恢复默认都必须禁用。
			*/
			const frozen = data?.state.frozen === true;
			const sessionLayer = data === void 0 ? null : sessionLayerOf(data.state);
			/** 会话未显式绑定方案时实际继承的来源（工作区优先于全局），用于下拉标识与只读判定。 */
			const inheritedPlan = data === void 0 ? void 0 : inheritedPlanOf(data);
			const inheritedPlanName = inheritedPlan === void 0 ? void 0 : data?.plans.find((plan) => plan.id === inheritedPlan.planId)?.name ?? inheritedPlan.planId;
			const inheritedSourceName = inheritedPlan === void 0 || inheritedPlanName === void 0 ? void 0 : t("session.planInheritedName", {
				scope: inheritedPlan.scope === "workspace" ? t("scope.workspace") : t("scope.global"),
				plan: inheritedPlanName
			});
			/** 会话未独立指定人设档案时实际继承的来源（工作区优先于全局）。 */
			const inheritedPrompt = data === void 0 ? void 0 : inheritedPromptOf(data);
			const inheritedPromptName = inheritedPrompt === void 0 ? void 0 : data?.prompts.find((prompt) => prompt.id === inheritedPrompt.promptId)?.name ?? inheritedPrompt.promptId;
			const inheritedPromptSourceName = inheritedPrompt === void 0 || inheritedPromptName === void 0 ? void 0 : t("session.profileInheritedName", {
				scope: inheritedPrompt.scope === "workspace" ? t("scope.workspace") : t("scope.global"),
				name: inheritedPromptName
			});
			const profileName = data?.state.effective?.promptId === void 0 || data.state.effective.promptId === null ? t("scope.promptNone") : data.prompts.find((prompt) => prompt.id === data.state.effective?.promptId)?.name ?? data.state.effective.promptId;
			const sourcePlanName = sessionLayer !== null && sessionLayer.planId !== null ? data?.plans.find((plan) => plan.id === sessionLayer.planId)?.name ?? sessionLayer.planId : inheritedSourceName ?? t("session.planDefault");
			/** 已保存的能力方案：与草稿里的选择不同时说明当前是「切换预览」状态。 */
			const savedPlanId = sessionLayer?.planId ?? "";
			/** 方案已切换但还没点「保存并应用」（含切回继承）。 */
			const planSwitching = draft !== void 0 && draft.planId !== savedPlanId;
			/** 人设档案独立于能力方案：继承方案时改了人设档案也要允许保存。 */
			const promptSwitching = draft !== void 0 && draft.promptId !== (sessionLayer?.promptId ?? "");
			/**
			* 尚未保存的方案对应的项目视图（只读，不写层）。
			*
			* Host 的发现结果按「已保存的 planId」算模式；方案还在草稿里时，视图要按草稿重算，
			* 否则切回继承后仍显示显式方案留下的「已启动 / 已连接」。到货后同时用它重建开关
			* 草稿：切换方案即丢弃未保存的开关改动。
			*/
			const [projectMcpPreview, setProjectMcpPreview] = (0, react.useState)(void 0);
			(0, react.useEffect)(() => {
				if (draft === void 0 || data === void 0) return;
				const planId = draft.planId;
				setProjectMcpPreview(void 0);
				if (planId === savedPlanId) return;
				let alive = true;
				projectMcp.discovery(sessionId, planId === "" ? null : planId).then((result) => {
					if (!alive || !result.ok) return;
					setProjectMcpPreview({
						planId,
						discovery: result.discovery
					});
					setDraft((current) => current === void 0 || current.planId !== planId ? current : withProjectMcp(current, result.discovery));
				});
				return () => {
					alive = false;
				};
			}, [
				draft?.planId,
				savedPlanId,
				sessionId,
				data
			]);
			/** 渲染用视图：方案切换中就展示「保存后」的状态。 */
			const projectMcpView = planSwitching ? projectMcpPreview?.planId === draft?.planId ? projectMcpPreview.discovery : void 0 : data?.projectMcp;
			/**
			* 继承自工作区/全局方案时，下方配置只读：要调整必须先选择会话域的能力方案。
			*
			* 只有「确实有方案可继承」才锁；工作区与全局都没配方案时，默认就是空配置，
			* 允许直接在本会话调整。
			*/
			const inheritedLocked = draft !== void 0 && draft.planId === "" && inheritedPlan !== void 0;
			const inheritedLockedHint = inheritedLocked ? t("session.inheritedLockedHint", { source: inheritedSourceName ?? "" }) : void 0;
			const configLocked = frozen || inheritedLocked;
			const skillGroups = groupSkills(data?.skills ?? [], data?.sources ?? [], t);
			/** `only` 模式下当前勾选的技能数：用于提示「空名单=全部停用」。 */
			const skillCheckedCount = data?.skills.filter((skill) => draft?.skillEnabled[skill.name] !== false).length ?? 0;
			const mcpServers = (0, react.useMemo)(() => (data?.servers ?? []).filter((server) => server.kind !== "plugin"), [data?.servers]);
			const pluginGroups = (0, react.useMemo)(() => groupPluginServers(data?.servers ?? [], data?.pluginSources ?? [], { hideExcluded: true }), [data?.servers, data?.pluginSources]);
			const pluginTotal = (0, react.useMemo)(() => pluginTotals(pluginGroups), [pluginGroups]);
			/** 伪 server → 所属插件来源：判断停用的是不是 DSH 内建插件。 */
			const pluginSourceOf = (0, react.useMemo)(() => {
				const map = /* @__PURE__ */ new Map();
				for (const group of pluginGroups) for (const entry of group.groups) map.set(entry.server.name, group);
				return map;
			}, [pluginGroups]);
			/**
			* 项目 MCP 的模式跟着「面板里选中的方案」走，而不是已保存的方案。
			*
			* 继承工作区：工作区层管启动、本会话只管连接；
			* 显式选方案（未保存也算）：会话自己管启动+连接，不再受工作区是否启动约束。
			*/
			const projectMcpMode = draft === void 0 || draft.planId === "" ? "inherited" : "plan";
			/** 待确认的 DSH 内建停用：插件级或组级，确认后才写草稿。 */
			const [pendingDisable, setPendingDisable] = (0, react.useState)(void 0);
			/** 待确认的「仅启用勾选」切换：MCP / 技能 / 插件工具组共用。 */
			const [pendingModeOnly, setPendingModeOnly] = (0, react.useState)(void 0);
			/** 项目 MCP 连接操作进行中（防止重复点击）。 */
			const [projectMcpBusy, setProjectMcpBusy] = (0, react.useState)(false);
			/**
			* 勾选/取消项目 MCP 开关：只改草稿。
			*
			* 启动/连接状态是会话层配置，与方案、技能勾选一样要点「保存到本会话」才写入；
			* 保存前不写层、不启动项目命令。
			*/
			const toggleProjectMcp = (name, checked) => {
				setDraft((current) => current === void 0 ? current : {
					...current,
					projectMcp: {
						...current.projectMcp,
						switches: {
							...current.projectMcp.switches,
							[name]: checked
						}
					},
					dirty: {
						...current.dirty,
						projectMcp: true
					}
				});
			};
			/** 重试连接失败的 server：只按已保存状态重新对账，不改配置。 */
			const retryProjectMcp = async (name) => {
				setProjectMcpBusy(true);
				setActionError(void 0);
				const result = await callApi(projectMcp.retry(sessionId, [name]), (failure) => setActionError(failureText(failure, t)));
				setProjectMcpBusy(false);
				if (result === void 0) return;
				keepPlanOnReloadRef.current = true;
				state.reload();
			};
			/** 勾选/取消一个插件工具小组；停用 DSH 内建的小组先确认。 */
			const requestPluginGroupToggle = (server, checked) => {
				if (draft === void 0) return;
				const source = pluginSourceOf.get(server.name)?.source;
				if (!checked && source !== void 0 && source.plugin?.origin === "dsh") {
					setPendingDisable({
						name: sourceTitle(source),
						group: pluginGroupOf(server),
						count: server.tools.length,
						apply: () => setDraft(togglePluginGroup(draft, server, false))
					});
					return;
				}
				setDraft(togglePluginGroup(draft, server, checked));
			};
			/** 勾选/取消整个插件；停用 DSH 内建插件先确认。 */
			const requestPluginSourceToggle = (group, checked) => {
				if (draft === void 0) return;
				const apply = () => setDraft(group.groups.filter((entry) => entry.inView).reduce((next, entry) => togglePluginGroup(next, entry.server, checked), draft));
				if (!checked && group.source !== void 0 && group.source.plugin?.origin === "dsh") {
					setPendingDisable({
						name: sourceTitle(group.source),
						count: group.groups.reduce((sum, entry) => sum + entry.server.tools.length, 0),
						apply
					});
					return;
				}
				apply();
			};
			const instructionGroups = (0, react.useMemo)(() => groupInstructionFiles(visibleInstructionFiles(data?.instructionFiles ?? [])), [data?.instructionFiles]);
			const instructionDisabled = (0, react.useMemo)(() => (data?.instructionFiles ?? []).filter((file) => draft?.instructionEnabled[file.displayPath] === false).map((file) => file.displayPath), [data?.instructionFiles, draft?.instructionEnabled]);
			/** 保存会话覆盖项。 */
			const saveDraft = async () => {
				if (draft === null || draft === void 0 || data === void 0) return;
				setSaving(true);
				setActionError(void 0);
				const overrides = overridesOf(data, draft);
				const result = await callApi(sessions.set({
					sessionId,
					...draft.planId === "" ? {} : { planId: draft.planId },
					...draft.promptId === "" ? {} : { promptId: draft.promptId },
					...overrides === void 0 ? {} : { overrides }
				}), (failure) => setActionError(failureText(failure, t)));
				setSaving(false);
				if (result === void 0) return;
				state.reload();
				showToast(t("session.applied"));
			};
			/** 恢复默认：清除本会话配置，回到工作区/全局预设或初始状态。 */
			const resetSession = async () => {
				setResetBusy(true);
				const result = await callApi(sessions.reset(sessionId), (failure) => setActionError(failureText(failure, t)));
				setResetBusy(false);
				setConfirmReset(false);
				if (result === void 0) return;
				const layers = data?.state.layers;
				const target = layers?.workspace !== void 0 ? "session.resetToWorkspace" : layers?.global !== void 0 ? "session.resetToGlobal" : "session.resetToInitial";
				state.reload();
				showToast(t(target));
			};
			/** 会话前选择：为某个 cwd 预置能力方案，Host 在该目录新会话创建时消费一次。 */
			const prepareSelection = async () => {
				if (draft === void 0) return;
				const cwd = draft.prepareCwd.trim();
				if (cwd === "") {
					setActionError(t("scope.keyRequired"));
					return;
				}
				setPreparing(true);
				setActionError(void 0);
				const result = await callApi(sessions.prepare({
					cwd,
					...draft.planId === "" ? {} : { planId: draft.planId },
					...draft.promptId === "" ? {} : { promptId: draft.promptId }
				}), (failure) => setActionError(failureText(failure, t)));
				setPreparing(false);
				if (result === void 0) return;
				showToast(t("session.prepareDone", { token: result.item.token }));
				state.reload();
			};
			const layers = data?.state.layers;
			const dirty = isDraftDirty(draft, data);
			/** 项目 MCP 开关有未保存改动：继承态下也要能保存（只写本会话的连接覆盖）。 */
			const projectMcpDirty = isProjectMcpDirty(draft);
			/** 草稿里打开的项目 MCP：预览时临时连接，让它们的 MCP 段出现在结果里。 */
			const draftProjectMcp = (0, react.useMemo)(() => draft === void 0 || draft.projectMcp.file === void 0 ? void 0 : Object.entries(draft.projectMcp.switches).filter(([, on]) => on).map(([name]) => name), [draft?.projectMcp]);
			(0, react.useEffect)(() => {
				const onKeyDown = (event) => {
					if (event.key !== "Escape") return;
					if (previewOpen || confirmReset || confirmClose) return;
					if (dirty) setConfirmClose(true);
					else onClose();
				};
				document.addEventListener("keydown", onKeyDown);
				return () => document.removeEventListener("keydown", onKeyDown);
			}, [
				onClose,
				dirty,
				previewOpen,
				confirmReset,
				confirmClose
			]);
			/** 统一关闭入口：有未保存改动时先确认，取消则不关闭。 */
			const requestClose = () => {
				if (dirty) setConfirmClose(true);
				else onClose();
			};
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: "dps-drawerBackdrop",
				role: "presentation",
				onMouseDown: (event) => {
					if (event.target === event.currentTarget) requestClose();
				},
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("aside", {
					className: "dps-drawer dps-root",
					role: "dialog",
					"aria-modal": "true",
					"aria-label": t("session.panelTitle"),
					children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "dps-drawerHead",
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "dps-drawerTitleWrap",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "dps-drawerTitleMark",
									children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
										name: "scope",
										size: 16
									})
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h2", {
									className: "dps-drawerTitle",
									children: t("session.panelTitle")
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
									className: "dps-drawerSub",
									children: t("session.tooltip")
								})] })]
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(IconButton, {
								icon: "close",
								label: t("close"),
								onClick: requestClose
							})]
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "dps-drawerBody",
							children: [
								state.loading ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Loading, { t }) : null,
								state.error === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(ErrorNotice, { message: t("session.loadFailed", { error: state.error }) }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
									onClick: state.reload,
									children: t("retry")
								})] }),
								actionError === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ErrorNotice, { message: actionError }),
								locked ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
									className: "dps-notice dps-noticeWarn",
									children: t("session.locked")
								}) : null,
								draft === void 0 || data === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: "dps-summaryCard",
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
											className: "dps-summaryGrid",
											children: [
												/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
													className: "dps-summaryItem",
													children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
														className: "dps-summaryLabel",
														children: t("session.profile")
													}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
														className: "dps-summaryValue",
														children: profileName
													})]
												}),
												/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
													className: "dps-summaryItem",
													children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
														className: "dps-summaryLabel",
														children: t("session.promptMode")
													}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
														className: "dps-summaryValue",
														children: t(modeLabelKey(data.state.effective?.promptMode))
													})]
												}),
												/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
													className: "dps-summaryItem",
													children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
														className: "dps-summaryLabel",
														children: t("session.sourcePlan")
													}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
														className: "dps-summaryValue",
														children: sourcePlanName
													})]
												}),
												/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
													className: "dps-summaryItem",
													children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
														className: "dps-summaryLabel",
														children: t("session.effective")
													}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
														className: "dps-summaryValue",
														children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Badge, {
															tone: frozen ? "warn" : dirty ? "brand" : "ok",
															children: frozen ? t("session.frozenShort") : dirty ? t("session.dirtyShort") : t("session.nextTurnShort")
														})
													})]
												})
											]
										}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
											className: "dps-summaryHint",
											children: frozen ? t("session.frozenEffective") : dirty ? t("session.dirtyHint") : t("session.nextTurn")
										})]
									}),
									active ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: "dps-notice dps-noticeWarn",
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", { children: t("session.notActive") }), sessionLayer === null ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [
											t("session.noLayer"),
											"：",
											t("session.noLayerHint")
										] }) : null]
									}),
									active && !bound ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
										className: "dps-notice dps-noticeWarn",
										children: t("session.notBound")
									}) : null,
									frozen ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
										className: "dps-notice",
										children: t("session.frozen")
									}) : null,
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: "dps-panelSection",
										children: [
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h3", {
												className: "dps-panelSectionTitle",
												children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
													className: "dps-sectionIcon",
													children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
														name: "prompt",
														size: 14
													})
												}), t("session.profile")] })
											}),
											/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Select, {
												value: draft.promptId,
												disabled: frozen,
												title: frozen ? t("session.frozenHint") : void 0,
												onChange: (promptId) => setDraft({
													...draft,
													promptId
												}),
												children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
													value: "",
													children: inheritedPromptSourceName ?? t("session.promptProfileDefault")
												}), data.prompts.map((prompt) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
													value: prompt.id,
													children: prompt.name
												}, prompt.id))]
											}),
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
												className: "dps-hint",
												children: t("session.promptProfileHint")
											})
										]
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: "dps-panelSection",
										children: [
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h3", {
												className: "dps-panelSectionTitle",
												children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
													className: "dps-sectionIcon",
													children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
														name: "plan",
														size: 14
													})
												}), t("session.plan")] })
											}),
											/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Select, {
												value: draft.planId,
												disabled: frozen,
												title: frozen ? t("session.frozenHint") : void 0,
												onChange: (planId) => {
													const next = previewDraft(data, draft, planId);
													setDraft(planId === savedPlanId ? withProjectMcp(next, data.projectMcp) : next);
												},
												children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
													value: "",
													children: inheritedSourceName ?? t("session.planDefault")
												}), data.plans.map((plan) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
													value: plan.id,
													children: plan.name
												}, plan.id))]
											}),
											draft.planId === savedPlanId ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
												className: "dps-hint",
												children: t("session.planPreviewHint")
											}),
											sessionLayer === null ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
												className: "dps-hint",
												children: t("session.noLayerHint")
											}) : null,
											inheritedLockedHint === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
												className: "dps-hint",
												children: inheritedLockedHint
											})
										]
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: "dps-panelSection",
										children: [
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h3", {
												className: "dps-panelSectionTitle",
												children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
													className: "dps-sectionIcon",
													children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
														name: "prompt",
														size: 14
													})
												}), t("session.promptAppend")] })
											}),
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)(TextArea, {
												value: draft.promptAppend,
												disabled: configLocked,
												onChange: (promptAppend) => setDraft({
													...draft,
													promptAppend,
													dirty: {
														...draft.dirty,
														promptAppend: true
													}
												}),
												rows: 3
											}),
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
												className: "dps-hint",
												children: t("session.promptAppendHint")
											})
										]
									}),
									active ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
										/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
											className: "dps-panelSection",
											children: [
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h3", {
													className: "dps-panelSectionTitle",
													children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
														className: "dps-sectionIcon",
														children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
															name: "skill",
															size: 14
														})
													}), t("session.skills")] })
												}),
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
													className: "dps-hint",
													children: t("session.skillsHint")
												}),
												data.skillsError === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ErrorNotice, { message: data.skillsError }),
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Field, {
													label: t("session.skillMode"),
													hint: t("session.skillModeHint"),
													children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Select, {
														value: draft.skillMode,
														disabled: configLocked,
														onChange: (next) => {
															if (next !== "only") {
																setDraft({
																	...draft,
																	skillMode: "all",
																	dirty: {
																		...draft.dirty,
																		skills: true
																	}
																});
																return;
															}
															setPendingModeOnly({
																item: t("session.skills"),
																empty: data.skills.length > 0 && skillCheckedCount === 0,
																apply: () => setDraft((current) => current === void 0 ? current : {
																	...current,
																	skillMode: "only",
																	dirty: {
																		...current.dirty,
																		skills: true
																	}
																})
															});
														},
														children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
															value: "all",
															children: t("session.skillModeAll")
														}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
															value: "only",
															children: t("session.skillModeOnly")
														})]
													})
												}),
												draft.skillMode === "only" && skillCheckedCount === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
													className: "dps-notice dps-noticeWarn",
													children: t("session.skillModeEmptyHint")
												}) : null,
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)(SkillGroups, {
													t,
													disabled: configLocked,
													excludeMode: draft.skillMode === "all",
													groups: skillGroups,
													checkedOf: (name) => draft.skillEnabled[name] !== false,
													onToggle: (name, checked) => setDraft({
														...draft,
														skillEnabled: {
															...draft.skillEnabled,
															[name]: checked
														},
														dirty: {
															...draft.dirty,
															skills: true
														}
													}),
													onToggleGroup: (group, checked) => setDraft({
														...draft,
														skillEnabled: toggleSkillGroup(draft.skillEnabled, group, checked),
														dirty: {
															...draft.dirty,
															skills: true
														}
													}),
													empty: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(EmptyState, { title: t("empty") })
												})
											]
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
											className: "dps-panelSection",
											children: [
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h3", {
													className: "dps-panelSectionTitle",
													children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
														className: "dps-sectionIcon",
														children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
															name: "instruction",
															size: 14
														})
													}), t("session.agentsMd")] })
												}),
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
													className: "dps-hint",
													children: t("session.agentsMdHint")
												}),
												data.instructionFiles.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(EmptyState, { title: t("empty") }) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
													className: "dps-skillGroups",
													children: instructionGroups.map((group) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)(InstructionFileGroup, {
														t,
														group,
														locked: configLocked,
														checkedOf: (displayPath) => draft.instructionEnabled[displayPath] !== false,
														onToggle: (displayPath, checked) => setDraft({
															...draft,
															instructionEnabled: toggleLinkedInstruction(draft.instructionEnabled, data.instructionFiles, displayPath, checked),
															dirty: {
																...draft.dirty,
																agentsMd: true
															}
														}),
														onToggleGroup: (target, checked) => setDraft({
															...draft,
															instructionEnabled: toggleInstructionGroup(draft.instructionEnabled, target, checked),
															dirty: {
																...draft.dirty,
																agentsMd: true
															}
														})
													}, group.key))
												})
											]
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
											className: "dps-panelSection",
											children: [
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h3", {
													className: "dps-panelSectionTitle",
													children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
														className: "dps-sectionIcon",
														children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
															name: "mcp",
															size: 14
														})
													}), t("session.mcp")] })
												}),
												/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
													className: "dps-rowWrap",
													children: [
														/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h4", {
															className: "dps-subTitle",
															children: t("session.projectMcp")
														}),
														/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: "dps-grow" }),
														/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
															size: "small",
															variant: "ghost",
															disabled: projectMcpBusy,
															onClick: () => {
																keepPlanOnReloadRef.current = true;
																state.reload();
															},
															children: t("session.projectMcpRefresh")
														})
													]
												}),
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
													className: "dps-hint",
													children: t("session.projectMcpHint")
												}),
												frozen ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
													className: "dps-hint",
													children: t("session.projectMcpFrozenHint")
												}) : null,
												data.projectMcpError === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ErrorNotice, { message: data.projectMcpError }),
												projectMcpView === void 0 ? null : projectMcpView.enabled !== true ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
													className: "dps-hint",
													children: t("session.projectMcpDisabled")
												}) : projectMcpView.error !== void 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ErrorNotice, { message: projectMcpView.error }) : projectMcpView.file === void 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
													className: "dps-hint",
													children: t("session.projectMcpNoFile", { cwd: projectMcpView.cwd })
												}) : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
													/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
														className: "dps-hint",
														children: projectMcpMode === "inherited" ? t("session.projectMcpInherited") : t("session.projectMcpPlan")
													}),
													projectMcpView.stale ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
														className: "dps-hint dps-warnText",
														children: t("session.projectMcpStale")
													}) : null,
													/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
														className: "dps-hint dps-mono",
														title: projectMcpView.file,
														children: t("session.projectMcpFile", { file: projectMcpView.file })
													}),
													projectMcpView.items.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(EmptyState, { title: t("session.projectMcpEmpty") }) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
														className: "dps-stack",
														children: projectMcpView.items.map((item) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
															className: "dps-listItem dps-listItemStack",
															children: [
																/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
																	className: "dps-listHeader",
																	children: [
																		/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
																			className: "dps-listName dps-mono",
																			children: item.name
																		}),
																		/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Badge, {
																			tone: item.status === "connected" ? "ok" : item.status === "failed" ? "warn" : "default",
																			children: t(`session.projectMcpStatus.${item.status}`)
																		}),
																		/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Badge, {
																			tone: "default",
																			children: item.transport === "stdio" ? "stdio" : "HTTP"
																		}),
																		projectMcpMode === "inherited" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Badge, {
																			tone: item.started ? "brand" : "default",
																			children: item.started ? t("session.projectMcpStarted") : t("session.projectMcpNotStarted")
																		}) : null,
																		/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: "dps-grow" }),
																		projectMcpMode === "inherited" ? item.started ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Checkbox, {
																			checked: draft.projectMcp.switches[item.name] === true,
																			disabled: locked || frozen || !item.canConnect,
																			title: frozen ? t("session.frozenHint") : t("session.projectMcpConnectHint"),
																			label: t("session.projectMcpConnect"),
																			onChange: (checked) => toggleProjectMcp(item.name, checked)
																		}) : null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Checkbox, {
																			checked: draft.projectMcp.switches[item.name] === true,
																			disabled: locked || frozen || item.status === "unsupported" || item.status === "conflict",
																			title: frozen ? t("session.frozenHint") : t("session.projectMcpMergedHint"),
																			label: t("session.projectMcpMerged"),
																			onChange: (checked) => toggleProjectMcp(item.name, checked)
																		}),
																		item.status === "failed" && (projectMcpMode === "plan" || item.canConnect) ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
																			size: "small",
																			variant: "ghost",
																			disabled: locked || frozen || projectMcpBusy || dirty,
																			title: dirty ? t("session.projectMcpRetryDirty") : void 0,
																			onClick: () => void retryProjectMcp(item.name),
																			children: t("session.projectMcpRetry")
																		}) : null
																	]
																}),
																/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
																	className: "dps-hint dps-mono",
																	title: item.target,
																	children: item.target
																}),
																item.reason === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
																	className: "dps-hint",
																	children: item.reason
																}),
																draft.projectMcp.switches[item.name] === draft.projectMcp.saved[item.name] ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
																	className: "dps-hint dps-warnText",
																	children: t(draft.projectMcp.switches[item.name] === true ? "session.projectMcpPendingOn" : "session.projectMcpPendingOff")
																}),
																projectMcpMode === "inherited" && !item.started ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
																	className: "dps-hint",
																	children: t("session.projectMcpNotStartedHint")
																}) : null,
																item.toolCount === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
																	className: "dps-hint",
																	children: t("session.projectMcpToolCount", { count: item.toolCount })
																})
															]
														}, item.name))
													})
												] }),
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
													className: "dps-hint",
													children: t("session.mcpHint")
												}),
												data.mcpPtc === true ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
													className: "dps-hint",
													children: t("session.ptcHint")
												}) : null,
												data.mcpError === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ErrorNotice, { message: data.mcpError }),
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Field, {
													label: t("session.mcpMode"),
													hint: t("session.mcpModeHint"),
													children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Select, {
														value: draft.mcpMode,
														disabled: configLocked,
														onChange: (next) => {
															if (next !== "only") {
																setDraft({
																	...draft,
																	mcpMode: "all",
																	dirty: {
																		...draft.dirty,
																		mcp: true
																	}
																});
																return;
															}
															setPendingModeOnly({
																item: t("session.mcp"),
																empty: mcpServers.length > 0 && mcpServers.every((server) => draft.serverEnabled[server.name] === false),
																apply: () => setDraft((current) => current === void 0 ? current : {
																	...current,
																	mcpMode: "only",
																	dirty: {
																		...current.dirty,
																		mcp: true
																	}
																})
															});
														},
														children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
															value: "all",
															children: t("session.mcpModeAll")
														}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
															value: "only",
															children: t("session.mcpModeOnly")
														})]
													})
												}),
												mcpServers.length === 0 ? pluginGroups.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(EmptyState, { title: t("session.mcpEmpty") }) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
													className: "dps-hint",
													children: t("session.mcpEmpty")
												}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
													className: "dps-stack",
													children: mcpServers.map((server) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)(McpServerCard, {
														t,
														server,
														checked: draft.serverEnabled[server.name] !== false,
														excludeMode: draft.mcpMode === "all",
														checkedTool: (tool) => draft.toolEnabled[server.name]?.[tool.name] !== false,
														disabled: configLocked,
														onToggle: (checked) => setDraft(toggleServer(draft, server, checked)),
														onToggleTool: (tool, checked) => setDraft(toggleTool(draft, server, tool, checked))
													}, server.name))
												})
											]
										}),
										pluginGroups.length === 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
											className: "dps-panelSection",
											children: [
												/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("h3", {
													className: "dps-panelSectionTitle",
													children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
														className: "dps-sectionIcon",
														children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
															name: "sparkle",
															size: 14
														})
													}), t("tab.tools")] }), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
														className: "dps-sectionCount",
														children: [t("pluginTools.summary", {
															plugins: pluginTotal.plugins,
															groups: pluginTotal.groupCount,
															tools: pluginTotal.toolCount
														}), pluginTotal.unattributed === 0 ? null : ` · ${t("pluginTools.summaryUnattributed", { count: pluginTotal.unattributed })}`]
													})]
												}),
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
													className: "dps-hint",
													children: t("session.pluginToolsHint")
												}),
												data.mcpPtc === true ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
													className: "dps-hint",
													children: t("session.ptcHint")
												}) : null,
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Field, {
													label: t("session.pluginToolsMode"),
													hint: t("session.pluginToolsModeHint"),
													children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Select, {
														value: draft.pluginMode,
														disabled: configLocked,
														onChange: (next) => {
															if (next !== "only") {
																setDraft({
																	...draft,
																	pluginMode: "all",
																	dirty: {
																		...draft.dirty,
																		pluginTools: true
																	}
																});
																return;
															}
															const pluginServers = data.servers.filter((server) => server.kind === "plugin");
															setPendingModeOnly({
																item: t("tab.tools"),
																empty: pluginServers.length > 0 && pluginServers.every((server) => draft.pluginEnabled[pluginGroupOf(server)] === false),
																apply: () => setDraft((current) => current === void 0 ? current : {
																	...current,
																	pluginMode: "only",
																	dirty: {
																		...current.dirty,
																		pluginTools: true
																	}
																})
															});
														},
														children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
															value: "all",
															children: t("session.pluginToolsModeAll")
														}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
															value: "only",
															children: t("session.pluginToolsModeOnly")
														})]
													})
												}),
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
													className: "dps-stack",
													children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(PluginSourceCards, {
														t,
														groups: pluginGroups,
														dimMissing: true,
														excludeMode: draft.pluginMode === "all",
														disabled: configLocked,
														checkedOf: (server) => draft.pluginEnabled[pluginGroupOf(server)] !== false,
														onToggleServer: requestPluginGroupToggle,
														onToggleSource: requestPluginSourceToggle
													})
												})
											]
										})
									] }) : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										className: "dps-panelSection",
										children: [
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h3", {
												className: "dps-panelSectionTitle",
												children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
													className: "dps-sectionIcon",
													children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
														name: "scope",
														size: 14
													})
												}), t("session.prepareTitle")] })
											}),
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
												className: "dps-hint",
												children: t("session.prepareHint")
											}),
											data.pendingError === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
												className: "dps-faint",
												children: data.pendingError
											}),
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
												className: "dps-faint",
												children: data.pending.length === 0 ? t("session.pendingEmpty") : t("session.pending", { count: data.pending.length })
											}),
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Field, {
												label: t("session.prepareCwd"),
												children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(TextInput, {
													value: draft.prepareCwd,
													onChange: (prepareCwd) => setDraft({
														...draft,
														prepareCwd
													}),
													placeholder: "/path/to/workspace"
												})
											}),
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
												className: "dps-rowWrap",
												children: data.agents.filter((agent) => agent.cwd !== void 0).slice(0, 6).map((agent) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
													size: "small",
													onClick: () => setDraft({
														...draft,
														prepareCwd: agent.cwd ?? ""
													}),
													children: agent.cwd
												}, agent.sessionId))
											}),
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
												className: "dps-rowWrap",
												children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
													variant: "primary",
													disabled: preparing || locked,
													onClick: () => void prepareSelection(),
													children: preparing ? t("saving") : t("session.prepareSubmit")
												})
											})
										]
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Disclosure, {
										label: t("session.layersTitle"),
										title: t("session.layersTitle"),
										wide: true,
										children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
											className: "dps-tableWrap",
											children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("table", {
												className: "dps-table",
												children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("thead", { children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("tr", { children: [
													/* @__PURE__ */ (0, react_jsx_runtime.jsx)("th", { children: t("scope.scope") }),
													/* @__PURE__ */ (0, react_jsx_runtime.jsx)("th", { children: t("scope.key") }),
													/* @__PURE__ */ (0, react_jsx_runtime.jsx)("th", { children: t("scope.plan") }),
													/* @__PURE__ */ (0, react_jsx_runtime.jsx)("th", { children: t("updatedAt") })
												] }) }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("tbody", { children: [
													["session", layers?.session],
													["workspace", layers?.workspace],
													["global", layers?.global]
												].map(([name, layer]) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("tr", { children: [
													/* @__PURE__ */ (0, react_jsx_runtime.jsx)("td", { children: name === "session" ? t("session.layerSession") : name === "workspace" ? t("session.layerWorkspace") : t("session.layerGlobal") }),
													/* @__PURE__ */ (0, react_jsx_runtime.jsx)("td", {
														className: "dps-mono",
														children: layer?.key ?? "—"
													}),
													/* @__PURE__ */ (0, react_jsx_runtime.jsx)("td", { children: layer === void 0 || layer.planId === null ? "—" : data.plans.find((plan) => plan.id === layer.planId)?.name ?? layer.planId }),
													/* @__PURE__ */ (0, react_jsx_runtime.jsx)("td", { children: layer === void 0 ? "—" : formatTime(layer.updatedAt, t) })
												] }, name)) })]
											})
										})
									})
								] })
							]
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "dps-drawerFooter",
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "dps-saveBar",
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
										onClick: () => setPreviewOpen(true),
										disabled: !bound,
										children: t("session.preview")
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
										onClick: () => setInstructionPreviewOpen(true),
										disabled: !active,
										children: t("session.instructionPreview")
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
										variant: "danger",
										disabled: locked || frozen || resetBusy || sessionLayer === null && !dirty,
										title: frozen ? t("session.frozenHint") : sessionLayer === null && !dirty ? t("session.resetDisabledHint") : void 0,
										onClick: () => setConfirmReset(true),
										children: t("session.reset")
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Button, {
										variant: "primary",
										disabled: saving || locked || frozen || draft === void 0 || inheritedLocked && !planSwitching && !promptSwitching && !projectMcpDirty,
										title: frozen ? t("session.frozenHint") : inheritedLocked && !planSwitching && !promptSwitching && !projectMcpDirty ? inheritedLockedHint : void 0,
										onClick: () => void saveDraft(),
										children: saving ? t("saving") : t("session.apply")
									}),
									dirty ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: "dps-saveDirty",
										role: "status",
										title: t("session.dirtyHint"),
										children: t("session.dirtyShort")
									}) : null
								]
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: "dps-saveHint",
								children: frozen ? t("session.frozenEffective") : dirty ? t("session.dirtyHint") : t("session.nextTurn")
							})]
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Preview, {
							t,
							open: previewOpen,
							onClose: () => setPreviewOpen(false),
							sessionId,
							planId: dirty ? draft?.planId : void 0,
							draftPromptId: dirty && draft !== void 0 ? draft.promptId === "" ? null : draft.promptId : void 0,
							overrides: dirty && data !== void 0 && draft !== void 0 ? overridesOf(data, draft) : void 0,
							projectMcp: dirty ? draftProjectMcp : void 0
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)(InstructionPreview, {
							t,
							open: instructionPreviewOpen,
							onClose: () => setInstructionPreviewOpen(false),
							sessionId,
							disabled: instructionDisabled
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)(ConfirmDialog, {
							open: confirmReset,
							title: t("session.reset"),
							message: dirty ? t("session.resetConfirmDirty") : t("session.resetConfirm"),
							confirmLabel: t("session.reset"),
							cancelLabel: t("cancel"),
							danger: true,
							busy: resetBusy,
							onCancel: () => setConfirmReset(false),
							onConfirm: () => void resetSession()
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)(ConfirmDialog, {
							open: confirmClose,
							title: t("session.closeTitle"),
							message: t("session.closeConfirm"),
							confirmLabel: t("session.closeDiscard"),
							cancelLabel: t("cancel"),
							danger: true,
							onCancel: () => setConfirmClose(false),
							onConfirm: () => {
								setConfirmClose(false);
								onClose();
							}
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)(ConfirmDialog, {
							open: pendingModeOnly !== void 0,
							title: t("modeOnly.title"),
							message: pendingModeOnly === void 0 ? "" : t(pendingModeOnly.empty ? "modeOnly.empty" : "modeOnly.generic", { item: pendingModeOnly.item }),
							confirmLabel: t("modeOnly.apply"),
							cancelLabel: t("cancel"),
							onCancel: () => setPendingModeOnly(void 0),
							onConfirm: () => {
								const pending = pendingModeOnly;
								setPendingModeOnly(void 0);
								pending?.apply();
							}
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)(DshDisableConfirm, {
							t,
							pending: pendingDisable,
							onCancel: () => setPendingDisable(void 0),
							onConfirm: () => {
								const pending = pendingDisable;
								setPendingDisable(void 0);
								pending?.apply();
							}
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Toast, { message: toast })
					]
				})
			});
		}
		// src/client/index.tsx
		/**
		* dsh-prompt-scope — Client 入口。
		*
		* 注册五处 UI：
		*   1. `sidebar.panellist`（id `dsh-prompt-scope`）：主界面左侧栏入口，order 50 排在 MCP连接器之后；
		*   2. `main`（key `dsh-prompt-scope`）：点击左侧栏入口后在主内容区展示完整管理界面
		*      （内容 / 分发 / 维护分组下的人设档案、能力方案、作用域、指令来源、技能来源、MCP、回收站）；
		*   3. `plugins.bundle.config`（key `dsh-prompt-scope`）：插件卡片列表摘要；卡片页只提示从左侧栏进入；
		*   4. `conversation.input.left`（id `dsh-prompt-scope`）：输入框工具条按钮，打开会话抽屉；
		*   5. `shell.overlay`（id `dsh-prompt-scope`）：会话抽屉本体（挂在 frame-wide floating layer，
		*      不受 composer 祖先 containing block 影响）。当前会话的能力方案、提示词、技能、MCP、预览与恢复默认。
		*
		* 所有数据经 Host 的 `POST /api/prompt-scope` 获取，Client 不读文件系统。
		* 副作用（locale、样式注入、槽位注册）全部发生在 `apply()` 内并由 `ctx.effect` 回收；
		* 模块体只有类型与函数声明，符合 lazy-CJS 的加载时机约束。
		*
		* @module dsh-prompt-scope/client
		*/
		/** 服务依赖：槽位、locale、会话列表、工作区列表与导航。 */
		const inject = [
			"slots",
			"locale",
			"sessions",
			"workspaces",
			"uiWorkspace"
		];
		/**
		* 侧栏导航分组：内容（可复用的提示词与能力方案）、分发（作用域与各类来源）、
		* 维护（回收站）。分组让 7 个页签从一条平铺的横条变成有语义的三段。
		*/
		const NAV_GROUPS = [
			{
				labelKey: "nav.group.content",
				tabs: [{
					id: "prompts",
					labelKey: "tab.prompts",
					introKey: "tab.intro.prompts",
					icon: "prompt"
				}, {
					id: "plans",
					labelKey: "tab.plans",
					introKey: "tab.intro.plans",
					icon: "plan"
				}]
			},
			{
				labelKey: "nav.group.distribute",
				tabs: [
					{
						id: "scopes",
						labelKey: "tab.scopes",
						introKey: "tab.intro.scopes",
						icon: "scope"
					},
					{
						id: "agents",
						labelKey: "tab.agents",
						introKey: "agents.hint",
						icon: "instruction"
					},
					{
						id: "sources",
						labelKey: "tab.sources",
						introKey: "sources.hint",
						icon: "skill"
					},
					{
						id: "market",
						labelKey: "tab.market",
						introKey: "market.hint",
						icon: "skill"
					},
					{
						id: "mcp",
						labelKey: "tab.mcp",
						introKey: "mcp.hint",
						icon: "mcp"
					},
					{
						id: "tools",
						labelKey: "tab.tools",
						introKey: "pluginTools.intro",
						icon: "sparkle"
					}
				]
			},
			{
				labelKey: "nav.group.maintain",
				tabs: [{
					id: "trash",
					labelKey: "tab.trash",
					introKey: "tab.intro.trash",
					icon: "archive"
				}]
			}
		];
		/** 扁平化后的页签清单：查找当前页与键盘导航都用它。 */
		const TABS = NAV_GROUPS.flatMap((group) => group.tabs);
		/** 侧栏只展示路径末两段，完整路径放在 title 与复制按钮里。 */
		function shortenDir(path) {
			const parts = path.split(/[\\/]/).filter((part) => part !== "");
			if (parts.length <= 2) return path;
			return `…/${parts.slice(-2).join("/")}`;
		}
		/**
		* 插件 artwork：与包根 `icon.svg` 完全同几何，DSH 插件列表、插件详情页和本管理页
		* 品牌区展示同一个图形。管理页此前用的星形与「技能来源」页签图标重复。
		*
		* 几何改动必须同步 `icon.svg`；两处都不是主题色图标，固定色板在深浅主题下均可读。
		* 语义：三条滑杆 = 会话级可调的三类输入（系统提示词 / 技能 / MCP），滑块位置 = 该会话的
		* 开关与取舍，青色滑块 = 本会话单独指定的那一项。
		*/
		function PluginMark(props) {
			const size = props.size ?? 32;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("svg", {
				width: size,
				height: size,
				viewBox: "0 0 36 36",
				fill: "none",
				"aria-hidden": "true",
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("defs", { children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("linearGradient", {
						id: "dps-plugin-mark",
						x1: "8",
						y1: "8",
						x2: "28",
						y2: "28",
						gradientUnits: "userSpaceOnUse",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("stop", { stopColor: "#8FB0FF" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("stop", {
							offset: "1",
							stopColor: "#5D7BF5"
						})]
					}) }),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("g", {
						stroke: "url(#dps-plugin-mark)",
						strokeWidth: "2.2",
						strokeLinecap: "round",
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M8 10H18.4" }),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M23.6 10H28" }),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M8 18H11.4" }),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M16.6 18H28" }),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M8 26H19.4" }),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M24.6 26H28" })
						]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("circle", {
						cx: "21",
						cy: "10",
						r: "2.6",
						stroke: "#4463E8",
						strokeWidth: "2.2"
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("circle", {
						cx: "14",
						cy: "18",
						r: "2.6",
						stroke: "#2BC9B1",
						strokeWidth: "2.2"
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("circle", {
						cx: "22",
						cy: "26",
						r: "2.6",
						stroke: "#4463E8",
						strokeWidth: "2.2"
					})
				]
			});
		}
		/** 列表里的一句话简介。 */
		function Summary(props) {
			return props.t("description");
		}
		/**
		* 左侧栏入口图标：宿主负责按钮、标签与选中态，这里只提供行内图标。
		* 图形与插件 artwork 同构（三条滑杆），此处是 16×16 单色线条版：按 16px 网格单独绘制，
		* 线宽 1.5，不缩放彩色版（缩放会让线宽变糊）。
		*/
		function PanelIcon(props) {
			const size = props.size ?? 16;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("svg", {
				width: size,
				height: size,
				viewBox: "0 0 16 16",
				fill: "none",
				"aria-hidden": "true",
				style: { opacity: props.active === true ? 1 : .85 },
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("g", {
					stroke: "currentColor",
					strokeWidth: "1.3",
					strokeLinecap: "round",
					children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M2.5 4H8" }),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M7.5 8H13.5" }),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M2.5 12H8.5" }),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("circle", {
							cx: "9.5",
							cy: "4",
							r: "1.5"
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("circle", {
							cx: "6",
							cy: "8",
							r: "1.5"
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("circle", {
							cx: "10",
							cy: "12",
							r: "1.5"
						})
					]
				})
			});
		}
		/** 侧栏底部的规模指标：点击「待清理」跳回作用域页。 */
		function SidebarMetrics(props) {
			const { t, data } = props;
			const reconcileOk = data?.reconcile === "ok";
			const orphanCount = reconcileOk ? data?.orphaned?.length ?? 0 : 0;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: "dps-metricGrid",
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "dps-metricMini",
						title: t("settings.layersHint"),
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: "dps-metricMiniValue",
							children: data?.layers.length ?? "—"
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: "dps-metricMiniLabel",
							children: t("tab.metricLayers")
						})]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "dps-metricMini",
						title: t("settings.boundHint"),
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: "dps-metricMiniValue",
							children: data?.bound ?? "—"
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: "dps-metricMiniLabel",
							children: t("tab.metricManaged")
						})]
					}),
					reconcileOk && orphanCount > 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
						type: "button",
						className: "dps-metricMini dps-metricMiniWarn",
						title: t("overview.orphanHint"),
						onClick: props.onOpenScopes,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: "dps-metricMiniValue",
							children: orphanCount
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: "dps-metricMiniLabel",
							children: t("tab.metricOrphans")
						})]
					}) : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "dps-metricMini",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: "dps-metricMiniValue",
							children: data === void 0 || !reconcileOk ? "—" : 0
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: "dps-metricMiniLabel",
							children: t("tab.metricOrphans")
						})]
					})
				]
			});
		}
		/** 完整管理界面：概览 + 七页签（主侧栏入口对应的 main 面板）。 */
		function ManagementView(props) {
			const { t, sessions, workspaces, openSession, openWorkspace } = props;
			const [tab, setTab] = (0, react.useState)("prompts");
			const [revision, setRevision] = (0, react.useState)(0);
			const [toast, showToast] = useToast();
			const mainRef = (0, react.useRef)(null);
			const tabRefs = (0, react.useRef)(/* @__PURE__ */ new Map());
			const overviewState = useAsync(async () => {
				const result = await overview();
				if (!result.ok) throw new Error(failureText(result, t));
				return result;
			}, [t, revision]);
			const activeTab = TABS.find((entry) => entry.id === tab) ?? TABS[0];
			const data = overviewState.data;
			const orphanCount = data?.reconcile === "ok" ? data.orphaned?.length ?? 0 : 0;
			const dataDir = data?.dataDir ?? t("unknown");
			const shortDataDir = shortenDir(dataDir);
			const isLocked = data?.locked === true;
			(0, react.useEffect)(() => {
				mainRef.current?.scrollTo({ top: 0 });
			}, [tab]);
			/** 侧栏是 tablist：方向键 / Home / End 在页签之间移动焦点。 */
			const moveTabFocus = (event, index) => {
				if (![
					"ArrowDown",
					"ArrowRight",
					"ArrowUp",
					"ArrowLeft",
					"Home",
					"End"
				].includes(event.key)) return;
				event.preventDefault();
				const last = TABS.length - 1;
				const next = event.key === "Home" ? 0 : event.key === "End" ? last : event.key === "ArrowDown" || event.key === "ArrowRight" ? (index + 1) % TABS.length : (index - 1 + TABS.length) % TABS.length;
				const target = TABS[next];
				setTab(target.id);
				tabRefs.current.get(target.id)?.focus();
			};
			/** 复制数据目录路径：侧栏只显示省略后的路径，复制用完整值。 */
			const copyDataDir = () => {
				copyText(dataDir).then(() => showToast(t("copied")), () => showToast(t("copyFailed")));
			};
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: "dps-root dps-management",
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("aside", {
						className: "dps-sidebar",
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "dps-brand",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "dps-brandMark",
									children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(PluginMark, {})
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
									className: "dps-brandText",
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h1", {
										className: "dps-brandTitle",
										children: t("title")
									}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
										className: "dps-brandSub",
										children: t("description")
									})]
								})]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("nav", {
								className: "dps-nav",
								"aria-label": t("title"),
								children: NAV_GROUPS.map((group) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
									className: "dps-navGroup",
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
										className: "dps-navGroupTitle",
										children: t(group.labelKey)
									}), group.tabs.map((entry) => {
										const index = TABS.indexOf(entry);
										const active = tab === entry.id;
										const badge = entry.id === "scopes" && orphanCount > 0 ? orphanCount : void 0;
										return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
											ref: (node) => {
												tabRefs.current.set(entry.id, node);
											},
											type: "button",
											"aria-current": active ? "page" : void 0,
											className: active ? "dps-navItem dps-navItemActive" : "dps-navItem",
											onClick: () => setTab(entry.id),
											onKeyDown: (event) => moveTabFocus(event, index),
											children: [
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
													className: "dps-navIcon",
													children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
														name: entry.icon,
														size: 15
													})
												}),
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
													className: "dps-navLabel",
													children: t(entry.labelKey)
												}),
												badge === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
													className: "dps-navBadge dps-navBadgeWarn",
													title: t("overview.orphan", { count: badge }),
													children: badge
												})
											]
										}, entry.id);
									})]
								}, group.labelKey))
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "dps-sidebarFoot",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(SidebarMetrics, {
									t,
									data,
									onOpenScopes: () => setTab("scopes")
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
									className: "dps-dataDir",
									title: dataDir,
									children: [
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
											name: "folder",
											size: 13
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: "dps-dataDirValue",
											children: shortDataDir
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)(IconButton, {
											icon: "copy",
											label: t("copy"),
											size: 12,
											onClick: copyDataDir
										})
									]
								})]
							})
						]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("main", {
						className: "dps-main",
						ref: mainRef,
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("header", {
								className: "dps-pageHead",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
									className: "dps-pageHeadMain",
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h2", {
										className: "dps-pageTitle",
										children: t(activeTab.labelKey)
									}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
										className: "dps-pageDesc",
										children: t(activeTab.introKey)
									})]
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
									className: "dps-pageMeta",
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Badge, {
										tone: isLocked ? "warn" : "ok",
										title: isLocked ? t("settings.locked") : t("settings.writable"),
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: "dps-dot",
											"aria-hidden": "true"
										}), isLocked ? t("settings.locked") : t("settings.writable")]
									}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Button, {
										size: "small",
										disabled: overviewState.loading,
										onClick: () => setRevision((value) => value + 1),
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
											name: "refresh",
											size: 13
										}), t("refresh")]
									})]
								})]
							}),
							overviewState.error === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: "dps-pageContent",
								style: { marginBottom: 12 },
								children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ErrorNotice, { message: overviewState.error })
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "dps-pageContent",
								children: [
									tab === "prompts" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(PromptLibrary, { t }) : null,
									tab === "plans" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(PlanEditor, { t }) : null,
									tab === "scopes" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ScopeManager, {
										t,
										sessions,
										workspaces,
										openSession,
										openWorkspace
									}) : null,
									tab === "agents" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(AgentsSources, { t }) : null,
									tab === "sources" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(SkillSources, { t }) : null,
									tab === "market" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(SkillsMarket, { t }) : null,
									tab === "mcp" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(McpSources, { t }) : null,
									tab === "tools" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(PluginTools, { t }) : null,
									tab === "trash" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(TrashView, { t }) : null
								]
							})
						]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Toast, { message: toast })
				]
			});
		}
		/** 插件卡片页：只保留列表摘要，设置入口统一在左侧栏。 */
		function CardPage(props) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: "dps-root dps-settings",
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					className: "dps-card dps-cardAccent",
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "dps-cardBody dps-stack",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "dps-brand",
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: "dps-brandMark",
								children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Icon, {
									name: "skill",
									size: 17
								})
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "dps-brandText",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h3", {
									className: "dps-cardTitle",
									children: props.t("title")
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
									className: "dps-cardSub",
									children: props.t("description")
								})]
							})]
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
							className: "dps-hint",
							style: { margin: 0 },
							children: props.t("settings.sidebarHint")
						})]
					})
				})
			});
		}
		/** 注册槽位（locale 绑定 + 五处槽位）。 */
		function registerSlots(ctx) {
			const t = ctx.locale.bind(NS);
			const sessions = ctx.sessions;
			const workspaces = ctx.workspaces;
			const navigation = ctx.uiWorkspace;
			const openSession = navigation === void 0 ? void 0 : (sessionId) => navigation.openSession(sessionId);
			const openWorkspace = navigation === void 0 ? void 0 : (workspaceId) => navigation.openWorkspace(workspaceId);
			ctx.effect(() => ctx.slots.inject("sidebar.panellist", () => ctx.slots.register({
				name: "sidebar.panellist",
				id: ID,
				order: 50,
				locale: NS,
				label: () => t("title")
			}, PanelIcon)), `${ID}: sidebar.panellist`);
			ctx.effect(() => ctx.slots.inject("main", () => ctx.slots.register({
				name: "main",
				key: ID,
				locale: NS
			}, (props) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ManagementView, {
				t: props.t,
				sessions,
				workspaces,
				openSession,
				openWorkspace
			}))), `${ID}: main`);
			ctx.effect(() => ctx.slots.inject("plugins.bundle.config", () => ctx.slots.register({
				name: "plugins.bundle.config",
				key: ID,
				locale: NS
			}, (props) => props.view === "summary" ? Summary(props) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(CardPage, { ...props }))), `${ID}: plugins.bundle.config`);
			ctx.effect(() => ctx.slots.inject("conversation.input.left", () => ctx.slots.register({
				name: "conversation.input.left",
				id: ID,
				order: 40,
				locale: NS
			}, SessionTrigger)), `${ID}: conversation.input.left`);
			ctx.effect(() => ctx.slots.inject("shell.overlay", () => ctx.slots.register({
				name: "shell.overlay",
				id: ID,
				order: 40,
				locale: NS
			}, SessionOverlay)), `${ID}: shell.overlay`);
		}
		/** 插件入口：注册文案、样式与全部槽位。 */
		function apply(ctx) {
			ctx.effect(() => ctx.locale.register(NS, {
				zh,
				en
			}), `${ID}: dictionaries`);
			ctx.effect(() => injectStyles(), `${ID}: styles`);
			registerSlots(ctx);
		}
		exports.ID = ID;
		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});

//# sourceMappingURL=client.js.map