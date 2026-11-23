# Changelog

## 0.2.3 — 未发布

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

### 修复

- **`mcp:<server>:tools` 段漏过滤**：`hiddenSection` 用 `slice(4)` 取 server 名，把 `mcp:github:tools`
  解析成 server `github:tools`，导致禁用 server 后 on-demand 工具目录段仍留在提示词里。
  改为 `mcpSectionServer()` 剥掉 `:tools` 后缀；新增 `test/mcp-section.test.mjs`。
- **MCP 面板与 deny 名单改用 agent 视图**：此前用全局视图，预设层注册的 MCP server 看不到、也管不了。
  现在 `tools.definitions(agent)` + `assemble({scope: agent})`；`tools.restrict` 只接受全局可限制的名字，
  agent 自有 scope 的注册（on-demand 已加载工具）仍由 `tools.guard()` 兜底。
- **能力方案编辑器不再让用户混用黑白名单**：技能配置原本是三态下拉（默认/启用/禁用），可自由混搭。
  由于 `disabled` 恒优先、`enabled` 非空即切白名单，把任一技能设为「启用」会让其余技能**静默关闭**，
  而把白名单内的技能再设为「禁用」则是纯冗余配置。现改为 `全部启用` / `仅启用勾选` 二选一，
  与会话面板既有行为一致。数据层的双字段保留，分层覆盖仍需要它。
- **同一技能名同时出现在 `enabled` 与 `disabled` 时拒绝保存**（`bad-request`）。此前静默接受并靠
  `disabled` 优先兜住，用户看不出自己写错了。

### 新增：多目录增量（阶段 3）

- **追加指令文件目录** `extraAgentsRoots`：读取每个目录顶层的 `AGENTS.md` / `CLAUDE.md`（不递归）。
  这些是 DSH 自己不读的位置，属于本插件的增量能力；已出现在宿主清单里的文件跳过，不重复列出。
- **追加 MCP 配置文件** `extraMcpFiles`：YAML 或 JSON，形如 `servers: { <name>: <条目> }`。
  条目按 `command`/`url` 推断 transport；缺字段的条目单独报错，不影响同文件里其他条目。
- 两者都支持「部署配置 + 用户设置」叠加：部署项只读不可删，按解析后的绝对路径去重；
  保存时校验存在性与类型（目录/文件）；旧 `settings.json` 缺少新字段时按空列表读取。
- `settings.save` 改为部分更新：技能来源页与 MCP 页签各自只提交自己那部分，
  整份替换会把另一页签的配置静默清空。

### 新增：MCP 按会话挂载（阶段 4）

- 新增独立「MCP」页签管理全局的 server **定义**（宿主提供的只读展示 + 追加配置文件），
  不做启用开关——是否生效由会话面板的勾选决定，避免两处开关语义打架。
- 会话面板把追加的 server 并入勾选列表，**勾了才在该会话挂载**。追加项默认全关：
  加一个配置文件不会悄悄挂到所有会话上（与宿主「白名单为空=全部启用」的语义刻意相反）。
- 挂载点在 `agent.ctx.plugin(...)`，注册落在该 agent 的 scope；`serverName` 加 `ps-` 前缀
  避免与宿主重名，`failOnStartupError: false` 保证连不上也不会让会话创建失败。
- `sync()` 串行化，避免 `refresh` 被连续触发时并发挂载同名 server 抛「已在用」。
- `settings.save` / `session.set` 会等待挂载同步完成再返回，否则紧接着查询会读到中间态。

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

### 定位调整

- 插件定位从「纯减法层」改为**「默认减法 + 可选增量」**：对 DSH 已读到的技能与 MCP 只做减法；
  用户显式添加的 MCP 目录中的 server 将按会话真实挂载（后续版本）。
  README、`docs/requirements.md`（FR-1/FR-2/TR-5）同步改写。

### 验收

- 新增 `scripts/acceptance/verify-alignment.mjs`：真机对比宿主 `skill-catalog` 与插件 `catalog.skills`，
  断言集合覆盖与 `source` 一致。
- 新增 `scripts/acceptance/verify-scope.mjs`、`verify-mcp-scope.mjs` 与对应探针，
  隔离临时 `DSH_HOME` / `DSH_AGENTS_HOME`，不触碰用户实例与真实目录。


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
