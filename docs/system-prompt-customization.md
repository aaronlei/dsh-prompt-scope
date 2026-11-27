# DSH 系统提示词定制指南（面向插件开发）

> 适用范围：DSH `>=0.2.2-rc.3 <0.3.0`（与 `package.json` 的 `engines.dsh` 一致）。
> 编号来源：`deepseek-harness/packages/core/system-prompt/src/index.ts:191-242`（`SECTION_ORDERS` 与 `CONTEXT_ORDERS`）。
> 本文总结系统提示词的组成、可定制面与不可触碰的边界，供本插件及同类插件的开发对照。

## 0. 一句话结论

系统提示词不是一段写死的字符串，而是由 `ctx.systemPrompt` 注册表在**每步模型调用前**装配出来的：

- `SECTION_ORDERS` → **system 指令段**（稳定、可缓存、增量写入 `system/message`）；
- `CONTEXT_ORDERS` → **user 角色的运行时快照**（易变、请求前刷新、写入 `user/message`，来源 `runtime-context`）；
- 工具 schema 是**独立的 wire 字段**（`toolOrder` 序列），不属于上述两者；
- `AGENTS.md` / `CLAUDE.md` 是**用户工作区指令**，由 `dsh-agent-instructions` 注入 `user/message`（来源 `agent-instructions`），也不属于 system 文本。

核心设计原则：**提示词中的每个事实恰好有一个归属方**。定制的边界就是"只贡献自己拥有的事实，不改写别人拥有的事实"。

## 1. 四条模型可见通道

| 通道 | 编号表 | 消息角色 / 位置 | 写入与缓存 |
|---|---|---|---|
| 系统指令段 | `SECTION_ORDERS` | `system/message` | 段级增量：首次引入、变化时发替换通知、卸载后发退役通知；未变段保留在历史中，压缩后重建 |
| 运行时快照 | `CONTEXT_ORDERS` | `user/message`，`<system-reminder>` 框架，来源 `runtime-context` | 整份快照仅在变化或被压缩移除时重发；请求前经 `refreshContext()` 刷新，不进可缓存 system 文本 |
| 工作区/用户指令 | 无编号 | `user/message`，来源 `agent-instructions` 或普通 inbox 消息 | 由 `dsh-agent-instructions` 按文件链加载，有字节预算与刷新对账 |
| 工具 schema | `toolOrder`（第三序列） | 独立 wire 字段 | 每次组装由 provider 求值；`tools.restrict()` 可按作用域隐藏 |

注意：**消息角色 ≠ 作者**。前两条通道的内容都是插件/服务贡献的；`user` 只是传输角色，不代表"用户写的话"。

## 2. 编号总表（对照源码）

### 2.1 `SECTION_ORDERS`：system 文本序列

源码：`packages/core/system-prompt/src/index.ts:191`（35 条，私有常量，不 export）。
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

`SECTION_ORDERS` 与 `CONTEXT_ORDERS` 是两套独立序列，同一常量名（`HARNESS_SOURCE`、`WEB_SURFACE`）
在两张表中的数值不同（10000/200、10100/210），互不排序。

排序规则：先按 `order` 升序，同号按 `name` 的码元序（locale 无关）。**编号不渲染进文本**；纯改变间距不改内容，但改变相对顺序就是 model-visible 变更。

术语对照（本文与源码中的叫法）：

| 概念 | 源码 | 中文 | 适用场景 |
|---|---|---|---|
| 排序依据（数值） | `order` / numeric sort order | **顺序值** | 注册段时填的数；界面表头 |
| 编号体系（两张表） | `SECTION_ORDERS` / `CONTEXT_ORDERS` | 段顺序值 / 上下文顺序值分配表 | 讨论第一方编号规划 |
| 位置名（联合类型键） | `PromptSectionOrderName` / `PromptContextOrderName` | 段（上下文）位置名 | 仓库内部，`getSectionOrder()` 的参数 |
| 位置（概念） | placement / position | 位置 | 指「插在哪两个段之间」 |
| 段标识 | `name`（如 `deployment:persona-suffix`） | 段名 | 同名覆盖（最近作用域胜出） |

`order` 与 `name` 正交：前者决定拼接顺序，后者决定谁覆盖谁。外部插件**不引用** `getSectionOrder()`
（架构 Note 明确其为仓库内部位置）；本插件自选 `3050` 插在 `TOOL_COMPUTER_USE`(3000) 与
`MCP_SERVERS`(3100) 之间，符合「外部插件挑不冲突的数字」这一约定。

### 2.2 `CONTEXT_ORDERS`：user 快照序列

源码：同文件 `:233`（7 条）。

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

同名常量出现在两张表中（如 `HARNESS_SOURCE`）是**两个独立序列的独立位置**：section 是 10000，context 是 200，彼此不交叉排序。

### 2.3 三条序列不可互换

- `SECTION_ORDERS`：system 文本的顺序；
- `CONTEXT_ORDERS`：快照内部的顺序；
- `toolOrder`：工具 schema 的顺序，必须含且仅含一个 `<unlisted-tools>`，列了未注册工具名会加载/组装失败。

## 3. 可定制面（按成本从低到高）

### 3.1 配置层：不写代码

| 定制面 | 做法 | 对应编号 |
|---|---|---|
| 部署人格 | `dsh-system-prompt` 的 `personaPrefix` / `personaSuffix`；或挂 `@deepseek-ai/dsh-persona` | `DEPLOYMENT_PERSONA_PREFIX` = 0、`DEPLOYMENT_PERSONA_SUFFIX` = 10200 |
| 身份开关 | `includeHarnessIdentity: false`（仅兼容自带完整 system prompt 的部署） | `HARNESS_IDENTITY` = −1000 |
| 运行时上下文开关 | `includeRuntimeContext: false` / `suppressRuntimeContext()` | 只去掉可选 CONTEXT（110/115/120 部分/200/210），required 项保留 |
| 工具顺序 | `toolOrder` | 独立序列，不影响文本 |
| 项目规则 | 项目 `AGENTS.md` / `CLAUDE.md` / `*.local.md`，全局 `$DSH_HOME/AGENTS.md`、`$DSH_AGENTS_HOME/AGENTS.md` | 不在任何编号表中；user 消息通道，可配 `maxBytes` |

### 3.2 插件注册层：推荐的主力方式

通过 `ctx.systemPrompt.section({ name, order, text, interpolate, replacement, retirement })` 注册：

- `name`：稳定、带命名空间的标识（如 `prompt-scope:profile`），用于更新、重载、恢复与撤回识别；
- `order`：自己的有限数值。官方 cookbook 示例用 100/200，位于 `DEPLOYMENT_PERSONA_PREFIX` = 0 与 `PLAN_POLICY` = 500 之间；也可用其他未占用值。**不要用算术"蹭"一方编号**，例如 `getSectionOrder('MCP_SERVERS') - 100` = 3000，恰好等于 `TOOL_COMPUTER_USE` = 3000；同号按名字排序虽确定，但会与一方段交错，不是"紧邻 MCP"；
- `text`：字符串或 `(context) => string`。回调每次 `assemble()` 都执行（包括可能不被接受的候选步骤），必须**无副作用**；
- `interpolate: false`：**每个新段都显式设置**。默认 `true` 会替换 `{{name}}`，未知变量会抛错；
- `replacement` / `retirement`：变化/卸载时明确告诉模型哪些指令变了或不再适用。

作用域：`agent.ctx`（或本插件的 `createScope(pluginCtx, agent)`）注册的段只对该会话可见；同名可遮蔽父级来源，兄弟作用域互不影响；`dispose` 后显露下一个活定义。

其他注册面：

- `ctx.systemPrompt.context()`：放随会话/进程变化的事实（cwd 类），走 user 快照；只有操作必需时才标 `required: true`；
- `ctx.systemPrompt.variable(name, provider)`：只注册自己拥有的事实，名字匹配 `[a-z][a-z0-9_]*`。**没有内置 `{{cwd}}`**，硬引用会在渲染前失败；目录请用 `WORKING_DIRECTORY` = 100 的快照；
- 工具语义写在工具 `description`；section 只放**跨调用习惯**，不要重复抄写工具说明；
- `system-prompt/assemble` waterfall：必须调用 `next()`；可按作用域过滤段/上下文/变量，作用域过滤由 `@deepseek-ai/dsh-scope` 处理。

### 3.3 本插件的落地位置

| 机制 | 源码 | 对应编号/常量 |
|---|---|---|
| 提示词档案段 `prompt-scope:profile` | `install()` 中 `PROFILE_SECTION` | 自有 order **3050**（`TOOL_COMPUTER_USE` 3000 与 `MCP_SERVERS` 3100 之间），不与一方段撞号 |
| `system-prompt/assemble` 处理 | `install()` waterfall → `filterPresentation()` / `hiddenSection()` | 禁用 server 的 `mcp:<server>` / `mcp:<server>:tools` 段**置空而非删除**，保留名字让 DSH 发出撤回写入（`MCP_SERVERS` = 3100） |
| 共享资源 server 名单过滤 | `filterPresentation()` → `filterMcpResourceSection()` | `mcp-resource-servers` 是共享段（同用 `MCP_SERVERS` = 3100），server 名在正文的 JSON 数组里；按会话禁用名单移除 server，名单为空时整段置空，保留段名以正确撤回已准入指令 |
| `replace` 人设遮蔽 | `install()` 中 `syncPersonaShadow()`（由 `refresh()` 同步）+ `filterPresentation()` 兜底 | agent scope 同名空段遮蔽 `PERSONA_PREFIX_SECTION`（0）/ `PERSONA_SUFFIX_SECTION`（10200），去掉宿主 `complete` 标记；waterfall 对同名段置空兜住注册顺序差异 |
| 工具隐藏与兜底 | `refresh()` 中 `tools.restrict()`、`scoped.tools.guard()` | 工具 schema 走 `toolOrder` 序列，不在 presentation 里；共享资源工具（3 个）按 `server` 参数在 agent scope guard 中拒绝，绕过 `mcp__<server>__` 命名规则 |
| 保存前预览 | `src/runtime/inspect.ts` 的 `mcpCatalog()` / `previewPrompt()`；`src/runtime/session-runtime.ts` 的 `withDraftConfig()` | 调真实 `assemble({ scope: agent, agent })` + `renderPrompt()`，不凭本地配置臆造；草稿预览时装配期临时把 `effective()` 指向草稿（不写会话层），让预览所见即保存后所得 |
| AGENTS.md 会话级减法 | `src/runtime/session-runtime.ts` 的 `install()` → `agent/pre-step` → `filterInstructionMessages()` | 属于 user 消息通道；按前缀切分同一 text block，且**不改 source 字段**，保住宿主 baseline 对账 |
| 生命周期 | 全部注册走 scope/effect | Agent/插件卸载即回收 |

### 3.4 可定制面盘点（对照 monorepo 源码核实）

> 依据：`deepseek-harness` 源码 checkout（与 §0 同版本约束）。
> 目的是澄清 §2.1 表格里"定制含义"一列的真实边界——编号表里有名字，
> 不等于该位置"可定制"。核实方式：全仓 `getSectionOrder()` 调用点、
> `SystemPrompt` 构造期注册、以及 `system-prompt/assemble` 的撤回/准入语义。

#### 3.4.1 三种完全不同的"定制"

§2.1 的格子实际混合了三类东西，不能一概而论：

1. **部署配置层**：改 `cordis.yml` / 插件配置，全局生效、不能按会话改。
2. **同名遮蔽层**（真正的"主定制位"）：在子 scope 用**同名** section 覆盖，最近 scope / 同 scope 最新注册胜出；`dispose` 后显露下层旧定义。
3. **编号占位**：只在编号表与测试里出现、当前没有任何注册的空号——不是可定制位，只是可用编号。

关键机制：**order 只决定排序，同名才决定谁生效**。遮蔽靠"同名 + 更近 scope"，不是靠 order。

#### 3.4.2 `HARNESS_IDENTITY`（−1000）：只有全局开关，文本写死

`SystemPrompt` 构造期注册（monorepo 源码 `packages/core/system-prompt/src/index.ts:509-519`）：

```ts
if (config.includeHarnessIdentity ?? true) {
  this.section({
    name: 'harness:identity',
    order: this.getSectionOrder('HARNESS_IDENTITY'),
    text: 'You are an AI agent powered by DeepSeek Harness.',
  })
}
```

- 文本写死，没有 `text(context)` 回调，也没有配置文本字段；唯一开关是 `includeHarnessIdentity: false`（README 明确：仅在兼容性部署拥有完整系统提示词时设 false）。
- 全仓无任何包用同名 section 覆盖它；测试把 `harness:identity` 当"每份装配都自带的内置项"（`BUILT_IN` 常量）。
- 技术上 agent scope 注册同名空段能遮蔽，但**属于越界**：身份句是 DSH 自称，归属方是宿主，不应按会话改写。

**结论**：可部署级关闭，不可按会话定制文本。

#### 3.4.3 `TOOL_REPORT`（2900）：空号，可回收利用但非稳定契约

- `TOOL_REPORT` 只在编号表（`index.ts:218`）与测试列表（`tests/system-prompt.spec.ts:23`）出现；
- 全仓无 `getSectionOrder('TOOL_REPORT')` 调用、无 `tool:report` 段、无 report 工具包（grep 命中的只是测试里名为 "report" 的文件）。

**结论**：当前往 2900 注册自己的段不会顶掉任何东西，但它是**一方预留编号**——将来 DSH 若在 2900 注册真正的段，同号不同名只会按名字排序共存，顺序可能与己方段交错。回收利用可以，别当成稳定契约。

#### 3.4.4 完整盘点

| 档位 | 位置 | 可定制性 | 源码依据 / 理由 |
|---|---|---|---|
| **部署配置** | `HARNESS_IDENTITY`(−1000) | 仅 `includeHarnessIdentity` 开关，文本写死 | `index.ts:513-518`；README：仅兼容性部署设 false |
| | `DEPLOYMENT_PERSONA_PREFIX`(0) / `SUFFIX`(10200) 默认文本 | `personaPrefix` / `personaSuffix` 配置 | `index.ts:520-530` 构造期注册 |
| | persona `complete` 标记 | `dsh-persona` 的 `complete` 配置 | `dsh-persona/lib/index.js`；`complete` 段在 waterfall 后强制独占恢复 |
| | runtime context 各项 | `includeRuntimeContext` / `suppressRuntimeContext()`；`required` 项（cwd、subagent identity、PLUGIN_CLIS）不可抑制 | `index.ts:531`、测试"retains required user context" |
| | 工具顺序 | `toolOrder` 配置（独立序列，须含 `<unlisted-tools>`） | `validateToolOrder` |
| **同名遮蔽（主定制位）** | `deployment:persona-prefix`(0) / `suffix`(10200) | **可**：子 scope 注册同名 section | `dsh-persona`、`subagent/src/child-agent.ts:219`（官方自己按会话覆写 persona）、本插件 `syncPersonaShadow()` |
| | `plan:status`(501) | 同理可同名覆盖 | `plan-mode/src/index.ts` 在 500、501 各注册一条 |
| **共享 order（并存，按名过滤）** | `MCP_SERVERS`(3100) | 不可整槽替换；按 server 名置空/过滤 | `mcp-client`、`connector/*`、`mcp-resources` 共用此 order；本插件 waterfall 按 server 置空 |
| | `TOOL_COMPUTER_USE`(3000) | 同号不同名并存 | cua / browser-use-stagehand / computer-use-cua-driver-native 三个实验包同号 |
| | 高阶工具段（2800 等） | 每工具一名，按工具语义注册 | `tool-subagent`、`tool-workflow` 等 |
| **一方独占（不应改）** | 工具习惯段（1000–2700）、`DELIVERABLE_FILE_REFERENCES`(9000)、`STRUCTURED_OUTPUT`(9900)、`HARNESS_SOURCE`(10000)、`WEB_SURFACE`(10100) | 技术可遮蔽，但不应覆盖 | 承载工具协议与安全约定（web 内容不可信、退出码检查、结构化输出等）；工具已加载却遮蔽说明段 = 给了工具删说明书，且 `complete` 段在 waterfall 后强制恢复 |

#### 3.4.5 为什么这样设计

1. **所有权原则**：提示词中的每个事实恰好有一个归属方（见 §0）。身份归 DSH、persona 归部署、工具习惯归工具插件、MCP 段归各 server；正确边界是"只贡献自己拥有的事实"，因此只有 persona 被设计成可同名覆盖的主定制位。
2. **撤回语义**：改文本发替换、空文本发撤回、dispose 发退役、waterfall 过滤对已准入段无效、`complete` 段在 waterfall 后强制恢复（见 §4 与安装版 `system-prompt/lib/index.js:383-410`）。这正是本插件 `replace` 必须用同名空段（让生效定义不再带 `complete`）而非 waterfall 过滤的原因。
3. **编号纪律**：测试强制一方编号"整数、唯一、相邻至少差 10"（`tests/system-prompt.spec.ts:158-167`），第三方须用自有有限编号（本插件选 3050，卡在 3000 与 3100 之间）；"蹭编号"会与一方段交错。

#### 3.4.6 本插件的最终落地形态（三段定制位）

单一 `mode` 下拉无法表达"同时定制多个位置"，已废弃。现改为三个可同时配置、各自独立的定制位：

| 位置 | 状态 | 运行时动作（同名 section 覆盖） |
|---|---|---|
| `deployment:persona-prefix` (0) | 不动 / 去掉 / 自定义 | 不注册 / 注册同名空段 / 注册同名段带该位置正文 |
| `prompt-scope:profile` (3050) | 不填 / 填 | 不注册 / 注册自有段带正文 |
| `deployment:persona-suffix` (10200) | 不动 / 去掉 / 自定义 | 同 prefix |

"自定义/填"用官方 `dsh-persona` 范式（`text: config.prefix`）把正文写进该位置，而非填空隐藏——
这正是 §3.4 反复强调的"定制位"正解。切回"不动/不填"时 dispose 注册，宿主原值由退役机制自动恢复。
order 无须独占：官方明确外部插件可用任意有限数字，同号按名字确定性排序（见 §3.4.5 编号纪律）。

## 4. 生命周期语义：如何正确"撤回"

这是插件开发最容易踩的坑：

> **术语范围**：本节「撤回」指 DSH 协议层的动作（以空文本重新提交同名段，使已准入指令作废），
> 是面向插件开发者的准确用词。**不要把它带到用户界面**：使用者未必了解 DSH 内部机制，
> 界面上的「去掉」应写成「此位置留空，不再发送内容」这类结果描述。
> 分层原则见 `docs/design.md` §0，界面用词对照见 §6.1。

1. **首次引入**：新段只追加自己的文本；
2. **文本变化**：只发该段的替换通知；仅首尾空白变化不发更新；
3. **返回空文本**：仍注册但内容为空，会撤回该段指令；
4. **dispose 注册**：若无其他可见同名注册，且 Session 曾提交过该名字，则发 `retirement` 通知；新 Session 不会收到撤回；
5. **waterfall 中省略段**：⚠️ **不会改变已准入段已提交的指令**（`packages/core/system-prompt/README.zh.md:131`）。首轮尚未准入时过滤等同于不注入；会话中途想撤回已准入的 persona，必须让该来源返回空文本（同名空段遮蔽）或使其注册失效触发退役，仅从 presentation 里 `filter` 掉是不够的。

> 本插件的落地方式：`replace` 模式在 agent scope 注册两个同名空段（`PERSONA_PREFIX_SECTION` = 0 / `PERSONA_SUFFIX_SECTION` = 10200）；waterfall 对这两个名字以及禁用 MCP 段置空并保留段名，使已准入指令被撤回。切回 `append` 时 dispose 遮蔽段，宿主文本恢复并产生替换写入。遮蔽段的注册/释放放在 `refresh()` 的工具限制早退之前，否则只切模式不会更新。

6. **`complete` 段例外**：DSH 在 waterfall **之后**强制恢复生效的 `complete` 段（`system-prompt/src/index.ts:806-809`），所以置空/过滤都无效；同名遮蔽让生效定义不再带 `complete` 才是可靠路径。
7. **压缩后**：下一次模型尝试按捕获的段提交完整重建，先前消息保留原位置直到重建。

## 5. 安全红线

1. 不改 `SECTION_ORDERS` / `CONTEXT_ORDERS` 任何一方常量的数值；这是对 DSH 本身的仓库级变更（测试要求整数、唯一、相邻至少差 10；相对顺序变化需更新快照）。
2. 不用 `complete: true`（`DEPLOYMENT_PERSONA_PREFIX` = 0 上）：官方 cookbook 明确强烈不建议插件使用，它只保留给 `minimal` 预设；会压制 `500`–`10200` 之间所有其他插件指令。
3. 不用冲突文本覆盖一方安全规则：身份（−1000）、web 内容不可信（2000/2100）、退出码检查（1000/1010）、交付义务（9000/9900）、结构化输出（9900）。
4. 不抑制 required 上下文：`WORKING_DIRECTORY` = 100、`SUBAGENT_DELEGATION` = 120 中的 `subagent:identity`、`PLUGIN_CLIS` = 220。
5. 不依赖 `{{cwd}}` 或不属于自己的变量；严格插值未知/无值变量直接抛错。
6. 不靠插件加载顺序解决同号冲突；给自己的段分配稳定的独立编号。
7. 不在 `text` 回调里改状态、发消息或启动请求；注册和组装本身不提交 Session 写入。
8. 不把 section 编号、context 编号、`toolOrder` 混为一谈；不同序列的数字互不相干。

## 6. 验证清单

- 在真实 Session 中检查 `system/message` 事件：首次只追加自己的段；改文本只发替换；卸载只发撤回；未变段不重发。
- 用真实装配验证预览（含保存前草稿预演）：`ctx.systemPrompt.assemble({ scope: agent, agent })` + `renderPrompt()`；确认 `AGENTS.md` 等 durable user 消息按来源补入。
- 对会话中途切换 `append` / `replace`、禁用/启用 MCP server、子 agent 继承三种场景，分别确认已准入段是否被正确撤回。
- 本仓库：`pnpm run typecheck`、`pnpm test`、`pnpm run test:client`；真机验收 `pnpm run accept`（隔离临时 profile）。
- 若改动 DSH 一方段（非本插件范围），非平凡 model-visible 变更还需更新 keyless 录制快照并遵循升级指南流程。

## 7. 参考资料

- DSH 源码编号表：`deepseek-harness/packages/core/system-prompt/src/index.ts:191-242`
- 包参考：`deepseek-harness/packages/core/system-prompt/README.zh.md`
- 跨包类型：`deepseek-harness/docs/subsystems/system-prompt.zh.md`
- 官方插件教程：`deepseek-harness/docs/cookbook/contributing-system-messages.zh.md`
- workspace 指令：`deepseek-harness/packages/context/agent-instructions/README.zh.md`
- 归属原则：`deepseek-harness/.agents/notes/implemented/architecture/2026-07-05-prompt-variables-and-tool-guidance-ownership.zh.md`
- 集中稀疏编号决策：`deepseek-harness/.agents/notes/archived/architecture/2026-08-25-sparse-first-party-prompt-section-orders.md`
- 本插件实现契约：`docs/design.md`、`docs/requirements.md`、`docs/acceptance.md`
