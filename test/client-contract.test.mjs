/**
 * Client 契约测试：不启动宿主与浏览器，只校验源码与产物契约。
 *
 * 覆盖：
 *   1. 中英文字典 key 集合完全一致且非空；
 *   2. `lib/client.js` 存在，loader id 等于包名，只 require baseline 模块；
 *   3. `src/client/index.tsx` 注册声明的槽位名与注册键；
 *   4. `src/client/**` 不含开发机绝对路径、不 import 非 baseline 客户端模块、
 *      样式注入只出现在 apply 路径中（模块体无副作用）。
 *
 * 运行：pnpm test（需要先 `pnpm run build` 产出 lib/client.js）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const packageJson = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const name = packageJson.name;
const clientSource = readFileSync(join(root, "src", "client", "index.tsx"), "utf8");
const sharedSource = readFileSync(join(root, "src", "client", "components", "shared.tsx"), "utf8");
const scopeSource = readFileSync(join(root, "src", "client", "components", "ScopeManager.tsx"), "utf8");
const agentsSource = readFileSync(join(root, "src", "client", "components", "AgentsSources.tsx"), "utf8");
const panelSource = readFileSync(join(root, "src", "client", "components", "SessionPanel.tsx"), "utf8");
const instructionPreviewSource = readFileSync(join(root, "src", "client", "components", "InstructionPreview.tsx"), "utf8");
const apiSource = readFileSync(join(root, "src", "client", "api.ts"), "utf8");
const localeSource = readFileSync(join(root, "src", "client", "locale.ts"), "utf8");
const stylesSource = readFileSync(join(root, "src", "client", "styles.ts"), "utf8");
const marketSource = readFileSync(join(root, "src", "client", "components", "SkillsMarket.tsx"), "utf8");
const pagerSource = readFileSync(join(root, "src", "client", "pager.ts"), "utf8");
const pagerComponentSource = readFileSync(join(root, "src", "client", "components", "Pager.tsx"), "utf8");
const bundlePath = join(root, "lib", "client.js");

/** 从 locale.ts 里提取某个字典对象声明的 key 集合。 */
function localeKeys(variable) {
	const pattern = new RegExp(`export const ${variable}: Record<string, string> = \\{([\\s\\S]*?)\\n\\};`);
	const match = pattern.exec(localeSource);
	assert.notEqual(match, null, `missing locale dictionary: ${variable}`);
	const keys = new Set();
	const keyPattern = /^\s*(?:"([^"]+)"|([A-Za-z_$][\w$]*))\s*:/gm;
	for (const keyMatch of match[1].matchAll(keyPattern)) keys.add(keyMatch[1] ?? keyMatch[2]);
	return keys;
}

test("locale: 中英文字典 key 完全一致", () => {
	const zh = localeKeys("zh");
	const en = localeKeys("en");
	assert.ok(zh.size > 80, `zh 字典过小：${zh.size}`);
	assert.deepEqual([...zh].sort(), [...en].sort());
});

test("locale: 文案值非空且保留占位符", () => {
	for (const variable of ["zh", "en"]) {
		const keys = localeKeys(variable);
		for (const key of keys) assert.ok(key.length > 0);
	}
	assert.ok(localeSource.includes("{count}"), "缺少 count 占位符");
});

test("client bundle: 产物存在且 loader id 等于包名", () => {
	assert.ok(existsSync(bundlePath), "lib/client.js 不存在，请先运行 pnpm run build");
	const bundle = readFileSync(bundlePath, "utf8");
	assert.ok(bundle.includes("window.__ModuleLoader__.load("), "bundle 未使用 __ModuleLoader__.load 交接");
	const idMatch = /window\.__ModuleLoader__\.load\(\{\s*[\s\S]*?id:\s*("([^"]*)"|'([^']*)')/.exec(bundle);
	assert.notEqual(idMatch, null, "bundle 缺少 loader id");
	assert.equal(idMatch[2] ?? idMatch[3], name);
});

test("client bundle: 只 require baseline 模块", () => {
	const bundle = readFileSync(bundlePath, "utf8");
	const required = new Set([...bundle.matchAll(/require\("([^"]+)"\)/g)].map((match) => match[1]));
	for (const spec of required) {
		assert.ok(["react", "react/jsx-runtime"].includes(spec), `非 baseline 模块：${spec}`);
	}
});

test("client 注册: 五处槽位与注册键声明齐全", () => {
	assert.match(clientSource, /name:\s*"sidebar\.panellist",\s*id:\s*ID/, "主侧栏 sidebar.panellist 入口缺失");
	assert.match(clientSource, /name:\s*"sidebar\.panellist"[\s\S]*?label:\s*\(\)\s*=>\s*t\("title"\)/, "主侧栏入口缺少动态标签");
	assert.match(clientSource, /name:\s*"main",\s*key:\s*ID/, "main 主面板注册缺失");
	assert.match(clientSource, /name:\s*"plugins\.bundle\.config",\s*key:\s*ID/, "plugins.bundle.config 注册缺失");
	assert.match(clientSource, /name:\s*"conversation\.input\.left",\s*id:\s*ID/, "conversation.input.left 注册缺失");
	assert.match(clientSource, /name:\s*"shell\.overlay",\s*id:\s*ID/, "shell.overlay 注册缺失");
	assert.match(clientSource, /locale:\s*NS/, "槽位未绑定 locale 命名空间");
});

test("管理页签: 统一容器与九页签介绍", () => {
	assert.match(sharedSource, /export function TabPage\(/, "缺少页签共用的容器组件");
	// 介绍文案从页签下方的灰色横条移到页头描述，仍由统一的 introKey 渲染。
	assert.match(clientSource, /t\(activeTab\.introKey\)/, "页头未统一渲染当前页签的介绍文案");
	assert.equal((clientSource.match(/introKey:\s*"/g) ?? []).length, 9, "并非九个页签都配置了介绍文案");
	for (const key of ["tab.intro.prompts", "tab.intro.plans", "tab.intro.scopes", "agents.hint", "sources.hint", "market.hint", "mcp.hint", "pluginTools.hint", "tab.intro.trash"]) {
		assert.ok(localeSource.includes(`"${key}"`), `缺少介绍文案：${key}`);
	}
	// 「指令来源」独立成页：注入的指令文件与技能发现是两件事，页签排在「技能来源」左侧。
	assert.match(clientSource, /id: "agents"[\s\S]{0,200}?id: "sources"/, "指令来源页签未排在技能来源左侧");
	// 「Skills 市场」跟在技能来源右侧，MCP 在其后。
	assert.match(clientSource, /id: "sources"[\s\S]{0,260}?id: "market"/, "Skills 市场页签未排在技能来源右侧");
	assert.match(clientSource, /id: "market"[\s\S]{0,260}?id: "mcp"/, "Skills 市场页签未排在 MCP 左侧");
	// 「插件工具」独立成页，排在 MCP 右侧，不与 MCP 混在一起。
	assert.match(clientSource, /id: "mcp"[\s\S]{0,200}?id: "tools"/, "插件工具页签未排在 MCP 右侧");
});

test("Skills 市场: 来源管理与安装/卸载入口齐全", () => {
	assert.match(marketSource, /marketApi\.catalog\(/, "Skills 市场页未调用 market.catalog");
	assert.match(marketSource, /marketApi\.install\(/, "Skills 市场页未调用 market.install");
	assert.match(marketSource, /marketApi\.uninstall\(/, "Skills 市场页未调用 market.uninstall");
	assert.match(marketSource, /settingsApi\.save\(\{ skillMarkets/, "来源列表未通过 settings.save 的 skillMarkets 保存");
	assert.match(marketSource, /ConfirmDialog/, "覆盖安装/卸载未要求二次确认");
	assert.match(marketSource, /<Pager/, "Skills 市场未复用共享分页控件");
	assert.match(marketSource, /onClick=\{\(\) => startEdit\(source\)\}/, "来源卡片缺少编辑入口");
	assert.match(marketSource, /submitSource\(/, "编辑来源未回写 skillMarkets");
});

test("指令来源: 列出宿主默认读取位置，且不提供来源级排除", () => {
	// 与「技能来源」同一套卡片版式，但宿主照读，所以不能有排除勾选。
	assert.match(agentsSource, /instructionSources/, "指令来源页未渲染宿主来源表");
	assert.match(agentsSource, /agents\.sourcesTitle/, "缺少来源表标题");
	assert.match(agentsSource, /dps-sourceCardActive/, "来源卡片未沿用技能来源的高亮样式");
	assert.doesNotMatch(agentsSource, /sources\.exclude/, "指令来源页不应提供来源级排除（宿主照读这些位置）");
});

test("作用域文案: 优先级不重复，分组头与其它页签同版式", () => {
	// 合并优先级只写在页签介绍里：工具栏曾再重复一遍，且用的是英文层级名。
	assert.ok(!localeSource.includes("\"scope.priority\""), "合并优先级不应再有独立文案键");
	assert.match(localeSource, /"tab\.intro\.scopes": "[^"]*会话 > 工作区 > 全局/, "页签介绍应说明合并优先级");
	assert.doesNotMatch(localeSource, /合并优先级：(?:session|workspace|global)/, "中文文案仍含英文层级名");
	// 分组标题 + 一句话说明，与「技能来源」「MCP」页签用同一套 h3 版式。
	assert.match(scopeSource, /dps-panelSectionTitle/, "作用域分组缺少 h3 标题");
	assert.match(
		scopeSource,
		/t\("scope\.itemTitle", \{ scope: t\(SCOPE_LABEL_KEY\[activeScope\]\) \}\)/,
		"分组标题未用本地化层级名",
	);
	assert.match(
		scopeSource,
		/<div className="dps-hint">\{t\(GROUP_HINT_KEY\[activeScope\]\)\}<\/div>/,
		"分组说明未紧跟在标题下方",
	);
});

test("作用域列表: 标签切换、会话标题、紧凑行与分页", () => {
	assert.match(scopeSource, /dps-scopeTabs/, "作用域列表未使用标签切换");
	assert.match(scopeSource, /SCOPE_ORDER\.map\(/, "未按层级生成标签");
	assert.match(scopeSource, /dps-scopeRowLine/, "记录未使用两行紧凑布局");
	assert.match(scopeSource, /<Pager/, "作用域列表未复用共享分页控件");
	assert.match(pagerSource, /export function buildPages\(/, "共享分页缺少页码序列生成");
	assert.match(pagerComponentSource, /className="dps-scopePager"/, "共享分页未沿用现有分页样式");
	assert.match(pagerComponentSource, /onPageSizeChange/, "共享分页缺少每页条数选择");
	assert.match(pagerComponentSource, /t\("pager\.jumpTo"\)/, "共享分页缺少跳页输入");
	assert.match(scopeSource, /useSessionList\(sessions\)/, "未订阅宿主会话列表");
	assert.match(scopeSource, /openSession\(key\)/, "会话层未接入打开会话回调");
	assert.match(scopeSource, /workspaceByPath\.get\(/, "工作区层未匹配宿主工作区");
	assert.match(scopeSource, /openWorkspaceFor\(workspace\.workspaceId\)/, "工作区层未接入打开工作区回调");
	assert.match(scopeSource, /boundSessionIds\.has\(key\)/, "未标记已接管会话");
	// 接管状态只有持续超阈值才算故障：瞬时未接管是宿主串行派发的正常时序。
	assert.match(scopeSource, /liveOnlySessionIds\.has\(key\)/, "未标记持续未接管的会话");
	assert.match(scopeSource, /useStaleLiveOnly/, "缺少持续未接管的阈值判定");
	assert.match(scopeSource, /TAKEOVER_FAILURE_MS/, "未定义接管失败阈值");
	// 会话层由插件建档；建档失败时仍要有兜底行，不能让已接管会话从列表消失。
	assert.match(scopeSource, /kind:\s*"live"/, "未把建档失败的已接管会话并入列表");
	assert.match(scopeSource, /dps-scopeRowLive/, "未区分无层文件的会话行");
	// 会话层不能手工新建：作用域由入口决定（工作区页签 / 全局「+」），表单不再提供下拉。
	assert.doesNotMatch(scopeSource, /<Select\s+value={draft\.scope}/, "编辑表单仍可切换作用域");
	assert.doesNotMatch(
		scopeSource,
		/SCOPE_ORDER\.map\(\s*\(scope\)\s*=>\s*\(\s*<option/,
		"表单仍在用包含 session 的全量作用域列表",
	);
	assert.doesNotMatch(scopeSource, /scope\.knownSessions/, "「已知会话」选择器应已移除");
	assert.match(scopeSource, /emptyDraft\("workspace"\)/, "工作区层入口未固定在 workspace");
	assert.match(scopeSource, /emptyDraft\("global"\)/, "全局层入口未固定在 global");

	// 回归：「建档失败」徽标只能出现在无层文件的行（live 兜底行）。
	// 判据必须是 layer === undefined，写成 live === undefined 会让所有正常行都误报。
	assert.doesNotMatch(
		scopeSource,
		/live === undefined \? null : \(\s*<span className="dps-scopeBadge"/,
		"「建档失败」徽标判据写反：应以 layer === undefined 为准",
	);
	assert.match(scopeSource, /layer === undefined \? \(\s*<span className="dps-scopeBadge"/, "缺少以 layer 为准的建档失败徽标");

	// 会话层不再提供行内编辑/清除：唯一入口是打开会话，在「提示词与能力」浮层里改。
	assert.match(scopeSource, /scope === "session" \? null :/, "会话行仍提供行内编辑按钮");
	assert.doesNotMatch(scopeSource, /emptyDraftOfSession/, "会话行内建草稿的入口应已移除");
	// 工作区/全局层仍需要编辑与清除；全局层只有一份，创建入口是居中的「+」。
	assert.match(scopeSource, /\{t\("edit"\)\}/, "工作区/全局层的编辑按钮丢失");
	assert.match(scopeSource, /t\("scope\.clear"\)/, "工作区/全局层的清除按钮丢失");
	assert.match(scopeSource, /dps-globalCreate/, "全局层缺省时缺少居中「+」创建入口");
	assert.doesNotMatch(scopeSource, /activeScope === "session" \? null :/, "全局页签仍挂着「新增作用域层」按钮");

	// 列表按更新时间倒序：后端按 key 字典序返回，会话 key 是随机 UUID，对用户无意义。
	assert.match(scopeSource, /updatedDesc/, "缺少按更新时间排序的比较函数");
	assert.match(scopeSource, /right\.updatedAt\.localeCompare\(left\.updatedAt\)/, "排序方向不是倒序");
	// 时间列必须标清楚含义：它是配置写入时间，不是会话最近对话时间（易误读）。
	assert.match(scopeSource, /scope\.configUpdatedAt/, "会话行未标注时间为「配置更新于」");
	assert.match(scopeSource, /scope\.configUpdatedAtHint/, "缺少配置更新时间与对话时间的区分说明");
	// sort 必须跟在 filter 之后：filter 返回新数组，原地排序才不会污染 data.layers。
	assert.match(scopeSource, /\.filter\([\s\S]{0,80}?\)\s*\n?\s*\.sort\(updatedDesc\)/, "sort 未跟在 filter 之后，可能原地修改原始层列表");
});

test("指令预览: 独立按钮与独立 op，不与提示词预览混用", () => {
	assert.match(panelSource, /session\.instructionPreview/, "会话面板缺少「预览指令」按钮");
	assert.match(panelSource, /<InstructionPreview/, "会话面板未挂载指令预览弹窗");
	assert.match(instructionPreviewSource, /previewInstructions/, "指令预览组件未调用 preview.instructions");
	assert.match(apiSource, /postOp\("preview\.instructions"/, "缺少 preview.instructions op 声明");
	// 提示词预览只做 system 段，不再塞 agent-instructions 段。
	assert.doesNotMatch(instructionPreviewSource, /agent-instructions:/, "指令预览不应复用提示词段名");
});

test("client 注册: 数据访问只走 postOp(/api/prompt-scope)", () => {
	assert.ok(apiSource.includes("API_URL"), "api.ts 未集中定义端点");
	assert.match(apiSource, /postOp\("prompt\.list"/);
	assert.match(apiSource, /postOp\("session\.state"/);
	assert.match(apiSource, /postOp(?:<[^>]*>)?\("preview\.prompt"/);
	for (const op of ["overview", "session.prepare", "session.pending", "catalog.skills", "catalog.mcp", "preview.instructions"]) {
		assert.ok(apiSource.includes(`"${op}"`), `缺少 op 声明：${op}`);
	}
});

test("styles: CSS 注入函数存在且模块体无副作用", () => {
	assert.match(stylesSource, /export function injectStyles\(\)/, "缺少 injectStyles 导出");
	assert.ok(stylesSource.includes("data-plugin-css"), "缺少样式标签幂等标识");
	// 颜色必须经宿主主题变量并带回退；当前 DSH 用 --dsw-alias-* 语义层，旧版是 --dsh-color-*。
	assert.match(stylesSource, /var\(--ds(?:h|w)-[a-z0-9-]+,\s*#[0-9a-f]{3,8}\)/, "颜色未提供主题变量回退");
	assert.match(stylesSource, /\.dps-settings\s*\{[^}]*overflow-y:\s*auto/, "管理面板缺少纵向滚动容器");
	assert.match(
		stylesSource,
		/\.dps-scopeTabActive \.dps-scopeTabCountOrphan/,
		"选中页签的主色覆盖了孤儿计数的告警色",
	);
	assert.match(clientSource, /ctx\.effect\(\(\)\s*=>\s*injectStyles\(\)/, "样式注入未放在 apply() 的 effect 内");
});

test("src/client: 无绝对路径、无越界依赖", () => {
	const files = [];
	const walk = (dir) => {
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			const full = join(dir, entry.name);
			if (entry.isDirectory()) walk(full);
			else if (/\.(?:ts|tsx)$/.test(entry.name)) files.push(full);
		}
	};
	walk(join(root, "src", "client"));
	assert.ok(files.length >= 10, `client 源码文件过少：${files.length}`);
	for (const file of files) {
		const text = readFileSync(file, "utf8");
		assert.ok(!/\/(?:root|home|Users)\//.test(text), `${file} 含开发机绝对路径`);
		assert.ok(!/complete:\s*true/.test(text), `${file} 不应默认使用 complete: true`);
		assert.ok(!/from\s+["']react-dom/.test(text), `${file} 不允许 import react-dom`);
		assert.ok(!/from\s+["']@deepseek-ai\//.test(text), `${file} 不允许 import @deepseek-ai/*`);
		const mayFetch = file.endsWith("api.ts");
		assert.ok(!/\bfetch\s*\(/.test(text) || mayFetch, `${file} 应通过 api.ts 访问 Host`);
	}
});
