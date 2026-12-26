/**
 * Client 半的公共类型。
 *
 * 分三组：
 *   1. 宿主 Client 服务的最小形状（locale / slots / effect）——运行面契约；
 *   2. 槽位组件 props——各槽位由宿主注入 `t`（locale 命名空间绑定）与槽位自有 props；
 *   3. 数据模型与 `/api/prompt-scope` 返回结构。
 *
 * 这里刻意不 import `@deepseek-ai/dsh-client-*`：bundle 是 lazy-CJS，跨包值/类型依赖
 * 会在浏览器侧 require 时失败；只保留运行时真正需要的结构。
 *
 * @module dsh-prompt-scope/client/types
 */

/** 翻译函数：`t(key)`，可带形如 `{count}` 的占位参数。 */
export type Translate = (key: string, params?: Record<string, string | number>) => string;

/** 槽位组件公共 props：`t` 由 locale 服务注入；其余字段随槽位不同。 */
export interface SlotProps {
	/** 取一条本地化文案；缺失时返回 key 本身。 */
	t: Translate;
	/** `plugins.bundle.config` 的视图：`summary` 是插件列表简介行，`page` 是整页面板。 */
	view?: "summary" | "page";
	/** 会话类槽位（`conversation.input.left` / `.overlay`）的当前会话标识。 */
	sessionId?: string;
	/** `sidebar.panellist` 图标的请求边长与选中态。 */
	size?: number;
	/** 当前面板是否被选中。 */
	active?: boolean;
	/** 关闭当前会话面板的回调。 */
	close?: () => void;
}

/** 槽位注册选项：列表槽位用 `id`，`plugins.bundle.config` 用 `key`。 */
export interface SlotRegistration {
	/** 槽位名，必须与 `ctx.slots.inject` 等待的槽位一致。 */
	name: string;
	/** 列表槽位注册键（sidebar.panellist / conversation.*）。 */
	id?: string;
	/** 键控槽位注册键（plugins.bundle.config）。 */
	key?: string;
	/** 列表内排序，越小越靠前。 */
	order?: number;
	/** 导航标签的延迟求值函数（sidebar.panellist 使用）。 */
	label?: () => string;
	/** 组件文案的 locale 命名空间。 */
	locale?: string;
}

/** 宿主会话列表的一行（只取展示所需字段）。 */
export interface SessionListRow {
	id: string;
	/** 持久化标题，可能缺省。 */
	title?: string;
	/** 可直接展示的标题：标题 → 目录名 → sessionId。 */
	displayTitle?: string;
	cwd?: string;
}

/** 宿主会话列表快照。 */
export interface SessionListState {
	ids: string[];
	byId: Record<string, SessionListRow>;
}

/** Client 侧会话列表服务（`ctx.sessions.list` 的最小形状）。 */
export interface SessionsService {
	list: {
		getSnapshot(): SessionListState;
		subscribe(listener: () => void): () => void;
	};
}

/** 宿主工作区列表的一行（只取展示与导航所需字段）。 */
export interface WorkspaceListRow {
	workspaceId: string;
	/** 注册时的规范目录路径。 */
	path: string;
	/** 用户可见标题。 */
	title?: string;
}

/** 宿主工作区列表快照。 */
export interface WorkspaceListState {
	items: WorkspaceListRow[];
}

/** Client 侧工作区列表服务（`ctx.workspaces.list` 的最小形状）。 */
export interface WorkspacesService {
	list: {
		getSnapshot(): WorkspaceListState;
		subscribe(listener: () => void): () => void;
	};
}

/** Client 侧会话导航服务（`ctx.uiWorkspace` 的最小形状）。 */
export interface UiWorkspaceService {
	openSession(sessionId: string): void;
	openWorkspace(workspaceId: string): Promise<void>;
}

/** Client 插件 ctx 的最小形状（与宿主提供的服务对齐）。 */
export interface PluginContext {
	/** 注册随插件卸载自动撤销的副作用；返回函数作为 disposer。 */
	effect(fn: () => void | (() => void), label: string): void;
	/** 多语言服务。 */
	locale: {
		/** 注册一个命名空间的中英文等字典。 */
		register(ns: string, dictionaries: Readonly<Record<string, Record<string, string>>>): void;
		/** 绑定命名空间，得到可随语言切换实时求值的 `t`。 */
		bind(ns: string): Translate;
	};
	/** UI 槽位注册表。 */
	slots: {
		/** 等待某个槽位可用后执行注册。 */
		inject(name: string, fn: () => void): void;
		/** 注册槽位条目；返回 disposer 时由框架接管。 */
		register(options: SlotRegistration, component: (props: SlotProps) => unknown): (() => void) | void;
	};
	/** 会话列表（Client 侧服务，用于显示会话标题）。 */
	sessions?: SessionsService;
	/** 工作区列表（Client 侧服务，用于显示工作区标题与定位工作区）。 */
	workspaces?: WorkspacesService;
	/** 会话/工作区导航（Client 侧服务，用于打开作用域对应的目标）。 */
	uiWorkspace?: UiWorkspaceService;
}

// --- 数据模型 ---------------------------------------------------------------

/** 提示词注入方式（历史四态，仅兼容显示；新逻辑用 placement）。 */
export type PromptMode = "append" | "replace-prefix" | "replace-suffix" | "replace-both";

/** 人设位操作。 */
export type PersonaAction = "keep" | "remove" | "custom";

/** 三个系统提示词定制位（order 0 / 3050 / 10200），可同时配置。 */
export interface PromptPlacement {
	prefix: { action: PersonaAction; body: string };
	profile: { enabled: boolean; body: string };
	suffix: { action: PersonaAction; body: string };
}

/** 人设档案。 */
export interface PromptProfile {
	id: string;
	name: string;
	description: string;
	/** 三段定制位（新权威字段）。 */
	placement: PromptPlacement;
	body: string;
	mode: PromptMode;
	tags: string[];
	createdAt: string;
	updatedAt: string;
	/** 软删除标记；存在即位于回收站。 */
	deletedAt?: string;
}

/** 启用模式：`all` 全部启用（新项默认开）；`only` 只启用名单内条目。 */
export type SelectionMode = "all" | "only";

/**
 * 能力方案的技能选择：显式 `mode`，与 MCP / 插件工具组对齐。
 *
 * `all` 时 `enabled` 为空（不限）；`only` 时 `enabled` 是启用名单，空名单=全部停用。
 * `disabled` 恒优先。旧版 Host 的方案可能没有 `mode`，界面按 `enabled` 是否非空兜底。
 */
export interface PlanSkills {
	mode: SelectionMode;
	enabled: string[];
	disabled: string[];
}

/** 能力方案的真实 MCP server 选择。 */
export interface PlanMcp {
	mode: SelectionMode;
	/** `mode === "only"` 时的启用名单；`all` 模式下为空。 */
	servers: string[];
	/** server 级黑名单：命中即整台停用，恒优先。 */
	disabled: string[];
	disabledTools: Record<string, string[]>;
}

/** 能力方案的插件工具组选择（组名，不带 `plugin:` 前缀）。 */
export interface PlanPluginTools {
	mode: SelectionMode;
	/** `mode === "only"` 时的启用名单；`all` 模式下为空。 */
	groups: string[];
	/** 组级黑名单：命中即整组停用，恒优先。 */
	disabled: string[];
	disabledTools: Record<string, string[]>;
}

/** 能力方案组合。 */
export interface Plan {
	id: string;
	name: string;
	description: string;
	/** 标签；旧版 Host 的方案可能没有该字段。 */
	tags?: string[];
	skills: PlanSkills;
	mcp: PlanMcp;
	pluginTools: PlanPluginTools;
	/** 方案级的指令文件禁用；当前编辑界面不写该字段，但合并预览要尊重它。 */
	agentsMd?: { disabled: string[] };
	createdAt: string;
	updatedAt: string;
	deletedAt?: string;
}

/** 作用域类别：全局 / 工作区 / 会话。 */
export type ScopeKind = "global" | "workspace" | "session";

/** 逐字段覆盖：`undefined`＝不覆盖，`null`＝显式清空。 */
export interface Overrides {
	promptId?: string | null;
	promptAppend?: string | null;
	skills?: { mode?: SelectionMode; enabled?: string[]; disabled?: string[] };
	mcp?: { mode?: SelectionMode; servers?: string[]; disabled?: string[]; disabledTools?: Record<string, string[]> };
	/** 项目 `.mcp.json` 的启动与连接状态；与宿主 MCP 名单互不混用。 */
	projectMcp?: ProjectMcpLayerState;
	pluginTools?: { mode?: SelectionMode; groups?: string[]; disabled?: string[]; disabledTools?: Record<string, string[]> };
	/** AGENTS.md 等指令文件的会话级禁用（按 displayPath）。 */
	agentsMd?: { disabled?: string[] };
}

/** 项目 `.mcp.json` 在某一层上的启动与连接状态。 */
export interface ProjectMcpLayerState {
	/** 项目根（`.mcp.json` 所在目录）绝对路径。 */
	root: string;
	/** 保存时的文件内容 sha256。 */
	fileHash: string;
	/** 已启动的 server 名。 */
	started: string[];
	/** 已连接/默认连接的 server 名。 */
	connected: string[];
}

/** 作用域层。`key`：global 固定 "global"；workspace=sha1(cwd) 前 16 位；session=sessionId。 */
export interface ScopeLayer {
	scope: ScopeKind;
	key: string;
	planId: string | null;
	/** 本层绑定的人设档案；null/缺省＝不指定，跟随更宽层（全局层 null 即不追加）。 */
	promptId?: string | null;
	/** workspace 层记录的原始 cwd。 */
	cwd?: string;
	overrides: Overrides;
	/** 会话层专属：建档/重算时物化的完整生效配置；存在即表示该层已定型。 */
	snapshot?: { promptId?: string | null };
	/** 会话层专属：配置已定型的时刻；存在即表示该会话已开始对话、只读。 */
	frozenAt?: string;
	/** 运行时派生：宿主会话清单里已找不到该会话；界面据此单独分组。 */
	orphaned?: boolean;
	updatedAt: string;
}

/** 会话实际生效的配置（Host 合并结果）。 */
export interface EffectiveConfig {
	promptId: string | null;
	promptMode: PromptMode;
	promptAppend: string;
	skills: PlanSkills;
	mcp: PlanMcp;
	pluginTools: PlanPluginTools;
	/** 被禁用的指令文件（displayPath）；Host 合并结果里始终是完整名单。 */
	agentsMd: { disabled: string[] };
	sources: {
		planId: string | null;
		sessionLayer: boolean;
		workspaceLayer: boolean;
		globalLayer: boolean;
	};
}

/** 技能目录条目。 */
export interface SkillSummary {
	name: string;
	description?: string;
	source?: string;
	provider?: string;
	path?: string;
	/** Host 计算出的当前会话生效状态（目录接口返回）。 */
	enabled?: boolean;
}

/** `catalog.skills` 返回：技能条目 + 来源表（供按来源分组展示）。 */
export interface SkillCatalogInfo {
	/** 技能目录条目。 */
	items: SkillSummary[];
	/** 解析目录时使用的工作区；未提供时由 Host 取进程 cwd。 */
	cwd?: string;
	/**
	 * 全部来源的目录说明，按 rank 升序。
	 *
	 * 分组展示时组顺序（rank）与配置页的组说明（note）都取自这里；旧版 Host
	 * 不返回该字段，客户端按空来源表降级（组按来源名排序、无说明）。
	 */
	sources?: SkillRootInfo[];
}

/** AGENTS.md 等指令文件的目录项。 */
export interface AgentsFileInfo {
	/** 模型可见路径（宿主的 displayPath，用作禁用标识）。 */
	displayPath: string;
	/** 绝对路径。 */
	absolutePath: string;
	/** 本会话是否启用。 */
	enabled: boolean;
	/** 读取序号（1..5，与「指令来源」页一致）；旧版 Host 缺省。 */
	step?: number;
	/** 来源标签：`user-dsh` / `user-agents` / `project` / `plugin-extra`。 */
	source?: string;
	/** 所属来源已被全局排除；旧版 Host 缺省。 */
	sourceExcluded?: boolean;
	/**
	 * 合并组：内容相同（软链或完全一样的副本）的文件共用一份下发，勾选联动。
	 *
	 * 值是该组里实际下发的那一份的 `displayPath`；独立文件没有该字段。
	 */
	mergeLeader?: string;
	/** 同组内除自己以外的其它路径。 */
	mergedWith?: string[];
}

/** MCP 工具条目。 */
export interface McpToolInfo {
	/** server 内的原始工具名。 */
	name: string;
	/** 模型可见的公开名（`mcp__<server>__<tool>`）。 */
	publicName?: string;
	enabled?: boolean;
}

/** MCP server 条目。 */
export interface McpServerInfo {
	name: string;
	enabled?: boolean;
	tools: McpToolInfo[];
	/** `plugin` 表示按工具名首段聚合的插件工具伪 server（名字形如 `plugin:<组名>`）。 */
	kind?: "mcp" | "plugin";
	/** 伪 server 的工具名分组；`kind === "plugin"` 时提供。 */
	group?: string;
}

/** 预览段落：段顺序值、来源、字数与 token 估算。 */
export interface PreviewSection {
	name: string;
	/** system 段的顺序值（`order`）；user-role 快照段不在该序列内，缺省。 */
	order?: number;
	source: string;
	chars: number;
	tokens: number;
	/** 段落文本；Host 不返回时只展示统计信息。 */
	text?: string;
	enabled?: boolean;
	/** `false` 表示本插件注入、可在会话中编辑/停用的段落；`true` 为宿主固定段落。 */
	readonly?: boolean;
}

/** 最终提示词预览结果。 */
export interface PreviewResult {
	sections: PreviewSection[];
	rendered: string;
	chars: number;
	tokens: number;
	/** 预览模式：session 真实装配、prompt-only 档案预演、layer 层预演。 */
	mode?: "session" | "prompt-only" | "layer";
	/** 预览时实际生效的合并配置（Host 返回时展示来源）。 */
	effective?: EffectiveConfig;
	/** 层预演的口径说明（Host 返回）：只含本插件贡献的段。 */
	note?: string;
	/** 层预演时该层尚未保存（按空层合并计算）。 */
	unsaved?: boolean;
	/** 旧字段兼容：若 Host 仍返回 totalChars。 */
	totalChars?: number;
}

/** 一条预计下发的指令消息（与系统提示词预览分开）。 */
export interface InstructionPreviewMessage {
	/** 消息归属：宿主基线（用户级 + 项目链）或本插件追加目录。 */
	label: "host" | "plugin";
	sections: { displayPath: string; chars: number; tokens: number }[];
	/** 消息原文（含 `<system-reminder>` 帧）。 */
	text: string;
	chars: number;
	tokens: number;
}

/** `preview.instructions` 返回：按当前配置推算「会下发什么」。 */
export interface InstructionPreviewResult {
	messages: InstructionPreviewMessage[];
	/** 将下发的文件（已去重），按读取顺序。 */
	files: { displayPath: string; chars: number; tokens: number }[];
	chars: number;
	tokens: number;
}

/** 设置页概览（`overview` op）。 */
export interface OverviewInfo {
	dataDir?: string;
	locked?: boolean;
	promptMode?: PromptMode;
	/** 存活会话（宿主注册表口径）。 */
	agents: AgentSession[];
	/** 其中已被本插件接管的数量。 */
	bound?: number;
	layers: ScopeLayer[];
	/** 已找不到对应会话的会话层 id；与 `layers[].orphaned` 同一口径。 */
	orphaned?: string[];
	/** `unknown` 表示这次没能读取会话清单，未做孤儿判定。 */
	reconcile?: "ok" | "unknown";
}

/** Host 下发的文案引用：由客户端按当前语言从 locale 字典求值。 */
export interface TextRef {
	/** locale 字典 key。 */
	key: string;
	/** 模板参数，对应字典中的 `{name}` 占位符。 */
	params?: Record<string, string | number>;
}

/** 可本地化文案：文案引用，或兼容旧 Host / 第三方来源的纯文本。 */
export type LocalizedText = TextRef | string;

/**
 * 一个由 DSH 提供的技能根。
 *
 * `path` 是来源的**符号写法**（用户实际配置/环境变量的形态），`resolvedPath`
 * 是它在当前进程下对应的真实目录；解析不出来时 `resolvedPath` 缺省，
 * 由 `unresolved` 说明原因。
 */
export interface SkillRootInfo {
	/** 符号路径，如 `$DSH_HOME/skills`。 */
	path: LocalizedText;
	/** 来源标签。 */
	source: string;
	/** 优先级：数值小的先匹配，同名技能由它决定胜出者。 */
	rank: number;
	/** 解析出的真实绝对路径；无法解析时缺省。 */
	resolvedPath?: string;
	/** 真实目录当前是否存在。 */
	exists?: boolean;
	/** 这一行在 DSH 侧的定义与生效方式，面向用户的说明。 */
	note: LocalizedText;
	/** 无法解析真实路径时的原因。 */
	unresolved?: LocalizedText;
}

/**
 * 一个指令文件来源：DSH 默认读取的位置，或本插件补充的目录。
 *
 * 与 {@link SkillRootInfo} 同构：`path` 是符号写法，`resolvedPath` 是当前环境下
 * 真实的文件路径；解析不出来时由 `unresolved` 说明原因。
 */
export interface InstructionSourceInfo {
	/** 来源标签，如 `user-dsh` / `project` / `plugin-extra`。 */
	source: string;
	/**
	 * 读取序号（1、2、3…）：由宽到窄，越靠后越具体、冲突时后者优先。
	 *
	 * 既不是技能的 `rank`（100 起），也不是 system prompt 的「顺序值」（0/3050/10200）：
	 * 宿主 `agent-instructions` 没有这两套编号，顺序只由发现遍历决定。
	 */
	step: number;
	/** 符号写法，如 `$DSH_HOME/AGENTS.md`。 */
	path: LocalizedText;
	/** 该来源读取的候选文件名。 */
	files: string[];
	/** 由谁读取：DSH 自己扫描 / 本插件补充。 */
	owner: "host" | "plugin";
	/** 这一行的定义与生效方式，面向用户的说明。 */
	note: LocalizedText;
	/** 解析出的真实文件路径；无法解析时缺省。 */
	resolvedPath?: string;
	/** 真实路径当前是否存在。 */
	exists?: boolean;
	/** 无法解析真实路径时的原因。 */
	unresolved?: LocalizedText;
}

/** 项目 `.mcp.json` 自动发现设置。 */
export interface ProjectMcpSettingsInfo {
	enabled: boolean;
}

/** 会话面板：一个项目 MCP 发现项。 */
export interface ProjectMcpViewItem {
	name: string;
	transport: "stdio" | "streamable-http";
	/** 展示用目标：stdio 命令 + 参数，或 HTTP URL。 */
	target: string;
	status: "pending" | "connected" | "failed" | "unsupported" | "conflict";
	reason?: string;
	/** 已连接时的工具数。 */
	toolCount?: number;
	/** 当前作用域是否已启动。 */
	started: boolean;
	/** 按启动和连接状态，当前会话是否应当连接它。 */
	shouldConnect: boolean;
	/** 当前会话是否真的挂上了 mcp-client。 */
	connected: boolean;
	/** 现在能否发起连接。 */
	canConnect: boolean;
}

/** `mcp.discovery` 返回的会话视图。 */
export interface ProjectMcpDiscovery {
	enabled: boolean;
	/** 继承工作区 / 显式选能力方案。 */
	mode: "inherited" | "plan";
	cwd: string;
	file?: string;
	root?: string;
	fileHash?: string;
	pending: boolean;
	/** 已保存状态绑定的文件内容与当前文件不一致，需要重新启动。 */
	stale: boolean;
	items: ProjectMcpViewItem[];
	error?: string;
}

/** Skills 市场 / 技能库来源类型。 */
export type SkillMarketKind = "skills-sh" | "github" | "local";

/** 一个 Skills 市场 / 技能库来源。 */
export interface SkillMarketSource {
	/** 由来源身份计算的稳定 id。 */
	id: string;
	/** 来源类型。 */
	kind: SkillMarketKind;
	/** 展示名称。 */
	name: string;
	/** 规范位置：本地绝对路径、GitHub `owner/repo` 或市场基础 URL。 */
	location: string;
	/** GitHub 仓库引用（分支 / 标签 / 提交）。 */
	ref?: string;
	/** GitHub 仓库内限定扫描的子目录。 */
	path?: string;
}

/** 市场目录里的一个技能。 */
export interface MarketSkillInfo {
	/** 来源内稳定键。 */
	id: string;
	name: string;
	description: string;
	/** 展示用子来源（仓库或 skills.sh 的 source）。 */
	origin?: string;
	/** 市场安装数。 */
	installs?: number;
	version?: string;
	path?: string;
	/** 本插件是否已安装同名技能。 */
	installed?: boolean;
	/** 已安装同名技能来自的来源 id。 */
	installedSourceId?: string;
}

/** `market.catalog` 返回。 */
export interface MarketCatalogInfo {
	source: SkillMarketSource;
	items: MarketSkillInfo[];
	total?: number;
	hasMore?: boolean;
	page?: number;
	pageSize?: number;
}

/** `market.detail` 返回：单个技能的预览详情。 */
export interface MarketSkillDetail {
	/** SKILL.md 原文（含 frontmatter）。 */
	skillMd: string;
	/** 技能包含的文件相对路径。 */
	files: string[];
}

/** 一个已通过 Skills 市场安装的技能。 */
export interface InstalledSkillInfo {
	name: string;
	description: string;
	/** 安装后的 SKILL.md 绝对路径。 */
	path: string;
	sourceId?: string;
	sourceName?: string;
	kind?: SkillMarketKind;
	origin?: string;
	installedAt?: string;
}

/** 用户级技能来源设置值。 */
export interface SkillSettingsValues {
	/** 用户追加的技能根。 */
	skillRoots: string[];
	/** 用户追加的指令文件目录（读取其中的 AGENTS.md / CLAUDE.md）。 */
	agentsRoots: string[];
	/** 排除的来源标签。 */
	disabledSkillSources: string[];
	/** 排除的指令来源标签。 */
	disabledInstructionSources: string[];
	/** 全局排除的插件工具组（如 `mcp_connector`、`read`）。 */
	disabledPluginToolSources: string[];
	/** 项目 MCP 自动发现设置；旧版 Host 可能没有该字段。 */
	projectMcp?: ProjectMcpSettingsInfo;
	/** Skills 市场 / 技能库来源；旧版 Host 可能没有该字段。 */
	skillMarkets?: SkillMarketSource[];
}

/** `settings.get` 返回。 */
export interface SkillSourcesInfo {
	/** 部署配置（只读默认值）。 */
	deployment: {
		extraSkillRoots: string[];
		extraAgentsRoots: string[];
		disabledSkillSources: string[];
		disabledInstructionSources: string[];
	};
	/** 用户设置；未保存过为 null。 */
	settings: (SkillSettingsValues & { updatedAt?: string }) | null;
	/** 生效值（部署配置 + 用户设置）。 */
	effective: {
		extraRoots: string[];
		extraAgentsRoots: string[];
		disabledSkillSources: string[];
		disabledInstructionSources: string[];
	};
	/** DSH 自身提供、插件不重复扫描的技能根；项目级根随 cwd 动态解析。 */
	hostRoots: SkillRootInfo[];
	/** 已知来源标签候选。 */
	knownSources: string[];
	/** 来源标签 → 目录说明；与「DSH 提供的来源」用同一套字段。 */
	sourceRoots: Record<string, SkillRootInfo>;
	/** 指令来源：DSH 默认读取的指令位置 + 本插件补充的目录，按读取顺序升序。 */
	instructionSources: InstructionSourceInfo[];
}

/** `catalog.mcp` 返回。 */
export interface McpCatalogInfo {
	servers: McpServerInfo[];
	/** 会话运行在 PTC 根注册表下：模型只能直接调用 `run_code`，其余工具在程序里调用。 */
	ptc?: boolean;
	/** 无会话、按 cwd 预览时附带的项目 `.mcp.json` 发现结果（只读，不连接）。 */
	project?: ProjectMcpDiscovery;
}

/** 一条插件工具。 */
export interface PluginToolInfo {
	/** 宿主工具名（模型看到的完整名字）。 */
	name: string;
	/** 工具说明；宿主没有时为空串。 */
	description: string;
}

/** 插件下的一个工具小组（对应会话面板里的伪 server `plugin:<group>`）。 */
export interface PluginToolGroupInfo {
	/** 工具名分组。 */
	group: string;
	/** 该组是否被全局排除。 */
	excluded: boolean;
	tools: PluginToolInfo[];
}

/** 一个插件工具来源：一个插件包一张卡，卡内再按工具小组展开。 */
export interface PluginToolSourceInfo {
	/** 来源键：插件包名，或 `runtime:<group>`（运行时动态注册）。 */
	key: string;
	/** 匹配到的已安装包。 */
	plugin?: {
		packageName: string;
		version?: string;
		description?: string;
		/** 包目录。 */
		path: string;
		/** 来源：用户 profile 安装的插件，或 DSH 发行版自带。 */
		origin: "profile" | "dsh";
	};
	/** 未匹配到插件包（运行时动态注册）。 */
	builtin: boolean;
	/** 插件级排除：该来源下所有组都被排除。 */
	excluded: boolean;
	/** 卡内的工具小组，按组名排序。 */
	groups: PluginToolGroupInfo[];
}

/** `catalog.pluginTools` 返回。 */
export interface PluginToolsInfo {
	items: PluginToolSourceInfo[];
}

/**
 * `settings.save` 入参。
 *
 * 三个字段都是「提供才更新」，未提交的字段沿用已有值：技能根与排除来源由「技能来源」页签提交，
 * 指令文件目录由「指令来源」页签提交。
 */
export type SkillSourcesSaveInput = Partial<SkillSettingsValues>;

/** `settings.save` 返回。 */
export interface SkillSourcesSaveResult {
	settings: SkillSettingsValues & { updatedAt?: string };
	effective: SkillSourcesInfo["effective"];
}

/** 会话前选择（`session.prepare` 的返回 item）。 */
export interface PreparedSelection {
	/** 一次性消费令牌；Host 在对应 cwd 创建 agent 时消费。 */
	token: string;
	cwd: string;
	planId?: string | null;
	/** 预选的人设档案；null/缺省＝不指定、跟随上层。 */
	promptId?: string | null;
	overrides?: Overrides;
	createdAt?: string;
}

/**
 * `session.state` 返回。
 *
 * 三个独立维度：
 * - `active`：宿主是否有存活 Agent；
 * - `bound`：本插件是否已接管（会话级覆盖已安装，真实装配预览可用）；
 * - `frozen`：会话是否已开始对话（配置定型、此后只读）。
 *
 * `frozen` 与会话是否在运行无关：会话结束、插件重启后仍然有效。
 */
export interface SessionStateResult {
	/** 会话是否还有存活的 Agent。 */
	active?: boolean;
	/** 本插件是否已接管该会话（会话级覆盖已安装）。 */
	bound?: boolean;
	/** 本会话是否已开始对话、配置是否已锁定。 */
	frozen?: boolean;
	/** 三层作用域（按具体程度排列）。 */
	layers?: {
		session?: ScopeLayer;
		workspace?: ScopeLayer;
		global?: ScopeLayer;
	};
	/** 兼容旧返回：session 层原样字段。 */
	layer?: ScopeLayer | null;
	/** 合并结果（含 sources）；没有存活 Agent 时缺失。 */
	effective?: EffectiveConfig;
	sources?: unknown;
}

/** 存活会话（session.agents 返回）。 */
export interface AgentSession {
	sessionId: string;
	cwd?: string;
	title?: string;
	/** 本插件是否已接管该会话。 */
	bound?: boolean;
}

/** 回收站条目：`ref` 由 Host 生成，恢复时原样回传。 */
export interface TrashEntry {
	ref?: unknown;
	kind?: string;
	id?: string;
	name?: string;
	/** 仅 `layer` 条目携带：原层的作用域。 */
	scope?: string;
	deletedAt?: string;
	[extra: string]: unknown;
}

/** ping 探针返回。 */
export interface PingInfo {
	plugin?: string;
	version?: string;
	dataDir?: string;
	locked?: boolean;
	caps?: unknown;
}

// --- op 入参 ---------------------------------------------------------------

/** `prompt.create` 入参。 */
export interface PromptCreateInput {
	name: string;
	description?: string;
	placement: PromptPlacement;
	tags?: string[];
}

/** `prompt.update` 的 patch：只提交被改动的字段。 */
export interface PromptPatch {
	name?: string;
	description?: string;
	placement?: PromptPlacement;
	tags?: string[];
}

/** `plan.save` 入参（无 `id` 即新建）。 */
export interface PlanSaveInput {
	id?: string;
	name: string;
	description: string;
	tags: string[];
	skills: PlanSkills;
	mcp: PlanMcp;
	pluginTools: PlanPluginTools;
}

/** `layer.set` 入参：workspace 层可只给 `cwd`，由 Host 推导 `key`。 */
export interface LayerSetInput {
	scope: ScopeKind;
	key?: string;
	planId: string | null;
	/** 本层绑定的人设档案；null＝不指定（跟随更宽层，全局层即不追加）。 */
	promptId?: string | null;
	overrides?: Overrides;
	cwd?: string;
}

/** `session.set` 入参：`planId` 省略表示不绑定能力方案。 */
export interface SessionSetInput {
	sessionId: string;
	planId?: string | null;
	/** 本会话独立选择的人设档案；null/省略＝不指定、跟随上层。 */
	promptId?: string | null;
	overrides?: Overrides;
}
