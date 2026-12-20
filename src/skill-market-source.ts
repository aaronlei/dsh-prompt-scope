/**
 * Skills 市场 / 技能库来源的规范化与身份计算。
 *
 * 三类来源共用同一条记录：
 *   - `skills-sh`：兼容 skills.sh HTTP API 的技能市场（搜索、榜单、下载）；
 *   - `github`：GitHub 上的技能库仓库（按仓库树发现 `SKILL.md`）；
 *   - `local`：本地技能库目录（扫描目录内的 `SKILL.md`）。
 *
 * 来源只保存「哪里」和「叫什么」，不保存目录缓存或安装状态；安装状态由
 * `skill-installs.json` 记录。`id` 由规范化后的来源身份计算，同一来源重复添加
 * 会得到同一个 id，便于去重和 UI 选择。
 *
 * @module dsh-prompt-scope/skill-market-source
 */
import { createHash } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import { basename, isAbsolute, posix, resolve } from "node:path";
import {
	canonicalRemoteMarketLocation,
	REMOTE_MARKETS,
	remoteMarketInfo,
} from "./skill-market-platform.ts";

/** 技能市场来源类型。 */
export type SkillMarketKind = "skills-sh" | "github" | "local";

/** 一个已保存的技能市场 / 技能库来源。 */
export interface SkillMarketSource {
	/** 由来源身份计算的稳定 id（`market-<12 位十六进制>`）。 */
	id: string;
	/** 来源类型。 */
	kind: SkillMarketKind;
	/** 展示名称；未填写时按来源推导。 */
	name: string;
	/** 规范位置：本地绝对路径、`owner/repo` 或市场基础 URL（无尾斜杠）。 */
	location: string;
	/** GitHub 仓库引用（分支 / 标签 / 提交）；缺省使用默认分支。 */
	ref?: string;
	/** GitHub 仓库内限定扫描的子目录（POSIX 相对路径）。 */
	path?: string;
}

/** 来源字段上限（与 `settings.json` 校验共用）。 */
export const SKILL_MARKET_LIMITS = {
	/** 最多添加多少个来源。 */
	sources: 32,
	/** 展示名称长度上限。 */
	name: 80,
	/** 位置文本长度上限。 */
	location: 4096,
	/** GitHub 引用长度上限。 */
	ref: 200,
	/** GitHub 子目录长度上限。 */
	path: 500,
} as const;

/** 来源类型取值清单。 */
export const SKILL_MARKET_KINDS: readonly SkillMarketKind[] = ["skills-sh", "github", "local"];

/** GitHub 仓库 `owner/repo` 片段合法性。 */
const GITHUB_SEGMENT = /^[A-Za-z0-9_.-]+$/u;

/** 来源输入里允许出现的字段。 */
const SOURCE_KEYS = ["id", "kind", "name", "location", "ref", "path"] as const;

/** 解析后的 GitHub 位置。 */
interface GithubLocation {
	repo: string;
	ref?: string;
	path?: string;
}

/** 来源校验错误；调用方按 `bad-request` 呈现。 */
export class SkillMarketSourceError extends Error {
	/** 与路由层一致的业务错误码。 */
	readonly code = "bad-request" as const;

	constructor(message: string) {
		super(message);
		this.name = "SkillMarketSourceError";
	}
}

/** 取一个必须为非空字符串的字段。 */
function readText(value: unknown, label: string, max: number): string {
	if (typeof value !== "string") throw new SkillMarketSourceError(`${label} 必须是字符串`);
	const trimmed = value.trim();
	if (trimmed === "") throw new SkillMarketSourceError(`${label} 不能为空`);
	if (trimmed.length > max) throw new SkillMarketSourceError(`${label} 长度不能超过 ${max}`);
	return trimmed;
}

/** 校验 GitHub 引用：分支 / 标签 / 提交。 */
function normalizeRef(value: unknown): string | undefined {
	if (value === undefined || value === null) return undefined;
	const ref = readText(value, "ref", SKILL_MARKET_LIMITS.ref);
	if (/\s/u.test(ref) || ref.includes("..") || ref.includes("@{") || ref.includes("\\") || ref.includes("\0")) {
		throw new SkillMarketSourceError(`GitHub ref 非法：${ref}`);
	}
	if (!/^[A-Za-z0-9._/-]+$/u.test(ref) || ref.startsWith("-") || ref.endsWith("/")) {
		throw new SkillMarketSourceError(`GitHub ref 非法：${ref}`);
	}
	return ref;
}

/** 校验 GitHub 仓库内的相对子目录。 */
function normalizeSubpath(value: unknown): string | undefined {
	if (value === undefined || value === null) return undefined;
	const raw = readText(value, "path", SKILL_MARKET_LIMITS.path);
	if (raw.includes("\\") || raw.includes("\0")) throw new SkillMarketSourceError(`GitHub 子目录非法：${raw}`);
	if (raw.startsWith("/")) throw new SkillMarketSourceError(`GitHub 子目录必须是相对路径：${raw}`);
	const normalized = posix.normalize(raw).replace(/^\.\//u, "").replace(/\/+$/u, "");
	if (normalized === "." || normalized === "") return undefined;
	if (normalized === ".." || normalized.startsWith("../") || normalized.includes("/../")) {
		throw new SkillMarketSourceError(`GitHub 子目录不能越出仓库根：${raw}`);
	}
	return normalized;
}

/** 校验并规范化 `owner/repo`。 */
function normalizeRepo(value: string): string {
	const repo = value.replace(/\.git$/u, "").replace(/^\/+|\/+$/gu, "");
	const parts = repo.split("/");
	if (parts.length !== 2) throw new SkillMarketSourceError(`GitHub 仓库应为 owner/repo：${value}`);
	const [owner, name] = parts;
	for (const part of [owner, name]) {
		if (part === undefined || !GITHUB_SEGMENT.test(part) || part === "." || part === "..") {
			throw new SkillMarketSourceError(`GitHub 仓库名非法：${value}`);
		}
	}
	return `${owner}/${name}`;
}

/** 解析 GitHub 仓库位置：`owner/repo` 或 `https://github.com/owner/repo[/tree/<ref>/<path>]`。 */
function parseGithubLocation(raw: string): GithubLocation {
	if (!raw.includes("://") && !raw.startsWith("git@")) {
		return { repo: normalizeRepo(raw) };
	}
	if (raw.startsWith("git@")) throw new SkillMarketSourceError("暂不支持 SSH 形式；请使用 https://github.com/owner/repo");
	let url: URL;
	try {
		url = new URL(raw);
	}
	catch {
		throw new SkillMarketSourceError(`GitHub 地址非法：${raw}`);
	}
	if (url.protocol !== "https:" && url.protocol !== "http:") {
		throw new SkillMarketSourceError(`GitHub 地址必须使用 http(s)：${raw}`);
	}
	if (url.username !== "" || url.password !== "") throw new SkillMarketSourceError("GitHub 地址不能包含账号或密码");
	if (url.hostname !== "github.com" && url.hostname !== "www.github.com") {
		throw new SkillMarketSourceError(`技能库目前只支持 github.com 仓库：${raw}`);
	}
	const segments = url.pathname.split("/").filter((part) => part !== "");
	if (segments.length < 2) throw new SkillMarketSourceError(`GitHub 仓库地址不完整：${raw}`);
	const repo = normalizeRepo(`${segments[0]}/${segments[1]}`);
	if (segments.length === 2) return { repo };
	const marker = segments[2];
	if (marker !== "tree" && marker !== "blob") {
		throw new SkillMarketSourceError(`GitHub 地址只支持仓库或 /tree/<ref>/<path>：${raw}`);
	}
	const ref = segments[3];
	if (ref === undefined) throw new SkillMarketSourceError(`GitHub 地址缺少 ref：${raw}`);
	const path = segments.slice(4).join("/");
	return { repo, ref, ...(path === "" ? {} : { path }) };
}

/** 规范化 skills.sh 兼容市场的基础 URL。 */
function normalizeMarketLocation(raw: string): string {
	let url: URL;
	try {
		url = new URL(raw);
	}
	catch {
		throw new SkillMarketSourceError(`市场地址非法：${raw}`);
	}
	if (url.protocol !== "https:" && url.protocol !== "http:") {
		throw new SkillMarketSourceError(`市场地址必须使用 http(s)：${raw}`);
	}
	if (url.username !== "" || url.password !== "") throw new SkillMarketSourceError("市场地址不能包含账号或密码");
	if (url.hash !== "") throw new SkillMarketSourceError("市场地址不能包含 # 片段");
	if (url.search !== "") throw new SkillMarketSourceError("市场地址不能包含查询参数");
	// 内置平台（skills.sh / SkillsMP / Tessl Registry）统一到固定基础地址，
	// 避免 /registry、/skills 等路径差异产生重复来源。
	const canonical = canonicalRemoteMarketLocation(raw);
	if (canonical !== undefined) return canonical;
	const pathname = url.pathname.replace(/\/+$/u, "");
	return `${url.origin}${pathname}`;
}

/**
 * 由来源身份计算稳定 id。
 *
 * 同一 `kind + location + ref + path` 永远得到同一个 id；`name` 可改，不影响 id，
 * 因而改名不会让「已安装技能来自哪个来源」失去关联。
 */
export function skillMarketId(source: Pick<SkillMarketSource, "kind" | "location" | "ref" | "path">): string {
	const identity = [source.kind, source.location, source.ref ?? "", source.path ?? ""].join("\n");
	return `market-${createHash("sha1").update(identity, "utf8").digest("hex").slice(0, 12)}`;
}

/**
 * 规范化一份用户提交或磁盘读出的来源记录。
 *
 * @param value - 原始对象；允许携带 `id`（会被重新计算并覆盖）。
 * @param options.checkLocal - 是否校验本地库目录存在；保存设置时为 true，
 *   读取展示历史记录时为 false（目录可能已被删除）。
 */
export function normalizeSkillMarketSource(
	value: unknown,
	options: { checkLocal?: boolean } = {},
): SkillMarketSource {
	if (value === null || typeof value !== "object" || Array.isArray(value)) {
		throw new SkillMarketSourceError("来源必须是对象");
	}
	const record = value as Record<string, unknown>;
	for (const key of Object.keys(record)) {
		if (!(SOURCE_KEYS as readonly string[]).includes(key)) {
			throw new SkillMarketSourceError(`来源含未知字段：${key}`);
		}
	}
	const kind = record.kind;
	if (kind !== "skills-sh" && kind !== "github" && kind !== "local") {
		throw new SkillMarketSourceError(`来源类型非法：${String(kind)}`);
	}
	const rawLocation = readText(record.location, "location", SKILL_MARKET_LIMITS.location);

	let location: string;
	let defaultName: string;
	let ref: string | undefined;
	let path: string | undefined;

	if (kind === "local") {
		if (!isAbsolute(rawLocation)) throw new SkillMarketSourceError(`本地技能库必须是绝对路径：${rawLocation}`);
		location = resolve(rawLocation);
		if (options.checkLocal === true) {
			if (!existsSync(location)) throw new SkillMarketSourceError(`本地技能库目录不存在：${location}`);
			let stat;
			try {
				stat = statSync(location);
			}
			catch {
				throw new SkillMarketSourceError(`本地技能库目录不可访问：${location}`);
			}
			if (!stat.isDirectory()) throw new SkillMarketSourceError(`本地技能库必须是目录：${location}`);
		}
		defaultName = basename(location) || location;
	}
	else if (kind === "github") {
		const parsed = parseGithubLocation(rawLocation);
		const explicitRef = normalizeRef(record.ref);
		const explicitPath = normalizeSubpath(record.path);
		ref = explicitRef ?? normalizeRef(parsed.ref);
		path = explicitPath ?? normalizeSubpath(parsed.path);
		location = parsed.repo;
		defaultName = parsed.repo.split("/")[1] ?? parsed.repo;
	}
	else {
		location = normalizeMarketLocation(rawLocation);
		defaultName = canonicalRemoteMarketLocation(location) === undefined
			? new URL(location).host
			: remoteMarketInfo(location).defaultName;
	}

	const rawName = record.name === undefined || record.name === null || record.name === ""
		? undefined
		: readText(record.name, "name", SKILL_MARKET_LIMITS.name);
	const name = rawName ?? defaultName;
	if (name.length > SKILL_MARKET_LIMITS.name) {
		throw new SkillMarketSourceError(`来源名称长度不能超过 ${SKILL_MARKET_LIMITS.name}`);
	}
	const normalized: SkillMarketSource = { id: "", kind, name, location };
	if (ref !== undefined) normalized.ref = ref;
	if (path !== undefined) normalized.path = path;
	normalized.id = skillMarketId(normalized);
	return normalized;
}

/** 插件默认自带的三个远程技能市场（skills.sh、SkillsMP、Tessl Registry）。 */
export function defaultSkillMarkets(): SkillMarketSource[] {
	return REMOTE_MARKETS.map((market) => normalizeSkillMarketSource({
		kind: "skills-sh",
		location: market.defaultLocation,
		name: market.defaultName,
	}));
}

/**
 * 把默认市场补进已保存的来源列表。
 *
 * 同一平台的已有来源（包括用户保存的别名地址，如 `https://tessl.io/registry`）
 * 保留原配置、不再重复添加；这样默认市场对老用户同样可见，也不重复展示。
 */
export function mergeDefaultSkillMarkets(saved: readonly SkillMarketSource[] = []): SkillMarketSource[] {
	const merged = [...saved];
	for (const market of REMOTE_MARKETS) {
		const exists = saved.some((source) => source.kind === "skills-sh"
			&& canonicalRemoteMarketLocation(source.location) === market.defaultLocation);
		if (exists) continue;
		merged.push(normalizeSkillMarketSource({
			kind: "skills-sh",
			location: market.defaultLocation,
			name: market.defaultName,
		}));
	}
	return merged;
}

/** 磁盘上的来源记录是否具有正确的基本形态（不校验本地目录是否存在）。 */
export function isStoredSkillMarketSource(value: unknown): value is SkillMarketSource {
	if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
	const record = value as Record<string, unknown>;
	if (record.kind !== "skills-sh" && record.kind !== "github" && record.kind !== "local") return false;
	if (typeof record.id !== "string" || !/^market-[0-9a-f]{12}$/u.test(record.id)) return false;
	if (typeof record.name !== "string" || record.name.trim() === "" || record.name.length > SKILL_MARKET_LIMITS.name) return false;
	if (typeof record.location !== "string" || record.location.length === 0 || record.location.length > SKILL_MARKET_LIMITS.location) return false;
	if (record.ref !== undefined && (typeof record.ref !== "string" || record.ref.length > SKILL_MARKET_LIMITS.ref)) return false;
	if (record.path !== undefined && (typeof record.path !== "string" || record.path.length > SKILL_MARKET_LIMITS.path)) return false;
	return true;
}

/** 校验一组来源：规范化、去重并限制数量。 */
export function normalizeSkillMarketSources(value: unknown): SkillMarketSource[] {
	if (!Array.isArray(value)) throw new SkillMarketSourceError("skillMarkets 必须是数组");
	if (value.length > SKILL_MARKET_LIMITS.sources) {
		throw new SkillMarketSourceError(`skillMarkets 最多 ${String(SKILL_MARKET_LIMITS.sources)} 项`);
	}
	const sources: SkillMarketSource[] = [];
	const seen = new Set<string>();
	for (const item of value) {
		// 本地库目录可能被移动或删除；保存时不强求存在，目录页会给出可读错误，
		// 也避免一个失效来源让整份列表无法增删/保存。
		const source = normalizeSkillMarketSource(item, { checkLocal: false });
		if (seen.has(source.id)) continue;
		seen.add(source.id);
		sources.push(source);
	}
	return sources;
}
