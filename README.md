# dsh-prompt-scope

**简体中文** · [English](README.en.md)

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-prompt-scope"><img src="https://img.shields.io/npm/v/dsh-prompt-scope.svg?style=flat-square&logo=npm" alt="npm version"></a>
  <a href="https://www.npmjs.com/package/dsh-prompt-scope"><img src="https://img.shields.io/npm/dw/dsh-prompt-scope.svg?style=flat-square&logo=npm" alt="npm downloads"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg?style=flat-square" alt="license: MIT"></a>
  <a href="package.json"><img src="https://img.shields.io/badge/node-%5E22.19.0%20%7C%7C%20%3E%3D24.0.0-339933.svg?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node"></a>
  <a href="#安装"><img src="https://img.shields.io/badge/DSH-%3E%3D0.2.3--alpha.3%20%3C0.5.0--0-6f42c1.svg?style=flat-square" alt="DSH"></a>
</p>

> **dsh-prompt-scope** 是一个 DeepSeek Harness（DSH）插件：**按会话**管理模型收到的系统提示词、技能与 MCP，让每个对话拥有独立、可复用、并在开始对话后锁定的能力配置。

**术语**：用户界面的「能力方案」= 技能名单 + MCP 名单 + 插件工具组；「人设档案」是一套可复用的系统提示词定制，包含人设开头、可选独立段与人设结尾三处，**直接绑定在作用域层**（全局 / 工作区 / 会话），与能力方案并列、独立继承。代码、HTTP op 与数据文件统一使用 `plan`（capability plan）。「Agent 预设」专指 DSH 官方的组合级功能，与本插件的能力方案无关（见下节）。

- 🎯 **每个对话独立配置** — 提示词、技能名单与 MCP 名单各自独立，互不串扰。
- 🧭 **三层作用域** — 人设档案与能力方案都可绑定到全局 / 工作区 / 会话，优先级 **session > workspace > global**。
- 🔒 **开始后锁定** — 对话开始前可自由调整；发出第一条消息后本插件管理的配置锁定、不再漂移。DSH 每次请求仍会装配系统提示词，宿主或其他插件按运行状态追加的系统更新不在冻结范围内。
- 💾 **数据自管** — 数据保存在 `$DSH_HOME/prompt-scope/`，不写 `~/.agents`、不改 profile patch。

## 功能

- **会话级技能开关** — **与 DSH 可见范围完全一致**：global 层、Agent 预设层（含预设 `customSkillDirs`，如 `dsh-doc`）与内置 `bundled` 技能都能列出、都能按会话开关；技能目录、`skill` 工具与 `/` 菜单三处同时过滤；保存后 `/` 菜单立即刷新。技能按来源分组，组头可一键全选/取消；与 MCP 一样使用显式模式：`全部启用`（新技能默认启用）或 `仅启用勾选`（白名单，空名单=全部停用）
- **会话级 MCP 开关** — DSH 已注册的 server/工具：server 级启停 + 工具级勾选；模型 schema 中隐藏、instructions 段与 on-demand 目录段移除、调用兜底拒绝，不影响其他会话。真实 MCP server 与插件工具组各用独立的显式模式：`全部启用`（新接入的 server 默认可用，只写停用名单）或 `仅启用勾选`（白名单，空名单=全部停用）
- **项目 `.mcp.json` 发现** — 默认关闭。管理页「MCP」打开后，会话面板从当前工作目录向上发现项目 `.mcp.json` 并展示。工作区层有两个状态：**启动**（只登记配置、不执行命令）和**连接**（继承会话默认连接）；继承会话的启动只读，只能保存连接/断开，工作区未启动时连不上。自己选能力方案的会话不继承工作区，用一个「启动并连接」合并开关。会话面板的开关在点「保存到本会话」之前只是草稿：保存前不写配置、不启动项目命令，保存后才连接或断开。连接后才执行项目命令，工具以 `mcp__<name>__*` 进入会话；文件内容变化后旧状态失效，需要重新启动。不支持 OAuth 与 `${...}` 展开，发现本身不执行任何命令
- **MCP 目录查看（只读）** — 管理页「MCP」页面列出宿主已接入的 server 与工具，便于查看当前接入情况；不新增 server、不挂载连接、不管理 OAuth
- **指令来源设置** — 列出宿主默认读取的指令位置（`$DSH_HOME` / `~/.agents` / 仓库根到 cwd 逐层含 `.local` 覆盖层 / 会话内子目录），并追加本插件补充的指令目录（读顶层 `AGENTS.md` / `CLAUDE.md`，不递归）；与技能来源分开成页
- **技能来源设置** — 添加自定义技能根、按来源排除；默认集合与 DSH 一致（不额外读 Codex 目录）；来源页按 rank 列出全部来源，可点开浮层查看每个来源实际发现的技能与真实路径，有技能的来源高亮；保存后热失效目录
- **Skills 市场** — 默认自带 **skills.sh、SkillsMP、Tessl Registry** 三个市场，也可再添加 skills.sh 兼容市场、GitHub 技能库或本地技能库；浏览/搜索并可预览 `SKILL.md` 后安装技能到插件自管目录（`storageDir/skills/`，默认 `$DSH_HOME/prompt-scope/skills/`）。安装后的技能以 `skill-market` 来源进入技能来源与会话开关，支持同名覆盖确认、卸载与安装记录；只下载文件，不执行技能内脚本
- **AGENTS.md 会话级禁用** — 列出宿主读取的全部指令文件（user-global + 项目链），可按会话禁用其中任意一份
- **插件工具管理** — 按已安装插件归属列出宿主上的插件自有工具（一个插件一张卡、卡内按工具小组），可整插件或按组**全局排除**；会话面板与能力方案按同一份归属表启停，全局排除优先
- **人设档案** — 多套人设档案 CRUD、复制、软删除进回收站、导入/导出 JSON、`{{cwd}}` 等模板变量、**三个可同时配置的定制位**（见下「系统提示词定制位」）；人设档案直接绑定在全局 / 工作区 / 会话层，新会话可独立选择或跟随上层，不随能力方案切换
- **能力方案** — 技能名单 + MCP 名单 + 插件工具组打包，绑定到三层作用域；编辑器内技能按来源分组，只列稳定来源（全局 / 用户级 / 内置 / 预设），项目级来源在工作区层按 cwd 预览
- **工作区 / 全局层结构化配置** — 作用域页的工作区层与全局层可直接绑定能力方案与人设档案，并按「指令 / 技能 / MCP」三块编辑，每块「跟随上层 / 本层覆盖」，不再提供裸 JSON 覆盖项与临时追加文本；工作区层提供项目级预演（按 cwd 解析项目链指令、项目级技能与项目 `.mcp.json`；可分别预览提示词与指令，提示词预览标注「只含本插件贡献的段」）；「跟随上层」时直接展示继承后的完整内容与来源，只是只读；项目 `.mcp.json` 的可用 server 可在工作区层分别勾选「启动」和「连接」（保存本层后生效，连接依赖启动）；取消启动后，继承该层且未冻结的会话已挂载项立即断开；自己选能力方案的会话不受该层状态约束，用会话面板的合并开关
- **方案切换即时预览** — 会话抽屉切换能力方案时，下方技能/MCP/AGENTS.md/临时追加文本立即按目标方案显示（未保存改动参与预览，切回即恢复），人设档案保持当前选择，保存结果与预览一致
- **保存前提示词预览** — 「预览提示词」按当前草稿（含未保存改动）以**真实装配路径**预演保存后效果，展示段落（名称/顺序值/来源/字数/token 估算/只读标记）与渲染全文；只含 system 段。项目 MCP 的草稿开关也进入预览：勾选未保存时临时连接该 server（装配结束即断开、不写配置）以展示它的 `mcp:<server>` 段；草稿关掉已挂载项时预览排除该段并说明保存后会断开。预览只反映当前时刻的装配：宿主或其他插件按运行状态动态生成的段（如 `plugin:*` 规则段在首次调用对应工具后才注入）不在本插件固化范围内，段落清单会把当前为空的段标注为「当前为空」，会话预览也会说明这一差异——配置固化不会把系统提示词快照化，这些变化由 DSH 以追加的系统更新进入会话历史。预览不写配置，满意才保存
- **指令预览（独立）** — 「预览指令」按钮**按当前配置推算**会话会收到的指令消息（不用先发一轮请求，未保存的勾选改动也参与）：宿主一条（用户级 + 项目链）、本插件追加目录一条，各给出 `<system-reminder>` 原文与文件清单、字数与 token。与提示词预览分开——DSH 里系统提示词和指令文件是两个独立对象
- **未保存提醒与关闭确认** — 草稿与已保存配置有差异时底栏常驻「已修改，尚未保存」（改回原值自动消失）；遮罩/×/Esc 关闭先弹确认，取消不关闭
- **MCP server 全选联动** — 勾选 server 即全选其下工具，取消即全不选；单独工具可再微调
- **对话前选择** — 新建会话前选择能力方案与人设档案，会话创建时按 cwd 消费一次
- **子 agent 与普通分叉继承** — spawn / fork / team 子 agent 以及顶层普通会话分叉创建时复制父会话的会话层与快照，提示词、技能开关与 MCP 名单与父会话一致；子会话在冻结前可独立修改
- **审计与回滚** — 原子写、每文件最近 N 版备份、回收站恢复、恢复默认、显式清理数据
- **已删除会话的配置清理** — 会话被外部删除（手动删除存档或第三方会话管理器）后，遗留的会话层在「作用域 → 会话」通过清单弹窗单独列出，侧栏「待清理」指标显示数量，可逐条或批量清理；清理进回收站，可恢复

## 界面预览

> 截图来自隔离实例的演示数据，不含真实会话内容。

<p align="center">
  <img src="docs/images/admin-plans.png" width="49%" alt="管理页：能力方案">
  <img src="docs/images/scope-layer.png" width="49%" alt="作用域：工作区层配置">
</p>
<p align="center">
  <img src="docs/images/session-panel.png" width="49%" alt="会话面板">
  <img src="docs/images/prompt-preview.png" width="49%" alt="保存前提示词预览">
</p>

## 与官方 Agent 预设的关系

DSH 0.2.2 起的官方「Agent 预设」是一组 Cordis 子插件行（工具、persona、skill provider、MCP client 等），
作用在 **preset scope**：新会话创建时绑定，空白会话可切换，开聊后锁定。它决定会话**有没有**某类能力，
可以整体增减。

本插件的「能力方案」是 **agent scope** 的会话级配置，定位是
**「默认减法 + 技能增量」**：

- **默认减法**：对 DSH 自己读到的技能与 MCP，只做会话级可见性收缩与提示词叠加，不改变 DSH 的读取结果；
- **技能增量**：cwd 向上逐层的 `.agents/skills` 与用户自定义技能根由本插件补充发现，可按会话开关；
- **MCP 只做减法**：宿主已注册的 MCP 只做会话级过滤；项目 `.mcp.json` 由本插件按会话显式挂载，但不接管 OAuth/凭据，也不改写宿主原有配置。

两者相互独立，可同时使用：

| 维度 | 官方 Agent 预设 | 本插件能力方案 |
|---|---|---|
| 本质 | 插件组合 | 提示词 + 技能名单 + MCP 名单 |
| 生效时机 | 新会话绑定；开聊后锁定 | 保存后下一轮生效，但仅在会话冻结前；发出第一条消息后只读 |
| 能力范围 | 可增可减 | 提示词/技能可叠加；宿主 MCP 只减不增，项目 `.mcp.json` 可按会话显式挂载 |
| 数据 | `@deepseek-ai/dsh-agent-preset` 行 | `$DSH_HOME/prompt-scope/` JSON |

边界：`replace` 提示词模式会覆盖官方预设的 persona 段；
DSH 已注册的 MCP 只能过滤，不能新增连接或管理 OAuth；项目 `.mcp.json` 是显式的会话级挂载例外，
见上「项目 `.mcp.json` 发现」。

## 安装

```sh
dsh plugin --profile web add dsh-prompt-scope
dsh --profile web --dump-config   # 确认只多出 prompt-scope 一行
# 重启 dsh web 后生效（新增客户端包后必须重启）
```

> 从本地源码安装（开发/未发布时）：`dsh plugin --profile web add <本仓库路径>`。

要求 DSH `>=0.2.3-alpha.3 <0.5.0-0`（0.2.3、0.3.x 与 0.4.x 三条宿主线），Node `^22.19.0 || >=24.0.0`。

本节由包 manifest（`package.json`）派生：命令与包名取自 `name`，版本要求取自 `engines.dsh` /
`engines.node`。改版本后跑 `pnpm run install-info` 核对，`test/manifest.test.mjs` 会校验本节未与
manifest 漂移。

## 使用

- **主界面左侧栏入口**：点击左侧栏「提示词与能力作用域」（在 MCP连接器之后），在主内容区打开完整管理界面——左侧是按「**内容 / 分发 / 维护**」分组的导航（人设档案 / 能力方案 / 作用域 / 指令来源 / 技能来源 / Skills 市场 / MCP / 插件工具 / 回收站），右侧是当前页标题、说明与内容；侧栏底部常驻指标（配置层 / 已接管 / 待清理）与数据目录（可一键复制路径）。每个页面的主操作、空状态与列表版式统一（新建/编辑/复制/删除/导入导出/预览；指令来源管理指令文件目录；技能来源管理扫描根与排除项，每张来源卡片可点开浮层查看该来源实际发现的技能与真实路径；Skills 市场管理多个市场/库来源并浏览、安装、卸载技能；插件工具按插件归属列出宿主上非 MCP 的自有工具，可整插件或按工具组全局排除；回收站统一恢复或清空提示词、能力方案与会话配置）。插件卡片页只保留摘要，并提示从左侧栏进入。
- **作用域列表**：页面内用会话 / 工作区 / 全局标签切换分组，每条记录两行紧凑展示。会话层显示会话标题、已接管状态、cwd、能力方案、人设档案与配置更新时间，点击标题直接打开对应会话；建档失败的会话以虚线行兜底（带「未保存配置」徽标）。工作区层显示目录/工作区标题，点击标题直接打开对应工作区；编辑与清除在行内操作——工作区层与全局层打开结构化面板（顶部绑定能力方案与人设档案，下方指令 / 技能 / MCP 三块 × 跟随 / 覆盖，带项目级预览与「未冻结会话将受影响」提示）。**已删除会话留下的会话层**通过「已删除的会话（N）」按钮打开清单弹窗，标题显示短 id，可逐条或批量清理（进回收站）。列表支持分页（每页 10/20/50 条、页码跳转）。
- **输入框左侧按钮**：打开右侧会话抽屉——先独立选择人设档案（跟随上层或指定档案，不随方案切换、不受继承态只读限制），再切换能力方案，勾选技能（按来源分组，组头全选/取消）、切换真实 MCP server 的启用模式（全部启用 / 仅启用勾选）并勾选 server 与工具（勾选 server 即全选其下工具）、按插件分组启停插件自有工具（一个插件一张卡，按工具小组启停；插件工具组有独立的模式选择，与真实 server 互不影响；本会话拿不到的小组标「当前会话未提供」并只读）、「预览提示词」（保存前按草稿预演）、恢复默认。切换能力方案时下方配置即时预览；有未保存改动时底栏常驻提醒，关闭抽屉会先确认；保存后提示「已保存：本会话尚未开始对话，配置将在发出第一条消息时定型」。「恢复默认」会忘掉本会话单独保存的设置（含未保存草稿），回到工作区/全局设置或初始状态（全部技能与 MCP 启用、不追加提示词）。
- **对话开始前**：未运行会话的抽屉内可用「会话前选择」写入待消费的能力方案与人设档案；对应工作区的新会话创建时自动应用。

## 技能来源

**默认与 DSH 完全一致**：DSH 能读到的技能，插件都能列出、都能按会话开关。

| 来源 | 由谁提供 | 插件行为 |
|---|---|---|
| 项目 `<项目根>/.dsh/skills`、`.agents/skills` | DSH `skill-filesystem` | 通过父 scope 读取，可列可开关 |
| 用户 `~/.agents/skills` | DSH | 同上（不重复扫描） |
| 用户 `$DSH_HOME/skills` | DSH | 同上（不重复扫描） |
| 预设 `customSkillDirs`（含 `dsh-doc`） | DSH Agent 预设 | 同上（不重复扫描） |
| 内置 `bundled`（如 `office`） | DSH 内置技能包（插件 assets + 可选 `$DSH_BUNDLED_SKILL_DIR`） | 同上 |
| cwd 逐层向上 `.agents/skills` | **本插件补充** | DSH 只扫最近项目根一层，插件补更上层 |
| 用户自定义根（多个） | **本插件补充** | 显式添加，只增不减 |
| 本插件 Skills 市场安装目录（`<数据目录>/skills`） | **本插件补充** | 在「Skills 市场」页安装；来源 `skill-market`（rank 450），可单独排除或卸载 |

DSH **不读** `${CODEX_HOME}/skills` 与 `/etc/codex/skills`，插件默认同样不读。

- **配置页的解析根**：没有活跃会话时 `catalog.skills` 使用中性根 `$DSH_HOME`，不把 `dsh web` 的
  启动目录当项目根；需要核查某个工作区的项目级技能时，在「作用域」页打开该工作区层的结构化面板
  按 cwd 预览（能力方案编辑器不提供解析目录输入）。
- **来源页**：按 rank 列出全部已知来源（符号位置、真实目录或解析原因、归属、当前技能数），当前有
  技能的来源用主色边框高亮；每张卡片可点开浮层查看该来源的全部技能及真实路径。`bundled` 由
  `$DSH_BUNDLED_SKILL_DIR` 与插件包内置 assets 组成，没有单一目录，按技能路径核对。

- 技能形态：`<name>/SKILL.md`（YAML frontmatter 的 `name` + `description`，正文为指令）或平铺 `<name>.md`；
  可选 `disable-model-invocation` / `user-invocable` 控制模型与 `/` 菜单可见性。
- 读取走 `scopeParentOf(agent)`：既覆盖 global 与预设层，又避开插件自己的 mask provider（否则会递归）。
- 同名技能由 registry 分层裁决（近层赢、同层 rank 小者赢），插件不额外覆盖宿主标签。
- 补充发现的来源标记为 `openai-project` / `openai-custom` / `skill-market`，与宿主的 `project-*` / `user-*` / `bundled` 并存。

## Skills 市场

管理页「Skills 市场」页签支持添加**多个**来源；来源列表保存在 `settings.json` 的 `skillMarkets`
字段，每条记录按 `kind + location + ref + path` 计算稳定 id，重复添加同一来源会去重。

| 类型 | 位置写法 | 发现方式 | 安装方式 |
|---|---|---|---|
| Skills 市场（`skills-sh`） | 内置 `https://skills.sh`、`https://skillsmp.com`、`https://tessl.io`；也支持其它 skills.sh 兼容 API 地址 | skills.sh：榜单 `/api/skills/all-time/<page>`、搜索 `/api/search?q=...`；SkillsMP：`/api/v1/skills/search`（必须带关键词）；Tessl：`api.tessl.io/experimental/search`（可留空列出全部） | skills.sh 走 `/api/download/<owner>/<repo>/<skillId>`；SkillsMP / Tessl 条目指向 GitHub 技能目录，按 Contents API 读取后安装 |
| GitHub 技能库（`github`） | `owner/repo` 或 `https://github.com/owner/repo`，可带 `/tree/<ref>/<path>` 限定分支与子目录 | GitHub 仓库树递归找 `SKILL.md`，再读取 frontmatter | 按仓库树下载技能目录下的全部文件 |
| 本地技能库（`local`） | 本机绝对路径目录 | 递归发现 `<任意子目录>/SKILL.md` 与顶层平铺 `<name>.md` | 复制技能目录（或平铺文件转为目录） |

- **安装目标**：统一写入 `<数据目录>/skills/<技能名>/`（技能名取 `SKILL.md` frontmatter 的 `name`），
  安装来源、条目 id 与更新时间记录在 `<数据目录>/skill-installs.json`。目录不存在时由安装动作创建；
  先写临时目录再原子替换，失败时回滚旧目录。
- **来源编辑**：来源卡片可点「编辑」修改显示名称、类型与位置；只改显示名称时来源 id 不变，已安装技能
  的来源展示名会同步更新；修改类型/位置时按新的来源身份重新生成 id。
- **默认市场**：`skills.sh`、`SkillsMP`、`Tessl Registry` 始终出现在来源列表中并标记「默认」，不可编辑
  或移除；老用户已保存的其他来源保持不变，只补上缺失的默认市场。SkillsMP 必须先输入关键词再搜索；
  Tessl 留空会列出全部技能。两者的技能详情、预览与安装通过条目指向的 GitHub 仓库目录读取
  （Contents API），不会拉取整个仓库树。
- **发现与开关**：安装目录由 `openai-skills` 以 `skill-market`（rank 450）来源扫描，自动出现在
  「技能来源」页的「全部来源」与会话技能面板；可在「技能来源」页排除该来源，也可在会话/能力方案中按名开关。
  安装或卸载后 Host 会清扫描缓存并刷新活跃会话的技能目录，`/` 菜单无需刷新页面即可反映变化。
- **分页**：技能列表与「作用域」页共用同一套分页控件——页码与省略号、上一页/下一页、每页 10/20/50 条
  与跳页输入；skills.sh 榜单按需读取远端 200 条页来拼出请求页，搜索一次取最多 200 条后本地分页。
- **冲突与卸载**：同名技能已存在时安装返回 `conflict`，界面弹确认后以 `overwrite: true` 覆盖；
  「重新安装」覆盖同一来源的安装副本。卸载只删除本插件安装目录中的副本，不影响本地技能库或远端来源；
  本地技能库的原始文件不被修改。
- **安全**：市场/库内容是第三方指令文本。下载只写文件、不执行其中的脚本；文件路径拒绝绝对路径、`..`
  与符号链接，单个技能有文件数、单文件大小与总大小上限，响应有大小与超时限制。GitHub 使用公开
  未认证 API（有速率限制），仓库树截断时需在来源 `path` 指定子目录；skills.sh 中非 GitHub 仓库
  来源的条目可浏览、暂不支持下载安装。
- **第三方接口边界**：SkillsMP 使用其公开搜索 API（匿名每日/每分钟有次数限制）；Tessl Registry 使用其
  公开的 `experimental` 搜索接口，后续可能变更。两者都需要从 GitHub 公开仓库读取技能文件，私有仓库
  暂不支持。
- **网络边界**：只有用户显式添加并浏览/安装来源时才会访问对应地址；不向其他方发送插件数据，无遥测。

## 指令来源

DSH 的 `agent-instructions` 按下面的顺序发现指令文件；「指令来源」页面按读取顺序列出这些位置（符号写法、
当前环境的真实路径、是否存在、读取哪些文件名），序号小的先读、范围更宽，序号大的后读、更具体，
内容冲突时后者优先：

| 读取顺序 | 来源 | 位置 | 读取 |
|---|---|---|---|
| 1 | `user-dsh` | `$DSH_HOME/AGENTS.md` | `AGENTS.md` |
| 2 | `user-agents` | `~/.agents/AGENTS.md`（`$DSH_AGENTS_HOME`） | `AGENTS.md` |
| 3 | `project` | `<仓库根>…<cwd>`（从 cwd 向上找到含 `.git` 的目录） | 每层 `AGENTS.md`、`CLAUDE.md`，再 `AGENTS.local.md`、`CLAUDE.local.md` |
| 4 | `session-nested` | 会话内模型经 fs 工具触达的子目录 | 同第 3 条 |
| 5 | `plugin-extra` | 本插件配置 `extraAgentsRoots` + 「指令来源」页面追加的目录 | `AGENTS.md`、`CLAUDE.md`（不递归） |

这些数字是**指令文件的读取序号**（1、2、3…），不是技能来源的 `rank`（100 起、决定同名技能谁胜出），
也不是 system prompt 的「顺序值」（0 / 3050 / 10200）。宿主 `agent-instructions` 没有这两种编号，
顺序只由发现遍历决定，因此不复用、也不仿造它们的取值。

- 用户级两条根与项目链各自算一条指令链，各自计一份 `maxBytes` 预算；同一候选组内容相同只下发一次。
- 与「技能来源」分开成页：指令来源决定往提示词里补哪些指令文件，技能来源决定模型能看到哪些技能。
- 第 5 条是本插件补充的目录：DSH 自己不会读这些位置，由本插件补发——**内容被拼成一条
  `<system-reminder>` 包裹的 durable user 消息**（与宿主注入 `~/.dsh/AGENTS.md` 的形态一致），
  段首同样是 `Instructions from: <绝对路径>`，紧跟在宿主那条指令消息之后。只在首次或内容/文件集合
  变化时发送：变更用 `Updated instructions from:`，删除或被禁用用 `Instructions removed:`，
  不会每轮重复刷。目录必须是存在的绝对路径，保存时校验；部署配置 `extraAgentsRoots` 提供的项只读、
  不可删除。
- **去重合并**：`~/.dsh/AGENTS.md` 可能是指向 `~/.agents/AGENTS.md` 的软链，也可能是内容相同的副本；
  追加目录里同样可能放一份和宿主一样的文件。判定按「真实路径（解析软链）」+「trim 后的内容」两点，
  靠前者赢，同一份只下发一次（宿主自身只在同组内去重，本插件按整条链去重）。会话抽屉里这些文件
  **勾选联动**（勾任意一份=整组启用），且每组**只显示实际下发的那一份**（首领，勾选框就落在这份上，
  分组标题也是它的读取序号；否则同一份内容会在「读取顺序 1」「读取顺序 2」各出现一行）；行尾
  「合并 N 份」小按钮点开可见「实际下发」的那一份与组内其它「不单独下发」的路径——不改变 DSH
  的去重事实，只让它可解释。
- 会话级仍可逐份开关：会话抽屉的 `AGENTS.md` 分区按**读取序号分组**（组头可整组启停），
  取消勾选后该文件（含追加目录的）不再下发。
- **按来源整体排除**：本页每张来源卡片带「排除此来源」勾选，保存到全局设置
  `disabledInstructionSources`。宿主仍会读取这些位置，本插件在每次请求前把这些来源的指令段从
  `agent/pre-step` 注入消息里裁掉（`session-nested` 覆盖不在基线清单里的动态补读路径），模型看不到
  内容；已经进入会话历史的内容不会回溯删除。全局排除优先于会话抽屉与作用域层的逐份勾选：被排除的
  文件在两处显示为不可勾选，取消全局排除后自动恢复。

## 数据与安全

- 数据目录：`$DSH_HOME/prompt-scope/`（默认 `~/.dsh/prompt-scope/`），可用 `storageDir` 覆盖（必须绝对路径，相对路径在加载期报错）。
  - `prompts/<id>.json`、`plans/<id>.json`、`layers/<scope>-<key>.json`、`settings.json`、`skill-installs.json`、`skills/<技能名>/SKILL.md`、`trash/`、`backups/`。
- 全部写入为 `临时文件 + rename` 原子替换，写前保留最近 `maxBackups` 版备份。
- 兼容旧数据：启动时自动把 `presets/` 迁到 `plans/`、层字段 `presetId` 迁到 `planId`、回收站 `preset-*` 引用迁到 `plan-*`；迁移幂等，失败的文件保留并告警；迁移属于数据格式升级，不受 `locked` 只读开关影响。
- `overrides.promptAppend` 仅会话层可写：工作区层/全局层写入会被拒绝（`bad-request`），读取合并时忽略该字段；旧层文件里残留的值不做迁移，按非法数据忽略。
- 不读写 `~/.agents/AGENTS.md`、不修改 profile 的 `cordis.patch.yml`、不向第三方发送插件数据；仅在你添加并浏览/安装 Skills 市场、GitHub 技能库时向对应来源发起读取请求，无遥测。
- 管理路由 `/api/prompt-scope` 挂在宿主共享 `/api` 通道上：Host/Origin 校验 + 浏览器 cookie 认证 + 仅 owner principal 可达。
- 路径参数校验 slug 与目录穿越；不做遥测。

## 配置项

| 字段 | 默认 | 说明 |
|---|---|---|
| `storageDir` | `""` | 数据目录；留空用 `$DSH_HOME/prompt-scope`，必须是绝对路径。自定义到 `$DSH_HOME` 之外时无法确认数据与会话同属一个 Home，已删除会话的识别与清理会降级为「暂时无法确认」 |
| `promptMode` | `append` | 旧版注入方式的兼容回退值；新提示词用档案里的三段 `placement` 配置 |
| `exposeTools` | `false` | 保留位：是否向模型暴露管理工具（当前未实现，见限制） |
| `maxBackups` | `5` | 每个数据文件保留的备份份数（0..100） |
| `locked` | `false` | 只读模式：面板可查看，写操作被拒绝 |
| `ignoreAgentsMd` | `true` | 已废弃（保留兼容）：指令文件改用会话面板的「预览指令」，提示词预览只含 system 段 |
| `sessionCacheMax` | `200` | 会话状态缓存上限（保留位，当前按需读文件） |
| `disabledSkillSources` | `[]` | 从技能目录中排除的来源（如 `user-agents`） |
| `disabledInstructionSources` | `[]` | 从模型可见指令中排除的来源（如 `user-dsh`、`project`） |
| `extraSkillRoots` | `[]` | 追加的用户技能目录（绝对路径） |
| `extraAgentsRoots` | `[]` | 追加的指令文件目录（绝对路径；读取顶层 `AGENTS.md` / `CLAUDE.md`） |
| `pendingSelectionTtlMs` | `120000` | 会话前选择记录的有效期 |

「技能来源」页面把 `skillRoots` / `disabledSkillSources` 写入
`$DSH_HOME/prompt-scope/settings.json`，「指令来源」页面写 `agentsRoots` /
`disabledInstructionSources`：排除项覆盖部署配置，
自定义根追加到 `extraSkillRoots` / `extraAgentsRoots` 之后（去重）；保存时校验绝对路径、
目录存在性与来源标签，并热失效目录。两个页面各自保存自己提交的字段，互不清空。
「Skills 市场」页面把来源列表写入同一份 `settings.json` 的 `skillMarkets` 字段（按字段部分更新，
不会清空其他页签的配置）；来源记录经规范化与去重后保存，本地库目录不要求保存时仍存在。

## 系统提示词定制位

一个人设档案不再只有一个"注入方式"开关，而是**三个可同时配置、各自独立的定制位**。每处有自己的正文（模板变量 `{{cwd}}`、`{{model}}`、`{{provider}}` 等同样支持；`{{model}}`/`{{provider}}` 跟随会话当前模型选择）。

> 本节前半（表格与三个状态）按界面口径描述；「实现机制」一节使用 DSH 内部术语。
> 两者措辞不同是有意的：文档解释机制，界面描述结果，不确定的词以界面为准。

| 位置 | section / order | 可选状态 | 含义 |
|---|---|---|---|
| 人设开头 | `deployment:persona-prefix` / **0** | 不动 / 去掉 / 自定义 | 覆盖 DSH 开头的身份声明（web 部署默认是 `You are a coding agent powered by the {{model}} model.`） |
| 独立段 | `prompt-scope:profile` / **3050** | 不填 / 填 | 插件自有的一段全新系统提示词，位于工具说明之后、MCP 段之前 |
| 人设结尾 | `deployment:persona-suffix` / **10200** | 不动 / 去掉 / 自定义 | 覆盖 DSH 结尾的人设补充说明（默认空） |

- **不动** = 不注册同名段，DSH 原值生效；**去掉** = 注册同名空段，让该位置不发送任何内容；**自定义/填** = 注册同名段，用该位置自己的正文替换原文。
- 三个位置**互不影响、可同时生效**；改动只对当前会话生效，其他会话不变，切回"不动"即自动恢复 DSH 原值。
- 旧版四态 `mode` 在加载时幂等迁移到这套配置（正文进 3050 独立段，按原 mode 设置 0/10200 的去掉状态），行为不变。

## 实现机制

- **系统提示词定制位**：DSH 按 order 装配系统提示词。每个会话可在 agent 作用域同时定制三个独立位置（见上节），各位置文本每次装配实时读取，改动在会话冻结前生效。实现方式均为 `systemPrompt.section()` 同名覆盖：`keep`=不注册（宿主原值生效）、`remove`=同名空段（DSH 侧据此撤回已准入指令，使该位置不再下发内容）、`custom`/`填`=同名段带该位置自己的正文。其余段（身份、工具说明、MCP）不变。编号依据见 `docs/development-guide.md` §2.1 与 §4.4。
- **技能读取**：走 `skills.snapshot({ cwd, scope: scopeParentOf(agent) })`。父 scope 覆盖 global 层与 Agent 预设层（DSH 的全部技能根都在其中），同时避开插件自己在 agent 层注册的 mask provider —— 直接传 `scope: agent` 会读到自己并递归。
- **技能过滤**：agent 作用域注册 skill provider：① 宿主可见技能中被本会话禁用的返回同名 mask 候选（`modelInvocable=false` / `userInvocable=false`）；② DSH 未覆盖的补充目录（cwd 逐层 `.agents/skills`、用户自定义根）作为补充候选返回，并按会话开关决定是否 mask。`dsh-tool-skill` 的目录、`skill` 工具与 `/` 菜单都以该字段为准，因此三处同时过滤，且无需改写宿主提示词。
- **目录缓存失效**：保存/恢复会话能力或修改技能来源后，Host 清扫描缓存、让活跃会话的 skill provider 失效，并发出 `agent-preset/selected`，让 Web Client 丢弃按会话缓存的 `skills/list`，`/` 菜单无需刷新页面即可反映新名单。
- **MCP 过滤**：`system-prompt/assemble` waterfall 将禁用 server 的 `mcp:<server>` 与 `mcp:<server>:tools` 段置空（保留段名以产生撤回写入）；agent scope `tools.restrict({ deny })` 隐藏禁用工具 schema；`tools.guard()` 兜底拒绝被禁工具的调用。面板列举与 deny 名单都按 agent 的父 scope（global + 预设层）视图计算，因此预设层注册的 MCP 也可见、可管，且不会读到本插件自己的 restrict。插件不挂载或卸载宿主已注册的 MCP server；项目 `.mcp.json` 的会话级挂载是显式例外。
- **子 agent 与普通分叉继承**：在 `agent/created` 识别所有派生会话（子 agent、side、rewind，以及顶层普通 fork），若其没有自己的 session 层，则复制直接父会话的 session 层（`planId` + `overrides` + `derived`）；父层已冻结时连同快照与冻结标记一起复制。header 自带 `parentSession` 时直接使用；普通 fork 的 header 不带来源（DSH 0.3.0-rc.2 起），由插件包装运行中的 `sessionData.create`，从 `options.parentSource` 捕获「子会话 → 父会话」，供接管时一次性消费。父会话若本身也是派生会话，创建时已复制过上一层，因此整条链自然传递；子会话之后在冻结前保存配置会写入自己的层并独立。复制发生在 scoped 注册之前，首次装配与 MCP 工具 restrict 即可用。`session.prepare` 的待消费选择只属于顶层新会话，不会被同 cwd 的子 agent 消费。
- **预览**：「预览提示词」把当前草稿随 `preview.prompt` 提交，Host 用 `withDraftConfig()` 在装配期临时按草稿装配（不写会话层），再走真实 `ctx.systemPrompt.assemble({ scope: agent, agent })`，不凭本地配置臆造；`AGENTS.md` 等 durable user 消息从会话历史补入（可关闭）。
- **生命周期**：全部注册走 scope/effect，Agent 卸载与插件卸载时无残留。

## 卸载与清理

```sh
dsh plugin --profile web remove dsh-prompt-scope
```

卸载后数据目录保留但不再加载；在面板中可「清理数据」（需输入确认），或手动删除 `$DSH_HOME/prompt-scope/`。

## 开发

```sh
pnpm install
pnpm run build        # 产出 lib/index.js 与 lib/client.js
pnpm run typecheck
pnpm test             # 契约、存储、合并、Client 契约测试
pnpm run test:client  # 构建后校验 client 产物契约
pnpm run accept       # 真机全量验收（隔离临时 profile，约 2~3 分钟）
```

- `docs/requirements.md`：产品需求书（行为契约与验收依据）。
- `docs/design.md`：技术设计与实现契约（数据模型 / 作用域合并 / scoped 机制 / HTTP op / Client 槽位 / 工程契约）。
- `docs/acceptance.md`：验收标准、自动化检查项、手动步骤、回归记录与发布前检查。
- `docs/development-guide.md`：DSH 机制、可见范围、编号纪律与定制边界（开发指南）。

## 已知限制

- 宿主已注册的 MCP 只做会话级减法（工具 schema / instructions / 调用拦截）；项目 `.mcp.json` 可按会话显式挂载（见上），但不管理 OAuth/凭据，也不改写宿主 MCP 配置。宿主当前可见的 server 才会出现，接入方可能是任意插件或官方连接器。
- `minimal` 这类不挂 `tool-skill` 的预设下，本插件技能勾选不影响模型可见能力。
- 「预览提示词」需要该会话处于运行状态且已被本插件接管（真实装配依赖活跃 Agent 与插件贡献）；未运行会话可预览单个人设档案，或在「作用域」页的工作区层/全局层做层预演（只含本插件贡献的段，不是真实装配）。
- 对话前选择基于内存 pending 记录（同 cwd 新会话先到先得），多并发新建同一工作区会话可能错配，建议一个工作区同一时间只做一个新会话选择。
- `exposeTools`（`pscope_*` 模型工具）为保留位，当前未启用。
- Skills 市场目前支持 skills.sh 兼容市场（内置 skills.sh、SkillsMP、Tessl Registry）、公开 GitHub 仓库
  与本地目录；Skills Directory、LobeHub Skills 等其它平台暂未适配，私有仓库、GitHub 以外的 Git 仓库
  和需要登录凭证的市场暂不支持。GitHub 与 SkillsMP 走未认证 API，频繁刷新可能触发速率限制。
- 市场与技能库内容属于第三方提示词，安装只是把文件放入本插件目录；请只添加可信来源，并按会话开关控制其可见性。
- 配置修改在会话冻结前从下一轮请求生效；冻结后只读。不改写历史消息，不做历史重放。

## License

MIT — 见 LICENSE。Copyright (c) 2026 aaronlei。
