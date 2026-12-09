# 实现设计（契约文档）

> 本文是 `docs/requirements.md` 的落地契约：数据模型、作用域合并、Host scoped 机制、
> HTTP API、Client 插槽与文件分工。实现以本文为准；与需求书冲突时以需求书的原则为准并在 PR 中说明。
> 目标运行时：DSH **>=0.2.2-rc.3 <0.3.0**（验收基线 0.2.3-alpha.2 安装版）web profile，Node ≥ 22。

## 0. 术语

- **人设档案**（persona profile，代码 `PromptProfile`）：一套可复用的系统提示词定制，
  包含人设开头、可选独立段与人设结尾三个位置；由能力方案绑定到作用域。
- **能力方案**（capability plan）：用户界面中的一套「人设档案 + 技能名单 + MCP 名单」。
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
  只在实现层使用，见 `docs/system-prompt-customization.md` §4。

术语分层原则：**技术文档保留准确的专业术语，界面文案一律用结果导向的日常表达**。
本插件的使用者未必了解 DSH 内部机制，界面不出现**动作类**协议词汇（准入、撤回、waterfall 等）；
这类词改为描述用户可观察的结果，例如「去掉」写「此位置留空，不再发送内容」而非「撤回该段」。
**位置类**术语（段名、顺序值）是有意保留的：用户要拿它对照 DSH 文档排查问题，翻译成日常词反而
指不准。顺序值原样显示、表头用官方中译「顺序值」，不译成「第几段」。术语对照见 §6.1。

## 1. 架构

```
浏览器 Client (src/client/**)                 Host (src/**)
  ├─ 管理页：左侧分组导航 + 八个页面            ├─ 状态存储 (store) → $DSH_HOME/prompt-scope/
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
  promptId: string | null      // null = 不添加提示词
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

/** 逐字段覆盖（undefined=不覆盖，null=显式清空）。 */
interface Overrides {
  promptId?: string | null
  promptAppend?: string | null      // 临时追加文本（追加在最终提示词末尾）
  skills?: { mode?: 'all' | 'only'; enabled?: string[]; disabled?: string[] }
  mcp?: {
    mode?: 'all' | 'only'
    servers?: string[]                      // only 模式生效；all 模式必须为空
    disabled?: string[]
    disabledTools?: Record<string, string[]>
    knownTools?: Record<string, string[]>   // 同上，逐字段覆盖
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
  disabledPluginToolSources: string[] // 全局排除的插件工具组（插件工具页勾选排除的组）
  projectMcp: {              // 项目 .mcp.json 发现设置（默认关闭）
    enabled: boolean
    trusted: { root: string; fileHash: string; servers: string[] }[]
  }
  updatedAt: string
}
```

合并规则：**session > workspace > global**，先取最具体层存在的字段（整对象替换，不深合并），
未提供的字段继续向上一层取；`overrides` 按字段粒度覆盖能力方案。array 字段整体替换，不做并集。

方案绑定单独取值：从细到粗找到第一个**显式绑定**（`planId` 非 `null`）的层；`planId: null`
表示该层没有绑定方案、跟随上层，**不阻断继承**（会话层未绑定 → 继承工作区/全局；工作区层未绑定
→ 继承全局）。各层都未绑定才是空配置。`planId` 的取值同时写进 `sources.planId` 供溯源。

最终生效技能按 `skills.mode` 判定（`disabled` 恒优先）：`all` 时全部启用（新技能默认开），
`only` 时只启用 `enabled` 名单（空名单=全部停用）。旧数据没有 `mode` 时按
「`enabled` 非空=白名单」推断，不自动改写磁盘。MCP 选择分两个子域：

- 真实 MCP server：`mode='all'` 时全部启用（新接入的 server 默认开），`mode='only'` 时只启用
  `servers` 名单（空名单=全部停用）；两种模式都先减去 `disabled`。
- 插件工具组：处理规则相同，但字段是 `pluginTools.groups`；插件组的启停不影响任何真实 server。

**新接入的真实 MCP server 在 `all` 模式下默认可用**，不需要先改会话/方案；要关闭它，写入
`disabled`。这是与旧版「空白名单=不限、`servers` 非空=白名单」的关键区别。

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

## 3. 存储布局

```
$DSH_HOME/prompt-scope/          # config.storageDir 可覆盖，必须绝对路径
  prompts/<id>.json
  plans/<id>.json
  layers/<scope>-<key>.json      # global-global.json / workspace-<hash>.json / session-<id>.json
  trash/<kind>-<id>-<ts>.json    # 软删除对象快照
  backups/<path-hash>/<ts>.json  # 每文件最近 maxBackups 份
  settings.json                  # 来源设置（skillRoots / agentsRoots / disabledSkillSources / disabledPluginToolSources / projectMcp）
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

`settings.json` 的字段都是「提供才更新」：技能来源页提交 `skillRoots` / `disabledSkillSources`，
指令来源页提交 `agentsRoots`，插件工具页提交 `disabledPluginToolSources`；未提交的字段沿用已有值，
避免整份替换清空另一项。

本插件当前不接入 MCP：server 定义、连接与 OAuth 归宿主侧的 MCP 接入方——接入方可能是任意插件、
官方连接器，也可能是将来本插件自身的直接接入，插件不假定其中任何一种。插件只对宿主已注册的
MCP 做会话级过滤（见 §4 的 MCP 过滤项）。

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

会话的生效配置在「用户发出第一条消息」那一刻定型，此后不再随任何输入变化。这是为了让该会话的
系统提示词在整个生命周期内恒定，从而让前缀缓存持续命中——中途改任何能力项都会使缓存全部失效。

**四个状态各自回答一个问题**，互不推导：

| 状态 | 存储位置 | 回答的问题 |
|---|---|---|
| `active` | 宿主 `AgentRegistry` | 进程里还有这个 Agent 吗 |
| `bound` | 运行时 `bindings` | 本插件给它装上会话级覆盖了吗 |
| `frozen` | 会话层 `frozenAt` | 这个会话已经开过口吗 |
| 快照 | 会话层 `snapshot` | 它定型时生效的完整配置是什么 |

`frozen` 与 `active` / `bound` 都不同维度：会话结束、插件重启、进程重开，冻结状态都保留。

**冻结判定。** `agent/pre-step` 首次携带非空 `messages` 时写入 `frozenAt`。判定放在 `next()` 之前：
即使该消息随后被取消，也已经「开始对话」，之后改配置同样会使缓存失效。`frozenAt` 一旦写入不可撤销，
连 `session.reset` 也要拒绝——否则冻结可被绕过。

历史会话不会再次触发 `agent/pre-step`。接管时用 `freezeIfStarted()` 比对会话事件流里有没有
`user/message`，有则立即冻结，不等下一次发言。

**快照物化与定型时机。** 会话配置在**用户发出第一条消息（冻结）**那一刻定型：冻结时把当时
实时合并的结果物化成完整配置写入 `snapshot`，此后 `effectiveWith()` 只读快照，**不再实时合并**
工作区层与全局层；`planId` 降级为溯源信息。用「多存一份展开结果」换「既有会话永不漂移」：
否则改一次全局方案，所有复用它的会话立即跟着变，缓存照样全废。快照存完整
`EffectiveConfigRecord` 形状，不存与上层的差异——存差异会重新引入依赖。

冻结前（尚未定型）每次装配都按三层实时合并：会话层只贡献 `overrides`，`planId` 为空时继承
工作区/全局方案。这样「先打开会话、后配方案、再发消息」的会话拿到的是发消息时的配置，
而不是打开会话时的旧值。接管建档时也会写一份快照（占位与历史迁移的降级依据），但未冻结的
会话装配不读它。

**快照重算。** 任何一次会话配置变更（`session.set`）都必须同步重算并覆盖快照，写入与重算属于
同一次操作；重算同样走三层实时合并。冻结后不再重算：配置已定型，重算等于改配置。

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
  解析根默认 `$DSH_HOME`，避免把 `dsh web` 的启动目录当项目根。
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
   - **补充发现**：`src/runtime/openai-skills.ts` 扫描 cwd 向上到仓库根每层的 `.agents/skills`
     与配置的 `extraSkillRoots`，把宿主未发现的技能作为候选返回
     （source=`openai-project` / `openai-custom`，rank 分别为 150 / 400），`get()` 读取 SKILL.md 正文。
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
   草稿（能力方案 + 三层覆盖算出的会话覆盖）随 `preview.prompt` 一起提交，Host 用
   `SessionRuntime.withDraftConfig()` 在装配期把 `effective()` 临时指向草稿配置：段文本、
   `system-prompt/assemble` waterfall（MCP 段置空）、技能 mask、工具 restrict 全部按草稿生效；
   装配结束（含异常）立即恢复，不写会话层、不污染真实会话，并发预览用栈保护。返回 sections
   （name/order/source/text/chars/tokens）+ 渲染全文。界面文案统一为「预览提示词」，旧称
   「最终提示词预览」已废弃。
   草稿重算与保存共用同一条合并规则：**未冻结**时按三层实时合并（会话层 `planId` 为空时继承
   工作区/全局方案），**冻结后**草稿一律忽略、直接展示真实装配（配置已定型，没有「保存后」可言）。
   会话面板只在有未保存改动时才传草稿；没有改动时直接预览真实装配。
   `order` 取装配结果的真实段顺序值；宿主未回传该字段（DSH ≤ 0.2.2 的 `AssembledSection`
   没有 `order`）时省略、界面显示「—」，**不得退回数组下标**——下标是「第几段」，
   与段顺序值是两回事，混用会让同一段在档案预演（0/3050/10200）与真实装配预览里显示不同的数。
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
8. **子 agent 继承**（DSH spawn / fork / team 子会话）：子 agent 是新的 Session，session 层按 id
   隔离。`agent/created` 时若 `session.header.origin === 'subagent'` 且 `parentSession` 存在，
   且子会话尚无自己的 session 层，则把直接父会话的 session 层（`planId` + `overrides`）复制为子
   会话层；`cwd` 记录子会话自己的目录。父会话若也是子 agent，创建时已复制过自己的父层，因此整条
   链自然传递；子会话之后再 `session.set` 会写自己的层并独立，不再跟随父会话。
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

### 4.3 项目 `.mcp.json` 的会话级发现与挂载

DSH 的 MCP 连接由 `@deepseek-ai/dsh-mcp-client` 提供：每个插件实例连接一个 server，工具以
`mcp__<serverName>__<raw>` 注册在所属 Cordis scope。ACP 路径的 `mountAcpMcpServers()` 在
Agent scope（`agentCtx.plugin(McpClient, config)`）上挂载，因此本插件复用同一条受支持路径，
不改 DSH 本体、不改全局安装包。

**数据契约**：

- `settings.json` 新增 `projectMcp: { enabled, trusted: [{ root, fileHash, servers[] }] }`；
  `enabled` 默认 false；`trusted` 按「`.mcp.json` 所在目录 + 文件内容 sha256」记录允许自动连接的
  server 名。旧文件缺失该字段按关闭处理。
- 发现结果只存在于运行时（文件、hash、解析项、连接状态），不写数据目录。
- `.mcp.json` 只读 `mcpServers` 对象：stdio（`command`/`args`/`env`/`cwd`）与
  streamable-http（`url`/静态 `headers`）。`sse`、OAuth、`${...}` 变量/凭据展开标记为不支持；
  名称必须匹配 mcp-client 的 `[A-Za-z0-9_-]{1,32}`。

**运行时**：

- 从会话 cwd 向上找最近的 `.mcp.json`，遇到 `.git` 或文件系统根停止；文件超过 256KB 跳过。
- 接管（`agent/created` / 启动补绑）时，若开关打开且当前文件 hash 命中信任记录，`autoConnect()`
  在后台逐个 `agent.ctx.plugin(McpClient, config)`；首轮 `agent/pre-step` 等待连接完成
  （15s 超时放行，失败记录并在面板展示）。手动连接走 `mcp.discovery.connect`，等待同一 fiber。
- 挂载点是 `agent.ctx`（Agent scope），随 Agent 销毁自动卸载；`disconnect` 显式 dispose，
  会话回收与插件卸载清理内存表。
- 与宿主已注册的同名 server（工具视图里已有 `mcp__<name>__*`）标记 conflict 并跳过，避免近层
  遮蔽后无法判断工具来源。子代理在接管时复制父会话已挂载的项目 server：DSH 的 Agent scope 由 `createScope(loopCtx, agent)` 创建，父子是兄弟而非父子链，不重放则子代理看不到父会话的运行时挂载；复制只针对已确认连接的 server，不重新发现、不写信任。
- 项目 server 挂载后与普通 MCP server 一样参与会话级 `mcp` 名单过滤（默认 `all` 可见）。

**安全边界**（对应待办 11 的验收口径）：

- 默认关；开关只表示「允许发现」，发现本身不执行任何命令。
- 首次连接必须在会话面板显式点击；连接成功才写入信任记录，之后同一项目文件未变化才自动连接。
- 文件内容变化（hash 变化）使旧信任立即失效，需重新确认；撤销信任可删除记录，不强制断开当前会话。
- 不静默执行项目里的本地命令；OAuth 与凭据引用不在本功能范围内，遇到即标记不支持并提示改用官方
  连接器。

**op**：`mcp.discovery`（只读视图）、`mcp.discovery.connect`、`mcp.discovery.disconnect`、
`mcp.discovery.forget`（撤销项目信任）；管理页开关走 `settings.save({ projectMcp: { enabled } })`。

**客户端**：管理页「MCP」有开关、说明与信任项目列表（可撤销）；会话面板新增「项目 `.mcp.json`」
区，展示来源文件、每个 server 的 transport/目标/状态（待连接、已连接、连接失败、不支持、冲突）
与工具数，提供连接、断开、刷新、撤销项目信任。会话冻结不影响连接管理。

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
| 预览 | `preview.prompt` | `{ sessionId? }` / `{ promptId, cwd?, append? }` / `{ sessionId, planId?, draft?, promptId?, append? }` | `{ mode: 'session'\|'prompt-only', sections, rendered, chars, tokens, effective }`：会话模式为真实装配（要求该会话**已被接管**：真实装配必须包含本插件贡献，未接管时返回 `not-bound`，不用「未运行」混淆）；prompt-only 为档案预演；session+promptId/append 为编辑预演（替换本插件段文本）；**session+planId/draft 为保存前草稿预演**（`withDraftConfig()` 临时按草稿装配，不写会话层；`draft` 为保存后会提交的整份会话覆盖，空 `planId` 表示不绑定） |
| 指令预览 | `preview.instructions` | `{ sessionId, disabled? }` | `{ messages: [{ label: 'host'\|'plugin', sections, text, chars, tokens }], files: [{ displayPath, chars, tokens }], chars, tokens }`：**按当前配置推算**将下发的指令消息（不用先发一轮请求）；`disabled` 传草稿勾选，缺省用会话生效配置。与 `preview.prompt` 分开，不混 system 段 |
| 能力方案 | `plan.list` / `plan.get` | `{}` / `{id}` | `{ items }` / `{ item }` |
| | `plan.save` | `{ id?, name, description?, tags?, promptId, skills, mcp, pluginTools }` | `{ item }`（无 id=新建；`mcp`/`pluginTools` 含 mode，未提供按全部启用） |
| | `plan.delete` / `plan.duplicate` | `{ id }` | `{ item }` |
| 作用域 | `layer.list` | — | `{ items: ScopeLayer[] }` |
| | `layer.set` | `{ scope, key, planId, overrides?, cwd? }` | `{ item }`：`scope` 只接受 `global` / `workspace`；传入 `session` 一律拒绝，会话层由运行时建档 |
| | `layer.clear` | `{ scope, key }` | `{ ok }`：同样拒绝 `session` |
| 会话 | `session.state` | `{ sessionId }` | `{ active, bound, frozen, layers, effective?, prompt?, cwd? }`：`active`=宿主存活，`bound`=本插件已接管，`frozen`=配置已定型。`frozen` 与活性无关，会话结束后仍为 `true`。不活 → `active:false, bound:false` 且仅 `layers`；存活未接管 → 给出 `effective` 但覆盖尚未生效 |
| | `session.set` | `{ sessionId, planId?, overrides? }` | `{ layer, effective? }`：写会话层并同步重算快照。**冻结后返回 `locked`**；已接管时刷新并返回 `effective`，未接管时只落盘、等接管时生效 |
| | `session.reset` | `{ sessionId }` | `{ ok }`：删除 session 层。**冻结后返回 `locked`**——允许重置等于允许绕过冻结；未冻结时本会话随之为工作区层 > 全局层 > 初始状态（全部技能与 MCP 启用、不追加提示词）。 |
| | `session.prune` | `{ sessionIds: string[] }` | `{ cleaned, skipped }`：清理已删除会话留下的会话层，**软删除进回收站**。Host 先强制重算会话清单，无主才删；`running`/`exists`/`missing` 进 `skipped`。不受冻结限制（冻结保护的是活跃会话的缓存），受 `locked` 限制；清单不可用时返回 `unavailable`。 |
| | `session.agents` | — | `{ items: { sessionId, cwd, planId, bound }[] }`：列表来自宿主注册表，`bound` 标注接管 |
| | `session.prepare` | `{ cwd, planId?, overrides? }` | `{ item: PendingSelection }`（新建会话前选择，agent 创建时按 cwd 消费一次） |
| | `session.pending` | — | `{ items: PendingSelection[] }` |
| 设置 | `settings.get` | — | `{ deployment, settings, effective, builtinRoots, knownSources }`：部署配置、用户设置、生效值、内置根与来源候选 |
| | `settings.save` | `{ skillRoots?, agentsRoots?, disabledSkillSources }` | `{ settings, effective }`：按字段部分更新；校验绝对路径/存在的目录/来源标签后写入 `settings.json`，并热失效技能目录 |
| 能力 | `catalog.skills` | `{ sessionId?, cwd? }` | `{ items: SkillSummary[], sources: SkillRootInfo[], cwd? }`（`sources` 按 rank 升序，供技能分组排序与组说明；有会话时按会话 cwd，无会话时按默认 Agent 预设的 scope 读取；未显式传 `cwd` 时用中性根 `$DSH_HOME`，不把 `dsh web` 的启动目录当项目根） |
| | `catalog.mcp` | `{ sessionId? }` | `{ servers: [{ name, enabled, connected, kind?, group?, tools: [{ name, publicName, enabled }] }] }`：按 agent 的父 scope（预设层）列工具，含本会话已禁用的工具（`enabled=false`），便于重新勾选；`kind='plugin'` 的条目是插件工具组（`group` 为组名），`enabled` 由 `pluginTools` 判定 |
| 回收站 | `trash.list` / `trash.restore` / `trash.delete` / `trash.clear` | — / `{ ref }` / `{ ref }` / — | items / item / `{ ref }` / ok：条目种类含 `prompt` / `plan` / `layer`；`layer` 条目恢复回 `layers/`；`trash.delete` 永久删除单条快照，其余条目保留 |
| 数据 | `data.purge` | `{ confirm: 'DELETE' }` | `{ ok }` |

写操作在前端二次确认（自绘确认弹窗，宿主同样校验）。

## 6. Client UI

注册五处插槽（`src/client/**`）：

1. `sidebar.panellist`（id `dsh-prompt-scope`）：主界面左侧栏入口，注册图标组件；`label` 走 locale 动态求值，
   `order: 50` 排在插件(0)、自动化任务(10)、上下文洞察(20)、MCP连接器(40) 之后，「更多」之前。
2. `main`（key `dsh-prompt-scope`）：与左侧栏 id 对应的主内容面板，展示**完整管理界面**。左侧是
   按「内容 / 分发 / 维护」分组的导航——内容（人设档案、能力方案）、分发（作用域、指令来源、
   技能来源、MCP、插件工具）、维护（回收站）；右侧是当前页标题、说明与内容。侧栏底部常驻指标（配置层 /
   已接管 / 待清理）与数据目录（可复制完整路径），页头显示磁盘可写状态与刷新入口。
   指令来源（`agentsRoots`）与技能来源（补充发现的根、来源可见性）分开成页：前者决定往提示词里补
   哪些指令文件，后者决定模型能看到哪些技能；两者共用同一套「追加路径列表」区块（`PathList`）。
   指令来源页上半部分是按宿主读取顺序排列的来源卡片列表（`instructionSourceList()`：两条用户级根、
   项目链与 `.local` 覆盖层、会话内动态补读、本插件补充目录），字段与技能来源同构——符号写法、
   真实路径或解析原因、存量探测、读取的文件名——但**不提供排除勾选**：宿主照样按自己的规则读，
   本插件只能按文件做会话级减法（会话面板的 `AGENTS.md` 分区）。卡片的编号是 1 起的**读取序号**，
   既不是技能来源的 `rank`（100 起），也不是 system prompt 的「顺序值」（0 / 3050 / 10200）：
   宿主 `agent-instructions` 没有这两套编号，顺序只由发现遍历决定（见 `alignment-plan.md` §1.4）。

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

3. `plugins.bundle.config`（key `dsh-prompt-scope`）：插件卡片列表摘要与引导卡；卡片页提示从
   左侧栏进入，不承载管理页面（来源管理、人设档案等都在 `main` 面板里）。

   来源视图是卡片列表（`skillSourceRoots()`），按 rank 升序：每张卡片给出 rank、标签、符号位置、
   真实目录或解析原因、归属（DSH 扫描 / 本插件补充）、当前发现的技能数；当前有技能来自某个来源时
   用主色边框高亮整张卡片。卡片可点开「该来源的技能」悬浮面板查看全部技能及其真实路径（不推挤
   列表），页头右侧显示「已发现 N 个技能 / M 个来源」。`bundled` 由 `$DSH_BUNDLED_SKILL_DIR` 与
   各插件包内置 assets 组成，没有单一目录，按技能清单里的真实路径核对；解析不出来的来源给出原因
   而不是猜路径。

   rank 取自 DSH 源码：`skill-filesystem` 的 100/200/300/400/500、`dsh-skill` 的 `RUNTIME_RANK`=250
   与 `BUNDLED_SKILL_RANK`=600；本插件补充的 `openai-project`(150)、`openai-custom`(400) 插在
   语义最接近的档位之间。项目级来源（`project-dsh` / `project-agents` / `openai-project`）随会话
   cwd 变化；配置页没有会话时按中性根 `$DSH_HOME` 解析，可在能力方案编辑器填写「项目级技能解析
   目录」按工作区核查。

   能力方案编辑器里技能按来源分组展示（组标题与来源页同一套 rank），组头可一键全选/取消，组说明
   取自来源表的 `note`。

4. `conversation.input.left`（id `prompt-scope`）：输入框工具栏按钮，切换会话抽屉。
5. `shell.overlay`（id `prompt-scope`）：会话抽屉本体（root 级 frame-wide floating layer，
   `position: fixed` 相对视口，不受 composer 祖先 containing block 裁剪）——当前能力方案、
   提示词切换、技能勾选（按来源分组，组头全选/取消）、MCP server/工具勾选（勾选 server 即
   全选其下工具，取消即全不选）、「预览提示词」、恢复默认；切换能力方案时下方配置立即按
   「目标方案 + 三层**已保存**覆盖」预览（切换方案是整体选择，未保存的字段改动不参与预览，
   否则技能/MCP/AGENTS.md 会被旧改动覆盖、看起来像「切了方案却没反应」），点「预览提示词」
   按当前草稿预演保存后效果，满意才保存。
   草稿与已保存配置有差异时，底栏「保存到本会话」旁显示常驻「已修改，尚未保存」标签，
   且遮罩/右上角×/Esc 关闭均先弹「放弃未保存的修改？」确认（取消不关闭）；改动改回原值
   标签自动消失。「恢复默认」在既无 session 层又无未保存改动时禁用，点击后清除本会话配置
   并丢弃未保存草稿；确认文案按结果描述（「忘掉这个会话的设置，跟随工作区/全局配置或初始状态」），
   成功 toast 告知实际落点。
   **继承来源与只读边界**：会话未显式绑定方案时，方案下拉的第一项显示实际继承来源
   （工作区方案优先、全局方案兜底，都没有才显示「默认（不绑定）」），与下拉里显式选择
   的方案名区分；「当前生效 → 来源方案」同样显示继承来源。继承状态下下方配置（追加文本 /
   技能 / MCP / AGENTS.md）只读、保存按钮禁用，并提示「要调整请先选择一个会话域能力方案」；
   选中任一方案后解锁，切回继承项重新只读。工作区与全局都没有方案时没有可继承对象，
   下方可直接编辑（此时默认就是空配置）。解析规则见 `session-draft.ts` 的 `inheritedPlanOf()`。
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
  保存与恢复默认一并置灰。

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
完整的源码出处、用途与设计意图见 `docs/alignment-plan.md` §2.1「rank 与 order 是两套独立编号」。

注意「撤回」在 `docs/system-prompt-customization.md` §4 是核心概念，保留原文；两处措辞不同是
**有意的**：文档解释机制，界面描述结果。

## 7. 代码结构（职责边界）

| 目录 / 文件 | 职责 |
|---|---|
| `src/index.ts`、`src/config.ts`、`src/http.ts`、`src/storage.ts` | 插件装配、配置校验、管理路由分发与数据目录 |
| `src/runtime/**` | SessionRuntime（Agent 接管：agent scope 注册、提示词/技能/MCP 过滤；活性取自宿主注册表）、op 注册、技能来源表（`host-roots.ts`）与指令来源表（`instruction-roots.ts`）、补充发现、装配预览、插件工具来源推导（`plugin-inventory.ts`）与工具视图补齐（`tool-view.ts`） |
| `src/runtime/project-mcp.ts`、`src/runtime/project-mcp-runtime.ts` | 项目 `.mcp.json` 的纯函数解析/映射（stdio、streamable-http 静态 header、不支持项识别）与 Agent scope 级挂载（信任、自动连接、首轮等待、断开/回收） |
| `src/plugin-tools.ts` | 插件工具的命名规则：工具名 → 工具小组 → 伪 server `plugin:<组名>`（纯函数，store 校验与运行时采集共用） |
| `src/store/**`、`src/ops/**` | 数据模型与校验、文件存储、数据 schema 版本检测（`store/schema.ts`）、CRUD op |
| `src/client/**` | Web Client 槽位与组件、locale、样式、会话草稿推导、技能分组、插件工具分组（`plugin-groups.ts`） |
| `scripts/verify-client.mjs`、`scripts/acceptance/**` | Client 产物契约校验与真机验收 |
| `test/**` | 单元与契约测试 |

接口边界：`src/store/**` 导出纯函数式 store（构造时给 dataDir/config）；`src/ops/**` 只做入参校验与
store 调用；`src/runtime/**` 通过结构化 `StoreLike` 接口读数据，不 import 存储实现。

## 8. 硬性约束（来自需求书）

1. 不写 `~/.agents/**`、不改 profile 的 `cordis.patch.yml`、patch 只 insert 自己一行。
2. 源码与配置不含开发机绝对路径（测试也校验）。
3. 所有注册走 `ctx.effect`/`ctx.on`/`ctx.tools.register`，卸载无残留。
4. 不静默吞异常；写失败返回可读错误并保留原文件。
5. 服务端渲染/预览只读真实装配，不凭本地配置臆造。
6. 活性只问 `ctx.agents`，接管只问 `bindings`；两者不互相顶替，也不合并成单一布尔对外（§4.1）。
