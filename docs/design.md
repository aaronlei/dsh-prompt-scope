# 实现设计（契约文档）

> 本文是实现期对 `docs/requirements.md` 的落地契约：数据模型、作用域合并、Host scoped 机制、
> HTTP API、Client 插槽与文件分工。实现以本文为准；与需求书冲突时以需求书的原则为准并在 PR 中说明。
> 目标运行时：DSH **0.2.2-rc.3**（安装版）web profile，Node 26。

## 0. 术语

- **能力方案**（capability plan）：用户界面中的一套「提示词档案 + 技能名单 + MCP 名单」。
  代码、HTTP op 与磁盘布局统一使用 `plan`（`plan.*`、`plans/<id>.json`、`planId`），与界面术语一一对应；
  旧数据的 `presets/`、`presetId`、`preset-*` 在加载时自动迁移。
- **Agent 预设**（agent preset）：DSH 官方的组合级概念，由 `@deepseek-ai/dsh-agent-preset`
  声明一组子插件行。与本插件的能力方案无关，分层关系见 §4。

## 1. 架构

```
浏览器 Client (src/client/**)                 Host (src/**)
  ├─ 插件卡片页：提示词库 / 能力方案 / 作用域 / 来源  ├─ 状态存储 (store) → $DSH_HOME/prompt-scope/
  ├─ 会话按钮 + 浮层面板                        ├─ 作用域合并 → EffectiveConfig
  └─ 预览页                                     ├─ scoped 运行时：agent scope 注册/过滤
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
/** 提示词档案。 */
interface PromptProfile {
  id: string
  name: string                 // 1..80
  description: string          // 0..500，默认 ""
  body: string                 // Markdown，0..200_000
  mode: 'append' | 'replace'   // append=叠加在宿主提示词后；replace=屏蔽宿主 persona 段
  tags: string[]               // 0..10，每个 1..32
  createdAt: string
  updatedAt: string
  deletedAt?: string           // 软删除（回收站）
}

/** 能力方案组合。 */
interface Plan {
  id: string
  name: string                 // 1..80
  description: string          // 0..500
  promptId: string | null      // null = 不添加提示词
  skills: {
    enabled: string[]          // 非空 = 白名单（只启用这些）；空 = 全部启用
    disabled: string[]         // 黑名单，优先于 enabled
  }
  mcp: {
    servers: string[]          // 非空 = 白名单（只启用这些 server）；空 = 全部启用
    disabledTools: Record<string, string[]>  // server → 被隐藏的工具名（原始名）
    knownTools?: Record<string, string[]>    // server → 已确认过的工具名；不在其中的新工具默认隐藏
  }
  createdAt: string
  updatedAt: string
  deletedAt?: string
}

/** 作用域层。key：global 固定 "global"；workspace=sha1(cwd) 前 16 位；session=sessionId。 */
interface ScopeLayer {
  scope: 'global' | 'workspace' | 'session'
  key: string
  planId: string | null
  cwd?: string                 // workspace 层记录原始 cwd
  overrides: Overrides         // 该层对能力方案的局部覆盖
  updatedAt: string
}

/** 逐字段覆盖（undefined=不覆盖，null=显式清空）。 */
interface Overrides {
  promptId?: string | null
  promptAppend?: string | null      // 临时追加文本（追加在最终提示词末尾）
  skills?: { enabled?: string[]; disabled?: string[] }
  mcp?: {
    servers?: string[]
    disabledTools?: Record<string, string[]>
    knownTools?: Record<string, string[]>   // 同上，逐字段覆盖
  }
}

/** 合并结果（会话实际生效配置）。 */
interface EffectiveConfig {
  promptId: string | null
  promptMode: 'append' | 'replace'   // 来自档案；无档案时 config.promptMode
  promptAppend: string
  skills: { enabled: string[]; disabled: string[] }
  mcp: { servers: string[]; disabledTools: Record<string, string[]> }
  sources: { planId: string | null; sessionLayer: boolean; workspaceLayer: boolean; globalLayer: boolean }
}

/** 用户级技能来源设置（settings.json；全局，不属于会话层）。 */
interface SkillSettings {
  openaiSkills: boolean        // 覆盖 config.openaiSkills
  skillRoots: string[]         // 用户追加的绝对路径根（追加到 config.extraSkillRoots）
  disabledSkillSources: string[] // 覆盖 config.disabledSkillSources
  updatedAt: string
}
```

合并规则：**session > workspace > global**，先取最具体层存在的字段（整对象替换，不深合并），
未提供的字段继续向上一层取；`overrides` 按字段粒度覆盖能力方案。array 字段整体替换，不做并集。
最终生效技能 = `enabled` 白名单（若空则全集）减去 `disabled`；MCP 同理。

### 2.1 黑白名单的编辑约束

数据层保留 `enabled` 与 `disabled` 两个字段：分层覆盖时，global 层写 `disabled`、session 层只覆盖
`enabled`，合并结果天然是两个字段并存，禁不掉。

但**写入时不允许混用**，界面上也不给入口：

- 能力方案编辑器用 `skillMode` 二选一——`all`（全空=不限）与 `only`（白名单）。切到 `only` 时
  未勾选的技能全部不可用，这一点在文案里写明，避免"我只想放行 A"被理解成"其余照旧"。
- 同一技能名同时出现在 `enabled` 与 `disabled` 时，`validateSkillOverride` 直接报 `bad-request`。
  这类写入必然是笔误，`disabled` 恒优先会让它静默生效，看起来配了其实没配。
- 会话面板（`session-draft.ts`）本来就按 `whitelistMode` 二选一，不产出混用名单。

## 3. 存储布局

```
$DSH_HOME/prompt-scope/          # config.storageDir 可覆盖，必须绝对路径
  prompts/<id>.json
  plans/<id>.json
  layers/<scope>-<key>.json      # global-global.json / workspace-<hash>.json / session-<id>.json
  trash/<kind>-<id>-<ts>.json    # 软删除对象快照
  backups/<path-hash>/<ts>.json  # 每文件最近 maxBackups 份
  settings.json                  # 来源设置（skillRoots / agentsRoots / mcpFiles / disabledSkillSources）
  state.json                     # 插件级元数据（version、lastCleanup）
```

写入：`tmp + rename` 原子替换；写前备份；`readJson` 损坏时回退并记录警告。
兼容：`PromptScopeStore` 构造时执行一次幂等迁移——`presets/` 文件搬到 `plans/`，层文件字段
`presetId` 改写为 `planId`，`trash/preset-*` 重命名为 `trash/plan-*`；冲突或损坏的原文件保留并告警。
迁移属于数据格式升级，不受 `config.locked` 只读开关影响。
路径安全：所有 id 先校验 slug，`..`/`/`/`\\`/NUL 一律拒绝；读文件前 `resolve` 后必须仍在数据目录内。

`settings.json` 的三个路径列表都是「提供才更新」：技能来源页提交 `skillRoots` / `agentsRoots`，
MCP 页签只提交 `mcpFiles`，另一个页签保存时不会清空对方。旧文件缺少后加字段时按空列表读取。

## 3.1 追加的 MCP server

`extraMcpFiles` 里的 server 由本插件按会话挂载，与宿主的 server 是两条独立通道：

| | 宿主 server | 追加 server |
|---|---|---|
| 定义来源 | profile 配置 | 配置文件（`servers: { <name>: <条目> }`） |
| 挂载位置 | 宿主 global / 预设层 | `agent.ctx.plugin(McpClient, ...)`（agent scope） |
| 默认启用 | 白名单为空 = 全部启用 | **一律不启用**，需在该会话显式勾选 |
| 工具名 | `mcp__<name>__<tool>` | `mcp__ps-<name>__<tool>` |

默认值刻意相反：追加项是用户自己加的，若照搬"空白名单=全开"，加一个配置文件就会
悄悄挂到所有会话上。挂载用 `failOnStartupError: false`，连不上只影响该 server。

`sync()` 串行执行——`refresh()` 会被连续触发，并发挂载同名 server 会让 `mcp-client`
抛「已在用」。`settings.save` 与 `session.set` 会等待挂载同步完成再返回。

## 4. Host scoped 运行时机制（核心）

### 4.0 与官方 Agent 预设的分层

官方 Agent 预设（`@deepseek-ai/dsh-agent-preset`）是一组子插件行，注册在 **preset scope**：
新会话创建时绑定，空白会话可切换，开聊后锁定；它决定会话**有没有**某类能力（工具、技能目录、
persona 等），可以整体增减。本插件注册在 **agent scope**，只做会话级减法与提示词叠加，不装载插件、
不新增工具/技能/MCP。两者可以同时使用，边界如下：

- **技能**：本插件 mask provider 的 `list()` 用 `ctx.skills.snapshot({ cwd })`（不带 scope）只观察
  global 层，并在 agent 层返回同名 mask 候选；按 registry 的「最具体层同名覆盖」规则，它能覆盖
  global 层和 preset 层的同名技能。但 **preset 内 skill-filesystem 独有的技能**（例如 preset
  `customSkillDirs` 里的 `dsh-doc`、`~/.dsh/skills` 下的技能）不在本插件的目录接口与 OpenAI
  扫描范围内，因此面板看不到、也无法按会话禁用。`~/.agents/skills` 等两侧都会发现的目录，
  本插件以 agent 层补充候选参与合并，禁用 mask 有效。
- **提示词**：append 模式与官方预设的 persona 段共存；本插件提示词档案为 `replace` 时，
  assemble 过滤会移除 `deployment:persona-prefix` / `deployment:persona-suffix`，即覆盖官方预设的人设段。
- **MCP**：只过滤当前 profile/preset 已注册的 server/工具/instructions；不能新增 MCP 连接，
  也不能把 preset 未挂载的 `dsh-mcp-client` 行动态加入会话。
- **切换**：官方预设切换只允许空白会话，走 scope 父链 `rebind`，不重建 Agent；本插件的 agent scope
  绑定仍有效，切换时官方发出的 `tools/change` 会触发本插件重算 MCP 工具限制。

插件在 `agent/created`（serial，payload `{ agent }`）时为每个 agent 建立运行时：

1. **mint scope**：`createScope(ctx, agent)`（`@deepseek-ai/dsh-scope`），用**插件自己的 ctx** 作 minter，
   这样 `scope.ctx.systemPrompt` / `.skills` / `.tools` / `.workingDirectory` 均可解析；
   与 agent-loop 用同一 agent key 不冲突（layer 由 `scopeOf(ctx)` 决定，二者落到同一 agent 层）。
2. **提示词段**：`scope.ctx.systemPrompt.section({ name: 'prompt-scope:profile', order: <MCP 段之前>,
   text: () => 当前渲染文本 })`。文本实时读取会话状态，改名/停用即时生效（注册/撤销都 emit
   `system-prompt/change`）。`mode=replace` 时另注册 shadower：与宿主 persona 段同名的空段（仅
   当档案声明 replace 时），并在 `assemble` 过滤中移除其他 persona 段。
3. **技能**：`scope.ctx.skills.registerProvider()` 返回的 provider 负责两件事：
   - **mask**：`list()` 调用 `skills.snapshot({ cwd })`（不带 scope，读 global 层）取宿主候选，
     对被禁用技能返回同名 candidate 但 `invocation` 置 false，其余不返回；
   - **OpenAI 标准目录补充**：`src/runtime/openai-skills.ts` 扫描
     `$HOME/.agents/skills`、`${CODEX_HOME:-~/.codex}/skills`、cwd 向上到仓库根的 `.agents/skills`、
     POSIX `/etc/codex/skills` 与 `extraSkillRoots`，把宿主未发现的技能作为候选返回
     （source=`openai-*`，rank 按项目/自定义/用户/管理分层），`get()` 读取 SKILL.md 正文。
     被禁用的补充技能同样返回 invocation=false 的 mask 版本；与宿主同名时以宿主为准。
   效果：`dsh-tool-skill` 的目录、`skill` 工具、`/` 菜单三处同时过滤/呈现（都以 invocation 为准）。
   provider 在 `list()` 内实时读会话状态，对话中变更下一轮即生效；目录扫描有 2s 缓存。
   `session.set` / `session.reset` / `data.purge` 写完层后还会发出 `agent-preset/selected`
   （`src/runtime/notify.ts`）：Web Client 的 `ui-skill` 按会话缓存 `skills/list` 结果，只监听该事件、
   `plugin-manager/changed` 与 `connection/reset` 三个失效信号；不发通知时 `/` 菜单会保留旧名单
   直到刷新页面。
4. **MCP 过滤**：在 scope ctx 注册 `system-prompt/assemble` waterfall 监听：
   - sections：删除 name 匹配 `^mcp:(?:已禁用 server)$` 的段（server 级关闭）；
   - tools：删除 public name 前缀为 `mcp__<server>__` 的工具（server 级关闭或工具级未勾选；
     server 新工具默认不勾选 → 隐藏）；
   - persona 段：档案 mode=replace 时移除 `deployment:persona-prefix` / `deployment:persona-suffix`。
   兜底：`scope.ctx.tools.guard()` 对禁用 MCP 工具的调用返回拒绝原因（防幻觉调用）。
5. **预览**：路由处理器内 `ctx.systemPrompt.assemble({ agent, scope: agent })` 取**真实装配**再叠加
   本插件段落状态，返回 sections（name/order/source/text/chars/tokens）+ 渲染全文。
6. **生命周期**：scope 与 `agent/disposed` 绑定；插件卸载时全部 dispose（`ctx.effect` 兜底）。
   会话状态缓存上限 200（LRU），数据以文件为准。
7. **子 agent 继承**（DSH spawn / fork / team 子会话）：子 agent 是新的 Session，session 层按 id
   隔离。`agent/created` 时若 `session.header.origin === 'subagent'` 且 `parentSession` 存在，
   且子会话尚无自己的 session 层，则把直接父会话的 session 层（`planId` + `overrides`）复制为子
   会话层；`cwd` 记录子会话自己的目录。父会话若也是子 agent，创建时已复制过自己的父层，因此整条
   链自然传递；子会话之后再 `session.set` 会写自己的层并独立，不再跟随父会话。
   复制必须在 `install()` 之前完成，使首次 `refresh()` 计算 MCP 工具 restrict 时读取到继承后的
   `effective`。`session.prepare` 的 pending 记录只在顶层会话创建时消费，避免同 cwd 的子 agent
   误领用户为新建对话准备的选择。

技能目录（OpenAI Agent Skills 约定）：`$HOME/.agents/skills`、`${CODEX_HOME:-~/.codex}/skills`、
cwd 向上到仓库根的 `.agents/skills`、POSIX `/etc/codex/skills`、配置 `extraSkillRoots`；
每个技能为 `<name>/SKILL.md` 或平铺 `<name>.md`，frontmatter 需 `name` + `description`。

MCP server 发现：从装配 sections `mcp:<server>` ∪ 当前工具名 `mcp__<server>__<tool>` 推断 server
集合；工具原始名取 public 名的后缀。若 profile 未配置任何 MCP server，面板显示空并给出说明。

技能目录：`ctx.skills.snapshot({ cwd, scope: agent })` 返回 name/description/source/provider/path。

## 5. HTTP API

机制：`ctx.connection.fetch.register({ path: '/api/prompt-scope', methods: ['POST'], requestBody: 'buffered',
fetch })`。门禁由共享 `/api` 通道承担（Host/Origin + 浏览器 cookie + owner principal）。
统一请求 `{ op: string, args?: object }`，响应 `{ ok: true, ... }` / `{ ok: false, code, error }`；
HTTP 200 承载业务错误，400=非法请求，500=内部错误。所有 op 入参校验：未知字段拒绝、字符串长度上限、
数组长度上限。`config.locked=true` 时写 op 返回 `ok:false, code:'locked'`。

| 类别 | op | 参数 | 返回 |
|---|---|---|---|
| 探针 | `ping` | — | plugin/version/dataDir/locked/ops/agents |
| 概览 | `overview` | — | dataDir/locked/promptMode/agents/layers |
| 提示词 | `prompt.list` | `{ includeDeleted? }` | `{ items: PromptProfile[] }` |
| | `prompt.get` | `{ id }` | `{ item }` |
| | `prompt.create` | `{ name, description?, body, mode?, tags? }` | `{ item }` |
| | `prompt.update` | `{ id, patch }` | `{ item }` |
| | `prompt.duplicate` | `{ id }` | `{ item }` |
| | `prompt.delete` | `{ id }` | `{ item }`（入回收站） |
| 预览 | `preview.prompt` | `{ sessionId? }` / `{ promptId, cwd?, append? }` / `{ sessionId, promptId?, append? }` | `{ mode: 'session'\|'prompt-only', sections, rendered, chars, tokens, effective }`：会话模式为真实装配；prompt-only 为档案预演；session+promptId/append 为编辑预演（替换本插件段文本） |
| 能力方案 | `plan.list` / `plan.get` | `{}` / `{id}` | `{ items }` / `{ item }` |
| | `plan.save` | `{ id?, name, description?, promptId, skills, mcp }` | `{ item }`（无 id=新建） |
| | `plan.delete` / `plan.duplicate` | `{ id }` | `{ item }` |
| 作用域 | `layer.list` | — | `{ items: ScopeLayer[] }` |
| | `layer.set` | `{ scope, key, planId, overrides?, cwd? }` | `{ item }` |
| | `layer.clear` | `{ scope, key }` | `{ ok }` |
| 会话 | `session.state` | `{ sessionId }` | `{ layer, effective, sources }` |
| | `session.set` | `{ sessionId, planId?, overrides? }` | `{ layer, effective }` |
| | `session.reset` | `{ sessionId }` | `{ ok }` |
| | `session.agents` | — | `{ items: { sessionId, cwd, planId }[] }` |
| | `session.prepare` | `{ cwd, planId?, overrides? }` | `{ item: PendingSelection }`（新建会话前选择，agent 创建时按 cwd 消费一次） |
| | `session.pending` | — | `{ items: PendingSelection[] }` |
| 设置 | `settings.get` | — | `{ deployment, settings, effective, builtinRoots, knownSources }`：部署配置、用户设置、生效值、内置根与来源候选 |
| | `settings.save` | `{ openaiSkills, skillRoots, disabledSkillSources }` | `{ settings, effective }`：校验绝对路径/存在的目录/来源标签后写入 `settings.json`，并热失效技能目录 |
| 能力 | `catalog.skills` | `{ sessionId?, cwd? }` | `{ items: SkillSummary[] }` |
| | `catalog.mcp` | `{ sessionId? }` | `{ servers: [{ name, enabled, tools: [{ name, publicName, enabled }] }] }` |
| 回收站 | `trash.list` / `trash.restore` / `trash.clear` | — / `{ ref }` / — | items / item / ok |
| 数据 | `data.purge` | `{ confirm: 'DELETE' }` | `{ ok }` |

写操作在前端二次确认（`window.confirm` 或自绘确认），Host 亦校验。

## 6. Client UI

注册三个插槽（`src/client/**`）：

1. `plugins.bundle.config`（key `prompt-scope`）：插件卡片页直接提供**完整管理界面**——
   概览条 + **提示词库 / 能力方案 / 作用域 / 技能来源** 四页签；summary 是列表里的一句话简介。
   不再注册 `settings.section`，避免多一层设置弹层入口。「技能来源」是全局设置页：
   用户追加根、按来源排除；保存后热失效目录，不改变官方 Agent 预设的扫描根。

   「DSH 提供的来源」区把每个来源的**符号写法**与**当前环境的真实目录**并列显示，
   由 `src/runtime/host-roots.ts` 解析：`~/.agents/skills` 与 `$DSH_HOME/skills` 走
   `dsh-home-paths` 自己的优先级（显式配置 > 环境变量 > `~/` 默认），`custom` 解析
   `@deepseek-ai/dsh-agent-preset` 包内的 `skills/`，`bundled` 只认 `$DSH_BUNDLED_SKILL_DIR`。
   解析不出来时给出原因而不是猜一个路径；目录存在与否也一并标注。

   来源列表合并为**一张表**（`skillSourceRoots()`），按 rank 升序排列，每行给出
   rank、标签、符号位置、真实目录或无法解析的原因、归属（DSH 扫描 / 本插件补充）、
   当前是否真有技能来自它，并直接带排除勾选框。两处原本是「只读展示」与「只有标签名」
   两张表，合并后同一行既能看位置又能排除。

   rank 取自 DSH 源码：`skill-filesystem` 的 100/200/300/400/500、`dsh-skill` 的
   `RUNTIME_RANK`=250 与 `BUNDLED_SKILL_RANK`=600。`runtime` 属于 DSH 的进程内注册通道，
   同样算作 DSH 提供的来源。本插件补充的 `openai-project`(150)、`openai-custom`(400)
   插在语义最接近的档位之间。

   项目级来源（`project-dsh` / `project-agents` / `openai-project`）无法在服务端给出固定
   绝对路径——它们随会话 cwd 变化——因此写候选写法并注明「运行时解析」；`runtime` 如实
   写明没有对应磁盘目录。
2. `conversation.input.left`（id `prompt-scope`）：输入框工具栏按钮，切换会话抽屉。
3. `shell.overlay`（id `prompt-scope`）：会话抽屉本体（root 级 frame-wide floating layer，
   `position: fixed` 相对视口，不受 composer 祖先 containing block 裁剪）——当前能力方案、
   提示词切换、skills 勾选、MCP server/工具勾选、预览、恢复默认；遮罩/Esc 关闭。
   首次打开时若该会话无 layer，提示选择能力方案或使用默认。
4. 插件显示元数据：`locale/{zh,en}.json` 的 `meta.title/description` + `icon.svg`，
   由宿主 `plugin-inventory` 读取并本地化。

UI 只用 baseline 模块：`react`、`@deepseek-ai/dsh-client-ui-primitives`（若需要则用原生元素降级）。
样式用内联 style/CSS 字符串注入（factory 内），不依赖构建期 CSS 管线。中英文 locale 跟随
`@deepseek-ai/dsh-client-locale`（`ctx.locale.register(NS, {zh,en})`）。所有文案走 `t()`。

## 7. 文件分工（写作用域）

| 归属 | 文件 |
|---|---|
| Lead | `src/index.ts`、`src/config.ts`、`src/http.ts`、`src/storage.ts`、`src/runtime/**`（scoped 机制）、`src/merge.ts`、`src/assemble.ts`、`docs/design.md` |
| store-dev | `src/store/**`、`src/ops/**`、`test/store.test.mjs`、`test/merge.test.mjs` |
| client-dev | `src/client/**`、`scripts/verify-client.mjs`、`test/client-contract.test.mjs` |
| qa-dev | `test/manifest.test.mjs`（可改）、`scripts/acceptance/**`、`docs/acceptance.md` |

接口边界：`src/store/**` 导出纯函数式 store（构造时给 dataDir/config），`src/ops/**` 导出
`registerOps(registry)` 把 op handler 注册进路由；Lead 的 `http.ts` 负责分发与门禁。

## 8. 硬性约束（来自需求书）

1. 不写 `~/.agents/**`、不改 profile 的 `cordis.patch.yml`、patch 只 insert 自己一行。
2. 源码与配置不含开发机绝对路径（测试也校验）。
3. 所有注册走 `ctx.effect`/`ctx.on`/`ctx.tools.register`，卸载无残留。
4. 不静默吞异常；写失败返回可读错误并保留原文件。
5. 服务端渲染/预览只读真实装配，不凭本地配置臆造。
