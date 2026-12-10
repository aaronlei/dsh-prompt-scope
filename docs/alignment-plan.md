# 读取范围与能力边界（历史规划记录）

> **状态：历史规划记录（0.2.3 之前）。** 本文件描述旧的选择模型（`servers` 非空=白名单、
> 插件工具复用同一选择模型）；该模型已被 0.2.3 的 `mcp` + `pluginTools` 两个独立子域与显式
> `mode: "all" | "only"` 取代。当前行为以 `docs/design.md` 与 `docs/requirements.md` 为准，
> 本文件仅保留作为演进记录，不再逐条维护。
>
> **目标**：DSH 能读到的 AGENTS.md / skills / MCP，插件都能看到并能管理；DSH 读不到的，插件默认也不读。
> **MCP 例外**：插件不接入 MCP，只对宿主已注册的 server 做会话级过滤，并在只读页面里展示接入情况。

## 1. 判定标准

- 默认配置下，插件面板列出的技能集合 **⊇** 宿主 `skill-catalog`，`source` 标签逐条一致。
- `minimal` 这类宿主不挂 `skill-filesystem` / `agent-instructions` 的预设下，插件同样列不出技能与 AGENTS.md。
- 宿主可见的每个 MCP server / 工具都能在会话面板里按会话禁用（只做过滤，不新增连接）。
- 不设"是否读某目录"的开关：默认行为即 DSH 行为，无 Codex 开关。
- 用户可额外添加多个 skills 目录与 AGENTS.md 指令目录（只增不减，默认集合不可剔除）；MCP 目录不支持。

## 2. DSH 的可见范围

### 2.1 分层与裁决

```
global 层（host 行）
  └── 预设 scope 层（Agent 预设内的行，按会话绑定）
        └── agent scope 层（会话自己的注册）
```

同名裁决分两步，顺序不可颠倒：

1. **跨层：近的赢**，rank 不参与。
2. **同层：rank 小者赢**，再按 provider 注册序、发现序。

MCP 例外：无 rank，同一 scope 内重名直接报错。

> web profile 中宿主级 `skill-filesystem` 与 `agent-instructions` 均为 `disabled: true`，
> 磁盘技能与 AGENTS.md 全在预设层；插件通过预设父 scope 读取。

#### ⚠️ rank 与 order 是两套独立编号，严禁混用

这两个词在 DSH 里都表示"数值大小决定先后"，但**来自不同源码、服务不同系统、互不排序**。
技能来源优先级一律用 rank，system prompt 拼接顺序一律用 order，两者不可互换：

| 维度 | **rank** | **order** |
|---|---|---|
| 所属系统 | skill 注册表（`ctx.skills`） | system prompt 装配（`ctx.systemPrompt`） |
| 源码出处 | `packages/skill/skill/src/index.ts` 的 `SkillCandidate.rank`（第 82 行）；根值在 `packages/skill/skill-filesystem/src/index.ts` 的 `PROJECT_DSH_RANK` 等常量（第 36-40 行） | `packages/core/system-prompt/src/index.ts` 的 `SECTION_ORDERS`（第 191 行）与 `CONTEXT_ORDERS`（第 233 行） |
| 本插件代码 | `src/runtime/host-roots.ts` 的 `RANK_*` 常量、`src/runtime/openai-skills.ts` 的 `rank` 字段 | `src/runtime/session-runtime.ts` 的 `PROFILE_SECTION` order 3050、`getSectionOrder(...)` |
| 数值举例 | `project-dsh`=100 … `bundled`=600、runtime=250 | `HARNESS_IDENTITY`=−1000、`DEPLOYMENT_PERSONA_PREFIX`=0、插件段=3050、`WEB_SURFACE`=10100 |
| 用途 | 同一层内**技能重名**时谁胜出（数值小者赢）；跨层不参与，近层直接赢 | 决定 system 段 / user 快照在最终提示词里的**拼接顺序**；同号再按段名的码元序 |
| 设计意图 | 让"来源的优先级"成为可声明的静态属性：项目级 > 自定义 > 用户级 > 随包级；不依赖注册时序 | 让各贡献方用稀疏、稳定的数字自由占位，互不争抢连续序号；外部插件挑不冲突的值即可 |
| 是否渲染进提示词 | 否（只是裁决元数据） | 否（只是拼接依据） |
| 界面用词 | `rank 300`（就是 rank，不要写成 order） | 「顺序值」`0` / `3050` / `10200`（不译成"第几段"） |

补充：`SkillRegistry` 内部还有一个 `RegisteredProvider.order`（同文件第 316 行，服务级单调递增注册序号），
它只是 **rank 打平时的次级 tiebreak**（"provider registration order"），同样属于 skill 系统，
与 system prompt 的 `SECTION_ORDERS` 无关。三者的裁决优先级是：跨层远近 > 同层 rank > provider order > 本地发现序。

补充：指令文件的读取顺序是**第三类编号**（1、2、3…，纯序号），既不属于 skill 的 rank，
也不属于 system prompt 的 order，见 §2.2。

相关权威文档：DSH 官方 `docs/subsystems/skills.zh.md` §"本地发现优先级"（表头就是 Rank）；
本仓库 `docs/system-prompt-customization.md` §2（编号总表）。

### 2.2 AGENTS.md

| 顺序 | 位置 |
|---|---|
| 1 | `$DSH_HOME/AGENTS.md`（默认 `~/.dsh/AGENTS.md`） |
| 2 | `$DSH_AGENTS_HOME/AGENTS.md`（默认 `~/.agents/AGENTS.md`） |
| 3 | 项目根 → cwd 每层的 `AGENTS.md` / `CLAUDE.md` / `AGENTS.local.md` / `CLAUDE.local.md` |

- 项目根 = 最近的含 `.git` 目录；找不到则退化为 cwd。
- 同组内 trimmed 内容相同只渲染一次，靠前者赢。
- `maxBytes` 对 user-global 链与项目链各算一次（`standard` 预设为 65536）。
- 注入形态是 **durable user 消息**（`agent/pre-step`），不是 system-prompt 段；多文件拼进单个 text block，
  段间以 `Instructions from: <displayPath>` 分隔。
- `dshHome` / `agentsHome` 行字段被忽略，根由环境变量决定。
- 表中的 1/2/3 是**读取序号**（由宽到窄），不是技能 rank、也不是 system prompt 的「顺序值」——
  `agent-instructions` 没有这两套编号，顺序只由 `discoverInstructionFiles` 的遍历决定。管理界面
  「指令来源」页按同一序号展示，数据字段名用 `step`，不要写成 `rank` / `order`。

### 2.3 Skills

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
| 500 | `user-agents` | `$DSH_AGENTS_HOME/skills`（默认 `~/.agents/skills`） | DSH |
| 600 | `bundled` | 插件包内置 assets（如 `@deepseek-ai/dsh-skill-office`）+ 可选的 `$DSH_BUNDLED_SKILL_DIR` | DSH |

`bundled` 来源没有单一目录：各插件包通过 `ctx.skills.registerProvider` 注册自己的内置技能
（`office` / `official-plugins` / `personalized-pages` 等），资源在该包内。`user-dsh` 与
`openai-custom` 同为 400，但来源标签不同、正常路径下共存；同名技能由宿主已发现者先占位，
本插件跳过同名 custom 候选。DSH **不读** `${CODEX_HOME}/skills` 与 `/etc/codex/skills`，插件同样不读。

### 2.4 MCP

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
工作，对来源没有假设；界面与文档也不把某一种接入方写死。

`on-demand` 时真实工具由 `McpToolLoader` 注册在每个 agent 独立的 scope，模型先看到 `load_tools` 与目录段。

## 3. 本插件当前实现

### 3.1 技能

- 读取走 `scopeParentOf(agent)`：覆盖 global + 预设层，同时避开插件自己在 agent 层的 mask provider。
  直接传 `scope: agent` 会读到自己的 provider 并递归。父链已含 global 层，读取一次即可。
- 面板目录与 mask 共用同一套读取函数，避免"目录读到 A、加载读到 B"。
- 默认根只保留 DSH 没有的增量：cwd 逐层 `.agents/skills` + 用户自定义根。
  不重复扫描 DSH 已覆盖的 `~/.agents/skills`、`$DSH_HOME/skills`、`bundled`，也不读 Codex 目录。
- `openai-project`(150) 与 `openai-custom`(400) 的 rank 插在语义最接近的 DSH 档位之间。
- 没有活跃会话时（配置页）按默认 Agent 预设的 scope 读取；解析根默认 `$DSH_HOME`，避免把
  `dsh web` 的启动目录当项目根。需要核查某个工作区的项目级来源时，在「作用域」页打开该工作区层
  的结构化面板按 cwd 预览（design.md §4.4）；能力方案编辑器只列稳定来源，不提供解析目录输入。
- 目录按来源分组：组顺序取自 `sourceRoots()` 的 rank，配置页组说明用同一张来源表的 `note`；
  「技能来源」页按 rank 列出全部来源，当前有技能的来源高亮，可点开浮层查看该来源的全部技能与真实路径。

### 3.2 AGENTS.md

- `catalog.agents` 复用宿主 `discoverBaselineInstructionFiles`，不自己重写扫描；无会话但传 `cwd`
  时也走同一函数解析指令链，供工作区层预演（design.md §4.4）。
- `Overrides` / `Plan` / `EffectiveConfig` 有 `agentsMd.disabled`，按 `session > workspace > global` 合并。
- 禁用走 agent scope 的 `agent/pre-step` 减法：按 `Instructions from: <displayPath>` 前缀切段；
  先用 `source.changes[].path` 确认文件确在本次消息里以降低误切；**不改 `source` 字段**，保住宿主 baseline 对账。
- 已知限制：文本切分属有损操作，若某个指令文件正文恰好包含同前缀行会被误判段界。

### 3.3 MCP

- 管理页「MCP」页面**只读展示**宿主已接入的 server 与工具，数据来自 `catalog.mcp()`。
- 会话面板对宿主已注册的 MCP 做会话级过滤：
  `tools.restrict({ deny })` 隐藏工具 schema，`tools.guard()` 兜底拒绝被禁工具的调用，
  `system-prompt/assemble` 将禁用 server 的 `mcp:<server>` / `mcp:<server>:tools` 段置空（保留名字以产生撤回写入）。
- 目录列举与 deny 名单都按 agent 的**父 scope**（global + 预设层）视图计算：预设层注册的 MCP 也可见、可管，
  且不会读到本插件自己注册的 restrict（否则被禁工具会从目录消失，恢复启用时也算不出要撤销的限制）。
- server 名单：`servers` 非空为白名单、空表示不限，`disabled` 为停用名单且优先；「停用全部 server」
  写成 `disabled`，不能写成 `servers: []`（后者语义是「不限」）。目录始终列出已注册工具，
  含本会话已禁用的（`enabled=false`），便于重新勾选恢复。
- 插件**不新增 server、不按会话挂载或卸载连接、不管理 OAuth/token 刷新**，也不读取任何接入方的
  storage；连接与授权归宿主侧的 MCP 接入方（可能是任意插件、官方连接器，或将来的本插件自身接入）。
- `on-demand` 已加载工具注册在 loader 自建 scope，`tools.restrict` 管不到，靠 `tools.guard()` 兜底调用。

### 3.4 插件工具

- **范围**：宿主工具表里名字不以 `mcp__` 开头的工具，即插件注册的那部分（含插件在运行时按连接
  动态注册的）；MCP server 的工具不在此列。
- **归属**：宿主不提供「工具由哪个插件注册」的元数据，按三层还原——profile 的 `dsh.profile.bundles`
  包清单 → DSH 发行版自带的包 → 包名与工具组规范化匹配、包内 JS 文本里的工具名字面量；匹配不到
  静态包的组标「运行时注册」。
- **分组**：工具名首段聚合（`mcp_connector_tool_search` 与 `mcp_connector_status` 同组，两段名如
  `read_file` 保留整名），以伪 server `plugin:<组名>` 复用 server/工具启停语义。
- **目录范围**：`catalog.plugin-tools` 取全集（全局 + 所有 DSH 预设 + 存活 Agent），管理页、能力方案
  与会话面板共用同一张归属表；会话面板再按会话视图（父 scope ∪ agent scope ∪ PTC 绑定）过滤，
  本会话拿不到的组标「当前会话未提供」并只读展示。
- **工具视图补两处宿主差异**（`runtime/tool-view.ts`）：按 Agent 注册的工具（Team 任务板、联网工具等）
  只出现在 agent scope 视图里；PTC 根把除 `run_code` 外的工具绑在程序里（`bindings`），`getAll()`
  看不到。两者都补进同一视图，使目录与实际可用一致。
- **排除**：全局设置 `settings.json` 的 `disabledPluginToolSources`（按工具小组）；会话级启停与全局
  排除都折算成工具名写进 `tools.restrict({ deny })`，`tools.guard()` 兜底拒绝；PTC 根保留的
  `run_code` 不写进 restrict，由 guard 兜底。

## 4. 关键约束

- 技能读取**必须**走 `scopeParentOf(agent)`；传 `scope: agent` 会递归（已实测）。
- tools / systemPrompt 读取应传 `scope: agent`（插件零 `tools.register`，安全）。
- `mcpSectionServer()` 必须剥掉 `:tools` 后缀再比对 server 名，否则禁用 server 后目录段残留。
- `tools.restrict` 只接受全局可限制的名字；agent 自有 scope 的注册由 `tools.guard()` 兜底。
- AGENTS.md 减法不改 `source` 字段，否则宿主下一轮会重新注入。
- 技能读取基于父 scope（global + 预设层）；插件只补充 DSH 未覆盖的根（cwd 逐层 `.agents/skills`
  与自定义根），不重复扫描已覆盖根，避免来源标签冲突与同名覆盖。

## 5. 验收

- 单测与契约：`pnpm run typecheck`、`pnpm test`、`pnpm run test:client`。
- 真机：`pnpm run accept`（隔离临时 `DSH_HOME` / `DSH_AGENTS_HOME`，不触碰用户实例）。
  与 MCP 相关的检查是 `real-assembly`（段过滤）、`catalog.mcp`（只读目录）、`mcp-all-off`
  （全部停用用 `disabled` 名单表达）与会话面板的开关隔离；插件工具相关的检查是
  `catalog.plugin-tools`（归属与工具小组）、全局排除名单落 `settings.json` 与会话面板/能力方案的
  按组启停；`catalog` 断言无会话解析根为 `$DSH_HOME`
  且带 `path` 的技能指向真实文件；`extra-roots` 只覆盖指令目录。
