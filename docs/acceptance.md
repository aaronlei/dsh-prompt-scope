# 验收手册

> 对应需求：`docs/requirements.md`（产品行为与验收依据）。实现契约：`docs/design.md`。
> DSH 机制与编号依据：`docs/development-guide.md`。
> 目标宿主：DeepSeek Harness **>=0.2.3-alpha.3 <0.5.0-0**（安装版 `dsh`，web profile，Node ≥ 22）。
> 脚本：`scripts/acceptance/run.mjs`（机制层 `scripts/acceptance/harness.mjs`）。

**最近一次全量回归（2026-12-30，插件 0.4.1-alpha.1，dsh 0.4.1-alpha.1）：
`pnpm run accept --fresh --with-assembly --cleanup`
→ `PASS 47 / FAIL 0 / SKIP 0`。**

本文是**唯一验收手册**：验收标准、自动化检查项、手动步骤、历史执行记录、发布前检查与已知限制都在这里。
历史记录来自原待办文档，保留原始数字与命令口径。

## 1. 验收标准

> 逐条可验证。每条标注对应的自动化检查 id（§5）与手动步骤（§6）；状态以最近一次全量回归为准。

| # | 验收标准 | 自动化 | 手动 | 状态（2026-12-12） |
|---|---|---|---|---|
| 1 | `dsh plugin --profile web add <包名>` 安装、重启，插件卡片与输入框按钮出现 | `plugin-add`、`boot`、`ping`、`client-bundle`（模块图含本插件并注入 locale） | 打开 `--serve` 打印的 URL：左侧栏「提示词与能力作用域」打开管理界面（左侧「内容 / 分发 / 维护」分组导航，九个页面），输入框工具栏按钮打开右侧会话抽屉 | 自动化 PASS；UI 视觉手动待做 |
| 2 | `--dump-config` 只多出本插件一行，无覆盖、无警告 | `dump-baseline` + `dump-delta` | — | PASS |
| 3 | 新会话选择人设档案与能力方案 → 系统提示词含所选人设档案，另一会话不含 | `real-assembly` + `assembly-check`（真实 `assemble` 两会话对比）、`real-session-api`、`layer-scope`、`preview-modes`、`pending-selection` | 真实模型请求下再核对 `system/message` 日志（§6.2） | PASS（装配级）；含模型请求的端到端手动 |
| 4 | 会话 A 禁用技能 → `skill` 目录无 X、调用被拒；B 不受影响 | `real-assembly` + `assembly-check`（A/B `modelInvocable/userInvocable`、`catalog.skills.enabled`）、`catalog` | UI 面板勾选后跑一次真实 `skill` 调用（§6.3） | PASS（装配级）；UI 手动待做 |
| 5 | 关闭 MCP server → 工具 schema / system prompt 无其内容，其他会话正常 | `real-assembly` + `assembly-check`（伪 MCP 插件模拟官方段名/工具名，四种配置视图 + `catalog.mcp`）、`catalog`、`mcp-all-off`（全部停用写成显式 `mode='only'` + 空 `servers` 名单） | 真实 MCP server 进程连接与 UI 勾选（§6.4） | PASS（过滤机制）；真实 MCP server 进程连接手动 |
| 6 | 预览段落与真实装配一致（来源、顺序） | `real-session-api` + `assembly-check`（`preview.prompt({sessionId})` 的段落集合/顺序/文本与真实 `assemble` 比对）、`preview-guard`、`preview-modes` | 与 session 日志人工抽查（§6.5） | PASS（装配比对）；日志抽查手动 |
| 7 | 非法配置（`storageDir` 相对路径）→ 加载期报错，不静默 | `invalid-config` | — | PASS（口径见 `design.md` §10 第 1 条） |
| 8 | 卸载 → 监听器/路由/scope 全部释放、DSH 正常启动、数据保留 | `uninstall` + `no-residual` | 进程内证据：`--serve` 后热卸载观察（宿主不提供 CLI 热卸载，§6.6） | PASS（重启级验证） |
| 9 | 全程无 `/root`、无开发机绝对路径、无 `~/.agents` 写入 | `published-paths` + `isolation` | — | PASS |
| 10 | 多会话并发修改互不串扰（10 次快速切换压测） | `session-isolation` | — | PASS |
| 11 | 与官方 Agent 预设共存 | `real-assembly`、`layer-scope`、`session-isolation` | 切换 blank 会话的官方预设后核对本插件注册仍有效 | PASS（装配级）；官方预设切换 UI 手动 |
| 12 | 未冻结会话保存/恢复能力后 `/` 菜单立即刷新 | `real-session-api`（`agent-preset/selected` 通知） | 浏览器里打开 `/` 菜单核对 | PASS（通知自动化）；菜单视觉手动 |
| 13 | 技能来源设置 | `settings-sources`、`catalog` | 来源页点开浮层核对技能与真实路径 | PASS（API 级）；UI 手动 |
| 14 | MCP 模式切换保存生效 | `mcp-all-off`、`catalog.mcp` | 会话面板切到「仅启用勾选」并清空名单后核对；切回「全部启用」后新接入的 server 默认可用 | PASS（API 级）；UI 手动 |
| 15 | 技能来源与分组（解析根、真实路径、分组顺序） | `catalog`（中性根、path 存在）、`test/skill-groups.test.mjs` | 配置页/会话面板分组与来源页对照 | PASS |
| 16 | 插件工具（按插件归并、按组排除与启停） | `test/plugin-tools.test.mjs`、`test/plugin-groups.test.mjs`、`test/tool-view.test.mjs`；真机 `plugin-tools` | 「插件工具」页核对归属与工具小组；排除某组后确认工具不再出现在模型工具清单、调用被拒；会话面板取消某组只影响本会话 | 单测 PASS；真机 API 级 PASS；UI 手动待做 |
| 17 | 项目 `.mcp.json` 发现、启动与连接（含冻结恢复与子代理继承） | `test/project-mcp.test.mjs`（解析/映射/不支持项）、`test/project-mcp-runtime.test.mjs`（工作区启动/默认连接、继承会话只连、显式方案合并开关、hash 失效、冲突、保存后对账、重试不写层、预览临时连接与排除、冻结恢复、子代理继承）、`test/runtime-ops.test.mjs`、`test/session-draft.test.mjs`、`test/session-freeze.test.mjs`、`test/store.test.mjs`；真机 `project-mcp`、`project-mcp-freeze` | 管理页打开开关；工作区层勾选启动与连接，确认继承会话自动挂上；只启动未连接时确认新会话可保存连接；取消启动后确认断开且保存连接也不挂载；修改 `.mcp.json` 后确认状态失效；冻结后确认开关不可用，重新接管按冻结状态恢复；显式方案会话勾选后未保存时配置不变、保存后才连接；勾上后预览能看到 `mcp:<server>` 段且说明临时连接（§6.7） | 单测 PASS；真机 API 级 PASS；UI 手动待做 |
| 18 | 工作区层结构化编辑：跟随 / 覆盖 / 恢复跟随三态正确 | `workspace-layer`、`test/merge.test.mjs`、`test/store.test.mjs` | 作用域页切换三态并保存，核对层文件字段 | PASS（API 级）；UI 手动待做 |
| 19 | 工作区层预览：项目链指令、项目级技能与项目 `.mcp.json` 按该 cwd 解析；提示词预览标注「只含本插件贡献的段」；方案编辑器没有解析目录输入 | `layer-preview`、`plan-editor-cleanup`、`test/layer-preview-ops.test.mjs` | 工作区层编辑面板点「预览」核对 | PASS（API 级）；UI 手动待做 |
| 20 | 非会话层 `layer.set` 带 `promptAppend` 返回 `bad-request`；已冻结会话不随工作区层变更漂移 | `prompt-append-scope`、`workspace-layer`、`test/session-freeze.test.mjs` | — | PASS |
| 21 | 冻结前后生命周期：第一条消息后配置只读、`locked`、快照不漂移、接管即建档、指标只显示已接管、异常下沉、入口唯一、迁移幂等 | `workspace-layer`、`project-mcp-freeze`、`overview`、`test/session-freeze.test.mjs`、`test/schema`/`data-schema` | §6.8 冻结专项手动核对 | PASS（API 级）；UI 锁定态手动待做 |
| 22 | Skills 市场：添加多个市场/技能库来源、浏览与搜索、安装到 `skill-market` 目录、同名覆盖确认与卸载；安装后进入技能来源与会话开关 | `skill-market`（真机 API 级）、`test/skill-market.test.mjs`、`test/market-ops.test.mjs`、`test/client-contract.test.mjs` | §6.9：添加本地技能库与 GitHub 技能库，浏览安装后核对技能来源页 `skill-market` 卡片与会话开关；卸载后技能消失 | 自动化与隔离 UI 自检 PASS；远端来源 UI 手动待做 |

### 1.1 冻结专项验收（FR-15）

逐条可验证，自动化覆盖见括号：

1. 新建会话、未发消息时改任意配置项均成功；发出第一条消息后所有配置项（含项目 MCP 的连接/断开）
   变为只读，`session.set` / `session.reset` / `mcp.discovery.retry` 返回 `locked`
   （`workspace-layer`、`project-mcp-freeze`）。
2. 会话冻结后 `session.reset` 被拒绝；未冻结会话可正常重置（`test/session-freeze.test.mjs`）。
3. 会话建档后，修改工作区或全局层的能力方案/人设档案，该会话的系统提示词不变（`workspace-layer`）。
4. 任意被接管的会话都有对应会话层文件；建档失败时列表保留虚线行并标「未保存配置」（`overview`）。
5. 侧栏指标不出现「运行中会话」；「已接管」正常显示（`overview`）。
6. 接管失败的会话在其列表行显示告警，侧栏指标无该项（`overview` + UI 手动）。
7. 「作用域 → 工作区」提供「新建作用域层」入口；全局层由页面中间的「+」创建；两处都没有
   `session` 作用域选项或「已知会话」选择器（`layer-scope` + UI 手动）。
8. 插件启动时对历史会话层完成一次性物化；重复启动不重复处理；方案缺失时记录告警且不影响加载
   （`data-schema`、`test/store.test.mjs` 迁移用例）。

## 2. 安全边界（先读）

验收脚本与手动步骤**共用**以下约束，任何一项都不允许突破：

| 约束 | 做法 |
|---|---|
| 不碰用户运行中的 3080 实例 | 独立进程 + `--port 0`；脚本对 3080 / 3199 / 8080 命中后重试，永不使用保留端口 |
| 不改用户 profile 与数据 | 只用 `$DSH_HOME/profiles/<自定义 profile>`（默认 `pscope-qa`）；拒绝 `web`/`acp`/`headless`/`sdk`/`sdk-minimal`/`desktop` 等 shipped 名 |
| 不写用户插件数据目录 | 用 `--patch` 把 `storageDir` 覆盖到本次运行的临时目录；`ping` 断言 `dataDir` 等于临时目录 |
| 不写用户会话目录 | 用 `--patch` 把 `session-persistence-jsonl.root` 覆盖到临时会话根目录（探针会创建真实 Agent）；`isolation` 断言 `$DSH_HOME/sessions` 未新增对应项目目录 |
| 不读写真实 `~/.agents` | 子进程设置 `DSH_AGENTS_HOME=<临时目录>`；结束时比对 `~/.agents` mtime 未变 |
| 不修改宿主源码 | 全程只调用公开 CLI 与 HTTP API；不降低、不跳过认证门禁 |
| 可清理 | profile 目录可 `--cleanup` / `--cleanup-only` 删除；临时目录失败时保留、成功时清理 |

## 3. 认证机制（脚本如何拿到合法 cookie）

源码依据：`<dsh 源码>/packages/bundle/web-app/src/index.ts`、
`<dsh 源码>/apps/cli/src/bin.ts`、`<dsh 源码>/packages/client/connection/src/browser-auth.ts`、
`<dsh 源码>/packages/client/connection/src/rpc-host.ts`、
`<dsh 源码>/packages/client/connection/src/api-request-trust.ts`。

1. `dsh web` 就绪时向 stdout 打印一行：`dsh web: http://127.0.0.1:<port>/?token=<43 字符 base64url>`。
   token 是**进程级随机 launch token**（`PROCESS_LAUNCH_TOKENS` WeakMap），每次启动不同、不落盘；
   该行由 web-app 在 Loader settle 后打印，因此「看到该行」等价于组合树挂载完成。
2. 对该 URL 发 `GET /?token=<token>`（回环 Host）→ 宿主 `BrowserAuth.authorizeIndex` 返回
   `303 Location: ./` + `Set-Cookie: dsh-auth-<sha256(authority)>=v1.<payload>.<HMAC>;
   Max-Age=…; Path=/; HttpOnly; SameSite=Strict`（HTTP 回环下无 `Secure`）。
   cookie 的 audience 绑定 `host:port`，所以后续请求的 Host 必须与换 cookie 时一致。
3. `/api/**` 的门禁是 `HostConnectionService.admit(req)`：
   - Host/Origin fence：Host 必须是回环地址、listener 的 bind 地址或 `trustedHosts`；
     带 Origin 时必须同源；`sec-fetch-site: cross-site` 直接拒绝（防 DNS rebinding / 跨站）；
   - 浏览器 cookie 验签（`isAuthenticated`，v1 cookie）或 API cookie（v2，`/connect` 发放）。
4. 因此本插件 `POST /api/prompt-scope` 只需要**浏览器 cookie**：
   `GET /?token=` 换 cookie → `POST` 带上 `cookie` 头即可，`x-dsh-plugin` 头不是共享通道的必需项
   （通过 `connection.fetch` 注册，门禁由共享 `/api` 通道承担）。

**结论：不需要 `--patch` 注入认证配置、不需要 `--trusted-host`、更不需要临时降低门禁。**
脚本按真实浏览器流程取 cookie；未认证与伪造 Host 的行为同时被断言：

| 请求 | 预期 |
|---|---|
| `POST /api/prompt-scope`（无 cookie，Host 回环） | `401`（文本 `unauthorized`） |
| `POST /api/prompt-scope`（`Host: evil.example`） | `403`（文本 `forbidden`） |
| 卸载插件后访问 `/api/prompt-scope` | `404`（文本 `not found`） |

## 4. 用法

```sh
pnpm run build                        # 必须先构建 lib/index.js 与 lib/client.js
pnpm run accept                       # API 层全量验收（约 2 分钟；等价于 node scripts/acceptance/run.mjs）
pnpm run accept --with-assembly       # 全量验收 + 尾部追加独立装配专项脚本（约 3 分钟）
pnpm run accept --skip-api            # 只验安装/启动/门禁/卸载
pnpm run accept --fresh               # 重建临时 profile
pnpm run accept --only dump           # 只跑 id/标题匹配的检查（自动补齐安装到 ping 的前置检查）
pnpm run accept --serve               # 安装+启动后保持运行并打印 URL，供手动 UI 验收
pnpm run accept --cleanup-only        # 删除临时 profile 与残留
node scripts/acceptance/assembly-check.mjs   # 单独跑装配专项（18 项断言，约 40 秒）
```

> pnpm 会把 `--` 分隔符原样转发，脚本已忽略它，因此 `pnpm run accept -- --fresh` 与
> `pnpm run accept --fresh` 等价；下文统一用不带 `--` 的写法。

| 选项 | 说明 |
|---|---|
| `--profile <name>` | 临时 profile 名，默认 `pscope-qa`；必须是自定义名 |
| `--fresh` | 删除并重建临时 profile（`--from-default-profile web`）。默认复用 |
| `--skip-api` | 跳过依赖 Host 管理路由的检查 |
| `--with-assembly` | 全量检查后追加运行 `scripts/acceptance/assembly-check.mjs`（独立 18 项装配断言） |
| `--only <regex>` | 只运行匹配的检查；选中依赖实例/夹具的检查时会自动补齐安装到 ping 的前置检查链 |
| `--serve` | 只跑到实例就绪，保持运行并打印带 token 的 URL |
| `--timeout <ms>` | 等待 `dsh web` 就绪超时，默认 120000 |
| `--keep-artifacts` | 成功时也保留临时目录（失败时总是保留） |
| `--cleanup` | 验收结束后删除临时 profile |
| `--cleanup-only` | 只删除临时 profile |

退出码：`0` 全部通过（允许 SKIP）、`1` 存在 FAIL、`2` 用法错误。
失败时日志保留在 `/tmp/dsh-prompt-scope-accept-*`（`report.json`、`dump-baseline.yml`、
`dump-installed.yml`、`server-boot.log`、`server-final.log`、`invalid-config.log`、`probe-result.json`）。

### 4.1 真实装配夹具（`scripts/acceptance/fixtures/`）

脚本在 `boot` 阶段生成 `overlay-fixtures.yml`，用 `--patch` 在**运行时**插入两行（不写入 profile、
不持久化，卸载/重启即消失）：

| 夹具 | 作用 |
|---|---|
| `fake-mcp.mjs` | 伪 MCP 插件：全局注册 `mcp:fake` / `mcp:other` 两个 instructions 段，以及 `mcp__fake__alpha`、`mcp__fake__beta`、`mcp__other__gamma` 三个工具；段名与工具名形状与官方 `dsh-mcp-client` 一致（`mcp:<server>`、`mcp__<server>__<raw>`） |
| `probe.mjs` | 探针插件：延迟 1.5s 后创建两个唯一 sessionId、`meta.cwd` 指向临时目录的真实 Agent，直接写会话层文件并 `ctx.emit("tools/change")` 触发重算，验证提示词注入/多会话隔离/技能 mask/MCP 四种视图；另创建一个 `origin=subagent`、`parentSession` 指向会话 A 的真实子 Agent，验证子会话层复制与继承后的装配/技能 mask；同时输出工具视图诊断（全局视图 vs 传 Agent 对象）便于回归定位；最后把 JSON 写到 `PSCOPE_PROBE_OUT` |

两处使用方：
- `run.mjs`：`boot` 时生成 `overlay-fixtures.yml` 注入两行，检查 `real-assembly`（装配结果）与
  `real-session-api`（HTTP 层 `session.state` / `preview.prompt` / `session.agents`）；`--serve` 同样注入，
  方便在浏览器里手动检查 MCP/技能面板。
- `assembly-check.mjs`：独立专项脚本（默认单跑），复用同一套夹具并断言 18 项 —— 真实装配断言
  （提示词段/变量渲染/追加文本/多会话隔离/技能 mask/子 Agent 继承/MCP 默认·白名单+工具级禁用·全关·knownTools/OpenAI 目录技能）
  + HTTP 断言（ping 数据目录与真实 Agent、`session.state` 生效配置、`catalog.skills` 的 A/B `enabled` 对比、
  `preview.prompt` 真实段与渲染全文、`catalog.mcp` server/工具）。
  它把夹具复制到 artifacts 再注入（`run.mjs` 直接引用原文件，靠 `fixtures/package.json` 阻断归属冲突）。

路径全部由环境变量注入，不写开发机固定路径：`PSCOPE_PROBE_OUT`（结果 JSON）、
`PSCOPE_PROBE_DATA_DIR`（= 本次运行的临时 `storageDir`）、`PSCOPE_PROBE_WORKDIR`（探针会话 cwd）、
`PSCOPE_PROBE_MCP_TRIGGER`（子代理继承触发器）、`PSCOPE_PROBE_AGENT_TRIGGER`（按指定
`sessionId` 建 Agent 的触发器，供 `workspace-layer` / `project-mcp-freeze` 先写会话层再接管）。
`fixtures/package.json` 是一份独立的最小 manifest：没有它，`client-modules` 会把夹具文件
按“最近祖先 manifest”归到 `dsh-prompt-scope` 包，与其 client bundle 行冲突并导致启动失败。

夹具行只用于验收：如果要在浏览器里手动检查 MCP/技能面板，用 `--serve` 启动即可（脚本同样注入夹具）。

### 4.2 夹具与探针约束（改验收脚本前必读）

1. **夹具行注入**：`--patch` 里的 `- insert:` 行 `name` 可用绝对路径，Loader 会规范化为 `file://` URL；
   但 `client-modules` 按「最近祖先 package.json」识别 client 包，夹具放在本插件仓库内必须自带
   最小 `fixtures/package.json`，否则会与 `dsh-prompt-scope` 的 client 行冲突（启动失败：
   resolves from multiple active Loader sources）。
2. **探针直接写会话层文件后必须 `ctx.emit("tools/change")`**，让 agent scope 的 `tools.restrict` 重算，
   否则工具视图仍是旧快照；`agent/created` 监听器绑定完成后需留出余量（探针为 300ms）。探针写入的
   会话层应带占位 `snapshot`：未冻结时装配按三层实时合并，冻结时用它定型；缺快照的层会被当作
   待迁移数据处理。
3. **探针会创建真实 Agent**，会话日志默认写 `$DSH_HOME/sessions/<projectKey(cwd)>/`。验收必须同时用
   `--patch` 把 `session-persistence-jsonl.root` 覆盖到临时目录（`writeStorageOverlay(..., { sessionsDir })`），
   否则会污染用户会话目录；`isolation` 检查按 `projectKey(probe.workDir)` 精确断言用户目录没有该目录、
   临时会话根目录里有它。
4. **`assembly-check.mjs` 的 `addPlugin` 必须 `await`**：pnpm 安装是异步的，未等待时 `startWeb` 可能在
   profile 写入 bundle 前读取清单，导致插件不在组合树、探针拿不到 `prompt-scope:profile` 段（偶发 FAIL）。

## 5. 自动化检查项

> 「验收标准」列指向 §1 的条目号（`§1-N`）或需求 FR/设计章节；检查项 id 用于 `--only` 过滤。

| id | 断言 | 验收标准 |
|---|---|---|
| `preflight` | `dsh --version` 为 0.2.x / 0.3.x / 0.4.x、构建产物存在、包名正确、用户数据/`~/.agents`/web profile 快照 | 需求书 §7、§8 |
| `profile` | 临时 profile 创建（缺失时）或复用（存在时），边界检查 | §1-1 |
| `dump-baseline` | 先卸载后 `--dump-config`：无本插件行、stderr 无警告 | §1-2 |
| `plugin-add` | `dsh plugin --profile pscope-qa add <项目根>` 退出 0；依赖为 `link:`；bundle 进 `dsh.profile.bundles` | §1-1 |
| `dump-delta` | 安装后 `--dump-config` 与基线 diff **恰好 3 行**（层注释 + `- id: prompt-scope` + `name: dsh-prompt-scope`），无删除行、无警告 | §1-2 |
| `boot` | `--no-open --port 0` 打印就绪 URL，回环、非保留端口 | §1-1 |
| `auth` | `GET /?token=` → 303 + `dsh-auth-*` cookie、`HttpOnly`、`SameSite=Strict` | §1-1 |
| `gate` | 无 cookie=401、伪造 Host=403 | FR-10 |
| `ping` | `ok/plugin/version/dataDir/locked/ops`；`dataDir` 必须是临时目录；`version` 与 package.json 同步 | §1-7、需求书 §8 |
| `real-assembly` | 夹具探针：真实 `systemPrompt.assemble` 含 `prompt-scope:profile` 且变量/追加文本渲染；会话 B 该段为空；技能 A `modelInvocable/userInvocable=false`、B 为 true；子 Agent（`origin=subagent`）继承父会话的提示词、技能 mask 与持久化 session 层；MCP 四种配置的 sections+tools 视图（默认全开 / server 白名单+工具级禁用 / 全关 / knownTools 空=新工具默认隐藏） | §1-3、§1-4、§1-5 |
| `real-session-api` | 存活会话的 `session.state` 合并结果（`active` 与 `bound` 均为 `true`）、子 Agent 的 `session.state` 继承父会话层、`preview.prompt({sessionId})` 与真实装配一致（段落集合/顺序/文本）、会话 B 无泄漏、编辑预演 `{sessionId,promptId,append}`、保存前草稿预演 `{sessionId,planId,draftPromptId,draft}`（草稿按 `withDraftConfig()` 临时装配，结果等于保存后配置且不写会话层）、`session.agents` | §1-3、§1-6 |
| `catalog` | `catalog.skills` 返回条目结构、`sources` 来源表（按 rank 升序、覆盖技能出现的每个来源）、显式 `cwd` 原样回显、无会话时解析根为 `$DSH_HOME`、所有带 `path` 的技能指向真实文件（含 `bundled` 等无单一目录来源）；`catalog.mcp` 返回 `servers` 数组 | FR-1/FR-2 |
| `mcp-all-off` | 全部停用写成 `mode='only'` + 空 `servers` 名单：保存后 `session.state` 生效配置为 `only`/空名单，`catalog.mcp` 的 server/工具都显示停用，再恢复探针覆盖 | FR-2 |
| `plugin-tools` | `catalog.plugin-tools` 来源表形状：一个插件包一张卡（`plugin.packageName` 唯一）、卡内按工具小组，`key`/`builtin`/`excluded`/`groups[].tools` 字段齐全，组名取工具名公共前缀，未匹配到已安装包的组标「运行时注册」；`settings.save` 写入 `disabledPluginToolSources` 后对应 `group.excluded=true`、会话面板不再列出该组（管理页仍列出且显示停用），`finally` 恢复原值；会话层 `overrides.pluginTools`（`mode='only'` + 指定组）使 `catalog.mcp({sessionId})` 的 `plugin:<组名>` 伪 server/工具 `enabled` 与选择一致，恢复原覆盖；来源全集含而会话视图缺失的组（未被全局排除）即「当前会话未提供」置灰的数据前提，环境默认预设覆盖全集时以说明柔性处理 | FR-12 |
| `project-mcp` | `settings.save` 打开项目发现开关后，在探针 workDir 写 `.mcp.json`（最小 stdio MCP server + 与宿主同名的 fake + `sse` + `${...}` 项）：`mcp.discovery` 只返回发现结果（minimal 待命、fake 冲突、sse/变量不支持、`mode=inherited`），`ping` 的 op 清单里没有 `mcp.discovery.connect` / `disconnect`（启动/连接只随 `session.set` 写入）；工作区层保存 `overrides.projectMcp` 的启动+连接状态后，继承会话自动挂上 minimal，工具 `mcp__minimal__project_mcp_echo` 进入 `catalog.mcp`；会话 `session.set` 保存断开后工具消失、工作区状态不变，再保存连接可恢复；把工作区状态改为未启动后已挂载项断开，此时保存连接也不挂载；显式方案会话按草稿方案 `mcp.discovery({planId})` 预览不写层、不改变连接，`session.set` 保存「启动并连接」后挂上、保存关闭后断开；**预览提示词**：草稿勾上但未保存时 `preview.prompt({projectMcp})` 临时连上 minimal 并返回非空 `mcp:minimal` 段与说明 `note`，会话层不变、真实连接不建立；草稿关掉已挂载项时预览排除 `mcp:minimal` 段并说明「保存后会断开」，真实连接不变；改文件后 `stale=true`、启动状态失效、工具消失；探针创建的新子代理继承父会话已挂载的 minimal。检查结束删除声明、触发器并恢复会话层、工作区层与设置 | §1-17、FR-7、FR-13 |
| `project-mcp-freeze` | 检查方按运行时同形预写冻结会话层（`frozenAt` + `snapshot` + `overrides.projectMcp` 的启动/连接状态），探针按该 id 建 Agent 走真实接管：`mcp.discovery` 保留冻结时的启动/连接状态、`restore` 按它恢复 minimal 与工具；`mcp.discovery.retry` / `session.set` / `session.reset` 返回 `locked`；工作区取消启动后冻结会话仍保持已挂载；继承会话在工作区未启动时保存连接也不挂载；显式方案会话的合并开关由单测覆盖（`test/project-mcp-runtime.test.mjs`） | §1-17、§1-21、FR-13、FR-15 |
| `settings-sources` | `settings.get` 结构（`hostRoots` / `knownSources` / `sourceRoots`）；保存存在的自定义根后 `catalog.skills` 发现 `openai-custom` 技能；排除该来源后目录隐藏；相对路径返回 `bad-request`；清理设置 | FR-1、FR-11 |
| `skill-market` | 保存本地技能库来源到 `skillMarkets`；`market.catalog` 发现技能、安装后标记 `installed=true`；`catalog.skills` 以 `skill-market` 来源与数据目录 `skills/` 路径发现；无 `overwrite` 返回 `conflict`、覆盖成功；`market.installed` 列出记录；`market.uninstall` 后目录消失；越界 skillId 返回 `bad-request`；清理来源与安装记录 | FR-16、`design.md` §4.6 |
| `client-bundle` | index HTML 模块图含本插件条目（id/url/`inject`），client bundle 可 200 服务且 loader id 等于包名 | §1-1、`design.md` §9.1 |
| `overview` | 汇总接口返回 plugin/dataDir/locked/promptMode/agents/layers；`bound` 为数字且不超过 `agents.length`，每个 `agents[].bound` 为布尔 | §1-21、FR-8、`design.md` §4.1 |
| `prompt-crud` | create/get/update/duplicate/delete/软删列表/`trash.list`+`trash.restore` | FR-3 |
| `plan-crud` | save/get/list/duplicate/delete；能力方案不再持有人设档案，`promptId` 恒为 null（旧入参被忽略） | FR-4 |
| `plan-editor-cleanup` | 能力方案编辑器已移除「项目级技能解析目录」：`plan.save` 带 `skillCwd` 返回 `bad-request`；真机加载的 client bundle 不含 `plan.skillCwd` 与对应文案；已保存方案的字段里没有技能解析目录 | FR-4 |
| `layer-scope` | global/workspace(sha1(cwd) 前 16 位)/session 三层写入与按 cwd 解析、`layer.clear`、session 层与 workspace 层互不串扰 | FR-4、`design.md` §4.1 |
| `workspace-layer` | 工作区层三态：层不存在=跟随（`preview.prompt({scope})` 按上层合并并返回 `unsaved`）；本层覆盖只写被覆盖的块（其余字段缺席）；覆盖后未冻结会话实时生效；预写冻结层的会话只读快照、不跟随工作区后续改动且 `frozenAt` 不被清除；清空覆盖字段=恢复跟随 | §1-18、§1-21、FR-4、FR-15、`design.md` §4.1.1 |
| `prompt-append-scope` | `layer.set` 对 global / workspace 层带 `promptAppend` 返回 `bad-request` 且不改动该层；会话层 `session.set` 仍可写，`session.reset` 可清 | §1-20、FR-8、`design.md` §5 |
| `session-isolation` | 10 次并发快速切换后每个 session 读到自己的能力方案 | §1-10 |
| `preview-guard` | 无存活 Agent 时 `preview.prompt` 返回 `ok:false, code:not-active`；存活但未接管时为 `not-bound`（两者不互相顶替，均不 500）；草稿预览（带 `planId`/`draft`）无 `sessionId` 时返回 `bad-request` | FR-7 |
| `preview-modes` | `{promptId, cwd?, append?}` 档案预演：`mode:"prompt-only"`、`effective:null`、单段 `prompt-scope:profile`、变量渲染、append 拼接、order/chars/tokens；无参数/不存在/非法 slug/未运行会话的错误码 | FR-7 |
| `layer-preview` | `preview.prompt({scope})` 层预演：已保存层 `mode:"layer"`、只含本插件贡献的段、`note`/`rendered`/`tokens` 齐全；未保存层按空层+`draft` 预演并返回 `unsaved`，预览不写层；`preview.instructions({cwd})` 按该层 cwd 解析指令链（临时 `AGENTS.md` 进入消息）、禁用名单生效、无 cwd 用中性根 | §1-19、FR-7 |
| `pending-selection` | `session.prepare` 返回 token/cwd/planId，`session.pending` 能查到该记录 | FR-5 |
| `request-validation` | 未知 op=404、未知字段/非法 JSON 被拒 | `design.md` §5 |
| `data-purge` | `data.purge` 错误确认被拒；`confirm:"DELETE"` 后提示词与回收站清空 | FR-8 |
| `invalid-config` | `storageDir` 为相对路径：加载期明确报错，插件不可用（不静默） | FR-8、`design.md` §10 第 1 条 |
| `data-schema` | 构造旧结构数据目录并启动：启动日志出现「数据版本过旧」与 `schemaVersion` 提示；同目录中当前格式的提示词仍可读、旧结构方案不被当作有效方案（数据版本检测不误伤正常数据） | §1-21、FR-8、`design.md` §3 |
| `uninstall` | SIGTERM 正常退出（code 0）、`dsh plugin remove` 退出 0、dump 无本插件行、数据目录保留 | §1-8 |
| `no-residual` | 卸载后重新启动正常、`/api/prompt-scope` 不再可用（404） | §1-8 |
| `isolation` | 用户插件数据目录、web profile、`~/.agents` 的 mtime 未变；3080 仍存活 | §1-9、需求书 §8 |
| `published-paths` | `package.json files` 白名单内的发布物（`lib/*.js`、`cordis.patch.yml`、`README.md` 等）无 `/root`、`/home`、`/Users` | §1-9、需求书 §8 |
| `assembly-check` | `--with-assembly` 时以子进程运行装配专项脚本，解析汇总并要求 `FAIL 0`、`PASS ≥18` | §1-3、§1-4、§1-5、§1-6 |
| `cleanup` | `--cleanup` 时删除临时 profile | — |

## 6. 手动验收步骤

### 6.1 启动可交互的 QA 实例

```sh
node scripts/acceptance/run.mjs --serve
# 输出形如：dsh web: http://127.0.0.1:<port>/?token=<token>
```

用浏览器打开该 URL（token 一次性换 cookie 后 303 到 `/`）。实例是独立进程、独立 profile、
独立端口，插件数据目录已指向临时目录；Ctrl-C 结束并停止实例。

### 6.2 真实会话的提示词注入（#3、#5）

1. 在管理页「人设档案」新建一套档案（正文写入唯一标记，如 `QA-MARKER-<时间戳>`），
   在作用域层或会话抽屉把它绑定到会话 A 的人设档案；能力方案单独选择。
2. 新建会话 A，首条消息前选择该能力方案与人设档案；发送一条消息。
3. 检查会话 A 的 session 日志 `system/message` 含标记；会话 B（不选能力方案）不含。
4. 在提示词行点「预览」打开预览弹窗，按当前草稿预演并比对段落顺序与来源。

### 6.3 技能过滤（#4）

1. 会话 A 打开面板，禁用任一技能 X，保存（会话未冻结时）。
2. 让模型调用 `skill` 目录：A 的目录不含 X；直接请求 X 返回结构化拒绝错误（说明本会话已禁用）。
3. 会话 B 仍可看到并调用 X。

### 6.4 MCP 过滤（#5）

1. `pnpm run accept -- --serve` 启动的实例已注入伪 MCP 夹具（`mcp:fake`/`mcp:other` 与三个工具），
   可在面板里直接勾选；要验证真实 MCP server，另在 QA profile 加一个测试 server 行并确认
   `catalog.mcp` 能看到它。
2. 会话 A 关闭该 server 后：工具 schema 无 `mcp__<server>__*`；system prompt 无该 server 的 instructions；
   会话 B 不受影响。
3. 工具级过滤：只勾选部分工具后，未勾选工具隐藏；server 后续新增工具默认隐藏。

### 6.5 预览一致性（#6）

同时打开会话日志与「预览提示词」面板，逐段核对 `name` / `order` / `source` / 文本；
差异即为不符合（预览必须来自当前草稿按真实 `assemble` 路径的装配结果，见 `docs/design.md` §4.2 与 §5）。

### 6.6 卸载的手动补充（#8）

脚本验证的是「停止 → 卸载 → 重启无残留」。宿主没有 CLI 热卸载入口，
进程内监听器/scope 释放可在 UI 中移除插件后观察日志（无 dispose 报错）并正常继续使用。

### 6.7 项目 `.mcp.json`（#17）

1. 在 `--serve` 实例的会话工作目录（探针 `probe-work`）放一份 `.mcp.json`，内容可参考
   `scripts/acceptance/fixtures/minimal-mcp.mjs`（stdio；`command` 用 node 绝对路径），再放一个
   `sse` 或 `${TOKEN}` 项作为不支持样例。
2. 管理页「MCP」打开「允许在会话中发现项目 .mcp.json」，回到会话面板：应出现「项目 .mcp.json」
   区，列出待连接项与不支持原因；此时不应有工具进入会话（发现不执行命令）。
3. 工作区层项目 MCP 区先勾「启动」、再勾「连接」，保存本层：继承该层的会话应自动连上，
   工具以 `mcp__<name>__<tool>` 进入会话，面板显示「已连接」与工具数。只勾启动不勾连接时，
   新会话应显示「待命/未启动连接」并可保存连接。
4. 继承会话面板里启动状态只读，只有「连接」勾选；勾选/取消只改草稿（底栏出现「已修改，尚未保存」，
   工具不会立即出现或消失），点「保存到本会话」后才连接/断开，工作区状态不变；
   重新勾选并保存可恢复。会话不能反向修改工作区是否启动。
5. 到工作区层取消「启动」并保存：继承该层的未冻结会话应立即断开，项目 server 变为「未启动」，
   会话面板不再提供连接；此时即使保存了连接也不会挂载。
6. 修改 `.mcp.json` 内容后，工作区层与会话面板提示状态失效（stale），工具从会话消失；
   需要到工作区层重新勾选启动/连接。管理页「MCP」不再有自动连接项目列表。
7. 同一目录**自己显式选能力方案**的会话不继承工作区：会话面板的项目 MCP 只有一个
   「启动并连接」勾选；勾选后未保存时配置不变、不启动项目命令，保存后打开即连接、关闭即停止并断开。
   能力方案的 MCP 名单不影响项目 server。
8. 勾上「启动并连接」但**先不保存**，点「预览提示词」：段落表里应出现 `mcp:<server>` 段并带上
   server 的 instructions 正文，弹窗顶部说明「为展示 MCP 段，预览临时连接了……（装配结束已断开，
   不写配置）」；关闭预览后会话里仍没有该 server 的工具，保存后才会出现。已连接的项目 server
   在草稿里取消勾选后预览，应看到该段被排除，并提示「保存后会断开」，真实连接此时不变。
9. 冻结会话里连接控件**不可用**：直接调 `mcp.discovery.retry` / `session.set` / `session.reset` 返回
   `code:"locked"`；重新接管时按冻结时写回的启动/连接状态恢复。自动检查 `project-mcp-freeze`
   已按「会话层先存在、Agent 后接管」覆盖该步，手动只需核对界面上的禁用态。
10. 子代理继承父会话已挂载的项目 MCP（同一套 server 配置在子 Agent scope 重放）。

### 6.8 冻结与生命周期（#21）

1. 新建会话但**不发消息**：会话抽屉可自由改技能/MCP/方案/追加文本，保存后可再次修改。
2. 发送第一条消息后：抽屉顶部出现「本会话已开始，配置已锁定」，所有编辑控件置灰；
   `session.set` / `session.reset` / `mcp.discovery.retry` 直接调用均返回 `locked`。
3. 修改工作区层或全局层的能力方案/人设档案：已冻结会话的 `preview.prompt({sessionId})` 与真实装配不变；
   未冻结会话跟随变化。
4. 作用域「会话」页签：每个已接管会话都有层文件；已删除会话的遗留层归入「已删除的会话」分组，
   可逐条/批量清理（进回收站）。
5. 侧栏指标只显示配置层 / 已接管 / 待清理；不出现「运行中会话」。
6. 制造「运行中但未接管」超过 3 秒（如热重载后先不触发补绑）：该会话行显示警示徽标；
   侧栏指标不出现该项。
7. 作用域页只在工作区页签有「新增作用域层」；全局层只有页面中间的「+」；两处都没有
   `session` 作用域选项或「已知会话」选择器。
8. 重启插件后历史会话层（只有 `planId` 的旧格式）被物化为快照；再次重启不重复处理；
   引用方案已删除时日志告警但不阻断加载。
9. 不要用「新建会话后立即写」来验收保存路径——那只证明未冻结分支可用。保存路径必须分别覆盖
   冻结前（写成功）与冻结后（`locked`）两个方向。
10. 验收历史会话（插件上线前已聊过很多轮）时**不要先发消息**：打开即应为锁定态，否则说明
    `agent/pre-step` 之外的补判失效（接管时比对事件流的 `user/message`）。

### 6.9 Skills 市场（#22）

1. 管理页「Skills 市场」页签：添加一个**本地技能库**（绝对路径，目录内放 `<name>/SKILL.md`），
   再添加一个 **GitHub 技能库**（如 `https://github.com/anthropics/skills`，可用 `path` 限定子目录）；
   两个来源都出现在「市场与技能库」列表中，可分别浏览。
2. 在来源浏览区搜索/过滤技能，点击「安装」：技能落到 `<数据目录>/skills/<name>/`，页面底部
   「已安装技能」出现该条目；「技能来源」页应出现 `skill-market`（rank 450）来源卡片并能展开看到
   该技能与真实路径；会话抽屉的技能分组中也出现该技能。
   技能列表超过一页时显示与「作用域」页相同的分页控件（页码与省略号、上一页/下一页、每页
   10/20/50 条与跳页输入）；切换每页条数回到第 1 页，Skills 市场榜单跳页后列表与页码同步更新。
3. 再次安装同名技能（或从另一个来源安装同名技能）：Host 返回 `conflict`，界面先弹「覆盖同名技能？」
   确认框，确认后覆盖成功；取消则保持原样。
4. 卸载一个已安装技能：确认对话框后目录被删除并在「技能来源」/会话技能面板消失；本地技能库中的
   原始文件不受影响。移除来源只删除配置，不删除已安装技能。
5. 只读模式（`locked=true`）下添加/移除来源、安装/卸载按钮禁用；直接调 `market.install` /
   `market.uninstall` 返回 `locked`，`market.catalog` / `market.installed` 仍可读取。
6. 在「技能来源」页勾选排除 `skill-market`：安装技能从会话技能面板与模型可见技能目录中消失，
   取消排除后恢复。网络不可用或来源地址错误时，浏览区显示可读错误而不影响其他来源与页面。

## 7. 回归记录

> 数字来自原待办与验收文档，保留原始命令口径；`PASS/FAIL/SKIP` 以对应命令的输出为准。

| 日期 | 宿主版本 | 命令 | 结果 | 说明 |
|---|---|---|---|---|
| 2026-12-10 | 0.2.3-alpha.4 | `node scripts/acceptance/run.mjs --profile pscope-verify --fresh --with-assembly --cleanup` | PASS 40 / FAIL 0 / SKIP 0 | 0.2.3 收尾：`mcp-all-off` 标题修正、新增 `plugin-tools` 真机检查 |
| 2026-12-11 | 0.2.3 系列安装版 | `node scripts/acceptance/run.mjs --with-assembly --cleanup` | PASS 46 / FAIL 0 / SKIP 0 | 新增 5 个检查项（`workspace-layer` / `layer-preview` / `project-mcp-freeze` / `plan-editor-cleanup` / `prompt-append-scope`） |
| 2026-12-12 | 0.3.0-alpha.1 | `node scripts/acceptance/run.mjs --fresh` | PASS 43 / FAIL 0 / SKIP 2 | 版本声明适配 0.3.0 后；SKIP 为未带 `--with-assembly` 与 `--cleanup` |
| 2026-12-12 | 0.3.0-alpha.1 | `node scripts/acceptance/run.mjs --fresh --with-assembly --cleanup` | PASS 46 / FAIL 0 / SKIP 0 | 0.3.0 发布前全量回归：含 `c4ba378` 指令来源排除；装配专项与 cleanup 均执行 |
| 2026-12-20 | 0.3.0-rc.4 | `node scripts/acceptance/run.mjs --fresh --with-assembly --cleanup` | PASS 47 / FAIL 0 / SKIP 0 | Skills 市场：新增 `skill-market` 真机检查（本地库发现/安装/覆盖/卸载/来源发现）；隔离 UI 自检另确认来源添加、浏览、安装与未保存来源恢复 |
| 2026-12-28 | 0.4.0-rc.1 | `pnpm run accept` | PASS 44 / FAIL 0 / SKIP 2 | 版本声明与依赖适配 0.4.0-rc.1；修复 `catalog` 断言未接受 `LocalizedText` 来源说明；SKIP 为未带 `--with-assembly` 与 `--cleanup` |
| 2026-12-28 | 0.4.0-rc.1 | `pnpm run accept --fresh --with-assembly --cleanup` | PASS 47 / FAIL 0 / SKIP 0 | 0.4.1 发布前完整回归：含独立装配专项与 cleanup；版本声明与依赖适配 0.4.0-rc.1 |
| 2026-12-30 | 0.4.1-alpha.1 | `pnpm run accept --fresh --with-assembly --cleanup` | PASS 47 / FAIL 0 / SKIP 0 | 插件版本号升至 0.4.1-alpha.1；依赖与文档基线升级到 DSH 0.4.1-alpha.1；测试替身适配 dsh-scope 的 `ctx.use()`；README 四张截图随 0.4.1 UI 刷新 |

## 8. 发布前检查

发布 npm 包前逐项确认：

1. `pnpm run typecheck`、`pnpm test`、`pnpm run test:client`、`pnpm run build` 全部通过。
2. 全量真机验收通过：`node scripts/acceptance/run.mjs --fresh --with-assembly --cleanup`
   （应无 SKIP，FAIL 0）。
3. `pnpm pack` 后在**隔离 profile** 安装 tarball（不走 link），启动、管理页九个页面、会话抽屉、
   预览与开关可用；卸载后无残留、数据目录保留。这是发布前唯一未自动化覆盖的路径。
4. `package.json` 的 `files` 白名单与 `published-paths` 检查一致：发布物无 `/root`、`/home`、`/Users`。
5. README 的版本与兼容说明（`engines.dsh`、验收基线）同步；CHANGELOG 覆盖本轮行为变化与兼容性影响。
6. 确认 `cordis.patch.yml` 只 insert 本插件一行。

## 9. 已知限制与未覆盖

1. **真实模型请求与 UI 视觉仍为手动**（§6）：脚本用探针创建真实 Agent 验证装配与过滤，但不发起
   模型请求，因此 `system/message` 的端到端核对、`skill` 工具真实调用被拒、浏览器里的管理页/会话抽屉
   外观仍需按 §6 手动执行。
2. **真实 MCP server 进程连接未覆盖**：`real-assembly` / `assembly-check` 用伪 MCP 插件模拟官方
   `mcp:<server>` 段与 `mcp__<server>__<raw>` 工具形状，验证的是过滤机制；真实 MCP server 的
   连接/进程生命周期与 UI 勾选需手动（§6.4）。项目 `.mcp.json` 的 `project-mcp` 检查使用真实的
   最小 stdio MCP server（`fixtures/minimal-mcp.mjs`）覆盖了 mcp-client 的 spawn/initialize/
   tools/list 链路，但不覆盖官方连接器的 OAuth/凭据与 HTTP 认证。
3. **两条命令的分工与顺序**：`run.mjs`（`pnpm run accept`）覆盖安装/启动/门禁/API/CRUD/卸载/隔离 +
   内置真实装配检查；`assembly-check.mjs` 是可单跑的装配专项（18 项断言）。全量一次跑完用
   `pnpm run accept --with-assembly`；定位装配问题时可只跑 `node scripts/acceptance/assembly-check.mjs`。
4. **未覆盖（建议后续补）**：`locked=true` 只读模式、`engines.dsh` 版本不满足时的加载拒绝、
   Windows/macOS；FR-9 的 `pscope_*` 模型工具当前未实现（`exposeTools` 为保留占位）。
5. **旧数据策略**：非会话层 `promptAppend` 按非法忽略、启动不改写磁盘（开发阶段有意不迁移）；
   旧能力方案 `promptId` 由启动迁移一次下放到作用域层（幂等、保留 `updatedAt`/快照/冻结标记）。
   更早的 `presets/` 目录等旧结构只告警、不自动迁移。
6. `--serve` 模式下用 Ctrl-C 结束时，实例退出码可能是 130（SIGINT 属正常中断），脚本仍以 0 退出。

## 10. 清理

```sh
node scripts/acceptance/run.mjs --cleanup-only            # 删除默认临时 profile（pscope-qa）
node scripts/acceptance/run.mjs --cleanup-only --profile <名>
rm -rf /tmp/dsh-prompt-scope-accept-*                     # 失败时保留的 artifacts（运行期临时目录）
# assembly-check 成功时会自行清理 artifacts；失败保留，可用 --keep-artifacts 强制保留成功产物
```

清理只删除 `$DSH_HOME/profiles/<临时 profile>`（脚本会校验路径确实是该目录），
不会触碰 `web` 等 shipped profile，也不会删除用户插件数据目录。

## 11. 技能来源与补充发现验证

默认与 DSH 完全一致：DSH 能读到的技能（global、Agent 预设层的 `customSkillDirs`、内置 `bundled`）
都能在面板列出、都能按会话开关；插件只补充 DSH 没有的三类根——cwd 向上逐层 `.agents/skills`
（`openai-project`）、用户自定义根（`openai-custom`）与 Skills 市场安装目录（`skill-market`）。
DSH 不读的 `${CODEX_HOME}/skills` 与 `/etc/codex/skills`，插件同样不读。

| 层级 | 验证 |
|---|---|
| 单元 | `test/openai-skills.test.mjs`：frontmatter 解析（单行/折叠/字面）、项目根向上扫描与 `.git` 停止、自定义根追加与去重、目录/平铺形态、非法技能跳过、`disable-model-invocation`/`user-invocable`、同名跨根按 rank、缓存与 reset |
| 装配级 | `assembly-check.mjs` 的 probe 夹具挑选 `openai-*` 来源技能：会话 A 禁用后 `modelInvocable=false`、会话 B 仍为 true（环境无此类技能时自动跳过并标 PASS） |
| API 级 | `catalog.skills` 返回 `openai-project` / `openai-custom` 来源技能；`sources` 来源表按 rank 升序覆盖全部出现来源；显式 `cwd` 原样回显；无会话时解析根为 `$DSH_HOME`；带 `path` 的技能指向真实文件；`enabled` 随会话层变化，`session.set` / `session.reset` 后目录缓存刷新（provider `invalidate()`） |
| 手动 | 在 `~/.agents/skills` 放一个技能后重启实例：「技能来源」页 `user-agents` 卡片高亮并可点开浮层看到该技能与真实路径；会话面板可勾选/取消，禁用后下一轮模型技能目录不再包含它 |

同名技能按 registry 的分层与 rank 裁决（近层赢；同层 rank 小者胜），来源标签以胜出者为准。
完整来源表与编号纪律见 `docs/development-guide.md` §2.4 与 §3.2。
