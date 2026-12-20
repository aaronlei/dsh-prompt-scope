# 开发指南：DSH 可见范围与定制边界

> 适用范围：DeepSeek Harness **>=0.2.3-alpha.3 <0.4.0**（与 `package.json` 的 `engines.dsh` 一致），
> Node ≥ 22，web profile。源码核对基线：DSH checkout `dsh-v0.3.0-alpha.1`
> （`packages/core/system-prompt/src/index.ts`、`packages/skill/**`、`packages/mcp/**`、
> `packages/context/agent-instructions/**`）。
>
> 定位：本插件（及同类插件）的开发指南——DSH 侧模型可见什么、哪些位置可定制、改动如何撤回、
> 哪些边界不能碰。**实现契约见 `docs/design.md`，产品行为见 `docs/requirements.md`，
> 验收见 `docs/acceptance.md`**；本文不复述这三份文档的内容。

## 0. 这份指南回答什么

1. 模型每次请求实际看到哪些东西？——四条通道（§1）。
2. 这些东西的先后与胜负由什么决定？——三套互相独立的编号（§2）。
3. DSH 自己能读到哪些指令、技能与 MCP？——可见范围（§3）。
4. 第三方插件能改什么、不能改什么？——可定制面与盘点（§4）。
5. 改了之后如何正确撤回？——生命周期语义（§5）。
6. 哪些做法会破坏宿主或其他插件？——红线与约束（§6）。
7. 改完怎么验证？——验证清单（§7）。

核心设计原则：**提示词中的每个事实恰好有一个归属方。** 定制的边界就是「只贡献自己拥有的事实，
不改写别人拥有的事实」。身份归 DSH、persona 归部署、工具习惯归工具插件、MCP 段归各 server。

## 1. 模型可见的四条通道

系统提示词不是一段写死的字符串，而是由 `ctx.systemPrompt` 注册表在**每步模型调用前**装配出来的。

| 通道 | 编号表 | 消息角色 / 位置 | 写入与缓存 |
|---|---|---|---|
| 系统指令段 | `SECTION_ORDERS` | `system/message` | 段级增量：首次引入、变化时发替换通知、卸载后发退役通知；未变段保留在历史中，压缩后重建 |
| 运行时快照 | `CONTEXT_ORDERS` | `user/message`，`<system-reminder>` 框架，来源 `runtime-context` | 整份快照仅在变化或被压缩移除时重发；请求前经 `refreshContext()` 刷新，不进可缓存 system 文本 |
| 工作区/用户指令 | 无编号 | `user/message`，来源 `agent-instructions` 或普通 inbox 消息 | 由 `dsh-agent-instructions` 按文件链加载，有字节预算与刷新对账 |
| 工具 schema | `toolOrder`（第三序列） | 独立 wire 字段 | 每次组装由 provider 求值；`tools.restrict()` 可按作用域隐藏 |

注意：**消息角色 ≠ 作者**。前两条通道的内容都是插件/服务贡献的；`user` 只是传输角色，
不代表「用户写的话」。

## 2. 编号体系与位置纪律

### 2.1 `SECTION_ORDERS`：system 文本序列

源码：`packages/core/system-prompt/src/index.ts:192`（35 条，私有常量，不 export）。
「贡献方」列是 `getSectionOrder()` 的实际调用点（已排除 tests / client / node_modules）。

| 常量 = 编号 | 段名 / 用途 | 贡献方 | 定制含义 |
|---|---|---|---|
| `HARNESS_IDENTITY` = **−1000** | `harness:identity`，固定身份句 | `core/system-prompt` | 可配置关闭，不应改写 |
| `DEPLOYMENT_PERSONA_PREFIX` = **0** | `deployment:persona-prefix` | `core/system-prompt`（部署默认）、`preset/persona`、`subagent/subagent` | **主定制位**：配置或同名段覆盖；`complete: true` 也挂这里 |
| `PLAN_POLICY` = **500** | `plan:policy` | `plan/plan-mode` | 一方工作模式 |
| ↳ **501**（`PLAN_POLICY + 1`） | `plan:status` | 同上 | 同包内的偏移位，非独立常量 |
| `TEAM_POLICY` = **600** | `team:policy` | `team/tool-agent-team` | 一方工作模式 |
| `PTC_ONLY` = **800** | `tools:ptc-only` | `core/tool-executor-ptc` | 一方调用协议 |
| `FILE_REFERENCE` = **900** | `context:file-reference`，`@` 文件引用 | `context/file-reference-local` | 一方调用约定 |
| `TOOL_BASH` = **1000** | `tool:bash` | `shell/tool-bash` | 工具习惯 |
| `TOOL_PWSH` = **1010** | `tool:pwsh` | `shell/tool-pwsh` | 工具习惯 |
| `TOOL_READ` = **1100** | `tool:read` | `fs/tool-fs` | 文件工具习惯 |
| `TOOL_WRITE` = **1200** | `tool:write` | `fs/tool-fs` | 文件工具习惯 |
| `TOOL_EDIT` = **1300** | `tool:edit` | `fs/tool-fs` | 文件工具习惯 |
| `TOOL_APPLY_PATCH` = **1350** | `tool:apply_patch` | `fs/tool-fs` | 文件工具习惯 |
| `TOOL_GLOB` = **1400** | `tool:glob` | `fs/tool-fs-search` | 文件工具习惯 |
| `TOOL_GREP` = **1500** | `tool:grep` | `fs/tool-fs-search` | 文件工具习惯 |
| `TOOL_JOBS` = **1600** | `tool:jobs` | `jobs/tool-jobs` | 工具习惯 |
| `TOOL_PTY` = **1700** | `tool:pty` | `experimental/tool-terminal` | 工具习惯 |
| `TOOL_PTY_PANEL` = **1710** | `tool:pty-panel` | `experimental/terminal-panel` | 工具习惯 |
| `TOOL_WEB_SEARCH` = **2000** | `tool:web_search` | `web/tool-web` | 高阶工具习惯 |
| `TOOL_WEB_FETCH` = **2100** | `tool:web_fetch` | `web/tool-web` | 高阶工具习惯 |
| `TOOL_LSP` = **2200** | `tool:lsp` | `lsp/tool-lsp` | 高阶工具习惯 |
| `TOOL_SESSION_QUERY` = **2300** | `tool:session-query` | `experimental/tool-session-query` | 高阶工具习惯 |
| `TOOL_GOAL` = **2400** | `tool:goal` | `goal/tool-goal` | 高阶工具习惯 |
| `TOOL_SCHEDULE` = **2500** | `tool:schedule` | `schedule/tool-schedule` | 高阶工具习惯 |
| `TOOL_WORKFLOW` = **2600** | `tool:workflow` | `workflow/tool-workflow` | 高阶工具习惯 |
| `TOOL_RALPH` = **2700** | `tool:ralph` | `experimental/tool-ralph` | 高阶工具习惯 |
| `TOOL_SUBAGENT` = **2800** | `tool:subagent` | `subagent/tool-subagent` | 高阶工具习惯 |
| `TOOL_REPORT` = **2900** | 当前无注册 | **无** | **空号**，可回收利用，无模型可见影响 |
| `TOOL_COMPUTER_USE` = **3000** | `computer-use:*`、`browser-use:*` | `experimental/cua`、`experimental/computer-use-cua-driver-native`、`experimental/browser-use-stagehand-native` | 多个包同号并存，不同 `name` 按名字排序共存，不能整槽替换 |
| `MCP_SERVERS` = **3100** | `mcp:<server>`、`mcp:<server>:tools`、`mcp-resource-servers` | `mcp/mcp-client`、`mcp/mcp-resources`、`connector/linear`、`connector/notion`、`connector/tencent-docs` | 多贡献共享 order，可按 server 名过滤 |
| `TOOLS_SDK` = **5000** | `tools:sdk`，`run_code` 的 TS 绑定 | `core/tool-executor-ptc` | 生成协议，`interpolate: false` |
| `DELIVERABLE_FILE_REFERENCES` = **9000** | `ui:deliverable-file-references` | `deliverables/deliverable-file-references` | 一方最终输出义务 |
| `STRUCTURED_OUTPUT` = **9900** | `tool:structured_output` | `subagent/subagent` | 子 agent 作用域，一方独占 |
| `HARNESS_SOURCE` = **10000** | checkout 路径说明 | `context/harness-dev-context` | 一方本地环境说明 |
| `WEB_SURFACE` = **10100** | Web GUI 说明 | `context/harness-dev-context` | 一方本地环境说明 |
| `DEPLOYMENT_PERSONA_SUFFIX` = **10200** | `deployment:persona-suffix` | `core/system-prompt`（部署默认）、`preset/persona` | **主定制位**：配置或同名段覆盖 |

**仓库内自选的数字**（不经过具名表，仓库内实验插件直接写死的值）：

| 编号 | 段名 | 贡献方 | 说明 |
|---|---|---|---|
| **120** | `timeline:planning`（section）、`timeline:state`（context） | `experimental/timeline` | 自选数字，落在 `DEPLOYMENT_PERSONA_PREFIX`(0) 与 `PLAN_POLICY`(500) 之间的空隙 |
| **121** | `timeline:maintenance`（context） | `experimental/timeline` | 同上，紧邻 120 |

**本文列举的范围是宿主仓库内的 order**：具名表 + 仓库内插件自选的数字，两者都可静态核对。
宿主负值位置仅 `HARNESS_IDENTITY = -1000` 一个。表外的值不在本文范围。

排序规则：先按 `order` 升序，同号按 `name` 的码元序（locale 无关）。**编号不渲染进文本**；
纯改变间距不改内容，但改变相对顺序就是 model-visible 变更。

`SECTION_ORDERS` 与 `CONTEXT_ORDERS` 是两套独立序列，同一常量名（`HARNESS_SOURCE`、`WEB_SURFACE`）
在两张表中的数值不同（10000/200、10100/210），互不排序。

术语对照（本文与源码中的叫法）：

| 概念 | 源码 | 中文 | 适用场景 |
|---|---|---|---|
| 排序依据（数值） | `order` / numeric sort order | **顺序值** | 注册段时填的数；界面表头 |
| 编号体系（两张表） | `SECTION_ORDERS` / `CONTEXT_ORDERS` | 段顺序值 / 上下文顺序值分配表 | 讨论第一方编号规划 |
| 位置名（联合类型键） | `PromptSectionOrderName` / `PromptContextOrderName` | 段（上下文）位置名 | 仓库内部，`getSectionOrder()` 的参数 |
| 位置（概念） | placement / position | 位置 | 指「插在哪两个段之间」 |
| 段标识 | `name`（如 `deployment:persona-suffix`） | 段名 | 同名覆盖（最近作用域胜出） |

`order` 与 `name` 正交：前者决定拼接顺序，后者决定谁覆盖谁。外部插件**不引用**
`getSectionOrder()`（架构 Note 明确其为仓库内部位置）；本插件自选 `3050` 插在
`TOOL_COMPUTER_USE`(3000) 与 `MCP_SERVERS`(3100) 之间，符合「外部插件挑不冲突的数字」这一约定。

### 2.2 `CONTEXT_ORDERS`：user 快照序列

源码：同文件 `:234`（7 条）。

| 常量 = 编号 | 段名 / 内容 | 贡献方 | 可抑制性 |
|---|---|---|---|
| `WORKING_DIRECTORY` = **100** | `working-directory:current`，当前工作目录绝对路径 | `session/working-directory` | `required: true`，**不可抑制** |
| `SANDBOX_POLICY` = **110** | `sandbox:policy`，文件访问策略与可写根 | `sandbox/sandbox-policy` | 可选，可抑制 |
| `APPROVAL_POLICY` = **115** | `approval:policy`，审批开关与失败闭合语义 | `interaction/user-approval` | 可选，可抑制 |
| `SUBAGENT_DELEGATION` = **120** | `subagent:delegation`、`subagent:identity`、`tool:<name>:depth` 三贡献同号 | `subagent/subagent`、`subagent/tool-subagent`、`subagent/tool-subagent-control` | 其中 `subagent:identity` 为 `required` |
| `HARNESS_SOURCE` = **200** | checkout 具体路径 | `context/harness-dev-context` | 可选，可抑制 |
| `WEB_SURFACE` = **210** | Web GUI URL | `context/harness-dev-context` | 可选，可抑制 |
| `PLUGIN_CLIS` = **220** | 插件 CLI 绝对路径要求 | `connector/cli-account` | `required: true`，**不可抑制** |

仓库内自选的数字：`timeline:state` = **120**、`timeline:maintenance` = **121**
（`experimental/timeline`），与同名 section 用同一数字但属独立序列。

### 2.3 `toolOrder`：工具 schema 序列

独立于前两张表：决定模型工具清单的顺序，不参与任何文本拼接。必须含且仅含一个
`<unlisted-tools>` 占位；列了未注册的工具名会导致加载/组装失败。工具的实际可见性由
`tools.restrict({ deny })` 按作用域控制。

### 2.4 三套编号严禁混用

`rank`、`order`、读取序号都表示「数值大小决定先后」，但来自不同系统、服务不同目的、互不排序：

| 维度 | **rank** | **order** | **读取序号** |
|---|---|---|---|
| 所属系统 | skill 注册表（`ctx.skills`） | system prompt 装配（`ctx.systemPrompt`） | `dsh-agent-instructions` 的文件遍历 |
| 源码出处 | `packages/skill/skill/src/index.ts` 的 `SkillCandidate.rank`；根值在 `packages/skill/skill-filesystem/src/index.ts` 的 `PROJECT_DSH_RANK` 等常量 | `packages/core/system-prompt/src/index.ts` 的 `SECTION_ORDERS`(192) 与 `CONTEXT_ORDERS`(234) | 宿主 `discoverInstructionFiles` 的遍历顺序 |
| 本插件代码 | `src/runtime/host-roots.ts` 的 `RANK_*` 常量、`src/runtime/openai-skills.ts` 的 `rank` 字段 | `src/runtime/session-runtime.ts` 的 `PROFILE_SECTION` order 3050 | `src/runtime/instruction-roots.ts` 的 `STEP_*` |
| 数值举例 | `project-dsh`=100 … `bundled`=600、runtime=250 | `HARNESS_IDENTITY`=−1000、插件段=3050、`WEB_SURFACE`=10100 | 1、2、3…（由宽到窄） |
| 用途 | 同一层内技能重名时谁胜出（数值小者赢）；跨层不参与，近层直接赢 | 决定 system 段 / user 快照在最终提示词里的拼接顺序；同号再按段名的码元序 | 指令文件的读取与展示顺序 |
| 界面用词 | `rank 300`（就是 rank，不要写成 order） | 「顺序值」`0` / `3050` / `10200`（不译成「第几段」） | 「读取序号」1、2、3… |

补充：`SkillRegistry` 内部还有一个 `RegisteredProvider.order`（服务级单调递增注册序号），
它只是 **rank 打平时的次级 tiebreak**，属于 skill 系统，与 system prompt 的
`SECTION_ORDERS` 无关。三者的裁决优先级是：跨层远近 > 同层 rank > provider order > 本地发现序。

`SECTION_ORDERS`、`CONTEXT_ORDERS`、`toolOrder` 三条序列同样不可互换。

## 3. DSH 的可见范围

### 3.1 AGENTS.md（指令文件）

| 读取序号 | 位置 |
|---|---|
| 1 | `$DSH_HOME/AGENTS.md`（默认 `~/.dsh/AGENTS.md`） |
| 2 | `$DSH_AGENTS_HOME/AGENTS.md`（默认 `~/.agents/AGENTS.md`） |
| 3 | 项目根 → cwd 每层的 `AGENTS.md` / `CLAUDE.md` / `AGENTS.local.md` / `CLAUDE.local.md` |
| 4 | 会话内动态补读：模型经 fs 工具触达子目录时补读该目录的同组候选名 |
| 5 | 本插件补充目录（`extraAgentsRoots`，只读顶层，DSH 不读） |

- 项目根 = 最近的含 `.git` 目录；找不到则退化为 cwd。
- 同组内 trimmed 内容相同只渲染一次，靠前者赢。
- `maxBytes` 对 user-global 链与项目链各算一次（`standard` 预设为 65536）。
- 注入形态是 **durable user 消息**（`agent/pre-step`），不是 system-prompt 段；多文件拼进单个
  text block，段间以 `Instructions from: <displayPath>` 分隔；变化用 `Updated instructions from:`，
  删除或禁用用 `Instructions removed:`。
- `dshHome` / `agentsHome` 行字段被忽略，根由环境变量决定。
- 表中的 1/2/3 是**读取序号**（由宽到窄），不是技能 rank、也不是 system prompt 的「顺序值」——
  `agent-instructions` 没有这两套编号，顺序只由 `discoverInstructionFiles` 的遍历决定。管理界面
  「指令来源」页按同一序号展示，数据字段名用 `step`，不要写成 `rank` / `order`。

### 3.2 Skills 来源全景

下表按 rank 升序列出当前来源全景；`归属` 列区分 DSH 基线与本插件补充。rank 相同只表示同档，
不是来源冲突。

| rank | source | 路径 | 归属 |
|---:|---|---|---|
| 100 | `project-dsh` | `<项目根>/.dsh/skills` | DSH |
| 150 | `openai-project` | `<cwd 各层>/.agents/skills`（逐层到仓库根） | 本插件补充 |
| 200 | `project-agents` | `<项目根>/.agents/skills` | DSH |
| 250 | `runtime` | 无磁盘目录（其他插件通过 `ctx.skills.registerProvider()` 进程内注册） | DSH |
| 300 | `custom` | 预设行 `customSkillDirs`（含 `dsh-doc`） | DSH |
| 400 | `user-dsh` | `$DSH_HOME/skills` | DSH |
| 400 | `openai-custom` | `<本插件配置>/extraSkillRoots` + 「技能来源」页的「自定义根」 | 本插件补充 |
| 450 | `skill-market` | `<插件数据目录>/skills`（「Skills 市场」页安装的技能） | 本插件补充 |
| 500 | `user-agents` | `$DSH_AGENTS_HOME/skills`（默认 `~/.agents/skills`） | DSH |
| 600 | `bundled` | 插件包内置 assets（如 `@deepseek-ai/dsh-skill-office`）+ 可选的 `$DSH_BUNDLED_SKILL_DIR` | DSH |

`bundled` 来源没有单一目录：各插件包通过 `ctx.skills.registerProvider` 注册自己的内置技能
（`office` / `official-plugins` / `personalized-pages` 等），资源在该包内。`user-dsh` 与
`openai-custom` 同为 400，但来源标签不同、正常路径下共存；`skill-market` 位于 450，排在用户自定义根
之后、`user-agents` 之前。同名技能由宿主已发现者先占位，本插件跳过同名 custom 候选（已安装的
市场技能同样排在宿主的 `user-dsh` / `user-agents` 之后）。DSH **不读** `${CODEX_HOME}/skills`
与 `/etc/codex/skills`，插件同样不读。

同名技能按 registry 的分层与 rank 裁决（跨层近层赢；同层 rank 小者赢），来源标签以胜出者为准。

### 3.3 MCP 来源

| 来源 | 作用范围 |
|---|---|
| `mcp-manager` 的 `config.servers` | 整个 Host |
| 插件 `ctx.mcpManager.register()` | 注册插件存活期，Host 级 |
| 预设内直接插 `dsh-mcp-client` 行 | 该预设 scope |
| ACP 会话 `mcpServers` | 单个 agent scope |

进入模型三处：工具 schema（`mcp__<server>__<tool>`）、提示词段 `mcp:<server>` 与
`mcp:<server>:tools`（on-demand 目录，order 3100）、资源工具段。

接入方不止一种：本插件不假定 server 来自哪一方——可能是宿主配置、任意插件（含官方连接器插件）、
预设行或 ACP 会话，将来也可能是本插件自身的直接接入。本插件只按「宿主当前可见的 server 与工具」
工作，对来源没有假设。`on-demand` 时真实工具由 `McpToolLoader` 注册在每个 agent 独立的 scope，
模型先看到 `load_tools` 与目录段。

## 4. 可定制面与边界

### 4.1 配置层：不写代码

| 定制面 | 做法 | 对应编号 |
|---|---|---|
| 部署人格 | `dsh-system-prompt` 的 `personaPrefix` / `personaSuffix`；或挂 `@deepseek-ai/dsh-persona` | `DEPLOYMENT_PERSONA_PREFIX` = 0、`DEPLOYMENT_PERSONA_SUFFIX` = 10200 |
| 身份开关 | `includeHarnessIdentity: false`（仅兼容自带完整 system prompt 的部署） | `HARNESS_IDENTITY` = −1000 |
| 运行时上下文开关 | `includeRuntimeContext: false` / `suppressRuntimeContext()` | 只去掉可选 CONTEXT（110/115/120 部分/200/210），required 项保留 |
| 工具顺序 | `toolOrder` | 独立序列，不影响文本 |
| 项目规则 | 项目 `AGENTS.md` / `CLAUDE.md` / `*.local.md`，全局 `$DSH_HOME/AGENTS.md`、`$DSH_AGENTS_HOME/AGENTS.md` | 不在任何编号表中；user 消息通道，可配 `maxBytes` |

### 4.2 插件注册层：推荐的主力方式

通过 `ctx.systemPrompt.section({ name, order, text, interpolate, replacement, retirement })` 注册：

- `name`：稳定、带命名空间的标识（如 `prompt-scope:profile`），用于更新、重载、恢复与撤回识别；
- `order`：自己的有限数值。官方 cookbook 示例用 100/200，位于 `DEPLOYMENT_PERSONA_PREFIX` = 0
  与 `PLAN_POLICY` = 500 之间；也可用其他未占用值。**不要用算术「蹭」一方编号**，例如
  `getSectionOrder('MCP_SERVERS') - 100` = 3000，恰好等于 `TOOL_COMPUTER_USE` = 3000；
  同号按名字排序虽确定，但会与一方段交错，不是「紧邻 MCP」；
- `text`：字符串或 `(context) => string`。回调每次 `assemble()` 都执行（包括可能不被接受的候选
  步骤），必须**无副作用**；
- `interpolate: false`：**每个新段都显式设置**。默认 `true` 会替换 `{{name}}`，未知变量会抛错；
- `replacement` / `retirement`：变化/卸载时明确告诉模型哪些指令变了或不再适用。

作用域：`agent.ctx`（或本插件的 `createScope(pluginCtx, agent)`）注册的段只对该会话可见；
同名可遮蔽父级来源，兄弟作用域互不影响；`dispose` 后显露下一个活定义。

其他注册面：

- `ctx.systemPrompt.context()`：放随会话/进程变化的事实（cwd 类），走 user 快照；只有操作必需时
  才标 `required: true`；
- `ctx.systemPrompt.variable(name, provider)`：只注册自己拥有的事实，名字匹配 `[a-z][a-z0-9_]*`。
  **没有内置 `{{cwd}}`**，硬引用会在渲染前失败；目录请用 `WORKING_DIRECTORY` = 100 的快照；
- 工具语义写在工具 `description`；section 只放**跨调用习惯**，不要重复抄写工具说明；
- `system-prompt/assemble` waterfall：必须调用 `next()`；可按作用域过滤段/上下文/变量，
  作用域过滤由 `@deepseek-ai/dsh-scope` 处理。

### 4.3 本插件的落地形态

单一 `mode` 下拉无法表达「同时定制多个位置」，已废弃。现为三个可同时配置、各自独立的定制位：

| 位置 | 状态 | 运行时动作（同名 section 覆盖） | order |
|---|---|---|---|
| `deployment:persona-prefix` | 不动 / 去掉 / 自定义 | 不注册 / 注册同名空段 / 注册同名段带该位置正文 | 0 |
| `prompt-scope:profile` | 不填 / 填 | 不注册 / 注册自有段带正文 | 3050 |
| `deployment:persona-suffix` | 不动 / 去掉 / 自定义 | 同 prefix | 10200 |

「自定义/填」用官方 `dsh-persona` 范式（`text: config.prefix`）把正文写进该位置，而非填空隐藏——
这正是「定制位」正解。切回「不动/不填」时 dispose 注册，宿主原值由退役机制自动恢复。

其他通道的落地边界（实现细节见 `docs/design.md` §4）：

- **技能**：agent scope 注册 mask provider + 补充发现；读取走 `scopeParentOf(agent)`，
  避免读回自己的 mask；DSH 已覆盖的根不重复扫描。
- **MCP**：只对宿主已注册的 server 做会话级过滤（段置空、`tools.restrict`、`tools.guard`），
  不新增连接、不管理 OAuth。
- **指令文件**：会话级减法按 `Instructions from:` 前缀切段，**不改 `source` 字段**；
  追加目录由插件补发成 durable user 消息，形态与宿主一致。
- **插件工具**：与真实 MCP 分属独立子域，按工具小组折算成工具名走同一条 deny 通道。

### 4.4 可定制性完整盘点（对照 monorepo 源码核实）

> 依据：DSH 源码 checkout（与 §0 同版本约束）。
> 目的是澄清 §2.1 表格里「定制含义」一列的真实边界——编号表里有名字，
> 不等于该位置「可定制」。核实方式：全仓 `getSectionOrder()` 调用点、
> `SystemPrompt` 构造期注册、以及 `system-prompt/assemble` 的撤回/准入语义。

#### 4.4.1 三种完全不同的「定制」

1. **部署配置层**：改 `cordis.yml` / 插件配置，全局生效、不能按会话改。
2. **同名遮蔽层**（真正的「主定制位」）：在子 scope 用**同名** section 覆盖，最近 scope /
   同 scope 最新注册胜出；`dispose` 后显露下层旧定义。
3. **编号占位**：只在编号表与测试里出现、当前没有任何注册的空号——不是可定制位，只是可用编号。

关键机制：**order 只决定排序，同名才决定谁生效**。遮蔽靠「同名 + 更近 scope」，不是靠 order。

#### 4.4.2 `HARNESS_IDENTITY`（−1000）：只有全局开关，文本写死

`SystemPrompt` 构造期注册：

```ts
if (config.includeHarnessIdentity ?? true) {
  this.section({
    name: 'harness:identity',
    order: this.getSectionOrder('HARNESS_IDENTITY'),
    text: 'You are an AI agent powered by DeepSeek Harness.',
  })
}
```

- 文本写死，没有 `text(context)` 回调，也没有配置文本字段；唯一开关是 `includeHarnessIdentity: false`
  （README 明确：仅在兼容性部署拥有完整系统提示词时设 false）。
- 全仓无任何包用同名 section 覆盖它；测试把 `harness:identity` 当「每份装配都自带的内置项」。
- 技术上 agent scope 注册同名空段能遮蔽，但**属于越界**：身份句是 DSH 自称，归属方是宿主，
  不应按会话改写。

**结论**：可部署级关闭，不可按会话定制文本。

#### 4.4.3 `TOOL_REPORT`（2900）：空号，可回收利用但非稳定契约

- `TOOL_REPORT` 只在编号表与测试列表出现；
- 全仓无 `getSectionOrder('TOOL_REPORT')` 调用、无 `tool:report` 段、无 report 工具包。

**结论**：当前往 2900 注册自己的段不会顶掉任何东西，但它是**一方预留编号**——将来 DSH 若在
2900 注册真正的段，同号不同名只会按名字排序共存，顺序可能与己方段交错。回收利用可以，
别当成稳定契约。

#### 4.4.4 档位盘点

| 档位 | 位置 | 可定制性 | 源码依据 / 理由 |
|---|---|---|---|
| **部署配置** | `HARNESS_IDENTITY`(−1000) | 仅 `includeHarnessIdentity` 开关，文本写死 | `index.ts` 构造期注册；README：仅兼容性部署设 false |
| | `DEPLOYMENT_PERSONA_PREFIX`(0) / `SUFFIX`(10200) 默认文本 | `personaPrefix` / `personaSuffix` 配置 | 构造期注册 |
| | persona `complete` 标记 | `dsh-persona` 的 `complete` 配置 | `complete` 段在 waterfall 后强制独占恢复 |
| | runtime context 各项 | `includeRuntimeContext` / `suppressRuntimeContext()`；`required` 项（cwd、subagent identity、PLUGIN_CLIS）不可抑制 | 构造期注册与测试「retains required user context」 |
| | 工具顺序 | `toolOrder` 配置（独立序列，须含 `<unlisted-tools>`） | `validateToolOrder` |
| **同名遮蔽（主定制位）** | `deployment:persona-prefix`(0) / `suffix`(10200) | **可**：子 scope 注册同名 section | `dsh-persona`、`subagent/src/child-agent.ts`（官方自己按会话覆写 persona）、本插件 `syncPersonaShadow()` |
| | `plan:status`(501) | 同理可同名覆盖 | `plan-mode/src/index.ts` 在 500、501 各注册一条 |
| **共享 order（并存，按名过滤）** | `MCP_SERVERS`(3100) | 不可整槽替换；按 server 名置空/过滤 | `mcp-client`、`connector/*`、`mcp-resources` 共用此 order；本插件 waterfall 按 server 置空 |
| | `TOOL_COMPUTER_USE`(3000) | 同号不同名并存 | cua / browser-use-stagehand / computer-use-cua-driver-native 三个实验包同号 |
| | 高阶工具段（2800 等） | 每工具一名，按工具语义注册 | `tool-subagent`、`tool-workflow` 等 |
| **一方独占（不应改）** | 工具习惯段（1000–2700）、`DELIVERABLE_FILE_REFERENCES`(9000)、`STRUCTURED_OUTPUT`(9900)、`HARNESS_SOURCE`(10000)、`WEB_SURFACE`(10100) | 技术可遮蔽，但不应覆盖 | 承载工具协议与安全约定；工具已加载却遮蔽说明段 = 给了工具删说明书，且 `complete` 段在 waterfall 后强制恢复 |

#### 4.4.5 为什么这样设计

1. **所有权原则**：提示词中的每个事实恰好有一个归属方（见 §0）。身份归 DSH、persona 归部署、
   工具习惯归工具插件、MCP 段归各 server；正确边界是「只贡献自己拥有的事实」，因此只有
   persona 被设计成可同名覆盖的主定制位。
2. **撤回语义**：改文本发替换、空文本发撤回、dispose 发退役、waterfall 过滤对已准入段无效、
   `complete` 段在 waterfall 后强制恢复（见 §5）。这正是本插件「去掉」必须用同名空段
   （让生效定义不再带 `complete`）而非 waterfall 过滤的原因。
3. **编号纪律**：测试强制一方编号「整数、唯一、相邻至少差 10」，第三方须用自有有限编号
   （本插件选 3050，卡在 3000 与 3100 之间）；「蹭编号」会与一方段交错。

## 5. 生命周期与撤回语义

这是插件开发最容易踩的坑。术语范围：「撤回」指 DSH 协议层的动作（以空文本重新提交同名段，
使已准入指令作废），是面向插件开发者的准确用词；**不要把它带到用户界面**（界面用词见
`docs/design.md` §6.1）。

1. **首次引入**：新段只追加自己的文本；
2. **文本变化**：只发该段的替换通知；仅首尾空白变化不发更新；
3. **返回空文本**：仍注册但内容为空，会撤回该段指令；
4. **dispose 注册**：若无其他可见同名注册，且 Session 曾提交过该名字，则发 `retirement` 通知；
   新 Session 不会收到撤回；
5. **waterfall 中省略段**：⚠️ **不会改变已准入段已提交的指令**。首轮尚未准入时过滤等同于
   不注入；会话中途想撤回已准入的 persona，必须让该来源返回空文本（同名空段遮蔽）或使其
   注册失效触发退役，仅从 presentation 里 `filter` 掉是不够的；
6. **`complete` 段例外**：DSH 在 waterfall **之后**强制恢复生效的 `complete` 段，所以置空/过滤
   都无效；同名遮蔽让生效定义不再带 `complete` 才是可靠路径；
7. **压缩后**：下一次模型尝试按捕获的段提交完整重建，先前消息保留原位置直到重建。

本插件的落地方式：`remove` 在 agent scope 注册同名空段（`PERSONA_PREFIX_SECTION` = 0 /
`PERSONA_SUFFIX_SECTION` = 10200）；waterfall 对这两个名字以及禁用 MCP 段置空并保留段名，
使已准入指令被撤回。切回 `keep` 时 dispose 遮蔽段，宿主文本恢复并产生替换写入。
遮蔽段的注册/释放放在 `refresh()` 的工具限制早退之前，否则只切模式不会更新。

## 6. 安全红线与关键约束

### 6.1 红线

1. 不改 `SECTION_ORDERS` / `CONTEXT_ORDERS` 任何一方常量的数值；这是对 DSH 本身的仓库级变更
   （测试要求整数、唯一、相邻至少差 10；相对顺序变化需更新快照）。
2. 不用 `complete: true`（`DEPLOYMENT_PERSONA_PREFIX` = 0 上）：官方 cookbook 明确强烈不建议
   插件使用，它只保留给 `minimal` 预设；会压制 `500`–`10200` 之间所有其他插件指令。
3. 不用冲突文本覆盖一方安全规则：身份（−1000）、web 内容不可信（2000/2100）、退出码检查
   （1000/1010）、交付义务（9000/9900）、结构化输出（9900）。
4. 不抑制 required 上下文：`WORKING_DIRECTORY` = 100、`SUBAGENT_DELEGATION` = 120 中的
   `subagent:identity`、`PLUGIN_CLIS` = 220。
5. 不依赖 `{{cwd}}` 或不属于自己的变量；严格插值未知/无值变量直接抛错。
6. 不靠插件加载顺序解决同号冲突；给自己的段分配稳定的独立编号。
7. 不在 `text` 回调里改状态、发消息或启动请求；注册和组装本身不提交 Session 写入。
8. 不把 section 编号、context 编号、`toolOrder`、技能 rank、指令读取序号混为一谈。

### 6.2 本插件实现约束

- 技能读取**必须**走 `scopeParentOf(agent)`；传 `scope: agent` 会读回自己的 mask provider 并递归（已实测）。
- tools / systemPrompt 读取应传 `scope: agent`（插件零 `tools.register`，安全）。
- MCP 段名过滤必须先剥掉 `:tools` 后缀再比对 server 名，否则禁用 server 后目录段残留。
- `tools.restrict` 只接受全局可限制的名字；agent 自有 scope 的注册由 `tools.guard()` 兜底。
- AGENTS.md 减法**不改 `source` 字段**，否则宿主下一轮会重新注入。
- 技能补充发现只补 DSH 没有覆盖的根（cwd 逐层 `.agents/skills` 与自定义根），不重复扫描
  已覆盖根，避免来源标签冲突与同名覆盖。

## 7. 验证清单

- 在真实 Session 中检查 `system/message` 事件：首次只追加自己的段；改文本只发替换；卸载只发撤回；
  未变段不重发。
- 用真实装配验证预览（含保存前草稿预演）：`ctx.systemPrompt.assemble({ scope: agent, agent })` +
  `renderPrompt()`；确认 `AGENTS.md` 等 durable user 消息按来源补入。
- 对会话中途切换 `keep` / `remove` / `custom`、禁用/启用 MCP server、子 agent 继承三种场景，
  分别确认已准入段是否被正确撤回。
- 本仓库：`pnpm run typecheck`、`pnpm test`、`pnpm run test:client`；真机验收 `pnpm run accept`
  （隔离临时 profile）。验收条目见 `docs/acceptance.md`。
- 若改动 DSH 一方段（非本插件范围），非平凡 model-visible 变更还需更新 keyless 录制快照，
  并遵循 DSH 升级指南流程。

## 8. 参考资料

- DSH 源码编号表：`<dsh 源码>/packages/core/system-prompt/src/index.ts:192-246`
- 包参考：`<dsh 源码>/packages/core/system-prompt/README.zh.md`
- 跨包类型：`<dsh 源码>/docs/subsystems/system-prompt.zh.md`
- 官方插件教程：`<dsh 源码>/docs/cookbook/contributing-system-messages.zh.md`
- 技能子系统：`<dsh 源码>/docs/subsystems/skills.zh.md` §「本地发现优先级」
- workspace 指令：`<dsh 源码>/packages/context/agent-instructions/README.zh.md`
- 归属原则：`<dsh 源码>/.agents/notes/implemented/architecture/2026-07-05-prompt-variables-and-tool-guidance-ownership.zh.md`
- 集中稀疏编号决策：`<dsh 源码>/.agents/notes/archived/architecture/2026-08-25-sparse-first-party-prompt-section-orders.md`
- 本插件实现：`docs/design.md`；产品需求：`docs/requirements.md`；验收：`docs/acceptance.md`
