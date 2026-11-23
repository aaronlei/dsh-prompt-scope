# DSH 插件需求书：dsh-prompt-scope（会话级提示词与能力管理器）

> 交付对象：编码模型（可直接作为开发任务书使用）
> 插件 id / 包名：`dsh-prompt-scope` ｜ 数据目录：`$DSH_HOME/prompt-scope/` ｜ 模型工具前缀：`pscope_`
> 版本：2026-11-18，针对 DeepSeek Harness **0.2.2-rc.3**（web profile，Node v26.12.1）
> 状态：已实现并通过 rc.3 真机验收（Host + Web Client）；本文保留为行为契约与验收依据
>
> **术语**：用户界面的「能力方案」= 一套「提示词档案 + 技能名单 + MCP 名单」。代码、HTTP op 与磁盘
> 布局统一使用 `plan`（`plan.*`、`plans/<id>.json`、`planId`），与界面术语「能力方案」一一对应。
> 「Agent 预设」专指 DSH 官方的组合级功能（`@deepseek-ai/dsh-agent-preset`），与本插件的能力方案无关。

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
  本插件对 DSH 已注册的 server/工具做会话级减法，并对**用户自定义目录**里的 server 做会话级挂载（可选增量）。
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
- **US3** 打开预览，看到模型实际收到的完整系统提示词（按装配顺序分段、标注来源、估算 token）。
- **US4** 我新建的提示词不写进 `~/.agents/AGENTS.md`，旧文件对我的新会话无影响（可配置是否忽略）。
- **US5** 同时开两个对话，A 用《写作》能力方案、B 用《编程》能力方案，技能/MCP/提示词互不干扰。

### 2.4 与官方 Agent 预设的关系

| 维度 | 官方 Agent 预设 | 本插件的能力方案 |
|---|---|---|
| 本质 | 一组 Cordis 子插件行（组合级） | 提示词档案 + 技能名单 + MCP 名单（会话级配置） |
| 作用域 | preset scope，新会话绑定 | agent scope，按会话生效 |
| 生效时机 | 新会话创建时；空白会话可切、开聊后锁定 | 保存后下一轮请求生效，可随时修改 |
| 能力范围 | 可增可减（工具、persona、skill provider、MCP client） | 默认只减（技能/MCP 过滤）+ 自定义 MCP 目录可增 + 追加/替换提示词 |
| 数据 | profile/bundle 的 `@deepseek-ai/dsh-agent-preset` 行 | 插件自管 `$DSH_HOME/prompt-scope/` JSON |

已知边界（实现与验收都必须遵守）：

- **技能来源**：本插件面板只列 global 层技能（如 `skill-office`）和它按 OpenAI 约定补充发现的目录
  （`~/.agents/skills` 等）。官方预设内 `skill-filesystem` 独有根（典型：`dsh-doc`、`~/.dsh/skills`）
  不在面板内，也无法被会话禁用；`~/.agents/skills` 等两侧都会发现的同名技能，本插件在 agent 层
  的同名 mask 候选可覆盖并生效。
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
   DSH 已注册的 server 只做静态过滤；用户自定义 MCP 目录中的 server 按会话真实挂载/卸载。
3. **提示词库**：多套系统提示词档案的 CRUD、导入导出、启用/停用。
4. **能力方案**：一套能力方案 = 提示词档案 + skill 名单 + MCP 名单，可绑定到全局/工作区/会话。
5. **对话前选择**：会话未运行时，按工作区 cwd 写入待消费记录（`session.prepare`），Agent 创建时消费一次。
6. **对话中修改**：实时生效（下一轮模型请求），UI 明示 prompt cache 失效成本。
7. **最终提示词预览**：按真实装配顺序展示段落与来源，支持逐段覆盖/停用（仅作用于当前会话）。
8. **审计与回滚**：所有写操作有确认、自动备份、可恢复；提供"恢复默认"。
9. **持久化**：插件自管目录 `$DSH_HOME/prompt-scope/`，不写 profile patch、不写 `~/.agents`。
10. **技能来源设置（全局）**：设置页管理 OpenAI 标准目录总开关、用户追加的技能根与按来源排除；
    保存后热失效技能目录，影响本插件补充发现与会话开关，不改变官方 Agent 预设的扫描根。
11. **子 agent 继承**：DSH 的 spawn / fork / team 子会话创建时，若没有自己的会话层，复制父会话
    的 session 层（提示词、技能开关、MCP 名单），使子 agent 与父 agent 使用同一套会话能力；
    子会话之后单独保存配置时独立。

### 3.2 不做

- 不替换宿主技能发现根（只做过滤与 OpenAI 标准目录补充）。
- 不替代或修改官方 Agent 预设；不动态装载/卸载 MCP client、skill provider 或插件行来新增能力。
- 不修改 DSH 源码、不打包 MCP server 本体。
- 不做多 agent 编排、记忆、会话归档。
- 不提供"越狱/绕过审批"能力，不修改权限档位。

---

## 4. 功能需求（FR）

### FR-1 会话级 Skill 开关

- 列出本插件可见的技能：global 层技能（来源 `bundled` / `runtime` / 插件 provider）与按 OpenAI
  Agent Skills 约定补充发现的目录技能（`openai-project` / `openai-user` / `openai-admin` / `openai-custom`）。
  preset 内 `skill-filesystem` 独有技能不在面板内（见 §2.4）。
- 扫描根与按来源排除由全局「技能来源」设置页管理（FR-11）：`settings.get/save` 读写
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
- 工具级：展开 server 勾选要保留的工具；未勾选的工具一律隐藏；server 后续新增的工具默认隐藏，需显式勾选。
- 对 DSH 已注册的 server：不动态挂载/卸载，只做会话级可见性过滤。
- 对用户自定义 MCP 目录中的 server：按会话真实挂载（见 FR-12），禁用即卸载。
- 验收：关闭 server 后本会话工具 schema 无该 server 的前缀工具；system prompt 无其 instructions；其他会话不受影响。

### FR-3 提示词库

- 提示词档案字段：`id`、`name`、`description`、`body`（Markdown）、`mode`（append/replace）、`tags`、`createdAt`、`updatedAt`。
  `body` 可引用 `{{cwd}}`、`{{model}}` 等模板变量；无独立 `vars` 字段，未知变量原样保留、不崩溃。
- 支持新建、编辑、复制、删除（软删除进回收站）、搜索、导入/导出 JSON。
- **注入方式**：作为**会话作用域**的系统提示词段注入（见 TR-3），不改 `~/.agents/AGENTS.md`、不写 profile patch。
- 提供"是否叠加在宿主既有提示词之后"开关：叠加（append）或替换人设段（replace persona-prefix）。默认 append，避免破坏宿主行为。

### FR-4 能力方案与作用域

- 能力方案 = `{ name, promptId, skills: { enabled[], disabled[] }, mcp: { servers[], disabledTools{},
  knownTools{}? } }`（磁盘/接口字段名为 `planId`，见顶部术语）。
- 三层作用域：`global`（默认）/ `workspace`（按会话 cwd）/ `session`；优先级 **session > workspace > global**。
- 新建空会话时：优先 session 绑定 → workspace 默认 → global 默认；无任何绑定时用"全启用 + 不追加提示词"。
- 切换能力方案对**已存在会话**同样生效（保存后下一轮请求应用）；新建会话通过 session 层绑定或
  `session.prepare` 的待消费记录初始化。能力方案与官方 Agent 预设互不改写（见 §2.4）。

### FR-5 对话开始前选择

- 会话未运行时，面板提供"会话开始前选择"：按工作区 cwd 写入待消费记录（`session.prepare`），
  Host 在该目录的新 Agent 创建时消费一次（有效期见 `pendingSelectionTtlMs`）。
- 已有运行中 Agent 时，面板直接修改其会话层。
- 验收：新会话首轮 system prompt 包含所选能力方案绑定的提示词；会话级记录可在预览面板查看。

### FR-6 对话中修改

- 面板提供与对话前选择相同的开关与能力方案切换。
- 保存后从下一轮请求生效；UI 显示"已生效，下一轮请求起应用（prompt cache 将失效，成本略升）"。
- 不做历史消息改写，不重放已有轮次。

### FR-7 最终提示词预览

- 按真实装配顺序展示：段落名、来源（宿主/插件名）、order、字数、token 估算、是否启用。
- 区分"宿主固定段落"（只读）与"本插件注入段落"（可编辑/停用/排序）。
- 展示最终渲染文本（变量已替换），一键复制。
- 数据必须来自**当前会话的真实装配**（读 agent scope 的装配结果或快照），不能凭本地配置臆造。

### FR-8 持久化与回滚

- 数据目录：`$DSH_HOME/prompt-scope/`（默认 `~/.dsh/prompt-scope/`）。
  - `prompts/<id>.json`、`plans/<id>.json`、`layers/global-global.json`、
    `layers/workspace-<hash>.json`、`layers/session-<sessionId>.json`、`settings.json`、`trash/`、`backups/`。
- 所有写入：临时文件 + `rename` 原子替换；写前保留最近 `maxBackups` 版备份（默认 5）。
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

### FR-11 技能来源设置（全局）

- 插件卡片页新增「技能来源」页签，管理本插件**补充发现**的范围，不是会话级开关。
- **OpenAI 标准目录总开关**（`openaiSkills`）：关闭后不扫描 `~/.agents/skills`、
  `${CODEX_HOME:-~/.codex}/skills`、项目 `.agents/skills`、POSIX `/etc/codex/skills`；用户追加根仍扫描。
- **自定义根**（`skillRoots`）：只接受绝对路径；保存时校验目录存在且是目录、去重、数量上限（32）；
  与部署配置 `config.extraSkillRoots` 合并（部署根不能被用户删除）。
- **排除来源**（`disabledSkillSources`）：按来源标签隐藏本插件目录与模型可见技能；Hosted 技能通过
  agent 层同名 mask 覆盖，用户补充技能直接不返回。
- 持久化：`settings.json`（与 prompts/plans/layers 并列），不写 profile patch；`config.locked=true`
  时拒绝写入。
- 保存后：清 OpenAI 扫描缓存、让所有活跃会话的 skill provider 失效（`skills/change`），并发
  `agent-preset/selected` 使浏览器端 `/` 菜单缓存失效；新来源从下一次目录读取生效。
- 边界：本页不改变官方 Agent 预设内 `skill-filesystem` 的扫描根；把 `~/.dsh/skills` 等加入
  「自定义根」只是让本插件也能发现并做会话级开关，官方预设行为不变。

---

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

### TR-4 Skill 过滤（rc.3 实机验证）

- 宿主 `ctx.skills` 是分层合并注册表，**不能直接删除**别的 provider 的技能。
- 已采用方案：在 agent scope 注册同名 **mask provider**（`prompt-scope:skills`）。`list()` 用
  `ctx.skills.snapshot({ cwd })`（不带 scope）取 global 层候选，对被禁用技能返回同名
  `invocation: { modelInvocable: false, userInvocable: false }` 候选；按 registry 的层优先规则，
  agent 层同名候选覆盖 global 与 preset 层同名条目。provider 同时按 OpenAI Agent Skills 约定补充发现
  `~/.agents/skills`、`${CODEX_HOME:-~/.codex}/skills`、项目 `.agents/skills`、`/etc/codex/skills`
  与 `extraSkillRoots` 的技能。
- 配置变化时调用 provider control 的 `invalidate()`，使 registry 目录缓存失效（`skills/change`），
  下一轮 `agent/pre-step` 重新生成技能目录；保存后 Host 另发 `agent-preset/selected`，让 Web Client
  丢弃按会话缓存的 `skills/list`，`/` 菜单立即刷新。
- 已知边界：preset 内 `skill-filesystem` 独有技能不在本插件 provider/目录内，无法按会话禁用（见 §2.4）。

### TR-5 MCP 过滤（静态过滤，rc.3 实机验证）

- 官方语义：每个 `@deepseek-ai/dsh-mcp-client` 条目在**其注册的 Cordis scope** 内生效，`serverName` 在该 scope 内唯一；
  连接与工具注册属于插件装载行为，本插件不动态增删。
- 已采用方案：profile/Agent 预设已注册的 MCP 工具按 public 名（`mcp__<server>__<tool>`）维护 agent scope 的
  `tools.restrict({ deny })`；`system-prompt/assemble` 过滤 `mcp:<server>` instructions 段；
  `tools.guard()` 对禁用工具调用返回拒绝原因；`tools/change` 时重算限制。
- **DSH 已注册的 MCP**：不动态挂载/卸载。UI 明确"本会话没有可用的 MCP server"表示当前组合没有注册 MCP。
- **用户自定义 MCP 目录（可选增量）**：按会话真实挂载 `dsh-mcp-client`。
  `mcp-client` 用 `scopeOf(ctx)` 决定命名空间归属，挂在 `agent.ctx` 上即会话级；
  会话禁用/结束即卸载连接，其他会话不可见。`serverName` 加 `ps-` 前缀避免与已配置 server 重名，
  `failOnStartupError: false` 保证单个坏条目不影响会话创建。

### TR-6 会话与作用域判定

- 会话标识来源：`exec.agent`（工具调用）、`ctx.agents.get(sessionId)`、`agent/session` 事件、client 传 sessionId。
- 状态机：每个会话一份 `EffectiveConfig { promptId, promptAppend, skills, mcp, sources }`，由
  session > workspace > global 合并得出；持久化到 `layers/session-<sessionId>.json`。
- 变更通知：技能 provider `invalidate()` 触发 `skills/change`（模型目录下一轮重算）；保存/恢复后再发
  `agent-preset/selected`（仅用于 Web Client 按会话目录缓存失效，不改真实 Agent 预设）。
- 多会话并发写同一数据文件：按 sessionId 分文件，避免跨会话锁竞争。

### TR-7 Client UI

- 管理界面注册在插件卡片页 `plugins.bundle.config`（key `dsh-prompt-scope`），四个页签
  **提示词库 / 能力方案 / 作用域 / 技能来源**；不再注册 `settings.section`。
- 会话侧：`conversation.input.left` 的入口按钮 + `shell.overlay` 的右侧抽屉（frame-wide floating layer，
  `position: fixed` 相对视口）；不使用 `ui-conversation` 内部插槽。
- 面板内容：当前生效能力方案、提示词、skill 勾选、MCP server/工具勾选、预览、恢复默认、会话前选择。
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
| `promptMode` | `append` | 无提示词档案时的默认注入方式 |
| `exposeTools` | `false` | 保留占位（规划中的 `pscope_*` 模型工具，当前未实现） |
| `maxBackups` | `5` | 每文件备份份数（0..100） |
| `locked` | `false` | 只读模式 |
| `ignoreAgentsMd` | `true` | 预览时是否忽略宿主 `AGENTS.md` 消息 |
| `sessionCacheMax` | `200` | 会话状态缓存上限（保留位） |
| `disabledSkillSources` | `[]` | 从目录中排除的技能来源 |
| `pendingSelectionTtlMs` | `120000` | 会话前选择记录有效期 |
| `openaiSkills` | `true` | 扫描 OpenAI Agent Skills 标准目录 |
| `extraSkillRoots` | `[]` | 追加技能根（绝对路径） |

用户级「技能来源」页签把 `openaiSkills` / `skillRoots` / `disabledSkillSources` 保存到
`$DSH_HOME/prompt-scope/settings.json`：开关与排除项覆盖部署配置，自定义根追加到
`config.extraSkillRoots` 之后（去重）；`settings.get` / `settings.save` 提供读写与热失效。

---

## 6. 数据结构（实际）

```jsonc
// capability plan（代码/接口字段名为 plan）
{
  "id": "plan-review",
  "name": "代码审查",
  "promptId": "prompt-review",
  "skills": { "enabled": ["git-summary"], "disabled": ["php-laravel"] },
  "mcp": { "servers": ["github"], "disabledTools": { "github": ["create_issue"] } },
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
```

---

## 7. 验收标准（必须逐条真机通过）

> 最近一次全量回归：2026-11-18，dsh 0.2.2-rc.3，`pnpm run accept --with-assembly` → **PASS 32 / FAIL 0 / SKIP 1**
> （SKIP 为未指定 `--cleanup`）。

1. `dsh plugin --profile web add <包名>` 安装、重启，插件卡片页与输入框按钮出现。
2. `dsh --profile web --dump-config` 只多出本插件一行，无覆盖他人行、无警告。
3. 通过 workspace/global 层或 `session.prepare` 为新会话选能力方案《代码审查》→ 该会话日志中
   `system/message` 含能力方案提示词；另一会话不含。
4. 会话中禁用技能 X → `skill` 工具目录不含 X，调用 X 被拒并返回明确错误；会话 B 不受影响。
5. 会话中关闭 MCP server → 工具 schema 无该 server 工具，system prompt 无其 instructions；其他会话正常。
6. 预览面板展示的段落与真实装配一致（与 session 日志比对），来源与顺序正确。
7. 设置非法配置（如 storageDir 为相对路径）→ 加载期报错，不静默运行。
8. 卸载插件 → 监听器/路由/scope 注册全部释放，DSH 正常启动；数据目录保留。
9. 全程无 `/root`、无开发机绝对路径、无对 `~/.agents` 的写入。
10. 多会话并发修改互不串扰（10 次快速切换压测）。
11. 与官方 Agent 预设共存：standard 模式下插件正常装载；切换 blank 会话的官方预设不导致本插件
    注册失效/串扰；replace 档案按文档覆盖 persona 段。
12. 保存/恢复会话能力后，输入框 `/` 技能菜单立即反映禁用名单（无需刷新页面）。
13. 「技能来源」设置：保存一个存在的自定义根后 `catalog.skills` 出现该目录技能；相对路径/不存在目录
    返回 `bad-request`；`openaiSkills` 关闭后标准目录不再扫描；排除来源不再出现在目录与模型可见技能中。

---

## 8. 非功能需求

- 启动开销：插件加载 < 200ms，不阻塞主流程；预览渲染 < 100ms（不排队等模型）。
- 内存：会话配置缓存有上限（如 200 会话 LRU）。
- 无遥测、无外部网络请求（导入导出纯本地）。
- 兼容：DSH `>=0.2.2-rc.3 <0.3.0`；升级前用 `engines.dsh` 与运行时版本检查。

---

## 9. 交付物与已完成的开发流程

1. **Spike（已完成）**：TR-3/TR-4/TR-5 的结论已写入对应章节；以 rc.3 安装版实机验证为准。
2. **Host 实现（已完成）**：状态存储、作用域合并、提示词注册、skill mask/补充发现、MCP 静态过滤、路由。
3. **Client 实现（已完成）**：插件卡片页、会话抽屉、预览、中英文 locale、会话前选择。
4. **测试（已完成）**：`pnpm test` 单元测试（合并优先级、校验、原子写、面板草稿、目录失效通知、技能来源设置）+
   `pnpm run accept` 真机验收（安装/启动/门禁/真实装配/CRUD/隔离/卸载）。
5. **交付**：npm 包（预构建 `lib/`、`cordis.patch.yml`、`locale/`、`icon.svg`）、README、CHANGELOG。

### 复核顺序（实现已完成，保留给维护者）

```
1. 读安装版 0.2.2-rc.3 的 docs/subsystems/{system-prompt,skills,mcp,scope,client-modules}.md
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

- 当前安装：`/home/zl/.nvm/versions/node/v26.12.1/lib/node_modules/@deepseek-ai/dsh`（0.2.2-rc.3）
- 源码与文档：`/home/zl/dsh/deepseek-harness`（`docs/subsystems/`、`packages/core/system-prompt`、`packages/skill`、`packages/mcp`）
- 只以上述官方源码与文档为准；不要搜索或参考任何第三方插件仓库。
