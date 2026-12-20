/**
 * Skills 市场 / 技能库：目录发现与安装。
 *
 * 支持三类来源：
 *   - `local`：本地技能库目录，递归发现 `<dir>/**\/SKILL.md`（及顶层平铺 .md）；
 *   - `github`：GitHub 仓库，按仓库树发现 `SKILL.md`，经 raw 文件下载；
 *   - `skills-sh`：兼容 skills.sh HTTP API 的市场，支持榜单/搜索与按条目下载。
 *
 * 安装产物统一落在 `<dataDir>/skills/<name>/`（由 `openai-skills` 以 `skill-market`
 * 来源扫描），安装来源记录在 `<dataDir>/skill-installs.json`。远端内容被视为不可信
 * 输入：文件路径拒绝穿越，数量/体积有上限，写入先落到临时目录再原子替换；不执行
 * 任何技能里的脚本。
 *
 * @module dsh-prompt-scope/runtime/skill-market
 */
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, posix, resolve, sep } from "node:path";
import { Buffer } from "node:buffer";
import { isPlainObject } from "../shared.ts";
import { atomicWriteJson, readJson } from "../storage.ts";
import { normalizeSkillMarketSource, type SkillMarketKind, type SkillMarketSource } from "../skill-market-source.ts";
import { remoteMarketPlatform } from "../skill-market-platform.ts";
import { parseFrontmatter } from "./openai-skills.ts";

/** 市场目录中的一个技能条目。 */
export interface MarketSkillItem {
	/** 来源内稳定键：本地为相对路径 / `.`，GitHub 为技能目录路径，skills.sh 为市场条目 id。 */
	id: string;
	/** 技能名（前 frontmatter 的 name）。 */
	name: string;
	/** 一句话描述。 */
	description: string;
	/** 展示用来源（GitHub `owner/repo`、skills.sh 的子来源）。 */
	origin?: string;
	/** 市场安装数（仅 skills.sh）。 */
	installs?: number;
	/** 可选版本号（frontmatter 的 version）。 */
	version?: string;
	/** 技能在仓库/库中的路径。 */
	path?: string;
	/** 本插件是否已安装同名技能。 */
	installed?: boolean;
	/** 已安装同名技能来自的来源 id。 */
	installedSourceId?: string;
}

/** 一次目录查询的结果。 */
export interface MarketCatalogResult {
	items: MarketSkillItem[];
	/** 匹配当前查询的全部条目数（skills.sh 搜索为本次返回的条目数）。 */
	total?: number;
	hasMore?: boolean;
	/** 当前页码（1 起）。 */
	page: number;
	/** 每页条数。 */
	pageSize: number;
}

/** 单个技能的预览详情（只读，不写入安装目录）。 */
export interface MarketSkillDetail {
	/** SKILL.md 原文（含 frontmatter）。 */
	skillMd: string;
	/** 技能包含的文件相对路径（升序）。 */
	files: string[];
}

/** 已安装技能（会出现在技能目录中）。 */
export interface InstalledSkillInfo {
	name: string;
	description: string;
	/** 安装后的 SKILL.md 绝对路径。 */
	path: string;
	sourceId?: string;
	sourceName?: string;
	kind?: SkillMarketKind;
	origin?: string;
	installedAt?: string;
}

/** 安装记录（持久化在 `skill-installs.json`）。 */
interface InstallRecord {
	name: string;
	sourceId: string;
	sourceName: string;
	kind: SkillMarketKind;
	sourceLocation: string;
	skillId: string;
	origin?: string;
	contentHash?: string;
	installedAt: string;
	updatedAt: string;
}

/** 安装记录文件。 */
interface InstallFile {
	version: 1;
	items: InstallRecord[];
}

/** 技能名合法性（kebab-case）。 */
const SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;

/** 单个技能目录 / SKILL.md / 下载包的上限。 */
const LIMITS = {
	/** SKILL.md 最大字节数。 */
	skillFileBytes: 2 * 1024 * 1024,
	/** 单个技能全部文件最大字节数。 */
	skillTotalBytes: 16 * 1024 * 1024,
	/** 单个技能最大文件数。 */
	skillFiles: 400,
	/** 一个技能库里最多发现的技能数。 */
	libraryEntries: 500,
	/** 技能库递归扫描最大深度。 */
	libraryDepth: 5,
	/** 市场 JSON 响应最大字节数。 */
	indexBytes: 8 * 1024 * 1024,
	/** 市场技能下载 JSON 最大字节数。 */
	downloadBytes: 24 * 1024 * 1024,
	/** 描述展示长度上限。 */
	descriptionLength: 2000,
} as const;

/** 安装记录文件名。 */
const INSTALL_FILE = "skill-installs.json";

/** 安装目录名（位于插件数据目录下）。 */
export const SKILLS_DIR_NAME = "skills";

/** 单次网络请求超时（毫秒）。 */
const FETCH_TIMEOUT_MS = 20_000;

/** GitHub 目录结果缓存时长（毫秒）。 */
const GITHUB_CACHE_TTL_MS = 5 * 60_000;

/** skills.sh 榜单每个远端页的条数（该 API 固定为 200）。 */
const SKILLS_SH_REMOTE_PAGE_SIZE = 200;

/** skills.sh 搜索一次最多返回的条目数。 */
const SKILLS_SH_SEARCH_LIMIT = 200;

/** 目录分页默认与上限。 */
const DEFAULT_PAGE_SIZE = 10;
const MAX_PAGE_SIZE = 200;

/** skills.sh 榜单页缓存时长（毫秒）。 */
const SKILLS_SH_CACHE_TTL_MS = 5 * 60_000;

/** 市场错误码。 */
export type SkillMarketErrorCode = "bad-request" | "not-found" | "conflict" | "market-unavailable";

/** 市场业务错误；路由层按 `code` 原样返回给 Client。 */
export class SkillMarketError extends Error {
	readonly code: SkillMarketErrorCode;

	constructor(code: SkillMarketErrorCode, message: string) {
		super(message);
		this.name = "SkillMarketError";
		this.code = code;
	}
}

/** 解析出的技能元数据。 */
interface SkillMeta {
	name: string;
	description: string;
	version?: string;
}

/** GitHub 仓库树条目（最小形状）。 */
interface GithubTreeEntry {
	path: string;
	type: string;
}

/** GitHub 目录缓存条目。 */
interface GithubCacheEntry {
	at: number;
	entries: GithubTreeEntry[];
	items: MarketSkillItem[];
}

/** skills.sh 榜单远端页缓存条目。 */
interface SkillsShPage {
	at: number;
	items: MarketSkillItem[];
	total?: number;
	hasMore: boolean;
}

/** 把完整列表切成一页；页码与每页条数由调用方校验。 */
function paginateItems(items: readonly MarketSkillItem[], page: number, pageSize: number): MarketCatalogResult {
	const offset = (page - 1) * pageSize;
	const sliced = items.slice(offset, offset + pageSize);
	return {
		items: sliced,
		total: items.length,
		hasMore: offset + sliced.length < items.length,
		page,
		pageSize,
	};
}

/** 解析并校验分页参数。 */
function normalizePage(value: number | undefined): number {
	const page = value === undefined ? 1 : value;
	if (!Number.isInteger(page) || page < 1 || page > 100_000) {
		throw new SkillMarketError("bad-request", "page 必须是正整数");
	}
	return page;
}

/** 解析并校验每页条数。 */
function normalizePageSize(value: number | undefined): number {
	const pageSize = value === undefined ? DEFAULT_PAGE_SIZE : value;
	if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > MAX_PAGE_SIZE) {
		throw new SkillMarketError("bad-request", `pageSize 必须是 1..${String(MAX_PAGE_SIZE)} 的整数`);
	}
	return pageSize;
}

/** 服务依赖。 */
export interface SkillMarketServiceDeps {
	/** 插件数据目录。 */
	dataDir: string;
	/** 备份保留份数（复用存储层配置）。 */
	maxBackups: number;
	/** 测试可注入的 fetch；缺省使用全局 fetch。 */
	fetchImpl?: typeof fetch;
}

/** 把 GitHub 仓库内的 POSIX 路径逐段编码（保留 `/`）。 */
function encodePath(path: string): string {
	return path.split("/").map((part) => encodeURIComponent(part)).join("/");
}

/** 校验远程文件路径：拒绝绝对路径、`..`、空段与反斜杠。 */
function normalizeRemotePath(path: string): string {
	if (typeof path !== "string" || path === "" || path.includes("\0") || path.includes("\\")) {
		throw new SkillMarketError("bad-request", `文件路径非法：${String(path)}`);
	}
	if (path.startsWith("/") || /^[A-Za-z]:/u.test(path)) {
		throw new SkillMarketError("bad-request", `文件路径不能是绝对路径：${path}`);
	}
	const parts = path.split("/");
	for (const part of parts) {
		if (part === "" || part === "." || part === "..") {
			throw new SkillMarketError("bad-request", `文件路径非法：${path}`);
		}
	}
	const normalized = posix.normalize(path);
	if (normalized === "." || normalized === ".." || normalized.startsWith("../")) {
		throw new SkillMarketError("bad-request", `文件路径非法：${path}`);
	}
	return normalized;
}

/** 校验并解析技能 meta；缺 name/description 时按 `requireDescription` 决定是否丢弃。 */
function parseSkillMeta(text: string, fallbackName: string, requireDescription: boolean): SkillMeta | undefined {
	const { fields } = parseFrontmatter(text);
	const name = (fields.get("name") ?? fallbackName).trim();
	if (!SKILL_NAME.test(name)) return undefined;
	const description = (fields.get("description") ?? "").trim().slice(0, LIMITS.descriptionLength);
	if (requireDescription && description === "") return undefined;
	const version = (fields.get("version") ?? "").trim();
	return { name, description, ...(version === "" ? {} : { version: version.slice(0, 64) }) };
}

/** 读取 SKILL.md 元数据；文件过大或读取失败返回 undefined。 */
function readSkillFileMeta(file: string, fallbackName: string, requireDescription: boolean): SkillMeta | undefined {
	try {
		const stat = statSync(file);
		if (!stat.isFile() || stat.size > LIMITS.skillFileBytes) return undefined;
		return parseSkillMeta(readFileSync(file, "utf8"), fallbackName, requireDescription);
	}
	catch {
		return undefined;
	}
}

/** 限制并发地执行异步映射。 */
async function mapLimit<T, R>(items: readonly T[], limit: number, worker: (item: T, index: number) => Promise<R>): Promise<R[]> {
	const results: R[] = new Array(items.length);
	let next = 0;
	const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
		for (;;) {
			const index = next;
			next += 1;
			if (index >= items.length) return;
			results[index] = await worker(items[index]!, index);
		}
	});
	await Promise.all(runners);
	return results;
}

/** 收集本地技能目录的文件（跳过隐藏项、符号链接与 node_modules，带大小/数量上限）。 */
function collectLocalFiles(
	directory: string,
	prefix: string,
	files: Map<string, Buffer>,
	totals: { bytes: number; count: number },
): void {
	const entries = readdirSync(directory, { withFileTypes: true }).sort((left, right) => left.name.localeCompare(right.name));
	for (const entry of entries) {
		if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
		const full = join(directory, entry.name);
		const relative = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
		if (entry.isSymbolicLink()) continue;
		if (entry.isDirectory()) {
			collectLocalFiles(full, relative, files, totals);
			continue;
		}
		if (!entry.isFile()) continue;
		const stat = statSync(full);
		if (stat.size > LIMITS.skillFileBytes) {
			throw new SkillMarketError("bad-request", `技能文件过大：${relative}`);
		}
		totals.bytes += stat.size;
		if (totals.bytes > LIMITS.skillTotalBytes) throw new SkillMarketError("bad-request", "技能文件总大小超过上限");
		totals.count += 1;
		if (totals.count > LIMITS.skillFiles) throw new SkillMarketError("bad-request", "技能文件数量超过上限");
		files.set(relative, readFileSync(full));
	}
}

/** 校验安装记录基本形态。 */
function isInstallRecord(value: unknown): value is InstallRecord {
	if (!isPlainObject(value)) return false;
	return typeof value.name === "string"
		&& typeof value.sourceId === "string"
		&& typeof value.sourceName === "string"
		&& (value.kind === "skills-sh" || value.kind === "github" || value.kind === "local")
		&& typeof value.sourceLocation === "string"
		&& typeof value.skillId === "string"
		&& (value.origin === undefined || typeof value.origin === "string")
		&& (value.contentHash === undefined || typeof value.contentHash === "string")
		&& typeof value.installedAt === "string"
		&& typeof value.updatedAt === "string";
}

/** Skills 市场服务：持有一个数据目录的目录发现、安装与卸载状态。 */
export class SkillMarketService {
	private readonly deps: SkillMarketServiceDeps;
	private readonly fetchImpl: typeof fetch;
	private readonly githubCache = new Map<string, GithubCacheEntry>();
	private readonly skillsShPageCache = new Map<string, SkillsShPage>();
	/** 串行化安装/卸载写入：安装记录是单个 JSON 文件，并发读改写会丢记录。 */
	private mutationQueue: Promise<void> = Promise.resolve();

	constructor(deps: SkillMarketServiceDeps) {
		this.deps = deps;
		this.fetchImpl = deps.fetchImpl ?? globalThis.fetch.bind(globalThis);
	}

	/** 安装目录：`<dataDir>/skills`。 */
	skillsDir(): string {
		return join(this.deps.dataDir, SKILLS_DIR_NAME);
	}

	/** 读取已安装技能记录；文件缺失或损坏时返回空列表。 */
	private readInstallRecords(): InstallRecord[] {
		const raw = readJson<unknown>(join(this.deps.dataDir, INSTALL_FILE), { version: 1, items: [] });
		if (!isPlainObject(raw) || !Array.isArray(raw.items)) return [];
		return raw.items.filter(isInstallRecord);
	}

	/** 原子写安装记录（走统一的备份与临时文件机制）。 */
	private writeInstallRecords(items: InstallRecord[]): void {
		const payload: InstallFile = { version: 1, items };
		atomicWriteJson(join(this.deps.dataDir, INSTALL_FILE), payload, this.deps.maxBackups, {
			backupRoot: join(this.deps.dataDir, "backups"),
		});
	}

	/** 列出已安装技能（以磁盘上的 SKILL.md 为准，并关联安装记录）。 */
	listInstalled(): InstalledSkillInfo[] {
		const root = this.skillsDir();
		let entries: import("node:fs").Dirent[];
		try {
			entries = readdirSync(root, { withFileTypes: true });
		}
		catch {
			return [];
		}
		const records = new Map(this.readInstallRecords().map((record) => [record.name, record]));
		const items: InstalledSkillInfo[] = [];
		for (const entry of entries) {
			if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
			const file = join(root, entry.name, "SKILL.md");
			const meta = readSkillFileMeta(file, entry.name, true);
			if (meta === undefined) continue;
			const record = records.get(meta.name) ?? records.get(entry.name);
			items.push({
				name: meta.name,
				description: meta.description,
				path: file,
				...(record === undefined ? {} : {
					sourceId: record.sourceId,
					sourceName: record.sourceName,
					kind: record.kind,
					...(record.origin === undefined ? {} : { origin: record.origin }),
					installedAt: record.installedAt,
				}),
			});
		}
		return items.sort((left, right) => left.name.localeCompare(right.name));
	}

	/** 查询一个来源的目录；结果中的 `installed` 按已安装技能名标记。 */
	async catalog(
		source: SkillMarketSource,
		options: { query?: string; page?: number; pageSize?: number; refresh?: boolean } = {},
	): Promise<MarketCatalogResult> {
		const query = (options.query ?? "").trim();
		const page = normalizePage(options.page);
		const pageSize = normalizePageSize(options.pageSize);
		let result: MarketCatalogResult;
		if (source.kind === "local") {
			result = paginateItems(this.localCatalog(source, query), page, pageSize);
		}
		else if (source.kind === "github") {
			result = paginateItems(await this.githubCatalog(source, query, options.refresh === true), page, pageSize);
		}
		else if (remoteMarketPlatform(source.location) === "skillsmp") {
			result = await this.skillsMpCatalog(source, query, page, pageSize);
		}
		else if (remoteMarketPlatform(source.location) === "tessl") {
			result = await this.tesslCatalog(query, page, pageSize);
		}
		else {
			result = await this.skillsShCatalog(source, query, page, pageSize, options.refresh === true);
		}
		return { ...result, items: this.markInstalled(result.items, source.id) };
	}

	/** 安装一个条目；成功返回最新已安装信息。 */
	async install(
		source: SkillMarketSource,
		skillId: string,
		options: { overwrite?: boolean } = {},
	): Promise<InstalledSkillInfo> {
		return this.enqueueMutation(() => this.installUnlocked(source, skillId, options));
	}

	/** 读取一个条目的预览详情：SKILL.md 原文与文件清单，不写入安装目录。 */
	async detail(source: SkillMarketSource, skillId: string): Promise<MarketSkillDetail> {
		if (typeof skillId !== "string" || skillId.trim() === "" || skillId.length > 1024) {
			throw new SkillMarketError("bad-request", "缺少或非法的 skillId");
		}
		const id = skillId.trim();
		if (source.kind === "local") {
			return this.detailFromFiles(this.readLocalSkill(source.location, id).files);
		}
		if (source.kind === "github") {
			return await this.readGithubSkillDetail(source, id);
		}
		if (remoteMarketPlatform(source.location) !== "skills-sh") {
			const github = this.githubSkillFromTreeUrl(id);
			return await this.readGithubDirectoryDetail(github.source, github.dir);
		}
		return this.detailFromFiles((await this.readSkillsShSkill(source, id)).files);
	}

	/** 从已读取的文件表组装预览详情。 */
	private detailFromFiles(files: Map<string, Buffer>): MarketSkillDetail {
		const skillFile = files.get("SKILL.md");
		if (skillFile === undefined) throw new SkillMarketError("bad-request", "技能缺少 SKILL.md");
		return { skillMd: skillFile.toString("utf8"), files: [...files.keys()].sort() };
	}

	/** 安装主体；由 {@link enqueueMutation} 串行执行。 */
	private async installUnlocked(
		source: SkillMarketSource,
		skillId: string,
		options: { overwrite?: boolean },
	): Promise<InstalledSkillInfo> {
		if (typeof skillId !== "string" || skillId.trim() === "" || skillId.length > 1024) {
			throw new SkillMarketError("bad-request", "缺少或非法的 skillId");
		}
		const id = skillId.trim();
		let files: Map<string, Buffer>;
		let meta: SkillMeta;
		let origin: string | undefined;
		let contentHash: string | undefined;

		if (source.kind === "local") {
			const local = this.readLocalSkill(source.location, id);
			files = local.files;
			meta = local.meta;
		}
		else if (source.kind === "github") {
			const github = await this.readGithubSkill(source, id);
			files = github.files;
			meta = github.meta;
			origin = source.location;
		}
		else if (remoteMarketPlatform(source.location) !== "skills-sh") {
			// SkillsMP / Tessl 的条目都指向 GitHub 仓库中的技能目录，复用 GitHub 读取。
			const github = this.githubSkillFromTreeUrl(id);
			const read = await this.readGithubDirectorySkill(github.source, github.dir);
			files = read.files;
			meta = read.meta;
			origin = github.source.location;
		}
		else {
			const remote = await this.readSkillsShSkill(source, id);
			files = remote.files;
			meta = remote.meta;
			origin = remote.origin;
			contentHash = remote.hash;
		}
		return this.writeInstalledSkill(source, id, files, meta, {
			overwrite: options.overwrite === true,
			origin,
			contentHash,
		});
	}

	/** 卸载一个由本插件安装的技能。 */
	uninstall(name: string): Promise<void> {
		return this.enqueueMutation(() => {
			this.uninstallUnlocked(name);
		});
	}

	/** 卸载主体；由 {@link enqueueMutation} 串行执行。 */
	private uninstallUnlocked(name: string): void {
		if (!SKILL_NAME.test(name)) throw new SkillMarketError("bad-request", `技能名非法：${name}`);
		const root = this.skillsDir();
		const target = resolve(root, name);
		const inside = resolve(target).startsWith(`${resolve(root)}${sep}`);
		if (!inside) throw new SkillMarketError("bad-request", `技能路径越界：${name}`);
		const flat = resolve(root, `${name}.md`);
		if (existsSync(target)) rmSync(target, { recursive: true, force: true });
		else if (existsSync(flat)) rmSync(flat, { force: true });
		else throw new SkillMarketError("not-found", `技能未安装：${name}`);
		const records = this.readInstallRecords().filter((record) => record.name !== name);
		this.writeInstallRecords(records);
	}

	/** 把一次安装/卸载排入串行队列；前一次失败不阻断后续操作。 */
	private enqueueMutation<T>(work: () => Promise<T> | T): Promise<T> {
		const next = this.mutationQueue.then(work, work);
		this.mutationQueue = next.then(
			() => undefined,
			() => undefined,
		);
		return next;
	}

	// ------------------------------------------------------------ 来源标记

	/** 标记目录条目是否已安装（按同名技能或同来源 + 条目 id 匹配）。 */
	private markInstalled(items: MarketSkillItem[], sourceId: string): MarketSkillItem[] {
		const installed = this.listInstalled();
		const byName = new Map(installed.map((item) => [item.name, item]));
		const records = this.readInstallRecords();
		return items.map((item) => {
			const record = records.find((entry) => entry.sourceId === sourceId && entry.skillId === item.id);
			const hit = byName.get(item.name) ?? (record === undefined ? undefined : byName.get(record.name));
			if (hit === undefined) return { ...item, installed: false };
			return {
				...item,
				installed: true,
				...(hit.sourceId === undefined ? {} : { installedSourceId: hit.sourceId }),
			};
		});
	}

	// ------------------------------------------------------------ 本地技能库

	/** 扫描本地库目录；目录不存在时抛错。 */
	private localCatalog(source: SkillMarketSource, query: string): MarketSkillItem[] {
		const root = resolve(source.location);
		let stat;
		try {
			stat = statSync(root);
		}
		catch {
			throw new SkillMarketError("market-unavailable", `本地技能库不可访问：${root}`);
		}
		if (!stat.isDirectory()) throw new SkillMarketError("market-unavailable", `本地技能库不是目录：${root}`);
		const items: MarketSkillItem[] = [];
		const rootSkill = join(root, "SKILL.md");
		if (existsSync(rootSkill)) {
			const meta = readSkillFileMeta(rootSkill, basename(root), true);
			if (meta !== undefined) {
				items.push({ id: ".", name: meta.name, description: meta.description, path: ".", ...(meta.version === undefined ? {} : { version: meta.version }) });
			}
		}
		else {
			this.scanLocalLibrary(root, "", 0, items);
		}
		return this.filterLocalItems(items, query);
	}

	/** 递归扫描本地技能库。 */
	private scanLocalLibrary(directory: string, prefix: string, depth: number, items: MarketSkillItem[]): void {
		if (depth > LIMITS.libraryDepth || items.length >= LIMITS.libraryEntries) return;
		let entries: import("node:fs").Dirent[];
		try {
			entries = readdirSync(directory, { withFileTypes: true }).sort((left, right) => left.name.localeCompare(right.name));
		}
		catch {
			return;
		}
		for (const entry of entries) {
			if (items.length >= LIMITS.libraryEntries) return;
			if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
			const full = join(directory, entry.name);
			const relative = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
			if (entry.isSymbolicLink()) continue;
			if (entry.isDirectory()) {
				const skillFile = join(full, "SKILL.md");
				if (existsSync(skillFile)) {
					const meta = readSkillFileMeta(skillFile, entry.name, true);
					if (meta !== undefined) {
						items.push({ id: relative, name: meta.name, description: meta.description, path: relative, ...(meta.version === undefined ? {} : { version: meta.version }) });
					}
					continue;
				}
				this.scanLocalLibrary(full, relative, depth + 1, items);
				continue;
			}
			// 顶层平铺 `<name>.md` 与 DSH 的平铺技能形态一致；嵌套的 .md 是技能资源，不算独立技能。
			if (depth === 0 && entry.isFile() && /\.md$/iu.test(entry.name)) {
				const meta = readSkillFileMeta(full, entry.name.replace(/\.md$/iu, ""), true);
				if (meta !== undefined) {
					items.push({ id: relative, name: meta.name, description: meta.description, path: relative, ...(meta.version === undefined ? {} : { version: meta.version }) });
				}
			}
		}
	}

	/** 按关键字过滤本地目录条目（名称、描述与路径）。 */
	private filterLocalItems(items: MarketSkillItem[], query: string): MarketSkillItem[] {
		const filtered = query === ""
			? items
			: items.filter((item) => `${item.name}\n${item.description}\n${item.path ?? ""}`.toLowerCase().includes(query.toLowerCase()));
		return filtered.sort((left, right) => left.name.localeCompare(right.name) || left.id.localeCompare(right.id));
	}

	/** 读取本地库中一个技能的全部文件与元数据。 */
	private readLocalSkill(rootInput: string, id: string): { meta: SkillMeta; files: Map<string, Buffer> } {
		const root = resolve(rootInput);
		const target = resolve(root, id);
		if (target !== root && !target.startsWith(`${root}${sep}`)) {
			throw new SkillMarketError("bad-request", `技能路径越界：${id}`);
		}
		let stat;
		try {
			stat = statSync(target);
		}
		catch {
			throw new SkillMarketError("not-found", `技能不存在：${id}`);
		}
		const files = new Map<string, Buffer>();
		if (stat.isFile()) {
			if (!/\.md$/iu.test(target)) throw new SkillMarketError("bad-request", `不是技能文件：${id}`);
			if (stat.size > LIMITS.skillFileBytes) throw new SkillMarketError("bad-request", "技能文件过大");
			const content = readFileSync(target);
			const meta = parseSkillMeta(content.toString("utf8"), basename(target).replace(/\.md$/iu, ""), true);
			if (meta === undefined) throw new SkillMarketError("bad-request", `技能定义无效：${id}`);
			files.set("SKILL.md", content);
			return { meta, files };
		}
		if (!stat.isDirectory()) throw new SkillMarketError("bad-request", `技能路径不是目录：${id}`);
		const meta = readSkillFileMeta(join(target, "SKILL.md"), basename(target), true);
		if (meta === undefined) throw new SkillMarketError("bad-request", `技能定义无效：${id}`);
		const totals = { bytes: 0, count: 0 };
		collectLocalFiles(target, "", files, totals);
		if (!files.has("SKILL.md")) throw new SkillMarketError("bad-request", `技能缺少 SKILL.md：${id}`);
		return { meta, files };
	}

	// ------------------------------------------------------------ GitHub 仓库

	/** 解析 GitHub `owner/repo`。 */
	private githubRepo(source: SkillMarketSource): { owner: string; repo: string; ref: string } {
		const [owner, repo] = source.location.split("/");
		if (owner === undefined || repo === undefined || owner === "" || repo === "") {
			throw new SkillMarketError("bad-request", `GitHub 仓库来源非法：${source.location}`);
		}
		return { owner, repo, ref: source.ref ?? "HEAD" };
	}

	/** 拉取 GitHub 仓库树（按来源缓存，`refresh` 绕过缓存）。 */
	private async githubTree(source: SkillMarketSource, refresh: boolean): Promise<GithubCacheEntry> {
		const cached = this.githubCache.get(source.id);
		if (!refresh && cached !== undefined && Date.now() - cached.at < GITHUB_CACHE_TTL_MS) return cached;
		const { owner, repo, ref } = this.githubRepo(source);
		const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/${encodeURIComponent(ref)}?recursive=1`;
		const payload = await this.fetchJson(url, LIMITS.indexBytes);
		if (!isPlainObject(payload) || !Array.isArray(payload.tree)) {
			throw new SkillMarketError("market-unavailable", `GitHub 返回了无法识别的仓库树：${source.location}`);
		}
		if (payload.truncated === true) {
			throw new SkillMarketError("market-unavailable", "GitHub 仓库文件树过大（响应被截断）；请在来源的 path 字段指定子目录");
		}
		const entries: GithubTreeEntry[] = [];
		for (const raw of payload.tree) {
			if (!isPlainObject(raw) || typeof raw.path !== "string" || typeof raw.type !== "string") continue;
			entries.push({ path: raw.path, type: raw.type });
		}
		const items = await this.githubItems(source, entries);
		const entry: GithubCacheEntry = { at: Date.now(), entries, items };
		this.githubCache.set(source.id, entry);
		return entry;
	}

	/** 从仓库树中解析技能（读取每个 SKILL.md 的 frontmatter）。 */
	private async githubItems(source: SkillMarketSource, entries: GithubTreeEntry[]): Promise<MarketSkillItem[]> {
		const { owner, repo, ref } = this.githubRepo(source);
		const prefix = source.path === undefined || source.path === "" ? "" : `${source.path.replace(/\/+$/u, "")}/`;
		const candidates: { dir: string; file: string }[] = [];
		for (const entry of entries) {
			if (entry.type !== "blob" || !entry.path.endsWith("SKILL.md")) continue;
			if (prefix !== "" && !entry.path.startsWith(prefix)) continue;
			if (entry.path !== "SKILL.md" && !entry.path.endsWith("/SKILL.md")) continue;
			const dir = entry.path === "SKILL.md" ? "." : entry.path.slice(0, -"/SKILL.md".length);
			candidates.push({ dir, file: entry.path });
		}
		if (candidates.length > LIMITS.libraryEntries) {
			throw new SkillMarketError("market-unavailable", `仓库技能数量超过上限（${String(LIMITS.libraryEntries)}）；请在来源的 path 字段指定子目录`);
		}
		const rawBase = `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodePath(ref)}`;
		const items = await mapLimit(candidates, 6, async (candidate) => {
			const text = await this.fetchText(`${rawBase}/${encodePath(candidate.file)}`, LIMITS.skillFileBytes, "text/plain");
			const fallbackName = candidate.dir === "." ? repo : basename(candidate.dir);
			const meta = parseSkillMeta(text, fallbackName, true);
			if (meta === undefined) return undefined;
			const item: MarketSkillItem = {
				id: candidate.dir,
				name: meta.name,
				description: meta.description,
				origin: `${owner}/${repo}`,
				path: candidate.dir,
				...(meta.version === undefined ? {} : { version: meta.version }),
			};
			return item;
		});
		return items
			.filter((item): item is MarketSkillItem => item !== undefined)
			.sort((left, right) => left.name.localeCompare(right.name) || left.id.localeCompare(right.id));
	}

	/** GitHub 目录查询；按关键字在已解析的条目中过滤。 */
	private async githubCatalog(source: SkillMarketSource, query: string, refresh: boolean): Promise<MarketSkillItem[]> {
		const tree = await this.githubTree(source, refresh);
		const lower = query.toLowerCase();
		const items = lower === ""
			? tree.items
			: tree.items.filter((item) => `${item.name}\n${item.description}\n${item.path ?? ""}`.toLowerCase().includes(lower));
		return items;
	}

	/** 读取 GitHub 技能目录下全部文件。 */
	private async readGithubSkill(source: SkillMarketSource, skillId: string): Promise<{ meta: SkillMeta; files: Map<string, Buffer> }> {
		const { owner, repo, ref } = this.githubRepo(source);
		const tree = await this.githubTree(source, false);
		const item = tree.items.find((candidate) => candidate.id === skillId);
		if (item === undefined) throw new SkillMarketError("not-found", `GitHub 技能不存在：${skillId}`);
		const dir = item.id;
		const prefix = dir === "." ? "" : `${dir}/`;
		const blobs = tree.entries.filter((entry) => entry.type === "blob"
			&& (dir === "." || entry.path.startsWith(prefix))
			&& entry.path !== "");
		if (blobs.length > LIMITS.skillFiles) throw new SkillMarketError("bad-request", `技能文件数量超过上限：${skillId}`);
		const rawBase = `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodePath(ref)}`;
		const files = new Map<string, Buffer>();
		let totalBytes = 0;
		await mapLimit(blobs, 6, async (entry) => {
			const relativeRaw = dir === "." ? entry.path : entry.path.slice(prefix.length);
			const relative = normalizeRemotePath(relativeRaw);
			const buffer = await this.fetchBytes(`${rawBase}/${encodePath(entry.path)}`, LIMITS.skillFileBytes, "application/octet-stream");
			totalBytes += buffer.byteLength;
			if (totalBytes > LIMITS.skillTotalBytes) throw new SkillMarketError("bad-request", `技能总大小超过上限：${skillId}`);
			files.set(relative, buffer);
		});
		const meta = this.metaFromFiles(files, skillId);
		return { meta, files };
	}

	/** 读取 GitHub 技能的预览详情：只抓 SKILL.md，文件清单取自仓库树（不下载全部文件）。 */
	private async readGithubSkillDetail(source: SkillMarketSource, skillId: string): Promise<MarketSkillDetail> {
		const { owner, repo, ref } = this.githubRepo(source);
		const tree = await this.githubTree(source, false);
		const item = tree.items.find((candidate) => candidate.id === skillId);
		if (item === undefined) throw new SkillMarketError("not-found", `GitHub 技能不存在：${skillId}`);
		const dir = item.id;
		const prefix = dir === "." ? "" : `${dir}/`;
		const blobs = tree.entries.filter((entry) => entry.type === "blob"
			&& entry.path !== ""
			&& (dir === "." || entry.path.startsWith(prefix)));
		if (blobs.length > LIMITS.skillFiles) throw new SkillMarketError("bad-request", `技能文件数量超过上限：${skillId}`);
		const skillEntry = blobs.find((entry) => entry.path === `${prefix}SKILL.md`);
		if (skillEntry === undefined) throw new SkillMarketError("bad-request", `技能缺少 SKILL.md：${skillId}`);
		const rawBase = `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodePath(ref)}`;
		const skillMd = await this.fetchText(`${rawBase}/${encodePath(skillEntry.path)}`, LIMITS.skillFileBytes, "text/plain");
		const files = blobs
			.map((entry) => normalizeRemotePath(dir === "." ? entry.path : entry.path.slice(prefix.length)))
			.sort();
		return { skillMd, files };
	}

	// ------------------------------------------------------------ skills.sh 市场

	// ------------------------------------------------------------ SkillsMP / Tessl

	/** 把市场条目里的 GitHub 目录地址解析成 GitHub 来源与技能目录（空串表示仓库根）。 */
	private githubSkillFromTreeUrl(url: string): { source: SkillMarketSource; dir: string } {
		let source: SkillMarketSource;
		try {
			source = normalizeSkillMarketSource({ kind: "github", location: url });
		}
		catch (error) {
			throw new SkillMarketError("bad-request", error instanceof Error ? error.message : String(error));
		}
		return { source, dir: source.path ?? "" };
	}

	/** 技能所在仓库的 raw 文件基础地址（使用来源的 ref，缺省为 HEAD）。 */
	private githubRawBase(source: SkillMarketSource): string {
		const { owner, repo, ref } = this.githubRepo(source);
		return `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodePath(ref)}`;
	}

	/**
	 * 通过 GitHub Contents API 递归列出技能目录下的相对文件路径（不下载内容）。
	 *
	 * 市场条目已给出精确的技能目录，直接列目录比拉取整个仓库树更可靠：
	 * 大型仓库的递归树会截断或超过大小限制。
	 */
	private async listGithubDirectory(source: SkillMarketSource, dir: string): Promise<string[]> {
		const { owner, repo, ref } = this.githubRepo(source);
		const base = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents`;
		const prefix = dir === "" ? "" : `${dir}/`;
		const files: string[] = [];
		const walk = async (path: string, depth: number): Promise<void> => {
			if (depth > LIMITS.libraryDepth) {
				throw new SkillMarketError("bad-request", `技能目录层级超过上限：${dir === "" ? "/" : dir}`);
			}
			const url = path === ""
				? `${base}?ref=${encodeURIComponent(ref)}`
				: `${base}/${encodePath(path)}?ref=${encodeURIComponent(ref)}`;
			const payload = await this.fetchJson(url, LIMITS.indexBytes);
			if (!Array.isArray(payload)) {
				throw new SkillMarketError("market-unavailable", `GitHub 目录响应无法识别：${path === "" ? "/" : path}`);
			}
			for (const raw of payload) {
				if (!isPlainObject(raw)) continue;
				const fullPath = typeof raw.path === "string" ? raw.path : "";
				if (fullPath === "") continue;
				if (raw.type === "dir") {
					await walk(fullPath, depth + 1);
					continue;
				}
				if (raw.type !== "file") continue;
				if (files.length >= LIMITS.skillFiles) {
					throw new SkillMarketError("bad-request", `技能文件数量超过上限：${dir === "" ? "/" : dir}`);
				}
				const relative = prefix !== "" && fullPath.startsWith(prefix) ? fullPath.slice(prefix.length) : fullPath;
				files.push(normalizeRemotePath(relative));
			}
		};
		await walk(dir, 0);
		if (files.length === 0) throw new SkillMarketError("not-found", `技能目录为空：${dir === "" ? "/" : dir}`);
		return files.sort();
	}

	/** 列出技能目录并下载全部文件（限文件数、单文件与总大小）。 */
	private async readGithubDirectoryFiles(source: SkillMarketSource, dir: string): Promise<Map<string, Buffer>> {
		const paths = await this.listGithubDirectory(source, dir);
		const rawBase = this.githubRawBase(source);
		const prefix = dir === "" ? "" : `${dir}/`;
		const files = new Map<string, Buffer>();
		let totalBytes = 0;
		for (const relative of paths) {
			const buffer = await this.fetchBytes(
				`${rawBase}/${encodePath(`${prefix}${relative}`)}`,
				LIMITS.skillFileBytes,
				"application/octet-stream",
			);
			totalBytes += buffer.byteLength;
			if (totalBytes > LIMITS.skillTotalBytes) {
				throw new SkillMarketError("bad-request", `技能总大小超过上限：${dir === "" ? "/" : dir}`);
			}
			files.set(relative, buffer);
		}
		return files;
	}

	/** 读取技能目录全部文件并解析元数据（安装用）。 */
	private async readGithubDirectorySkill(
		source: SkillMarketSource,
		dir: string,
	): Promise<{ meta: SkillMeta; files: Map<string, Buffer> }> {
		const files = await this.readGithubDirectoryFiles(source, dir);
		const fallbackName = dir === "" ? (source.location.split("/")[1] ?? source.location) : basename(dir);
		const meta = this.metaFromFiles(files, fallbackName);
		return { meta, files };
	}

	/** 只读取 SKILL.md 与文件清单（预览用，不下载其他文件内容）。 */
	private async readGithubDirectoryDetail(source: SkillMarketSource, dir: string): Promise<MarketSkillDetail> {
		const files = await this.listGithubDirectory(source, dir);
		if (!files.includes("SKILL.md")) throw new SkillMarketError("bad-request", "技能缺少 SKILL.md");
		const prefix = dir === "" ? "" : `${dir}/`;
		const skillMd = await this.fetchText(
			`${this.githubRawBase(source)}/${encodePath(`${prefix}SKILL.md`)}`,
			LIMITS.skillFileBytes,
			"text/plain",
		);
		return { skillMd, files };
	}

	/** SkillsMP 搜索：关键词必填，条目通过 githubUrl 指向 GitHub 技能目录。 */
	private async skillsMpCatalog(
		source: SkillMarketSource,
		query: string,
		page: number,
		pageSize: number,
	): Promise<MarketCatalogResult> {
		if (query === "") throw new SkillMarketError("bad-request", "SkillsMP 需要输入关键词后搜索");
		const size = Math.min(pageSize, 50);
		const url = new URL("/api/v1/skills/search", source.location);
		url.searchParams.set("q", query.slice(0, 200));
		url.searchParams.set("sortBy", "stars");
		url.searchParams.set("limit", String(size));
		url.searchParams.set("page", String(page));
		const payload = await this.fetchJson(url.toString(), LIMITS.indexBytes);
		if (!isPlainObject(payload) || payload.success !== true || !isPlainObject(payload.data) || !Array.isArray(payload.data.skills)) {
			const message = isPlainObject(payload) && typeof payload.error === "string"
				? payload.error
				: "SkillsMP 返回了无法识别的目录";
			throw new SkillMarketError("market-unavailable", message);
		}
		const items = payload.data.skills
			.map((raw) => this.skillsMpItem(raw))
			.filter((item): item is MarketSkillItem => item !== undefined);
		const pagination = isPlainObject(payload.data.pagination) ? payload.data.pagination : {};
		const total = typeof pagination.total === "number" && Number.isFinite(pagination.total) ? pagination.total : undefined;
		const hasMore = total === undefined
			? pagination.hasNext === true
			: (page - 1) * size + items.length < total;
		return {
			items,
			...(total === undefined ? {} : { total }),
			hasMore,
			page,
			pageSize: size,
		};
	}

	/** 把一条 SkillsMP 结果映射成统一目录条目。 */
	private skillsMpItem(raw: unknown): MarketSkillItem | undefined {
		if (!isPlainObject(raw)) return undefined;
		const name = typeof raw.name === "string" && raw.name.trim() !== "" ? raw.name.trim() : undefined;
		const githubUrl = typeof raw.githubUrl === "string" ? raw.githubUrl.trim() : "";
		if (name === undefined || githubUrl === "" || githubUrl.length > 1024) return undefined;
		let repo: SkillMarketSource;
		try {
			repo = normalizeSkillMarketSource({ kind: "github", location: githubUrl });
		}
		catch {
			return undefined;
		}
		const description = typeof raw.description === "string"
			? raw.description.slice(0, LIMITS.descriptionLength)
			: "";
		return {
			id: githubUrl,
			name,
			description,
			origin: repo.location,
			...(repo.path === undefined ? {} : { path: repo.path }),
		};
	}

	/** Tessl Registry 搜索：`q` 可留空表示全部技能；条目带 GitHub 来源与 SKILL.md 路径。 */
	private async tesslCatalog(
		query: string,
		page: number,
		pageSize: number,
	): Promise<MarketCatalogResult> {
		const size = Math.min(pageSize, 100);
		const url = new URL("https://api.tessl.io/experimental/search");
		if (query !== "") url.searchParams.set("q", query.slice(0, 500));
		url.searchParams.set("filter[type][eq]", "skill");
		url.searchParams.set("page[number]", String(page));
		url.searchParams.set("page[size]", String(size));
		const payload = await this.fetchJson(url.toString(), LIMITS.indexBytes);
		if (!isPlainObject(payload) || !Array.isArray(payload.data)) {
			throw new SkillMarketError("market-unavailable", "Tessl 返回了无法识别的目录");
		}
		const items = payload.data
			.map((raw) => this.tesslItem(raw))
			.filter((item): item is MarketSkillItem => item !== undefined);
		const meta = isPlainObject(payload.meta) ? payload.meta : {};
		const pagination = isPlainObject(meta.pagination) ? meta.pagination : {};
		const total = typeof pagination.total === "number" && Number.isFinite(pagination.total) ? pagination.total : undefined;
		const hasMore = total === undefined
			? (typeof pagination.pages === "number" ? page < pagination.pages : false)
			: (page - 1) * size + items.length < total;
		return {
			items,
			...(total === undefined ? {} : { total }),
			hasMore,
			page,
			pageSize: size,
		};
	}

	/** 把一条 Tessl 结果映射成统一目录条目（跳过私有或非 GitHub 来源）。 */
	private tesslItem(raw: unknown): MarketSkillItem | undefined {
		if (!isPlainObject(raw)) return undefined;
		const attributes = raw.attributes;
		if (!isPlainObject(attributes) || attributes.isPrivate === true) return undefined;
		const name = typeof attributes.name === "string" ? attributes.name.trim() : "";
		const sourceUrl = typeof attributes.sourceUrl === "string" ? attributes.sourceUrl.trim() : "";
		const skillPath = typeof attributes.path === "string" ? attributes.path.trim() : "";
		if (name === "" || sourceUrl === "" || skillPath === "") return undefined;
		let repo: SkillMarketSource;
		try {
			repo = normalizeSkillMarketSource({ kind: "github", location: sourceUrl });
		}
		catch {
			return undefined;
		}
		let relativeDir: string | undefined;
		if (skillPath === "SKILL.md") relativeDir = undefined;
		else if (skillPath.endsWith("/SKILL.md")) relativeDir = skillPath.slice(0, -"/SKILL.md".length);
		else return undefined;
		const dir = relativeDir !== undefined && repo.path !== undefined
			? `${repo.path}/${relativeDir}`
			: relativeDir ?? repo.path;
		const ref = repo.ref ?? "HEAD";
		const githubUrl = `https://github.com/${repo.location}/tree/${ref}${dir === undefined ? "" : `/${dir}`}`;
		if (githubUrl.length > 1024) return undefined;
		const description = typeof attributes.description === "string"
			? attributes.description.slice(0, LIMITS.descriptionLength)
			: "";
		return {
			id: githubUrl,
			name,
			description,
			origin: repo.location,
			...(dir === undefined || dir === "" ? {} : { path: dir }),
		};
	}

	/** 把 skills.sh 返回的技能数组映射为统一目录条目。 */
	private parseSkillsShItems(rawList: readonly unknown[]): MarketSkillItem[] {
		const items: MarketSkillItem[] = [];
		for (const raw of rawList) {
			if (!isPlainObject(raw)) continue;
			const origin = typeof raw.source === "string" && raw.source !== "" ? raw.source : undefined;
			const skillId = typeof raw.skillId === "string" && raw.skillId !== "" ? raw.skillId : undefined;
			const name = typeof raw.name === "string" && raw.name !== "" ? raw.name : skillId;
			if (name === undefined) continue;
			const id = typeof raw.id === "string" && raw.id !== ""
				? raw.id
				: origin !== undefined && skillId !== undefined ? `${origin}/${skillId}` : undefined;
			if (id === undefined) continue;
			const description = typeof raw.description === "string" ? raw.description.slice(0, LIMITS.descriptionLength) : "";
			items.push({
				id,
				name,
				description,
				...(origin === undefined ? {} : { origin }),
				...(typeof raw.installs === "number" && Number.isFinite(raw.installs) ? { installs: raw.installs } : {}),
			});
		}
		return items;
	}

	/** 读取 skills.sh 榜单的一个远端页（按 200 条固定分页，带缓存）。 */
	private async skillsShLeaderboardPage(base: string, remotePage: number, refresh: boolean): Promise<SkillsShPage> {
		const key = `${base}\n${String(remotePage)}`;
		const cached = this.skillsShPageCache.get(key);
		if (!refresh && cached !== undefined && Date.now() - cached.at < SKILLS_SH_CACHE_TTL_MS) return cached;
		const url = `${base}/api/skills/all-time/${String(remotePage)}`;
		const payload = await this.fetchJson(url, LIMITS.indexBytes);
		if (!isPlainObject(payload) || !Array.isArray(payload.skills)) {
			throw new SkillMarketError("market-unavailable", `市场返回了无法识别的目录：${url}`);
		}
		const total = typeof payload.total === "number" && Number.isFinite(payload.total) ? payload.total : undefined;
		const page: SkillsShPage = {
			at: Date.now(),
			items: this.parseSkillsShItems(payload.skills),
			...(total === undefined ? {} : { total }),
			hasMore: payload.hasMore === true,
		};
		this.skillsShPageCache.set(key, page);
		return page;
	}

	/** skills.sh 目录查询：有关键字走搜索（一次取最多 200 条再本地分页），否则按榜单远端页拼出请求页。 */
	private async skillsShCatalog(
		source: SkillMarketSource,
		query: string,
		page: number,
		pageSize: number,
		refresh: boolean,
	): Promise<MarketCatalogResult> {
		const base = source.location;
		if (query !== "" && query.length < 2) {
			throw new SkillMarketError("bad-request", "Skills.sh 搜索词至少需要 2 个字符");
		}
		if (query !== "") {
			const url = `${base}/api/search?q=${encodeURIComponent(query)}&limit=${String(SKILLS_SH_SEARCH_LIMIT)}`;
			const payload = await this.fetchJson(url, LIMITS.indexBytes);
			if (!isPlainObject(payload) || !Array.isArray(payload.skills)) {
				throw new SkillMarketError("market-unavailable", `市场返回了无法识别的目录：${url}`);
			}
			return paginateItems(this.parseSkillsShItems(payload.skills), page, pageSize);
		}

		// 榜单 API 固定每页 200 条；按请求的 page/pageSize 计算需要拉取的远端页。
		const offset = (page - 1) * pageSize;
		const firstRemotePage = Math.floor(offset / SKILLS_SH_REMOTE_PAGE_SIZE);
		const lastRemotePage = Math.floor((offset + pageSize - 1) / SKILLS_SH_REMOTE_PAGE_SIZE);
		const remotePages: SkillsShPage[] = [];
		for (let remotePage = firstRemotePage; remotePage <= lastRemotePage; remotePage += 1) {
			remotePages.push(await this.skillsShLeaderboardPage(base, remotePage, refresh));
		}
		const combined = remotePages.flatMap((entry) => entry.items);
		const start = offset - firstRemotePage * SKILLS_SH_REMOTE_PAGE_SIZE;
		const pageItems = combined.slice(start, start + pageSize);
		const total = remotePages[0]?.total;
		const hasMore = total === undefined
			? remotePages[remotePages.length - 1]?.hasMore === true
			: offset + pageItems.length < total;
		return {
			items: pageItems,
			...(total === undefined ? {} : { total }),
			hasMore,
			page,
			pageSize,
		};
	}

	/** 从 skills.sh 下载一个技能条目。 */
	private async readSkillsShSkill(source: SkillMarketSource, skillId: string): Promise<{ meta: SkillMeta; files: Map<string, Buffer>; origin?: string; hash?: string }> {
		const slash = skillId.lastIndexOf("/");
		if (slash <= 0 || slash === skillId.length - 1) {
			throw new SkillMarketError("bad-request", `市场条目 id 非法：${skillId}`);
		}
		const repo = skillId.slice(0, slash);
		const name = skillId.slice(slash + 1);
		const repoParts = repo.split("/");
		if (repoParts.length !== 2 || repoParts.some((part) => part === "" || part === "." || part === "..")) {
			throw new SkillMarketError("market-unavailable", `市场条目 ${skillId} 不是 GitHub 仓库来源，暂不支持下载安装`);
		}
		const url = `${source.location}/api/download/${repoParts.map(encodeURIComponent).join("/")}/${encodeURIComponent(name)}`;
		const payload = await this.fetchJson(url, LIMITS.downloadBytes);
		if (!isPlainObject(payload) || !Array.isArray(payload.files)) {
			throw new SkillMarketError("market-unavailable", `市场返回了无法识别的下载结果：${url}`);
		}
		if (payload.files.length > LIMITS.skillFiles) throw new SkillMarketError("bad-request", "下载的技能文件数量超过上限");
		const files = new Map<string, Buffer>();
		let totalBytes = 0;
		for (const raw of payload.files) {
			if (!isPlainObject(raw) || typeof raw.path !== "string" || typeof raw.contents !== "string") {
				throw new SkillMarketError("market-unavailable", "下载结果包含非法文件条目");
			}
			const path = normalizeRemotePath(raw.path);
			const buffer = Buffer.from(raw.contents, "utf8");
			totalBytes += buffer.byteLength;
			if (totalBytes > LIMITS.skillTotalBytes) throw new SkillMarketError("bad-request", "下载的技能总大小超过上限");
			if (files.has(path)) throw new SkillMarketError("market-unavailable", `下载结果包含重复路径：${path}`);
			files.set(path, buffer);
		}
		const meta = this.metaFromFiles(files, name);
		return {
			meta,
			files,
			origin: repo,
			...(typeof payload.hash === "string" && payload.hash !== "" ? { hash: payload.hash } : {}),
		};
	}

	// ------------------------------------------------------------ 安装写入

	/** 从文件表中解析 SKILL.md，并要求描述非空。 */
	private metaFromFiles(files: Map<string, Buffer>, fallbackName: string): SkillMeta {
		const skillFile = files.get("SKILL.md");
		if (skillFile === undefined) throw new SkillMarketError("bad-request", "技能缺少 SKILL.md");
		const meta = parseSkillMeta(skillFile.toString("utf8"), fallbackName, true);
		if (meta === undefined) throw new SkillMarketError("bad-request", "技能的 SKILL.md 缺少合法的 name 或 description");
		return meta;
	}

	/** 把技能文件写到临时目录并原子替换安装目录，同时更新安装记录。 */
	private writeInstalledSkill(
		source: SkillMarketSource,
		skillId: string,
		files: Map<string, Buffer>,
		meta: SkillMeta,
		options: { overwrite: boolean; origin?: string; contentHash?: string },
	): InstalledSkillInfo {
		const root = this.skillsDir();
		const target = join(root, meta.name);
		const existed = existsSync(target);
		if (existed && !options.overwrite) {
			throw new SkillMarketError("conflict", `同名技能已安装：${meta.name}；确认后覆盖`);
		}
		mkdirSync(root, { recursive: true });
		const stage = join(root, `.stage-${randomUUID()}`);
		const backup = join(root, `.old-${randomUUID()}`);
		const previousRecords = this.readInstallRecords();
		const now = new Date().toISOString();
		const record: InstallRecord = {
			name: meta.name,
			sourceId: source.id,
			sourceName: source.name,
			kind: source.kind,
			sourceLocation: source.location,
			skillId,
			...(options.origin === undefined ? {} : { origin: options.origin }),
			...(options.contentHash === undefined ? {} : { contentHash: options.contentHash }),
			installedAt: previousRecords.find((item) => item.name === meta.name)?.installedAt ?? now,
			updatedAt: now,
		};
		const nextRecords = [...previousRecords.filter((item) => item.name !== meta.name), record];
		try {
			mkdirSync(stage, { recursive: true });
			for (const [rawPath, content] of files) {
				const path = normalizeRemotePath(rawPath);
				const destination = join(stage, path);
				mkdirSync(dirname(destination), { recursive: true });
				writeFileSync(destination, content);
			}
			if (existed) renameSync(target, backup);
			renameSync(stage, target);
			try {
				this.writeInstallRecords(nextRecords);
			}
			catch (error) {
				// 记录写入失败时回滚目录，避免留下「装了但没来源」的半成品。
				rmSync(target, { recursive: true, force: true });
				if (existed) renameSync(backup, target);
				throw error;
			}
			if (existed) rmSync(backup, { recursive: true, force: true });
		}
		catch (error) {
			rmSync(stage, { recursive: true, force: true });
			if (existed && existsSync(backup) && !existsSync(target)) {
				try {
					renameSync(backup, target);
				}
				catch {
					/* 回滚失败时保留备份目录，避免继续掩盖原错误。 */
				}
			}
			if (error instanceof SkillMarketError) throw error;
			const message = error instanceof Error ? error.message : String(error);
			throw new SkillMarketError("market-unavailable", `写入技能失败：${message}`);
		}
		return {
			name: meta.name,
			description: meta.description,
			path: join(target, "SKILL.md"),
			sourceId: source.id,
			sourceName: source.name,
			kind: source.kind,
			...(options.origin === undefined ? {} : { origin: options.origin }),
			installedAt: record.installedAt,
		};
	}

	// ------------------------------------------------------------ HTTP

	/** 读取 JSON（限制大小与超时）；解析失败按市场错误返回。 */
	private async fetchJson(url: string, maxBytes: number): Promise<unknown> {
		const text = await this.fetchText(url, maxBytes, "application/json");
		try {
			return JSON.parse(text) as unknown;
		}
		catch {
			throw new SkillMarketError("market-unavailable", `响应不是合法 JSON：${url}`);
		}
	}

	/** 读取原始字节（限制大小与超时）。 */
	private async fetchBytes(url: string, maxBytes: number, accept: string): Promise<Buffer> {
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
		try {
			const response = await this.fetchImpl(url, {
				method: "GET",
				headers: { accept, "user-agent": "dsh-prompt-scope" },
				redirect: "follow",
				signal: controller.signal,
			});
			if (!response.ok) {
				await response.body?.cancel().catch(() => {});
				throw new SkillMarketError("market-unavailable", `请求失败（HTTP ${String(response.status)}）：${url}`);
			}
			const declared = Number(response.headers.get("content-length") ?? "");
			if (Number.isFinite(declared) && declared > maxBytes) {
				await response.body?.cancel().catch(() => {});
				throw new SkillMarketError("market-unavailable", `响应超过大小限制：${url}`);
			}
			if (response.body === null) {
				const buffer = Buffer.from(await response.arrayBuffer());
				if (buffer.byteLength > maxBytes) throw new SkillMarketError("market-unavailable", `响应超过大小限制：${url}`);
				return buffer;
			}
			const reader = response.body.getReader();
			const chunks: Buffer[] = [];
			let total = 0;
			for (;;) {
				const { done, value } = await reader.read();
				if (done) break;
				if (value === undefined) continue;
				total += value.byteLength;
				if (total > maxBytes) {
					await reader.cancel();
					throw new SkillMarketError("market-unavailable", `响应超过大小限制：${url}`);
				}
				chunks.push(Buffer.from(value));
			}
			return Buffer.concat(chunks);
		}
		catch (error) {
			if (error instanceof SkillMarketError) throw error;
			const message = error instanceof Error ? error.message : String(error);
			throw new SkillMarketError("market-unavailable", `无法访问 ${url}：${message}`);
		}
		finally {
			clearTimeout(timer);
		}
	}

	/** 读取文本（按 UTF-8 解码）。 */
	private async fetchText(url: string, maxBytes: number, accept: string): Promise<string> {
		return (await this.fetchBytes(url, maxBytes, accept)).toString("utf8");
	}
}
