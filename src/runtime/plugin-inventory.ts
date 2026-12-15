/**
 * 插件工具来源：把宿主上「非 MCP」的工具归属到具体包。
 *
 * 宿主工具注册表不记录「工具由哪个插件注册」，`ToolDefinition` 也没有 owner 字段。
 * 因此这里还原来源，优先级从高到低：
 *   0. 运行时捕获（`tool-provenance.ts` 包装 `ctx.tools.register()`，记录调用方
 *      Loader 入口名）与已安装包源码里的工具声明对象扫描；
 *      两者只覆盖能从注册点或声明点确认的归属。
 *   1. 扫描 `$DSH_HOME/profiles/<profile>/package.json` 的 `dsh.profile.bundles`，
 *      得到用户安装的插件包；
 *   2. 扫描 DSH 自身的安装目录（`@deepseek-ai/dsh/node_modules/@deepseek-ai/*`），
 *      得到随发行版内置的包——`list_mcp` 这类核心工具就在这里，不在 profile 清单里；
 *   3. 归属判定，按可靠性从高到低：
 *      a. DSH 构建期生成的 `docs/tool-catalog.md`（只覆盖 shipped 工具）；
 *      b. 包名与工具组规范化匹配（`dsh-mcp-connector` ↔ `mcp_connector`），
 *         整串对不上时只拿组名首段与包名对齐，不做任意方向的子串包含；
 *      c. 领域词根匹配：包名里的专有词出现在工具名首段（`blender_*` ↔ `dsh-blender-plugin`）。
 *         第三方插件的包名普遍带 `-plugin`，工具名前缀才是它能被识别的唯一依据；
 *      d. 包内 JS 文本里找工具名字面量（核心工具名通常是字面量）。
 *
 * 匹配仍是启发式的，界面必须同时展示包名、版本、安装目录与工具清单，
 * 让用户能自己判断这个来源是什么，而不是只看到一个缩写。
 *
 * @module dsh-prompt-scope/runtime/plugin-inventory
 */
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { resolveDshHome } from "@deepseek-ai/dsh-home-paths";
import { pluginToolGroupOf } from "../plugin-tools.ts";
import type { ToolProvenanceLookup } from "./tool-provenance.ts";
import { scanToolNames } from "./tool-scan.ts";
import type { PluginToolItem, PluginToolSourceItem, SessionRuntimeLike, ToolDefinitionLike } from "./types.ts";

/** 包来源：用户 profile 安装的插件，或 DSH 发行版自带。 */
export type PluginOrigin = "profile" | "dsh";

/** 已安装包（插件或 DSH 内建）。 */
export interface InstalledPluginInfo {
	/** npm 包名（如 `dsh-mcp-connector`、`@deepseek-ai/dsh-tool-mcp`）。 */
	packageName: string;
	version?: string;
	description?: string;
	/** 包目录。 */
	path: string;
	/** 来源：profile 插件 / DSH 内建。 */
	origin: PluginOrigin;
}

/** 包清单缓存：profile 与安装目录在运行中基本不变，不必每次打开面板都扫盘。 */
const CACHE_TTL_MS = 30_000;
let cache: { at: number; items: InstalledPluginInfo[] } | undefined;

/** 包内 JS 文本缓存：同一轮里多个工具组会反复查同一批包。 */
const textCache = new Map<string, string>();

/** DSH 工具目录的「工具名 → 包名」映射缓存。 */
let catalogCache: Map<string, string> | undefined;

/** 已安装包源码扫描出的「工具名 → 包名」缓存。 */
let staticOwnersCache: { at: number; signature: string; owners: Map<string, string> } | undefined;

/**
 * 列出已安装包：profile 插件 + DSH 发行版自带包。
 *
 * 同一包在多个 profile 里出现时只保留第一份：展示用途下安装目录取任一 profile
 * 的真实路径都成立。
 *
 * @returns 去重后的包，按包名排序。
 */
export function listInstalledPlugins(): InstalledPluginInfo[] {
	if (cache !== undefined && Date.now() - cache.at < CACHE_TTL_MS) return cache.items;
	const found = new Map<string, InstalledPluginInfo>();
	for (const item of scanProfiles()) found.set(item.packageName, item);
	// profile 插件优先保留：它们的路径对用户更可核查；DSH 内建只补缺。
	for (const item of scanDshInstall()) {
		if (!found.has(item.packageName)) found.set(item.packageName, item);
	}
	const items = [...found.values()].sort((left, right) => left.packageName.localeCompare(right.packageName));
	cache = { at: Date.now(), items };
	return items;
}

/** 清空缓存；设置变化或测试用。 */
export function resetPluginInventoryCache(): void {
	cache = undefined;
	catalogCache = undefined;
	staticOwnersCache = undefined;
	textCache.clear();
}

/** 扫描 `$DSH_HOME/profiles` 下所有 profile 的 bundle 清单。 */
function scanProfiles(): InstalledPluginInfo[] {
	const profilesDir = join(resolveDshHome(), "profiles");
	if (!existsSync(profilesDir)) return [];
	const found: InstalledPluginInfo[] = [];
	const seen = new Set<string>();
	for (const profile of safeList(profilesDir)) {
		const profileDir = join(profilesDir, profile);
		const manifest = readJson(join(profileDir, "package.json"));
		for (const packageName of readBundles(manifest)) {
			if (seen.has(packageName)) continue;
			const dir = profilePackageDir(profileDir, packageName);
			if (dir === undefined) continue;
			const pkg = readJson(join(dir, "package.json"));
			if (pkg === undefined) continue;
			seen.add(packageName);
			found.push(toInstalled(packageName, dir, pkg, "profile"));
		}
	}
	return found;
}

/**
 * 扫描 DSH 自身的安装目录。
 *
 * 入口取 `process.argv[1]`（`dsh web` 的 CLI 文件），向上找到 `name` 为
 * `@deepseek-ai/dsh` 的包目录，再列它 `node_modules/@deepseek-ai/*`。
 *
 * @returns DSH 自带的包；找不到安装目录时为空列表。
 */
function scanDshInstall(): InstalledPluginInfo[] {
	const root = dshPackageDir();
	if (root === undefined) return [];
	const scopeDir = join(root, "node_modules", "@deepseek-ai");
	const found: InstalledPluginInfo[] = [];
	for (const name of safeList(scopeDir)) {
		// 客户端 UI 包不注册模型工具，且渲染代码里会出现大量工具名字符串（工具调用树、
		// 参数面板），参与文本匹配会把 `read_file` 之类误配到渲染器上。
		if (name.startsWith("dsh-client-")) continue;
		const packageName = `@deepseek-ai/${name}`;
		const dir = join(scopeDir, name);
		const pkg = readJson(join(dir, "package.json"));
		if (pkg === undefined) continue;
		found.push(toInstalled(packageName, dir, pkg, "dsh"));
	}
	return found;
}

/**
 * 解析 profile 里某个 bundle 的安装目录。
 *
 * pnpm 布局下 scoped 包未必有顶层 `node_modules/@scope/name` symlink，
 * 只在 `node_modules/.pnpm/@scope+name@<version>/node_modules/@scope/name`。
 *
 * @param profileDir - profile 目录。
 * @param packageName - 包名。
 * @returns 包目录；两种布局都不存在时返回 undefined。
 */
function profilePackageDir(profileDir: string, packageName: string): string | undefined {
	const direct = join(profileDir, "node_modules", packageName);
	if (existsSync(join(direct, "package.json"))) return direct;
	const pnpmDir = join(profileDir, "node_modules", ".pnpm");
	const prefix = `${packageName.replace("/", "+")}@`;
	for (const entry of safeList(pnpmDir)) {
		if (!entry.startsWith(prefix)) continue;
		const dir = join(pnpmDir, entry, "node_modules", packageName);
		if (existsSync(join(dir, "package.json"))) return dir;
	}
	return undefined;
}

/**
 * 找 DSH 自身的安装目录，多路兜底。
 *
 * 1. `process.argv[1]`：`dsh` 的 bin 是 npm 生成的 symlink
 *    （`.../bin/dsh` → `.../@deepseek-ai/dsh/lib/bin.js`），必须先 realpath；
 * 2. `process.execPath` 的全局安装位：`<prefix>/bin/node` → `<prefix>/lib/node_modules/@deepseek-ai/dsh`。
 *
 * 任一路径能向上找到 `name` 为 `@deepseek-ai/dsh` 的 `package.json` 即命中。
 */
function dshPackageDir(): string | undefined {
	const starts: string[] = [];
	const argv = process.argv[1];
	if (typeof argv === "string" && argv !== "") {
		try {
			starts.push(realpathSync(argv));
		}
		catch {
			starts.push(argv);
		}
	}
	starts.push(join(dirname(process.execPath), "..", "lib", "node_modules", "@deepseek-ai", "dsh"));
	for (const start of starts) {
		const found = findDshPackage(start);
		if (found !== undefined) return found;
	}
	return undefined;
}

/** 从文件或目录向上找 `@deepseek-ai/dsh` 包根。 */
function findDshPackage(start: string): string | undefined {
	let dir = start;
	try {
		if (statSync(start).isFile()) dir = dirname(start);
	}
	catch {
		dir = dirname(start);
	}
	for (let depth = 0; depth < 8; depth += 1) {
		const pkg = readJson(join(dir, "package.json"));
		if (pkg?.name === "@deepseek-ai/dsh") return dir;
		const parent = dirname(dir);
		if (parent === dir) break;
		dir = parent;
	}
	return undefined;
}

/** 组装包信息。 */
function toInstalled(
	packageName: string,
	dir: string,
	pkg: Record<string, unknown>,
	origin: PluginOrigin,
): InstalledPluginInfo {
	return {
		packageName,
		...(typeof pkg.version === "string" ? { version: pkg.version } : {}),
		...(typeof pkg.description === "string" ? { description: pkg.description } : {}),
		path: dir,
		origin,
	};
}

/** 读目录项；不可读时返回空列表。 */
function safeList(dir: string): string[] {
	try {
		return readdirSync(dir, { withFileTypes: true })
			.filter((entry) => entry.isDirectory())
			.map((entry) => entry.name);
	}
	catch {
		return [];
	}
}

/** 读 JSON 对象；文件缺失、损坏或不是对象时返回 undefined。 */
function readJson(file: string): Record<string, unknown> | undefined {
	try {
		const value: unknown = JSON.parse(readFileSync(file, "utf8"));
		return typeof value === "object" && value !== null && !Array.isArray(value)
			? value as Record<string, unknown>
			: undefined;
	}
	catch {
		return undefined;
	}
}

/** 从 profile 清单的 `dsh.profile.bundles` 取包名列表。 */
function readBundles(manifest: Record<string, unknown> | undefined): string[] {
	const dsh = manifest?.dsh;
	if (typeof dsh !== "object" || dsh === null) return [];
	const profile = (dsh as Record<string, unknown>).profile;
	if (typeof profile !== "object" || profile === null) return [];
	const bundles = (profile as Record<string, unknown>).bundles;
	if (!Array.isArray(bundles)) return [];
	return bundles.filter((item): item is string => typeof item === "string" && item !== "");
}

/**
 * 包名/组名的规范化键：去掉 scope 与 `dsh-` 前缀，只保留小写字母数字。
 *
 * `@deepseek-ai/dsh-tool-mcp` → `toolmcp`，`dsh-mcp-connector` → `mcpconnector`，
 * `mcp_connector` → `mcpconnector`。
 */
export function pluginKeyOf(value: string): string {
	return value
		.toLowerCase()
		.replace(/^@[^/]+\//, "")
		.replace(/^dsh-/, "")
		.replace(/[^a-z0-9]/g, "");
}

/** 包内 JS 文本（`lib` / `dist` / `src` 下两层，总量上限 4 MB）。 */
function packageText(dir: string): string {
	const cached = textCache.get(dir);
	if (cached !== undefined) return cached;
	let text = "";
	for (const rootName of ["lib", "dist", "src"]) {
		const root = join(dir, rootName);
		if (!existsSync(root)) continue;
		for (const file of jsFiles(root, 2)) {
			try {
				text += readFileSync(file, "utf8");
			}
			catch {
				/* 读不到就跳过：归属只是展示信息。 */
			}
			if (text.length > 4_000_000) break;
		}
		if (text.length > 4_000_000) break;
	}
	textCache.set(dir, text);
	return text;
}

/** 递归收集 JS 文件。 */
function jsFiles(dir: string, depth: number): string[] {
	const out: string[] = [];
	let entries;
	try {
		entries = readdirSync(dir, { withFileTypes: true });
	}
	catch {
		return out;
	}
	for (const entry of entries) {
		const full = join(dir, entry.name);
		if (entry.isFile() && /\.(?:m?js|cjs)$/.test(entry.name)) out.push(full);
		else if (entry.isDirectory() && depth > 0) out.push(...jsFiles(full, depth - 1));
	}
	return out;
}

/**
 * 扫描 profile 插件包内的工具声明对象字面量，建立工具名到包的对应关系。
 *
 * 只收录在已安装包中唯一的名字：同一工具名出现在多个包里时放弃静态归属，
 * 留给运行时捕获与现有启发式判定。DSH 自带包由工具目录负责，不参与扫描。
 *
 * @param packages - 已安装包（profile + DSH 内建）。
 * @returns 工具名 → 包名。
 */
function staticToolOwners(packages: readonly InstalledPluginInfo[]): Map<string, string> {
	const candidates = packages.filter((pkg) => pkg.origin === "profile");
	const signature = candidates.map((pkg) => `${pkg.packageName}@${pkg.path}`).join("|");
	if (staticOwnersCache !== undefined
		&& staticOwnersCache.signature === signature
		&& Date.now() - staticOwnersCache.at < CACHE_TTL_MS) {
		return staticOwnersCache.owners;
	}
	const ownersByName = new Map<string, string | null>();
	for (const pkg of candidates) {
		const text = packageText(pkg.path);
		if (text === "") continue;
		for (const name of scanToolNames(text)) {
			const existing = ownersByName.get(name);
			if (existing === undefined) ownersByName.set(name, pkg.packageName);
			else if (existing !== pkg.packageName) ownersByName.set(name, null);
		}
	}
	const owners = new Map<string, string>();
	for (const [name, owner] of ownersByName) {
		if (owner !== null) owners.set(name, owner);
	}
	staticOwnersCache = { at: Date.now(), signature, owners };
	return owners;
}

/**
 * 解析 DSH 自带的 `docs/tool-catalog.md`：「模型可见工具名 → 提供包」。
 *
 * 这张表由 DSH 构建期生成，覆盖 shipped 工具（`list_mcp_resources`、`read`、
 * `bash` 等），比包内文本扫描可靠得多。
 *
 * @returns 工具名 → 包名；无安装目录或文档缺失时返回 undefined。
 */
function dshToolCatalog(): Map<string, string> | undefined {
	if (catalogCache !== undefined) return catalogCache.size === 0 ? undefined : catalogCache;
	const root = dshPackageDir();
	if (root === undefined) {
		catalogCache = new Map();
		return undefined;
	}
	let text = "";
	for (const file of ["docs/tool-catalog.md", "docs/tool-catalog.zh.md"]) {
		try {
			text = readFileSync(join(root, file), "utf8");
			break;
		}
		catch {
			/* 试下一个语言版本 */
		}
	}
	const map = new Map<string, string>();
	for (const line of text.split("\n")) {
		if (!line.startsWith("| `@")) continue;
		const cells = line.split("|").map((cell) => cell.trim());
		const packageName = cells[1]?.replaceAll("`", "");
		if (packageName === undefined || !packageName.startsWith("@deepseek-ai/")) continue;
		for (const match of cells[2]?.matchAll(/`([^`]+)`/g) ?? []) map.set(match[1], packageName);
	}
	catalogCache = map;
	return map.size === 0 ? undefined : map;
}

/** 包名是否像工具包（`@deepseek-ai/dsh-tool-*` / `-tool-`）。 */
function isToolPackage(pkg: InstalledPluginInfo): boolean {
	return pkg.packageName.includes("-tool-") || pkg.packageName.endsWith("-tool");
}

/**
 * 包名里不构成领域的通用词：出现在包名中不代表该包提供了同名工具。
 *
 * `apply_patch` 这类工具名很容易被 `dsh-app` 的 `app` 抢走，
 * `session` 这类词又会让 `blender_session` 误配到 `dsh-session`。
 */
const GENERIC_WORDS = new Set([
	"dsh", "plugin", "plugins", "bundle", "bundles", "app", "apps",
	"tool", "tools", "client", "ui", "extension", "extensions", "server", "servers",
]);

/**
 * 包名里的领域词根：去掉 scope 与通用词后长度 ≥ 4 的词。
 *
 * `dsh-blender-plugin` → `["blender"]`，`@huai_xin/dsh-workbuddy` → `["workbuddy"]`。
 * 长度下限用于排除 `mcp`、`web`、`app` 这类过短、跨包重名的词。
 *
 * @param packageName - npm 包名。
 * @returns 领域词根（小写）。
 */
export function domainWordsOf(packageName: string): string[] {
	return packageName
		.replace(/^@[^/]+\//, "")
		.split(/[-_.+@/]+/)
		.map((word) => word.toLowerCase())
		.filter((word) => word.length >= 4 && !GENERIC_WORDS.has(word));
}

/** 词字符判定。 */
function isWordChar(char: string): boolean {
	return char !== "" && /[A-Za-z0-9_]/.test(char);
}

/** 文本里是否出现独立词（前后不是字母/数字/下划线）。 */
function containsToken(text: string, token: string): boolean {
	let from = 0;
	for (;;) {
		const index = text.indexOf(token, from);
		if (index < 0) return false;
		const before = index === 0 ? "" : (text[index - 1] ?? "");
		const after = text[index + token.length] ?? "";
		if (!isWordChar(before) && !isWordChar(after)) return true;
		from = index + 1;
	}
}

/**
 * 为一个工具组匹配包。
 *
 * 顺序：捕获/静态扫描的归属 → DSH 工具目录精确映射 → 包名规范化匹配（精确 / 组名首段对齐）→
 * 领域词根匹配（`blender_*` ↔ `dsh-blender-plugin`）→
 * 包内 JS 文本独立词匹配（优先工具包，兜底动态注册）。
 *
 * @param group - 工具名分组（`pluginToolGroupOf` 的结果）。
 * @param tools - 该组下的完整工具名。
 * @param packages - 已安装包（profile + DSH 内建）。
 * @param provenance - 运行时捕获与包源码扫描得到的归属；缺省时跳过这一层。
 * @returns 匹配到的包；没有把握时返回 undefined。
 */
export function matchInstalledPlugin(
	group: string,
	tools: readonly string[],
	packages: readonly InstalledPluginInfo[],
	provenance?: ToolProvenanceLookup,
): InstalledPluginInfo | undefined {
	// 0) 运行时捕获或包源码扫描的精确归属，优先于任何名称猜测。
	if (provenance !== undefined) {
		for (const name of tools) {
			const packageName = provenance.packageOf(name);
			if (packageName === undefined) continue;
			const hit = packages.find((pkg) => pkg.packageName === packageName);
			if (hit !== undefined) return hit;
		}
	}
	// 1) DSH 工具目录是权威映射，优先于任何猜测。
	const catalog = dshToolCatalog();
	if (catalog !== undefined) {
		for (const name of tools) {
			const packageName = catalog.get(name);
			if (packageName === undefined) continue;
			const hit = packages.find((pkg) => pkg.packageName === packageName);
			if (hit !== undefined) return hit;
		}
	}
	// 2) 包名与工具组规范化匹配。
	const key = pluginKeyOf(group);
	if (key.length >= 3) {
		const exact = packages.find((pkg) => pluginKeyOf(pkg.packageName) === key);
		if (exact !== undefined) return exact;
		// 只允许「组名与包名互为前缀」这一种包含关系（`timeline_pull` ↔ `dsh-timeline`、
		// `browserskill` ↔ `browser-skill-dsh-plugin`）。任意位置的子串包含会让
		// `blender_session` 被 `dsh-session` 的 `session` 抢走，让 `read_file` 被 `dsh-read-aloud` 抢走。
		const aligned = packages.find((pkg) => {
			const normalized = pluginKeyOf(pkg.packageName);
			if (normalized.length < 4 || GENERIC_WORDS.has(normalized)) return false;
			return key.startsWith(normalized) || normalized.startsWith(key);
		});
		if (aligned !== undefined) return aligned;
	}
	// 3) 领域词根匹配：第三方插件的包名普遍带 `-plugin`，与工具前缀没有共同规范化键
	//    （`dsh-blender-plugin` ↔ `blender_inspect`）。此时用包名里的专有词对齐工具名首段，
	//    比包内文本扫描精确，也不受 `-tool-` 包名白名单限制。
	const firstSegments = new Set(
		tools
			.map((name) => pluginKeyOf(name.split("_")[0] ?? ""))
			.filter((segment) => segment.length >= 4),
	);
	if (firstSegments.size > 0) {
		const byDomain = packages.find(
			(pkg) => pkg.origin === "profile" && domainWordsOf(pkg.packageName).some((word) => firstSegments.has(word)),
		);
		if (byDomain !== undefined) return byDomain;
	}
	// 4) 包内 JS 文本兜底：只在**工具包**里找独立词。
	//    统计/展示类插件（如 cost-meter 的轨迹代码）会引用大量工具名，
	//    参与兜底会抢走归属（`read_file` 会被 cost-meter 命中）；独立词匹配同时避免
	//    `im_read_file` 命中 `read_file`。
	if (tools.length === 0) return undefined;
	return packages.filter(isToolPackage).find((pkg) => {
		const text = packageText(pkg.path);
		return text !== "" && tools.some((name) => containsToken(text, name));
	});
}

/** 收集当前宿主可见的插件工具来源。 */
export function pluginToolSources(
	runtime: Pick<SessionRuntimeLike, "context" | "disabledPluginToolSources" | "toolProvenance">,
	packages: readonly InstalledPluginInfo[] = listInstalledPlugins(),
	/**
	 * 枚举工具定义；缺省用全局注册表。
	 *
	 * 会话面板要传 agent 的父 scope 视图：`bash` / `apply_patch` 这类核心工具注册在
	 * Agent 预设层，全局注册表里没有，只按全局视图建表会让面板里的工具组全部归属不到插件。
	 */
	definitions?: readonly ToolDefinitionLike[],
): PluginToolSourceItem[] {
	const excluded = new Set(runtime.disabledPluginToolSources());
	const groups = new Map<string, PluginToolItem[]>();
	for (const definition of definitions ?? runtime.context().tools.getAll()) {
		const name = definition.name;
		// MCP 工具走 MCP 目录；本插件自己的管理工具不参与自管。
		if (name.startsWith("mcp__") || name.startsWith("pscope_")) continue;
		const group = pluginToolGroupOf(name);
		if (group === undefined) continue;
		const bucket = groups.get(group) ?? [];
		bucket.push({
			name,
			description: typeof definition.description === "string" ? definition.description : "",
		});
		groups.set(group, bucket);
	}
	// 先按工具组归属，再按插件聚合：一个插件一张卡，卡内保留各工具小组。
	const captured = runtime.toolProvenance?.();
	const staticOwners = staticToolOwners(packages);
	const provenance: ToolProvenanceLookup | undefined = captured === undefined && staticOwners.size === 0
		? undefined
		: { packageOf: (name) => captured?.packageOf(name) ?? staticOwners.get(name) };
	const sources = new Map<string, { plugin?: InstalledPluginInfo; groups: PluginToolSourceItem["groups"] }>();
	for (const [group, tools] of groups) {
		const sorted = tools.sort((left, right) => left.name.localeCompare(right.name));
		const plugin = matchInstalledPlugin(group, sorted.map((tool) => tool.name), packages, provenance);
		const key = plugin?.packageName ?? `runtime:${group}`;
		const entry = sources.get(key) ?? { ...(plugin === undefined ? {} : { plugin }), groups: [] };
		entry.groups.push({ group, excluded: excluded.has(group), tools: sorted });
		sources.set(key, entry);
	}
	const items: PluginToolSourceItem[] = [...sources.entries()].map(([key, entry]) => ({
		key,
		...(entry.plugin === undefined ? {} : { plugin: entry.plugin }),
		builtin: entry.plugin === undefined,
		// 插件级排除 = 该插件下所有组都被排除；部分排除时由组级勾选表达。
		excluded: entry.groups.every((group) => group.excluded),
		groups: entry.groups.sort((left, right) => left.group.localeCompare(right.group)),
	}));
	// 排序：用户安装的插件在前，DSH 内建其次，匹配不到包的运行时注册排最后（便于发现没覆盖的来源）。
	const rankOf = (item: PluginToolSourceItem): number => {
		if (item.plugin === undefined) return 2;
		return item.plugin.origin === "dsh" ? 1 : 0;
	};
	return items.sort((left, right) => {
		const byRank = rankOf(left) - rankOf(right);
		if (byRank !== 0) return byRank;
		return left.key.localeCompare(right.key);
	});
}
