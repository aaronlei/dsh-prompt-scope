/**
 * 存储层数据模型。
 *
 * 时间字段为 ISO 8601 字符串，ID 为 kebab-case slug。
 * 本模块只提供类型，不产生运行时代码。
 *
 * @module dsh-prompt-scope/store/types
 */
import type { PromptMode } from "../config.ts";
import type { PromptPlacement } from "../placement.ts";
import type { SkillMarketSource } from "../skill-market-source.ts";

/** 作用域层级；优先级 session > workspace > global。 */
export type Scope = "global" | "workspace" | "session";

/** 人设档案。 */
export interface PromptProfile {
	/** kebab-case slug，文件名与路由参数都用它。 */
	id: string;
	/** 展示名，1..80。 */
	name: string;
	/** 说明，0..500，默认空串。 */
	description: string;
	/**
	 * 三段定制位（order 0 / 3050 / 10200）。新档案的权威字段。
	 * 旧档案可能缺失，由 store 加载时依据 mode+body 迁移补齐。
	 */
	placement: PromptPlacement;
	/** Markdown 正文，0..200_000；始终是 `placement.profile.body` 的镜像，兼容旧读取方。 */
	body: string;
	/**
	 * 旧注入方式（append/replace-*）；仅作历史兼容保留，新写入不再依赖它。
	 * 旧值 `replace` 已在加载时归一为 `replace-both`；读取方始终能拿到值（缺省按 append）。
	 */
	mode: PromptMode;
	/** 标签，最多 10 个，每个 1..32。 */
	tags: string[];
	createdAt: string;
	updatedAt: string;
	/** 仅回收站快照携带：软删除时间。 */
	deletedAt?: string;
}

/** 启用模式：`all` 全部启用（未列出的新项默认开）；`only` 只启用名单内条目。 */
export type SelectionMode = "all" | "only";

/**
 * 技能选择：与 {@link McpSelection} / {@link PluginToolsSelection} 一样带显式 `mode`。
 *
 * `mode === "all"` 时 `enabled` 必须为空（表示不限）；`mode === "only"` 时
 * `enabled` 是启用名单，空名单表示全部停用。`disabled` 恒优先。
 * 旧数据没有 `mode`：读取时按「`enabled` 非空=白名单」归一，不做自动迁移。
 */
export interface SkillSelection {
	mode: SelectionMode;
	enabled: string[];
	disabled: string[];
}

/**
 * 真实 MCP server 选择。
 *
 * `mode === "all"` 时 `servers` 必须为空（表示不限）；`mode === "only"` 时
 * `servers` 是启用名单，空名单表示全部停用。`disabled` 恒优先。
 */
export interface McpSelection {
	mode: SelectionMode;
	servers: string[];
	disabled: string[];
	disabledTools: Record<string, string[]>;
	/** server → 已确认过的工具名；不在其中的新工具默认隐藏（FR-2）。默认省略。 */
	knownTools?: Record<string, string[]>;
}

/**
 * 插件工具组选择（组名，不带 `plugin:` 前缀）。
 *
 * 与 {@link McpSelection} 完全独立：插件组的启停不影响任何真实 MCP server。
 * 工具级只支持隐藏（`disabledTools`），不支持单独勾选。
 */
export interface PluginToolsSelection {
	mode: SelectionMode;
	groups: string[];
	disabled: string[];
	disabledTools: Record<string, string[]>;
}

/**
 * 项目 `.mcp.json` 在某一层上的启动与连接状态。
 *
 * 工作区层同时保存「启动」和「继承会话默认连接」；会话层保存本会话的覆盖：
 * - 继承工作区的会话：`started` 不参与判定，`connected` 是本会话的连接覆盖；
 * - 显式选能力方案的会话：`started` 与 `connected` 是合并开关的两面。
 *
 * `root + fileHash` 绑定当时的项目文件；文件内容变化后整份状态失效。
 */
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

/** 能力方案组合。 */
export interface Plan {
	id: string;
	/** 1..80。 */
	name: string;
	/** 0..500，默认空串。 */
	description: string;
	/** 标签，最多 10 个，每个 1..32；后加字段，旧数据缺失按空列表处理。 */
	tags?: string[];
	/**
	 * 旧数据兼容字段：仅用于读取旧文件与启动迁移，运行时不读取、界面不显示。
	 * 新保存恒写 null；人设档案改由作用域层 `promptId` 绑定。
	 */
	promptId: string | null;
	skills: SkillSelection;
	mcp: McpSelection;
	pluginTools: PluginToolsSelection;
	/** 能力方案级的指令文件禁用；缺省视为不禁用。 */
	agentsMd?: AgentsMdSelection;
	createdAt: string;
	updatedAt: string;
	/** 仅回收站快照携带：软删除时间。 */
	deletedAt?: string;
}

/** 逐字段覆盖：undefined=不覆盖（继承能力方案/上一层），null=显式清空。 */
export interface Overrides {
	/** 临时追加文本，追加在最终提示词末尾。 */
	promptAppend?: string | null;
	skills?: {
		mode?: SelectionMode;
		enabled?: string[];
		disabled?: string[];
	};
	mcp?: {
		mode?: SelectionMode;
		servers?: string[];
		disabled?: string[];
		disabledTools?: Record<string, string[]>;
		knownTools?: Record<string, string[]>;
	};
	/** 项目 `.mcp.json` 的启动与连接状态；与宿主 MCP 名单互不混用。 */
	projectMcp?: ProjectMcpLayerState;
	pluginTools?: {
		mode?: SelectionMode;
		groups?: string[];
		disabled?: string[];
		disabledTools?: Record<string, string[]>;
	};
	/** AGENTS.md 等指令文件的会话级禁用（按 displayPath）。 */
	agentsMd?: Partial<AgentsMdSelection>;
}

/** 指令文件选择：只有禁用名单（默认全部启用）。 */
export interface AgentsMdSelection {
	/** 被禁用的指令文件 displayPath。 */
	disabled: string[];
}

/** 作用域层。key：global 固定 "global"；workspace=sha1(cwd) 前 16 位；session=sessionId。 */
/**
 * 会话层物化的完整生效配置。
 *
 * 与运行时 `EffectiveConfigRecord` 同形，但独立声明：存储层不应反向依赖运行时层，
 * 且磁盘格式需要独立演进。两者的一致性由转换函数保证，测试覆盖。
 */
export interface LayerSnapshot {
	/** 生效的人设档案 id；null = 不追加。 */
	promptId: string | null;
	/** 临时追加文本。 */
	promptAppend: string;
	skills: SkillSelection;
	mcp: McpSelection;
	pluginTools: PluginToolsSelection;
	agentsMd: AgentsMdSelection;
}

export interface ScopeLayer {
	scope: Scope;
	key: string;
	/** null = 该层显式不使用能力方案；未提供的字段向更宽层继承。 */
	planId: string | null;
	/**
	 * 本层绑定的人设档案；null = 该层不指定，跟随更宽层（全局层 null 即不追加）。
	 *
	 * 旧层文件可能缺失该字段，由启动迁移按旧方案的 `promptId` 补齐；运行时把缺失视为 null。
	 */
	promptId?: string | null;
	/** 仅 workspace 层记录原始 cwd。 */
	cwd?: string;
	overrides: Overrides;
	/**
	 * 会话层专属：建档时物化的完整生效配置。
	 *
	 * 存在即表示该层已定型，装配只读它、不再实时合并上层——这样工作区/全局层
	 * 后续变更不会穿透到已有会话，系统提示词在整个会话生命周期内保持不变。
	 * 非会话层不带此字段。
	 */
	snapshot?: LayerSnapshot;
	/**
	 * 会话层专属：是否基于某个能力方案调整而来（仅作溯源，不参与装配）。
	 */
	derived?: boolean;
	/**
	 * 会话层专属：配置冻结时刻（ISO 8601）。
	 *
	 * 用户在会话中发出第一条消息时写入，此后该会话配置只读。一旦写入不再撤销。
	 */
	frozenAt?: string;
	updatedAt: string;
}

/** 写入作用域层的入参；`updatedAt` 由存储层生成，调用方传入会被忽略。 */
export interface ScopeLayerInput {
	scope: Scope;
	/** global 可省略（固定 "global"）；workspace 可由 cwd 推导；session 必须显式提供。 */
	key: string;
	planId: string | null;
	/** 本层绑定的人设档案；省略按 null（不指定）处理。 */
	promptId?: string | null;
	cwd?: string;
	overrides?: Overrides;
	/** 会话层专属：物化的完整生效配置；非 session 作用域忽略。 */
	snapshot?: LayerSnapshot;
	/** 会话层专属：是否基于能力方案调整而来。 */
	derived?: boolean;
	/** 会话层专属：冻结时刻；写入后不可再由普通编辑清除。 */
	frozenAt?: string;
	updatedAt?: string;
}

/** 新建人设档案的入参（已经过 `validate.ts` 归一化）。 */
export interface PromptInput {
	name: string;
	description?: string;
	/** 权威的三段配置。 */
	placement: PromptPlacement;
	/** 兼容旧客户端：仅传 body 时据此派生 placement.profile。 */
	body?: string;
	mode?: PromptMode;
	tags?: string[];
}

/** 更新人设档案的补丁；未提供的字段保持不变。 */
export interface PromptPatch {
	name?: string;
	description?: string;
	placement?: PromptPlacement;
	/** 兼容旧客户端。 */
	body?: string;
	mode?: PromptMode;
	tags?: string[];
}

/** 保存能力方案的入参：无 id=新建；有 id=整份替换（未提供的可选字段回落到默认值）。 */
export interface PlanInput {
	id?: string;
	name: string;
	description?: string;
	/** 标签；未提供按空列表处理。 */
	tags?: string[];
	promptId?: string | null;
	skills?: {
		mode?: SelectionMode;
		enabled?: string[];
		disabled?: string[];
	};
	/** 未提供时保存为「全部启用」（mode=all）。 */
	mcp?: McpSelection;
	/** 未提供时保存为「全部启用」（mode=all）。 */
	pluginTools?: PluginToolsSelection;
}

/** 项目 `.mcp.json` 自动发现设置。 */
export interface ProjectMcpSettings {
	/** 管理页开关：是否允许发现项目 MCP；默认 false。 */
	enabled: boolean;
}

/** 用户级技能来源设置（覆盖/追加部署配置）。 */
export interface SkillSettings {
	/** 用户追加的技能根（绝对路径、保存时校验为存在的目录）。 */
	skillRoots: string[];
	/** 用户追加的指令文件目录（绝对路径；读取其中 AGENTS.md / CLAUDE.md，不递归）。 */
	agentsRoots: string[];
	/** 从目录与模型可见技能中排除的来源标签。 */
	disabledSkillSources: string[];
	/** 从模型可见指令中排除的指令来源标签（如 `user-dsh`、`project`）。 */
	disabledInstructionSources: string[];
	/**
	 * 全局排除的插件工具组（按工具名首段聚合，如 `mcp_connector`、`read`）。
	 *
	 * 这类工具不是 MCP server 工具（名字没有 `mcp__` 前缀），但注册在宿主工具表里；
	 * 未排除的组会以伪 server `plugin:<组名>` 出现在会话面板，可继续按会话/方案启停。
	 */
	disabledPluginToolSources: string[];
	/** 项目 MCP 自动发现设置；旧文件缺失按关闭处理。 */
	projectMcp: ProjectMcpSettings;
	/** 用户添加的 Skills 市场 / 技能库来源；旧文件缺失按空列表处理。 */
	skillMarkets: SkillMarketSource[];
	updatedAt: string;
}

/** 技能来源保存入参（按字段部分更新，`updatedAt` 由存储层生成）。 */
export interface SkillSettingsInput {
	skillRoots: string[];
	agentsRoots: string[];
	disabledSkillSources: string[];
	disabledInstructionSources: string[];
	disabledPluginToolSources: string[];
	/** 项目 MCP 自动发现设置（部分更新）。 */
	projectMcp?: Partial<ProjectMcpSettings>;
	/** Skills 市场 / 技能库来源（整份替换）。 */
	skillMarkets?: SkillMarketSource[];
}

/** 回收站对象种类；`layer` 是已删除会话留下的作用域层。 */
export type TrashKind = "prompt" | "plan" | "layer";

/** 回收站条目；`ref` 是 restore 用的不透明文件名。 */
export interface TrashEntry {
	ref: string;
	kind: TrashKind;
	id: string;
	name: string;
	/** 仅 `layer` 条目携带：原层的所属作用域。 */
	scope?: Scope;
	deletedAt: string;
}

/** 回收站恢复结果。 */
export interface TrashRestoreResult {
	kind: TrashKind;
	item: PromptProfile | Plan | ScopeLayer;
}
