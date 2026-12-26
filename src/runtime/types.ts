/**
 * 运行时数据契约。
 *
 * 这里用结构化接口描述 store，而不是 import `src/store/**` 的实现类型：
 * 存储层与运行时由不同模块并行开发，运行时只依赖这些最小结构。
 *
 * @module dsh-prompt-scope/runtime/types
 */

/** 作用域名。 */
export type ScopeName = "global" | "workspace" | "session";

import type { PromptPlacement } from "../placement.ts";
import type { SkillMarketSource } from "../skill-market-source.ts";
import type { LayerSnapshot, ProjectMcpLayerState, ProjectMcpSettings } from "../store/types.ts";
import type { ToolProvenanceLookup } from "./tool-provenance.ts";

/** 提示词注入方式（四态；旧值 `replace` 加载时迁移为 `replace-both`；仅兼容保留）。 */
export type PromptMode = "append" | "replace-prefix" | "replace-suffix" | "replace-both";

/** 人设档案。 */
export interface PromptRecord {
	id: string;
	name: string;
	description: string;
	/** 三段定制位（order 0 / 3050 / 10200）。 */
	placement: PromptPlacement;
	body: string;
	mode: PromptMode;
	tags: string[];
	createdAt: string;
	updatedAt: string;
	deletedAt?: string;
}

/** 启用模式：`all` 全部启用（新项默认开）；`only` 只启用名单内条目。 */
export type SelectionMode = "all" | "only";

/**
 * 技能选择：显式 `mode` 与 MCP / 插件工具组对齐。
 *
 * `all` 时 `enabled` 为空（不限）；`only` 时 `enabled` 是启用名单，空名单=全部停用。
 * `disabled` 恒优先。旧数据没有 `mode`，读取时按 `enabled` 是否非空归一。
 */
export interface SkillSelection {
	mode: SelectionMode;
	enabled: string[];
	disabled: string[];
}

/** 真实 MCP server 选择。 */
export interface McpSelection {
	mode: SelectionMode;
	/** `mode === "only"` 时的启用名单；`all` 模式下为空。 */
	servers: string[];
	/** server 级黑名单：命中即整台停用，恒优先。 */
	disabled: string[];
	/** server → 被隐藏的工具原始名。 */
	disabledTools: Record<string, string[]>;
	/** server → 已确认过的工具原始名（不在其中的新工具默认隐藏）。 */
	knownTools?: Record<string, string[]>;
}

/** 插件工具组选择（组名，不带 `plugin:` 前缀）。 */
export interface PluginToolsSelection {
	mode: SelectionMode;
	/** `mode === "only"` 时的启用名单；`all` 模式下为空。 */
	groups: string[];
	/** 组级黑名单：命中即整组停用，恒优先。 */
	disabled: string[];
	/** 组 → 被隐藏的工具 public 名。 */
	disabledTools: Record<string, string[]>;
}

/** 一层对能力方案的局部覆盖（人设档案已改为层顶层 `promptId`，不在此处）。 */
export interface OverridesRecord {
	promptAppend?: string | null;
	skills?: Partial<SkillSelection>;
	mcp?: Partial<McpSelection>;
	/** 项目 `.mcp.json` 的启动与连接状态；与宿主 MCP 名单互不混用。 */
	projectMcp?: ProjectMcpLayerState;
	pluginTools?: Partial<PluginToolsSelection>;
	/** AGENTS.md 等指令文件的会话级禁用（按 displayPath 记录）。 */
	agentsMd?: Partial<AgentsMdSelection>;
}

/** 指令文件选择：只有禁用名单（默认全部启用）。 */
export interface AgentsMdSelection {
	/** 被禁用的指令文件 displayPath。 */
	disabled: string[];
}

/** 能力方案组合。 */
export interface PlanRecord {
	id: string;
	name: string;
	description: string;
	/** 旧数据兼容字段：仅读取旧文件与启动迁移用，运行时不读取。 */
	promptId: string | null;
	skills: SkillSelection;
	mcp: McpSelection;
	pluginTools: PluginToolsSelection;
	agentsMd?: AgentsMdSelection;
	createdAt: string;
	updatedAt: string;
	deletedAt?: string;
}

/** 作用域层。 */
export interface LayerRecord {
	scope: ScopeName;
	key: string;
	planId: string | null;
	/** 本层绑定的人设档案；null/缺省＝不指定，跟随更宽层。 */
	promptId?: string | null;
	cwd?: string;
	overrides: OverridesRecord;
	/** 会话层专属：建档/重算时物化的完整生效配置；存在即表示该层已定型。 */
	snapshot?: LayerSnapshot;
	/** 会话层专属：是否基于能力方案调整而来（仅溯源）。 */
	derived?: boolean;
	/** 会话层专属：配置冻结时刻（ISO 8601）；写入后不可撤销。 */
	frozenAt?: string;
	/**
	 * 运行时派生字段：该会话层已找不到对应会话（不落盘）。
	 *
	 * 由 `overview` 依据当前会话清单标记；存储层与 `layers/<scope>-<key>.json`
	 * 都不含这个字段，读取方不能把它当作持久状态。
	 */
	orphaned?: boolean;
	updatedAt: string;
}

/** 合并后的会话生效配置。 */
export interface EffectiveConfigRecord {
	promptId: string | null;
	promptAppend: string;
	skills: SkillSelection;
	mcp: McpSelection;
	pluginTools: PluginToolsSelection;
	agentsMd: AgentsMdSelection;
	/** 生效来源。 */
	sources: {
		planId: string | null;
		sessionLayer: boolean;
		workspaceLayer: boolean;
		globalLayer: boolean;
	};
}

/** 写入作用域层的入参（时间戳由存储层生成）。 */
export interface SetLayerInput {
	scope: ScopeName;
	key: string;
	planId: string | null;
	/** 本层绑定的人设档案；省略按 null（不指定）处理。 */
	promptId?: string | null;
	cwd?: string;
	overrides: OverridesRecord;
	/** 会话层专属：物化的完整生效配置。 */
	snapshot?: LayerSnapshot;
	/** 会话层专属：是否基于能力方案调整而来。 */
	derived?: boolean;
	/** 会话层专属：冻结时刻。 */
	frozenAt?: string;
}

/** store 的最小结构化接口（由 src/store 实现）。 */
export interface StoreLike {
	listPrompts(includeDeleted?: boolean): PromptRecord[];
	getPrompt(id: string): PromptRecord | undefined;
	getPlan(id: string): PlanRecord | undefined;
	getLayer(scope: ScopeName, key: string): LayerRecord | null | undefined;
	setLayer(layer: SetLayerInput, options?: { allowMissingPlan?: boolean; preserveUpdatedAt?: boolean }): LayerRecord;
	clearLayer(scope: ScopeName, key: string): void;
	/** 软删除一层：写入回收站后移除活动文件；不存在或损坏返回 false。 */
	moveLayerToTrash(scope: ScopeName, key: string): boolean;
	listLayers(): LayerRecord[];
	getSkillSettings(): SkillSettingsRecord | null;
	saveSkillSettings(input: unknown): SkillSettingsRecord;
	purgeAll(): void;
}

/** 用户级技能来源设置（settings.json；由 store 持久化）。 */
export interface SkillSettingsRecord {
	skillRoots: string[];
	agentsRoots: string[];
	disabledSkillSources: string[];
	/** 全局排除的指令来源标签；旧文件缺失时为空列表。 */
	disabledInstructionSources: string[];
	/** 全局排除的插件工具组；旧文件缺失时为空列表。 */
	disabledPluginToolSources: string[];
	/** 项目 MCP 自动发现设置；旧文件缺失按关闭处理。 */
	projectMcp: ProjectMcpSettings;
	/** Skills 市场 / 技能库来源；旧文件缺失按空列表处理。 */
	skillMarkets: SkillMarketSource[];
	updatedAt: string;
}

/** 生效技能来源：部署配置 + 用户设置的合并结果。 */
export interface EffectiveSkillSources {
	/** 实际扫描的自定义根（部署配置 + 用户设置，去重后的绝对路径）。 */
	extraRoots: string[];
	/** 实际读取的指令文件目录（绝对路径）。 */
	extraAgentsRoots: string[];
	/** 实际排除的来源标签。 */
	disabledSkillSources: string[];
	/** 实际排除的指令来源标签。 */
	disabledInstructionSources: string[];
}

/** 会话前选择（pending）记录。 */
export interface PendingSelection {
	token: string;
	cwd: string;
	planId: string | null;
	/** 会话前选择的人设档案；null＝不指定、跟随上层。 */
	promptId?: string | null;
	overrides: OverridesRecord;
	createdAt: string;
}

/** 技能目录项（面向面板）。 */
export interface SkillCatalogItem {
	name: string;
	description: string;
	source: string;
	provider: string;
	path?: string;
	whenToUse?: string;
	modelInvocable: boolean;
	userInvocable: boolean;
	/** 本会话是否启用。 */
	enabled: boolean;
}

/** AGENTS.md 等指令文件的目录项。 */
export interface AgentsFileItem {
	/** 模型可见路径（宿主的 displayPath，用作禁用标识）。 */
	displayPath: string;
	/** 绝对路径。 */
	absolutePath: string;
	/** 本会话是否启用。 */
	enabled: boolean;
	/** 读取序号（1..5，与「指令来源」页的序号一致；不是 rank，也不是系统提示词的顺序值）。 */
	step: number;
	/** 来源标签：`user-dsh` / `user-agents` / `project` / `plugin-extra`。 */
	source: string;
	/** 所属来源已被全局排除（`settings.json` 的 `disabledInstructionSources`）。 */
	sourceExcluded?: boolean;
	/**
	 * 合并组：内容相同（软链或完全一样的副本）的文件共用一份下发，勾选联动。
	 *
	 * 值是该组里**实际下发**的那一份的 `displayPath`（首领）；独立文件没有该字段。
	 */
	mergeLeader?: string;
	/** 同组内除自己以外的其它路径（点开「合并 N 份」时列出）。 */
	mergedWith?: string[];
}

/** 只读工具定义的最小形状（插件工具来源只需要名字与说明）。 */
export interface ToolDefinitionLike {
	name: string;
	description?: string;
}

/** 一条插件工具。 */
export interface PluginToolItem {
	/** 宿主工具名（模型看到的完整名字）。 */
	name: string;
	/** 工具说明；宿主没有时为空串。 */
	description: string;
}

/** 插件下的一个工具小组（对应会话面板里的伪 server `plugin:<group>`）。 */
export interface PluginToolGroupItem {
	/** 工具名分组。 */
	group: string;
	/** 该组是否被全局排除。 */
	excluded: boolean;
	tools: PluginToolItem[];
}

/** 一个插件工具来源：一个插件包一张卡，卡内再按工具小组展开。 */
export interface PluginToolSourceItem {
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
	groups: PluginToolGroupItem[];
}

/** 采集插件工具来源所需的运行时表面。 */
export interface SessionRuntimeLike {
	context(): { tools: { getAll(): readonly ToolDefinitionLike[] } };
	disabledPluginToolSources(): readonly string[];
	/** 运行时捕获的工具归属；未安装捕获时缺省。 */
	toolProvenance?(): ToolProvenanceLookup | undefined;
}

/** MCP 工具目录项。 */
export interface McpToolItem {
	/** MCP 原始工具名。 */
	name: string;
	/** 模型可见 public 名。 */
	publicName: string;
	enabled: boolean;
}

/** MCP server 目录项。 */
export interface McpServerItem {
	name: string;
	enabled: boolean;
	/** 是否有可见工具或 instructions 段。 */
	connected: boolean;
	tools: McpToolItem[];
	/**
	 * 条目种类：`mcp` 是宿主装载的 MCP server（缺省值）；`plugin` 是按工具名首段
	 * 聚合出的插件工具伪 server（`plugin:<组名>`）。
	 */
	kind?: "mcp" | "plugin";
	/** 伪 server 对应的工具名分组；`kind === "plugin"` 时提供。 */
	group?: string;
}

/** 指令分段动作：首次下发 / 内容变化 / 撤回（与宿主的 changes 同义）。 */
export type InstructionSectionAction = "set" | "replace" | "remove";

/** 一条指令分段：某份指令文件在本条消息里的动作与内容。 */
export interface InstructionSection {
	action: InstructionSectionAction;
	/** 模型可见路径（追加目录即绝对路径）。 */
	displayPath: string;
	/** 文件正文；`remove` 时为空串。 */
	content: string;
}

/** 预览段落。 */
export interface PreviewSection {
	name: string;
	/** system 段的顺序值；user-role 快照段（如 AGENTS.md）不在该序列内，缺省。 */
	order?: number;
	source: string;
	text: string;
	chars: number;
	tokens: number;
	enabled: boolean;
	readonly: boolean;
}

/** 预览结果。 */
export interface PreviewResult {
	sections: PreviewSection[];
	rendered: string;
	chars: number;
	tokens: number;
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

/** 指令预览结果：按当前配置推算「会下发什么」，不等会话先发一次请求。 */
export interface InstructionPreviewResult {
	messages: InstructionPreviewMessage[];
	/** 将下发的文件（已去重），按读取顺序。 */
	files: { displayPath: string; chars: number; tokens: number }[];
	chars: number;
	tokens: number;
}
