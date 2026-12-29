# Changelog

## 0.4.1-alpha.1 — 2026-12-30

### 变更：适配 DSH 0.4.1-alpha.1 与依赖基线升级

- **版本**：插件版本升至 `0.4.1-alpha.1`（`package.json` 与 `PLUGIN_VERSION` 同步，
  `lib/` 重新构建）。插件行为、配置与数据格式不变，无需迁移数据。
- **DSH 0.4.1-alpha.1 兼容**：逐项核对 DSH 0.4.0-rc.1 → 0.4.1-alpha.1 升级指南并以宿主
  实际 API 校验：`v0.4.0-rc.2` 的 `new-text-file-permissions` 未触及（插件直接用
  `node:fs` 写文件）；插件只用 `agentPresets.acquireScope`/`list`（不使用被移除的
  `recompose`），未用 `isBailed`、`INACTIVE_EFFECT`、`fiber.uid`/`assertActive`
  或 `ctx.fs.writeText/writeBytes`；`session-modes` 与 Cordis fiber 相关变更不构成破坏。
  `engines.dsh` 保持 `>=0.2.3-alpha.3 <0.5.0-0`，在宿主 `includePrerelease` 口径下
  接受 0.4.1-alpha.1。
- **依赖基线升级**：peer / devDependencies 升至 DSH `0.4.1-alpha.1`（cordis
  `~4.3.1-alpha.1`、schemastery `3.21.1-alpha.1`），`minimumReleaseAgeExclude` 本地
  清单与锁文件同步更新 `@deepseek-ai/*` 相关依赖。
- **文档与验收基线**：requirements / design / development-guide / acceptance 的验收与
  源码核对基线同步为 0.4.1-alpha.1；README 四张截图随 0.4.1 UI 刷新。
- **界面**：作用域层编辑面板（工作区层 / 全局层）把「人设档案」放在「能力方案」之前，
  与会话抽屉的字段顺序一致。

### 修复：测试替身与截图脚本适配 0.4.x

- **测试替身**：`dsh-scope` 0.4.1-alpha.1 的 `createScope` 改用 `ctx.use()`，
  `fakePreviewCtx` 补齐该方法，修复预览相关测试失败。
- **README 截图脚本**：演示数据改为由作用域层 `promptId` 绑定人设档案（能力方案不再保存
  档案）；切换页签与打开抽屉后等待异步加载完成，并在层编辑模态关闭后再切换页签。

### 验证

`pnpm run typecheck`、`pnpm test`（469 项）、`pnpm run build`、
`pnpm run test:client` 通过；真机验收
`pnpm run accept --fresh --with-assembly --cleanup` → **PASS 47 / FAIL 0 / SKIP 0**
（dsh 0.4.1-alpha.1）。

## 0.4.1 — 2026-12-28

### 变更：版本声明与依赖适配 DSH 0.4.0-rc.1

- **背景**：宿主已升级 0.4.0-rc.1；`engines.dsh` 原声明 `<0.4.0` 仅因宿主
  `evaluatePluginCompatibility` 的 `includePrerelease` 口径才接受这个预发布版本，
  正式版 0.4.0 发布后会被拒绝安装与激活。
- **声明**：`engines.dsh` 放宽为 `>=0.2.3-alpha.3 <0.5.0-0`（0.2.3 / 0.3.x / 0.4.x
  三条宿主线）；peer/devDependencies 升至 0.4.0-rc.1（cordis `~4.3.0`、schemastery
  `3.21.0`），`minimumReleaseAgeExclude` 本地清单同步；锁文件仅更新
  `@deepseek-ai/*` 相关依赖。
- **文档**：README（中英徽章与版本要求）、requirements / design / development-guide /
  acceptance 的版本范围与验收基线同步为 0.4.0-rc.1；验收脚本 preflight 宿主断言
  放宽为 0.2.x / 0.3.x / 0.4.x。
- **验证**：`pnpm run typecheck`、`pnpm test`（469 项）、`pnpm run build`、
  `pnpm run test:client` 通过；真机验收
  `pnpm run accept --fresh --with-assembly --cleanup` → **PASS 47 / FAIL 0 / SKIP 0**。

### 修复：验收脚本的 catalog 断言接受本地化来源说明

- **问题**：来源说明自 `04bfafa` 起改为 `LocalizedText`（`{ key }` 文案引用或纯文本），
  验收脚本仍要求 `note` 必须是纯字符串，导致 `catalog` 检查误报。
- **改动**：断言改用与 `settings-sources` 检查共用的 `isLocalizedText` 口径，
  同时接受文案引用与纯文本。

## 0.4.0 — 2026-12-26

### 变更：人设档案改为直接绑定作用域，不再属于能力方案

- **数据模型**：人设档案改由作用域层顶层的 `promptId` 直接绑定（全局 / 工作区 / 会话，与
  `planId` 并列），`null` 表示该层不指定、继续向更宽层继承（全局层 `null` 即不追加）；
  `ScopeLayer.promptId` 与 `session.set` / `session.prepare` / `layer.set` 的 `promptId`
  参数、`preview.prompt` 的 `draftPromptId` 草稿参数同步新增。能力方案不再保存人设档案：
  `plan.save` 忽略旧 `promptId` 并写 `null` 以兼容旧读取方。
- **合并规则**：`promptId` 独立按 session > workspace > global 合并，不受「方案与覆盖同源」约束——
  会话显式选能力方案时，人设档案仍继承工作区/全局层，除非会话层自己也指定了 `promptId`。
  技能 / MCP / 插件工具组 / 指令的合并规则保持不变。
- **旧数据迁移**：启动时（先于会话层快照迁移）自动把旧能力方案的 `promptId` 下放到绑定该方案的层；
  旧 `overrides.promptId` 优先并被移除；未绑定方案的层写 `null` 继续继承。迁移保留原
  `updatedAt`/快照/冻结标记，幂等、失败只记日志；已冻结会话的快照不改写。
- **界面**：会话抽屉新增与能力方案并列的人设档案选择（跟随上层或指定档案，不随方案切换、
  不受继承态只读限制）；「会话前选择」可同时预选能力方案与人设档案；作用域层编辑面板可直接
  绑定人设档案并在列表展示；能力方案编辑器移除人设档案字段；层预演与会话草稿预览支持未保存的
  人设档案选择。中英文文案、README、需求书与设计文档同步更新。
- **验证**：`pnpm typecheck`、`pnpm test`（468 项，含新增的迁移、独立选择、预选与层预演用例）、
  `pnpm build`、`pnpm test:client`。

### 修复：能力方案中技能「全部启用」下可逐项排除

- **问题**：能力方案编辑器在技能「全部启用」下锁定组头与组内勾选，而 MCP server、插件工具组、
  会话面板与作用域层在「全部启用」下都允许取消勾选并写入停用名单。锁定与 FR-1
  「`all` 只写 `disabled`」及上述界面不一致，且保存时会把方案已有的 `skills.disabled` 静默清空。
- **改动**：技能在「全部启用」下与 MCP/插件一致——未勾选项写入 `disabled`，重新勾选移除排除；
  「仅启用勾选」写 `enabled` 白名单；目录外既有停用项保留，技能目录为空时原样保留原名单
  （与 MCP/插件工具组的处理一致）。技能名单推导抽到 `client/plan-selection.ts` 便于单测。
- **排除表达**：`SkillGroups`、`McpServerCard`、`PluginSourceCards` 在「全部启用」模式下把未勾选项
  的名字显示为灰色删除线（不新增元素、不改变布局，勾选/取消时不会跳动），能力方案、会话面板与
  作用域层共用；模式说明补充「可取消勾选单独排除」，能力方案技能区新增与 MCP 一致的提示。
- **验证**：`pnpm typecheck`、`pnpm test`（456 项，新增 `test/plan-selection.test.mjs`）、
  `pnpm test:client` 通过。

### 新增：Skills 市场（多来源技能发现与安装）

- **功能**：管理页新增「Skills 市场」页签，默认自带 **skills.sh、SkillsMP、Tessl Registry** 三个市场，
  也可添加其它 skills.sh 兼容市场、GitHub 技能库或本地技能库；支持浏览/搜索、安装前预览 `SKILL.md`
  与文件清单、安装到 `<数据目录>/skills/`、同名覆盖确认、重新安装与卸载。安装后的技能以
  `skill-market` 来源（rank 450）进入「技能来源」页与会话技能开关，可在技能来源页按来源排除。
- **内置默认市场与适配器**：三个默认来源始终出现在市场列表（标记「默认」、不可编辑/移除；老用户
  已保存的其它来源保持不变，只补上缺失项）。SkillsMP 使用 `/api/v1/skills/search`（关键词必填，
  匿名接口有限流），Tessl Registry 使用 `api.tessl.io/experimental/search`（可留空列出全部）。
  两者的条目都解析出 GitHub 技能目录 URL，目录、详情、预览与安装通过 GitHub Contents API 读取该目录，
  不拉取整个仓库树。
- **安装前预览**：新增只读 `market.detail`，弹层展示来源、版本、安装状态、`SKILL.md` 原文与技能
  包含的文件清单；市场条目的「预览」按钮由 `MarketPreview` 渲染。
- **弹层化表单**：人设档案、能力方案、作用域层、Skills 市场来源的新建/编辑，以及指令来源与技能来源
  的路径添加，统一改用弹层（原生 `dialog` 的 `Modal`）；人设档案弹层的名称/描述/标签布局与能力方案
  对齐；页签描述取消 72ch 宽度限制，按容器自动换行。
- **来源与限制**：来源列表保存在 `settings.json` 的 `skillMarkets` 字段，按 `kind + location + ref + path`
  计算稳定 id 并去重。GitHub 使用公开未认证 API 的仓库树与 raw 文件（目录缓存 5 分钟）；skills.sh
  支持榜单、搜索与下载，非 GitHub 仓库来源仅可浏览。下载只写文件、不执行技能内脚本，拒绝越界路径，
  限制文件数、单文件与总大小、响应大小与超时时间；安装记录写入 `skill-installs.json`。
- **接口**：新增 `market.installed` / `market.catalog` / `market.detail` / `market.install` /
  `market.uninstall`；
  写操作受 `locked` 限制，安装/卸载后清扫描缓存并刷新活跃会话技能目录。
- **分页复用**：抽出 `client/pager.ts` 与 `components/Pager.tsx`，作用域列表与 Skills 市场共用同一套
  分页控件（页码与省略号、上一页/下一页、每页 10/20/50 条、跳页）；`market.catalog` 增加 1 起的
  `page` 与 `pageSize`（1..200）并返回 `total/page/pageSize/hasMore`，skills.sh 榜单按需读取远端
  200 条页、搜索一次取最多 200 条后本地分页。
- **来源编辑**：来源卡片新增「编辑」入口，可修改显示名称、类型与位置并回写 `skillMarkets`；只改名称
  保留来源 id，`market.installed` 按当前来源名刷新已安装技能的展示名；修改类型/位置按新来源身份
  重新计算 id。
- **验证**：`pnpm run typecheck`、`pnpm test`（448 项）、`pnpm run build`、`pnpm run test:client` 通过；
  新增 `test/skill-market.test.mjs`、`test/market-ops.test.mjs`、`test/pager.test.mjs`，覆盖默认市场合并、
  SkillsMP/Tessl 适配器、技能预览与既有市场逻辑，并同步客户端九页签契约测试。
  `node scripts/acceptance/run.mjs --fresh --with-assembly --cleanup` 真机验收
  `PASS 47 / FAIL 0 / SKIP 0`（新增 `skill-market` 检查）；隔离实例 UI 自检确认添加本地库、浏览、
  安装、已安装列表与 `skill-market` 技能目录。

## 0.3.3 — 2026-12-19

### 修复：顶层普通会话分叉不继承父会话能力方案

- **问题**：从会话分叉出的顶层普通 fork（DSH `session.fork`）复制了历史事件，但
  prompt-scope 的会话层按 session id 隔离；子会话没有自己的层，接管时按工作区/全局层新建，
  父会话显式选择的方案、会话覆盖、快照与冻结状态全部丢失。原因是此前只对
  `origin=subagent` 的派生会话做继承，而 DSH 0.3.0-rc.2 起普通 fork 的 header 不带
  `parentSession`。
- **修复**：`agent/created` 接管时，header 自带来源（子 agent / side / rewind / 历史普通 fork）
  直接复制父会话层；普通 fork 的来源由插件包装运行中的 `sessionData.create`，在 fork 创建
  子 Session 时从 `options.parentSource` 捕获，接管时一次性消费。复制内容包含 `planId`、
  `overrides`、`snapshot`、`frozenAt` 与 `derived`，保留父会话的方案与定型结果；已有自己
  会话层的派生会话不覆盖。新增来源捕获、TTL 清理与包装互斥/可恢复处理。
- **边界**：来源捕获依赖插件已在宿主运行并完成包装；插件加载前已经创建的普通 fork 没有
  header 来源，仍按工作区/全局层继承（历史子 agent / side / rewind 不受影响）。
- **验证**：`pnpm typecheck`、`pnpm test`（419 项）、`pnpm build`、`pnpm test:client` 通过。

### 修复：提示词模板变量 `{{model}}` / `{{provider}}` 取会话当前模型

- **问题**：三段定制位的 `{{model}}` / `{{provider}}` 读取 `agent.options`（创建/默认路由），
  会话内切换模型后仍显示旧模型；三段 section 设置了 `interpolate: false`，DSH 自身的
  `{{model}}` 变量也不会补上。
- **修复**：`templateVars()` 优先读取 `agent.model.current()` 的 provider/model，仅在没有
  会话选择时回退 `agent.options`。
- **验证**：`pnpm typecheck`、`pnpm test`（421 项）、`pnpm test:client` 通过。

## 0.3.2 — 2026-12-15

### 新增：插件工具归属优先取运行时注册捕获与包源码扫描

- **问题**：归属完全依赖包名/工具名词根启发式，`dsh-ego-browser` 的 `ego_*`
  工具因 `ego` 只有 3 个字符、且包名与组名无共同规范化键，全部落到「运行时注册」。
- **变更**：新增运行时捕获——入口包装运行中的 `tools.register`，在注册时读取调用方
  Loader 入口名（`ctx.fiber.entry.options.name`）记录工具归属，覆盖本插件加载后的
  注册；另对 profile 插件包源码扫描工具声明对象（`name` + `description` + 工具专有
  字段），覆盖早于本插件加载的注册。`matchInstalledPlugin` 依次尝试运行时捕获 →
  静态扫描 → DSH 工具目录 → 现有启发式；「运行时注册」只在都匹配不到时出现。
  文案同步说明归属来源。
- **限制**：运行时捕获依赖 Cordis 当前调用方上下文与 `fiber.entry` 语义；静态扫描只
  覆盖字面量声明，动态拼装且早于本插件加载的工具仍走启发式。
- **验证**：`pnpm typecheck`、`pnpm test`（407 项）、`pnpm build` 通过；本机真实 profile
  扫描：11 个 profile 包中 `dsh-ego-browser` 的 38 个 `ego_*` 全部归属正确，
  `@huai_xin/dsh-workbuddy` 的命令声明不误判为工具。

### 变更：安装信息以 manifest 为唯一来源，并加防漂移校验

- **背景**：README 的安装命令与版本要求此前是 `package.json` 的手写副本，改包名或版本时容易漏改，
  而 `engines.dsh` 才是宿主做安装/激活校验的事实来源。
- **变更**：新增 `scripts/install-info.mjs`（`pnpm run install-info`），从 `package.json` 派生安装命令、
  DSH / Node 版本要求与 bundle patch；`test/manifest.test.mjs` 增加断言，校验 README 的安装章节
  未与 manifest 漂移。
- **验证**：`pnpm typecheck`、`pnpm test`（402 项）、`pnpm build`、`pnpm test:client` 通过。

### 变更：预览标注运行时动态段，说明与配置固化后的差异

- **问题**：预览按当前真实装配展示，而插件可在会话运行中按需注入或改变提示词段（如
  `dsh-ego-browser` 的 `plugin:ego-browser:rules` 在首次调用 `ego_*` 前是空串，首次调用后才
  注入规则）。会话配置固化只锁定本插件管理的选择，不冻结这类动态段，用户会误以为预览与
  固化后的系统提示词不一致。
- **变更**：预览的来源归类把 `plugin:<插件>:<段>` 归属为 `plugin:<插件>`（此前落到 `host`）；
  段落清单把当前为空的段标注为「当前为空」并给出提示；会话模式预览固定说明固化范围与运行时
  动态段的差异。层预演与档案预演不受影响。
- **验证**：`pnpm typecheck`、`pnpm test`（409 项）、`pnpm build`、`pnpm test:client` 通过。

### 文档：校准“系统提示词恒定 / 缓存失效”表述

- **背景**：DSH 把系统段变化以追加的 `system` 更新写入会话历史，不改写已有消息；当前默认
  `deepseek-flash` 路由声明 `systemPromptUpdate: 'in-history'`，已有前缀缓存仍可复用，只新增
  变化部分的计算；不支持历史内更新的路由才可能让整个前缀失效。原 README、需求书、设计文档和
  界面文案把对话中途变更一律说成“系统提示词恒定”“缓存全部失效”，过度绝对，也忽略了路由差异
  与其他插件的动态段。
- **变更**：README（中英）、需求书、设计文档、冻结/保存提示与代码注释统一收窄为“本插件管理的
  配置在冻结后不变”；会话冻结提示不再声称“缓存全部失效”；预览提示补充“配置固化不会把系统
  提示词快照化，DSH 以追加的系统更新表达变化”；已过时的保存 toast 文案与界面实际提示对齐。
- **验证**：`pnpm typecheck`、`pnpm test`（409 项）、`pnpm build`、`pnpm test:client` 通过。

## 0.3.1 — 2026-12-13

### 修复：「插件工具」页把第三方插件工具误标为运行时注册

- **问题**：`blender_inspect` / `blender_op` 等由 `dsh-blender-plugin` 注册的工具，在插件工具页
  显示为「运行时注册」，并提示「没有对应的静态插件包」。归属判定只认包名与工具组的规范化键
  整串相等或任意方向子串包含，而第三方插件的包名普遍带 `-plugin`（`dsh-blender-plugin` ↔
  `blender_inspect` 没有任何共同规范化键）；包内文本兜底又把非 `-tool-` 包排除在外；DSH 的
  `docs/tool-catalog.md` 只覆盖 shipped 工具，第三方插件天然查不到。
- **修复**：`matchInstalledPlugin` 新增领域词根匹配——包名去掉 scope 与通用词后的专有词
  （`dsh-blender-plugin` → `blender`）与工具名首段对齐即归属，新增导出 `domainWordsOf`；
  包名/组名的包含关系收紧为「互为前缀」并排除 `app`、`session` 等通用词，修掉
  `blender_session` 被 `dsh-session` 抢、`read_file` 被 `dsh-read-aloud` 抢的既存误配。
  文本兜底保持只扫工具包：实测放开到 profile 包会让 `read_file` 被 `dsh-cost-meter` 命中。
- **验证**：`pnpm typecheck`、`pnpm test`（401 项）、`pnpm build` 通过；按本机真实 profile 清单
  （314 个包）核对：`blender_*` 六个工具全部归到 `dsh-blender-plugin` 并聚成一张卡，
  `read`、`bash`、`apply_patch`、`shell`、`timeline_pull`、`web_search` 等归属与修复前一致。

## 0.3.0 — 2026-12-12

> 首个公开发布版本，累积 0.2.0–0.2.3 的未发布内容。

### 新增：「指令来源」支持按来源整体排除

- **入口**：指令来源页每张来源卡片新增「排除此来源」勾选，与技能来源页同款；保存进全局设置
  `settings.json` 的 `disabledInstructionSources`（部署配置同名默认值可被用户设置覆盖）。
- **生效方式**：宿主仍按自己的规则读取 `AGENTS.md` / `CLAUDE.md`，本插件在 `agent/pre-step`
  注入前把对应来源的段从消息里裁掉——基线清单按宿主 `discoverBaselineInstructionFiles` 的
  displayPath → 来源判定（`user-dsh` / `user-agents` / `project`），不在清单里的动态补读路径按
  `session-nested` 兜底；本插件追加目录被排除时不再补发，并给已下发内容发撤回。已进入会话历史的
  内容不回溯删除。
- **优先级**：全局来源排除优先于会话抽屉与作用域层的逐份勾选，被排除文件在两处显示「来源已排除」
  且不可勾选；保存会话/层覆盖时不把被排除路径写进 `agentsMd.disabled`，取消全局排除后自动恢复。
  预览（`preview.instructions`）与 `catalog.agents` 同步反映排除态（`sourceExcluded`）。
- **验证**：`pnpm typecheck`、`pnpm test`（399 项）、`pnpm build`、`pnpm test:client`（locale 548 键）通过；
  隔离实例真机验证（`.preview/verify-instruction-sources.mjs`）：来源页勾选保存、`settings.get` 持久化、
  `catalog.agents` 标记 `sourceExcluded`/`enabled=false`、指令预览不再包含被排除来源正文、会话抽屉行不可
  勾选且带「来源已排除」、取消排除后恢复。

### 修复：作用域层编辑面板的 overrides 回传无限循环，预览弹窗永远加载中

- **问题**：`a1187af` 把 `draft.overrides` 加进 LayerEditor `buildOverrides` 的依赖后，编辑器
  每次上报都会经父组件回写草稿、重建回调、重算出新对象再上报，形成「上报→回写→再上报」的
  无限渲染循环。React 对 `useEffect` 被动嵌套循环只告警不崩溃，页面看似正常，但预览弹窗的
  请求每轮被作废重来，永远停在「加载中…」，同时高频重渲染并向 Host 洪泛 `preview.prompt`。
- **修复**：`draft.overrides` 改由 ref 读取并移出 `buildOverrides` 依赖；数据未就绪时原样带回、
  `projectMcp` 兜底等既有保护语义不变。jsdom 复现：修复前 3 秒 26 万次渲染不收敛，修复后
  渲染收敛于 3 次 / 上报 1 次。
- **验证**：`tsc --noEmit`、单测 386 项、`pnpm build`、`verify-client` 全过；真机
  `--only layer-preview` PASS 12 / FAIL 0 / SKIP 0。

### 变更：版本声明适配 dsh 0.3.0

- **背景**：宿主已升级 0.3.0-alpha.1，而 `engines.dsh` 声明 `<0.3.0`、验收脚本 preflight 只认
  0.2.x。宿主对 `engines.dsh` 不匹配的插件会阻止安装与激活（`evaluatePluginCompatibility`）。
- **声明**：`engines.dsh` 放宽为 `>=0.2.3-alpha.3 <0.4.0`（0.2.3 与 0.3.x 两条宿主线）；
  peer/devDependencies 升至 `0.3.0-alpha.1`（cordis `~4.2.0-alpha.4`、schemastery
  `3.20.0-alpha.4`），`minimumReleaseAgeExclude` 同步；类型与关键 API（scope/system-prompt/
  tools/skill 等）在 0.3.0-alpha.1 下 typecheck 与真机验收均通过。
- **验收脚本**：preflight 宿主断言放宽为 0.2.x / 0.3.x；manifest 测试的 engines 覆盖检查改为
  与宿主 `evaluatePluginCompatibility` 同口径的 `semver.satisfies(includePrerelease)`（新增
  测试依赖 `semver`）；修复 prompt-crud 覆盖夹具 `state.promptId` 导致 plan-crud 全量运行
  误报的顺序依赖（单跑不受影响）。
- **文档**：README / docs 四处版本范围与回归记录同步。
- **验证**：真机全量 `node scripts/acceptance/run.mjs --fresh` → **PASS 43 / FAIL 0 / SKIP 2**。

### 修复：预览提示词包含草稿里打开的项目 MCP 段

- **问题**：会话面板勾上项目 MCP 的「启动并连接」但没保存时，预览提示词看不到该 server 的
  `mcp:<server>` 段——它的 instructions 要连上 server 才有，只能先保存再确认，顺序反了。
- **预览临时连接**：`preview.prompt` 新增 `projectMcp`（草稿里打开的 server 名）。草稿预览时 Host
  在以本会话为父的派生作用域里临时挂载它们（段参与装配，工具不进本会话），装配结束立即断开、
  不写任何层；预览弹窗说明「为展示 MCP 段，预览临时连接了……（装配结束已断开，不写配置）」，
  连接失败也写进说明，不阻断预览。
- **草稿关闭的项**：已挂载但草稿取消勾选的 server 不真的断开，只从预览结果里排除
  `mcp:<server>` / `:tools` 段（共享资源段同步去掉），并说明「保存后会断开」。
- **验证**：`pnpm typecheck`、`pnpm test`（383 项）、`pnpm build`、`pnpm test:client`；
  真机 `--only project-mcp` PASS 13 / FAIL 0 / SKIP 0（新增预览断言：临时连接后出现非空
  `mcp:minimal` 段、会话层不变、真实连接不建立；草稿关掉时排除该段）。

### 修复：项目 MCP 的开关不再即时固化，统一为「保存到本会话」后生效

- **问题**：会话面板里勾选/取消项目 MCP 的开关（继承会话的「连接」、显式方案会话的「启动并连接」）
  会立即写会话层——显式方案会话还会把面板里尚未保存的能力方案一并写入——并马上启动项目命令。
  用户没点「保存到本会话」配置就变了，与面板里其它配置「保存前只是草稿」的约定不一致。
- **开关改为草稿**：勾选只改面板草稿，不写会话层、不启动/断开任何 server；点「保存到本会话」后
  随 `session.set` 的 `overrides.projectMcp` 一次写入，Host 按已保存状态对账挂载/卸载。
  切换能力方案时同样丢弃未保存的开关，并按目标方案重算基线。
- **移除即时写层的 op**：`mcp.discovery.connect` / `mcp.discovery.disconnect` 已删除（含
  `pinPlanForProjectMcp`）；项目 MCP 的启动/连接状态只有 `session.set` 能写。新增
  `mcp.discovery.retry`：只对「已保存状态要求连接、但上次挂载失败」的 server 重新对账，不改配置。
- **冻结不变**：会话发出第一条消息后 `session.set` / `session.reset` / `mcp.discovery.retry` 返回 `locked`。
- **对账串行**：同一会话的对账任务改为串行执行，不再「进行中就丢弃」，保存后的状态一定落地。
- **验证**：`pnpm typecheck`、`pnpm test`（380 项）、`pnpm build`、`pnpm test:client`（locale 546 键）通过；
  真机 `node scripts/acceptance/run.mjs --only project-mcp --cleanup`（含 `project-mcp-freeze` 与安装/启动链）
  PASS 13 / FAIL 0 / SKIP 0。

### 变更：项目 MCP 收敛为「启动 + 连接」两个状态

- **工作区层两个状态**：项目 `.mcp.json` 的可用 server 分别有「启动」和「连接」：
  - 启动只登记配置、不执行命令；继承会话的启动状态只读继承。
  - 连接是继承会话的默认连接；启动未勾时禁用。两者写入本层
    `overrides.projectMcp = { root, fileHash, started, connected }`，保存本层后生效。
- **继承会话只操作连接**：工作区已启动但未连接时，新会话默认待命、可手动连接；工作区未启动
  时不能连接。连接/断开只写本会话覆盖，不反向修改工作区。
- **显式方案会话**：不继承工作区，项目 MCP 用一个「启动 + 连接」合并开关；打开即启动并连接，
  关闭即停止并断开（开关在上一节改为保存后生效）。
- **删除信任/自动连接概念**：删除 `settings.projectMcp.trusted`、`mcp.discovery.trust` /
  `untrust` / `forget`、`autoConnect()` 与全部相关文案。旧 `settings.json` 的 `trusted` 字段
  读取时忽略；管理页只保留发现开关。项目 MCP 设置不再有第二个持久层。
- **冻结**：冻结时把解析后的启动/连接状态写回会话层；重新接管按它恢复，不跟随工作区后续变化。
  冻结会话的连接状态变更（`session.set` / `mcp.discovery.retry`）返回 `locked`。
- **安全**：`root + fileHash` 绑定项目文件；内容变化后状态整体失效，需要重新启动。启动不执行
  命令，连接时才挂 `McpClient` 并执行项目命令；OAuth 与凭据展开仍归官方连接器。
- **UI**：工作区层每个 server 两个勾选，连接依赖启动；继承会话显示只读启动 + 本会话连接；
  显式方案会话一个「启动并连接」开关；文件变化提示需要重新启动。删除「信任/未信任/自动连接」
  按钮与状态；项目 MCP 状态与宿主 MCP 名单分离。
- **修复**：项目 MCP 不再与宿主 MCP 共用 `overrides.mcp` 名单，能力方案/工作区覆盖不会误关
  项目 server；项目工具连接后不再被方案名单二次过滤。
- **文档**：`docs/design.md`（§4.1.1、§4.3、§5、§6）、`docs/requirements.md`（FR-13/FR-14）、
  `docs/requirements-session-freeze.md`、`docs/acceptance.md`、`README.md` 同步；验收脚本
  `project-mcp` 改为启动/连接路径。
- **验证**：`pnpm typecheck`；`pnpm test` 356 项全绿；`pnpm test:client` 通过（locale 543 键）；
  真机 `--only project-mcp` PASS 12 / FAIL 0 / SKIP 0；全量 `--with-assembly --cleanup`
  PASS 41 / FAIL 0 / SKIP 0。

### 新增：作用域层结构化配置与层预演

- **作用域层编辑**：工作区层 / 全局层在「作用域」页按「指令 / 技能 / MCP」三块编辑，每块
  「跟随上层 / 本层覆盖」；跟随态仍展示继承后的完整内容与生效来源（只读），切到覆盖时编辑
  起点与刚才一致；恢复跟随等于清空该字段。移除裸 JSON 覆盖项与「临时追加文本」。
- **层预演**：`preview.prompt` 支持无 Agent 的层模式（只含本插件贡献的段并标注口径，未保存层
  返回 `unsaved`）；`preview.instructions` 支持按层 `cwd` 解析。工作区层可分别预览提示词与
  指令，项目链指令、项目级技能与项目 `.mcp.json` 都按该层 cwd 解析。
- **`promptAppend` 收敛**：仅会话层可写；非会话层写入返回 `bad-request`，读取时忽略旧值，
  旧数据不做迁移。
- **方案编辑器**：移除「项目级技能解析目录」输入；项目级来源改在工作区层按 cwd 预览。
- **兼容性**：层数据格式向后兼容；非会话层残留的 `promptAppend` 按非法数据忽略，不阻断加载；
  旧 `projectMcp.trusted` 忽略。

### 收尾：数据版本检测、技能显式 mode、模式切换确认与验收补全

- **数据版本**：新增 `store/schema.ts`，数据目录根写入 `state.json`（`{ schemaVersion: 1, updatedAt }`）。启动时检测：版本小于当前→日志明确提示「数据版本过旧，请先迁移或清空」；大于当前→提示升级插件；标记损坏→明确告警；没有标记时扫描旧结构（`presets/`、方案缺 `pluginTools`、档案缺 `placement`、层含 `presetId`），发现旧结构只告警、不自动迁移，当前格式数据照常读取。全新目录或 0.2.3 升级前的当前格式数据会补写版本标记。
- **技能显式 mode**：`skills` 与 `mcp`/`pluginTools` 对齐，新增 `mode: 'all' | 'only'`。`all` 时名单恒空、新技能默认启用；`only` 时 `enabled` 为启用名单，空名单=全部停用；`disabled` 恒优先。旧数据没有 `mode` 时按「`enabled` 非空=白名单」读取归一，不写回磁盘。存储校验、三层合并、运行时判定、会话快照、面板草稿与能力方案编辑器同步更新；旧 Host 缺字段时客户端同样兜底。
- **模式切换二次确认**：会话面板与能力方案编辑器的技能、真实 MCP、插件工具组从「全部启用」切到「仅启用勾选」时弹确认；名单为空时文案明确「保存后全部停用」。取消不改变草稿，冻结会话保持只读。
- **全局排除优先级**：MCP 页、插件工具页与会话面板文案标明 `settings.json` 的 `disabledPluginToolSources` 优先于方案/会话配置，被排除的组只在「插件工具」页恢复；`pluginTools` 不提供 `knownTools` 的差异写入 `docs/design.md`（插件工具由已安装插件静态决定，组级排除已覆盖先审后放）。
- **历史文档**：`docs/alignment-plan.md` 头部标注为历史规划记录，说明旧选择模型已被 `mcp` + `pluginTools` + 显式 `mode` 取代；`docs/design.md`、`docs/requirements.md`、README 同步新模型与数据版本说明。
- **验收脚本**：`mcp-all-off` 标题改为「显式 only + 空名单」；新增真机检查 `plugin-tools`（来源表形状、全局排除、会话级组启停、「当前会话未提供」数据前提）与 `data-schema`（旧数据目录启动日志提示、当前格式数据仍可读、旧结构方案不被当作有效方案）。
- **验证**：`pnpm typecheck`、`pnpm test`（322 项）、`pnpm build` 通过；隔离 profile 的真机验收 `node scripts/acceptance/run.mjs --profile pscope-verify --fresh --with-assembly --cleanup` → **PASS 40 / FAIL 0 / SKIP 0**。

### 重构（破坏性）：MCP 选择拆成「真实 server」与「插件工具组」两个子域，各自带显式 mode

- **问题**：旧版 `mcp.servers` 一个字段同时装真实 MCP server 与插件工具伪 server `plugin:*`。勾选集合用「非空=白名单」隐式表达，导致：为插件工具保存一次白名单就会隐性排除所有真实 server；新接入的真实 server（例如项目里的 `laravel-boost`）只要不在旧白名单里就被判「本会话已禁用」，与会话能力面板里根本看不到它对不上。`tools.guard` 还把「未接入」和「已禁用」混成一句误导性报错。
- **数据模型**：`mcp` 与新增的 `pluginTools` 各自拥有 `mode: 'all' | 'only'`、名单、`disabled` 与 `disabledTools`（`mcp` 另保留 `knownTools`）。`all` 模式名单恒为空、新项默认启用；`only` 模式只启用名单内条目，空名单=全部停用；`disabled` 在各自域内恒优先。插件工具组配置里存组名（不再带 `plugin:` 前缀），面板仍以伪 server 名展示。
- **运行时**：`isMcpServerEnabled` 按 mode 判定；新增 `isPluginGroupEnabled` / `isPluginToolEnabled`；`catalog.mcp` 的插件条目按 `pluginTools` 判定，真实 server 按 `mcp` 判定；`tools.restrict` 的 deny 名单与 `tools.guard` 的文案保持不变，但「未接入」的 server 不再被 guard 拦截，交给宿主报 `unavailable`。
- **客户端**：能力方案编辑器与会话面板各加两个模式选择（真实 MCP / 插件工具组）；草稿的 dirty 拆成 `mcp` 与 `pluginTools`；保存按模式生成名单（`all` 下取消勾选写 `disabled`，`only` 下写名单）。
- **兼容性**：**破坏性变更，不提供迁移**。旧版 `plans/*.json` 与 `layers/*.json` 缺少 `mode`/`pluginTools`，会被存储校验拒绝（方案列表跳过并告警、按 id 读取报不存在）。升级前请清空 `$DSH_HOME/prompt-scope/plans/`、`layers/`（或从旧版导出后重建）——旧数据里「真实 server 被插件白名单隐性关闭」的意图本来就无法可靠还原，不再为此写兼容代码。
- **文档**：`docs/design.md` 与 `docs/requirements.md` 同步新模型与语义；`docs/alignment-plan.md` 保留为历史记录。
- **验证**：`pnpm typecheck`、`pnpm test`（306 项）、`pnpm test:client`、`pnpm build` 通过；隔离 profile 的真机验收 `node scripts/acceptance/run.mjs --profile pscope-verify --fresh --cleanup` 37 项 PASS / 0 FAIL（含 MCP 全关、能力方案 CRUD、真实装配与会话 API）。

### 文档：同步 docs 目录的插件工具与 MCP 说明

- **背景**：前两次提交（插件工具页签、插件工具按插件归并成卡）只更新了 README 与 CHANGELOG，docs 目录没有跟上，需求书与设计文档里查不到插件工具这条链路。
- **design.md**：数据模型补 `settings.json` 的 `disabledPluginToolSources`；存储布局补插件工具页的写入字段；客户端章节补「插件工具」页（归属推导三层、工具小组与伪 server `plugin:<组名>`、全局排除与 DSH 内建确认、目录取全集「全局 + 所有预设 + 存活 Agent」、会话视图按父 scope ∪ agent scope ∪ PTC 绑定过滤）；Host 过滤章节补插件工具与 MCP 共用同一条 deny 通道；代码结构表补 `plugin-tools.ts`、`plugin-inventory.ts`、`tool-view.ts`、`plugin-groups.ts`。
- **requirements.md**：范围补「插件工具管理」，新增 FR-12（范围、归属、分组、排除、目录范围、验收），验收标准补第 16 条，交付物页面清单补「插件工具」；MCP 的接入方改为来源中立（任意插件 / 官方连接器 / 将来的本插件自身接入）。
- **alignment-plan.md**：§2.4 说明 MCP 接入方不止一种、插件不假定来源；§3.3 的 OAuth 与 storage 归属改为来源中立；新增 §3.4「插件工具」。
- **acceptance.md**：检查项表补 `plugin-tools`（标注真机脚本待补，当前只有单测覆盖），验收映射补第 16 条，导航页面数由七个改为八个。
- **requirements-session-freeze.md**：冻结后禁止的操作表补「启停插件工具组」。

### 改动：MCP 页与插件工具页不再互相解释，界面不点名具体插件

- **MCP 页**：说明只讲本页的事——只读展示宿主当前可见的 MCP server 与工具，是否在本会话启用去会话面板勾选。删掉「插件自有工具在「插件工具」页签单独管理」这类跨页解释，也删掉页尾那句重复的迁移提示；同时去掉点名具体接入方的表述：接入方可能是任意插件、官方连接器，也可能是将来的本插件自身接入，页面不假定其中任何一种。
- **插件工具页**：说明改为讲本页自身的结构（一个插件一张卡、卡内按工具小组展开、勾选可整插件或整组排除），不再举别的插件的工具名做例子，也不再解释它与 MCP 页的关系。
- **会话面板**：插件工具区的说明去掉「不是 MCP server」与「可在设置页「插件工具」恢复」的跨页引用，恢复入口改为「可在全局设置里恢复」。
- **验证**：`pnpm typecheck`、`node --test`（302 项）、`pnpm test:client` 通过。

### 修复：会话面板看不到按 Agent 注册的工具与 PTC 模式下的工具

- **问题**：会话面板的「当前会话未提供」有两类误报。
  - Team 任务板（`team_task_*`）与联网工具（`web_search` / `web_fetch`）由插件用 `AgentToolRegistry.set(agent, …)` 按 Agent 注册，只在 agent 自身 scope 的视图里可见；面板原先只读父 scope 视图，于是开了 Team 模式、联网凭据就绪的会话里它们仍被标成未提供并置灰。
  - PTC 根注册表只把 `run_code` 作为条目暴露给模型，其余工具绑定在程序里（`PtcToolRegistry.bindings(scope)`），`ctx.tools.getAll()` 看不到，面板在 PTC 模式下只能勾选 `run_code`。
- **改动**：新增 `runtime/tool-view.ts`，会话视图改为「父 scope ∪ agent scope」，两者都补上 PTC 根的程序绑定；管理页与能力方案的全集同样受益。刷新 deny 名单仍只看父 scope 视图（避免读到本插件自己的 restrict），并跳过宿主保留的 `run_code`——`tools.restrict()` 拒绝这个名字，由 `guard` 兜底。`catalog.mcp` 额外返回 `ptc`，会话面板在 MCP 区与插件工具区提示「本会话使用 PTC 模式：模型只能直接调用 run_code，其余工具都在程序里通过 SDK 调用」。
- **依赖**：`selectRoot` 是宿主 `ToolsService` 未公开的只读方法（已在本仓库锁定的 0.2.3-alpha.4 上核实）；拿不到它、或根注册表没有 `bindings()` 时退回旧行为（只列条目），不会报错。
- **验证**：`pnpm typecheck` 与 `node --test`（302 项）通过；隔离实例里用界面开关打开 Team 模式、切换到 PTC 预设后复验——Team 工具与 PTC 程序绑定都进入会话视图并可勾选，PTC 预设本身不提供的 `cordis_inspect` / `workflow` 仍正确标为未提供。

### 重构：能力方案与会话面板的插件工具按插件归并成卡，并修复插件级勾选

- **来源表改为全集**：`catalog.plugin-tools` 始终按「全局 + 所有 DSH 预设 + 存活 Agent」枚举工具（`SessionRuntime.allToolDefinitions()`：逐个预设冷读 scope 后释放，30 秒缓存）。只按全局注册表建表时，`bash` / `apply_patch` 这类注册在 Agent 预设层的核心工具归属不到插件。原先为会话视图准备的 `sessionId` 分支没有调用方，已删除。
- **一个插件一张卡**：能力方案与会话面板不再把每个伪 server `plugin:<组名>` 各画一张 MCP 卡，而是按来源表归并（`client/plugin-groups.ts`）：卡头是插件级三态复选框（包名 + 来源徽章 + 组数 / 工具数），卡内每个工具小组一行（组勾选 + 「N个」浮层看工具清单）。插件工具按组启停，不支持单独勾选某个工具；来源表取不到或查不到的小组退回一组一卡，版式与 MCP server 卡一致。
- **修复：能力方案里插件级复选框选不上**：组头原先只统计「当前视图里有」的小组，而能力方案页的 `catalog.mcp` 是全局视图——只在预设层注册的核心工具不在其中，于是这些插件的组头被判为「没有可勾选小组」而禁用，卡内小组却按草稿默认值显示为勾选。现在只有会话面板按视图过滤（`pluginHeadState` 的 `dimMissing`），方案页来源表里的小组全部可勾选。
- **DSH 内建停用确认**：会话面板与能力方案里停用 DSH 内建插件或其小组前先弹确认框说明后果（与「插件工具」页的排除确认同一套提示），插件级与组级都确认。
- **「当前会话未提供」**：会话面板把本会话拿不到的小组置灰只读并标注。它们由宿主按条件注册（Team 模式、PTC 根注册表、联网凭据等），不是本插件的缺陷；标注文案与悬浮说明已按此改写。
- **细节**：插件工具页的安装目录过长时省略，版本 / 组数 / 工具数徽章留在同一行（完整路径在 title 里）；窄抽屉里过长的计数在自身宽度内换行，不再溢出标题。
- **验证**：`pnpm typecheck` 与 `node --test`（297 项）通过；另在独立预览实例里实测能力方案与会话抽屉的插件级 / 组级勾选、DSH 内建确认弹窗与「当前会话未提供」标注（`.preview/verify-plugin-tools.mjs`，属本地开发产物）。

### 新增：插件工具可在本插件内纳管与会话级启停

- **问题**：其它插件注册的宿主工具（例如 dsh-mcp-connector 的 `mcp_connector_tool_search`）名字没有 `mcp__` 前缀，既不在技能目录里，也不进 MCP 目录，因此「技能来源」与「当前会话能力」都看不到、也无法开关。
- **改动**：新增独立「插件工具」页签（排在 MCP 下方，不与 MCP 列表混排）。**一个插件一张卡，卡内再按工具小组展开**，不会出现同一个插件名重复多张卡。页签自动列出所有非 `mcp__` 的宿主工具并还原来源：先查 DSH 自带的 `docs/tool-catalog.md`（工具名 → 提供包，覆盖 `list_mcp_resources`、`read`、`bash` 等核心工具），再按 profile 的 `dsh.profile.bundles`（兼容 pnpm `.pnpm` 布局）与 DSH 安装目录（`@deepseek-ai/dsh/node_modules/@deepseek-ai/*`，通过 `argv[1]` 与 `execPath` 双路定位）做包名规范化匹配，最后只在工具包内做独立词匹配兜底。卡片展示包名、版本、安装目录、包描述与工具清单；DSH 内建标「DSH 内建」，没有静态包的标「运行时注册」并说明原因（通常按 MCP server 动态注册）。勾选「排除该插件」会排除其下所有小组，也可只排除某个小组。排除名单持久化在 `settings.json` 的 `disabledPluginToolSources`（旧文件缺失按空列表读取）。
- **生效**：全局排除优先于会话配置；未排除的来源仍以伪 server `plugin:<组名>` 出现在会话面板与能力方案，可按会话继续启停。会话级/方案级停用同时进入 agent scope 的 `tools.restrict({ deny })` 与调用期 `guard`；排除名单在工具调用热路径上缓存，保存设置后失效。真实 MCP server 的 `mcp__` 工具判定与既有输出保持不变。
- **注意**：宿主不提供「工具由哪个插件注册」的元数据，归属是启发式匹配；因此界面同时给出包名、安装目录与工具清单，避免用户只看到一个缩写。

### 改动：重做插件图标，管理页品牌标记改用同一图形

- **插件列表 / 详情页图标**：旧 `icon.svg` 是 24×24 的「文档 + 三行文本 + 圆点」并自带外框，
  轮廓与 DSH 的「技能」图标接近，在插件卡片里难以区分；新图标按宿主 artwork 规范改为
  36×36、无背景框的「三条滑杆」——三条轨道对应系统提示词 / 技能 / MCP 三类输入，滑块位置
  表示该会话的开关与取舍，青色滑块表示本会话单独指定的那一项，主体约 21 单位，浅蓝渐变描边，
  深浅主题下都可读。弃用中间两版「取景框 + 文本 / 气泡」：18px 下元素过多、读成扫描或聊天。
- **管理页标题图标**：左栏品牌区原先用的是插件内部的星形 `skill` 图标，与「技能来源」页签
  图标重复；现在改为与插件列表同几何的彩色 artwork（`client/index.tsx` 的 `PluginMark`），
  品牌底从蓝紫渐变块改为中性白色卡片 tile，位置和尺寸不变。星形仍只用于技能来源语义。
- **侧栏入口图标**：宿主侧栏的「提示词与能力作用域」入口原先画的是「三横线 + 三圆点」，
  也换成同构的 16×16 单色线条版（`client/index.tsx` 的 `PanelIcon`）：按 16px 网格单独绘制、
  线宽 1.3（不缩放彩色版），颜色继续跟随宿主 `currentColor` 与选中态。
- 图标几何在 `icon.svg` 与内联 artwork 两处保持一致；样式调整在 `client/styles.ts` 的
  `.dps-brandMark`。

### 重构：管理界面重设计（配色 / 布局 / 交互）

- **导航与布局**：管理页从「顶部概览条 + 7 个平铺页签 + 灰色介绍横条」改为「左侧分组导航（内容 / 分发 / 维护）+ 右侧页头 + 内容区」；侧栏底部常驻配置层 / 已接管 / 待清理三项指标与数据目录（路径可复制），页头只在加载后显示当前页标题、说明与磁盘状态（可写 / 只读），刷新收进页头右侧。窄屏（≤980px）自动折叠为顶部横向导航与单行指标。导航支持方向键 / Home / End 切换页签，页头在长列表滚动时吸顶。
- **配色与层级**：颜色统一经 DSH 主题 token（`--dsw-alias-*`，旧版 `--dsh-color-*` 回退），深浅主题自适应；页面画布、白色卡片、内嵌浅底与品牌蓝紫（#4d6bfe → #7c5cff 渐变）四层明确分开。去掉旧版「灰底 + 12px 灰字」的堆叠：正文与元信息改用更深的 `label-primary/secondary`，说明文字收进可折叠的「读取规则」；状态一律用语义徽章（成功 / 提醒 / 危险 / 品牌）表达，主操作使用品牌渐变按钮，空状态带图标与主行动按钮。分段控件（人设三段三选一、作用域分层切换）的选中态改为径向水晶玻璃：中心深蓝、边缘青白光带、顶部高光并带一丝绿意，文字反白，计数徽标用白底蓝字；主操作按钮与读取顺序 / rank 等品牌徽章维持原有品牌渐变与浅蓝底蓝字；未定制卡片只弱化标题与边框、不再整卡降透明度，选中项与按钮在深浅主题下都清晰可辨。
- **组件与页面**：重写 `client/styles.ts` 样式体系（卡片标题 + 副标题、工具栏 + 圆形搜索框、列表行左侧类型色条与图标操作、胶囊式分段控件、分格概览指标、统一按钮 / 表单 / 徽章 / 空状态 / Toast / 弹窗与抽屉头部）；人设档案与能力方案使用统一的搜索 + 计数 + 主操作工具栏，列表改为卡片行并把编辑、预览、复制、导出、删除收敛为「编辑按钮 + 图标操作」；作用域行隐藏内部 key（改放 title），保留 cwd / 方案 / 更新时间等可读信息；指令来源与技能来源的来源卡片统一为「序号/rank 徽章 + 名称 + 状态 + 存在性 + 真实路径 + 备注」；MCP 页工具清单改为标签；回收站列表补齐类型徽章与恢复/永久删除操作。
- **会话抽屉**：头部加入图标与副标题，生效配置摘要改为分格信息卡（人设档案 / 模式 / 来源方案 / 生效状态），各分区标题加图标，底部保存栏固定主按钮位置。
- **展开交互不再抖动**：附加信息（指令文件的「合并 N 份」、抽屉底部「作用域层」表格、来源页「读取规则」与「该来源的技能」）不再用原生 `<details>` 把下方内容整体顶开，改为锚定触发按钮的**悬浮面板**——不改变文档流高度，点击外部 / Esc / 滚动到锚点外自动收起，内容超长时在面板内部滚动；提示词/指令预览弹窗改为固定高度 + 正文内部滚动，展开段落不再改变弹窗尺寸。同时移除内容区入场动画：它的 `transform` 会为 fixed 遮罩创建包含块与堆叠上下文，导致弹窗被吸顶页头压住。
- **无障碍与动效**：交互元素补 `:focus-visible` 焦点环、图标按钮 `aria-label`、Toast `aria-live`、抽屉 / 弹窗 `overscroll-behavior: contain`；浮层与 Toast 只动 `opacity/transform`，并遵循 `prefers-reduced-motion`。
- 预览验证：新增独立 profile（`dps-ui`）与 `.preview/capture.mjs`，对浅色 / 深色 / 窄屏 / 表单 / 会话抽屉做真实宿主截图回归（脚本与截图属本地开发产物，已加入 `.gitignore`）。

### 修复：预览弹窗在宿主容器内被裁剪、看不到内容

- **问题**：弹窗之前是渲染在管理页内容区内部的 `position: fixed` div 遮罩。宿主（或页面自身）只要在祖先上产生 transform / 裁剪 / 层叠上下文，fixed 就会被锚定到该祖先，弹窗被限制在内容区的一条带里、被裁掉大半——预览弹窗最明显，表现为"点了预览却看不到"。
- **改动**：弹窗外壳改用原生 `<dialog>` + `showModal()`，进入浏览器 top layer，不受祖先 transform / overflow / z-index 影响；遮罩改用 `::backdrop`，Esc 由 dialog 的 cancel 事件关闭，点击遮罩关闭；预览与二次确认共用该组件。预览弹窗仍保持固定高度 + 正文内部滚动（展开段落不改变外框）。
- 验证：在独立实例上给 `.dps-management` 人为加 `transform: translateZ(0)` 后截图，弹窗仍全屏居中、完整显示；Esc 关闭与删除确认弹窗均正常。

### 修复：来源表外的技能来源不再显示 `9007199254740991` 这种哨兵 rank

- **问题**：来源页对来源表里查不到的标签（例如其它插件注册的 `example-plugin`）会显示 `rank 9007199254740991`。
  该数字只是排序用的 `Number.MAX_SAFE_INTEGER`（2^53−1），不是真实优先级；宿主 `SkillSummary` 也不携带 rank，
  本插件的来源表无法穷举第三方插件注册的标签。
- **改动**：这类来源的 rank 改显示「rank 未知（由其他插件注册）」，排序仍排在已知来源之后；
  `client/skill-groups.ts` 提取 `UNKNOWN_SOURCE_RANK` 常量，排序与展示共用一处，不再把哨兵值当数字渲染。
  「技能来源」页签卡片与能力方案/会话面板的技能分组头（`client/components/SkillGroups.tsx`）同一口径：
  原先分组头对未知来源直接不显示 rank，现在同样标出「rank 未知（由其他插件注册）」；空来源仍不标注。

### 补齐：追加指令目录真正注入提示词，指令文件按序号分组并去重

- **问题**：「追加指令目录」（`extraAgentsRoots`）此前只把文件列进会话抽屉的 `AGENTS.md` 分区，
  插件从未读取内容、宿主也不读这些位置——保存了目录，模型侧什么都不会多；对它们的「取消勾选」也
  命中不了任何消息段。另外 `~/.dsh/AGENTS.md` 常见是指向 `~/.agents/AGENTS.md` 的软链或内容相同的
  副本，面板会重复列出、注入也会重复下发。
- **注入**：`agent/pre-step` 里把追加目录的 `AGENTS.md` / `CLAUDE.md` 拼成一条
  `<system-reminder>` 包裹的 durable user 消息，形态与宿主注入 `~/.dsh/AGENTS.md` 完全一致
  （段首 `Instructions from: <绝对路径>`），紧跟在宿主那条指令消息之后。只在首次或内容/文件集合
  变化时发送：变更 `Updated instructions from:`、删除或会话级禁用 `Instructions removed:`；
  单文件上限 1 MiB、整帧 65536 字节。会话历史读不到时退化为「每个会话注入一次」。
- **去重**：按真实路径（`realpathSync`，跟随软链）+ trim 后的内容判重，靠前者赢、同一份只发一次；
  宿主只在自己组内去重，这里按整条链（宿主文件 + 追加目录）去重。禁用的文件不参与「谁赢」判定。
- **会话面板分组**：`AGENTS.md` 分区改为按读取序号分组（1 `$DSH_HOME`、2 `$DSH_AGENTS_HOME`、
  3 项目链、5 本插件追加），组头三态复选框可整组启停，与技能按 `rank` 分组同一套版式。
- **合并组联动**：同真实路径/同内容的文件在面板里勾选联动（勾任意一份=整组启用），
  且只在**实际下发的那一档**显示一条（首领所在的分组；否则同一内容会在「读取顺序 1」「读取顺序 2」
  各占一行）。原先取「读取序号最大」的那一档，面板里留下的反而是**不下发**的那份，分组标题
  （`user-agents`）与「实际下发」（`user-dsh`）对不上；现在勾选框与分组标题都落在真正下发的那份上。
  每行带「合并 N 份」小按钮，点开列出「实际下发」的那一份与组内其它路径，并逐条标明「不单独下发」
  ——不改变 DSH 的去重事实（一份软链、一份副本都只发一次），只让用户看得懂为什么只有一份。切换
  能力方案重建草稿时按首领状态归一化，避免旧的「只禁用了组内某一份」留下不一致的勾选。
  `AgentsFileItem` 的 `duplicateOf` 换成 `mergeLeader` + `mergedWith`（组内互相可见）。
- 源码位置（预览）：`runtime/session-runtime.ts`（`previewInstructions`）、
  `runtime/instruction-injection.ts`（`previewInstructionMessages`）、`runtime/ops.ts`
  （`preview.instructions`）、`client/components/InstructionPreview.tsx`、
  `client/components/SessionPanel.tsx`。
- **独立的「预览指令」**：会话面板底栏新增「预览指令」按钮（`预览提示词` 右侧）+ 新 op
  `preview.instructions`。与「预览提示词」同一口径——**按当前配置推算**，不用先发一轮请求：
  宿主读取的文件（用户级 + 项目链）一条消息、本插件追加目录一条消息，各给出
  `<system-reminder>` 原文、文件清单与字数/token；面板里未保存的勾选（`disabled` 入参）也参与。
  每条指令消息行尾有「展开/收起」按钮（默认展开第一条），标题右侧可一键「全部展开/全部收起」——
  原文默认收起，不再一屏铺满；展开后的原文可视高度从 200px 提到 400px，长行不必频繁滚动。
  「预览提示词」与「预览指令」共用 `dps-modalPreview` 宽度（`min(800px, 100%)`），两个弹窗
  尺寸一致，也不至于在笔记本上压住右侧抽屉。另外「预览提示词」的段落清单（几十行）与底部逐段
  文本也统一成「h4 标题 + 右侧展开/收起」，默认收起，渲染全文直接露出。
  提示词预览回归**只含 system 段**——DSH 里 system prompt 与 `agent-instructions` 的 user 消息
  是两个独立对象（会话 JSONL 里也是两条事件），混在一张表里看不出边界；`ignoreAgentsMd`
  保留为兼容字段、不再生效。
- **验证**：真机探针（`scripts/acceptance/verify-agents-md.mjs`）实测 `extraInjected=true`、
  禁用后摘除、同内容副本只出现 1 次；单测新增注入/去重/分组用例；`tsc --noEmit`、`tsdown`、
  `node --test test/**/*.test.mjs`（272 项）、`scripts/verify-client.mjs` 全绿。
- 源码位置：`runtime/instruction-injection.ts`、`runtime/session-runtime.ts`（`agentsFileItems` /
  `injectExtraInstructions`）、`runtime/inspect.ts`、`runtime/ops.ts`、`client/instruction-groups.ts`、
  `client/components/SessionPanel.tsx`、`client/types.ts`、`src/config.ts`。

### 变更：指令文件目录独立成「指令来源」页签

- **问题**：「技能来源」页塞了两件事——技能发现范围与指令文件目录（`agentsRoots`）。两者除了都写
  `settings.json` 外没有关系：一个决定模型能看到哪些技能，一个决定往提示词里补哪些 `AGENTS.md`。
  混在一页时，找指令目录要滚过整张来源表，页签名字也解释不了这块内容。
- **规则**：指令文件目录独立成页，排在「技能来源」左侧（页签顺序：提示词库 / 能力方案 / 作用域 /
  指令来源 / 技能来源 / MCP / 回收站）。追加目录要求绝对路径、目录必须存在、读顶层
  `AGENTS.md` / `CLAUDE.md` 不递归；部署配置 `extraAgentsRoots` 提供的项标为只读、不可删除。
- **新增指令来源表**：上半页按宿主的读取顺序列出 DSH 到底从哪儿读指令文件，字段与技能来源同构
  （符号写法、当前环境真实路径、是否存在、说明），但**没有排除勾选**——宿主照读，本插件只能按
  文件做会话级减法。顺序与候选名取自 `@deepseek-ai/dsh-agent-instructions`：`user-dsh`
  (`$DSH_HOME/AGENTS.md`) → `user-agents` (`~/.agents/AGENTS.md`) → `project`
  (仓库根到 cwd 每层的 `AGENTS.md` / `CLAUDE.md`，随后 `.local` 覆盖层) →
  `session-nested` (会话内 fs 工具触达的子目录动态补读) → `plugin-extra` (本插件补充目录)。
- **编号用词**：这里是**读取序号** 1、2、3…，与另外两套编号无关——技能来源用 skill 注册表的
  `rank`（100 起、数值小者胜出），system prompt 段用 `order`（「顺序值」0 / 3050 / 10200）。
  宿主 `agent-instructions` 两者都没有。初版曾写 100/110/200/…，与技能 rank 撞值、又与「顺序」
  一词重合，容易读成 rank 或顺序值；现改为纯序号，字段名也从 `rank` 改为 `step`（不是 `order`），
  页面标签用「读取顺序 N」。回归约束写在 `test/instruction-roots.test.mjs`（序号必须是 1..10 的小整数）
  与 `docs/alignment-plan.md` §2.2。
- **一致性**：两页共用同一个「追加路径列表」区块（从 `SkillSources` 抽到 `components/PathList.tsx`），
  共用组件的文案从 `sources.*` 迁到通用键 `path.*`（`add` / `remove` / `invalid` / `duplicate` /
  `deploymentReadonly`），不再让组件借用某一页的命名空间；指令相关文案归到 `agents.*`（`tab.agents` /
  `hint` / `sourcesTitle` / `sourcesHint` / `step` / `fromDsh` / `fromPlugin` / `realPath` / `exists` /
  `missing` / `unresolved` / `files` / `sessionHint` / `title` / `titleHint` / `placeholder` / `empty` /
  `saved`），删除原 `sources.agents*`。两页的加载/错误/只读提示/保存按钮/`toast` 与来源卡片
  （`dps-card` + `dps-rowWrap` + `dps-sourceCardActive` 高亮）、分区头（`dps-panelSection` + `dps-hint`）
  版式一致。
- **保存语义**：`settings.save` 三个字段都改为「提供才更新」——`disabledSkillSources` 原先缺省即清空，
  拆页后会导致「指令来源」保存时清掉技能来源页的排除项。两个页签现在各提交自己那部分，互不清空。
- **验证**：`tsc --noEmit`、`tsdown`、`node --test test/**/*.test.mjs`（数字见上方注入条目）、
  `scripts/verify-client.mjs`（locale 键一致、五处槽位）全绿。新增单测覆盖「只提交指令目录不清空
  技能根与排除来源」与指令来源表（读取序号、候选名、两条用户级根的路径解析、无固定路径的来源给原因）；
  契约测试改为七页签，并断言「指令来源」排在「技能来源」左侧。
- 源码位置：`runtime/instruction-roots.ts`、`runtime/ops.ts`（`settings.get` 增加
  `instructionSources`）、`client/components/AgentsSources.tsx`、`client/components/PathList.tsx`、
  `client/index.tsx`、`client/locale.ts`、`client/types.ts`、`store/validate.ts`、`store/store.ts`。

### 重构：收敛本轮功能的重复实现（无行为变化）

- **搜索**：提示词库与能力方案各写了一段「关键字 → 摘要」的过滤逻辑，口径靠手抄保持一致。
  抽 `shared.matchesKeyword(keyword, ...fields)`，两页共用同一套大小写与空关键字语义。
- **能力方案保存**：`saveInputOf` 与 `withSkills` 的返回体只有 `mcp` 不同，加字段时要在两处同步
  （`tags` 就是踩到这一点）。抽 `planInputBase()` 返回除 MCP 外的公共字段，`withSkills` 删除；
  原样回写 MCP 的两处字面量抽成 `cloneMcp()`。
- **回收站（store）**：`trashRestore` / `trashDelete` 各自重复「解析 ref → 拒绝只读 → 判定快照存在」，
  锁语义与错误码靠注释约束。抽私有 `trashSnapshotOf()`，两条路径共用同一判定顺序。
- **回收站（界面）**：清空与单条删除各挂一个 `ConfirmDialog` 和一套开关状态，合并为一个
  `ConfirmTarget`（`{ kind: "all" } | { kind: "entry" }`）驱动同一弹窗。
- **文案键**：回收站页的文案此前散在 `prompt.*` 下（`prompt.clearTrash` / `prompt.trashHint` /
  `prompt.restored` / `prompt.trashEmpty` / `prompt.restore` / `prompt.trashedAt`），与本页新增的
  `trash.*` 混用。统一迁到 `trash.*`（`hint` / `empty` / `restore` / `restored` / `trashedAt` /
  `clear` / `clearConfirm`），并把 `prompt.loadFailed` 归位到提示词段；两页重复的搜索占位符合并为
  `search.placeholder`。
- **验证**：`tsc --noEmit`、`tsdown`、237 项单测全绿；隔离真机验收 `prompt-crud` / `plan-crud` PASS。
  文案键改名后 zh/en 字典 key 集合仍完全一致（契约测试覆盖）。

### 变更：作用域页去掉重复的优先级说明，改为分组标题 + 一句话说明

- **问题**：页签介绍已经写了「合并优先级为 会话 > 工作区 > 全局」，工具栏又重复一行
  `合并优先级：session > workspace > global`——同一页说两遍，而且第二次用的是英文层级名。
- **规则**：删掉工具栏那行与 `scope.priority` 文案键，合并优先级只在页签介绍里出现一次。
- **版式**：会话/工作区/全局三个分组补上 h3 标题（`{scope}层`）和紧跟的一行说明，
  与「技能来源」「MCP」页签的分区头（`dps-panelSection` + `dps-hint`）保持同一套版式；
  工作区页签的「新增作用域层」按钮移到分组标题右侧。
- **顺带**：会话分组说明去掉「每个被接管的会话都会自动建档」这类背景描述，保留可操作的
  两点：会话开始对话后配置锁定、已删除会话的配置列在下方可清理；
  `scope.planInherited` 的「（已物化）」统一为「（已物化快照）」。
- **回归**：`test/client-contract.test.mjs` 禁止 `scope.priority` 死灰复燃，并要求分组保留 h3 + hint。

### 变更：回收站支持单条永久删除

- **问题**：回收站只有「恢复」与「清空回收站」；只想清掉其中一条时，要么连同其它记录一起清空，
  要么先恢复再删除，绕一圈。
- **规则**：列表每行新增「删除」，弹窗二次确认后永久删除该条快照（不可恢复），其余条目保留。
- **op**：新增 `trash.delete`（入参 `{ ref }`，返回 `{ ref }`）：ref 走与 `trash.restore` 同一套
  `parseTrashRef` 校验（拒绝路径穿越与非法命名），缺失快照返回 `not-found`，`locked` 时拒绝写入。
- **界面**：`TrashView` 的删除按钮为 danger 样式，确认文案带条目展示名（会话层用短 id）；
  清空回收站入口与语义不变。
- 源码位置：`store/store.ts`（`trashDelete`）、`ops/store-ops.ts`（`trash.delete`）、
  `client/api.ts`、`client/components/TrashView.tsx`。

### 变更：能力方案支持标签，列表可按名称/描述/标签搜索

- **问题**：标签只做在提示词库上，能力方案只能靠名称与描述定位；方案一多就找不到。
- **规则**：`Plan` 新增 `tags`（0..10 个，每个 1..32，输入按逗号/空白分隔）。后加字段：
  旧方案文件没有 `tags` 时读取按空列表处理，不迁移、也不判为损坏。
- **界面**：编辑卡新增「标签」输入框；列表项在元信息下方展示标签徽标；顶部搜索框按名称、
  描述、标签做不区分大小写的子串过滤，口径与提示词库一致，计数仍显示总数。
- **op**：`plan.save` 入参新增 `tags`；整份替换语义不变——未提交 `tags` 视为清空。
- 源码位置：`store/types.ts`（`Plan`/`PlanInput`）、`store/validate.ts`（`validatePlanInput`）、
  `store/store.ts`（`savePlan`/`duplicatePlan`/`restorePlan` 保留标签）、`PlanEditor`；
  标签文本解析 `parseTags` / `tagsToText` 由 `PromptLibrary` 提到 `shared.tsx` 共用。

### 变更：全局层改为单例入口，缺省居中「+」创建

- **问题**：全局页签右上角也有「新增作用域层」，表单还允许再选作用域；但全局层按 key `global`
  落盘，实际只能有一份，这个入口只会让人以为能建出第二份。
- **规则**：全局页签不再提供「新增作用域层」。全局层缺省时，页面中间显示一个居中的「+」卡片，
  点开即创建；已存在时列表行提供编辑与清除，清除后回到「+」入口。
- 编辑表单不再提供「作用域」下拉：作用域由入口决定（工作区页签建工作区层、全局「+」建全局层），
  避免「编辑全局」被切成「新建工作区」。
- 工作区页签的「新增作用域层」与清除语义不变；分页条只在超过一页时出现，全局页签不再带
  无意义的分页控件。
- 源码位置：`ScopeManager` 的 `GlobalCreateCard` / `createGlobal`；样式 `.dps-globalCreate*`。

### 修复：会话页签的「+N」孤儿计数在选中态被主色覆盖

- **问题**：`.dps-scopeTabActive .dps-scopeTabCount`（两条类）比 `.dps-scopeTabCountOrphan`
  （一条类）特异性高，切到会话页签时告警色被主色替换，看起来像普通计数。
- **修复**：补一条 `.dps-scopeTabActive .dps-scopeTabCountOrphan`，选中态保持告警色。

### 修复：适配宿主 `dsh-tools` 0.2.3 的工具目录 API 改名（MCP 目录加载失败）

- **问题**：宿主 DSH `0.2.3-alpha.3` 的 `dsh-tools` 在破坏性重构（scoped tool registries）中把
  `ctx.tools.definitions()` 改名为 `ctx.tools.getAll()`。插件仍按旧名调用，运行期抛
  `TypeError: ctx.tools.definitions is not a function`，`catalog.mcp` op 返回 500 `internal`，
  表现为 MCP 页签「加载失败」、会话能力面板「Host 内部错误」；宿主依赖仍是 `0.2.2-rc.3`，
  TypeScript 编译期查不出这个失配。
- **规则**：三处工具目录读取（`mcpCatalog` 全局视图、`mcpToolNames`、`disabledMcpToolNames`）
  改用 `ctx.tools.getAll(scope?)`；peerDependencies / devDependencies 的宿主包统一升到
  `0.2.3-alpha.3`，`engines.dsh` 下界收紧到 `>=0.2.3-alpha.3`。
- **可诊断性**：`loadFailed` 文案补上 `{error}` 占位符——原模板没有占位符，Host 的错误原文被
  静默丢弃，界面只剩裸的「加载失败」；`internal` 类错误在本地文案后附带 Host 原始消息。
- **验收**：验收脚本与探针的宿主 API 调用同步改名；两条过时断言按现行规则校正——会话层只能由
  `session.set` / `session.reset` 维护（作用域面板手工建/清一律拒绝）、三段定制位按需注册
  （未配置提示词时不注册 `prompt-scope:profile` 段）。

### 变更：回收站从「提示词库」页签提升为独立页签

- **问题**：回收站已不只服务提示词库：能力方案与会话配置的软删除记录也会进来，
  但入口折叠在「提示词库」页签底部，管理方案或会话配置的回收站得先绕到提示词库。
- **规则**：管理界面新增第六个「回收站」页签，统一列出、恢复或清空提示词 / 能力方案 /
  会话配置；「提示词库」页签不再内嵌回收站，只保留提示词本身的管理。
- 回收站条目沿用原有文案与恢复/清空语义；会话配置条目显示「会话配置 · 短 id」，
  完整 session key 保留在悬停提示中。

### 新增：已删除会话留下的会话层可识别并清理

- **问题**：会话层按 sessionId 落盘，插件只感知 `agent/created` / `agent/disposed`；会话被外部删除
  （手动删除存档、第三方会话管理器 purge）后层会永久留下。这类层既打不开也清不掉：`layer.clear`
  拒绝 session，`session.reset` 要求在会话面板里操作，而会话已不存在。
- **规则**：`overview` 在返回前对账宿主会话清单（优先 `ctx.sessionQuery.listSessions()`，不可用时
  回退 `$DSH_HOME/sessions` 存档目录），把找不到对应会话的会话层标记为 `orphaned`，并给出
  `reconcile: ok|unknown`。清单不可用时不做判定，宁可漏判不误删。
- **界面**：会话页签把孤儿层收进「已删除的会话（N）」折叠区，标题显示短 id、徽标「会话已删除」，
  支持逐条与批量清理；清理走新增的 `session.prune`，Host 重新对账确认无主后才动手。
- **可恢复**：清理是软删除，层进回收站（新增 `layer` 条目），可从回收站恢复；不受 `frozenAt`
  限制（冻结保护的是活跃会话的提示词缓存），仍受 `locked` 只读模式限制。
- **提示与计数**：概览条显示「已删除会话配置 N 条」并可跳到作用域页签；会话页签把正常计数与
  孤儿数分开显示（`+N`）；清理被跳过时按 `running` / `exists` / `missing` 给出具体提示。
- **跨 Home 防护**：`storageDir` 位于 `$DSH_HOME` 之外时，`sessionQuery` 与存档目录无法证明
  数据只属于当前 Home，对账降级为 `unknown`，不显示、不清理孤儿层。
- 源码位置：`src/runtime/session-presence.ts`；`SessionRuntime.sessionPresence()`；
  `overview` / `session.prune`；`PromptScopeStore.moveLayerToTrash()`；`ScopeManager` 孤儿分组。

### 变更（破坏性）：会话配置在开始对话后冻结

- **问题**：能力方案、技能与 MCP 名单、临时追加文本最终都进入系统提示词。会话进行中改任意一项，
  下一次请求的系统提示词就变了，该会话的全部前缀缓存失效。收益却近乎为零——想换配置应该新建会话，
  而不是让一个已经开始的对话中途换血。
- **规则**：以「用户发出第一条消息」为界（落点为 `agent/pre-step` 首次带非空 `messages`），
  此后该会话配置只读，`session.set` / `session.reset` 一律返回 `locked`。冻结不可逆，
  即使会话结束、插件重启也保持。
- 源码位置：`src/runtime/session-runtime.ts` 的 `freeze()` / `isFrozen()`；
  `src/runtime/ops.ts` 两处拦截；`session.state` 新增 `frozen` 字段。

### 变更（破坏性）：会话层物化为完整快照，冻结后不再实时合并上层

- **问题**：会话层只记 `planId`，是活引用——工作区层或全局层的能力方案一改，
  所有复用它的既有会话立刻跟着变，「一次会话内系统提示词稳定」无法成立。
- **规则（方案 A）**：会话配置在**用户发出第一条消息（冻结）**时定型——把当时实时合并的结果
  **物化为完整配置**写入会话层；此后装配只读快照，不再合并上层。`planId` 降级为溯源信息。
  冻结前每次装配都按三层实时合并（会话层 `planId` 为空时继承工作区/全局方案），因此
  「先打开会话、后配方案、再发消息」不会定型在方案配置之前。
- 任何一次配置变更（`session.set`）都同步重算快照，重算同样走三层实时合并；冻结后不再重算。
- 接管建档时也写一份快照，作为占位与历史迁移的降级依据，未冻结会话装配不读它。
- 源码位置：`ScopeLayer.snapshot` / `derived` / `frozenAt`；`effectiveWith()` 按 `frozenAt`
  决定「实时合并」还是「读快照」；`materialize()` / `refreshSnapshot()` / `freeze()` /
  `snapshotToEffective()`。

### 修复：会话配置在打开时就定型，冻结前新增的方案不生效

- **问题**：接管（打开会话）即物化快照，而装配又无条件读快照：先打开空白会话、再去给工作区/
  全局层配方案、最后发消息，快照仍停在方案配置之前。表现是该会话的系统提示词里有本应停用的
  MCP instructions（例如 `dw`）、技能未按白名单裁剪、提示词档案缺失，而面板却显示「继承自全局：
  某方案」，预览与真实装配一致地错。
- **根因**：① 快照定型时机早于「第一条消息」；② `mergeEffective()` 取方案时遇到 `planId: null`
  就停止，即使冻结时重算也会被会话层的 `null` 挡住上层方案。
- **修复**：合并方案时跳过 `planId: null` 的层、继续向上继承（顺带修复「工作区层未绑定方案时
  继承不到全局方案」）；`effectiveWith()` 未冻结时实时合并、冻结后才读快照；`freeze()` 用当时的
  实时结果重算快照；`withDraftConfig()` 冻结时忽略草稿、直接展示真实装配。
- 已冻结会话不受影响（快照已定型）；修复前就冻结的会话保持原配置，需要新建会话才能拿到新方案。
- 源码位置：`src/runtime/merge.ts` 的方案取值；`src/runtime/session-runtime.ts` 的
  `effectiveWith()` / `freeze()` / `withDraftConfig()`。

### 修复：对话前选择（pending）应用后未刷新派生注册

- **问题**：`attach()` 先 `install()`（内含首次 refresh），再应用 `session.prepare()` 的对话前选择；
  选择绑定的能力方案不会触发刷新，段文本与 MCP 工具限制沿用旧配置算出的结果。
- **修复**：应用选择后立即调用 `binding.refresh()`。

### 修复：子会话不继承父会话的快照，可能与父会话配置不一致

- **问题**：`inheritSessionLayer()` 只复制父层的 `planId` / `overrides`。父会话已冻结、上层方案
  之后又变过时，子会话按当前方案实时合并，拿到与父会话不同的配置。
- **修复**：父层已冻结时连同 `snapshot` 与 `frozenAt` 一起复制，子会话直接使用父会话的定型结果。

### 修复：接管即建档，消除「没有配置文件却被插件覆盖」的矛盾状态

- **问题**：接管只在内存 `bindings` 建通道、不落盘，于是出现「已被接管并按插件规则生成提示词，
  却没有对应配置文件」的会话。界面只能用虚线行 +「未保存配置」徽标补救。
- **规则**：接管成功后立即为会话建档并物化快照，即使未绑定任何能力方案（空配置也是合法配置）。
- 作用域列表数据源因此简化为只有 `layers`；虚线行降级为「建档失败」的兜底。
- 子 Agent 会话不单独建档，只继承父会话快照，避免留下无人管理的僵尸层。
- 源码位置：`ensureSessionLayer()`，在 `attach()` 装配成功后调用。

### 变更（破坏性）：会话层只能由插件建档，不能手工创建

- 「新增作用域层」的作用域下拉移除 `session`，一并移除「已知会话」选择器与「键」输入框；
  会话级配置只在每个对话的能力面板中配置，入口唯一。
- `layer.set` 拒绝 `scope: 'session'`（运行时内部写入走 `allowSession` 放行）；
  `layer.clear` 同样拒绝 session。
- 会话层从「用户手工管理的对象」变为「系统自动生成的产物」。

### 新增：启动时迁移历史会话层

- 旧版会话层（只有 `planId`，无快照）在插件启动时一次性展开物化。
- 先于补绑执行——补绑会读会话层，若还没物化会按当时的上层配置补齐，可能不是会话当年的值。
- 幂等：已有 `snapshot` 或已冻结的层跳过。方案已被删除的层按空配置建档，保留会话记录不丢。
- 保留原 `updatedAt`：迁移不是用户行为，不该把「配置更新于」刷成启动时刻，否则列表按时间排序会被一次性打平。
- 失败只记日志，不阻断插件加载。

### 修复：历史会话永远不会被冻结

- **问题**：冻结只由 `agent/pre-step` 触发，而该钩子只在产生新消息时运行。插件上线前就聊过
  很多轮的历史会话，此前所有轮次都发生在冻结逻辑存在之前，因此要再发言一次才被冻结；
  在此期间界面允许编辑，与「开始对话即锁定」的规则矛盾。
- **修复**：接管时用 `freezeIfStarted()` 比对会话事件流里有没有 `user/message`，有则立即冻结，
  不等下一次发言。启动迁移另外读会话存档（`sessions/<cwd>/<id>/session.v4.jsonl.zstd`，
  Node 内置 zstd）补写 `frozenAt`，覆盖存量。
- 读不到历史时按「未开始」处理：宁可让未使用的会话保持可编辑，也不误锁用户还没开始的会话。

### 变更：会话面板显示继承来源，继承时配置只读

- **问题**：新会话未显式绑定能力方案时，方案下拉恒显示「默认（不绑定）」，下方配置却按继承来的
  工作区/全局方案显示并可编辑——看起来像「没有配置却有一堆开关」，也让人分不清哪些值来自上层。
- **规则**：下拉第一项显示实际继承来源（`工作区方案优先于全局方案`，都没有才显示「默认（不绑定）」），
  「当前生效 → 来源方案」同步显示继承来源。
- 继承状态下追加文本、技能、MCP、AGENTS.md 全部只读，保存按钮禁用并提示先选择会话域能力方案；
  选中任一会话域方案后解锁，切回继承项重新只读。工作区与全局都没配方案时不锁（默认为空配置）。
- 草稿不再把「继承来的方案」回填成已绑定：`draftOf()` 只记录会话层显式绑定的 `planId`。
- 源码位置：`src/client/session-draft.ts` 的 `inheritedPlanOf()` / `draftOf()`；
  `src/client/components/SessionPanel.tsx` 的继承标识与只读判定。

### 修复：切换会话域能力方案后技能/MCP/AGENTS.md 不跟随新方案

- **问题**：会话域内选好方案后手动改技能（未保存），再切换到另一个会话域方案时，下方技能、
  MCP、AGENTS.md 仍显示旧方案的改动——`previewDraft()` 把当前草稿的未保存改动当成会话层
  覆盖叠加到目标方案上，把新方案的名单覆盖掉了。先切回「继承」再选方案之所以正常，是因为
  那条路径本来就会重建草稿。
- **修复**：切换能力方案按「目标方案 + 三层**已保存**覆盖」重算，未保存的字段改动在切换时
  丢弃并复位 dirty 标记；保存时提交的就是这套值，预览与落盘一致。
- 源码位置：`src/client/session-draft.ts` 的 `previewDraft()`。

### 修复：预览把继承来的配置算成空配置

- **问题**：会话层 `planId` 为 `null`、配置实际继承自工作区/全局方案的会话，预览与保存按
  `planId` 重算时被当成「显式不绑定方案」：结果变成空配置——MCP 全部放开（`dw` 段出现）、
  提示词档案丢失（10200 段消失），与真实装配不一致。
- **修复**：合并时 `planId: null` 不再阻断继承（见「会话配置在打开时就定型」条），预览与保存
  共用同一条三层合并规则；冻结后预览忽略草稿、直接展示真实装配。
- 会话面板只在有未保存改动时才按草稿预览，否则直接预览真实装配。
- 作用域列表的会话层「能力方案」列不再一律显示「—」：未显式绑定的会话会标注继承自
  工作区/全局层，避免误以为没有配置。

### 修复：迁移因方案被删除而整层失败

- 引用已删除能力方案的会话层，`setLayer` 的方案存在性校验会抛错，导致它们永远停在半迁移状态。
- 为 `setLayer` 增加 `allowMissingPlan`，仅在迁移与冻结改写已有层时传；用户侧写入仍然要求方案存在。

### 变更：作用域列表按更新时间倒序

- 后端按 `scope + key` 返回，而会话层的 key 是随机 UUID，字典序对用户没有意义。
- 前端改为按 `updatedAt` 倒序（`filter` 之后排序，避免原地修改 `data.layers`），
  「建档失败」的兜底行置顶——它没有 `updatedAt`，混进时间序会被埋没。
- 时间列标注为「配置更新于 …」并附悬停说明：它是配置文件最后写入时间，不是会话最近对话时间，
  冻结后不再变化。

### 修复：会话行仍提供行内编辑与清除

- 会话层由插件建档、用户不得手工操作，但列表行仍挂着「编辑」「清除该层」按钮，
  会话页签顶部也仍有「新增作用域层」——点了只会生出无法保存的草稿。
- 移除上述三个入口，唯一入口是点标题打开会话、在「提示词与能力」浮层里改；
  切换页签时一并丢弃编辑草稿，避免编辑面板看起来是在改会话层。

### 修复：「建档失败」徽标判据写反

- 原判据是 `live === undefined`，而 `live` 表示「运行中但无层文件」的兜底行；
  有层文件时 `live === undefined` 恒为真，导致所有正常行都误报「建档失败」。
- 改为 `layer === undefined`，只有真正没有层文件的行才提示。

### 修复：清理过时的生效时点文案

- 「修改后从下一轮请求起生效」在冻结机制下不成立：新建会话没有「下一轮」，
  已开始的会话也永远没有下一轮。改为「保存后在本会话发出第一条消息时定型，此后不再变化」。
- 同步修正：保存成功 toast（原写「prompt cache 将失效」，与冻结目的相反）、
  保存按钮（「保存并应用」→「保存到本会话」）、未接管提示、`notActive` 里的「新一轮」等。

### 变更：概览条只保留「已接管」

- 移除「运行中会话」这一数字，只留「已接管会话 N 个」——已接管必然是运行中的。
- 接管失败不再在概览条汇总，改为在作用域列表的**对应会话行**告警。
- **只改呈现**：`overview.agents`、`session.agents`、`session.state` 的 `active` / `bound`
  契约原样保留，列表行状态判定与诊断仍依赖它们。

### 修复：接管异常告警加持续阈值

- 瞬时未接管是正常时序（宿主串行派发 `agent/created`，排在前面的监听器可能 await 落盘），
  原实现一出现就告警。
- 改为持续超过 3 秒才判定为接管失败，与 `docs/design.md`「持续出现即故障」一致。

### 修复：聚合「已接管 N」未与存活集合求交，可能超过「运行中」

- 复现窗口：宿主先删 Agent 注册表、再派发 `agent/disposed`，期间 `bindings` 尚未减一；
  若此刻重入读 `overview`，会看到「运行中 N-1、已接管 N」。`agents` 服务不可用而 `bindings`
  仍在时，差额同样可见。
- 原因：`overview.bound` 直接数 `boundSessionIds().length`，没有和 `liveAgents()` 求交，
  与「运行中会话 / 其中已接管」的文案口径不符。
- 改为 `liveAgents().filter(isBound).length`。逐项字段一直是以存活集合驱动的，无需改动。

### 修复：插件卸载时单条作用域回收失败会阻断其余回收

- 复现：`dispose()` 在 `for` 循环里 `await binding.scope.dispose()`，一条拒绝就跳出循环，
  剩余作用域不回收，`bindings.clear()` 也不执行，插件卸载后残留提示词段与派生注册。
- 改为 `Promise.allSettled` 全量回收，失败逐条记日志，索引无条件清空；顺带清空
  `effectiveOverrides`，避免卸载后仍持有已结束 Agent 的引用。

### 修复：`detach` 的作用域回收无句柄，卸载时无法确认已释放

- `agent/disposed` 派发是同步的，`detach` 只能 fire-and-forget，失败仅 warn，回收在途时
  插件卸载不知道要不要等。
- 新增 `recycling` 在途集合：`detach` 与 `attach` 失败分支统一走 `recycle()` 登记句柄，
  `dispose()` 一并 `allSettled` 等待，完成后自行移出。

### 修复：插件热重载后已存活会话不会被接管

- `start()` 只订阅将来的 `agent/created`，此前已运行的 Agent 要等下一次生命周期事件
  （`resume` / `clear` / `compact`）才被接管；若之后不再触发，则一直呈现「运行中·未接管」。
- `start()` 订阅完成后对 `liveAgents()` 补绑一次。`attach` 自带去重，重复调用安全；
  补绑显式传 `consumePending=false`，避免抢占用户为下一个新会话准备的待应用选择。

### 文档：澄清「已接管」表示通道已建立，不代表已经改写内容

- `docs/design.md` 的用词表原写「已接管（承接「覆盖已生效」的含义）」、§4.1 原写
  「已接管但覆盖没生效在结构上不可表达」，两处都会让人以为 `bound` 等于「改写了装配结果」。
  实现里 `bound` 只表示 agent 作用域的注册已装好，合并配置为空时三个定制位都不注册、
  装配结果与未接管一致。
- 改为「通道已建立、之后改配置即时生效」，并新增「接管 ≠ 改写」小节说明空配置下的行为；
  概览条悬停文案（`settings.boundHint`）中英文同步修正。

### 修复：概览「已接管 N」与作用域「会话」列表条数对不上

- 复现：概览条显示「已接管 3」，作用域「会话」页签只有 1 条。
- 原因：接管只在内存 `bindings` 建通道、不落盘，已接管但没保存过配置的会话没有层文件；
  而列表只按 `layers` 渲染，两个口径天然不等，界面无从解释差额。
- 「会话」页签数据源改为 `layers ∪ 已接管的运行中会话`：未保存配置的会话以虚线行 +
  「未保存配置」徽标列出，可直接在行内建草稿；页签计数同步包含它们。

### 修复：草稿预览不重算三段定制位注册，未保存的人设结尾不渲染

- 复现：会话面板切到一个**未保存**的能力方案（其绑定的档案把「人设结尾」设为自定义），点「预览提示词」时
  `deployment:persona-suffix`（#10200）字数 0，正文不出现。
- 原因：段「是否注册」由 `syncSegments()` 按生效配置决定，但注册状态是闭包里的开关，只在 `refresh()` 时重算；
  `withDraftConfig()` 仅把「读取会话配置」指向草稿，没有重算注册，草稿里新启用的段根本不进装配结果，
  该位置只剩宿主自带的空段。
- `install()` 现在额外导出只重算三段注册的 `syncSections`，记入 `AgentBinding`；`withDraftConfig()` 在装配前
  按草稿、结束后（含异常）按已保存配置各同步一次，草稿预览与「保存并应用」后所得一致。
- 新增 `test/draft-preview-sections.test.mjs` 覆盖同步时机、异常恢复与段正文消失。

### 修复：界面把 order 写成了 `order 3050`，与 rank 形式趋同

- 三段定制位卡片的徽标原为硬编码 `order 0` / `order 3050` / `order 10200`，中文 intro 与三处 hint
  也直接写 `order N ——`。这与本插件自己的用词表冲突（`docs/design.md` §6.1、`docs/alignment-plan.md`
  §2.1 都规定界面显示「顺序值 `3050`」），且与「技能来源」页的 `rank 300` 形式趋同，恰好抹掉了两套
  编号本应保留的区分。
- 徽标改走 locale 新键 `placement.orderBadge`（中「顺序值 {order}」/ 英「Order value {order}」），
  不再在组件里硬编码；intro 与三处 hint 同步改为「顺序值」/「order value」。
- 运行时行为不变，仅界面用词。

### 修复：来源排序函数名为 `skillSourceOrder`，易与 system prompt 的 order 混淆

- `src/runtime/host-roots.ts` 的 `skillSourceOrder()` 返回的是「按 rank 升序的来源标签」，函数名里却
  带 `Order`。虽未进入 HTTP 契约（对外字段仍是 `knownSources`），但它是全库唯一把 rank 排序结果
  命名为 Order 的地方。
- 改名为 `skillSourceLabels()`，调用点 `src/runtime/ops.ts` 与 `test/host-roots.test.mjs` 同步。

### 重构：抽取 `src/shared.ts`，消除跨层重复实现

- `workspaceKey`、`isPlainObject`/`isRecord`、`nowIso` 原本在 store 与 runtime 各有一份，
  `isAllowed` 与 `isSkillEnabled` 是同一判定的两个名字。集中到只依赖 `node:crypto` 的
  `src/shared.ts`，两侧引用；依赖方向不变（store 仍不引用 runtime）。
- 删除确认无调用方的死代码：`templateVarsIn`、`randomToken`、`TEMPLATE_VARS`、`resolveEnabled`、
  `skillItem`；`OpenAiSkillSource` 收敛为实际产出的两个标签。
- 修正与事实不符的注释：槽位 `close` 字段标注「当前未使用」，但会话面板在用。

### 重构：删除 store 侧无人调用的 `mergeEffective` 及其专属实现

- `src/store/merge.ts` 的 `mergeEffective` 在生产代码中零调用（实际生效的是 `src/runtime/merge.ts`
  的同名实现），连同 `normalizeOverrides`、`normalizeLayers`、`applyOverrides`、`indexById`、
  `isArraySource` 等专属依赖一并删除；该文件只保留仍在使用的 `cloneToolMap`。
- 连带删除随之失去引用的类型 `store/types.ts` 的 `EffectiveConfig`。
- 原有 12 项合并语义测试迁移到 runtime 版（按它的入参形状改写），使其首次获得直接覆盖。

### 修复：`mergeEffective` 返回的名单数组与能力方案共享引用

- runtime 版的 `mergeSkills` / `mergeMcp` 在字段未被 `overrides` 覆盖时直接返回源数组，
  修改结果会污染能力方案数据。改为拷贝，与已删除的 store 版契约对齐（`disabledTools` /
  `knownTools` 原本就是浅拷贝，不变）。
- 当前消费点均只读，未发现实际缺陷，属防御性修复。

### 修复：档案预演的段落来源与其他模式不一致

- `preview.prompt` 的档案预演把段落来源写成 `"prompt-scope · 本插件注入"`，而真实装配走
  `sectionSource()` 只给 `"prompt-scope"`；界面本就会追加「本插件注入」标注，导致档案预演重复且
  两种模式口径不同。现在统一为 `"prompt-scope"`。

### 语义拆分：运行中（活性）与已接管（bound）

- 「运行中会话」改由宿主 `AgentRegistry` 回答（`ctx.agents.list()`），不再取自插件自己的绑定表；
  `bindings` 只表示「本插件已接管该会话」。
- 接管改为**装配成功才入池**：`install()` 失败时回收作用域并移出绑定，因此不会再出现
  「算运行中但覆盖没生效」的半接管状态。
- 对外契约新增 `bound` 维度（破坏性变更，本插件仍处开发阶段）：`overview.bound` 为已接管数量、
  `overview.agents[].bound` 与 `session.agents[].bound` 逐项标注、`session.state` 返回
  `{ active, bound }` 两个独立布尔。
- `preview.prompt` 区分两种不可用原因：会话不在运行 → `not-active`；在运行但尚未接管 → 新增
  `not-bound`（真实装配必须包含本插件贡献）；`catalog.*` 的未知会话错误码由 `not-found` 改为
  `not-active`。
- 作用域列表徽标分两档：「已接管」与「运行中·未接管」（后者提示接管失败）；概览条补「已接管 N 个」；
  会话面板仅在已接管时提供真实装配预览。

### 修复：提示词档案预览覆盖三段定制位

- 提示词档案预览此前只取「独立段」正文，导致「人设开头 / 人设结尾」自定义位有内容时预览仍显示 0 token。
  现在预览按三段配置展开：keep 不出现、remove 以空段出现、custom 带正文，临时追加文本并入独立段。

### UI 入口调整

- 完整管理界面从插件卡片页移到**主界面左侧栏**「提示词与能力作用域」入口（`sidebar.panellist`，order 50，
  位于 MCP连接器之后），点击后在 `main` 主面板中展示，提示词库 / 能力方案 / 作用域 / 技能来源 / MCP
  五页签及全部功能不变。
- 插件卡片页只保留简介，并提示从左侧栏进入；管理面板增加左右/顶部留白，不再贴边，
  并补充窄屏换行、间距与最小宽度适配。
- 概览统计文案改为「已保存配置层」「运行中会话」，并加悬停说明区分历史配置与当前运行会话。
- 修复主面板内容过长时无法滚动：管理面板自身成为纵向滚动容器，参考上下文洞察的面板做法。
- 五个管理页签统一布局：标题下统一展示一句介绍，提示词库 / 能力方案 / 作用域补齐文案；
  抽出共用 `TabPage` 容器，去掉技能来源 / MCP 组件里重复的介绍块，标签与内容间距保持一致。
- 作用域列表重做：顶部标签切换会话 / 工作区 / 全局分组，记录压缩为两行；会话层读取宿主会话标题、
  标记当前运行会话，点击标题可直接打开对应会话；工作区层按目录匹配宿主工作区，点击标题可直接打开
  对应工作区。列表支持分页（每页 10/20/50 条、页码与跳页），编辑与清除入口保持在同一行。

### 系统提示词三段定制位（取代原注入方式下拉）

- 提示词档案不再用单一 `mode` 下拉，而是**三个可同时配置、各自独立的定制位**：
  人设开头 `deployment:persona-prefix`（order 0，不动/去掉/自定义）、
  独立段 `prompt-scope:profile`（order 3050，不填/填）、
  人设结尾 `deployment:persona-suffix`（order 10200，不动/去掉/自定义）。
  三个位置各有自己的正文，可同时生效；依据 DSH 官方同名 section 覆盖范式
  （`dsh-persona` 的 `text: config.prefix`）实现，而非填空隐藏。
- 数据模型新增 `placement` 字段；旧 `mode` + `body` 在加载时幂等迁移到 placement
  （正文进 3050，replace-* 的位设为 remove），旧客户端入参继续兼容。
- UI 改为三段模块化编辑器（分段按钮 + 复选框 + 按需显示的正文框），遵循 DSH 主题 token。
- 详见 `docs/system-prompt-customization.md` §3.4；order 无须独占，官方明确支持第三方同号按名排序。

### MCP 边界

- MCP 页签是**只读目录**：列出宿主已接入的 server 与工具。
- 插件只对宿主已注册的 MCP 做会话级过滤：工具 schema 隐藏、`mcp:<server>` 段置空、调用兜底拒绝。
- 插件不新增 server、不按会话挂载/卸载连接、不管理 OAuth/token 刷新；追加配置文件与按会话挂载不再提供。
- 旧 `settings.json` 中的 `mcpFiles` 字段被忽略。

### 破坏性变更：读取范围与 DSH 完全对齐

- **技能读取改走父 scope**：此前用 host 级 `snapshot({cwd})` 只读到 global 层，导致 DSH 预设层提供的技能
  （典型如 `dsh-doc`、`~/.agents/skills`、`$DSH_HOME/skills`、`customSkillDirs`）既列不出也关不掉。
  现在读 `scopeParentOf(agent)`：既覆盖 global + 预设层，又避开插件自己的 mask provider
  （直接传 `scope: agent` 会读到自己并递归）。面板列出的技能与宿主 `skill-catalog` 逐条对齐，`source` 一致。
- **默认技能来源收窄到 DSH 的范围**：不再默认扫描 `~/.agents/skills`（DSH 已提供，重复扫会造成来源标签冲突）、
  `${CODEX_HOME}/skills` 与 `/etc/codex/skills`（DSH 本就不读）。插件只补 DSH 没有的两类：
  cwd 向上逐层的 `.agents/skills`、以及用户自定义根。
- **移除 `openaiSkills` 开关**（配置项、`settings.json` 字段、面板复选框）。
  旧客户端仍可传该字段，服务端接受并忽略；已存的 `settings.json` 向后兼容读取。
  升级后部分用户会感觉"技能变少"，那是移除了 DSH 本就不读的 Codex 目录，属预期。

### 修复：MCP 视图与技能名单配置校验

- **MCP 段与目录按 agent 视图**：`mcpSectionServer()` 剥离 `:tools` 后缀再比对 server 名；
  目录与 deny 名单按 agent 视图计算，agent 自有 scope 的 on-demand 工具由 `tools.guard()` 兜底。
- **能力方案编辑器不再让用户混用黑白名单**：技能配置原本是三态下拉（默认/启用/禁用），可自由混搭。
  由于 `disabled` 恒优先、`enabled` 非空即切白名单，把任一技能设为「启用」会让其余技能**静默关闭**，
  而把白名单内的技能再设为「禁用」则是纯冗余配置。现改为 `全部启用` / `仅启用勾选` 二选一，
  与会话面板既有行为一致。数据层的双字段保留，分层覆盖仍需要它。
- **同一技能名同时出现在 `enabled` 与 `disabled` 时拒绝保存**（`bad-request`）。此前静默接受并靠
  `disabled` 优先兜住，用户看不出自己写错了。

### 新增：追加指令文件目录

- `extraAgentsRoots`：读取每个目录顶层的 `AGENTS.md` / `CLAUDE.md`（不递归）。
  这些是 DSH 自己不读的位置，属于本插件的增量能力；已出现在宿主清单里的文件跳过，不重复列出。
- 部署配置 + 用户设置叠加：部署项只读不可删，按解析后的绝对路径去重；
  保存时校验目录存在性；旧 `settings.json` 缺少该字段时按空列表读取。
- `settings.save` 按字段部分更新，未提交的字段沿用已有值。

### 改进：技能来源页合并为一张按 rank 排列的表

- 「DSH 提供的来源」与「排除来源」原本是两个区块，前者只读展示、后者只有标签名。
  现在合并为一张表：每行给出 rank、来源标签、符号位置、真实目录、归属（DSH 扫描 / 本插件补充）
  与当前是否有技能来自它，行内直接勾选排除。
- 按 rank 升序排列（100 → 600），与 DSH 的优先级一致；数值小的先匹配同名技能。
  `runtime` 补进表内（rank 250，DSH 的进程内注册通道），此前漏列。
- 本插件补充的 `openai-project`(150) 与 `openai-custom`(400) 也列出并注明归属，
  取值插在语义最接近的 DSH 档位之间。

### 改进：技能来源页说明每个来源的具体含义

- 「DSH 提供的来源」此前只列符号写法（`$DSH_HOME/skills`、`$DSH_BUNDLED_SKILL_DIR` 等），
  用户看不出它到底指向硬盘上哪个目录、当前是否存在、为什么没生效。
- 现在每行额外给出：解析出的真实绝对路径、该目录是否存在、这一来源在 DSH 侧的定义与生效方式。
  解析不出来的（如未设置 `$DSH_BUNDLED_SKILL_DIR`）直接说明原因，不猜路径。
- 解析规则与 DSH 保持一致：`dsh-home-paths` 的优先级是显式配置 > 环境变量 > `~/` 默认；
  `custom` 从 `@deepseek-ai/dsh-agent-preset` 包解析其 `skills/` 目录。
- 「排除来源」的每个标签改用**同一套字段**：候选路径写法 + 当前环境的真实目录（或无法
  解析的原因），与「DSH 提供的来源」完全一致，并标明当前是否真有技能来自该来源。
  两区共用一个渲染组件，避免口径走样。
- 项目级来源（`project-dsh` / `project-agents` / `openai-project`）随会话 cwd 变化，
  无法给出固定绝对路径，因此写候选写法并注明运行时解析；`runtime` 如实写明没有磁盘目录。
- **修复 `custom` 在真实实例里恒显示「无法定位」**：定位预设包时把 `process.cwd()` 当兜底基准，
  而 `dsh web` 的 cwd 是任意用户目录，从那里解析包名必然失败。改为按
  `$DSH_INSTALL_DIR` → `process.argv[1]`（DSH 入口真实路径）→ `PATH` 上的 `dsh` →
  插件自身位置 逐级尝试，失败时把实际试过的基准写进原因。

### 新增：AGENTS.md 可读可管

- 新增 op `catalog.agents` 与会话面板「AGENTS.md」分组：列出宿主读取的全部指令文件
  （`$DSH_HOME/AGENTS.md`、`~/.agents/AGENTS.md`、项目根→cwd 各层候选），可逐份按会话禁用。
- 读取复用宿主公开的 `discoverBaselineInstructionFiles`，不自己重写扫描。
- 禁用走 `agent/pre-step` 减法：宿主的指令是**单个 text block**、段间以
  `Instructions from: <displayPath>` 分隔，故按该前缀切段；先用 `source.changes[].path`
  确认文件确在本次消息里以降低误切，**不改 `source` 字段**以保住宿主 baseline 对账。
- 数据模型：`Overrides` / `Plan` / `EffectiveConfig` 增加 `agentsMd.disabled`；
  store 与 runtime 两套合并逻辑同步。
- 已知限制：文本切分属有损操作，若某个指令文件正文恰好包含同前缀行会被误判段界。

### 改进：技能按来源分组，配置页也能看到预设技能

- **配置页技能列表补齐预设层**：无活跃会话时 `catalog.skills` 此前只读 global 层，默认 Agent 预设
  `skill-filesystem` 的 `customSkillDirs`（如 `dsh-doc`）既列不出、也进不了能力方案白名单。
  现在向预设注册表临时租用默认预设的 scope 读一次快照，读完立即释放引用计数；宿主没有
  `agentPresets` 服务、或版本不支持 `acquireScope()` 时仍回退只读 global 视图。
- **技能按来源分组**：能力方案编辑器与会话面板的技能区改为按 `source` 分组展示，组顺序沿用
  来源表 rank（越低越优先）。配置页在组头下显示该来源的说明（与「技能来源」页同一张
  `sourceRoots` 表），会话面板只分组、不显示说明。
- **组头支持整组全选/取消**：组头复选框是三态（全选 / 部分选中 / 未选），点一次补齐或清空整组；
  能力方案「全部启用」模式下组头与组内勾选保持禁用（此时勾选无意义）。
- `catalog.skills` 响应新增 `sources` 字段（按 rank 升序的来源表）；旧客户端缺省时按来源名降级排序。

### 改进：会话面板切换能力方案即时预览

- 切换「能力方案」下拉后，下方临时追加文本、技能、AGENTS.md 与 MCP 立即按
  「目标方案 + 三层作用域覆盖」重算，不再需要先保存才能看到方案内容；切回原方案即恢复。
- 未保存的字段改动（dirty）会作为待提交覆盖参与预览，显示值与点击「保存并应用」后的结果一致。
- 下拉下方给出「正在预览」提示；目标方案绑定了提示词档案时一并显示档案名。
- **修复临时追加文本的显示来源**：此前只取会话层覆盖，工作区/全局层的追加文本在面板里显示为空。

### 修复：取消 MCP server 保存不生效

- **根因**：`mcp.servers` 的空白名单语义是「不限（全部启用）」，而设置页与会话面板在
  「取消全部 server」时提交的正是 `servers: []`，Host 因此把它解释成全部启用；
  只有一个 MCP server 时，取消它等于取消全部，表现就是「勾掉 MCP 保存没反应」。
- **数据模型**：MCP 名单新增 `disabled: string[]` server 停用名单，与技能的 `disabled`
  一致——`disabled` 优先，`servers` 非空时是白名单、空表示不限。`disabled` 随三层覆盖
  整份替换，`EffectiveConfig.mcp` 一并返回，旧数据缺省视为空名单。
- **写入**：设置页与会话面板的勾选集合仍用 `servers` 白名单表达；一个都不勾选时改写为
  `disabled`（目录内与既有配置里出现过的 server 全部列出）。同一 server 同时出现在
  `servers` 与 `disabled` 时校验报 `bad-request`。
- **生效面**：`isMcpServerEnabled` 先查停用名单，server 停用后 instructions 段置空、
  工具 schema 隐藏、面板目录显示为停用；`catalog.mcp` 的 `enabled` 同步。
- **修复 MCP 目录读到自身限制**：`catalog.mcp` 与 deny 计算此前把 `agent` 对象直接传给
  `tools.definitions(agent)`——而插件的 agent scope key 正是这个 `agent` 对象，于是读到本插件
  刚注册的 restrict：被本会话禁用的工具从目录里消失（无法重新勾选恢复），恢复启用时也算不出
  要撤销的名单。现在改用 agent 的**父 scope（预设层）视图**，目录始终列出被禁工具（`enabled=false`）。
- **修复工具限制的重入残留**：restrict 的注册/移除会同步触发 `tools/change`，监听器重入
  `refresh()` 会读到半更新状态，旧限制可能残留在 agent scope，表现为「恢复启用后模型仍看不到
  工具」。现在 refresh 先更新签名再移除旧限制，并用重入防护直接跳过嵌套调用。
- 新增真机验收检查 `mcp-all-off`：保存「全部停用」后生效配置与目录都应是停用，再恢复探针覆盖。

### 改进：技能来源与分组的归属修正

- **配置页不再把 `dsh web` 的启动目录当成项目根**：无会话时 `catalog.skills` 此前用
  `process.cwd()` 解析项目级来源。`dsh web` 的 cwd 常是用户主目录（如 `/home/<user>`），
  于是 `~/.agents/skills` 的技能被错标成 `project-agents`，`user-agents` 反而显示「当前没有
  技能来自这里」。现在无会话且未显式指定 cwd 时使用中性根 `$DSH_HOME`；需要核查项目级技能时，
  能力方案编辑器新增「项目级技能解析目录」——填工作区绝对路径后按该 cwd 解析
  `.dsh/skills` / `.agents/skills`，留空则只列全局/用户级/内置技能。
- **技能分组与「技能来源」页签对齐**：组标题带上来源 rank（如 `rank 300 custom`），组顺序按
  rank 升序，配置页的组说明沿用同一张来源表的 `note`；来源表之外的标签单独成组并给出兜底说明。
- **技能来源页可核查发现结果**：当前有技能来自某个来源时，该来源卡片用蓝色主色边框高亮
  （与 DSH 选中态一致）；每张来源卡片可展开查看当前从该来源发现的全部技能及其真实路径
  （默认折叠）；顶部显示「已发现 N 个技能 / M 个来源」。
- **`bundled` 不再谎称「无法定位真实目录」**：该来源由可选的 `$DSH_BUNDLED_SKILL_DIR` 与各
  插件包内置 assets（如 `@deepseek-ai/dsh-skill-office`）组成，没有单一目录；当来源下有技能时
  改为「无单一目录，真实路径见该来源技能清单」，只有确实没有任何落点时才显示无法解析原因。

### 定位调整

- 插件定位是**「默认减法 + 技能增量」**：对 DSH 已读到的技能与 MCP 只做会话级减法；
  技能目录由插件补充，MCP 不接入。README、`docs/requirements.md`（FR-1/FR-2/TR-5）同步。

### 验收

- 新增 `scripts/acceptance/verify-alignment.mjs`：真机对比宿主 `skill-catalog` 与插件 `catalog.skills`，
  断言集合覆盖与 `source` 一致。
- `catalog` 检查新增：来源表按 rank 升序且覆盖技能出现的每个来源；无会话的配置页目录必须包含
  活跃会话可见的默认预设技能（`custom` 来源），防止「配置页看不到预设技能」回归。
- 新增 `mcp-all-off` 检查：`servers: []` 是「不限」，全部停用必须走 `disabled` 名单；
  保存后 `session.state` 与 `catalog.mcp` 都要显示停用（防止「取消 MCP 保存不生效」回归）。
- `catalog` 检查新增：显式 `cwd` 原样回显；无会话未指定 cwd 时解析根必须是 `$DSH_HOME`
  （不再是 `dsh web` 的启动目录）；所有带 `path` 的技能条目必须指向真实存在的文件
  （覆盖 `bundled` 等无单一目录来源的发现核查）。
- 修正 `real-assembly` 探针的 MCP 断言：MCP 段按设计「置空保留段名」，探针改为只统计仍有正文的
  段，与实现语义一致（此前按「段被删除」断言，refactor 后恒失败）。
- 修复 `assembly-check` 的 `catalog.mcp` 工具列表为空：根因是 MCP 目录读到插件自身的 restrict
  （见上文「修复 MCP 目录读到自身限制」）；探针同时输出工具视图诊断，便于回归定位。
- 新增 `scripts/acceptance/verify-scope.mjs` 与对应探针，隔离临时 `DSH_HOME` / `DSH_AGENTS_HOME`，
  不触碰用户实例与真实目录。


## 0.2.2 — 未发布

- **内部命名统一为 `plan`**：清理历史遗留的 `preset` 命名——存储类型/方法（`Plan`、`savePlan` 等）、
  HTTP op（`plan.*`）、数据目录 `plans/`、层字段 `planId`、回收站 `plan-*`、Client 组件与 locale key、
  验收检查 ID 全部统一为「能力方案」语义。旧数据在加载时自动迁移（`presets/`→`plans/`、
  `presetId`→`planId`、`preset-*`→`plan-*`），迁移幂等；官方 Agent 预设相关名称
  （`agent-preset/selected`、`agentPreset`、preset scope）保持不变。
- **修复子 agent 不继承父会话能力**：DSH 的 spawn / fork / team 子 agent 是新 Session，
  本插件按会话 id 读 session 层，导致父会话的能力方案、技能开关、MCP 名单和提示词丢失。
  现在 `agent/created` 识别 `origin=subagent` 且无自己会话层的子会话，复制直接父会话的
  session 层（`planId` + `overrides`）；父会话若本身是子 agent，创建时已复制上一层，链式生效。
  复制在 scoped 注册前完成，首次装配与 MCP 工具 restrict 即使用继承配置；子会话后续单独
  保存仍会写自己的层并独立。同时修正 `session.prepare` 的 pending 选择可能被同 cwd 子 agent
  误消费的问题。新增真机验收断言（子 Agent 的提示词/技能 mask/session 层/API 视图）。
- **技能来源设置页**：插件卡片页新增「技能来源」页签（`src/client/components/SkillSources.tsx`），
  管理 OpenAI 标准目录总开关、自定义技能根与按来源排除；保存到 `settings.json`（`settings.get/save`），
  校验绝对路径/存在目录/来源标签，保存后清扫描缓存、让活跃会话 provider 失效并通知浏览器端刷新
  `/` 菜单。运行时会话目录、mask provider 与 `catalog.skills` 统一按生效来源过滤；新增
  `test/settings.test.mjs` 与验收检查 `settings-sources`。
- **术语改名，避免与官方 Agent 预设混淆**：用户界面的「预设」统一改为「能力方案」
  （英文 `capability plan`），覆盖页签、会话抽屉、作用域、错误消息、README 与需求书。
  同期把代码/API/存储也统一为 `plan`（见上条），不再保留历史 `preset` 命名；
  文档和 README 增加术语映射与两套「预设」的分层说明。
- **基线升级到 DSH 0.2.2-rc.3**：`engines.dsh`、`peerDependencies` 与 `devDependencies` 同步到
  `0.2.2-rc.3`；需求书/设计/验收文档更新到 rc.3，并补充与官方 Agent 预设（preset scope、
  新会话绑定、开聊锁定）的边界：技能覆盖范围、`replace` 对 persona 的影响、MCP 只减不增。
- **修复会话面板重复保存回滚**：`session.set` 会用提交的 overrides 整份替换会话层，而面板原先只提交
  本次改动的字段。第一次保存后 `dirty` 被刷新复位，第二次保存不带 overrides，技能禁用名单被清空。
  现在保存时以现有会话层覆盖为底再应用改动（`src/client/session-draft.ts` 纯函数），重复保存与只改
  单个字段都不会丢失其余覆盖；并修正继承能力方案的回填来源（`sources.planId`）。
- **修复 `/` 技能菜单保存后不刷新**：保存/恢复会话能力后由 Host 发出 `agent-preset/selected`，
  使 Web Client 的 `ui-skill` 丢弃该会话缓存的 `skills/list` 快照（`src/runtime/notify.ts`），
  `/` 菜单立即反映禁用名单，无需刷新页面；后续对话沿用保存后的配置。
- **OpenAI 标准技能目录**：新增 `src/runtime/openai-skills.ts`，按 OpenAI Codex 约定发现
  `$HOME/.agents/skills`、`${CODEX_HOME:-~/.codex}/skills`、cwd 向上到仓库根的 `.agents/skills`、
  POSIX `/etc/codex/skills` 与配置的 `extraSkillRoots`；支持 `<name>/SKILL.md` 与平铺 `<name>.md`，
  解析 `name` / `description` / `disable-model-invocation` / `user-invocable`。
- 这些技能与宿主技能一样进入会话级开关：禁用后模型目录、`skill` 工具与 `/` 菜单同时过滤；
  目录展示与宿主同名去重（以宿主那份为准），会话级禁用通过 agent 层同名 mask 生效；补充来源标记
  `openai-project` / `openai-user` / `openai-admin` / `openai-custom`。
- 配置新增 `openaiSkills`（默认 true）与 `extraSkillRoots`（绝对路径校验），`catalog.skills`
  合并展示全部来源；目录扫描带 2s 缓存。
- 新增 `test/openai-skills.test.mjs`（frontmatter 解析、跨平台根解析、去重与缓存）、
  `test/session-draft.test.mjs`（重复保存幂等）与 `test/notify.test.mjs`（目录失效通知）。

## 0.2.1 — 未发布

- **UI 重排**：完整管理界面直接放在插件卡片页（`plugins.bundle.config`），不再注册
  `settings.section` 跳转页；卡片标题/描述经 `locale/{zh,en}.json` 本地化，并新增插件图标。
- **会话抽屉**：面板从 composer 内的 `conversation.input.overlay` 迁到 root 级
  `shell.overlay`（frame-wide floating layer），`position: fixed` 相对视口，修复被
  composer 祖先 containing block 裁剪、只露出底栏的问题；新增半透明遮罩、Esc 关闭。
- 概览条与页签样式重做；`preview.prompt` 支持档案预演/编辑预演（0.2.0 已含，此处补记）。
- 包清单新增 `icon.svg`、`locale/*.json` 与对应 exports。

## 0.2.0 — 未发布

首个功能版本：按会话管理系统提示词、技能与 MCP。

- **Host 运行时**：`agent/created` 时为每个会话建立 agent 作用域（`createScope`），注册提示词段、
  技能 mask provider、MCP 装配过滤、工具 restrict 与调用兜底 guard；Agent 卸载与插件卸载无残留。
- **会话状态**：session / workspace / global 三层合并（优先级 session > workspace > global），
  变更后下一轮请求生效；对话前选择按下工作区的 pending 记录消费一次。
- **提示词库**：CRUD、复制、软删除/回收站、导入导出、模板变量（未知变量不崩溃）、append/replace 注入。
- **能力方案与作用域**：能力方案组合（提示词 + 技能名单 + MCP 名单 + 工具级勾选）绑定三层作用域。
- **最终提示词预览**：真实装配的段落元数据与渲染全文，支持档案预演与编辑预演。
- **HTTP 路由**：`/api/prompt-scope` 走宿主 `connection.fetch` 共享通道（Host/Origin + cookie + owner 门禁），
  统一 `{op, args}` 协议与业务错误码；`locked` 只读模式拒绝写操作。
- **存储**：原子写、每文件最近 N 版备份、回收站恢复、显式清理数据；路径穿越与 slug 校验。
- **Client**：设置页（提示词库 / 能力方案 / 作用域三页签）、输入框会话按钮与浮层面板、预览面板、
  插件卡片页、中英文 locale；`locked` 时写操作统一禁用。
- **工程**：`@deepseek-ai/dsh-scope|system-prompt|skill|tools|agent|working-directory` 声明为 peerDependencies；
  tsdown 保持宿主服务包 external；契约/存储/合并/Client 测试与隔离 profile 真机验收脚本。

## 0.1.0 — 未发布

- 初始化插件骨架：Host / Client 双面入口。
- `Config`（Schemastery）与配置校验。
- 本地 HTTP 路由骨架（`ping` op）。
- 数据目录解析与原子写工具。
- Client 设置页占位（`plugins.bundle.config` 槽位、中英 locale）。
- 构建脚本与产物校验。
