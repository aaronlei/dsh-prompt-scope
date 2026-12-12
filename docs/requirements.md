# DSH 插件需求书：dsh-prompt-scope（会话级提示词与能力管理器）

> 交付对象：编码模型（可直接作为开发任务书使用）
> 插件 id / 包名：`dsh-prompt-scope` ｜ 数据目录：`$DSH_HOME/prompt-scope/` ｜ 模型工具前缀：`pscope_`
> 版本：2026-11-25，支持 DeepSeek Harness **>=0.2.3-alpha.3 <0.4.0**（验收基线 0.3.0-alpha.1，web profile，Node ≥ 22）
> 状态：已实现并通过真机验收（Host + Web Client）；本文是行为契约与验收依据
>
> **增量修订**：会话配置的时点语义（开始对话后冻结）、会话层物化为快照、会话层入口唯一化，
> 由 `docs/requirements-session-freeze.md` 取代本文对应条款；冲突处以该文为准。
>
> **术语**：用户界面的「能力方案」= 一套「人设档案 + 技能名单 + MCP 名单」。代码、HTTP op 与磁盘
> 布局统一使用 `plan`（`plan.*`、`plans/<id>.json`、`planId`），与界面术语「能力方案」一一对应。
> **人设档案**（代码 `PromptProfile`、`prompts/<id>.json`）是一套可复用的系统提示词定制，
> 包含人设开头、可选独立段与人设结尾三个位置。
> 「Agent 预设」专指 DSH 官方的组合级功能（`@deepseek-ai/dsh-agent-preset`），与本插件的能力方案无关。
>
> **更新说明（2026-11-26）**：本文 §4/§7 中提示词注入方式仍按最初的 `append`/`replace` 二态描述，
> 属历史需求基线。现行契约已改为**三个可同时配置的定制位**（order 0 / 3050 / 10200，各有独立正文），
> 以 [design.md](design.md) §2、§4 与 [system-prompt-customization.md](system-prompt-customization.md) §3.4 为准。
>
> **更新说明（2026-12-10）**：作用域页的工作区层与全局层不再提供「临时追加文本」与裸 JSON「覆盖项」
> 编辑，改为「跟随上层 + 按块覆盖」的结构化面板（指令 / 技能 / MCP），并提供项目级预演
> （只含本插件贡献的段）。`overrides.promptAppend` 限制为仅会话层可写；能力方案编辑器移除
> 「项目级技能解析目录」——方案只面对稳定来源，项目级来源按工作区层的 cwd 预览与选择。
> 契约见 §4 FR-14 与 [design.md](design.md) §2、§2.2、§4.4、§5、§6。

---

## 1. 一句话目标

做一个 DSH 双面插件（Host + Web Client），让用户**按会话**决定：这一轮模型收到哪些系统提示词、哪些 skill 进入目录、哪些 MCP server/工具可用；配置可在**对话开始前选择**，也可在**对话中修改并即时生效**，全部由插件自管数据，不依赖 `~/.agents` 里的 `AGENTS.md` / `rules` / `skills` 文件。

---

## 2. 背景与问题

### 2.1 现状

- DSH 的系统提示词由 `system-prompt/assemble` 每步装配，段落与运行时上下文按 **agent 作用域**分层注册；
  `~/.agents/AGENTS.md` 由 `dsh-agent-instructions` 固定读取。web profile 中 host 级
  `dsh-skill-filesystem` 被禁用，本地技能目录由**官方 Agent 预设内的** `skill-filesystem`（preset scope）
  提供；host 级 `dsh-skill-office` 等来源仍注册在 global 层。
- MCP server 是 profile/preset 层的 `@deepseek-ai/dsh-mcp-client` 行，一旦配置就在其注册 scope 内生效；
  本插件只对 DSH 已注册的 server/工具做会话级减法，不为宿主新增连接。项目 `.mcp.json` 是显式
  例外：由本插件按会话挂载（见 FR-13），不改宿主配置、不管理 OAuth。
- DSH 0.2.2 已引入**官方 Agent 预设**：按会话选择一组子插件行（工具、persona、skill provider 等），
  作用在 preset scope，新会话绑定、空白会话可切换、开聊后锁定。它解决"整套组合"问题，
  但不支持对话中按单个 skill/MCP 开关或追加临时提示词。
- 现状下"每个对话用不同的提示词/技能/MCP 组合"只能靠改文件、换官方 Agent 预设或装多个插件组合，
  无法在对话开始前直接选、对话中直接改。

### 2.2 设计约束（直接采用，不再调研）

以下取舍已经确定，作为本插件必须满足的设计约束：

- 只做会话级 MCP/skill 开关、不管提示词，覆盖不了"每个对话一套完整人设"的需求；两者必须在同一插件里闭合成"能力方案"。
- 提示词编辑按 Agent 预设分层（而非会话）时，同一 Agent 预设下的多个对话无法各自定制。
- 与官方 Agent 预设**分层而非替代**：官方预设负责"组合/能力有无"，本插件负责"会话内可见性与提示词叠加"；
  本插件不修改官方预设定义，也不动态装载/卸载 MCP client 或 skill provider 来新增能力。
- 用"整份 `AGENTS.md` 换档"实现提示词切换，会覆盖宿主固定读取的文件，副作用大且无法按会话隔离。
- 发布包如果把开发机配置或绝对路径带进去，会篡改使用者的模型、provider 与默认 Agent 预设；定为硬性禁止项（见第 10 节）。

### 2.3 用户故事

- **US1** 新建对话前，从"能力方案"里选一套《代码审查》：选定系统提示词 + 启用 3 个 skill + 2 个 MCP server。该组合只作用于这个对话。
- **US2** 对话进行到一半，临时关掉某个 MCP server 或某个 skill，下一条消息起生效。
- **US3** 保存前点「预览提示词」，按当前草稿（含未保存改动）看到保存后模型会收到的完整系统提示词（按装配顺序分段、标注来源、估算 token）；满意才保存，预览本身不写入配置。
- **US4** 我新建的提示词不写进 `~/.agents/AGENTS.md`，旧文件对我的新会话无影响（可配置是否忽略）。
- **US5** 同时开两个对话，A 用《写作》能力方案、B 用《编程》能力方案，技能/MCP/提示词互不干扰。

### 2.4 与官方 Agent 预设的关系

| 维度 | 官方 Agent 预设 | 本插件的能力方案 |
|---|---|---|
| 本质 | 一组 Cordis 子插件行（组合级） | 人设档案 + 技能名单 + MCP 名单（会话级配置） |
| 作用域 | preset scope，新会话绑定 | agent scope，按会话生效 |
| 生效时机 | 新会话创建时；空白会话可切、开聊后锁定 | 保存后下一轮请求生效，可随时修改 |
| 能力范围 | 可增可减（工具、persona、skill provider、MCP client） | 技能/MCP 过滤 + 技能目录增量 + 追加/替换提示词；MCP 不接入 |
| 数据 | profile/bundle 的 `@deepseek-ai/dsh-agent-preset` 行 | 插件自管 `$DSH_HOME/prompt-scope/` JSON |

已知边界（实现与验收都必须遵守）：

- **技能来源**：面板与 DSH 的可见范围一致——global 层、Agent 预设层（含预设 `customSkillDirs`，
  典型如 `dsh-doc`）与内置 `bundled` 技能都能列出、都能按会话开关；插件另补充发现 cwd 逐层
  `.agents/skills` 与用户自定义根。有活跃会话时按该会话绑定的预设读取；没有会话（配置页）时按默认
  预设的 scope 读取，解析根默认 `$DSH_HOME`，不把 `dsh web` 的启动目录当项目根。
- **提示词**：append 模式与官方预设的 persona 段共存；本插件档案为 `replace` 时会移除
  `deployment:persona-prefix` / `deployment:persona-suffix`，即覆盖官方预设的人设段。
- **MCP**：只过滤已注册的 server/工具/instructions；不能新增连接，也不能把 preset 未挂载的
  `dsh-mcp-client` 行动态加入会话。
- **切换**：官方预设只允许空白会话切换，走 scope 父链 `rebind`，不重建 Agent；本插件的 agent scope
  绑定保持有效，官方发出的 `tools/change` 触发本插件重算工具限制。
- **组合边界**：`minimal` 等不挂 `tool-skill`/`skill-filesystem` 的官方预设下，模型本身没有技能能力；
  本插件面板仍展示目录（目录接口不依赖 `tool-skill`），但技能勾选不会改变模型可见能力。

---

## 3. 范围

### 3.1 做

1. 会话级 **Skill 开关**（影响模型可见技能目录、`skill` 工具、输入框 `/` 菜单）：**与 DSH 可见范围完全一致**，
   含 global 层、Agent 预设层与内置 bundled 技能；插件另补充 cwd 逐层 `.agents/skills` 与用户自定义根。
2. 会话级 **MCP 开关**（server 级启停 + server 内工具级过滤；影响工具 schema、调用拦截、server instructions）；
   只对 DSH 已注册的 server 做静态过滤，不为宿主新增连接；项目 `.mcp.json` 的会话级挂载是
   显式例外（FR-13）。
3. **人设档案**：多套可复用人设（系统提示词定制）的 CRUD、导入导出、启用/停用。
4. **能力方案与作用域层**：一套能力方案 = 人设档案 + skill 名单 + MCP 名单，可绑定到全局/工作区/会话；
   工作区层与全局层用结构化面板「跟随上层 / 本层覆盖」编辑指令、技能与 MCP，不提供裸 JSON 与临时追加文本。
5. **对话前选择**：会话未运行时，按工作区 cwd 写入待消费记录（`session.prepare`），Agent 创建时消费一次。
6. **对话中修改**：实时生效（下一轮模型请求），UI 明示 prompt cache 失效成本。
7. **保存前提示词预览**：会话按当前草稿以真实装配路径预演保存后效果，展示段落与来源；工作区层/全局层
   按该层已保存配置做项目级预演（无真实 Agent），展示本插件贡献的段与来源清单，并标注「只含本插件段」。
   预览不写配置，满意才保存。
8. **审计与回滚**：所有写操作有确认、自动备份、可恢复；提供"恢复默认"——清除本会话单独保存的配置，回到工作区/全局设置或初始状态（全部技能与 MCP 启用、不追加提示词），未保存草稿一并丢弃。
9. **持久化**：插件自管目录 `$DSH_HOME/prompt-scope/`，不写 profile patch、不写 `~/.agents`。
10. **来源设置（全局）**：技能来源页管理用户追加的技能根与按来源排除，按 rank 列出全部已知来源、
    可点开浮层查看每个来源实际发现的技能与真实路径，有技能的来源高亮；指令文件目录独立成「指令来源」页
    （读顶层 `AGENTS.md` / `CLAUDE.md`，不递归）。保存后热失效技能目录，不改变官方 Agent 预设的扫描根。
11. **子 agent 继承**：DSH 的 spawn / fork / team 子会话创建时，若没有自己的会话层，复制父会话
    的 session 层（提示词、技能开关、MCP 名单），使子 agent 与父 agent 使用同一套会话能力；
    子会话之后单独保存配置时独立。
12. **插件工具管理**：管理页「插件工具」按已安装插件归属列出宿主上的插件自有工具（一个插件一张卡、
    卡内按工具小组），可整插件或按工具组**全局排除**；能力方案与会话面板按同一份归属表启停这些工具组。

### 3.2 不做

- 不替换宿主技能发现根（只做过滤，并按 OpenAI Agent Skills 约定补充 cwd 逐层 `.agents/skills` 与用户自定义根）。
- 不替代或修改官方 Agent 预设；不动态装载/卸载 MCP client、skill provider 或插件行来新增能力。
- 不修改 DSH 源码、不打包 MCP server 本体。
- 不做多 agent 编排、记忆、会话归档。
- 不提供"越狱/绕过审批"能力，不修改权限档位。
- 不假定 MCP 的接入方：接入方可能是任意插件、官方连接器，也可能是将来本插件自身的直接接入，
  本插件当前只做只读展示与会话级过滤，不新增、不挂载、不卸载 server，也不管理 OAuth。

---

## 4. 功能需求（FR）

### FR-1 会话级 Skill 开关

- 列出与 DSH 可见范围一致的技能：global 层、Agent 预设层（含 `customSkillDirs`，如 `dsh-doc`）与内置
  `bundled` 技能，以及按 OpenAI Agent Skills 约定补充发现的 cwd 逐层 `.agents/skills` 与用户自定义根
  （来源标记 `openai-project` / `openai-custom`）。技能按来源分组展示，组头可一键全选/取消（见 FR-4）。
- 扫描根与按来源排除由全局「技能来源」页面管理（FR-11）：`settings.get/save` 读写
  `$DSH_HOME/prompt-scope/settings.json`，保存后刷新目录。
- 每会话维护"启用名单"与"禁用名单"，默认全启用。
- 禁用后：
  - 模型可见技能目录中不再出现；
  - `skill` 工具调用被拒绝（返回结构化错误，说明本会话已禁用）；
  - 输入框 `/` 技能菜单不出现；Host 保存后发出 `agent-preset/selected` 使 Web Client 的
    按会话目录缓存立即失效，无需刷新页面。
- 修改后从**下一条模型请求**起生效。
- 验收：会话 A 禁用技能 X 后，A 的 `skill` 工具目录无 X 且调用被拒；会话 B 仍可调用 X。

### FR-2 会话级 MCP 开关

- 列出 profile 与当前 Agent 预设里已注册的 MCP server：名称、连接状态、工具数。
- server 级：关闭后该 server 的工具从模型 schema 消失、调用被拒、其 instructions 从系统提示词移除；
  **只做减法**，不杀进程、不影响其他会话。
- server 名单语义：显式 `mode` 二选一。`all`=全部启用（新接入的 server 默认可用，名单恒空，只写
  `disabled`）；`only`=只启用 `servers` 名单（空名单=全部停用）。`disabled` 恒优先。目录始终列出
  已注册工具（含本会话已禁用的，标 `enabled=false`），便于重新勾选恢复。
- 工具级：展开 server 勾选要保留的工具；未勾选的工具一律隐藏；server 后续新增的工具默认隐藏，需显式勾选。
- 对宿主已注册的 server：不动态挂载/卸载，只做会话级可见性过滤；接入方（任意插件、官方连接器，
  或将来的本插件自身接入）不由本插件决定，本插件也不管理 OAuth。
- 验收：关闭 server 后本会话工具 schema 无该 server 的前缀工具；system prompt 无其 instructions；其他会话不受影响。

### FR-3 人设档案

- 人设档案字段：`id`、`name`、`description`、`body`（Markdown）、`mode`（append/replace）、`tags`、`createdAt`、`updatedAt`。
  `body` 可引用 `{{cwd}}`、`{{model}}` 等模板变量；无独立 `vars` 字段，未知变量原样保留、不崩溃。
- 支持新建、编辑、复制、删除（软删除进回收站）、搜索、导入/导出 JSON。
- **注入方式**：作为**会话作用域**的系统提示词段注入（见 TR-3），不改 `~/.agents/AGENTS.md`、不写 profile patch。
- 提供"是否叠加在宿主既有提示词之后"开关：叠加（append）或替换人设段（replace persona-prefix）。默认 append，避免破坏宿主行为。

### FR-4 能力方案与作用域

- 能力方案 = `{ name, promptId, skills: { mode, enabled[], disabled[] },
  mcp: { mode, servers[], disabled[], disabledTools{}, knownTools{}? },
  pluginTools: { mode, groups[], disabled[], disabledTools{} } }`（磁盘/接口字段名为 `planId`，见顶部术语）。
  `skills`、`mcp` 与 `pluginTools` 各带显式 `mode`：`all` 名单恒空（新项默认开），`only` 只启用名单内项
  （空名单=全部停用）。旧数据缺 `mode` 时按「`enabled` 非空=only」推断，不自动改写磁盘。
- 三层作用域：`global`（默认）/ `workspace`（按会话 cwd）/ `session`；优先级 **session > workspace > global**。
- 新建空会话时：优先 session 绑定 → workspace 默认 → global 默认；无任何绑定时用"全启用 + 不追加提示词"。
- **方案与覆盖同源**：覆盖项从方案来源层开始累计。会话显式绑定方案时只取会话层覆盖，不再叠
  工作区/全局覆盖；继承工作区方案时才取工作区+会话覆盖。「`/path` 绑定了某方案」只表示该目录
  默认继承它，不等于该方案或工作区覆盖约束该目录下所有会话。
- 切换能力方案对**已存在会话**同样生效（保存后下一轮请求应用）；新建会话通过 session 层绑定或
  `session.prepare` 的待消费记录初始化。能力方案与官方 Agent 预设互不改写（见 §2.4）。
- 编辑器内技能按来源分组（组头全选/取消），组说明取自技能来源表。能力方案是跨工作区复用的
  「选择」，只列稳定来源（全局 / 用户级 / 内置 / 预设）；项目级来源（`.dsh/skills` /
  `.agents/skills` / 项目 `.mcp.json`）不在方案编辑器出现，按工作区层的 cwd 预览与选择（FR-14）。
  方案编辑器不提供「项目级技能解析目录」输入。
- MCP 名单用显式 mode：`all` 下取消勾选写 `disabled`；`only` 下勾选集合写 `servers`（空名单=全部停用）。
  插件工具组用独立的 `pluginTools.mode`，与真实 server 互不影响。
- 项目 `.mcp.json` 的 server 不进入能力方案：方案的 `mcp` 名单只对宿主已注册的 MCP 生效；
  项目 server 的启动/连接由作用域层的 `overrides.projectMcp` 单独控制，方案不参与（FR-13）。

### FR-5 对话开始前选择

- 会话未运行时，面板提供"会话开始前选择"：按工作区 cwd 写入待消费记录（`session.prepare`），
  Host 在该目录的新 Agent 创建时消费一次（有效期见 `pendingSelectionTtlMs`）。
- 已有运行中 Agent 时，面板直接修改其会话层。
- 验收：新会话首轮 system prompt 包含所选能力方案绑定的提示词；会话级记录可在预览弹窗查看。

### FR-6 对话中修改

- 面板提供与对话前选择相同的开关与能力方案切换。
- 切换能力方案时，下方配置立即按「目标方案 + 三层作用域覆盖」重算（技能、MCP、AGENTS.md、临时
  追加文本），未保存的字段改动参与预览；切回原方案即恢复，保存结果与预览一致。
- MCP server 勾选框按"全选"语义联动：勾选即全选其下工具，取消即全不选；单独工具勾选仍可微调。
- 草稿与已保存配置有差异时，底栏「保存到本会话」旁常驻「已修改，尚未保存」提醒；改回原值提醒自动
  消失；遮罩/右上角×/Esc 关闭均先弹「放弃未保存的修改？」确认，取消不关闭。
- 保存后从下一轮请求生效；UI 显示"已生效，下一轮请求起应用（prompt cache 将失效，成本略升）"。
- 不做历史消息改写，不重放已有轮次。

### FR-7 保存前提示词预览

- 预览是**保存前预演**：把当前草稿（能力方案 + 三层覆盖算出的会话覆盖）按真实装配路径临时装配，
  展示"保存后会是什么样"；预览本身不写配置，满意才点「保存到本会话」。
- 按装配顺序展示：段落名、来源（宿主/插件名）、order、字数、token 估算、是否启用。
- 区分"宿主固定段落"（只读）与"本插件注入段落"（可编辑/停用/排序）。
- 展示渲染文本（变量已替换），一键复制。
- **只含 system 段**：指令文件（`AGENTS.md` / `CLAUDE.md`）是 durable user 消息，由会话面板的
  独立「预览指令」（`preview.instructions`）展示，不混进提示词预览——DSH 会话记录里它们是两个
  不同的对象。
- 数据必须来自**当前会话按草稿的真实装配**（装配期临时覆盖 `effective()`，含 MCP 段过滤、技能 mask、
  工具 restrict；结束即恢复），不能凭本地配置臆造。
- **项目 MCP 的草稿开关也要进预览**：草稿里勾选「启动并连接」、但还没保存时，预览要能看到该
  server 的 `mcp:<server>` 段——为此预览会临时连接这些 server（装配结束立即断开，不写配置，
  预览里明确说明）；草稿里关掉、当前已挂载的 server 不真的断开，只从预览结果里排除它的 MCP 段
  并说明「保存后会断开」。
- **无会话的层预演**（工作区层 / 全局层）：没有 Agent 可借用真实装配，只按该层已保存配置（以及
  合并后的上层配置）做投射预演——展示本插件贡献的 system 段（人设三位置）、技能 / MCP / 指令的
  来源清单与合并后的选择结果，并显著标注「只含本插件贡献的段；宿主装配（技能目录等）不在此预览」。
  不得把它描述为「真实装配」或「保存后效果」。

### FR-8 持久化与回滚

- 数据目录：`$DSH_HOME/prompt-scope/`（默认 `~/.dsh/prompt-scope/`）。
  - `prompts/<id>.json`、`plans/<id>.json`、`layers/global-global.json`、
    `layers/workspace-<hash>.json`、`layers/session-<sessionId>.json`、`settings.json`、`trash/`、`backups/`。
- 所有写入：临时文件 + `rename` 原子替换；写前保留最近 `maxBackups` 版备份（默认 5）。
- 会话「恢复默认」：删除本会话单独保存的 session 层，本会话回到工作区设置 > 全局设置 >
  初始状态（全部技能与 MCP 启用、不追加提示词）；确认文案与成功提示用用户能理解的结果描述
  （「忘掉本会话设置，跟随工作区/全局配置或初始状态」），不使用「上层预设」「覆盖」等内部术语。
  按钮在既无 session 层又无未保存改动时禁用；点击后未保存草稿一并丢弃，无需先保存再恢复。
- `overrides.promptAppend` 仅会话层可写：`layer.set` 的 `global` / `workspace` 层带该字段返回
  `bad-request`，读取合并时忽略非会话层的 `promptAppend`。插件尚在开发阶段，**不做旧数据兼容与
  迁移**：旧层文件里残留的该字段按非法数据忽略，启动时不改写磁盘。
- 卸载插件后数据保留但不再加载；提供显式"清理数据"按钮。

### FR-9 模型可操作（可选，P1，当前未实现）

- 规划提供 3~4 个模型工具：`pscope_list_plans`、`pscope_apply_plan`、`pscope_set_skill_enabled`、
  `pscope_preview_prompt`；配置 `exposeTools` 目前为保留占位（默认关闭）。
- 写操作必须经宿主审批（`tools/pre-execute` 返回 ask 或由宿主审批瀑布处理）。
- 工具返回结构化 JSON，不返回散文。

### FR-10 安全与边界

- 所有写操作二次确认；删除进回收站。
- 不读取、不修改 `~/.agents/AGENTS.md`；不写 profile `cordis.patch.yml`。
- 管理路由挂在宿主共享 `/api` 通道（`connection.fetch.register`）：Host/Origin 校验 + 浏览器 cookie
  认证 + 仅 owner principal 可达；插件不重复实现 header 门禁，也不会在缺少 `connection` 时退化为弱校验
  （非 web 组合下只是不注册路由）。
- 路径参数必须校验（禁止 `..`、绝对路径逃逸、符号链接穿越）。
- 不做遥测、不向第三方发送提示词或配置。

### FR-11 来源设置（全局：指令来源 / 技能来源）

- 两件事分成两个相邻页面：**技能来源**管理本插件补充发现的技能范围与来源可见性；
  **指令来源**展示 DSH 默认读取的指令位置，并管理本插件补充读取的指令文件目录。
  二者都不是会话级开关，共用同一份 `settings.json`。
- **指令来源视图**（DSH 侧）：按 DSH 的读取顺序列出全部位置——1 用户级 `<dshHome>/AGENTS.md`、
  2 `<agentsHome>/AGENTS.md`、3 项目链 `<仓库根>…<cwd>` 每层的 `AGENTS.md` / `CLAUDE.md` 与
  `AGENTS.local.md` / `CLAUDE.local.md`、4 会话内按 fs 工具触达目录的动态补读、5 本插件补充目录。
  每行给出符号写法、当前环境的真实路径与是否存在（项目级与会话内无法在配置页解析，说明原因）、
  读取的文件名与含义。
- **编号用词**：这里用「读取序号」（1、2、3…），既不是技能来源的 `rank`（100 起、决定同名技能谁胜出），
  也不是 system prompt 的「顺序值」（0 / 3050 / 10200）；宿主 `agent-instructions` 没有这两套编号，
  顺序只由发现遍历决定，不得复用或仿造它们的取值（见 `docs/alignment-plan.md` §1.4 与 §2.2）。
- **自定义根**（`skillRoots`）：只接受绝对路径；保存时校验目录存在且是目录、去重、数量上限（32）；
  与部署配置 `config.extraSkillRoots` 合并（部署根不能被用户删除）。
- **指令文件目录**（`agentsRoots`）：只接受存在的绝对路径；读取每个目录顶层的 `AGENTS.md` /
  `CLAUDE.md`，不递归；已出现在宿主清单里的文件不重复列出；与部署配置 `config.extraAgentsRoots`
  合并（部署项只读、不可删除）。
- **注入形态**（本插件侧）：追加目录的内容由插件**补发成一条 `<system-reminder>` 包裹的 durable
  user 消息**，与宿主注入 `~/.dsh/AGENTS.md` 的形态、段首前缀（`Instructions from: <path>`）一致，
  紧跟在宿主那条指令消息之后。只在首次或内容/文件集合变化时发送：变更用
  `Updated instructions from:`、删除或会话级禁用用 `Instructions removed:`；单文件上限 1 MiB，
  整帧上限 65536 字节（超出部分省略并写明）。宿主不提供会话历史读取时退化为「每个会话注入一次」。
- **去重合并**：按「真实路径（解析软链，`~/.dsh/AGENTS.md` → `~/.agents/AGENTS.md`）」与
  「trim 后的内容」判定同一份指令，靠前者赢，同一份只下发一次；宿主去重只在同组内生效，
  本插件按整条链（宿主文件 + 追加目录）去重。被判重的文件不参与注入。禁用的文件不参与「谁赢」的
  判定，避免禁用靠前者后内容整段丢失。
- **合并组交互**（不改变 DSH 的去重事实，只让它可解释）：同一组（同真实路径或同内容）的文件在
  会话面板里**勾选联动**（勾任意一份=整组启用，取消任意一份=整组取消），避免出现「勾着却无效」；
  并且每组**只显示实际下发的那一份**（首领；同一份内容不会在「读取顺序 1」「读取顺序 2」各占一行，
  勾选框与分组标题都落在真正下发的那一档上），点开「合并 N 份」悬浮面板列出「实际下发」的那一份
  与组内其它「不单独下发」的路径。已有会话层里只禁用了组内某一份的旧数据，加载时按首领状态归一化。
- **会话面板分组**：`AGENTS.md` 清单按读取序号分组（1 用户级 `$DSH_HOME`、2 `$DSH_AGENTS_HOME`、
  3 项目链、5 本插件追加；会话内动态补读不在基线清单里），组头为三态复选框，可整组启停。
- **指令来源排除**（`disabledInstructionSources`）：按读取序号表里的来源标签整体排除。宿主仍按
  自己的规则读取这些位置，本插件在 `agent/pre-step` 注入前把对应段从消息里裁掉（`session-nested`
  覆盖不在基线清单里的动态补读路径）；本插件追加目录被排除时不补发并撤回已下发内容。全局排除优先于
  会话抽屉与作用域层的逐份勾选：被排除文件在两处显示为不可勾选，也不写进会话层/层覆盖；已经进入
  会话历史的内容不回溯删除。
- **排除来源**（`disabledSkillSources`）：按来源标签隐藏本插件目录与模型可见技能；宿主技能通过
  agent 层同名 mask 覆盖，补充技能直接不返回。
- **来源视图**：按 rank 升序列出全部已知来源，每张卡片给出符号位置、真实目录或解析原因、归属
  （DSH 扫描 / 本插件补充）、当前发现的技能数；当前有技能的来源用主色边框高亮；每张卡片可点开浮层查看
  该来源的全部技能及其真实路径（默认收起）。`bundled` 由 `$DSH_BUNDLED_SKILL_DIR` 与各插件包内置
  assets 组成，没有单一目录，按技能路径核对。
- **解析根**：无活跃会话时 `catalog.skills` 使用中性根 `$DSH_HOME`，不把 `dsh web` 的启动目录当
  项目根；项目级来源按工作区层的 cwd 解析（FR-14），能力方案编辑器不提供解析目录输入。
- 持久化：`settings.json`（与 prompts/plans/layers 并列），不写 profile patch；`config.locked=true`
  时拒绝写入。`skillRoots` / `agentsRoots` / `disabledSkillSources` / `disabledInstructionSources`
  都按「提供才更新」保存：
  两个页面各提交自己那部分，不会清空对方。
- 保存后：清扫描缓存、让所有活跃会话的 skill provider 失效（`skills/change`），并发
  `agent-preset/selected` 使浏览器端 `/` 菜单缓存失效；新来源从下一次目录读取生效。
- 边界：本页不改变官方 Agent 预设内 `skill-filesystem` 的扫描根；把 `~/.dsh/skills` 等加入
  「自定义根」只是让本插件也能发现并做会话级开关，官方预设行为不变。

### FR-12 插件工具管理（全局排除 + 会话级启停）

- **范围**：宿主工具表里名字不以 `mcp__` 开头的工具，即由插件注册的那部分（含插件在运行时按
  连接动态注册的）。MCP server 的工具不在此列，仍由 MCP 页与会话面板的 MCP 分区管理。
- **归属**：宿主不提供「工具由哪个插件注册」的元数据，按 DSH 自带工具目录 → profile / DSH 安装包名
  → 包内工具名逐层推导；推导不出静态包的组标为「运行时注册」。归属是启发式的，因此卡片必须同时
  给出包名、版本、安装目录与工具清单，让用户能自己判断来源，而不是只看到一个缩写。
- **分组**：按工具名首段聚合成工具小组（两段名保留整名），一个插件一张卡、卡内每组一行，工具清单
  收进浮层；组在面板里以伪 server `plugin:<组名>` 展示，但选择状态存进独立的 `pluginTools` 子域
  （`mode` + `groups` + `disabled`），与真实 MCP server 的 `mcp` 子域解耦——按组启停，不支持单独
  勾选单个工具，且插件组的启停不改变任何真实 server 的启用状态。
- **排除**：全局设置（`settings.json` 的 `disabledPluginToolSources`），勾插件级排除其下所有组，
  勾组级只排除该组；排除 DSH 发行版自带的插件或组前弹确认框说明影响（这些工具对应 DSH 自身功能）。
- **目录范围**：管理页与能力方案列全集（全局 + 所有 DSH 预设 + 存活 Agent）；会话面板按会话视图
  （父 scope ∪ agent scope ∪ PTC 程序内绑定）过滤，本会话拿不到的组标「当前会话未提供」并只读展示。
- **验收**：排除某组后该组工具不再出现在模型工具清单、调用被拒；会话面板取消某组只影响本会话；
  排除设置在其它会话与管理页一致生效。

### FR-13 项目 `.mcp.json` 发现（默认关，会话级挂载）

- **开关**：管理页「MCP」提供全局开关，默认关；关闭时不发现、不挂载。
- **发现**：从会话 cwd 向上查找最近的 `.mcp.json`（遇到 `.git` 停止），只解析展示；发现有上限
  （文件 256KB）与明确错误（JSON 损坏、缺少 `mcpServers`、字段非法）。
- **支持范围**：stdio（`command`/`args`/`env`/`cwd`）与 streamable-http（`url`/静态 `headers`）。
  `sse`、OAuth、`${...}` 变量或凭据展开标记「不支持」并说明原因，不挂载。
- **两个状态**：
  - **启动**：工作区层显式保存，只登记配置、不执行命令；继承会话的启动状态只读继承。
  - **连接**：在启动之后才通过 `agent.ctx.plugin(McpClient, config)` 挂到当前会话的 Agent scope；
    此时才执行 `.mcp.json` 声明的本地命令。工具以 `mcp__<name>__<tool>` 进入会话。
- **继承工作区的会话**：只能操作本会话连接。工作区已启动但未连接时，新会话默认待命、可保存连接；
  工作区未启动（或没有项目 `.mcp.json`）时不能连接。连接/断开只写本会话覆盖，不反向修改工作区。
  会话不能操作上级工作区是否启动。
- **显式选能力方案的会话**：不继承工作区，项目 MCP 使用一个「启动 + 连接」合并开关；打开即启动
  并连接，关闭即停止并断开。
- **开关是会话配置，保存后才生效**：会话面板里勾选/取消开关只改草稿，不写会话层、不启动项目命令；
  点「保存到本会话」后随 `session.set` 的 `overrides.projectMcp` 一次写入，Host 再按已保存状态
  对账挂载/卸载。切换能力方案时丢弃未保存的开关，并按目标方案重算基线。
- **不存在自动连接概念**：启动和连接都是显式动作；能力方案的 `mcp` 名单与宿主 MCP 名单都不参与
  项目 MCP 判定。会话冻结后 `session.set` / `session.reset` / `mcp.discovery.retry` 返回 `locked`。
- **时序与生命周期**：未冻结会话在接管或配置保存后按层状态对账：启动/默认连接变化时补挂或断开；
  首轮 `agent/pre-step` 等待完成（15s 超时放行，失败在面板可见）。mcp-client 实例挂在 Agent scope，
  随 Agent 销毁自动卸载；子代理继承父会话已挂载的项目 server（子 Agent scope 与父是兄弟，
  由插件显式重放父会话的挂载配置）。冻结时把解析后的项目 MCP 状态写回会话层；重新接管时按这份
  状态恢复，不跟随上层后续变化。
- **安全**：`root + fileHash` 绑定保存时的项目文件；文件内容变化后启动/连接状态整体失效，
  需重新启动，不会静默沿用旧授权。不静默执行项目里的本地命令；OAuth 与凭据管理不在本功能范围，
  仍归官方 MCP 连接器。
- **验收**：开关关闭时发现不可用；打开后 `.mcp.json` 的可用项显示「待命」，冲突/不支持项有原因；
  工作区启动+连接后继承会话自动挂上；继承会话保存断开/重连后对账生效，但工作区未启动时保存了
  连接也不会挂载；显式方案会话一个合并开关完成启动+连接/停止+断开；勾选后未保存时会话层不变、
  不启动项目命令；文件变化后状态标记 stale、工具消失；冻结会话 `session.set` / `session.reset` /
  `mcp.discovery.retry` 返回 `locked`，重新接管按冻结状态恢复。

---

### FR-14 作用域层配置与项目级预演

- **入口**：工作区层与全局层在「作用域」页用结构化面板编辑，不再提供裸 JSON「覆盖项」文本框，
  也不提供「临时追加文本」（该字段只属于会话层，见 FR-8）；工作区层仍从已知目录或手输 cwd 建档。
- **块与状态**：面板按三块组织——指令（`agentsMd.disabled`）、技能（`skills`）、MCP（`mcp`）。
  每块只有两种状态：**跟随上层**（不写该字段，只读展示合并结果）与**本层覆盖**（写该块完整对象）。
  「恢复跟随」= 清空该字段。数组整体替换、不深合并，与合并规则一致。
- **能力方案**：两层都可以绑定能力方案；不绑定即跟随上层（工作区跟随全局，全局无上层）。
  本层面板不单独覆盖 `promptId` 与 `pluginTools`。
- **工作区层预览（项目级预演）**：按该层 cwd 解析并展示——项目链指令文件（读取序号、真实路径、
  存在性）、技能来源（含项目级 `.dsh/skills` / `.agents/skills`）、项目 `.mcp.json` 发现的 server
  （启动与连接状态在本层配置）、合并后的选择结果；提示词文本按该层绑定方案的 `promptId` + cwd 渲染，
  并标注「只含本插件贡献的段」。指令预览（`preview.instructions`）同口径：按该层 cwd 解析待下发的指令消息，与提示词预览分开。新建但尚未保存的层按空层参与合并（预览返回「尚未保存」提示）。
- **跟随态展示**：每块在「跟随上层」时也展示继承后的完整内容（指令文件、技能分组、MCP server/工具）与生效来源
  （能力方案 / 全局层 / 默认），只是只读；切到「本层覆盖」时编辑起点与刚才的只读内容一致，不允许只剩一行摘要。
- **项目 MCP 的启动与默认连接**：工作区层「项目 `.mcp.json`」区，每个可用 server 有两个勾选：
  「启动」和「连接」。两者写入本层 `overrides.projectMcp = { root, fileHash, started, connected }`，
  保存本层后生效，与宿主 MCP 的 `overrides.mcp` 名单互不混用。
  - 「启动」只登记配置、不执行命令；不启动时继承会话不能连接。
  - 「连接」是继承会话的默认连接状态；启动未勾时禁用。真实连接只发生在会话面板。
  - 文件 hash 变化后旧状态失效，面板提示需要重新启动。
  - 不支持的 transport 与和宿主已注册 server 同名的冲突项只读、不写状态。
  - 显式选能力方案的会话不继承工作区，项目 server 在会话面板用「启动并连接」一个合并开关
    （同样是保存到本会话后才生效）。
- **全局层预览**：同一面板，无项目级来源；提示词按占位 cwd 渲染，同样标注只含本插件段。
- **影响范围**：工作区层保存前展示该 cwd 下「未冻结会话 N 个将受影响、已冻结会话 M 个不变」；
  冻结语义沿用会话快照规则（见 `docs/requirements-session-freeze.md` 与 design.md §4.1.1）。
- **写入约束**：非会话层写 `promptAppend` 返回 `bad-request`；`skills` / `mcp` / `agentsMd`
  仍走现有模式与名单校验（`all` 模式名单为空、`enabled` 与 `disabled` 不混用等）。
- **验收**：
  1. 工作区层技能从「跟随」切到「覆盖」并保存后，该 cwd 下未冻结会话的 `session.state` 生效；
     全局层改技能不影响已覆盖该块的工作区层。
  2. 恢复跟随后，工作区层重新跟随全局 / 方案，字段从层文件中移除。
  3. 工作区层预览列出的项目级技能 / 指令 / 项目 MCP 来自该 cwd；方案编辑器不再出现解析目录输入。
  4. 非会话层 `layer.set` 带 `promptAppend` 返回 `bad-request`；已冻结会话不受工作区层变更影响。
  5. 工作区层启动项目 server 后，继承会话可以连接；只启动未连接时新会话默认待命。
     工作区连接勾选后继承会话默认连接；取消启动后该 cwd 下未冻结会话立即断开，已冻结会话保持冻结状态。
     文件内容变化后启动/连接状态失效，需要重新勾选；unsupported 与同名冲突项不写状态。
     显式选能力方案的会话不受工作区状态约束，用会话面板的「启动并连接」合并开关；会话面板的开关
     在保存到本会话之前只是草稿。

## 5. 技术需求（TR，实现必须遵守）

### TR-1 运行面与工程结构

- **双面插件**：Host 负责状态、装配、持久化、路由；Client 只做 UI 与 RPC 镜像。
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

- Client bundle 必须是 `window.__ModuleLoader__.load({ id: '<包名>', factory })` 的 lazy-CJS 形态，`id` 严格等于包名。
- `cordis.patch.yml` **只允许 insert 自己一行**，禁止覆盖任何非本插件的 id；禁止出现绝对路径、`/root`、开发机配置。

### TR-2 插件生命周期

- 注册全部通过 `ctx.on()` / `ctx.tools.register()` / `ctx.effect()`；自行创建的资源（watcher、连接、路由、定时器）必须进 `ctx.effect` 的 disposer。
- 路由注册使用 `ctx.effect(() => registerRoute({ connection }))`，内部走 `connection.fetch.register`；插件不直接持有
  HTTP server，也不在无 `connection` 的组合下强行降级。
- 配置用 Schemastery 导出同名 `Config`；非法配置在加载期抛错。
- 卸载必须无残留：监听器、路由、agent scope 注册、定时器全部撤销。

### TR-3 系统提示词注入（核心，rc.3 实机验证）

- 目标：提示词**只作用于绑定的会话**，不污染其他会话。
- 已采用方案（spike 结论）：`agent/created` 时 `createScope(ctx, agent)`，在返回的 scoped ctx 注册
  `systemPrompt.section({ name: 'prompt-scope:profile', order: getSectionOrder('MCP_SERVERS') - 100,
  interpolate: false, text: () => 当前渲染文本 })`；文本每次装配实时读取，档案切换/停用下一轮生效。
- 监听 `system-prompt/assemble` waterfall 移除被禁 MCP 的 instructions 段；`mode=replace` 时移除
  `deployment:persona-prefix` / `deployment:persona-suffix`。
- **禁止**在全局注册与宿主同名段落（如 `deployment:persona-prefix`）。
- **禁止**使用 `complete: true` 覆盖整个系统提示词；本插件 section 不声明 `complete`。
- 多会话隔离与卸载回收已由 `test/` 与 `scripts/acceptance` 真机验证。

### TR-4 Skill 过滤（实机验证）

- 宿主 `ctx.skills` 是分层合并注册表，**不能直接删除**别的 provider 的技能。
- 已采用方案：在 agent scope 注册同名 **mask provider**（`prompt-scope:skills`）。`list()` 用
  `ctx.skills.snapshot({ cwd, scope: scopeParentOf(agent) })` 读父 scope（global + 预设层）候选，
  对被禁用技能返回同名 `invocation: { modelInvocable: false, userInvocable: false }` 候选；按 registry
  的层优先规则，agent 层同名候选覆盖 global 与预设层同名条目，因此预设 `customSkillDirs`（如
  `dsh-doc`）与内置 `bundled` 技能都可按会话开关。
- provider 另按 OpenAI Agent Skills 约定补充发现 cwd 向上逐层 `.agents/skills`
  （`openai-project`）与 `extraSkillRoots`（`openai-custom`）的技能；DSH 已覆盖的根不重复扫描。
- 配置变化时调用 provider control 的 `invalidate()`，使 registry 目录缓存失效（`skills/change`），
  下一轮 `agent/pre-step` 重新生成技能目录；保存后 Host 另发 `agent-preset/selected`，让 Web Client
  丢弃按会话缓存的 `skills/list`，`/` 菜单立即刷新。
- 目录侧：有会话时按会话 cwd，无会话（配置页）时按默认预设 scope 读取、解析根默认 `$DSH_HOME`；
  `catalog.skills` 返回 `sources` 来源表供分组与说明，`cwd` 字段回显实际解析根。

### TR-5 MCP 过滤（静态过滤，rc.3 实机验证）

- 官方语义：每个 `@deepseek-ai/dsh-mcp-client` 条目在**其注册的 Cordis scope** 内生效，`serverName` 在该 scope 内唯一；
  连接与工具注册属于插件装载行为，本插件不动态增删。
- 已采用方案：profile/Agent 预设已注册的 MCP 工具按 public 名（`mcp__<server>__<tool>`）维护 agent scope 的
  `tools.restrict({ deny })`；`system-prompt/assemble` 过滤 `mcp:<server>` instructions 段；
  `tools.guard()` 对禁用工具调用返回拒绝原因；`tools/change` 时重算限制。
- **DSH 已注册的 MCP**：不动态挂载/卸载，也不新增 server 或管理 OAuth。
  UI 明确"本会话没有可用的 MCP server"表示当前组合没有注册 MCP；插件只做会话级过滤。

### TR-6 会话与作用域判定

- 会话标识来源：`exec.agent`（工具调用）、`ctx.agents.get(sessionId)`、`agent/session` 事件、client 传 sessionId。
- 状态机：每个会话一份 `EffectiveConfig { promptId, promptAppend, skills, mcp, pluginTools, sources }`，
  由 session > workspace > global 合并得出；持久化到 `layers/session-<sessionId>.json`。
- 作用域层写入：`layer.set` 只接受 global / workspace；`overrides.promptAppend` 仅会话层可写
  （非会话层返回 `bad-request`），合并时忽略非会话层该字段，`promptAppend` 只由 `session.set` 写入。
- 变更通知：技能 provider `invalidate()` 触发 `skills/change`（模型目录下一轮重算）；保存/恢复后再发
  `agent-preset/selected`（仅用于 Web Client 按会话目录缓存失效，不改真实 Agent 预设）。
- 多会话并发写同一数据文件：按 sessionId 分文件，避免跨会话锁竞争。

### TR-7 Client UI

- 管理界面注册在主界面左侧栏 `sidebar.panellist`（id `dsh-prompt-scope`，order 50，排在 MCP连接器之后）
  与对应 `main`（key `dsh-prompt-scope`）面板；入口标签走 locale 动态求值。管理页左侧是按
   「内容 / 分发 / 维护」分组的导航，包含**人设档案 / 能力方案 / 作用域 / 指令来源 / 技能来源 /
  MCP / 插件工具 / 回收站**八个页面，右侧是当前页标题、说明与内容；侧栏底部常驻指标（配置层 / 已接管 /
  待清理）与数据目录，页头显示可写状态与刷新入口。插件卡片页只保留摘要与引导。
- 作用域页：会话层由会话抽屉编辑；工作区层与全局层用结构化面板（指令 / 技能 / MCP × 跟随 / 覆盖）
  编辑，并提供项目级预演与「未冻结会话将受影响」提示，不提供 JSON 覆盖项与临时追加文本。
- 会话侧：`conversation.input.left` 的入口按钮 + `shell.overlay` 的右侧抽屉（frame-wide floating layer，
  `position: fixed` 相对视口）；不使用 `ui-conversation` 内部插槽。
- 抽屉内容：当前生效能力方案、提示词、skill 勾选、MCP server/工具勾选（server 全选联动工具）、保存前预览、恢复默认、会话前选择；未保存改动常驻提醒与关闭确认。
- 弹窗：预览与二次确认使用原生 `<dialog>` + `showModal()`（浏览器 top layer），预览弹窗固定高度、
  正文内部滚动；附加信息（「合并 N 份」、作用域层、读取规则、该来源的技能）用锚定按钮的悬浮面板
  展示，不改变页面高度。
- 文案走 locale 中英文（`@deepseek-ai/dsh-client-locale`）；先用原生元素与 CSS 注入，不依赖 baseline
  之外的 UI 包。
- Client 不得直接读文件系统；数据经 `/api/prompt-scope` 的 op 获取。

### TR-8 路由契约

- 单条 exact 路由 `/api/prompt-scope`（POST）：请求体 `{ op, args? }`，响应
  `{ ok: true, ...result }` / `{ ok: false, code, error }`。
- 注册方式：`connection.fetch.register({ path, methods: ['POST'], requestBody: 'buffered', fetch })`，
  由宿主共享 `/api` 通道完成 Host/Origin 校验、浏览器 cookie 认证与 owner principal 门禁；插件不重复实现
  header 门禁，也不开放未认证回环降级。
- 业务错误用 HTTP 200 + `{ ok:false }`；非法请求 400；未知路由/卸载后 404；内部错误 500。
- 入参做 schema 校验（拒绝未知字段、长度/数组上限、slug/绝对路径校验），拒绝未知 op。

### TR-9 配置项（Schemastery）

实际配置（默认值写在 schema，非法值加载期抛错）：

| 字段 | 默认 | 说明 |
|---|---|---|
| `storageDir` | `""` | 数据目录；空＝`$DSH_HOME/prompt-scope`，必须绝对路径 |
| `promptMode` | `append` | 无人设档案时的默认注入方式 |
| `exposeTools` | `false` | 保留占位（规划中的 `pscope_*` 模型工具，当前未实现） |
| `maxBackups` | `5` | 每文件备份份数（0..100） |
| `locked` | `false` | 只读模式 |
| `ignoreAgentsMd` | `true` | 已废弃（保留兼容）：指令文件改用独立「预览指令」 |
| `sessionCacheMax` | `200` | 会话状态缓存上限（保留位） |
| `disabledSkillSources` | `[]` | 从目录中排除的技能来源 |
| `disabledInstructionSources` | `[]` | 从模型可见指令中排除的指令来源 |
| `pendingSelectionTtlMs` | `120000` | 会话前选择记录有效期 |
| `extraSkillRoots` | `[]` | 追加技能根（绝对路径） |
| `extraAgentsRoots` | `[]` | 追加指令文件目录（绝对路径；读取顶层 `AGENTS.md` / `CLAUDE.md`） |

用户级「技能来源」与「指令来源」页面把 `skillRoots` / `agentsRoots` / `disabledSkillSources` /
`disabledInstructionSources` 保存到 `$DSH_HOME/prompt-scope/settings.json`：排除项覆盖部署配置，
自定义根与指令目录追加到
`config.extraSkillRoots` / `config.extraAgentsRoots` 之后（去重）；`settings.get` / `settings.save`
提供读写与热失效。

---

## 6. 数据结构（实际）

```jsonc
// capability plan（代码/接口字段名为 plan）
{
  "id": "plan-review",
  "name": "代码审查",
  "promptId": "prompt-review",
  "skills": { "enabled": ["git-summary"], "disabled": ["php-laravel"] },
  "mcp": { "mode": "only", "servers": ["github"], "disabled": [], "disabledTools": { "github": ["create_issue"] } },
  "pluginTools": { "mode": "all", "groups": [], "disabled": [], "disabledTools": {} },
  "createdAt": "...", "updatedAt": "..."
}

// session layer：layers/session-<sessionId>.json
{
  "scope": "session",
  "key": "session-...",
  "planId": "plan-review",
  "cwd": "/path/to/workspace",
  "overrides": { "promptAppend": "临时补充要求……", "skills": { "disabled": ["x"] } },
  "updatedAt": "..."
}

// workspace layer：layers/workspace-<hash>.json
// global 层同构，key 固定 "global"、无 cwd。两层都不得含 promptAppend。
{
  "scope": "workspace",
  "key": "<sha1(cwd) 前 16 位>",
  "cwd": "/path/to/workspace",
  "planId": "plan-review",
  "overrides": { "skills": { "mode": "only", "enabled": ["git-summary"], "disabled": [] } },
  "updatedAt": "..."
}
```

---

## 7. 验收标准（必须逐条真机通过）

> 最近一次全量回归：2026-12-12，dsh 0.3.0-alpha.1，`node scripts/acceptance/run.mjs --fresh` →
> **PASS 43 / FAIL 0 / SKIP 2**（SKIP：--with-assembly 装配专项与 --cleanup）。

1. `dsh plugin --profile web add <包名>` 安装、重启，插件卡片与输入框按钮出现。
2. `dsh --profile web --dump-config` 只多出本插件一行，无覆盖他人行、无警告。
3. 通过 workspace/global 层或 `session.prepare` 为新会话选能力方案《代码审查》→ 该会话日志中
   `system/message` 含能力方案提示词；另一会话不含。
4. 会话中禁用技能 X → `skill` 工具目录不含 X，调用 X 被拒并返回明确错误；会话 B 不受影响。
5. 会话中关闭 MCP server → 工具 schema 无该 server 工具，system prompt 无其 instructions；其他会话正常。
6. 「预览提示词」按当前草稿预演的段落与保存后真实装配一致（与 session 日志比对），来源与顺序正确；预览不写配置。
7. 设置非法配置（如 storageDir 为相对路径）→ 加载期报错，不静默运行。
8. 卸载插件 → 监听器/路由/scope 注册全部释放，DSH 正常启动；数据目录保留。
9. 全程无 `/root`、无开发机绝对路径、无对 `~/.agents` 的写入。
10. 多会话并发修改互不串扰（10 次快速切换压测）。
11. 与官方 Agent 预设共存：standard 模式下插件正常装载；切换 blank 会话的官方预设不导致本插件
    注册失效/串扰；replace 档案按文档覆盖 persona 段。
12. 保存/恢复会话能力后，输入框 `/` 技能菜单立即反映禁用名单（无需刷新页面）。
13. 「技能来源」设置：保存一个存在的自定义根后 `catalog.skills` 出现该目录技能；相对路径/不存在目录
    返回 `bad-request`；排除来源后目录与模型可见技能中都不再出现。
14. MCP 模式生效：`all` 模式下取消勾选某 server 后 `session.state` 的 `mcp.disabled` 命中、`catalog.mcp`
    的 server 与工具 `enabled=false`，新接入的 server 仍默认 `enabled=true`；切到 `only` 并清空名单后
    全部 server 停用。插件工具组切换只改 `pluginTools`，`catalog.mcp` 里真实 server 的 `enabled` 不变。
15. 技能来源与分组：无会话 `catalog.skills` 的解析根是 `$DSH_HOME`（不是 `dsh web` 启动目录），所有带
    `path` 的技能条目指向真实存在的文件；技能分组按来源 rank 排列，组标题带 rank 与技能数。
16. 插件工具：管理页「插件工具」按插件归属列出工具组；全局排除某组后该组工具不再出现在模型工具
    清单、调用被拒；会话面板取消某组只停用本会话；本会话未提供的组只读且勾选不生效。
17. 工作区层结构化编辑：跟随 / 覆盖 / 恢复跟随三态正确——覆盖块写入层文件，跟随块不写字段；
    JSON 覆盖项与临时追加文本不再出现在作用域表单里。
18. 工作区层预览：项目链指令、项目级技能与项目 `.mcp.json` 按该 cwd 解析；提示词预览标注
    「只含本插件贡献的段」；能力方案编辑器没有「项目级技能解析目录」输入。
19. 非会话层 `layer.set` 带 `promptAppend` 返回 `bad-request`；已冻结会话不随工作区层变更漂移。

---

## 8. 非功能需求

- 启动开销：插件加载 < 200ms，不阻塞主流程；预览渲染 < 100ms（不排队等模型）。
- 内存：会话配置缓存有上限（如 200 会话 LRU）。
- 无遥测、无外部网络请求（导入导出纯本地）。
- 兼容：DSH `>=0.2.3-alpha.3 <0.4.0`；升级前用 `engines.dsh` 与运行时版本检查。

---

## 9. 交付物与验证方式

1. **行为契约**：TR-3/TR-4/TR-5 的 scoped 机制结论写入本文与 `docs/design.md`，以安装版实机验证为准。
2. **Host**：状态存储、作用域合并、提示词注册、技能 mask/补充发现、MCP 静态过滤、管理路由。
3. **Client**：管理页（人设档案 / 能力方案 / 作用域 / 指令来源 / 技能来源 / MCP / 插件工具 / 回收站）、
   会话抽屉与保存前预览弹窗、
   中英文 locale、会话前选择。
4. **测试**：`pnpm test` 单元测试（合并优先级、校验、原子写、面板草稿、技能分组、目录失效通知、
   技能来源设置、MCP 停用名单）+ `pnpm run accept` 真机验收（安装/启动/门禁/真实装配/CRUD/隔离/卸载）。
5. **交付**：npm 包（预构建 `lib/`、`cordis.patch.yml`、`locale/`、`icon.svg`）、README、CHANGELOG。

### 复核顺序（维护者）

```
1. 读安装版（当前 0.2.3-alpha.2）的 docs/subsystems/{system-prompt,skills,mcp,scope,client-modules}.md
2. 对照 docs/design.md §4（agent scope 与官方 Agent 预设的分层）复核边界
3. 修改后跑 pnpm run typecheck / pnpm test / pnpm run build / pnpm run accept
```

---

## 10. 通用工程底线（必须遵守）

1. 禁止把开发机绝对路径（`/root/...`、`/home/<someone>/...`）写进代码或配置。
2. 禁止在 bundle patch 中覆盖非本插件的行（会导致用户模型、provider、默认 Agent 预设被篡改）。
3. 禁止写 `~/.agents/AGENTS.md`、禁止改 profile `cordis.patch.yml`。
4. 禁止全局注册与宿主冲突的提示词段名；禁止默认 `complete: true`。
5. 禁止用 `node:vm` 当安全边界；禁止在渲染器里做 I/O。
6. 禁止静默吞异常；写失败必须返回可读错误并保留原文件。
7. 禁止提交未经真机验证的清理逻辑（卸载测试必须通过）。

---

## 11. 参考

- 当前安装：`~/.nvm/versions/node/v26.12.1/lib/node_modules/@deepseek-ai/dsh`（0.2.3-alpha.2）
- 源码与文档：`~/dsh/deepseek-harness`（`docs/subsystems/`、`packages/core/system-prompt`、`packages/skill`、`packages/mcp`）
- 只以上述官方源码与文档为准；不要搜索或参考任何第三方插件仓库。
