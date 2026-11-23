# 让本插件的读取范围与 DSH 完全一致

> **目标**：DSH 能读到的 AGENTS.md / skills / MCP，本插件都能读到并能管理；DSH 读不到的，插件默认也不读。
> **基准**：DSH `0.2.3-alpha.2` 安装版。结论已由真机探针（`scripts/acceptance/verify-scope.mjs`）验证。

## 0. 判定标准

- 默认配置下，插件面板列出的技能集合 **⊇** 宿主 `skill-catalog` 的集合，`source` 标签逐条一致。
- `minimal` 这类宿主不挂 `skill-filesystem` / `agent-instructions` 的预设下，
  插件**同样列不出**技能与 AGENTS.md——**读不到也一致**。
- 宿主可见的每个技能 / MCP server / 工具，都能在面板里按会话禁用。
- **不设"是否读某目录"的开关**：默认行为即 DSH 行为，无 Codex 开关。
- 用户可**额外添加多个** agents 目录、skills 目录、MCP 目录（只增不减，默认集合不可剔除）。

## 1. 验证结论（真机实测）

探针在真实宿主内创建会话（**必须复现 `presets.mount`**，否则无预设层），结论：

| 验证项 | 结果 |
|---|---|
| `scopeOf(agent.ctx) === agent` | **true** —— 插件与宿主 agent scope 同 key |
| `scopeParentOf(agent)` 存在 | **true**，链长 2（agent → 预设层） |
| 不传 scope 读技能 | 只有 global 层 3 个：`office` / `official-plugins` / `personalized-pages` |
| 传**父 scope** 读技能 | **6 个**：上述 3 个 + `dsh-doc`(`custom`) + `fixture-user-agents`(`user-agents`) + `fixture-user-dsh`(`user-dsh`) |
| 传父 scope 是否含插件自己的 provider | **false** —— 无递归 |
| 传 agent scope 是否含插件 provider | **true** —— **直接传 `scope: agent` 会递归** |
| `tools.definitions(agent)` / `assemble({scope:agent})` | 正常，40 个工具 / 26 个段（无递归） |
| AGENTS.md 发现 | ✅ `discoverBaselineInstructionFiles` 列出 `$DSH_HOME/AGENTS.md` |
| `minimal` 预设 | 技能仍是 global 3 个、段只有 `deployment:persona-prefix` |

**核心结论**：

1. **技能侧必须读 `scopeParentOf(agent)`**，不能读 `scope: agent`（会自噬）。
2. **父 scope 已覆盖 DSH 的全部技能根**（`custom` / `user-agents` / `user-dsh` / `bundled`），
   插件**无需自己重扫这些目录**，只需补 DSH 没有的增量。
3. **tools / systemPrompt 侧应读 `scope: agent`**（插件零 `tools.register`，安全，且能覆盖预设层与 ACP 的 MCP）。
4. AGENTS.md 可直接复用宿主公开的发现接口，无需重写扫描。

**MCP 按会话挂载（方案 B）另行验证，同样通过**
（`scripts/acceptance/verify-mcp-scope.mjs` + 真实 stdio server 夹具）：

| 验证项 | 结果 |
|---|---|
| 真实 MCP server 连接（`initialize`/`tools/list`/`tools/call`） | ✅ |
| 挂载会话可见工具 | `["mcp__fixmcp__echo"]` |
| 其他会话可见工具 | `[]` |
| global 层可见工具 | `[]` |
| `mcp:*` 段 | 仅挂载会话有 |
| 工具可解析性 | 挂载会话 `true` / 其他 `false` |

结论：**在 `agent.ctx` 上挂 `mcp-client` 即天然按会话隔离**（它用 `scopeOf(ctx)` 定命名空间），
不需要额外的过滤逻辑。这是"多个 MCP 目录真能用"的实现基础。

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

> web profile 中宿主级 `skill-filesystem` 与 `agent-instructions` 均为 `disabled: true`
> （`dsh-web-app/cordis.patch.yml:588,641`），磁盘技能与 AGENTS.md 全在**预设层**。

### 2.2 AGENTS.md

| 顺序 | 位置 |
|---|---|
| 1 | `$DSH_HOME/AGENTS.md`（默认 `~/.dsh/AGENTS.md`） |
| 2 | `$DSH_AGENTS_HOME/AGENTS.md`（默认 `~/.agents/AGENTS.md`） |
| 3 | 项目根 → cwd 每层的 `AGENTS.md` / `CLAUDE.md` / `AGENTS.local.md` / `CLAUDE.local.md` |

- 项目根 = 最近的含 `.git` 目录；找不到则退化为 cwd。
- 同组内 trimmed 内容相同只渲染一次，靠前者赢。
- `maxBytes` 对 user-global 链与项目链**各算一次**（`standard` 预设为 65536）。
- 注入形态是 **durable user 消息**（`createUserMessage` + `agent/pre-step`），
  不是 system-prompt 段；多文件拼进**单个 text block**，段间以 `Instructions from: <displayPath>` 分隔。
- `dshHome` / `agentsHome` 行字段被忽略，根由环境变量决定。

### 2.3 Skills

| rank | source | 路径 |
|---:|---|---|
| 100 | `project-dsh` | `<项目根>/.dsh/skills` |
| 200 | `project-agents` | `<项目根>/.agents/skills` |
| 300 | `custom` | 预设行 `customSkillDirs`（含 `dsh-doc`） |
| 400 | `user-dsh` | `$DSH_HOME/skills` |
| 500 | `user-agents` | `$DSH_AGENTS_HOME/skills`（默认 `~/.agents/skills`） |
| 600 | `bundled` | `bundledSkillDir` 或 `$DSH_BUNDLED_SKILL_DIR` |

非磁盘技能：`office` / `official-plugins` / `personalized-pages`（rank 600）；
runtime 注册 rank 250。

DSH **不读** `${CODEX_HOME}/skills` 与 `/etc/codex/skills`。

### 2.4 MCP

| 来源 | 作用范围 |
|---|---|
| `mcp-manager` 的 `config.servers` | 整个 Host |
| 插件 `ctx.mcpManager.register()` | 注册插件存活期，Host 级 |
| 预设内直接插 `dsh-mcp-client` 行 | 该预设 scope |
| ACP 会话 `mcpServers` | 单个 agent scope |

进入模型三处：工具 schema（`mcp__<server>__<tool>`）、提示词段 `mcp:<server>` 与
`mcp:<server>:tools`（`on-demand` 目录，order 3100）、资源工具段。

`on-demand` 时真实工具由 `McpToolLoader` 注册在**每个 agent 独立的 scope**，模型先看到 `load_tools` 与目录段。

## 3. 本插件目前的可见范围

### 3.1 根因

4 个读取点只有预览传了 scope：

| 读取点 | 代码 | 实际读到 |
|---|---|---|
| 技能目录 | `ctx.skills.snapshot({ cwd })`（`session-runtime.ts:320`） | 仅 global 层 |
| 技能加载 | `ctx.skills.get(name, { cwd })`（`:326`） | 仅 global 层 |
| MCP 目录 | `ctx.tools.definitions()` + `assemble()`（`inspect.ts`） | 仅 global 层 |
| 提示词预览 | `assemble({ scope: agent, agent })`（`inspect.ts:175`） | 完整装配 ✅ |

### 3.2 逐项对比

图例：✅ 一致 / ⚠️ 有条件 / ❌ 读不到

**AGENTS.md**

| 维度 | DSH | 插件 |
|---|---|---|
| 读取 | ✅ | ❌ 不读 |
| 列出 | ✅ | ❌ 只能预览已注入的 |
| 按会话禁用 | — | ❌ |

**Skills**

| 维度 | DSH | 插件 |
|---|---|---|
| global 层（`office` 等） | ✅ | ✅ 可列可开关 |
| **预设层（`dsh-doc`）** | ✅ | ❌ **读不到** |
| `~/.agents/skills` | ✅ `user-agents` | ⚠️ 重复扫一遍标成 `openai-user` |
| `$DSH_HOME/skills` | ✅ `user-dsh` | ⚠️ 需手动加根 |
| `$DSH_BUNDLED_SKILL_DIR` | ✅ | ❌ |
| cwd 逐层 `.agents/skills` | ⚠️ 只扫最近项目根 | ✅ 逐层 |
| `~/.codex/skills` | ❌ | ✅ **越界** |
| `/etc/codex/skills` | ❌ | ✅ **越界** |

**MCP**

| 维度 | DSH | 插件（现状） |
|---|---|---|
| server / 工具列举 | ✅ | ⚠️ 仅 global 层 |
| `mcp:<server>` 段过滤 | ✅ | ✅ |
| `mcp:<server>:tools` 段过滤 | ✅ | ❌ 漏过滤 |
| 开关能力 | — | ✅ 但只对已注册的做减法 |
| 连接状态 | ✅ `mcpManager.list()` | ❌ 粗判 |
| 自定义目录 server 能否连接 | — | ❌ 不支持（§4.3b 要补） |

### 3.3 四个具体问题

| # | 问题 | 成因 |
|---|---|---|
| A | 预设层技能列不出、关不掉 | `snapshot` / `get` 未传 scope（已实测确认） |
| B | `mcp:<server>:tools` 漏过滤 | `hiddenSection` 用 `slice(4)` 取 server 名，`github:tools` 对不上 `github`；黑名单路径必现 |
| C | `~/.agents/skills` 来源标签错位 | 读不到预设层 → `seen` 去重失效 → 重复产出为 `openai-user`，`disabledSkillSources: ['user-agents']` 因而失效 |
| D | 默认多读了 Codex 两个目录 | 补充发现默认开，超出 DSH 范围 |

## 4. 需要调整的范围

### 4.1 Skills 读取对齐

- [ ] `globalSkills` / `globalSkill` 签名加 `agent`，内部传 **`scopeParentOf(agent)`**
      （父链已含 global 层，**不要再手动叠 global**）
- [ ] **禁止**传 `scope: agent`（实测会读到自己的 provider，递归）
- [ ] 所有调用点同步改：provider 的 `list`/`get`、`skillsCatalog`、`ops.ts`
- [ ] 面板目录与 mask **共用同一套读取函数**，避免"目录读到 A、加载读到 B"
- [ ] 验证 `dsh-doc` 出现且 `source === 'custom'`
- [ ] 验证 `~/.agents/skills` 来源回到 `user-agents`，`disabledSkillSources` 重新生效

### 4.2 默认范围改为与 DSH 一致（去掉开关）

实测已确认：**父 scope 覆盖 DSH 的全部技能根**
（`custom`=`dsh-doc`、`user-agents`、`user-dsh`、`bundled`）。因此插件不必重扫这些目录，
默认集合只需保留 DSH 没有的增量：

| 根 | 调整 | 理由 |
|---|---|---|
| cwd 逐层 `.agents/skills` | **保留** | DSH 只扫最近项目根一层，插件取其逐层增量 |
| `~/.agents/skills` | **移除** | 父 scope 已覆盖（实测 `user-agents`），重复扫会来源冲突 |
| `$DSH_HOME/skills` | **移除** | 父 scope 已覆盖（实测 `user-dsh`） |
| `~/.codex/skills` | **移除** | DSH 不读 |
| `/etc/codex/skills` | **移除** | DSH 不读 |
| `$DSH_BUNDLED_SKILL_DIR` | **不接线** | 父 scope 已覆盖（`bundled`） |
| 用户自定义根 | 保留，可**多个** | 显式配置，只增不减 |

- [ ] `resolveSkillRoots()` 默认只剩 `openai-project`（逐层）+ 用户自定义根
- [ ] 删除 `openaiSkills` 布尔总开关，不再暴露到 UI
- [ ] 「技能来源」页去掉"Codex 目录开关"，只保留**添加自定义根**与**按来源排除**
- [ ] 旧 `settings.json` 迁移：忽略旧开关值，按新默认集合重建

> **顺序依赖**：必须先做 §4.1（父 scope 读取）再做本节。
> 若先移除 `~/.agents/skills` 而父 scope 尚未接上，该目录技能会短暂彻底消失。

### 4.3 支持多个自定义目录

三类目录都**只增不减**：默认集合由 DSH 决定、不可剔除，用户在其上追加。

- [ ] skills：`extraSkillRoots` 已是数组，UI（`SkillSources.tsx`）已支持增删多条，复用即可
- [ ] agents（AGENTS.md）：新增 `extraAgentsRoots: string[]`，每项是一个目录，
      读取该目录下的 `AGENTS.md` / `CLAUDE.md`（与宿主同一套候选名，不递归子目录）
- [ ] MCP：新增 `extraMcpDirs: string[]`，每项是一个 YAML/JSON 文件，
      文件形如 `servers: { <name>: <mcp-manager 条目> }`
- [ ] 三者都按 `resolve()` 后的绝对路径**去重**，并在保存期校验存在性，
      非法路径当场报错，不在运行期静默失败

### 4.3b MCP 多目录按会话挂载（方案 B）

**目标**：目录里的 MCP server 能真正连上并可用，不是只能看。

已真机验证（`scripts/acceptance/verify-mcp-scope.mjs` + `fixtures/real-mcp-server.mjs`）：
在**某个 agent 的 ctx 上挂载真实 `@deepseek-ai/dsh-mcp-client`**，结果是：

| 验证项 | 结果 |
|---|---|
| 真实 stdio MCP server 连接 | ✅ `initialize` / `tools/list` / `tools/call` 全通 |
| 该会话可见工具 | `["mcp__fixmcp__echo"]` |
| 另一会话可见工具 | `[]`（完全隔离） |
| global 层可见工具 | `[]`（无污染） |
| `mcp:*` 提示词段 | 只有挂载的会话有 `mcp:fixmcp` |
| instructions 文本 | ✅ 正常注入 |
| 工具可解析性 | 挂载会话 `true`，其他会话 `false` |

机制：`mcp-client` 用 `scopeOf(ctx)` 决定命名空间归属，因此挂在 agent ctx 上就是会话级；
`ctx.tools` / `ctx.systemPrompt` 的分层读取自动完成隔离，**不需要额外过滤逻辑**。

实现要点：

- [ ] 在 `agent/created` 的绑定阶段（已有 `createScope(ctx, agent)` 之后），
      为本会话启用的目录 server 逐个 `agent.ctx.plugin(McpClient, config)`
- [ ] `serverName` 必须全局唯一：**加前缀**（如 `ps-<dirHash>-<name>`）避免与其他来源重名冲突
      （`mcp-client` 在同一注册 scope 内重名会直接抛错）
- [ ] 会话禁用该 server 时卸载对应 plugin（`mcp-client` 的 disposer 会关连接），
      而不是只做 schema 过滤——这才是"真能管"
- [ ] 会话结束 / 插件卸载时确保连接被回收（`mcp-client` 已注册 `internal/plugin` 卸载钩子）
- [ ] 连接失败要**可见**：把 `McpConnectionStatus` 透到面板，不能静默
- [ ] `failOnStartupError: false`（不要因一个坏条目拖垮整个会话创建）

**边界变化（需同步改文档）**：README:118 与 `requirements.md` TR-5 的
"MCP 只做减法、不动态挂载 server 进程"**将不再成立**，改为：
"默认行为对齐 DSH（只读不改）；用户自定义目录中的 server 按会话挂载，会话级启停即真挂载/卸载"。

### 4.3c 分阶段落地

不追求一次做完，但**每一阶段都是可用的**，不交付"只能看不能用"的中间态：

| 阶段 | 交付内容 | 可用性 |
|---|---|---|
| 1 | skills 读取对齐（§4.1）+ MCP 段名 bug（§4.4）+ 默认范围对齐（§4.2） | 读取与管理完全一致；MCP 仍是"只管理 DSH 已注册的" |
| 2 | AGENTS.md 可读可管（§4.5） | 三项输入全部可管 |
| 3 | 多目录：skills / agents（只读目录）+ MCP 目录**读取与展示** | 能配、能看到，但 MCP 尚不可连 |
| 4 | MCP 多目录**按会话挂载**（§4.3b） | MCP 真正可用 |

> 阶段 3 与 4 必须同批发布，或阶段 3 不暴露 MCP 目录的 UI 入口——
> 避免出现"配了但连不上"的半成品。若工期紧张，可先做 1、2，把 3+4 作为一个整体交付。

### 4.4 MCP 读取对齐

- [ ] `mcpCatalog` 改传 `scope: agent`（实测安全，且能覆盖预设层与 ACP 的 MCP）
- [ ] `disabledMcpToolNames()` 同样按 agent 视图算，否则 restrict 名字对不上
- [ ] 修 `hiddenSection`：剥掉 `:tools` 后缀再比对 server 名
- [ ] 补测试：黑/白名单 × `mcp:x` / `mcp:x:tools` 四种用例
- [ ] `connected` 改用 `ctx.mcpManager.list()` 真实状态，服务缺失时降级粗判
- [ ] 已知限制写入 README：`on-demand` 已加载工具注册在 loader 自建 scope，
      `tools.restrict` 管不到，靠 `tools.guard()` 兜住调用；彻底管住需改上游

### 4.5 AGENTS.md 可读可管

复用宿主导出，不自己重写扫描：

```ts
import { discoverBaselineInstructionFiles } from '@deepseek-ai/dsh-agent-instructions'
```

- [ ] `peerDependencies` 增加 `@deepseek-ai/dsh-agent-instructions`
- [ ] `inject` 增加 `agent-instructions`（可选注入，缺失时降级为"仅预览可见"）
- [ ] 新增 op `catalog.agents`：返回 `displayPath` / `absolutePath` / 字节数 / 是否超预算
- [ ] 数据模型 `agentsMd.disabled: string[]`（按 `displayPath` 记录），
      沿用 `session > workspace > global` 合并
- [ ] 在 **agent scope** 注册 `ctx.on('agent/pre-step', ...)`，`next()` 之后做减法

**可管理性受注入形态限制**：

| 想做的事 | 可行性 |
|---|---|
| 列出 / 预览 | ✅ |
| 按会话禁用某一份 | ✅ 有损，见下 |
| 替换 / 追加内容 | ⚠️ 与宿主 `baselineIdentity` 对账冲突，不建议 |
| 改扫描根 | ❌ 由环境变量决定 |

禁用只能做**文本切分**（整条消息是单个 text block）：

- 命中 `Instructions from: <被禁用的 displayPath>` 才切，切到下一个同前缀或结尾
- 切完为空则移除该 content block
- 先用 `source.changes[].path` 确认该文件确在本次消息里，降低误切
- **不改 `source` 字段**，保住宿主 baseline 对账，否则下一轮会被重新注入

## 5. 验收

### 5.1 一致性对拍（脚本化，并入 `pnpm run accept`）

同一会话同时取两侧并断言：

- 宿主侧：日志里 `skill-catalog` 的 `entries`、`mcp:*` 段、`agent-instructions` 消息
- 插件侧：`catalog.skills` / `catalog.mcp` / `catalog.agents`

- [ ] 默认配置下插件集合 ⊇ 宿主集合
- [ ] `source` 标签逐条一致
- [ ] `minimal` 预设下两侧同时为空
- [ ] 自定义多目录添加后，插件集合恰好等于宿主集合 ∪ 自定义集合

### 5.2 真机项

- [ ] `standard`：出现 `dsh-doc`，可禁用，禁用后目录 / `skill` 工具 / `/` 菜单三处消失
- [ ] `standard`：`~/.agents/skills` 来源显示 `user-agents`
- [ ] `minimal`：技能列表只有 global 3 个、无 AGENTS.md 段
- [ ] MCP `eager`：可禁用，schema 消失、`mcp:x` 段消失、调用被拒
- [ ] MCP `on-demand`：`mcp:x:tools` 目录段正确消失
- [ ] 默认配置**不扫描** `~/.codex/skills` 与 `/etc/codex/skills`（造假目录验证）
- [ ] 添加多个自定义 skills / agents / MCP 目录后均能读取并管理

### 5.3 回归

- [ ] `pnpm typecheck` / `pnpm test` / `pnpm run test:client` / `pnpm run accept`

## 6. 实施顺序

与 §4.3c 的分阶段一致：

**阶段 1：读取与管理完全对齐 DSH**

1. **skills 读取改父 scope**（`scopeParentOf`）——核心，其余依赖它
2. 修 `mcp:<server>:tools` 段名解析（最小、独立、可先发）
3. MCP 面板与 `disabledMcpToolNames` 改 agent 视图
4. 默认范围对齐 DSH（移除 Codex 根、移除重复的 `~/.agents/skills`、去掉开关）

**阶段 2：AGENTS.md 可读可管**

5. `catalog.agents` + `agent/pre-step` 减法

**阶段 3+4：多目录（同批交付，避免半成品）**

6. skills / agents 多目录
7. MCP 多目录读取 + 按会话挂载（§4.3b）
8. 边界文档改写（README:118、TR-5）

**收尾**

9. 一致性对拍脚本 + 验收
10. 文档与 CHANGELOG

## 7. 易踩的坑

| 坑 | 说明 |
|---|---|
| 递归 | 技能读取**必须**走 `scopeParentOf(agent)`；传 `scope: agent` 实测会读到自己的 provider |
| 重复合并 | 传了父 scope 就不要再叠 global 层 |
| `minimal` 预设 | 宿主没有的能力插件也不该补，否则违反"完全一致" |
| 来源标签 | 修完 scope 后 `~/.agents/skills` 从 `openai-user` 变回 `user-agents`，属预期 |
| 顺序依赖 | 4.2 必须晚于 4.1，否则 `~/.agents/skills` 会出现无人可读的空窗 |
| 破坏性 | 默认不再读 Codex 目录，会让部分用户技能变少，需 CHANGELOG 与迁移说明 |

---

## 附：实施进度（供续接）

### 已完成并提交（commit `700f4d7`）：阶段 1

- skills 读取改 `scopeParentOf(agent)`，全部调用点同步
- 默认技能根对齐 DSH：移除 `~/.agents/skills`、`~/.codex/skills`、`/etc/codex/skills`，
  只留 cwd 逐层 `openai-project` + 用户自定义根
- 移除 `openaiSkills`（配置/设置/UI），保留旧字段兼容读取
- 修 `mcp:<server>:tools` 段名解析（`mcpSectionServer()`），新增 `test/mcp-section.test.mjs`
- `mcpCatalog` / `disabledMcpToolNames` 改 agent 视图
- 定位改为「默认减法 + 可选增量」，README/requirements/CHANGELOG 同步
- 真机验收：面板 6 技能与宿主 `skill-catalog` 6 技能逐条对齐，`source` 全一致
- 94 项单测通过

验收脚本（均隔离临时 `DSH_HOME`/`DSH_AGENTS_HOME`）：
- `scripts/acceptance/verify-alignment.mjs`：面板 vs 宿主对齐
- `scripts/acceptance/verify-scope.mjs`：父 scope 可见性
- `scripts/acceptance/verify-mcp-scope.mjs`：MCP 按会话挂载隔离

### 已完成：阶段 2（AGENTS.md 可读可管）

- 依赖：`@deepseek-ai/dsh-agent-instructions`（peer + dev）
- 数据模型：`Overrides` / `Plan` / `EffectiveConfig` 增加 `agentsMd.disabled`；
  store 与 runtime **两套** merge 同步支持（数组整体替换）
- 读取：`SessionRuntime.agentsFiles(agent)` 复用宿主 `discoverBaselineInstructionFiles`
- op：`catalog.agents` 返回 `displayPath` / `absolutePath` / `enabled`
- 减法：agent scope 注册 `agent/pre-step`，`stripInstructionSections()` 按
  `Instructions from: <path>` 前缀切段；先用 `source.changes[].path` 限定范围，**不改 source**
- UI：会话面板新增「AGENTS.md」分组，勾选即禁用
- 测试：`test/agents-md.test.mjs`（6 项）+ session-draft 2 项 + store 2 项；合计 104 项全绿

真机验收（`scripts/acceptance/verify-agents-md.mjs`）：
同一消息 id 下，禁用前 `ROOT`+`SUBDIR` 都在；禁用后 `SUBDIR` 整段消失、`ROOT` 完整保留。

一致性对拍已并入 `pnpm run accept`：`skill-alignment` 检查用探针捕获的宿主 agent 视图技能名单
（`scopedSkillNames`，采集于会话层写入**之前**，是纯宿主基线），逐一比对 `catalog.skills` 返回，
缺一即失败。`accept` 全量结果：PASS 33 / FAIL 0 / SKIP 2。

> 教训记录：验收摘要必须**按探针消息 id 过滤**——宿主真实注入的消息也在 decision 里，
> 混在一起会把"没生效"误判成"生效"。

### 已完成：阶段 3（多目录增量）

- `extraAgentsRoots: string[]`：每项一个目录，读其中 `AGENTS.md` / `CLAUDE.md`，不递归。
  已出现在宿主清单里的文件会跳过，避免同一份文件列两次。
- `extraMcpFiles: string[]`：每项一个 YAML/JSON 文件，形如 `servers: { <name>: <条目> }`。
  条目按 `command`/`url` 推断 transport，缺字段的条目单独报错、不拖垮其他条目。
- 两个列表都可部署配置 + 用户设置叠加：部署项只读且不可删，按解析后的绝对路径去重。
- 保存时校验存在性与类型（目录/文件），旧 `settings.json` 缺少新字段按空列表读取。
- `settings.save` 改为**部分更新**：技能来源页与 MCP 页签各自只提交自己那部分，
  整份替换会让另一页签的配置被静默清空。

### 已完成：阶段 4（MCP 按会话挂载）

- 新增独立「MCP」页签：维护全局的 server **定义**（宿主提供的只读展示 + 追加配置文件）。
  它不做启用开关，避免与会话面板的勾选语义打架。
- 会话面板把追加的 server 并入勾选列表；**勾了才在该会话挂载**。
- 挂载点在 `agent.ctx.plugin(McpClient, ...)`，注册落在该 agent 的 scope，实测对其他会话不可见。
  `serverName` 加 `ps-` 前缀（`mcp-client` 要求同 scope 内唯一），`failOnStartupError: false`
  （用户配置可能暂时连不上，不能因此让会话创建失败）。
- `sync()` 串行化：`refresh` 会被连续触发，并发挂载同名 server 会让 `mcp-client` 抛「已在用」。
- `settings.save` / `session.set` 改为等待挂载同步完成后返回，否则紧接着查 `catalog.mcp`
  会读到"还没挂完"的中间态。

### 踩过的坑（阶段 3+4）

- **追加项默认必须不启用**：宿主 server 的语义是「白名单为空=全部启用」，照搬会让加一个
  配置文件就悄悄挂到所有会话上。追加项相反——默认全关，显式勾选才挂。
- **`refresh()` 里的提前返回**：工具 deny 名单没变时 `if (signature === restrictedNames) return`，
  把挂载同步放在它后面就永远执行不到。派生注册都要放在早退之前。
- `catalog.mcp` 的 `extra` 要返回**全部定义**并标注 `mounted`，只返回已挂载的会让面板
  无法展示"有哪些可选、为什么没生效"。

### 关键约束（勿忘）

- 技能读取**必须**走 `scopeParentOf(agent)`；传 `scope: agent` 会读到自己递归（已实测）
- tools/systemPrompt 读取应传 `scope: agent`（插件零 `tools.register`，安全）
- 阶段 4 必须晚于当前阶段 2，否则 `~/.agents/skills` 出现无人可读的空窗
- `mcp-client` 在同一 scope 内 `serverName` 重名会抛错
