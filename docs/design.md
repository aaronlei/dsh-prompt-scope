# 实现设计（契约文档）

> 本文是本插件唯一的实现契约：数据模型、作用域合并、Host scoped 机制、HTTP API、Client 插槽、
> 工程契约与宿主机制依据。实现以本文为准；`docs/requirements.md` 只定义产品行为，
> 两者冲突时以需求书的原则为准并在 PR 中指出实现偏差。
> 目标运行时：DSH **>=0.2.3-alpha.3 <0.5.0-0**（验收基线 0.4.1-alpha.1 安装版）web profile，Node ≥ 22。
> DSH 编号表、可见范围与撤回语义见 `docs/development-guide.md`，本文不复述。

## 0. 术语

- **人设档案**（persona profile，代码 `PromptProfile`）：一套可复用的系统提示词定制，
  包含人设开头、可选独立段与人设结尾三个位置；直接绑定在作用域层（全局 / 工作区 / 会话），
  按 session > workspace > global 继承，与能力方案并列、互不绑定。
- **能力方案**（capability plan）：用户界面中的一套「技能名单 + MCP 名单 + 插件工具组」。
  代码、HTTP op 与磁盘布局统一使用 `plan`（`plan.*`、`plans/<id>.json`、`planId`），与界面术语一一对应。
- **Agent 预设**（agent preset）：DSH 官方的组合级概念，由 `@deepseek-ai/dsh-agent-preset`
  声明一组子插件行。与本插件的能力方案无关，分层关系见 §4。
- **会话活性**（live）：宿主 Agent 注册表里是否存在该 sessionId 的 Agent。存亡的唯一真相，只问
  `ctx.agents`。
- **接管**（bound）：本插件是否已为该 Agent 建好会话级覆盖通道（提示词段 / 技能 mask / MCP 过滤的注册已安装）。
  安装成功即为接管，与配置是否为空无关；接管者必然存活，存活者未必被接管。
- **忙闲**（busy）：Agent 是否正在处理一轮（`agent.status === 'running'`，含等待审批与等待回答）。
  与活性、接管正交，见 §4.1。
- **撤回**（retraction）：DSH 协议层动作——某来源以空文本重新提交同名段，使其已准入的指令作废。
  只在实现层使用，见 `docs/development-guide.md` §5。

术语分层原则：**技术文档保留准确的专业术语，界面文案一律用结果导向的日常表达**。
本插件的使用者未必了解 DSH 内部机制，界面不出现**动作类**协议词汇（准入、撤回、waterfall 等）；
这类词改为描述用户可观察的结果，例如「去掉」写「此位置留空，不再发送内容」而非「撤回该段」。
**位置类**术语（段名、顺序值）是有意保留的：用户要拿它对照 DSH 文档排查问题，翻译成日常词反而
指不准。顺序值原样显示、表头用官方中译「顺序值」，不译成「第几段」。术语对照见 §6.1。

## 1. 架构

```
浏览器 Client (src/client/**)                 Host (src/**)
  ├─ 管理页：左侧分组导航 + 九个页面            ├─ 状态存储 (store) → $DSH_HOME/prompt-scope/
  ├─ 会话按钮 + 右侧抽屉                        ├─ 作用域合并 → EffectiveConfig
  └─ 预览 / 确认弹窗                            ├─ scoped 运行时：agent scope 注册/过滤
        │  POST /api/prompt-scope {op,args}     │   ├─ systemPrompt.section()
        └───────────────────────────────────────┤   ├─ skills.registerProvider() (mask)
                                                 │   ├─ systemPrompt.section() shadow (mcp:<server>)
                                                 │   ├─ system-prompt/assemble 过滤 tools/sections
                                                 │   └─ tools/pre-execute 拒绝
                                                 └─ connection.fetch 路由（同源 cookie 门禁）
```

Client 不读文件系统；一切数据经 Host 路由。Host 是唯一权威状态。

## 2. 数据模型

所有时间字段为 ISO 8601 字符串。ID 为 kebab-case slug：`^[a-z0-9][a-z0-9-]{0,63}$`。

```ts
/** 人设档案。 */
interface PromptProfile {
  id: string
  name: string                 // 1..80
  description: string          // 0..500，默认 ""
  body: string                 // Markdown，0..200_000
  placement: PromptPlacement   // 三段定制位，唯一权威字段
  tags: string[]               // 0..10，每个 1..32
  createdAt: string
  updatedAt: string
  deletedAt?: string           // 软删除（回收站）
}

/** 三段定制位：三个位置各自独立、可同时生效。 */
interface PromptPlacement {
  prefix:  { action: 'keep' | 'remove' | 'custom'; body: string }  // order 0
  profile: { enabled: boolean; body: string }                      // order 3050
  suffix:  { action: 'keep' | 'remove' | 'custom'; body: string }  // order 10200
}
// 运行时：keep=不注册同名段（宿主原值生效）；remove=同名空段（撤回）；
// custom/填=同名段带该位置正文。切换时 dispose 旧注册，宿主原值自动恢复。

/** 能力方案组合。 */
interface Plan {
  id: string
  name: string                 // 1..80
  description: string          // 0..500
  tags?: string[]              // 0..10，每个 1..32；后加字段，旧文件缺失按空列表处理
  promptId: string | null      // 旧数据兼容字段：仅启动迁移读取；运行时不读取，新保存恒写 null
  skills: {
    mode: 'all' | 'only'       // all = 全部启用（新技能默认开）；only = 只启用 enabled 名单
    enabled: string[]          // only 模式的启用名单；all 模式下恒为空
    disabled: string[]         // 黑名单，恒优先
  }
  mcp: {
    mode: 'all' | 'only'       // all = 全部启用（新接入的 server 默认开）；only = 只启用 servers 名单
    servers: string[]          // only 模式的启用名单；all 模式下恒为空
    disabled: string[]         // server 黑名单，恒优先；空 = 没有额外停用
    disabledTools: Record<string, string[]>  // server → 被隐藏的工具名（原始名）
    knownTools?: Record<string, string[]>    // server → 已确认过的工具名；不在其中的新工具默认隐藏
  }
  pluginTools: {
    mode: 'all' | 'only'       // 与 mcp 完全独立
    groups: string[]           // only 模式的启用组名单；all 模式下恒为空
    disabled: string[]         // 组黑名单，恒优先
    disabledTools: Record<string, string[]>  // 组 → 被隐藏的工具 public 名
  }
  createdAt: string
  updatedAt: string
  deletedAt?: string
}

/** 作用域层。key：global 固定 "global"；workspace=sha1(cwd) 前 16 位；session=sessionId。 */
interface ScopeLayer {
  scope: 'global' | 'workspace' | 'session'
  key: string
  planId: string | null        // 会话层里降级为溯源信息，装配不再读它
  promptId?: string | null     // 本层绑定的人设档案；null/缺省＝不指定、跟随更宽层（全局层 null＝不追加）
  cwd?: string                 // workspace 层记录原始 cwd
  overrides: Overrides         // 该层对能力方案的局部覆盖
  snapshot?: LayerSnapshot     // 仅会话层：建档时物化的完整生效配置
  derived?: boolean            // 仅会话层：是否基于能力方案调整而来（溯源）
  frozenAt?: string            // 仅会话层：配置冻结时刻；写入后不可撤销
  updatedAt: string
}

/** 会话层物化的完整生效配置；与运行时 EffectiveConfigRecord 同形。 */
interface LayerSnapshot {
  promptId: string | null
  promptAppend: string
  skills: { mode: 'all' | 'only'; enabled: string[]; disabled: string[] }
  mcp: McpSelection
  pluginTools: PluginToolsSelection
  agentsMd: { disabled: string[] }
}

/** 逐字段覆盖（undefined=不覆盖，null=显式清空）；人设档案已改为层顶层 promptId，不在此处。 */
interface Overrides {
  promptAppend?: string | null      // 临时追加文本；仅会话层可写（工作区/全局层写入被拒、读取忽略）
  skills?: { mode?: 'all' | 'only'; enabled?: string[]; disabled?: string[] }
  mcp?: {
    mode?: 'all' | 'only'
    servers?: string[]                      // only 模式生效；all 模式必须为空
    disabled?: string[]
    disabledTools?: Record<string, string[]>
    knownTools?: Record<string, string[]>   // 同上，逐字段覆盖
  }
  projectMcp?: {                            // 项目 .mcp.json 的启动/连接状态
    root: string
    fileHash: string
    started: string[]                       // 工作区层：启动名单；显式方案会话：合并开启
    connected: string[]                     // 工作区层：继承会话默认连接；会话层：本会话覆盖
  }
  pluginTools?: {
    mode?: 'all' | 'only'
    groups?: string[]                       // only 模式生效；all 模式必须为空
    disabled?: string[]
    disabledTools?: Record<string, string[]>
  }
}

/** 合并结果（会话实际生效配置）。 */
interface EffectiveConfig {
  promptId: string | null
  promptMode: 'append' | 'replace-prefix' | 'replace-suffix' | 'replace-both'   // 来自档案；无档案时 config.promptMode
  promptAppend: string
  skills: { mode: 'all' | 'only'; enabled: string[]; disabled: string[] }
  mcp: McpSelection
  pluginTools: PluginToolsSelection
  sources: { planId: string | null; sessionLayer: boolean; workspaceLayer: boolean; globalLayer: boolean }
}

/** 用户级技能来源设置（settings.json；全局，不属于会话层）。 */
interface SkillSettings {
  skillRoots: string[]         // 用户追加的绝对路径根（追加到 config.extraSkillRoots）
  agentsRoots: string[]        // 追加的指令文件目录（读取顶层 AGENTS.md / CLAUDE.md）
  disabledSkillSources: string[] // 覆盖 config.disabledSkillSources
  disabledInstructionSources: string[] // 覆盖 config.disabledInstructionSources（按来源排除指令）
  disabledPluginToolSources: string[] // 全局排除的插件工具组（插件工具页勾选排除的组）
  projectMcp: {              // 项目 .mcp.json 发现设置（默认关闭）
    enabled: boolean
  }
  skillMarkets: SkillMarketSource[] // Skills 市场 / 技能库来源（见 §4.6）
  updatedAt: string
}

/** Skills 市场 / 技能库来源；id 由 kind + location + ref + path 计算。 */
interface SkillMarketSource {
  id: string                   // market-<sha1 前 12 位>
  kind: 'skills-sh' | 'github' | 'local'
  name: string                 // 展示名，缺省按来源推导
  location: string             // 本地绝对路径 / GitHub owner/repo / 市场基础 URL
  ref?: string                 // GitHub 分支 / 标签 / 提交
  path?: string                // GitHub 仓库内限定扫描的子目录
}
```

合并规则：**session > workspace > global**，先取最具体层存在的字段（整对象替换，不深合并），
未提供的字段继续向上一层取；`overrides` 按字段粒度覆盖能力方案。array 字段整体替换，不做并集。

**人设档案独立合并**：`promptId` 从宽到细取第一个非 `null` 的层值（session > workspace > global）；
`null`/缺省表示本层不指定、继续向更宽层取，全部不指定才是「不追加」。它不受「方案与覆盖同源」约束：
会话显式绑定能力方案时，人设档案仍按三层继承，除非会话层自己也指定了 `promptId`。
旧数据兼容：旧层文件没有 `promptId` 时由启动迁移补齐（见 §3）；运行时不读取能力方案的旧 `promptId`。

`overrides.promptAppend` 是合并规则里唯一的层限定字段：**只有会话层能写**。工作区层/全局层的
`layer.set` 带该字段返回 `bad-request`，读取合并时直接忽略非会话层该字段。插件尚在开发阶段，
不写旧数据迁移；旧层文件里残留的值按非法数据忽略，启动时不改写磁盘。

方案绑定单独取值：从细到粗找到第一个**显式绑定**（`planId` 非 `null`）的层；`planId: null`
表示该层没有绑定方案、跟随上层，**不阻断继承**（会话层未绑定 → 继承工作区/全局；工作区层未绑定
→ 继承全局）。各层都未绑定才是空配置。`planId` 的取值同时写进 `sources.planId` 供溯源。

**覆盖项与方案同源（技能/MCP/插件工具/指令）**：覆盖从「方案来源层」开始累计。会话显式绑定方案时
只取会话层覆盖，不再叠工作区/全局覆盖；继承工作区方案时才取工作区+会话覆盖；继承全局或没有方案时
才从全局开始。人设档案 `promptId` 不在此列（按上一段独立合并）。
因此「`/path` 绑定了某方案」只表示该目录的会话默认继承它，不等于该方案或工作区覆盖约束该目录
下所有会话。

最终生效技能按 `skills.mode` 判定（`disabled` 恒优先）：`all` 时全部启用（新技能默认开），
`only` 时只启用 `enabled` 名单（空名单=全部停用）。旧数据没有 `mode` 时按
「`enabled` 非空=白名单」推断，不自动改写磁盘。MCP 选择分两个子域：

- 真实 MCP server：`mode='all'` 时全部启用（新接入的 server 默认开），`mode='only'` 时只启用
  `servers` 名单（空名单=全部停用）；两种模式都先减去 `disabled`。
- 插件工具组：处理规则相同，但字段是 `pluginTools.groups`；插件组的启停不影响任何真实 server。

**新接入的真实 MCP server 在 `all` 模式下默认可用**，不需要先改会话/方案；要关闭它，写入
`disabled`。这是与旧版「空白名单=不限、`servers` 非空=白名单」的关键区别。

**项目 `.mcp.json` 不进入 `mcp` 名单**：项目 server 是项目/工作区级资源，能力方案管不了它。
它的启动与连接看作用域层的 `overrides.projectMcp`：继承工作区时启动只读工作区、会话只覆盖
连接；显式方案会话用会话层的合并状态。工具过滤只按「已挂载的项目 server」分流，不读方案的
`mcp` 或宿主 MCP 名单。

### 2.1 黑白名单的编辑约束

数据层保留 `enabled` 与 `disabled` 两个字段：分层覆盖时，global 层写 `disabled`、session 层只覆盖
`enabled`，合并结果天然是两个字段并存，禁不掉。

但**写入时不允许混用**，界面上也不给入口：

- 技能选择用显式 `skills.mode` 二选一——`all`（名单恒空=不限，新技能默认开）与 `only`
  （`enabled` 启用名单，空名单=全部停用）；能力方案编辑器与会话面板共享同一模型。
  从 `all` 切到 `only` 前弹确认说明影响，避免"我只想放行 A"被理解成"其余照旧"。
- 同一技能名同时出现在 `enabled` 与 `disabled` 时，`validateSkillOverride` 直接报 `bad-request`。
  这类写入必然是笔误，`disabled` 恒优先会让它静默生效，看起来配了其实没配。
- 会话面板（`session-draft.ts`）按 `skillMode` 二选一，不产出混用名单；技能与 MCP 的模式切换
  都走同一个确认弹窗。
- MCP server 名单用显式 `mode` 二选一：`all`（名单恒空，只写 `disabled`）与 `only`
  （写 `servers` 名单，空名单=全部停用）。**不再用「名单空/非空」隐式推断模式**，
  因此新接入的 server 在 `all` 模式下默认可用。
- 插件工具组用独立的 `pluginTools.mode` 二选一，勾选只影响 `groups`/`disabled`；
  与真实 MCP server 名单互不干扰。
- 同一 server 不能同时出现在 `servers` 与 `disabled`；同一组同理（`validateMcpSelection` /
  `validatePluginToolsSelection` 报 `bad-request`）。
- `mode='all'` 时名单字段必须为空，否则报 `bad-request`（避免残留名单造成歧义）。

### 2.2 作用域层的跟随与覆盖

工作区层与全局层在界面上按块编辑（指令 / 技能 / MCP），每块只有两种状态，直接映射到 `overrides`：

- **跟随上层**：不写该字段；读取时整对象来自更宽层（工作区跟随全局，全局跟随能力方案/初始状态）。
- **本层覆盖**：写该块完整对象（`agentsMd` / `skills` / `mcp`）；数组整体替换，不与下层合并名单。
- **恢复跟随**：删除该字段，回到跟随状态。

`planId` 不参与「跟随」判定：`null` 表示未绑定、继续向宽层找显式绑定（§2 合并规则）；界面上
工作区层的「跟随上层」即写入 `planId: null`，全局层没有上层，只能显式绑定或不绑定。
本层面板除三个块外，顶部还可直接绑定能力方案与人设档案：人设档案写入层顶层 `promptId`，
留空跟随上层（全局层留空即不追加）；`pluginTools` 留在会话面板。

## 3. 存储布局

```
$DSH_HOME/prompt-scope/          # config.storageDir 可覆盖，必须绝对路径
  prompts/<id>.json
  plans/<id>.json
  layers/<scope>-<key>.json      # global-global.json / workspace-<hash>.json / session-<id>.json
  trash/<kind>-<id>-<ts>.json    # 软删除对象快照
  backups/<path-hash>/<ts>.json  # 每文件最近 maxBackups 份
  settings.json                  # 来源设置（skillRoots / agentsRoots / disabledSkillSources / disabledInstructionSources / disabledPluginToolSources / projectMcp / skillMarkets）
  skill-installs.json            # Skills 市场安装记录（来源、条目 id、hash、时间）
  skills/<name>/SKILL.md         # Skills 市场安装目录；补充发现来源 skill-market（rank 450）
  state.json                     # 数据 schema 版本标记（schemaVersion、updatedAt）
```

写入：`tmp + rename` 原子替换；写前备份；`readJson` 损坏时回退并记录警告。
路径安全：所有 id 先校验 slug，`..`/`/`/`\\`/NUL 一律拒绝；读文件前 `resolve` 后必须仍在数据目录内。

**数据版本**：`state.json` 记录 `schemaVersion`（当前为 1），启动时由 `store/schema.ts` 检测：
记录版本等于当前→正常；小于当前→日志告警「数据版本过旧，请先迁移或清空」，不写兼容逻辑；
大于当前→提示升级插件；文件损坏→明确告警。没有 `state.json` 时扫描旧结构（`presets/` 目录、
方案缺 `pluginTools`、档案缺 `placement`、层含 `presetId`）：发现旧结构则告警且不写标记；
否则视为全新目录或 0.2.3 升级前的当前格式，补写当前版本。检测只影响日志，不会把正常数据当作
损坏，也不会自动迁移旧结构。

**旧人设绑定迁移**：启动时（`SessionRuntime.start()`，先于会话层快照迁移）扫描所有层并补齐
层顶层 `promptId`：已有该字段（含 `null`）视为已迁移并跳过；旧 `overrides.promptId` 有值则用它，
同时从 `overrides` 移除该字段；否则显式绑定能力方案的层取方案的旧 `promptId`（方案缺失/在回收站按
`null`）；其余层写 `null`（继续继承）。写回保留原 `updatedAt`、`snapshot`、`frozenAt` 与 `derived`，
幂等、失败只记日志。迁移后能力方案的旧 `promptId` 不再参与运行时；方案保存/复制/回收站恢复时写
`null`，仅用于兼容旧读取方（旧版 `isPlan` 要求该字段存在）。

`settings.json` 的字段都是「提供才更新」：技能来源页提交 `skillRoots` / `disabledSkillSources`，
指令来源页提交 `agentsRoots` / `disabledInstructionSources`，插件工具页提交
`disabledPluginToolSources`，Skills 市场页提交 `skillMarkets`；未提交的字段沿用已有值，避免整份替换清空另一项。

本插件不改写宿主已注册的 MCP：这些 server 的定义、连接与 OAuth 归宿主侧的 MCP 接入方——接入方
可能是任意插件、官方连接器，也可能是将来本插件自身的直接接入，插件不假定其中任何一种；插件只对
宿主已注册的 MCP 做会话级过滤（见 §4 的 MCP 过滤项）。项目 `.mcp.json` 的会话级挂载是显式例外
（§4.3）：只挂到当前 Agent scope，不写宿主配置、不管理 OAuth。

## 4. Host scoped 运行时机制（核心）

### 4.1 活性 / 接管 / 忙闲

三个维度各有唯一来源，互不推导：

| 维度 | 唯一真相 | 读取方式 | 回答的问题 |
|---|---|---|---|
| 活性 | 宿主 `AgentRegistry` | `ctx.agents.list()` / `ctx.agents.get(id)` | 该对话在进程里还有 Agent 吗 |
| 接管 | 本插件 `bindings` | `isBound(agent)` | 本插件已给它装上覆盖了吗 |
| 忙闲 | Agent 自身 | `agent.status` | 它正在处理一轮吗 |

**为什么活性不问 `bindings`。** 注册表在 Agent 进入时写入、离开时删除，且以 sessionId 唯一，
同时承担「存活」与「运行权排他锁」两重语义；自建表只可能与之漂移。`bindings` 的职责收窄为
「记录已安装的覆盖及其撤销手段」，它回答的是接管，不是存亡。

**为什么忙闲不参与判活。** `AgentStatus` 只有 `idle | running` 两值，销毁不是第三个状态——
Agent 从注册表消失后 `ctx.agents.get` 查不到，而对象上的 `status` 仍停在旧值。用 `status` 判活
永远等不到「已销毁」；反之 `running` 也不代表正在调用模型（等待审批/回答的轮次同样是 running）。

**入池条件。** 接管先安装、成功后才标记 `ready`，失败则 dispose 作用域并移出 `bindings`。
因此 `bindings` 恒为存活集合的子集，**「接管成功但注册只装了一半」在结构上不可表达**。安装失败的会话
仍可被查询为「存活、未接管」，配置读写照常，只是覆盖不生效——这是可见的降级，不是静默的半接管。

**接管 ≠ 改写。** 通道是否建立与内容是否被改写是两件事：合并配置为空（不绑能力方案、无任何层、
无 overrides）时，三个定制位都不注册、deny 列表为空、技能不裁剪，装配结果与未接管时一致。
此时「已接管」回答的是「本会话已按当前配置装配」，而不是「已经改写了默认行为」。

**窗口。** 宿主先写注册表、装配完成、再发 `agent/created`，所以存在「存活但尚未接管」的短窗口
（毫秒级）。该窗口被显式暴露为 `active && !bound`，前端以警示样式呈现：它短暂出现是正常的，
**持续出现即故障**。

逐项字段（`overview.agents[].bound`、`session.agents[].bound`、`session.state.bound`）都以存活集合
驱动，所以「已接管但不在运行」在结构上不可表达。聚合数字则不同：宿主先删注册表、再派发
`agent/disposed`，两者之间 `bindings` 尚未减一，直接数它会短暂得到「已接管 > 运行中」。因此
`overview.bound` 取 `liveAgents().filter(isBound).length`。

**补绑。** 事件订阅只覆盖将来创建的 Agent。插件热重载或晚于 Agent 加载时，此前已在运行的会话
不会收到 `agent/created`，要等它下一次生命周期事件（`resume` / `clear` / `compact`）才被接管。
`start()` 因此在订阅完成后对 `liveAgents()` 补绑一次，把这些会话直接接上；补绑传
`consumePending=false`，因为对话前选择属于用户即将新建的会话，不该被既有会话消费。

### 4.1.1 配置冻结与快照

会话的生效配置在「用户发出第一条消息」那一刻定型，此后不再随任何输入变化。这让本插件管理的
提示词段、技能与 MCP 选择在整个生命周期内保持稳定，避免对话中途变更带来的额外系统更新与
缓存重算。冻结范围仅限本插件管理的配置：DSH 每次装配都会重新解析系统提示词，宿主或其他插件
按运行状态产生的段变化会以追加的系统更新进入会话历史，不受本冻结约束；这些追加能否复用已有
前缀缓存取决于模型路由（支持 `in-history` 时保留，写入前导 system 字段的路由可能使整个前缀失效）。

**四个状态各自回答一个问题**，互不推导：

| 状态 | 存储位置 | 回答的问题 |
|---|---|---|
| `active` | 宿主 `AgentRegistry` | 进程里还有这个 Agent 吗 |
| `bound` | 运行时 `bindings` | 本插件给它装上会话级覆盖了吗 |
| `frozen` | 会话层 `frozenAt` | 这个会话已经开过口吗 |
| 快照 | 会话层 `snapshot` | 它定型时生效的完整配置是什么 |

`frozen` 与 `active` / `bound` 都不同维度：会话结束、插件重启、进程重开，冻结状态都保留。

**冻结判定。** `agent/pre-step` 首次携带非空 `messages` 时写入 `frozenAt`。判定放在 `next()` 之前：
即使该消息随后被取消，也已经「开始对话」，之后改配置同样会在新一轮装配中改变本插件负责的段。
`frozenAt` 一旦写入不可撤销，
连 `session.reset` 也要拒绝——否则冻结可被绕过。

历史会话不会再次触发 `agent/pre-step`。接管时用 `freezeIfStarted()` 比对会话事件流里有没有
`user/message`，有则立即冻结，不等下一次发言。

**快照物化与定型时机。** 会话配置在**用户发出第一条消息（冻结）**那一刻定型：冻结时把当时
实时合并的结果物化成完整配置写入 `snapshot`，此后 `effectiveWith()` 只读快照，**不再实时合并**
工作区层与全局层；`planId` 降级为溯源信息。用「多存一份展开结果」换「既有会话永不漂移」：
否则改一次全局方案，所有仍沿用它的会话立即跟着变，造成配置漂移与额外的系统更新/缓存重算。
快照存完整 `EffectiveConfigRecord` 形状，不存与上层的差异——存差异会重新引入依赖。
快照中的 `promptId` 同样定型；启动迁移只补层字段，不改写已物化快照（其值已是旧生效值）。

冻结前（尚未定型）每次装配都按三层实时合并：会话层只贡献 `overrides`，`planId` 为空时继承
工作区/全局方案。这样「先打开会话、后配方案、再发消息」的会话拿到的是发消息时的配置，
而不是打开会话时的旧值。接管建档时也会写一份快照（占位与历史迁移的降级依据），但未冻结的
会话装配不读它。

**方案与覆盖同源。** 覆盖项从「方案来源层」开始累计：会话显式绑定方案时只取会话层覆盖，
不再叠工作区/全局覆盖；继承工作区方案时取工作区+会话覆盖；继承全局方案或没有方案时才从
全局层开始累计。「`/path` 绑定了某方案」只表示该目录的会话默认继承它，不等于该方案/工作区
覆盖会约束这个目录下所有会话。

**快照重算。** 任何一次会话配置变更（`session.set`）都必须同步重算并覆盖快照，写入与重算属于
同一次操作；重算同样走三层实时合并。冻结后不再重算：配置已定型，重算等于改配置。

**项目 MCP 的状态也在冻结范围内。** 项目 `.mcp.json` 的 server 一旦挂到 Agent scope，就会
改变模型可见的工具与 `mcp:<server>` 段，和切换 MCP 名单一样会在会话中途引入系统/工具 schema
变化，可能使前缀缓存从变化点起失效。因此：

- 冻结后 `session.set` / `session.reset` / `mcp.discovery.retry` 返回 `locked`，会话面板控件置灰。
- 冻结时把当前解析出的项目 MCP 状态写回会话层：继承会话保存本会话连接状态；显式方案
  会话保存 `started + connected`。插件重启、会话重新接管时按这份状态恢复连接，不跟随工作区
  后续变化，也不在会话中途新建计划外的连接。
- 未冻结的继承会话：启动只读工作区层；本会话只能覆盖连接（连接/断开）。工作区启动但未连接时
  新会话默认待命，可保存连接；工作区未启动时保存了连接也不会挂载。
- 未冻结的显式方案会话：不继承工作区，项目 MCP 使用一个「启动 + 连接」合并开关；关闭即停止
  并断开。
- **开关是草稿**：勾选/取消只改面板草稿，不写会话层、不启动项目命令；点「保存到本会话」后
  随 `session.set` 一次写入并对账（见 §4.3）。
- 保存工作区层后，继承该层且未冻结的会话按新状态同步；显式选方案的会话不受影响。
- `.mcp.json` 内容变化（hash 变化）使已保存的启动/连接状态整体失效，继承会话断连，需要到
  工作区层重新启动；显式方案会话重新打开合并开关。

**子 agent 不单独建档**，只继承父会话快照，避免留下无人管理的僵尸层文件；父层已冻结时连同
快照与冻结标记一起复制，保证子会话与父会话拿到同一份配置。

**启动迁移。** 旧版会话层只有 `planId`，是活引用。插件启动时先把它们物化成快照，再执行补绑——
顺序不能反：补绑会读会话层，没快照的层会按当时的上层配置补齐，可能已不是会话当年的值。
迁移补写的快照对未冻结会话只作占位（装配仍实时合并），冻结时会被重算；对已冻结会话则是
其定型配置，不再变化。

迁移幂等（已有 `snapshot` 或 `frozenAt` 即跳过），并保留原 `updatedAt`：迁移不是用户行为，
不该把「配置更新于」刷成启动时刻，否则列表按时间排序会被一次性打平。引用的方案已被删除时，
按空配置建档而不抛错，保留会话记录。

### 4.2 与官方 Agent 预设的分层

官方 Agent 预设（`@deepseek-ai/dsh-agent-preset`）是一组子插件行，注册在 **preset scope**：
新会话创建时绑定，空白会话可切换，开聊后锁定；它决定会话**有没有**某类能力（工具、技能目录、
persona 等），可以整体增减。本插件注册在 **agent scope**，只做会话级减法与提示词叠加，不装载插件、
不新增工具/技能/MCP。两者可以同时使用，边界如下：

- **技能**：本插件 mask provider 的 `list()` 用 `ctx.skills.snapshot({ cwd, scope: scopeParentOf(agent) })`
  读父 scope（global + 预设层），并在 agent 层返回同名 mask 候选；按 registry 的「最具体层同名覆盖」
  规则，它能覆盖 global 与预设层的同名技能。因此预设 `customSkillDirs`（如 `dsh-doc`）、`~/.dsh/skills`
  与内置 `bundled` 技能都能在面板列出并按会话开关。无存活会话时（配置页）按默认预设的 scope 读取；
  解析根默认 `$DSH_HOME`，避免把 `dsh web` 的启动目录当项目根。方案编辑器不提供解析目录输入；
  项目级来源在工作区层的结构化面板按该层 cwd 预览（§4.4）。
- **提示词**：三个位置独立配置、可同时生效：keep=不注册同名段（官方 persona 原值生效）；
  remove=注册同名空段（去掉宿主 `complete` 标记、产生撤回写入）；custom/填=注册同名段带该位置
  正文（官方 `dsh-persona` 的 `text: config.prefix` 范式）。切回 keep 时 dispose 注册，宿主原值
  由退役机制自动恢复，不改写历史。
- **MCP**：只过滤当前 profile/preset 已注册的 server/工具/instructions；不能新增 MCP 连接，
  也不能把 preset 未挂载的 `dsh-mcp-client` 行动态加入会话。
- **切换**：官方预设切换只允许空白会话，走 scope 父链 `rebind`，不重建 Agent；本插件的 agent scope
  绑定仍有效，切换时官方发出的 `tools/change` 会触发本插件重算 MCP 工具限制。

插件在 `agent/created`（serial，payload `{ agent }`）时为每个 agent 建立运行时。该事件是**通知**而非
**授权**：它只保证「此刻可安全装配」，不承担存亡判定。装配成功后才把 binding 标记为 `ready`
（见 §4.1）；需要判断「还活着吗」的路径一律走 `ctx.agents`，不读 `bindings`。

1. **mint scope**：`createScope(ctx, agent)`（`@deepseek-ai/dsh-scope`），用**插件自己的 ctx** 作 minter，
   这样 `scope.ctx.systemPrompt` / `.skills` / `.tools` / `.workingDirectory` 均可解析；
   与 agent-loop 用同一 agent key 不冲突（layer 由 `scopeOf(ctx)` 决定，二者落到同一 agent 层）。
2. **提示词段**：`scope.ctx.systemPrompt.section({ name: 'prompt-scope:profile', order: 3050,
   text: () => 当前渲染文本 })`。3050 位于一方 `TOOL_COMPUTER_USE`(3000) 与 `MCP_SERVERS`(3100)
   之间，不与一方编号撞号。文本实时读取会话状态，改名/停用即时生效（注册/撤销都 emit
   `system-prompt/change`）。三处位置统一用 `syncSection()`：`renderSegments()` 按 placement 渲染
   每处文本，undefined=不注册（keep/不填），remove=同名空串段（撤回），custom/填=同名段带该位置
   正文。0/10200 用宿主 persona 同名段覆盖，3050 用本插件自有段；同名覆盖去掉宿主 complete 标记。
3. **技能**：`scope.ctx.skills.registerProvider()` 返回的 provider 负责两件事：
   - **mask**：`list()` 调用 `skills.snapshot({ cwd, scope: scopeParentOf(agent) })` 读父 scope
     （global + 预设层）取宿主候选，对被禁用技能返回同名 candidate 但 `invocation` 置 false，
     其余不返回；
   - **补充发现**：`src/runtime/openai-skills.ts` 扫描 cwd 向上到仓库根每层的 `.agents/skills`、
     配置的 `extraSkillRoots` 与技能安装目录（`<dataDir>/skills`，见 §4.6），把宿主未发现的技能作为候选返回
     （source=`openai-project` / `openai-custom` / `skill-market`，rank 分别为 150 / 400 / 450），`get()` 读取 SKILL.md 正文。
     被禁用的补充技能同样返回 invocation=false 的 mask 版本；与宿主同名时以宿主为准。
   效果：`dsh-tool-skill` 的目录、`skill` 工具、`/` 菜单三处同时过滤/呈现（都以 invocation 为准）。
   provider 在 `list()` 内实时读会话状态，配置变更会在下一次装配生效；目录扫描有 2s 缓存。
   会话冻结后 `session.set` 一律拒绝，因此运行中的会话实际不会发生配置变更（§4.1.1）。
   `session.set` / `session.reset` / `data.purge` 写完层后还会发出 `agent-preset/selected`
   （`src/runtime/notify.ts`）：Web Client 的 `ui-skill` 按会话缓存 `skills/list` 结果，只监听该事件、
   `plugin-manager/changed` 与 `connection/reset` 三个失效信号；不发通知时 `/` 菜单会保留旧名单
   直到刷新页面。
4. **MCP 过滤**：在 scope ctx 注册 `system-prompt/assemble` waterfall 监听：
   - sections：禁用 server 的 `mcp:<server>` / `mcp:<server>:tools` 段置空（保留名字以产生撤回写入）；
   - tools：`tools.restrict({ deny })` 隐藏 public 名前缀为 `mcp__<server>__` 的工具
     （server 级关闭或工具级未勾选；server 新工具默认不勾选 → 隐藏）；
   persona/profile 段不由 waterfall 干预（文本由同名 section 直接提供，置空会误伤 custom 正文）。
   兜底：`scope.ctx.tools.guard()` 对禁用 MCP 工具的调用返回拒绝原因（防幻觉调用）。
   deny 名单与目录都按 agent 的**父 scope**（global + 预设层）视图计算，不传 `tools.getAll(agent)`
   ——agent 对象正是本插件注册的 agent scope key，传它会把插件自己的 restrict 读回来，导致被禁工具
   从目录消失、恢复启用时算不出要撤销的限制。restrict 的注册/移除会同步触发 `tools/change`，
   `refresh()` 用重入防护避免嵌套刷新，并先更新签名再移除旧限制。
   **插件工具**（非 `mcp__` 前缀）走同一条 deny 通道，但判定读独立的 `pluginTools` 子域：
   会话级启停、`disabledTools` 与全局排除（`settings.json` 的 `disabledPluginToolSources`）
   都折算成工具名写进 `tools.restrict({ deny })`，
   `tools.guard()` 兜底拒绝；deny 名单对 agent 自有 scope 的注册不做限制性校验（restrict 只接受
   全局可限制的名字），PTC 根保留的 `run_code` 不写进 restrict（宿主拒绝），两者都由 guard 兜底。
5. **预览（保存前预演）**：预览展示「保存后会是什么样」，不是保存后的复核。会话抽屉把当前
   草稿（能力方案 + 三层覆盖算出的会话覆盖 + 独立选择的人设档案 `draftPromptId`）随
   `preview.prompt` 一起提交，Host 用
   `SessionRuntime.withDraftConfig()` 在装配期把 `effective()` 临时指向草稿配置：段文本、
   `system-prompt/assemble` waterfall（MCP 段置空）、技能 mask、工具 restrict 全部按草稿生效；
   装配结束（含异常）立即恢复，不写会话层、不污染真实会话，并发预览用栈保护。返回 sections
   （name/order/source/text/chars/tokens）+ 渲染全文。界面文案统一为「预览提示词」，旧称
   「最终提示词预览」已废弃。
  草稿重算与保存共用同一条合并规则：**未冻结**时按三层实时合并（会话层 `planId` 为空时继承
   工作区/全局方案），**冻结后**草稿一律忽略、直接展示真实装配（配置已定型，没有「保存后」可言）。
   会话面板只在有未保存改动时才传草稿；没有改动时直接预览真实装配。
   **项目 MCP 的草稿开关也参与预览**：`preview.prompt` 的 `projectMcp` 传草稿里打开的 server
   名（省略＝不是草稿预览；空数组＝全部关闭）。Host 用 `ProjectMcpRuntime.withPreviewServers()`
   在**以本会话为父的派生作用域**里临时挂载这些 server（`mcp:<server>` 段进装配，工具不进本会话），
   装配结束立即断开、不写任何层；草稿关掉、但当前已挂载的 server 不真的断开，只从结果里排除它的
   `mcp:<server>` / `:tools` 段（共享资源段同步去掉该 server）。返回的 `note` 说明临时连接了哪些、
   哪些连不上、哪些保存后会断开——临时连接会执行项目声明的命令，必须在预览里写明。
   `order` 取装配结果的真实段顺序值；宿主未回传该字段（DSH ≤ 0.2.2 的 `AssembledSection`
   没有 `order`）时省略、界面显示「—」，**不得退回数组下标**——下标是「第几段」，
   与段顺序值是两回事，混用会让同一段在档案预演（0/3050/10200）与真实装配预览里显示不同的数。
   预览是此刻的真实装配快照：宿主或其他插件按运行状态动态生成的段（如 `plugin:ego-browser:rules`
   在首次调用 `ego_*` 前为空串）不随本插件的会话配置固化，这些变化由 DSH 以追加的系统更新写入
   会话历史；预览不臆造其未来内容；`source` 把
   `plugin:<插件>:<段>` 归属为 `plugin:<插件>`，界面把当前为空的段标注为「当前为空」，会话预览
   固定提示「配置固化不冻结运行时动态段」这一差异。
   该预览**只含 system 段**：指令文件是 `agent-instructions` 的 durable user 消息，在 DSH 里与
   系统提示词是两个独立对象（会话 JSONL 里是两条事件），因此由独立的
   「预览指令」（`preview.instructions` → `SessionRuntime.previewInstructions()`）展示：
   **按当前配置推算**将下发的消息（宿主一条、本插件追加目录一条）、各自的 `<system-reminder>`
   原文与文件清单——与「预览提示词」同样是保存前预演，不等会话先发一轮请求。
6. **生命周期**：scope 与 `agent/disposed` 绑定；插件卸载时全部 dispose（`ctx.effect` 兜底）。
   会话状态缓存上限 200（LRU），数据以文件为准。
7. **接管判定**：`isBound(agent)` = 该 Agent 在 `bindings` 中且 `ready`。所有「本插件是否已生效」
   的对外回答都来自它；所有「该会话是否在运行」的对外回答都来自 `ctx.agents`。两者不互相顶替
   （§4.1）。
8. **派生会话继承**（DSH spawn / fork / team 子会话、side、rewind 与顶层普通 fork）：派生会话是
   新的 Session，session 层按 id 隔离。`agent/created` 时若 header 带有可继承来源
   （`origin` 为 `subagent` / `side` / `rewind`，或 `isSeeded` 且有 `parentSession`），或普通 fork
   的来源已由包装 `sessionData.create` 从 `options.parentSource` 捕获，且子会话尚无自己的 session
   层，则把直接父会话的 session 层（`planId` + `overrides` + `derived`）复制为子会话层；`cwd`
   记录子会话自己的目录。header 同时带来源与 `isSeeded` 时以 header 为准；仅有历史
   `parentSession` 而无派生标记的普通会话不视为继承来源。父会话若也是派生会话，创建时已复制过
   自己的父层，因此整条链自然传递；子会话之后再 `session.set` 会写自己的层并独立，不再跟随父会话。
   复制必须在 `install()` 之前完成，使首次 `refresh()` 计算 MCP 工具 restrict 时读取到继承后的
   `effective`。`session.prepare` 的 pending 记录只在顶层会话创建时消费，避免同 cwd 的子 agent
   误领用户为新建对话准备的选择。

补充发现（OpenAI Agent Skills 约定）：cwd 向上到仓库根每层的 `.agents/skills` 与配置的
`extraSkillRoots`；每个技能为 `<name>/SKILL.md` 或平铺 `<name>.md`，frontmatter 需
`name` + `description`。DSH 已覆盖的根（`~/.agents/skills`、`$DSH_HOME/skills`、预设
`customSkillDirs`、`bundled`）不重复扫描，通过父 scope 读取。

MCP server 发现：从装配 sections `mcp:<server>` ∪ 当前工具名 `mcp__<server>__<tool>` 推断 server
集合；工具原始名取 public 名的后缀。若 profile 未配置任何 MCP server，面板显示空并给出说明。

技能目录：`ctx.skills.snapshot({ cwd, scope: scopeParentOf(agent) })` 返回
name/description/source/provider/path（父 scope 覆盖 global + 预设层，且不含本插件的 mask provider）。

技能来源的完整 rank 档位与裁决顺序见 `docs/development-guide.md` §3.2；本节只描述本插件读取方式。

### 4.3 项目 `.mcp.json` 的会话级发现与挂载

DSH 的 MCP 连接由 `@deepseek-ai/dsh-mcp-client` 提供：每个插件实例连接一个 server，工具以
`mcp__<serverName>__<raw>` 注册在所属 Cordis scope。ACP 路径的 `mountAcpMcpServers()` 在
Agent scope（`agentCtx.plugin(McpClient, config)`）上挂载，因此本插件复用同一条受支持路径，
不改 DSH 本体、不改全局安装包。

**数据契约**：

- `settings.json` 只保留 `projectMcp: { enabled }`：发现总开关，默认 false。旧文件的
  `trusted` 字段读取时直接忽略，不再迁移。
- 启动与连接状态存在作用域层的 `overrides.projectMcp`：
  `{ root, fileHash, started: string[], connected: string[] }`。
  - 工作区层：`started` 是启动名单，`connected` 是继承会话的默认连接名单；
  - 继承会话的会话层：只写 `connected` 作为本会话覆盖，`started` 留空并从工作区只读继承；
  - 显式方案会话的会话层：`started` 与 `connected` 是合并开关的两面。
  会话层的这份状态只在 `session.set` 保存时写入；运行时从不自行写层。
  `root + fileHash` 绑定保存时的项目文件；文件内容变化后整份状态失效。
- 发现结果只存在于运行时（文件、hash、解析项、连接状态），不写数据目录。
- `.mcp.json` 只读 `mcpServers` 对象：stdio（`command`/`args`/`env`/`cwd`）与
  streamable-http（`url`/静态 `headers`）。`sse`、OAuth、`${...}` 变量/凭据展开标记为不支持；
  名称必须匹配 mcp-client 的 `[A-Za-z0-9_-]{1,32}`。

**运行时**：

- 从会话 cwd 向上找最近的 `.mcp.json`，遇到 `.git` 或文件系统根停止；文件超过 256KB 跳过。
- **启动只登记配置，不执行命令。** 工作区层保存 `started` 后，继承会话看到 server 进入待命；
  `connected` 只作为这些会话的默认连接意图。真正执行 `.mcp.json` 命令发生在连接时。
- 接管（`agent/created` / 启动补绑）时按层状态同步：
  - 继承会话：`started` 取工作区层且只读；`connected` 优先取会话覆盖，没有覆盖时取工作区默认；
  - 显式方案会话：取会话层的 `started`/`connected` 合并状态；
  - 未冻结会话在保存工作区层/会话层后重新对账，断开已不在期望集合里的挂载，补上新增项；
  - 冻结会话不重新对账，按冻结时写回的会话层状态 `restore`。
  首轮 `agent/pre-step` 等待同步完成（15s 超时放行，失败记录并在面板展示）。
- 启动/连接状态是会话层配置，只随 `session.set` 的 `overrides.projectMcp` 写入：继承会话保存
  `connected` 覆盖（`started` 留空），显式方案会话保存 `started + connected`。保存后按已保存
  状态对账——挂载「应连未连」的项、卸载「不该再连」的项——并等对账结束再返回；同一会话的
  对账任务串行执行，后一次保存不会被进行中的对账丢弃。`mcp.discovery.connect` /
  `mcp.discovery.disconnect` 已删除。
- `mcp.discovery.retry`：对「已保存状态要求连接、但上次挂载失败」的 server 清掉失败记录后
  重新对账；不写任何层。冻结会话返回 `locked`。
- 挂载点是 `agent.ctx`（Agent scope），随 Agent 销毁自动卸载；对账卸载时显式 dispose，
  会话回收与插件卸载清理内存表。
- 与宿主已注册的同名 server（工具视图里已有 `mcp__<name>__*`）标记 conflict 并跳过，避免近层
  遮蔽后无法判断工具来源。子代理在接管时复制父会话已挂载的项目 server：DSH 的 Agent scope
  由 `createScope(loopCtx, agent)` 创建，父子是兄弟而非父子链，不重放则子代理看不到父会话的
  运行时挂载；只复制已连接项，不重新发现、不改变层状态。
- **项目 server 的可用性判定与宿主 MCP 分离**：启动看作用域层 `overrides.projectMcp`；
  已挂载的项目 server 不再被能力方案的 `mcp` 名单或会话宿主名单二次过滤。运行时按
  「已挂载的项目 server」集合分流装配段、`tools.restrict`/`guard` 与 `catalog.mcp`。

**安全边界**（对应 FR-13 的验收口径）：

- 默认关；开关只表示「允许发现」，发现本身不执行任何命令。
- 启动和连接都是显式动作，不存在「自动连接」这一层概念：工作区层决定启动与默认连接，
  继承会话只决定本会话是否连接；显式方案会话用一个合并开关。会话面板的开关在保存前只是
  草稿，保存后才启动、连接或断开。
- 连接才执行项目声明的本地命令；启动不执行命令。会话冻结后不再接受连接/断开（见 §4.1.1）。
- 文件内容变化（hash 变化）使旧的启动/连接状态立即失效，需要重新启动；不会静默沿用旧授权。
- 不静默执行项目里的本地命令；OAuth 与凭据引用不在本功能范围内，遇到即标记不支持并提示改用官方
  连接器。

**两个状态的边界**（界面术语同此）：

| 动作 | 作用域 | 生效时机 | 含义 |
|---|---|---|---|
| 启动 | 工作区层 | 保存本层后 | 让项目 server 待命；继承会话可以连接。不执行命令 |
| 连接 | 继承会话=本会话；显式方案=合并开关 | 保存本会话后 | 在已启动的前提下挂载 mcp-client；此时才执行项目命令。冻结后只读 |

**op**：`mcp.discovery`（只读视图，支持 `cwd` 供工作区层预演，只列发现结果不连接）、
`mcp.discovery.retry`（不改配置的重试）。`mcp.discovery` 带 `planId` 时按面板里尚未保存的
方案预览状态（不写层），供切换方案时重算开关基线。会话层的启动/连接随 `session.set` 的
`overrides.projectMcp` 保存，工作区层的启动/默认连接随 `layer.set` 保存；管理页发现开关走
`settings.save({ projectMcp: { enabled } })`。`forget` / `trust` / `untrust` 已删除。
`preview.prompt`（草稿预览）额外接受 `projectMcp`：临时连接草稿里打开、当前未挂载的项目
server，让它们的 MCP 段出现在预览里；只用于装配，不写层、不进本会话的工具视图。

**客户端**：

- 管理页「MCP」只有发现开关与说明，不再有自动连接项目列表。
- 工作区层「项目 .mcp.json」区每个 server 两个勾选：「启动」和「连接」。连接依赖启动；
  启动未勾时连接禁用。两者都保存在本层 `overrides.projectMcp`，保存本层后生效。文件 hash
  变化后面板提示「需要重新启动」。unsupported 与同名冲突项只读。
- 继承会话的「项目 .mcp.json」区：启动状态只读展示（已启动/未启动），只提供本会话「连接」
  勾选；未启动时连接禁用并说明「工作区没有启动」。断开只改本会话覆盖，不反向修改工作区。
  勾选只改草稿，点「保存到本会话」才写入会话层并对账。
- 显式方案会话：每个 server 只有「启动并连接」一个勾选；同样是保存后才启动并连接 / 停止并断开。
  切换能力方案时丢弃未保存的开关，并按目标方案重算基线（Host 预览到货后重建草稿）。
- 会话冻结后所有控件置灰并解释原因；状态徽章显示待命/已连接/失败/不支持/冲突与工具数。

### 4.4 无 Agent 的层预演（工作区层 / 全局层）

工作区层与全局层没有 Agent，不能借用真实装配；「作用域」页的预览是**投射预演**，不是「保存后
效果」。它只回答「该层保存后，这个目录/全局的新会话会拿到什么」，不注册 scope、不写会话层。

- **目录读取按 cwd**：`catalog.skills(cwd)` 已支持；`catalog.agents(cwd)` 用宿主
  `discoverBaselineInstructionFiles({ cwd })` 解析指令链（与真实注入同一来源）；`catalog.mcp(cwd)`
  与 `mcp.discovery(cwd)` 列已注册 server 与项目 `.mcp.json` 的发现结果（只读：不连接、不改变启动/连接状态）。
  工作区层用该层 `cwd`；全局层没有 cwd，只列与目录无关的来源（全局/用户级/内置/预设）。
- **选择结果按层合并**：用与运行时相同的 `mergeEffective()` 规则算「该层生效后」的选择结果
  （工作区层合并 global，全局层只合并自己；session 层不参与），不注册任何 scope。
  目标层还没有层文件（新建草稿）时按空层参与合并，返回 `unsaved: true`；`draft` 参数可叠加
  未保存的块覆盖（`draftPromptId` 叠加未保存的人设档案），供编辑中的预演使用。
- **提示词预演**：按合并后的层 `promptId` 渲染人设三位置（0 / 3050 / 10200），`cwd` 变量用该层
  cwd（全局层用占位）；返回 `mode: 'layer'`，`note` 固定说明「只含本插件贡献的段；宿主装配
  （技能目录、MCP 段等）不在此预览」。不得使用「真实装配」「保存后效果」措辞。
- **影响范围**：工作区层页面从 `layer.list` 统计该 `cwd` 下会话层的 `frozenAt`：未冻结 N 个
  「保存后将受影响」，已冻结 M 个「已定型，不受影响」。计数只是提示，不是写入校验。
- **不做的事**：不预演冻结快照（快照属于会话层数据）、不触发 `skills/change`、不写 `session-*`。

### 4.5 指令文件的注入与排除

DSH 只读它自己的指令根（见 `docs/development-guide.md` §3.1），本插件在其上做两类动作：
**会话级减法**（按文件或来源禁用）与**追加目录注入**（`extraAgentsRoots`）。两者都在
`agent/pre-step` 的 `enter` 决策上处理，且共用同一套发现与去重。

- **发现**：宿主基线来自 `discoverBaselineInstructionFiles`（用户级 + 项目链）；本插件补充目录
  读取各目录顶层 `AGENTS.md` / `CLAUDE.md`（不递归），已出现在宿主清单里的路径跳过。单文件上限
  1 MiB、整帧上限 65536 字节，超限内容省略并写明。读取序号与来源标签见 `instruction-roots.ts`。
- **减法**：会话层 `agentsMd.disabled` 按 `Instructions from: <displayPath>` 前缀把对应段从消息里
  切掉；全局 `disabledInstructionSources` 按来源标签排除（`session-nested` 兜底不在基线清单里的
  会话内动态补读）。全局排除优先于会话/层的逐份勾选。切分是**有损**操作：若某文件正文恰好包含
  同前缀行会被误判段界，这是已知限制。**不改 `source` 字段**，保住宿主 baseline 对账。
- **注入**：追加目录中当前启用且非重复的文件，按「已下发集合」规划分段：首次
  `Instructions from:`、内容变化 `Updated instructions from:`、删除或禁用 `Instructions removed:`；
  拼成一条 `<system-reminder>` 包裹的 durable user 消息，紧跟在宿主那条指令消息之后（没有则追加
  到本步消息末尾）。`source.kind = 'agent-instructions'`，`changes` 记录每个分段的 action/path/scope。
  已下发集合从 Session 事件流的 `user/message` 重放（`instructionHistory`）；宿主不提供历史读取时
  退化为「每个会话注入一次」（运行时内存记录）。
- **去重**：`markInstructionDuplicates()` 按解析软链后的真实路径与 trim 内容判定，靠前者赢；
  面板清单、勾选联动与实际注入共用同一判定，合并组只显示**实际下发的那一份**（首领），其余标
  「不单独下发」。被禁用或读不到正文的文件不参与「谁赢」判定，避免禁用首领后整组丢失。
- **预览**：`preview.instructions` 按当前配置推算将下发的两条消息（宿主一条、本插件一条），
  给出 `<system-reminder>` 原文、文件清单与 token 估算；不等会话先发一轮请求。
- **不做的事**：不改写宿主已注入的历史消息、不回溯删除会话级禁用前已下发的内容、不替换宿主扫描根。

### 4.6 Skills 市场（多来源发现与安装）

Skills 市场把「外部技能来源」与「本插件补充发现」解耦：只把用户选中的技能文件安装到插件自管目录，
再由已有的补充发现机制纳入技能目录与会话开关，不注册、不卸载宿主 skill provider。

**来源**（`src/skill-market-source.ts`）：

- `skills-sh`：兼容 skills.sh HTTP API 的市场基础 URL。目录来自 `/api/skills/all-time/<page>`（榜单）
  或 `/api/search?q=<query>&limit=200`（搜索，查询至少 2 个字符，一次取最多 200 条后本地分页）；安装走
  `/api/download/<owner>/<repo>/<skillId>`（返回 `{ files: [{ path, contents }], hash? }`）。
  同一来源类型也承载内置远程市场 `skills.sh`、`SkillsMP`（`https://skillsmp.com`）与
  `Tessl Registry`（`https://tessl.io`）：平台由地址识别（`src/skill-market-platform.ts`），
  `settings.get` 与市场 op 始终合并这三个默认来源，来源卡片标记「默认」且不可编辑/移除。
  SkillsMP 搜索 `/api/v1/skills/search`（关键词必填）；Tessl 搜索
  `https://api.tessl.io/experimental/search`（可留空）。两者条目 id 为 GitHub 技能目录 URL，
  详情/预览/安装通过 GitHub Contents API 列出并读取该目录文件，避免拉取超大仓库树。
- `github`：公开 GitHub 仓库，`location` 规范化为 `owner/repo`，`ref`/`path` 可由 URL 的
  `/tree/<ref>/<path>` 或字段提供。目录通过 GitHub 仓库树（`git/trees/<ref>?recursive=1`）找
  `SKILL.md`，逐条经 `raw.githubusercontent.com` 读取 frontmatter；每个来源缓存 5 分钟，刷新绕过缓存。
  树被截断（`truncated: true`）时返回可读错误，要求用 `path` 收窄范围。
- `local`：本机绝对路径目录；递归发现 `<任意子目录>/SKILL.md`（最大深度 5、最多 500 项，跳过隐藏项、
  `node_modules` 与符号链接）与顶层平铺 `<name>.md`。目录不存在时目录查询返回可读错误。
- 规范化与校验拒绝非 http(s) 市场地址、带凭据/片段/查询的市场地址、非 github.com 仓库、非法 ref
  与越界子目录；本地库不强求保存时存在，目录页会展示可读错误。重复来源按 id 去重，最多 32 个。

**目录与安装**（`src/runtime/skill-market.ts`，`SkillMarketService`）：

- 目录条目统一为 `{ id, name, description, origin?, installs?, version?, path?, installed? }`；条目 id
  在来源内稳定（本地为相对路径 / `.`，GitHub 为技能目录路径，skills.sh 为市场条目 id），
  `installed` 由已安装技能名或同来源 + 条目 id 的记录标记。
- 分页：目录查询接受 1 起的 `page` 与 `pageSize`（1..200，默认 1/10），返回 `items`、`total`、
  `page`、`pageSize`、`hasMore`。本地与 GitHub 先过滤再切片；skills.sh 榜单把请求页换算成 0 起的
  远端 200 条页并按需拉取（跨页时拼接），远端页按 `base + page` 缓存 5 分钟；搜索在本地对最多 200 条结果分页。
- 安装：读取条目对应文件 → 解析根 `SKILL.md` 的 `name` / `description`（缺一即拒绝）→ 写入
  `<数据目录>/skills/` 下的临时目录 → 若目标存在且未 `overwrite` 返回 `conflict` → 原子替换目标目录
  → 更新 `skill-installs.json`；记录写入失败时回滚目录。安装/卸载经进程内队列串行执行，避免安装
  记录并发读改写丢失。
- 卸载：校验 kebab-case 技能名并确认目标位于安装目录内，删除技能目录（或同名平铺文件）并移除记录；
  本地库与远端来源不受影响。
- 安全：远端文件路径拒绝绝对路径、`..`、反斜杠与 NUL；单技能最多 400 个文件、单文件 2 MiB、总计
  16 MiB；目录响应最大 8 MiB、下载响应最大 24 MiB，单次请求 20 秒超时。GitHub 文件按字节下载，
  不做文本转码。只写文件，不执行技能内脚本。

**技能发现与生效**：

- `src/runtime/openai-skills.ts` 的 `resolveSkillRoots` 新增 `installedRoot`，以来源 `skill-market`
  （rank 450，介于 `openai-custom` 400 与 `user-agents` 500 之间）加入补充发现；`SessionRuntime.customSkills`
  传入 `<dataDir>/skills`。
- `host-roots.ts` 的来源表新增 `skill-market` 行（`<插件数据目录>/skills`），参与「技能来源」页展示与
  按来源排除；`disabledSkillSources` 含 `skill-market` 时安装技能与其他补充来源一样被隐藏。
- `market.install` / `market.uninstall` 成功后调用 `resetSkillCache()` 与
  `runtime.refreshAllSkillCatalogs()`（清扫描缓存、重算活跃会话 provider、发出客户端技能目录失效通知）；
  安装记录与目录不对账（手工删除目录后记录保留但不影响列表）。

## 5. HTTP API

机制：`ctx.connection.fetch.register({ path: '/api/prompt-scope', methods: ['POST'], requestBody: 'buffered',
fetch })`。门禁由共享 `/api` 通道承担（Host/Origin + 浏览器 cookie + owner principal）。
统一请求 `{ op: string, args?: object }`，响应 `{ ok: true, ... }` / `{ ok: false, code, error }`；
HTTP 200 承载业务错误，400=非法请求，500=内部错误。所有 op 入参校验：未知字段拒绝、字符串长度上限、
数组长度上限。`config.locked=true` 时写 op 返回 `ok:false, code:'locked'`。

错误码语义固定：`not-found` = 对象不存在；`not-active` = 会话没有存活的 Agent；`not-bound` = 会话
存活但本插件尚未接管（真实装配不可用）；`not-active` 与 `not-bound` 不互相顶替，前者是「不在跑」，
后者是「在跑但没挂上」。

| 类别 | op | 参数 | 返回 |
|---|---|---|---|
| 探针 | `ping` | — | plugin/version/dataDir/locked/ops/agents（存活会话 id，供诊断） |
| 状态 | `overview` | — | `{ dataDir, locked, promptMode, agents, bound, layers, orphaned, reconcile }`：`agents` 取自宿主注册表（活性，含 cwd）；`bound` 为其中已接管数量，与存活集合求交后计数；`layers` 中找不到对应会话的会话层带 `orphaned:true`，其 id 同时列在 `orphaned`；`reconcile` 为 `ok`/`unknown`（`unknown` 表示本次读不到会话清单，未做孤儿判定） |
| 提示词 | `prompt.list` | `{ includeDeleted? }` | `{ items: PromptProfile[] }` |
| | `prompt.get` | `{ id }` | `{ item }` |
| | `prompt.create` | `{ name, description?, placement, tags? }` | `{ item }` |
| | `prompt.update` | `{ id, patch }` | `{ item }` |
| | `prompt.duplicate` | `{ id }` | `{ item }` |
| | `prompt.delete` | `{ id }` | `{ item }`（入回收站） |
| 预览 | `preview.prompt` | `{ sessionId? }` / `{ promptId, cwd?, append? }` / `{ sessionId, planId?, draftPromptId?, draft?, projectMcp?, promptId?, append? }` / `{ scope: 'workspace'\|'global', key?, cwd?, draftPromptId?, draft? }` | `{ mode: 'session'\|'prompt-only'\|'layer', sections, rendered, chars, tokens, effective, note?, unsaved? }`：会话模式为真实装配（要求该会话**已被接管**：真实装配必须包含本插件贡献，未接管时返回 `not-bound`，不用「未运行」混淆）；prompt-only 为档案预演；session+promptId/append 为编辑预演（替换本插件段文本）；**session+planId/draftPromptId/draft 为保存前草稿预演**（`withDraftConfig()` 临时按草稿装配，不写会话层；`draft` 为保存后会提交的整份会话覆盖，空 `planId` 表示不绑定，`draftPromptId` 是独立选择的人设档案，`null`＝跟随上层）；**草稿预览的 `projectMcp`** 是草稿里打开的项目 server 名（省略＝不是草稿预览，空数组＝全部关闭）：Host 在派生作用域里临时连接它们、装配后断开（不写层、工具不进本会话），草稿关掉的已挂载项从结果里排除，`note` 说明这些临时动作；**`scope` 模式为无 Agent 的层预演**（按该层已保存配置投射，只含本插件贡献的段，`note` 说明口径；workspace 可只给 `cwd` 由 Host 推导 key；层不存在时按空层合并并返回 `unsaved: true`，`draft` 叠加未保存的块覆盖，`draftPromptId` 叠加未保存的人设档案；不写会话层、不注册 scope） |
| 指令预览 | `preview.instructions` | `{ sessionId?, cwd?, disabled? }` | `{ messages: [{ label: 'host'\|'plugin', sections, text, chars, tokens }], files: [{ displayPath, chars, tokens }], chars, tokens }`：**按当前配置推算**将下发的指令消息（不用先发一轮请求）；`disabled` 传草稿勾选，缺省用会话生效配置；无 `sessionId` 时按 `cwd` 解析（全局层用中性根 `$DSH_HOME`），供层预演。与 `preview.prompt` 分开，不混 system 段 |
| 能力方案 | `plan.list` / `plan.get` | `{}` / `{id}` | `{ items }` / `{ item }` |
| | `plan.save` | `{ id?, name, description?, tags?, skills, mcp, pluginTools }` | `{ item }`（无 id=新建；`mcp`/`pluginTools` 含 mode，未提供按全部启用；旧客户端携带的 `promptId` 被忽略并写 `null`） |
| | `plan.delete` / `plan.duplicate` | `{ id }` | `{ item }` |
| 作用域 | `layer.list` | — | `{ items: ScopeLayer[] }` |
| | `layer.set` | `{ scope, key, planId, promptId?, overrides?, cwd? }` | `{ item }`：`scope` 只接受 `global` / `workspace`；传入 `session` 一律拒绝，会话层由运行时建档。`promptId` 直接绑定本层人设档案（`null`/省略＝不指定、跟随上层；引用不存在的人设档案返回 `not-found`）；`overrides` 的块可整对象替换，未提供的字段不写（跟随上层）；**`overrides.promptAppend` 只在会话层允许，global/workspace 带该字段返回 `bad-request`** |
| | `layer.clear` | `{ scope, key }` | `{ ok }`：同样拒绝 `session` |
| 会话 | `session.state` | `{ sessionId }` | `{ active, bound, frozen, layers, effective?, prompt?, cwd? }`：`active`=宿主存活，`bound`=本插件已接管，`frozen`=配置已定型。`frozen` 与活性无关，会话结束后仍为 `true`。不活 → `active:false, bound:false` 且仅 `layers`；存活未接管 → 给出 `effective` 但覆盖尚未生效 |
| | `session.set` | `{ sessionId, planId?, promptId?, overrides? }` | `{ layer, effective? }`：写会话层并同步重算快照。`promptId` 是会话独立选择的人设档案（`null`/省略＝跟随上层）；`overrides.projectMcp` 随会话配置一起写入，保存后按已保存状态对账项目 MCP 的挂载/卸载并等对账结束。**冻结后返回 `locked`**；已接管时刷新并返回 `effective`，未接管时只落盘、等接管时生效 |
| | `session.reset` | `{ sessionId }` | `{ ok }`：删除 session 层。**冻结后返回 `locked`**——允许重置等于允许绕过冻结；未冻结时本会话随之为工作区层 > 全局层 > 初始状态（全部技能与 MCP 启用、不追加提示词）。 |
| | `session.prune` | `{ sessionIds: string[] }` | `{ cleaned, skipped }`：清理已删除会话留下的会话层，**软删除进回收站**。Host 先强制重算会话清单，无主才删；`running`/`exists`/`missing` 进 `skipped`。不受冻结限制（冻结保护的是活跃会话已定型的配置），受 `locked` 限制；清单不可用时返回 `unavailable`。 |
| | `session.agents` | — | `{ items: { sessionId, cwd, planId, bound }[] }`：列表来自宿主注册表，`bound` 标注接管 |
| | `session.prepare` | `{ cwd, planId?, promptId?, overrides? }` | `{ item: PendingSelection }`（新建会话前选择能力方案与人设档案，agent 创建时按 cwd 消费一次） |
| | `session.pending` | — | `{ items: PendingSelection[] }` |
| 设置 | `settings.get` | — | `{ deployment, settings, effective, builtinRoots, knownSources }`：部署配置、用户设置、生效值、内置根与来源候选 |
| | `settings.save` | `{ skillRoots?, agentsRoots?, disabledSkillSources?, disabledInstructionSources?, disabledPluginToolSources?, projectMcp?, skillMarkets? }` | `{ settings, effective }`：按字段部分更新；校验绝对路径/存在的目录/来源标签/市场来源后写入 `settings.json`，并热失效技能目录。`projectMcp` 只接受 `{ enabled }`，不再有 `trusted`；`skillMarkets` 整份替换并按来源身份去重 |
| 能力 | `catalog.skills` | `{ sessionId?, cwd? }` | `{ items: SkillSummary[], sources: SkillRootInfo[], cwd? }`（`sources` 按 rank 升序，供技能分组排序与组说明；有会话时按会话 cwd，无会话时按默认 Agent 预设的 scope 读取；显式传 `cwd` 时按该目录解析项目级来源，供工作区层预演；未显式传 `cwd` 时用中性根 `$DSH_HOME`，不把 `dsh web` 的启动目录当项目根） |
| | `catalog.agents` | `{ sessionId?, cwd?, disabled? }` | `{ items }`：指令文件清单（读取序号、真实路径、存在性、合并标记；来源被全局排除时 `sourceExcluded: true` 且 `enabled: false`）。有会话时按该会话 agent 解析；无会话但传 `cwd` 时用宿主 `discoverBaselineInstructionFiles({ cwd })` 解析，并合并本插件追加目录——供工作区层预演；`disabled` 传草稿/层合并后的禁用名单（缺省视为全启用）。两者都没有时用中性根 `$DSH_HOME` 解析，只含用户级来源与插件追加目录（全局层视图） |
| | `catalog.mcp` | `{ sessionId?, cwd? }` | `{ servers: [{ name, enabled, connected, kind?, group?, tools: [{ name, publicName, enabled }] }] }`：按 agent 的父 scope（预设层）列工具，含本会话已禁用的工具（`enabled=false`），便于重新勾选；`kind='plugin'` 的条目是插件工具组（`group` 为组名），`enabled` 由 `pluginTools` 判定；已挂载的项目 server 恒为可用（启动/连接已由运行时裁决），不读方案/宿主名单；无会话但传 `cwd` 时同时列出项目 `.mcp.json` 的发现结果（只读、不连接），供工作区层预演 |
| 项目 MCP | `mcp.discovery` | `{ sessionId, planId? }` / `{ cwd }` | `{ discovery }`：`enabled`（发现开关）、`mode`（`inherited` / `plan`）、文件来源与 hash、`stale`、`pending`；每个 item 带 `started`、`shouldConnect`、`connected`、`canConnect`、状态与工具数。带 `planId` 时按尚未保存的方案预览状态（`null`＝继承），不写层；`cwd` 模式是无 Agent 的只读预演，只返回发现结果，不读层状态、不连接 |
| | `mcp.discovery.retry` | `{ sessionId, names }` | `{ discovery }`：对已保存状态要求连接、但上次挂载失败的 server 重新对账；**不写任何层**。冻结会话返回 `locked` |
| Skills 市场 | `market.installed` | — | `{ items: InstalledSkillInfo[] }`：已安装技能、来源展示名/类型与真实路径 |
| | `market.catalog` | `{ sourceId, query?, page?, pageSize?, refresh? }` | `{ source, items, total?, hasMore?, page, pageSize }`：一个来源的目录；`page` 为 1 起、`pageSize` 为 1..200（默认 1/10）；`query` 为空时 skills.sh 按需读取远端榜单页，`query` 至少 2 字符时搜索（一次最多 200 条再本地分页）；本地/GitHub 按名称/描述/路径过滤后分页；`refresh` 绕过 GitHub 目录与 skills.sh 榜单页缓存 |
| | `market.install` | `{ sourceId, skillId, overwrite? }` | `{ item: InstalledSkillInfo }`：安装或覆盖；同名技能未显式 `overwrite` 时返回 `conflict`；写操作受 `locked` 限制 |
| | `market.uninstall` | `{ name }` | `{ ok }`：删除本插件安装目录中的技能与安装记录；不存在返回 `not-found` |
| 回收站 | `trash.list` / `trash.restore` / `trash.delete` / `trash.clear` | — / `{ ref }` / `{ ref }` / — | items / item / `{ ref }` / ok：条目种类含 `prompt` / `plan` / `layer`；`layer` 条目恢复回 `layers/`；`trash.delete` 永久删除单条快照，其余条目保留 |
| 数据 | `data.purge` | `{ confirm: 'DELETE' }` | `{ ok }` |

写操作在前端二次确认（自绘确认弹窗，宿主同样校验）。

## 6. Client UI

注册五处插槽（`src/client/**`）：

1. `sidebar.panellist`（id `dsh-prompt-scope`）：主界面左侧栏入口，注册图标组件；`label` 走 locale 动态求值，
   `order: 50` 排在插件(0)、自动化任务(10)、上下文洞察(20)、MCP连接器(40) 之后，「更多」之前。
2. `main`（key `dsh-prompt-scope`）：与左侧栏 id 对应的主内容面板，展示**完整管理界面**。左侧是
   按「内容 / 分发 / 维护」分组的导航——内容（人设档案、能力方案）、分发（作用域、指令来源、
   技能来源、Skills 市场、MCP、插件工具）、维护（回收站）；右侧是当前页标题、说明与内容。侧栏底部常驻指标（配置层 /
   已接管 / 待清理）与数据目录（可复制完整路径），页头显示磁盘可写状态与刷新入口。
   指令来源（`agentsRoots`）与技能来源（补充发现的根、来源可见性）分开成页：前者决定往提示词里补
   哪些指令文件，后者决定模型能看到哪些技能；两者共用同一套「追加路径列表」区块（`PathList`）。
   **Skills 市场页**（`SkillsMarket.tsx`）管理多个来源（通过 `settings.save` 的 `skillMarkets` 增删）：
   每张来源卡片展示类型、名称与位置，可「浏览」「编辑」「移除」；「编辑」把该来源填入上方表单
   （显示名称、类型、位置），保存时整份替换 `skillMarkets` 中对应条目（仅改名称保留 id，改
   类型/位置由 Host 重新计算 id；类型与位置未变时保留原 `ref`/`path`）；浏览区按来源展示目录（本地/GitHub 关键字
   即时过滤，skills.sh 需点搜索或回车且至少 2 字符），列表分页复用共享 `Pager.tsx`（与作用域列表同一
   控件：页码与省略号、上一页/下一页、每页 10/20/50 条、跳页输入；`client/pager.ts` 放页码纯逻辑），
   每个条目提供安装/重新安装/覆盖安装
   与卸载入口；同名冲突先弹确认框再以 `overwrite: true` 重试，来源移除与卸载均二次确认。页面底部
   单列「已安装技能」，展示来源名与真实路径，可卸载。所有来源类型、安装状态与错误均走 `market.*`
   ops，Client 不直接读写文件系统。
   指令来源页上半部分是按宿主读取顺序排列的来源卡片列表（`instructionSourceList()`：两条用户级根、
   项目链与 `.local` 覆盖层、会话内动态补读、本插件补充目录），字段与技能来源同构——符号写法、
   真实路径或解析原因、存量探测、读取的文件名——并提供与技能来源同款的「排除此来源」勾选
   （`disabledInstructionSources`）：宿主仍按自己的规则读，本插件在 `agent/pre-step` 注入前把对应
   来源的段从消息里裁掉（`session-nested` 覆盖不在基线清单里的动态补读路径）；全局排除优先于会话/
   层的逐份勾选，被排除文件在会话面板与层编辑器中不可勾选、也不写进覆盖。卡片的编号是 1 起的**读取序号**，
   既不是技能来源的 `rank`（100 起），也不是 system prompt 的「顺序值」（0 / 3050 / 10200）：
   宿主 `agent-instructions` 没有这两套编号，顺序只由发现遍历决定
   （见 `docs/development-guide.md` §3.1）。

   会话面板的 `AGENTS.md` 分区按同一套读取序号分组（`client/instruction-groups.ts`，组头三态复选框
   可整组启停），与技能按 rank 分组的版式一致；合并组只显示**实际下发的那一份**（首领，
   `visibleInstructionFiles()`，勾选框与分组标题都落在真正下发的那一档上），否则同一份内容会在相邻
   两档各占一行。注入与面板共用
   `runtime/instruction-injection.ts: markInstructionDuplicates()`：按「真实路径（解析软链）」与
   「trim 后的内容」判重、靠前者赢，因此 `~/.dsh/AGENTS.md` 软链/复制到 `~/.agents/AGENTS.md`、
   或追加目录里放一份与宿主相同的文件时，模型只收到一份。返回的 `leader` / `mergedWith` 也用于面板：
   同组文件**勾选联动**（`toggleLinkedInstruction()`），行尾「合并 N 份」可点开悬浮面板查看
   「实际下发」的那一份与组内其它「不单独下发」的路径——本插件不改变宿主「只发一份」的事实，
   只把它解释清楚。

   **插件工具页**（管理页「插件工具」）：按已安装插件归属列出宿主上的插件自有工具（名字不以 `mcp__`
   开头的那部分），一个插件一张卡，卡内按工具小组排列，工具清单收进浮层。归属推导分三层：① 用户
   profile 的 `dsh.profile.bundles` 里的插件包；② DSH 发行版自带的包；③ 包名与工具组规范化匹配
   （如 `dsh-mcp-connector` ↔ `mcp_connector`），对不上时在包内 JS 文本里找工具名字面量。宿主不提供
   「工具由哪个插件注册」的元数据，推导是启发式的，因此卡片同时给出包名、版本、安装目录与工具清单，
   让用户能自己判断来源；匹配不到静态包的标为「运行时注册」。
   工具小组由工具名首段聚合（`mcp_connector_tool_search` 与 `mcp_connector_status` 同组，两段名如
   `read_file` 保留整名）。面板里以伪 server `plugin:<组名>` 展示，但**选择状态存进独立的
   `pluginTools` 子域**（`mode` + `groups` + `disabled`），与真实 MCP server 的 `mcp` 子域完全分开：
   插件工具的启停不会波及任何真实 server，反之亦然。
   排除是全局设置（`settings.json` 的 `disabledPluginToolSources`）：勾插件级排除其下所有组，勾组级只
   排除该组；排除 DSH 发行版自带的插件或组前弹确认框说明影响（这些工具对应 DSH 自身功能）。
   目录取**全集**（全局 + 所有 DSH 预设 + 存活 Agent）：管理页、能力方案与会话面板共用同一张归属表，
   否则核心工具只会在会话里出现；会话面板再按会话视图（父 scope ∪ agent scope ∪ PTC 绑定）过滤，
   本会话拿不到的组标「当前会话未提供」并只读展示。工具视图补两处宿主差异（`runtime/tool-view.ts`）：
   按 Agent 注册的工具（Team 任务板、联网工具等）只出现在 agent scope 视图里；PTC 根把除 `run_code`
   外的工具绑在程序里（`bindings`），`getAll()` 看不到——两者都补进同一视图，使目录与实际可用一致。

   **与真实 MCP server 的有意差异**：`pluginTools` 不提供 `knownTools`。真实 MCP server 用它把
   「不在已知集合里的新工具」默认隐藏；插件工具组的内容由已安装插件的版本静态决定，且全局排除
   与组级启停已能覆盖「先审后放」，因此不补该字段（旧数据里 plugin 键的 `knownTools` 在 0.2.3
   迁移时丢弃）。插件组的新工具默认显示，不想要时在「插件工具」页排除该组或在会话面板关闭。

   **全局排除优先级**：`settings.json` 的 `disabledPluginToolSources` 高于能力方案/会话层的
   `pluginTools`。被全局排除的组不会出现在会话面板的插件工具区，也不能通过 MCP 面板勾选恢复；
   恢复入口在管理页「插件工具」页（取消该组或插件的排除勾选）。MCP 页与插件工具页各自标注这
   一点，避免误以为 MCP 面板能覆盖全局排除。

   **作用域页**（管理页「作用域」）：会话层只展示与跳转（编辑入口唯一是会话抽屉）；工作区层与
   全局层点击行内「编辑」打开结构化面板——顶部绑定能力方案与人设档案（工作区可「跟随上层」，
   全局层不追加即留空），列表每行同时展示该层的能力方案与人设档案，下方三块
   （指令 / 技能 / MCP）各自展示「跟随上层 / 本层覆盖」状态：跟随态只读展示合并结果，覆盖态才
   允许勾选并提交该块完整对象；「恢复跟随」清空字段回到跟随。面板底部给影响范围提示（该 cwd 下
   未冻结会话 N 个将受影响、已冻结 M 个不变）与「预览」入口：项目级预演——按 cwd 解析项目链
   指令、项目级技能与 `.mcp.json`，提示词预演标注「只含本插件贡献的段」（§4.4）。
   每块用固定的「跟随上层 / 本层覆盖」分段控件（文案不随状态变化，避免按钮跳动）；跟随态展示继承后的完整内容与来源（只读），覆盖态在同一位置变为可编辑。
   表单不含 `promptAppend` 与裸 JSON 编辑；`promptAppend` 只在会话抽屉的「临时追加文本」里编辑。

3. `plugins.bundle.config`（key `dsh-prompt-scope`）：插件卡片列表摘要与引导卡；卡片页提示从
   左侧栏进入，不承载管理页面（来源管理、人设档案等都在 `main` 面板里）。

   来源视图是卡片列表（`skillSourceRoots()`），按 rank 升序：每张卡片给出 rank、标签、符号位置、
   真实目录或解析原因、归属（DSH 扫描 / 本插件补充）、当前发现的技能数；当前有技能来自某个来源时
   用主色边框高亮整张卡片。卡片可点开「该来源的技能」悬浮面板查看全部技能及其真实路径（不推挤
   列表），页头右侧显示「已发现 N 个技能 / M 个来源」。`bundled` 由 `$DSH_BUNDLED_SKILL_DIR` 与
   各插件包内置 assets 组成，没有单一目录，按技能清单里的真实路径核对；解析不出来的来源给出原因
   而不是猜路径。

   rank 取自 DSH 源码：`skill-filesystem` 的 100/200/300/400/500、`dsh-skill` 的 `RUNTIME_RANK`=250
   与 `BUNDLED_SKILL_RANK`=600；本插件补充的 `openai-project`(150)、`openai-custom`(400)、
   `skill-market`(450) 插在语义最接近的档位之间。项目级来源（`project-dsh` / `project-agents` / `openai-project`）随会话
   cwd 变化；配置页没有会话时按中性根 `$DSH_HOME` 解析。需要核查某个工作区的项目级来源时，在
   「作用域」页打开该工作区层的结构化面板按 cwd 预览（§4.4）——能力方案编辑器不提供解析目录输入。

   能力方案编辑器里技能按来源分组展示（组标题与来源页同一套 rank），组头可一键全选/取消，组说明
   取自来源表的 `note`。

4. `conversation.input.left`（id `prompt-scope`）：输入框工具栏按钮，切换会话抽屉。
5. `shell.overlay`（id `prompt-scope`）：会话抽屉本体（root 级 frame-wide floating layer，
   `position: fixed` 相对视口，不受 composer 祖先 containing block 裁剪）——人设档案（独立选择，跟随上层或指定档案，不随能力方案切换）、
   当前能力方案、提示词追加、技能勾选（按来源分组，组头全选/取消）、MCP server/工具勾选（勾选 server 即
   全选其下工具，取消即全不选）、「预览提示词」、恢复默认；切换能力方案时下方配置立即按
   「目标方案 + 三层**已保存**覆盖」预览（切换方案是整体选择，未保存的字段改动不参与预览，
   否则技能/MCP/AGENTS.md 会被旧改动覆盖、看起来像「切了方案却没反应」），点「预览提示词」
   按当前草稿预演保存后效果，满意才保存。
   草稿与已保存配置有差异时，底栏「保存到本会话」旁显示常驻「已修改，尚未保存」标签，
   且遮罩/右上角×/Esc 关闭均先弹「放弃未保存的修改？」确认（取消不关闭）；改动改回原值
   标签自动消失。「恢复默认」在既无 session 层又无未保存改动时禁用，点击后清除本会话配置
   并丢弃未保存草稿；确认文案按结果描述（「忘掉这个会话的设置，跟随工作区/全局配置或初始状态」），
   成功 toast 告知实际落点。
   **继承来源与只读边界**：人设档案选择与能力方案选择并列且彼此独立：会话未显式指定时第一项显示
   实际继承来源（工作区档案优先、全局档案兜底），也可直接选择某个档案；它不随方案切换而改变，
   也不受下方「继承态只读」限制（冻结时仍不可改）。会话未显式绑定方案时，方案下拉的第一项显示实际继承来源
   （工作区方案优先、全局方案兜底，都没有才显示「默认（不绑定）」），与下拉里显式选择
   的方案名区分；「当前生效 → 来源方案」同样显示继承来源。继承状态下下方配置（追加文本 /
   技能 / MCP / AGENTS.md）只读、保存按钮禁用，并提示「要调整请先选择一个会话域能力方案」；
   选中任一方案后解锁，切回继承项重新只读。工作区与全局都没有方案时没有可继承对象，
   下方可直接编辑（此时默认就是空配置）。解析规则见 `session-draft.ts` 的 `inheritedPlanOf()`；
   人设档案的继承来源由 `inheritedPromptOf()` 解析。
插件显示元数据：`locale/{zh,en}.json` 的 `meta.title/description` + `icon.svg`，
由宿主 `plugin-inventory` 读取并本地化。`icon.svg` 按宿主 artwork 规范绘制：36×36、
不画背景框、主体约 22 单位，图形为「三条滑杆」（三条轨道 = 系统提示词 / 技能 / MCP 三类输入，
滑块 = 该会话的开关与取舍，青色滑块 = 本会话单独指定的那一项）；管理页左栏品牌区
使用同一几何的彩色 artwork（`PluginMark`），不再复用「技能来源」页签的星形图标；
宿主侧栏入口（`sidebar.panellist`）使用同构的 16×16 单色线条版（`PanelIcon`），按 16px 网格
单独绘制（线宽 1.3），不缩放彩色版。

**界面结构**：管理页的附加信息（指令文件的「合并 N 份」、会话抽屉底部的「作用域层」、来源页的
「读取规则」与「该来源的技能」）以锚定触发按钮的悬浮面板展示，不改变文档流高度；点击外部、
按 Esc 或滚动到锚点外时收起。预览与二次确认使用原生 `<dialog>` + `showModal()`（浏览器 top
layer），不受宿主容器 transform / overflow / z-index 影响；预览弹窗固定高度、正文内部滚动，
展开段落不改变外框。页头在长列表滚动时吸顶；窄屏（≤980px）下侧栏折叠为顶部横向导航。

UI 只用 baseline 的 `react` 与原生 HTML 元素（不引入 `@deepseek-ai/dsh-client-ui-primitives`
等额外 UI 包）。样式用内联 style/CSS 字符串注入（factory 内），不依赖构建期 CSS 管线。
中英文 locale 跟随 `@deepseek-ai/dsh-client-locale`（`ctx.locale.register(NS, {zh,en})`）。
所有文案走 `t()`。

**界面上的词各对应一个维度**（§4.1、§4.1.1），不混用：

- 侧栏指标只显示**已接管会话数**（已接管必然在运行中，不需要再并列一个「运行中会话」）。
- 作用域列表的会话层徽标分两档：`bound` → 「已接管」（常规态）；`active && !bound` **持续超过
  3 秒** → 「运行中·未接管」（警示态）。阈值是必要的：宿主串行派发 `agent/created`，排在前面的
  监听器可能 await 落盘，正常窗口可达数百毫秒；只有跨过阈值仍未接管才说明装配失败。
- 作用域「会话」页签的数据源就是 `layers`：接管即建档，每个已接管会话都有层文件。
  仍保留「无层文件」的兜底行，仅用于建档失败（如数据目录只读）时不让会话从列表消失，
  此时显示「建档失败」徽标。
- 会话列表按 `updatedAt` **倒序**（后端按 `scope + key` 返回，排序在前端做）。会话行的时间列
  标注为「配置更新于 …」并附悬停说明：它是配置文件最后写入时间，不是会话最近对话时间，
  冻结后不再变化。
- **会话层不提供行内编辑与清除**：唯一入口是点标题打开该会话，在「提示词与能力」抽屉里改。
  在作用域页里改会话配置既别扭（要先新建会话再跑回来），也看不到该会话的真实装配效果。
- **已删除会话留下的会话层单独归组**：DSH 没有删除会话的事件，插件在 `overview` 时用
  `sessionQuery`（不可用时回退 `$DSH_HOME/sessions` 存档目录）对账，并把找不到对应会话的
  会话层标为 `orphaned`。这些行不参与打开会话，通过「已删除的会话（N）」按钮打开清单弹窗，
  可逐条或批量清理（`session.prune`，软删除进回收站）。侧栏「待清理」指标与作用域导航徽章
  显示数量，点击跳到作用域页；会话页签把正常计数与孤儿数分开显示（`+N`）。
  对账失败（`reconcile=unknown`）时不显示该分组，宁可不清理也不误删。
- **跨 Home 防护**：`storageDir` 自定义到 `$DSH_HOME` 之外时，数据目录可能被多个 Home 共用，
  无法确认会话层属于当前实例；`resolveSessionPresence()` 直接返回 `known:false`（侧栏指标
  `reconcile=unknown`），不做孤儿判定与清理。
- 「新增作用域层」只在工作区页签出现。会话层由插件建档，给入口只会生出无法保存的草稿。
- **全局层只有一份**：缺省时页签中间给一个居中的「+」入口就地创建；已存在时行内提供编辑与
  清除，清除后回到「+」入口。全局层按 key `global` 落盘，本来就不可能存在第二份，该页签不提供
  「新增作用域层」入口，避免让人以为能建出第二份。编辑表单不提供「作用域」下拉：作用域由
  入口决定，避免「编辑全局」被切成「新建工作区」。
- 会话面板：配置读写与技能/MCP 目录按 `active` 启用（目录读的是父 scope，不依赖接管）；
  「预览真实装配」按 `bound` 启用；**编辑控件另按 `frozen` 禁用**，冻结时顶部提示条说明原因，
  保存与恢复默认一并置灰；项目 MCP 的连接控件也按 `frozen` 置灰并给出解释。
  继承会话只能改本会话连接（启动只读继承）；显式方案会话用一个「启动并连接」合并开关。
  两者的开关都只是草稿：点「保存到本会话」才写入会话层并对账，保存前不启动项目命令。

### 6.1 界面用词表

界面面向不了解 DSH 内部机制的使用者，下列实现术语**不进入 UI**，一律换成结果描述：

| 实现层术语 | 界面表达 | 依据 |
|---|---|---|
| 撤回（retraction） | 该位置留空，不再发送内容 | §0 术语分层原则 |
| 「不动」 | 保留 DSH 原有内容 | `keep` |
| `keep` / `remove` / `custom` | 不动 / 去掉 / 自定义 | `PromptPlacement` |
| section、order | 段、顺序值（`0` / `3050` / `10200` 作为顺序值原样显示，不译成「第几段」） | §4.2 |
| 存活 / 活性 | 运行中 | §4.1 |
| 接管 / bound | 已接管（本会话按当前配置装配；不代表已经改写了默认行为） | §4.1 |
| 真实装配 / 保存后效果 | 预览提示词（保存前预演，不是保存后复核） | §5 `preview.prompt` |

**两套编号严禁混用**：skill 来源优先级叫 **rank**（界面显示 `rank 300`），system prompt 拼接
顺序叫 **order**（界面显示「顺序值 `3050`」）。二者来自不同源码、服务不同系统、互不排序；
完整的源码出处、用途与设计意图见 `docs/development-guide.md` §2.4「三套编号严禁混用」。

注意「撤回」在 `docs/development-guide.md` §5 是核心概念，保留原文；两处措辞不同是
**有意的**：文档解释机制，界面描述结果。

## 7. 代码结构（职责边界）

| 目录 / 文件 | 职责 |
|---|---|
| `src/index.ts`、`src/config.ts`、`src/http.ts`、`src/storage.ts` | 插件装配、配置校验、管理路由分发与数据目录 |
| `src/placement.ts` | 三段定制位（0 / 3050 / 10200）的渲染与档案预演分段，纯函数 |
| `src/runtime/**` | SessionRuntime（Agent 接管：agent scope 注册、提示词/技能/MCP/指令过滤；活性取自宿主注册表）、op 注册、技能来源表（`host-roots.ts`）与指令来源表（`instruction-roots.ts`）、指令注入与去重（`instruction-injection.ts`）、补充发现、装配预览、插件工具来源推导（`plugin-inventory.ts`）与工具视图补齐（`tool-view.ts`） |
| `src/runtime/project-mcp.ts`、`src/runtime/project-mcp-runtime.ts` | 项目 `.mcp.json` 的纯函数解析/映射（stdio、streamable-http 静态 header、不支持项识别）与 Agent scope 级挂载（启动/连接状态、首轮等待、冻结恢复、断开/回收） |
| `src/plugin-tools.ts` | 插件工具的命名规则：工具名 → 工具小组 → 伪 server `plugin:<组名>`（纯函数，store 校验与运行时采集共用） |
| `src/skill-market-source.ts` | Skills 市场 / 技能库来源类型、规范化、稳定 id 与上限（store 校验与运行时共用） |
| `src/client/pager.ts`、`src/client/components/Pager.tsx` | 列表分页纯逻辑（页码省略与边界收敛）与共享分页控件（作用域列表与 Skills 市场共用） |
| `src/store/**`、`src/ops/**` | 数据模型与校验、文件存储、数据 schema 版本检测（`store/schema.ts`）、CRUD op |
| `src/runtime/skill-market.ts`、`src/runtime/market-ops.ts` | Skills 市场服务（本地/GitHub/skills.sh 目录发现、下载、原子安装与卸载、安装记录）与 `market.*` ops |
| `src/client/**` | Web Client 槽位与组件、locale、样式、会话草稿推导（`session-draft.ts`）、技能分组（`skill-groups.ts`）、指令分组（`instruction-groups.ts`）、插件工具分组（`plugin-groups.ts`）、作用域层结构化编辑（`ScopeManager.tsx`）、Skills 市场页（`SkillsMarket.tsx`）与层选择纯逻辑（`layer-selection.ts`） |
| `scripts/verify-client.mjs`、`scripts/acceptance/**` | Client 产物契约校验与真机验收 |
| `test/**` | 单元与契约测试 |

接口边界：`src/store/**` 导出纯函数式 store（构造时给 dataDir/config）；`src/ops/**` 只做入参校验与
store 调用；`src/runtime/**` 通过结构化 `StoreLike` 接口读数据，不 import 存储实现。

## 8. 硬性约束

1. 不写 `~/.agents/**`、不改 profile 的 `cordis.patch.yml`、patch 只 insert 自己一行。
2. 源码与配置不含开发机绝对路径（测试也校验）。
3. 所有注册走 `ctx.effect`/`ctx.on`/`ctx.tools.register`，卸载无残留。
4. 不静默吞异常；写失败返回可读错误并保留原文件。
5. 会话预览只读真实装配，不凭本地配置臆造；无会话的层预演按已保存层配置投射（只含本插件贡献的段），
   必须标注口径、不得伪装成真实装配（§4.4）。
6. 活性只问 `ctx.agents`，接管只问 `bindings`；两者不互相顶替，也不合并成单一布尔对外（§4.1）。

## 9. 工程契约与配置项

### 9.1 运行面与交付形态

- **双面插件**：Host 负责状态、装配、持久化、路由；Client 只做 UI 与 RPC 镜像，不读文件系统，
  一切数据经 `/api/prompt-scope` 获取。
- `package.json` 必须同时具备：

```json
{
  "exports": { ".": "./lib/index.js", "./client": "./lib/client.js" },
  "dsh": {
    "bundle": { "patch": "./cordis.patch.yml" },
    "client": { "platform": "web", "inject": ["@deepseek-ai/dsh-client-locale"] }
  }
}
```

- Client bundle 必须是 `window.__ModuleLoader__.load({ id: '<包名>', factory })` 的 lazy-CJS 形态，
  `id` 严格等于包名；构建产物由 `scripts/verify-client.mjs` 校验。
- `cordis.patch.yml` **只允许 insert 自己一行**，禁止覆盖任何非本插件 id；禁止绝对路径与开发机配置。
- 注册全部通过 `ctx.on()` / `ctx.tools.register()` / `ctx.effect()`；路由用
  `ctx.effect(() => registerRoute({ connection }))`，内部走 `connection.fetch.register`。插件不直接
  持有 HTTP server，也不在无 `connection` 的组合下强行降级。卸载必须无残留（监听器、路由、
  agent scope 注册、定时器）。
- 配置用 Schemastery 导出同名 `Config`；非法配置在加载期抛错（fail loudly），不等到运行中暴露。
- **安装信息只有一个来源**：包名、版本与兼容范围只在 `package.json` 里写一次（`engines.dsh` 是宿主
  安装/激活校验的事实来源）；README 的安装章节照它书写，`scripts/install-info.mjs`
  （`pnpm run install-info`）负责派生与核对，`test/manifest.test.mjs` 校验 README 未漂移。

### 9.2 配置项

实际配置（默认值写在 schema，非法值加载期抛错）：

| 字段 | 默认 | 说明 |
|---|---|---|
| `storageDir` | `""` | 数据目录；空＝`$DSH_HOME/prompt-scope`，必须绝对路径 |
| `promptMode` | `append` | 无人设档案时的默认注入方式；`replace` 是旧数据里 `replace-both` 的同义词，加载时迁移 |
| `exposeTools` | `false` | 保留占位（规划中的 `pscope_*` 模型工具，当前未实现，见 FR-9） |
| `maxBackups` | `5` | 每文件备份份数（0..100） |
| `locked` | `false` | 只读模式：面板可查看，所有写操作被拒绝 |
| `ignoreAgentsMd` | `true` | 已废弃（保留兼容）：指令文件改用独立「预览指令」，当前实现不读取 |
| `sessionCacheMax` | `200` | 会话状态缓存上限（LRU） |
| `disabledSkillSources` | `[]` | 从目录中排除的技能来源 |
| `disabledInstructionSources` | `[]` | 从模型可见指令中排除的指令来源 |
| `pendingSelectionTtlMs` | `120000` | 会话前选择记录有效期 |
| `extraSkillRoots` | `[]` | 追加技能根（绝对路径；按 `openai-custom` 来源处理） |
| `extraAgentsRoots` | `[]` | 追加指令文件目录（绝对路径；读取顶层 `AGENTS.md` / `CLAUDE.md`，不递归） |

用户级 `settings.json`（与 prompts/plans/layers 并列）：`skillRoots` / `agentsRoots` /
`disabledSkillSources` / `disabledInstructionSources` / `disabledPluginToolSources` /
`projectMcp` / `skillMarkets`。**排除项覆盖部署配置，自定义根与指令目录追加**到
`config.extraSkillRoots` / `config.extraAgentsRoots` 之后去重。字段按「提供才更新」保存：技能来源页、
指令来源页、插件工具页、Skills 市场页各提交自己那部分，不会清空对方。`settings.save` 写入后热失效技能目录。

## 10. 宿主机制依据

以下结论来自安装版真机验证与 DSH 源码核对，是本文机制与验收脚本的共同前提；验收步骤本身见
`docs/acceptance.md`。

1. **非法插件配置不终止宿主进程**：插件 `apply` 抛错时，Loader 打印
   `dsh: warning: N entry did not activate` 与错误堆栈，其余行继续挂载，web 仍启动。因此验收口径是
   「加载期明确报错 + 该插件路由不可用（不静默运行）」，而不是「进程退出」。
2. **`--from-default-profile` 是替换语义**：用 shipped 模板重建同名 profile（staging + rename，
   旧目录被删除）；只在 profile 缺失或显式重建时调用，复用场景绝不调用。
3. **link 安装离线可用**：profile 初始化写入 `autoInstallPeers: false`，
   `dsh plugin --profile <p> add <本机目录>` 生成 `link:` 依赖并把 bundle 追加进
   `dsh.profile.bundles`，无需访问 registry；重复 add 幂等。项目无其它依赖时 `remove` 会报
   `ERR_PNPM_CANNOT_REMOVE_MISSING_DEPS`，验收脚本先读 manifest 判断。
4. **dump 对比基线**：同一 profile 先卸载取基线、再安装取对比，diff 恰好 3 行（层注释 +
   `- id: prompt-scope` + `name: dsh-prompt-scope`），不依赖另建干净 profile，可重复执行。
5. **路由优先级**：`webServer` 按 exact → 最长 prefix → fallback 匹配；插件用
   `connection.fetch.register('/api/prompt-scope')` 挂在共享 `/api` 通道下，门禁由该通道承担。
6. **就绪信号**：`dsh web: http://127.0.0.1:<port>/?token=<token>` 行在 Loader settle 后打印，
   是进程就绪判据；等待期间同时监听子进程退出。
7. **端口**：`--port 0` 由 OS 分配；验收脚本避开 3080/3199/8080 等保留端口，命中即重试。
8. **Client 模块图**：index HTML 内嵌
   `{"id":"<包名>","url":"plugins/??<包名>/client.js&rev=<hash>","inject":[...]}`；URL 必须连同
   `&rev=` 一起请求（rev 随构建/HMR 变化，stale rev 返回 404）。
9. **真实装配可离线触发**：探针在宿主进程内 `ctx.agents.create()` 创建真实 Agent（不发模型请求），
   即可断言提示词注入、技能/MCP 实例级过滤与预览一致性；夹具与探针细节见 `docs/acceptance.md`
   §4.1 与 §4.2。
10. **预览模式**：`preview.prompt` 四种模式的契约见 §5；`not-active`（不在跑）与
    `not-bound`（在跑但本插件未接管）不互相顶替。
11. **冻结补判**：历史会话不会再次触发 `agent/pre-step`，接管时比对会话事件流的 `user/message`
    立即冻结；启动迁移也会据存档补写 `frozenAt`（§4.1.1）。
