import { createRequire } from "node:module";
import { basename, delimiter, dirname, isAbsolute, join, posix, relative, resolve, sep } from "node:path";
import Schema from "@deepseek-ai/schemastery";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, rmdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { zstdDecompressSync } from "node:zlib";
import { resolveAgentsHome, resolveDshHome } from "@deepseek-ai/dsh-home-paths";
import { RUN_CODE_NAME } from "@deepseek-ai/dsh-tools";
import { createScope, scopeChainOf, scopeOf, scopeParentOf } from "@deepseek-ai/dsh-scope";
import { PERSONA_PREFIX_SECTION, PERSONA_SUFFIX_SECTION, renderPrompt } from "@deepseek-ai/dsh-system-prompt";
import * as McpClient from "@deepseek-ai/dsh-mcp-client";
import { fileURLToPath } from "node:url";
import { Buffer as Buffer$1 } from "node:buffer";
// src/config.ts
/**
* 插件配置。
*
* 规则：任何可能因部署而不同的值都必须是配置字段；默认值写在 schema 上，
* 非法配置在插件加载期抛错（fail loudly），不要等到运行中才暴露。
*
* @module dsh-prompt-scope/config
*/
/** Schemastery schema：Cordis 在加载期用它校验配置并填充默认值。 */
const Config = Schema.object({
	storageDir: Schema.string().default(""),
	promptMode: Schema.union([
		"append",
		"replace-prefix",
		"replace-suffix",
		"replace-both"
	]).default("append"),
	exposeTools: Schema.boolean().default(false),
	maxBackups: Schema.natural().default(5),
	locked: Schema.boolean().default(false),
	ignoreAgentsMd: Schema.boolean().default(true),
	sessionCacheMax: Schema.natural().default(200),
	disabledSkillSources: Schema.array(String).default([]),
	disabledInstructionSources: Schema.array(String).default([]),
	pendingSelectionTtlMs: Schema.natural().default(12e4),
	extraSkillRoots: Schema.array(String).default([]),
	extraAgentsRoots: Schema.array(String).default([])
});
/** 校验配置边界；非法值在加载期抛错。 */
function assertConfig(config) {
	if (!Number.isInteger(config.maxBackups) || config.maxBackups < 0 || config.maxBackups > 100) throw new Error(`[prompt-scope] maxBackups 必须是 0..100 的整数，收到：${String(config.maxBackups)}`);
	if (!Number.isInteger(config.sessionCacheMax) || config.sessionCacheMax < 1) throw new Error(`[prompt-scope] sessionCacheMax 必须是正整数，收到：${String(config.sessionCacheMax)}`);
	if (!Number.isInteger(config.pendingSelectionTtlMs) || config.pendingSelectionTtlMs < 0) throw new Error(`[prompt-scope] pendingSelectionTtlMs 必须是非负整数，收到：${String(config.pendingSelectionTtlMs)}`);
	for (const root of config.extraSkillRoots) if (!isAbsolute(root)) throw new Error(`[prompt-scope] extraSkillRoots 必须是绝对路径，收到：${root}`);
	for (const root of config.extraAgentsRoots) if (!isAbsolute(root)) throw new Error(`[prompt-scope] extraAgentsRoots 必须是绝对路径，收到：${root}`);
}
// src/runtime/util.ts
/**
* 运行时通用工具：错误归一、token 估算与模板渲染。
*
* @module dsh-prompt-scope/runtime/util
*/
/** 取错误消息文本。 */
function errorMessage$1(error) {
	if (error instanceof Error) return error.message;
	return String(error);
}
/**
* 估算 token 数：ASCII 约 4 字符/token，非 ASCII 约 1 字符/token。
* 仅用于面板展示，不作为计费依据。
*/
function estimateTokens(text) {
	let ascii = 0;
	let wide = 0;
	for (const char of text) if (char.codePointAt(0) > 127) wide += 1;
	else ascii += 1;
	return Math.ceil(ascii / 4 + wide);
}
/**
* 替换 `{{var}}` 模板变量；未知变量原样保留，不抛错。
*
* @param body - 原始模板。
* @param vars - 变量值。
* @returns 渲染后的文本。
*/
function renderTemplate(body, vars) {
	return body.replaceAll(/\{\{\s*([a-z][a-z0-9_]*)\s*\}\}/g, (match, name) => {
		const value = vars[name];
		return typeof value === "string" ? value : match;
	});
}
// src/http.ts
/**
* 本地 HTTP 路由。
*
* 走宿主的 `connection.fetch` 精确 Fetch 路由：请求已经过 `/api` 共享通道的
* Host/Origin 校验与浏览器 cookie 认证，只有 owner principal 能到达这里。
* 因此本插件不再重复实现门禁；请求体与 op 参数仍需自行校验。
*
* 协议：`POST /api/prompt-scope`，body `{ op, args? }`，响应
* `{ ok: true, ... }` / `{ ok: false, code, error }`。
*
* @module dsh-prompt-scope/http
*/
/** 插件 id，同时用于诊断与路由归属。 */
const PLUGIN_ID = "dsh-prompt-scope";
/** 路由路径。 */
const ROUTE = "/api/prompt-scope";
/** 请求体上限：管理面板的 JSON 不会超过它。 */
const MAX_BODY_BYTES = 1048576;
/** 业务错误：`code` 原样返回给 Client，HTTP 状态仍为 200。 */
var OpError = class extends Error {
	/** 稳定的业务错误码。 */
	code;
	constructor(code, message) {
		super(message);
		this.name = "OpError";
		this.code = code;
	}
};
/** 建一个空的 op 注册表。 */
function createOpRegistry() {
	const handlers = /* @__PURE__ */ new Map();
	return {
		register(op, handler) {
			if (!/^[a-z][a-z0-9]*(?:\.[a-z][a-z0-9-]*)*$/.test(op)) throw new Error(`[prompt-scope] 非法 op 名：${op}`);
			if (handlers.has(op)) throw new Error(`[prompt-scope] op 重复注册：${op}`);
			handlers.set(op, handler);
		},
		get: (op) => handlers.get(op),
		list: () => [...handlers.keys()].sort()
	};
}
/** 构造 JSON 响应。 */
function jsonResponse(status, payload) {
	return new Response(JSON.stringify(payload), {
		status,
		headers: {
			"content-type": "application/json; charset=utf-8",
			"cache-control": "no-store"
		}
	});
}
/** 从错误对象取业务码。 */
function errorCode(error) {
	const code = error?.code;
	return typeof code === "string" ? code : void 0;
}
/**
* 注册路由。
*
* @param deps - connection 服务、op 表与诊断信息。
* @returns 路由的 disposer。
*/
function registerRoute(deps) {
	const route = {
		path: ROUTE,
		methods: ["POST"],
		requestBody: "buffered",
		fetch: async (request) => {
			const text = await request.text();
			if (text.length > MAX_BODY_BYTES) return jsonResponse(413, {
				ok: false,
				code: "body-too-large",
				error: "请求体过大"
			});
			let payload;
			try {
				payload = text.trim() === "" ? {} : JSON.parse(text);
			} catch (error) {
				return jsonResponse(400, {
					ok: false,
					code: "bad-json",
					error: `请求体不是合法 JSON：${errorMessage$1(error)}`
				});
			}
			if (payload === null || typeof payload !== "object" || Array.isArray(payload)) return jsonResponse(400, {
				ok: false,
				code: "bad-request",
				error: "请求体必须是对象"
			});
			const body = payload;
			const op = typeof body.op === "string" ? body.op : "";
			if (op === "") return jsonResponse(400, {
				ok: false,
				code: "bad-request",
				error: "缺少 op"
			});
			const args = body.args !== null && typeof body.args === "object" && !Array.isArray(body.args) ? body.args : {};
			if (op === "ping") return jsonResponse(200, {
				ok: true,
				plugin: PLUGIN_ID,
				...deps.info?.() ?? {}
			});
			const handler = deps.ops.get(op);
			if (handler === void 0) return jsonResponse(404, {
				ok: false,
				code: "unknown-op",
				error: `未知 op：${op}`
			});
			try {
				return jsonResponse(200, {
					ok: true,
					...await handler(args)
				});
			} catch (error) {
				const code = errorCode(error);
				if (code !== void 0) return jsonResponse(200, {
					ok: false,
					code,
					error: errorMessage$1(error)
				});
				deps.logger.warn(`[prompt-scope] op ${op} 失败：${errorMessage$1(error)}`);
				return jsonResponse(500, {
					ok: false,
					code: "internal",
					error: errorMessage$1(error)
				});
			}
		}
	};
	const dispose = deps.connection.fetch.register(route);
	return () => {
		Promise.resolve(dispose).then((release) => release()).catch((error) => deps.logger.warn(`[prompt-scope] 路由卸载失败：${errorMessage$1(error)}`));
	};
}
// src/placement.ts
/** 三段对应的宿主 section 名；预览与运行时共用，避免两处文案漂移。 */
const PLACEMENT_SECTIONS = {
	prefix: "deployment:persona-prefix",
	profile: "prompt-scope:profile",
	suffix: "deployment:persona-suffix"
};
/** 默认：三处都不动、独立段不填（等价于旧 append 且无正文行为）。 */
function defaultPlacement() {
	return {
		prefix: {
			action: "keep",
			body: ""
		},
		profile: {
			enabled: false,
			body: ""
		},
		suffix: {
			action: "keep",
			body: ""
		}
	};
}
/**
* 由旧的四态 mode + 原正文映射到三段配置（加载期迁移用）。
*
* 旧语义是「正文放 3050，0/10200 按位填空隐藏」，因此：
*   - append          → 正文进 profile；prefix/suffix keep
*   - replace-prefix  → 正文进 profile；prefix remove；suffix keep
*   - replace-suffix  → 正文进 profile；prefix keep；suffix remove
*   - replace-both    → 正文进 profile；prefix/suffix remove
* 这样旧档案升级后行为完全不变，用户再逐位改成 custom 即可。
*/
function placementFromLegacyMode(mode, body) {
	const placement = defaultPlacement();
	placement.profile = {
		enabled: true,
		body
	};
	const resolved = mode === "replace" ? "replace-both" : mode ?? "append";
	if (resolved === "replace-prefix" || resolved === "replace-both") placement.prefix.action = "remove";
	if (resolved === "replace-suffix" || resolved === "replace-both") placement.suffix.action = "remove";
	return placement;
}
/**
* 把三段配置展开成预览 section：keep 不出现，remove 出现为空段，custom/启用则带正文。
*
* `append`（编辑时临时追加文本）始终并入 profile 段，与会话运行时的合并顺序一致。
*/
function placementPreviewSections(placement, legacyBody, append, render) {
	const renderedAppend = append === "" ? "" : render(append);
	const join = (...parts) => parts.filter((part) => part.trim() !== "").join("\n\n").trim();
	const sections = [];
	if (placement === void 0) {
		const body = join(render(legacyBody), renderedAppend);
		if (body !== "") sections.push({
			name: PLACEMENT_SECTIONS.profile,
			order: 3050,
			text: body
		});
		return sections;
	}
	const prefix = placement.prefix.action === "keep" ? void 0 : placement.prefix.action === "remove" ? "" : render(placement.prefix.body);
	if (prefix !== void 0) sections.push({
		name: PLACEMENT_SECTIONS.prefix,
		order: 0,
		text: prefix
	});
	let profile = placement.profile.enabled ? render(placement.profile.body) : "";
	if (renderedAppend !== "") profile = join(profile, renderedAppend);
	if (placement.profile.enabled || renderedAppend !== "") sections.push({
		name: PLACEMENT_SECTIONS.profile,
		order: 3050,
		text: profile
	});
	const suffix = placement.suffix.action === "keep" ? void 0 : placement.suffix.action === "remove" ? "" : render(placement.suffix.body);
	if (suffix !== void 0) sections.push({
		name: PLACEMENT_SECTIONS.suffix,
		order: 10200,
		text: suffix
	});
	return sections;
}
// src/shared.ts
/**
* store、runtime 与 ops 共用的通用函数。
*
* 这些函数不依赖任何一方，放在根目录以避免同一实现出现多份。
*
* @module dsh-prompt-scope/shared
*/
/** 计算工作区层的 key：`sha1(cwd)` 前 16 位小写十六进制。 */
function workspaceKey(cwd) {
	return createHash("sha1").update(cwd, "utf8").digest("hex").slice(0, 16);
}
/** 是否为普通对象（排除 null 与数组）。 */
function isPlainObject(value) {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}
/** 当前时间（ISO 8601）。 */
function nowIso() {
	return (/* @__PURE__ */ new Date()).toISOString();
}
/**
* 名单是否允许某个名字。
*
* `disabled` 优先；`only` 时只允许 `enabled` 成员（空名单=全部停用），
* `all` 时全部允许。缺省 `mode` 保持旧语义（`enabled` 非空=白名单）。
*/
function isAllowed(name, selection) {
	if (selection.disabled.includes(name)) return false;
	if (selection.mode === "all") return true;
	if (selection.mode === "only") return selection.enabled.includes(name);
	return selection.enabled.length === 0 || selection.enabled.includes(name);
}
// src/storage.ts
/**
* 数据目录与文件工具。
*
* 全部数据落在插件自管目录（默认 `$DSH_HOME/prompt-scope/`）：
* 不写 profile 的 `cordis.patch.yml`，不写 `~/.agents`。
*
* @module dsh-prompt-scope/storage
*/
/** 插件自管数据目录名。 */
const DATA_DIR_NAME = "prompt-scope";
/** 数据目录下的固定子目录。 */
const SUB_DIRS = [
	"prompts",
	"plans",
	"layers",
	"sessions",
	"pending",
	"trash",
	"backups",
	"skills"
];
/**
* 解析数据目录。
*
* @param config - 插件配置。
* @returns 绝对路径；`storageDir` 不是绝对路径时抛错（加载期失败）。
*/
function resolveDataDir(config) {
	const configured = config.storageDir.trim();
	if (configured !== "") {
		if (!isAbsolute(configured)) throw new Error(`[prompt-scope] storageDir 必须是绝对路径，收到：${configured}`);
		return resolve(configured);
	}
	const home = process.env.DSH_HOME?.trim() || join(homedir(), ".dsh");
	return join(home, DATA_DIR_NAME);
}
/** 确保数据目录与其子目录存在。 */
function ensureDataDir(dataDir) {
	for (const name of ["", ...SUB_DIRS]) mkdirSync(join(dataDir, name), { recursive: true });
}
/**
* 读取 JSON 文件；文件缺失或损坏时返回 `fallback`。
*
* @param file - 文件路径。
* @param fallback - 读取失败时的返回值。
*/
function readJson$1(file, fallback) {
	try {
		if (!existsSync(file)) return fallback;
		return JSON.parse(readFileSync(file, "utf8"));
	} catch {
		return fallback;
	}
}
/** 按文件路径计算稳定的备份目录名。 */
function backupDirFor(backupRoot, file) {
	const hash = createHash("sha1").update(resolve(file)).digest("hex").slice(0, 16);
	return join(backupRoot, hash);
}
/**
* 保留最近 `maxBackups` 份备份，其余删除。
*
* @param dir - 备份目录。
* @param maxBackups - 保留份数。
*/
function pruneBackups(dir, maxBackups) {
	if (maxBackups <= 0) {
		rmSync(dir, {
			recursive: true,
			force: true
		});
		return;
	}
	let names;
	try {
		names = readdirSync(dir).filter((name) => name.endsWith(".json")).sort();
	} catch {
		return;
	}
	for (const name of names.slice(0, Math.max(0, names.length - maxBackups))) try {
		rmSync(join(dir, name), { force: true });
	} catch {}
}
/**
* 原子写 JSON：先写临时文件，再 rename 覆盖；写前保留最近 `maxBackups` 份备份。
*
* @param file - 目标文件路径。
* @param value - 要序列化的值。
* @param maxBackups - 保留的备份份数。
* @param options - 备份根目录（默认 `<dirname>/.backups`）。
*/
function atomicWriteJson(file, value, maxBackups, options) {
	mkdirSync(dirname(file), { recursive: true });
	const resolvedFile = resolve(file);
	if (existsSync(resolvedFile) && maxBackups > 0) {
		const dir = backupDirFor(options?.backupRoot ?? join(dirname(resolvedFile), ".backups"), resolvedFile);
		mkdirSync(dir, { recursive: true });
		const stamp = (/* @__PURE__ */ new Date()).toISOString().replaceAll(/[:.]/g, "-");
		copyFileSync(resolvedFile, join(dir, `${stamp}-${String(process.pid)}.json`));
		pruneBackups(dir, maxBackups);
	}
	const temp = `${resolvedFile}.tmp-${String(process.pid)}-${String(Date.now())}`;
	writeFileSync(temp, `${JSON.stringify(value, null, "	")}\n`, "utf8");
	renameSync(temp, resolvedFile);
}
/** 列出目录下的 JSON 文件（绝对路径），目录缺失时为空。 */
function listJsonFiles(dir) {
	try {
		return readdirSync(dir).filter((name) => name.endsWith(".json")).sort().map((name) => join(dir, name));
	} catch {
		return [];
	}
}
// src/skill-market-platform.ts
/** 插件默认自带的三个远程技能市场（顺序即默认展示顺序）。 */
const REMOTE_MARKETS = [
	{
		platform: "skills-sh",
		defaultLocation: "https://skills.sh",
		defaultName: "skills.sh",
		searchMin: 2,
		allowEmptyQuery: true
	},
	{
		platform: "skillsmp",
		defaultLocation: "https://skillsmp.com",
		defaultName: "SkillsMP",
		searchMin: 1,
		allowEmptyQuery: false
	},
	{
		platform: "tessl",
		defaultLocation: "https://tessl.io",
		defaultName: "Tessl Registry",
		searchMin: 1,
		allowEmptyQuery: true
	}
];
/** 取 URL 主机名；非法地址返回 undefined。 */
function hostnameOf(location) {
	try {
		return new URL(location).hostname.toLowerCase();
	} catch {
		return;
	}
}
/** 平台匹配用的主机名集合（含常见别称与 API 域名）。 */
const PLATFORM_HOSTS = {
	"skills-sh": ["skills.sh", "www.skills.sh"],
	skillsmp: ["skillsmp.com", "www.skillsmp.com"],
	tessl: [
		"tessl.io",
		"www.tessl.io",
		"api.tessl.io"
	]
};
/**
* 按地址识别远程市场平台。
*
* 未知主机一律按 `skills-sh` 兼容协议处理，与改动前行为一致。
*/
function remoteMarketPlatform(location) {
	const host = hostnameOf(location);
	if (host === void 0) return "skills-sh";
	for (const platform of ["skillsmp", "tessl"]) if (PLATFORM_HOSTS[platform].includes(host)) return platform;
	return "skills-sh";
}
/** 取平台配置；未知主机按 skills.sh 兼容协议处理。 */
function remoteMarketInfo(location) {
	const platform = remoteMarketPlatform(location);
	return REMOTE_MARKETS.find((market) => market.platform === platform) ?? REMOTE_MARKETS[0];
}
/**
* 把内置平台地址规范成其固定基础地址。
*
* 例如 `https://tessl.io/registry`、`https://api.tessl.io` 都规范成
* `https://tessl.io`；未知主机返回 undefined（沿用调用方的市场地址规范化）。
*/
function canonicalRemoteMarketLocation(location) {
	const host = hostnameOf(location);
	if (host === void 0) return void 0;
	for (const market of REMOTE_MARKETS) if (PLATFORM_HOSTS[market.platform].includes(host)) return market.defaultLocation;
}
// src/skill-market-source.ts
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
/** 来源字段上限（与 `settings.json` 校验共用）。 */
const SKILL_MARKET_LIMITS = {
	/** 最多添加多少个来源。 */
	sources: 32,
	/** 展示名称长度上限。 */
	name: 80,
	/** 位置文本长度上限。 */
	location: 4096,
	/** GitHub 引用长度上限。 */
	ref: 200,
	/** GitHub 子目录长度上限。 */
	path: 500
};
/** GitHub 仓库 `owner/repo` 片段合法性。 */
const GITHUB_SEGMENT = /^[A-Za-z0-9_.-]+$/u;
/** 来源输入里允许出现的字段。 */
const SOURCE_KEYS = [
	"id",
	"kind",
	"name",
	"location",
	"ref",
	"path"
];
/** 来源校验错误；调用方按 `bad-request` 呈现。 */
var SkillMarketSourceError = class extends Error {
	/** 与路由层一致的业务错误码。 */
	code = "bad-request";
	constructor(message) {
		super(message);
		this.name = "SkillMarketSourceError";
	}
};
/** 取一个必须为非空字符串的字段。 */
function readText(value, label, max) {
	if (typeof value !== "string") throw new SkillMarketSourceError(`${label} 必须是字符串`);
	const trimmed = value.trim();
	if (trimmed === "") throw new SkillMarketSourceError(`${label} 不能为空`);
	if (trimmed.length > max) throw new SkillMarketSourceError(`${label} 长度不能超过 ${max}`);
	return trimmed;
}
/** 校验 GitHub 引用：分支 / 标签 / 提交。 */
function normalizeRef(value) {
	if (value === void 0 || value === null) return void 0;
	const ref = readText(value, "ref", SKILL_MARKET_LIMITS.ref);
	if (/\s/u.test(ref) || ref.includes("..") || ref.includes("@{") || ref.includes("\\") || ref.includes("\0")) throw new SkillMarketSourceError(`GitHub ref 非法：${ref}`);
	if (!/^[A-Za-z0-9._/-]+$/u.test(ref) || ref.startsWith("-") || ref.endsWith("/")) throw new SkillMarketSourceError(`GitHub ref 非法：${ref}`);
	return ref;
}
/** 校验 GitHub 仓库内的相对子目录。 */
function normalizeSubpath(value) {
	if (value === void 0 || value === null) return void 0;
	const raw = readText(value, "path", SKILL_MARKET_LIMITS.path);
	if (raw.includes("\\") || raw.includes("\0")) throw new SkillMarketSourceError(`GitHub 子目录非法：${raw}`);
	if (raw.startsWith("/")) throw new SkillMarketSourceError(`GitHub 子目录必须是相对路径：${raw}`);
	const normalized = posix.normalize(raw).replace(/^\.\//u, "").replace(/\/+$/u, "");
	if (normalized === "." || normalized === "") return void 0;
	if (normalized === ".." || normalized.startsWith("../") || normalized.includes("/../")) throw new SkillMarketSourceError(`GitHub 子目录不能越出仓库根：${raw}`);
	return normalized;
}
/** 校验并规范化 `owner/repo`。 */
function normalizeRepo(value) {
	const parts = value.replace(/\.git$/u, "").replace(/^\/+|\/+$/gu, "").split("/");
	if (parts.length !== 2) throw new SkillMarketSourceError(`GitHub 仓库应为 owner/repo：${value}`);
	const [owner, name] = parts;
	for (const part of [owner, name]) if (part === void 0 || !GITHUB_SEGMENT.test(part) || part === "." || part === "..") throw new SkillMarketSourceError(`GitHub 仓库名非法：${value}`);
	return `${owner}/${name}`;
}
/** 解析 GitHub 仓库位置：`owner/repo` 或 `https://github.com/owner/repo[/tree/<ref>/<path>]`。 */
function parseGithubLocation(raw) {
	if (!raw.includes("://") && !raw.startsWith("git@")) return { repo: normalizeRepo(raw) };
	if (raw.startsWith("git@")) throw new SkillMarketSourceError("暂不支持 SSH 形式；请使用 https://github.com/owner/repo");
	let url;
	try {
		url = new URL(raw);
	} catch {
		throw new SkillMarketSourceError(`GitHub 地址非法：${raw}`);
	}
	if (url.protocol !== "https:" && url.protocol !== "http:") throw new SkillMarketSourceError(`GitHub 地址必须使用 http(s)：${raw}`);
	if (url.username !== "" || url.password !== "") throw new SkillMarketSourceError("GitHub 地址不能包含账号或密码");
	if (url.hostname !== "github.com" && url.hostname !== "www.github.com") throw new SkillMarketSourceError(`技能库目前只支持 github.com 仓库：${raw}`);
	const segments = url.pathname.split("/").filter((part) => part !== "");
	if (segments.length < 2) throw new SkillMarketSourceError(`GitHub 仓库地址不完整：${raw}`);
	const repo = normalizeRepo(`${segments[0]}/${segments[1]}`);
	if (segments.length === 2) return { repo };
	const marker = segments[2];
	if (marker !== "tree" && marker !== "blob") throw new SkillMarketSourceError(`GitHub 地址只支持仓库或 /tree/<ref>/<path>：${raw}`);
	const ref = segments[3];
	if (ref === void 0) throw new SkillMarketSourceError(`GitHub 地址缺少 ref：${raw}`);
	const path = segments.slice(4).join("/");
	return {
		repo,
		ref,
		...path === "" ? {} : { path }
	};
}
/** 规范化 skills.sh 兼容市场的基础 URL。 */
function normalizeMarketLocation(raw) {
	let url;
	try {
		url = new URL(raw);
	} catch {
		throw new SkillMarketSourceError(`市场地址非法：${raw}`);
	}
	if (url.protocol !== "https:" && url.protocol !== "http:") throw new SkillMarketSourceError(`市场地址必须使用 http(s)：${raw}`);
	if (url.username !== "" || url.password !== "") throw new SkillMarketSourceError("市场地址不能包含账号或密码");
	if (url.hash !== "") throw new SkillMarketSourceError("市场地址不能包含 # 片段");
	if (url.search !== "") throw new SkillMarketSourceError("市场地址不能包含查询参数");
	const canonical = canonicalRemoteMarketLocation(raw);
	if (canonical !== void 0) return canonical;
	const pathname = url.pathname.replace(/\/+$/u, "");
	return `${url.origin}${pathname}`;
}
/**
* 由来源身份计算稳定 id。
*
* 同一 `kind + location + ref + path` 永远得到同一个 id；`name` 可改，不影响 id，
* 因而改名不会让「已安装技能来自哪个来源」失去关联。
*/
function skillMarketId(source) {
	const identity = [
		source.kind,
		source.location,
		source.ref ?? "",
		source.path ?? ""
	].join("\n");
	return `market-${createHash("sha1").update(identity, "utf8").digest("hex").slice(0, 12)}`;
}
/**
* 规范化一份用户提交或磁盘读出的来源记录。
*
* @param value - 原始对象；允许携带 `id`（会被重新计算并覆盖）。
* @param options.checkLocal - 是否校验本地库目录存在；保存设置时为 true，
*   读取展示历史记录时为 false（目录可能已被删除）。
*/
function normalizeSkillMarketSource(value, options = {}) {
	if (value === null || typeof value !== "object" || Array.isArray(value)) throw new SkillMarketSourceError("来源必须是对象");
	const record = value;
	for (const key of Object.keys(record)) if (!SOURCE_KEYS.includes(key)) throw new SkillMarketSourceError(`来源含未知字段：${key}`);
	const kind = record.kind;
	if (kind !== "skills-sh" && kind !== "github" && kind !== "local") throw new SkillMarketSourceError(`来源类型非法：${String(kind)}`);
	const rawLocation = readText(record.location, "location", SKILL_MARKET_LIMITS.location);
	let location;
	let defaultName;
	let ref;
	let path;
	if (kind === "local") {
		if (!isAbsolute(rawLocation)) throw new SkillMarketSourceError(`本地技能库必须是绝对路径：${rawLocation}`);
		location = resolve(rawLocation);
		if (options.checkLocal === true) {
			if (!existsSync(location)) throw new SkillMarketSourceError(`本地技能库目录不存在：${location}`);
			let stat;
			try {
				stat = statSync(location);
			} catch {
				throw new SkillMarketSourceError(`本地技能库目录不可访问：${location}`);
			}
			if (!stat.isDirectory()) throw new SkillMarketSourceError(`本地技能库必须是目录：${location}`);
		}
		defaultName = basename(location) || location;
	} else if (kind === "github") {
		const parsed = parseGithubLocation(rawLocation);
		const explicitRef = normalizeRef(record.ref);
		const explicitPath = normalizeSubpath(record.path);
		ref = explicitRef ?? normalizeRef(parsed.ref);
		path = explicitPath ?? normalizeSubpath(parsed.path);
		location = parsed.repo;
		defaultName = parsed.repo.split("/")[1] ?? parsed.repo;
	} else {
		location = normalizeMarketLocation(rawLocation);
		defaultName = canonicalRemoteMarketLocation(location) === void 0 ? new URL(location).host : remoteMarketInfo(location).defaultName;
	}
	const name = (record.name === void 0 || record.name === null || record.name === "" ? void 0 : readText(record.name, "name", SKILL_MARKET_LIMITS.name)) ?? defaultName;
	if (name.length > SKILL_MARKET_LIMITS.name) throw new SkillMarketSourceError(`来源名称长度不能超过 ${SKILL_MARKET_LIMITS.name}`);
	const normalized = {
		id: "",
		kind,
		name,
		location
	};
	if (ref !== void 0) normalized.ref = ref;
	if (path !== void 0) normalized.path = path;
	normalized.id = skillMarketId(normalized);
	return normalized;
}
/**
* 把默认市场补进已保存的来源列表。
*
* 同一平台的已有来源（包括用户保存的别名地址，如 `https://tessl.io/registry`）
* 保留原配置、不再重复添加；这样默认市场对老用户同样可见，也不重复展示。
*/
function mergeDefaultSkillMarkets(saved = []) {
	const merged = [...saved];
	for (const market of REMOTE_MARKETS) {
		if (saved.some((source) => source.kind === "skills-sh" && canonicalRemoteMarketLocation(source.location) === market.defaultLocation)) continue;
		merged.push(normalizeSkillMarketSource({
			kind: "skills-sh",
			location: market.defaultLocation,
			name: market.defaultName
		}));
	}
	return merged;
}
/** 磁盘上的来源记录是否具有正确的基本形态（不校验本地目录是否存在）。 */
function isStoredSkillMarketSource(value) {
	if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
	const record = value;
	if (record.kind !== "skills-sh" && record.kind !== "github" && record.kind !== "local") return false;
	if (typeof record.id !== "string" || !/^market-[0-9a-f]{12}$/u.test(record.id)) return false;
	if (typeof record.name !== "string" || record.name.trim() === "" || record.name.length > SKILL_MARKET_LIMITS.name) return false;
	if (typeof record.location !== "string" || record.location.length === 0 || record.location.length > SKILL_MARKET_LIMITS.location) return false;
	if (record.ref !== void 0 && (typeof record.ref !== "string" || record.ref.length > SKILL_MARKET_LIMITS.ref)) return false;
	if (record.path !== void 0 && (typeof record.path !== "string" || record.path.length > SKILL_MARKET_LIMITS.path)) return false;
	return true;
}
/** 校验一组来源：规范化、去重并限制数量。 */
function normalizeSkillMarketSources(value) {
	if (!Array.isArray(value)) throw new SkillMarketSourceError("skillMarkets 必须是数组");
	if (value.length > SKILL_MARKET_LIMITS.sources) throw new SkillMarketSourceError(`skillMarkets 最多 ${String(SKILL_MARKET_LIMITS.sources)} 项`);
	const sources = [];
	const seen = /* @__PURE__ */ new Set();
	for (const item of value) {
		const source = normalizeSkillMarketSource(item, { checkLocal: false });
		if (seen.has(source.id)) continue;
		seen.add(source.id);
		sources.push(source);
	}
	return sources;
}
// src/store/merge.ts
/**
* 存储层共用的映射工具。
*
* 会话生效配置的合并由 `src/runtime/merge.ts` 负责（按 agent 的层链计算）；
* 本模块只保留存储层读写数据时要用的纯函数。
*
* @module dsh-prompt-scope/store/merge
*/
/** 克隆 `server → 工具名[]` 映射，避免结果与输入共享引用。 */
function cloneToolMap(source) {
	const result = {};
	for (const [server, tools] of Object.entries(source ?? {})) result[server] = [...tools];
	return result;
}
// src/store/validate.ts
/**
* 外部入参校验、错误类型与路径安全。
*
* 所有来自 HTTP op 的入参都在这里显式校验：未知字段拒绝、长度/数组上限、
* ID slug 与路径穿越拒绝。非法输入一律抛 `StoreError`，由路由层映射为可读响应。
*
* @module dsh-prompt-scope/store/validate
*/
/** 带业务错误码的统一错误类型。 */
var StoreError = class extends Error {
	code;
	constructor(code, message) {
		super(message);
		this.name = "StoreError";
		this.code = code;
	}
};
/** 构造 bad-request 错误。 */
function badRequest(message) {
	return new StoreError("bad-request", message);
}
/** 字段长度与数组上限。 */
const LIMITS$1 = {
	/** ID 最大长度（slug 正则已含上限）。 */
	id: 64,
	/** 名称最大长度。 */
	name: 80,
	/** 说明最大长度。 */
	description: 500,
	/** 提示词正文最大长度。 */
	body: 2e5,
	/** 标签个数上限。 */
	tags: 10,
	/** 单个标签长度上限。 */
	tag: 32,
	/** 临时追加文本长度上限。 */
	promptAppend: 2e5,
	/** 名单数组长度上限。 */
	listItems: 500,
	/** 名单单项长度上限。 */
	listItem: 200,
	/** 回收站引用长度上限。 */
	trashRef: 256
};
/** 合法 ID：kebab-case slug。 */
const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;
/** workspace 层 key：sha1(cwd) 前 16 位。 */
const WORKSPACE_KEY_PATTERN = /^[0-9a-f]{16}$/;
/** session 层 key 禁止的字符：路径分隔符、NUL 与其余控制字符。 */
const SESSION_KEY_FORBIDDEN = /[/\\\u0000-\u001f]/;
/** 回收站文件名（ref）：`<kind>-<id>-<ts>.json`；`layer` 的 id 是层 key。 */
const TRASH_REF_PATTERN = /^(prompt|plan|layer)-([a-z0-9][a-z0-9-]{0,63})-(\d{1,20})\.json$/;
/** 断言入参是普通对象。 */
function assertRecord(value, label) {
	if (!isPlainObject(value)) throw badRequest(`${label} 必须是对象`);
	return value;
}
/** 拒绝未知字段（`additionalProperties: false`）。 */
function assertKnownKeys(record, allowed, label) {
	for (const key of Object.keys(record)) if (!allowed.includes(key)) throw badRequest(`${label} 含未知字段：${key}`);
}
/** 断言文本字段，返回原值。 */
function assertText(value, label, options) {
	if (typeof value !== "string") throw badRequest(`${label} 必须是字符串`);
	const min = options.min ?? 0;
	if (value.length < min) throw badRequest(`${label} 长度不能小于 ${min}`);
	if (value.length > options.max) throw badRequest(`${label} 长度不能超过 ${options.max}`);
	return value;
}
/** 断言名字字段：去首尾空白后 1..max，返回去空白后的值。 */
function assertName(value, label, max = LIMITS$1.name) {
	if (typeof value !== "string") throw badRequest(`${label} 必须是字符串`);
	const name = value.trim();
	if (name.length === 0) throw badRequest(`${label} 不能为空`);
	if (name.length > max) throw badRequest(`${label} 长度不能超过 ${max}`);
	return name;
}
/** 断言 ID slug。 */
function assertSlug(value, label) {
	if (typeof value !== "string" || !ID_PATTERN.test(value)) throw badRequest(`${label} 必须是 kebab-case slug（^[a-z0-9][a-z0-9-]{0,63}$）`);
	return value;
}
/** 断言布尔值。 */
function assertBoolean(value, label) {
	if (typeof value !== "boolean") throw badRequest(`${label} 必须是布尔值`);
	return value;
}
/** 断言枚举值。 */
function assertEnum(value, allowed, label) {
	if (typeof value !== "string" || !allowed.includes(value)) throw badRequest(`${label} 必须是 ${allowed.join("/")} 之一`);
	return value;
}
/** 合法的注入方式枚举（新写入只接受这四种）。 */
const PROMPT_MODES = [
	"append",
	"replace-prefix",
	"replace-suffix",
	"replace-both"
];
/**
* 校验并归一化注入方式。
*
* 旧数据/旧客户端的 `replace` 视为 `replace-both`，在边界处直接归一，
* 让内部只流转四态枚举。
*/
function assertPromptMode(value) {
	if (value === "replace") return "replace-both";
	return assertEnum(value, PROMPT_MODES, "mode");
}
/** 人设位操作枚举。 */
function assertPersonaAction(value, label) {
	return assertEnum(value, [
		"keep",
		"remove",
		"custom"
	], label);
}
/**
* 校验三段定制配置。三个位置各自独立；每段正文都有长度上限。
* `custom` / profile.enabled=true 时正文必须先在 UI 填好，这里不强制非空
* （允许空段作为合法的"自定义为空"，例如希望某位置留白）。
*/
function validatePlacement(value) {
	const record = assertRecord(value, "placement");
	assertKnownKeys(record, [
		"prefix",
		"profile",
		"suffix"
	], "placement");
	const prefix = assertRecord(record.prefix, "placement.prefix");
	assertKnownKeys(prefix, ["action", "body"], "placement.prefix");
	const suffix = assertRecord(record.suffix, "placement.suffix");
	assertKnownKeys(suffix, ["action", "body"], "placement.suffix");
	const profile = assertRecord(record.profile, "placement.profile");
	assertKnownKeys(profile, ["enabled", "body"], "placement.profile");
	return {
		prefix: {
			action: assertPersonaAction(prefix.action, "placement.prefix.action"),
			body: assertText(prefix.body, "placement.prefix.body", { max: LIMITS$1.body })
		},
		profile: {
			enabled: assertBoolean(profile.enabled, "placement.profile.enabled"),
			body: assertText(profile.body, "placement.profile.body", { max: LIMITS$1.body })
		},
		suffix: {
			action: assertPersonaAction(suffix.action, "placement.suffix.action"),
			body: assertText(suffix.body, "placement.suffix.body", { max: LIMITS$1.body })
		}
	};
}
/** 校验技能名/MCP server 名/工具名：非空、无控制字符、长度受限。 */
function assertToken(value, label, max = LIMITS$1.listItem) {
	if (typeof value !== "string") throw badRequest(`${label} 必须是字符串`);
	if (value.length === 0) throw badRequest(`${label} 不能为空`);
	if (value.length > max) throw badRequest(`${label} 长度不能超过 ${max}`);
	if (/[\u0000-\u001f]/.test(value)) throw badRequest(`${label} 不能包含控制字符`);
	return value;
}
/**
* 归一化字符串名单：去重、逐项校验、长度上限。
*
* @param value - 原始数组。
* @param label - 错误信息中的字段名。
* @param options.max - 数组长度上限。
* @param options.itemMax - 单项长度上限。
*/
function normalizeStringList(value, label, options = {}) {
	if (!Array.isArray(value)) throw badRequest(`${label} 必须是字符串数组`);
	const max = options.max ?? LIMITS$1.listItems;
	const itemMax = options.itemMax ?? LIMITS$1.listItem;
	if (value.length > max) throw badRequest(`${label} 最多 ${max} 项`);
	const result = [];
	const seen = /* @__PURE__ */ new Set();
	for (const item of value) {
		const token = assertToken(item, label, itemMax);
		if (seen.has(token)) continue;
		seen.add(token);
		result.push(token);
	}
	return result;
}
/** 校验作用域。 */
function validateScope(value) {
	return assertEnum(value, [
		"global",
		"workspace",
		"session"
	], "scope");
}
/**
* 归一化作用域层的 key。
*
* - global：固定 "global"；
* - workspace：优先由 cwd 推导 sha1 前 16 位，也接受显式 key，两者不一致则拒绝；
* - session：sessionId 原样使用，拒绝路径分隔符与 ".."。
*
* @param scope - 已校验的作用域。
* @param keyInput - 原始 key。
* @param cwdInput - 原始 cwd（可选）。
*/
function normalizeLayerKey(scope, keyInput, cwdInput) {
	const providedKey = keyInput === void 0 || keyInput === null || keyInput === "" ? void 0 : keyInput;
	if (scope === "global") {
		if (providedKey !== void 0 && providedKey !== "global") throw badRequest("global 层的 key 必须是 \"global\"");
		return { key: "global" };
	}
	const cwd = cwdInput === void 0 || cwdInput === null || cwdInput === "" ? void 0 : assertText(cwdInput, "cwd", {
		max: 4096,
		min: 1
	});
	if (scope === "workspace") {
		if (cwd !== void 0) {
			const derived = workspaceKey(cwd);
			if (providedKey !== void 0) {
				if (assertText(providedKey, "key", {
					max: LIMITS$1.id,
					min: 1
				}) !== derived) throw badRequest("workspace key 与 cwd 推导结果不一致");
			}
			return {
				key: derived,
				cwd
			};
		}
		const key = assertText(providedKey, "key", {
			max: LIMITS$1.id,
			min: 1
		});
		if (!WORKSPACE_KEY_PATTERN.test(key)) throw badRequest("workspace key 必须是 sha1(cwd) 的前 16 位小写十六进制");
		return { key };
	}
	const key = assertText(providedKey, "key", {
		max: 128,
		min: 1
	});
	if (key.includes("..") || SESSION_KEY_FORBIDDEN.test(key)) throw badRequest("session key 必须是合法 sessionId（不含路径分隔符/控制字符/..）");
	return { key };
}
/**
* 校验技能名单覆盖对象；未提供的子字段保持 undefined。
*
* `mode` 可选：旧客户端/旧数据只带名单，读取方按「`enabled` 非空=only、空=all」
* 归一，这里不替调用方改写语义。
*
* 同一名字同时出现在 `enabled` 与 `disabled` 时拒绝：`disabled` 恒优先，
* 这类写入必然是笔误，静默接受只会让配置看起来生效、实际不生效。
*/
function validateSkillOverride(value, label) {
	const record = assertRecord(value, label);
	assertKnownKeys(record, [
		"mode",
		"enabled",
		"disabled"
	], label);
	const result = {};
	if (record.mode !== void 0) result.mode = validateSelectionMode(record.mode, `${label}.mode`);
	if (record.enabled !== void 0) result.enabled = normalizeStringList(record.enabled, `${label}.enabled`);
	if (record.disabled !== void 0) result.disabled = normalizeStringList(record.disabled, `${label}.disabled`);
	if (result.mode !== void 0) assertModeListConsistent(result.mode, result.enabled ?? [], label);
	if (result.enabled !== void 0 && result.disabled !== void 0) {
		const disabledSet = new Set(result.disabled);
		const conflict = result.enabled.filter((name) => disabledSet.has(name));
		if (conflict.length > 0) throw badRequest(`${label} 中同一技能不能同时启用和禁用：${conflict.join(", ")}`);
	}
	return result;
}
/**
* 归一化完整技能选择（用于方案、快照等「无上层可继承」的场景）。
*
* `mode` 缺省时按旧语义推断：`enabled` 非空=only，空=all；
* `all` 模式下列表恒为空，与 MCP / 插件工具组的选择模型一致。
*
* @param input - 磁盘上的技能选择（可能来自旧数据，缺 `mode`）。
*/
function normalizeSkillSelection(input) {
	const mode = input?.mode ?? ((input?.enabled?.length ?? 0) > 0 ? "only" : "all");
	return {
		mode,
		enabled: mode === "all" ? [] : [...input?.enabled ?? []],
		disabled: [...input?.disabled ?? []]
	};
}
/** 校验启用模式。 */
function validateSelectionMode(value, label) {
	if (value === "all" || value === "only") return value;
	throw badRequest(`${label} 必须是 "all" 或 "only"`);
}
/**
* 校验 mode 与名单的一致性。
*
* `all` 表示「不限、新项默认开」，不允许再带名单；`only` 允许空名单（=全部停用）。
*/
function assertModeListConsistent(mode, list, label) {
	if (mode === "all" && list.length > 0) throw badRequest(`${label}：mode=all 时名单必须为空`);
}
/** 校验名单与黑名单不重叠。 */
function assertNoConflict(list, disabled, label, noun) {
	const disabledSet = new Set(disabled);
	const conflict = list.filter((name) => disabledSet.has(name));
	if (conflict.length > 0) throw badRequest(`${label} 中同一 ${noun} 不能同时启用和禁用：${conflict.join(", ")}`);
}
/** 校验真实 MCP 选择覆盖对象（字段均可选；用于层覆盖与方案入参）。 */
function validateMcpOverride(value, label) {
	const record = assertRecord(value, label);
	assertKnownKeys(record, [
		"mode",
		"servers",
		"disabled",
		"disabledTools",
		"knownTools"
	], label);
	const result = {};
	if (record.mode !== void 0) result.mode = validateSelectionMode(record.mode, `${label}.mode`);
	if (record.servers !== void 0) result.servers = normalizeStringList(record.servers, `${label}.servers`, { max: 200 });
	if (record.disabled !== void 0) result.disabled = normalizeStringList(record.disabled, `${label}.disabled`, { max: 200 });
	if (result.mode !== void 0) assertModeListConsistent(result.mode, result.servers ?? [], label);
	if (result.servers !== void 0 && result.disabled !== void 0) assertNoConflict(result.servers, result.disabled, label, "server");
	if (record.disabledTools !== void 0) result.disabledTools = validateToolMap(record.disabledTools, `${label}.disabledTools`);
	if (record.knownTools !== void 0) result.knownTools = validateToolMap(record.knownTools, `${label}.knownTools`);
	return result;
}
/** 归一化插件工具组名单：组名来自工具名前两段，字符集与全局排除名单一致。 */
function normalizeGroupList(value, label) {
	const groups = normalizeStringList(value, label, { max: 200 });
	for (const group of groups) if (!TOOL_SOURCE_PATTERN.test(group) || group.startsWith("mcp__") || group.startsWith("plugin:")) throw badRequest(`${label} 含非法工具组：${group}`);
	return groups;
}
/** 校验插件工具组选择覆盖对象（字段均可选；用于层覆盖与方案入参）。 */
function validatePluginToolsOverride(value, label) {
	const record = assertRecord(value, label);
	assertKnownKeys(record, [
		"mode",
		"groups",
		"disabled",
		"disabledTools"
	], label);
	const result = {};
	if (record.mode !== void 0) result.mode = validateSelectionMode(record.mode, `${label}.mode`);
	if (record.groups !== void 0) result.groups = normalizeGroupList(record.groups, `${label}.groups`);
	if (record.disabled !== void 0) result.disabled = normalizeStringList(record.disabled, `${label}.disabled`, { max: 200 });
	if (result.mode !== void 0) assertModeListConsistent(result.mode, result.groups ?? [], label);
	if (result.groups !== void 0 && result.disabled !== void 0) assertNoConflict(result.groups, result.disabled, label, "工具组");
	if (record.disabledTools !== void 0) result.disabledTools = validateToolMap(record.disabledTools, `${label}.disabledTools`);
	return result;
}
/** 校验完整的真实 MCP 选择（快照、方案用）：所有字段必填且一致。 */
function validateMcpSelection(value, label) {
	const record = assertRecord(value, label);
	assertKnownKeys(record, [
		"mode",
		"servers",
		"disabled",
		"disabledTools",
		"knownTools"
	], label);
	const mode = validateSelectionMode(record.mode, `${label}.mode`);
	const servers = record.servers === void 0 ? [] : normalizeStringList(record.servers, `${label}.servers`, { max: 200 });
	const disabled = record.disabled === void 0 ? [] : normalizeStringList(record.disabled, `${label}.disabled`, { max: 200 });
	assertModeListConsistent(mode, servers, label);
	assertNoConflict(servers, disabled, label, "server");
	return {
		mode,
		servers,
		disabled,
		disabledTools: validateToolMap(record.disabledTools ?? {}, `${label}.disabledTools`),
		...record.knownTools !== void 0 ? { knownTools: validateToolMap(record.knownTools, `${label}.knownTools`) } : {}
	};
}
/** 校验完整的插件工具组选择（快照、方案用）：所有字段必填且一致。 */
function validatePluginToolsSelection(value, label) {
	const record = assertRecord(value, label);
	assertKnownKeys(record, [
		"mode",
		"groups",
		"disabled",
		"disabledTools"
	], label);
	const mode = validateSelectionMode(record.mode, `${label}.mode`);
	const groups = record.groups === void 0 ? [] : normalizeGroupList(record.groups, `${label}.groups`);
	const disabled = record.disabled === void 0 ? [] : normalizeStringList(record.disabled, `${label}.disabled`, { max: 200 });
	assertModeListConsistent(mode, groups, label);
	assertNoConflict(groups, disabled, label, "工具组");
	return {
		mode,
		groups,
		disabled,
		disabledTools: validateToolMap(record.disabledTools ?? {}, `${label}.disabledTools`)
	};
}
/**
* 校验 `agentsMd` 覆盖项。
*
* 只允许 `disabled`：按 displayPath 记录被禁用的指令文件。默认全部启用，
* 因此不需要 enabled 白名单（那会与"宿主读到什么就用什么"的默认语义冲突）。
*
* @param value - 原始入参。
* @param label - 错误信息里的字段名。
*/
function validateAgentsMdOverride(value, label) {
	const record = assertRecord(value, label);
	assertKnownKeys(record, ["disabled"], label);
	return { disabled: record.disabled === void 0 ? [] : normalizeStringList(record.disabled, `${label}.disabled`, { max: 200 }) };
}
/** 校验 `server → 工具名[]` 映射（disabledTools 与 knownTools 规则相同）。 */
function validateToolMap(value, label) {
	const source = assertRecord(value, label);
	const servers = Object.keys(source);
	if (servers.length > 200) throw badRequest(`${label} 最多 200 个 server`);
	const result = {};
	for (const server of servers) {
		assertToken(server, `${label} 的 server 名`);
		result[server] = normalizeStringList(source[server], `${label}.${server}`);
	}
	return result;
}
/** 校验逐字段覆盖对象。 */
function validateOverrides(value) {
	if (value === void 0 || value === null) return {};
	const record = assertRecord(value, "overrides");
	assertKnownKeys(record, [
		"promptId",
		"promptAppend",
		"skills",
		"mcp",
		"projectMcp",
		"pluginTools",
		"agentsMd"
	], "overrides");
	const result = {};
	if (record.promptAppend !== void 0) result.promptAppend = record.promptAppend === null ? null : assertText(record.promptAppend, "overrides.promptAppend", { max: LIMITS$1.promptAppend });
	if (record.skills !== void 0) result.skills = validateSkillOverride(record.skills, "overrides.skills");
	if (record.mcp !== void 0) result.mcp = validateMcpOverride(record.mcp, "overrides.mcp");
	if (record.projectMcp !== void 0) result.projectMcp = validateProjectMcpLayerState(record.projectMcp, "overrides.projectMcp");
	if (record.pluginTools !== void 0) result.pluginTools = validatePluginToolsOverride(record.pluginTools, "overrides.pluginTools");
	if (record.agentsMd !== void 0) result.agentsMd = validateAgentsMdOverride(record.agentsMd, "overrides.agentsMd");
	return result;
}
/** 校验项目 MCP 的 server 名列表：去重，最多 50 个。 */
function validateProjectMcpServers(value, label) {
	if (!Array.isArray(value)) throw badRequest(`${label} 必须是字符串数组`);
	if (value.length > SKILL_SETTINGS_LIMITS.projectMcpServers) throw badRequest(`${label} 最多 ${String(SKILL_SETTINGS_LIMITS.projectMcpServers)} 项`);
	const servers = [];
	const seen = /* @__PURE__ */ new Set();
	for (const server of value) {
		if (typeof server !== "string" || !PROJECT_MCP_SERVER_NAME.test(server)) throw badRequest(`${label} 含非法 server 名：${String(server)}`);
		if (seen.has(server)) continue;
		seen.add(server);
		servers.push(server);
	}
	return servers;
}
/**
* 校验工作区/会话层的项目 MCP 状态。
*
* `connected` 不要求是 `started` 的子集：继承工作区的会话只保存连接覆盖，
* `started` 由工作区层提供。
*/
function validateProjectMcpLayerState(value, label) {
	const record = assertRecord(value, label);
	assertKnownKeys(record, [
		"root",
		"fileHash",
		"started",
		"connected"
	], label);
	const root = assertText(record.root, `${label}.root`, {
		max: 4096,
		min: 1
	});
	if (!isAbsolute(root)) throw badRequest(`${label}.root 必须是绝对路径：${root}`);
	const fileHash = assertText(record.fileHash, `${label}.fileHash`, {
		max: 64,
		min: 64
	});
	if (!SHA256.test(fileHash)) throw badRequest(`${label}.fileHash 必须是 sha256 小写十六进制`);
	return {
		root,
		fileHash,
		started: validateProjectMcpServers(record.started ?? [], `${label}.started`),
		connected: validateProjectMcpServers(record.connected ?? [], `${label}.connected`)
	};
}
/**
* 校验 layer.set 入参。
*
* @param options.allowSession - 是否允许写入会话层。用户手工写入（HTTP `layer.set`）
*   一律禁止；会话层只能由运行时在接管时建档，运行时内部写入传 `true`。
*/
function validateLayerSetInput(value, options) {
	const record = assertRecord(value, "layer");
	const internal = options?.allowSession === true;
	assertKnownKeys(record, internal ? [
		"scope",
		"key",
		"planId",
		"promptId",
		"overrides",
		"cwd",
		"snapshot",
		"derived",
		"frozenAt"
	] : [
		"scope",
		"key",
		"planId",
		"promptId",
		"overrides",
		"cwd"
	], "layer");
	const scope = validateScope(record.scope);
	if (scope === "session" && !internal) throw badRequest("会话层由插件在接管会话时自动创建，请在对应会话的能力面板中配置");
	const normalized = normalizeLayerKey(scope, record.key, record.cwd);
	const cwd = normalized.cwd ?? (record.cwd === void 0 || record.cwd === null || record.cwd === "" ? void 0 : assertText(record.cwd, "cwd", {
		max: 4096,
		min: 1
	}));
	if (record.planId === void 0) throw badRequest("layer.planId 必须显式提供（可为 null）");
	const planId = record.planId === null ? null : assertSlug(record.planId, "layer.planId");
	const promptId = record.promptId === void 0 || record.promptId === null ? null : assertSlug(record.promptId, "layer.promptId");
	const sessionOnly = scope === "session";
	const snapshot = internal && sessionOnly && record.snapshot !== void 0 ? validateLayerSnapshot(record.snapshot) : void 0;
	const frozenAt = internal && sessionOnly && record.frozenAt !== void 0 ? assertText(record.frozenAt, "layer.frozenAt", {
		max: 64,
		min: 1
	}) : void 0;
	const derived = internal && sessionOnly && record.derived !== void 0 ? assertBoolean(record.derived, "layer.derived") : void 0;
	const overrides = validateOverrides(record.overrides);
	if (scope !== "session" && overrides.promptAppend !== void 0) throw badRequest("临时追加文本只属于会话层，工作区/全局层不支持 promptAppend");
	return {
		scope,
		key: normalized.key,
		planId,
		promptId,
		...cwd !== void 0 ? { cwd } : {},
		overrides,
		...snapshot !== void 0 ? { snapshot } : {},
		...frozenAt !== void 0 ? { frozenAt } : {},
		...derived !== void 0 ? { derived } : {}
	};
}
/**
* 校验会话层快照。
*
* 快照由运行时从合并结果生成，不来自 HTTP 入参，因此这里只做形态校验，
* 供读取磁盘文件时防守损坏数据。
*/
function validateLayerSnapshot(value) {
	const record = assertRecord(value, "snapshot");
	assertKnownKeys(record, [
		"promptId",
		"promptAppend",
		"skills",
		"mcp",
		"pluginTools",
		"agentsMd"
	], "snapshot");
	const skills = normalizeSkillSelection(validateSkillOverride(record.skills ?? {}, "snapshot.skills"));
	const mcp = validateMcpSelection(record.mcp ?? {}, "snapshot.mcp");
	const pluginTools = validatePluginToolsSelection(record.pluginTools ?? {}, "snapshot.pluginTools");
	const agentsMd = record.agentsMd === void 0 ? {} : assertRecord(record.agentsMd, "snapshot.agentsMd");
	return {
		promptId: record.promptId === null ? null : assertSlug(record.promptId, "snapshot.promptId"),
		promptAppend: record.promptAppend === void 0 || record.promptAppend === null ? "" : assertText(record.promptAppend, "snapshot.promptAppend", { max: LIMITS$1.promptAppend }),
		skills,
		mcp,
		pluginTools,
		agentsMd: { disabled: agentsMd.disabled === void 0 ? [] : normalizeStringList(agentsMd.disabled, "snapshot.agentsMd.disabled") }
	};
}
/** 校验新建人设档案的入参。新客户端传 placement；旧客户端传 body/mode。 */
function validatePromptInput(value) {
	const record = assertRecord(value, "prompt");
	assertKnownKeys(record, [
		"name",
		"description",
		"body",
		"mode",
		"placement",
		"tags"
	], "prompt");
	const name = assertName(record.name, "prompt.name");
	let placement;
	if (record.placement !== void 0) placement = validatePlacement(record.placement);
	else {
		const body = assertText(record.body, "prompt.body", { max: LIMITS$1.body });
		placement = placementFromLegacyMode(record.mode === void 0 ? void 0 : assertPromptMode(record.mode), body);
	}
	const result = {
		name,
		placement,
		body: placement.profile.body
	};
	if (record.description !== void 0) result.description = assertText(record.description, "prompt.description", { max: LIMITS$1.description });
	if (record.mode !== void 0) result.mode = assertPromptMode(record.mode);
	if (record.tags !== void 0) result.tags = normalizeStringList(record.tags, "prompt.tags", {
		max: LIMITS$1.tags,
		itemMax: LIMITS$1.tag
	});
	return result;
}
/** 校验提示词更新补丁；空补丁拒绝。 */
function validatePromptPatch(value) {
	const record = assertRecord(value, "patch");
	assertKnownKeys(record, [
		"name",
		"description",
		"body",
		"mode",
		"placement",
		"tags"
	], "patch");
	if (Object.keys(record).length === 0) throw badRequest("patch 不能为空");
	const result = {};
	if (record.name !== void 0) result.name = assertName(record.name, "patch.name");
	if (record.description !== void 0) result.description = assertText(record.description, "patch.description", { max: LIMITS$1.description });
	if (record.placement !== void 0) result.placement = validatePlacement(record.placement);
	if (record.body !== void 0) result.body = assertText(record.body, "patch.body", { max: LIMITS$1.body });
	if (record.mode !== void 0) result.mode = assertPromptMode(record.mode);
	if (record.tags !== void 0) result.tags = normalizeStringList(record.tags, "patch.tags", {
		max: LIMITS$1.tags,
		itemMax: LIMITS$1.tag
	});
	return result;
}
/** 技能来源标签：小写字母开头，允许数字与连字符。 */
const SKILL_SOURCE_LABEL = /^[a-z][a-z0-9-]{0,63}$/;
/**
* 插件工具组名：由宿主工具名首段派生，字母/数字开头，允许 `_` `-` `.` `:`，最长 64。
*
* 不允许 `mcp__` 开头：那是 MCP server 工具的命名空间，不属于插件自有工具；
* 混进来会让同一批工具同时按两种方式归类。
*/
const TOOL_SOURCE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/;
/** 技能来源设置的数量上限。 */
const SKILL_SETTINGS_LIMITS = {
	/** 自定义根个数。 */
	roots: 32,
	/** 单个根路径长度。 */
	rootLength: 4096,
	/** 排除来源个数。 */
	sources: 64,
	/** 排除的插件工具组个数。 */
	toolSources: 64,
	/** 单个项目状态里的 server 数上限。 */
	projectMcpServers: 50
};
/** 项目 MCP 的 server 名与 mcp-client 的命名空间一致。 */
const PROJECT_MCP_SERVER_NAME = /^[A-Za-z0-9_-]{1,32}$/;
/** 文件内容 sha256。 */
const SHA256 = /^[0-9a-f]{64}$/;
/**
* 校验一组绝对路径：必须存在、类型正确，按解析后的值去重。
*
* 三个附加根（技能/指令/MCP 配置）规则相同，只是要求的存在类型不同，
* 因此共用同一份实现，避免三处各写一遍后校验口径走样。
*
* @param value - 原始值；undefined 视为空列表。
* @param rule - 字段名与要求的类型。
* @returns 去重后的绝对路径。
*/
function validatePathList(value, rule) {
	if (value === void 0) return [];
	if (!Array.isArray(value)) throw badRequest(`${rule.label} 必须是字符串数组`);
	if (value.length > SKILL_SETTINGS_LIMITS.roots) throw badRequest(`${rule.label} 最多 ${String(SKILL_SETTINGS_LIMITS.roots)} 项`);
	const noun = rule.kind === "directory" ? "目录" : "文件";
	const paths = [];
	const seen = /* @__PURE__ */ new Set();
	for (const item of value) {
		if (typeof item !== "string" || item.trim() === "") throw badRequest(`${rule.label} 含非法条目`);
		if (item.length > SKILL_SETTINGS_LIMITS.rootLength) throw badRequest(`${rule.label} 路径过长`);
		if (!isAbsolute(item)) throw badRequest(`${rule.label} 必须是绝对路径：${item}`);
		const resolved = resolve(item);
		if (seen.has(resolved)) continue;
		if (!existsSync(resolved)) throw badRequest(`${rule.label} 的${noun}不存在：${resolved}`);
		let stat;
		try {
			stat = statSync(resolved);
		} catch {
			throw badRequest(`${rule.label} 不可访问：${resolved}`);
		}
		if (!(rule.kind === "directory" ? stat.isDirectory() : stat.isFile())) throw badRequest(`${rule.label} 必须是${noun}：${resolved}`);
		seen.add(resolved);
		paths.push(resolved);
	}
	return paths;
}
/**
* 校验技能来源设置（`settings.save` 入参）。
*
* `skillRoots` / `agentsRoots` 必须是绝对路径且指向已存在的目录；保存前校验而不是扫描时才发现，
* 避免用户保存一个永远不生效的根。重复路径按解析后的值去重。
*/
function validateSkillSettingsInput(value) {
	const record = assertRecord(value, "技能来源设置");
	assertKnownKeys(record, [
		"openaiSkills",
		"skillRoots",
		"agentsRoots",
		"disabledSkillSources",
		"disabledInstructionSources",
		"disabledPluginToolSources",
		"projectMcp",
		"skillMarkets"
	], "技能来源设置");
	if (record.openaiSkills !== void 0 && typeof record.openaiSkills !== "boolean") throw badRequest("openaiSkills 必须是布尔值");
	const result = {};
	if (record.skillRoots !== void 0) result.skillRoots = validatePathList(record.skillRoots, {
		label: "skillRoots",
		kind: "directory"
	});
	if (record.agentsRoots !== void 0) result.agentsRoots = validatePathList(record.agentsRoots, {
		label: "agentsRoots",
		kind: "directory"
	});
	if (record.disabledSkillSources !== void 0) {
		const rawSources = record.disabledSkillSources;
		if (!Array.isArray(rawSources)) throw badRequest("disabledSkillSources 必须是字符串数组");
		if (rawSources.length > SKILL_SETTINGS_LIMITS.sources) throw badRequest(`disabledSkillSources 最多 ${String(SKILL_SETTINGS_LIMITS.sources)} 项`);
		const sources = [];
		const seenSources = /* @__PURE__ */ new Set();
		for (const item of rawSources) {
			if (typeof item !== "string" || !SKILL_SOURCE_LABEL.test(item)) throw badRequest(`disabledSkillSources 含非法来源标签：${String(item)}`);
			if (seenSources.has(item)) continue;
			seenSources.add(item);
			sources.push(item);
		}
		result.disabledSkillSources = sources;
	}
	if (record.disabledInstructionSources !== void 0) {
		const rawSources = record.disabledInstructionSources;
		if (!Array.isArray(rawSources)) throw badRequest("disabledInstructionSources 必须是字符串数组");
		if (rawSources.length > SKILL_SETTINGS_LIMITS.sources) throw badRequest(`disabledInstructionSources 最多 ${String(SKILL_SETTINGS_LIMITS.sources)} 项`);
		const sources = [];
		const seenSources = /* @__PURE__ */ new Set();
		for (const item of rawSources) {
			if (typeof item !== "string" || !SKILL_SOURCE_LABEL.test(item)) throw badRequest(`disabledInstructionSources 含非法来源标签：${String(item)}`);
			if (seenSources.has(item)) continue;
			seenSources.add(item);
			sources.push(item);
		}
		result.disabledInstructionSources = sources;
	}
	if (record.disabledPluginToolSources !== void 0) {
		const rawSources = record.disabledPluginToolSources;
		if (!Array.isArray(rawSources)) throw badRequest("disabledPluginToolSources 必须是字符串数组");
		if (rawSources.length > SKILL_SETTINGS_LIMITS.toolSources) throw badRequest(`disabledPluginToolSources 最多 ${String(SKILL_SETTINGS_LIMITS.toolSources)} 项`);
		const sources = [];
		const seenSources = /* @__PURE__ */ new Set();
		for (const item of rawSources) {
			if (typeof item !== "string" || !TOOL_SOURCE_PATTERN.test(item) || item.startsWith("mcp__")) throw badRequest(`disabledPluginToolSources 含非法工具组：${String(item)}`);
			if (seenSources.has(item)) continue;
			seenSources.add(item);
			sources.push(item);
		}
		result.disabledPluginToolSources = sources;
	}
	if (record.projectMcp !== void 0) result.projectMcp = validateProjectMcpSettings(record.projectMcp);
	if (record.skillMarkets !== void 0) try {
		result.skillMarkets = normalizeSkillMarketSources(record.skillMarkets);
	} catch (error) {
		if (error instanceof SkillMarketSourceError) throw badRequest(error.message);
		throw error;
	}
	return result;
}
/**
* 校验项目 MCP 设置（部分更新）。
*
* 自动连接记录里的 `root` 只要求绝对路径，不要求目录仍存在：项目可能被删除或移动，
* 记录本身不应因此让整份设置保存失败。
*/
function validateProjectMcpSettings(value) {
	const record = assertRecord(value, "projectMcp");
	assertKnownKeys(record, ["enabled"], "projectMcp");
	const result = {};
	if (record.enabled !== void 0) result.enabled = assertBoolean(record.enabled, "projectMcp.enabled");
	return result;
}
/** 校验能力方案保存入参。 */
function validatePlanInput(value) {
	const record = assertRecord(value, "plan");
	assertKnownKeys(record, [
		"id",
		"name",
		"description",
		"tags",
		"promptId",
		"skills",
		"mcp",
		"pluginTools"
	], "plan");
	const result = { name: assertName(record.name, "plan.name") };
	if (record.id !== void 0) result.id = assertSlug(record.id, "plan.id");
	if (record.description !== void 0) result.description = assertText(record.description, "plan.description", { max: LIMITS$1.description });
	if (record.tags !== void 0) result.tags = normalizeStringList(record.tags, "plan.tags", {
		max: LIMITS$1.tags,
		itemMax: LIMITS$1.tag
	});
	if (record.promptId !== void 0) result.promptId = record.promptId === null ? null : assertSlug(record.promptId, "plan.promptId");
	if (record.skills !== void 0) result.skills = validateSkillOverride(record.skills, "plan.skills");
	if (record.mcp !== void 0) result.mcp = validateMcpSelection(record.mcp, "plan.mcp");
	if (record.pluginTools !== void 0) result.pluginTools = validatePluginToolsSelection(record.pluginTools, "plan.pluginTools");
	return result;
}
/** 解析并校验回收站引用，返回结构化信息。 */
function parseTrashRef(value) {
	const ref = assertText(value, "ref", {
		max: LIMITS$1.trashRef,
		min: 1
	});
	const match = TRASH_REF_PATTERN.exec(ref);
	if (match === null) throw badRequest(`非法的回收站引用：${ref}`);
	const [, kind, id, stamp] = match;
	assertSlug(id, "ref.id");
	return {
		ref,
		kind,
		id,
		stamp: Number(stamp)
	};
}
/**
* 拼接并校验路径：结果必须仍位于 `rootDir` 内，防路径穿越。
*
* @param rootDir - 根目录（绝对路径）。
* @param segments - 相对片段。
*/
function resolveWithin(rootDir, ...segments) {
	const root = resolve(rootDir);
	const target = resolve(root, ...segments);
	if (target !== root && !target.startsWith(`${root}${sep}`)) throw badRequest(`路径越界：${segments.join("/")}`);
	return target;
}
// src/store/store.ts
/**
* 存储层：提示词/能力方案 CRUD、三层作用域、回收站、备份与原子写。
*
* 所有写入都走 `storage.atomicWriteJson`（tmp+rename），
* 写前把旧文件快照到 `dataDir/backups/<path-hash>/<ts>.json`，最多保留 `config.maxBackups` 份。
* 删除是软删除：对象整体移入 `dataDir/trash/`，通过 `trashRestore` 恢复。
*
* @module dsh-prompt-scope/store
*/
/** 0.2.2 之前的历史数据目录名（仅迁移使用）。 */
const LEGACY_PRESETS_DIR = "presets";
/** 子目录名。 */
const DIRS = {
	prompts: "prompts",
	plans: "plans",
	layers: "layers",
	trash: "trash",
	backups: "backups",
	sessions: "sessions"
};
/** 层在列表中的排序权重。 */
const SCOPE_ORDER = {
	global: 1,
	workspace: 2,
	session: 3
};
/** 把任意文本压成合法 slug；无法产出时返回空串。 */
function slugify(value, max = LIMITS$1.id) {
	const slug = value.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, max).replace(/-+$/g, "");
	return /^[a-z0-9]/.test(slug) ? slug : "";
}
/** 复制项的展示名：截断后追加 ` (copy)`。 */
function withCopySuffix(name, max = LIMITS$1.name) {
	return `${name.slice(0, max - 7).trimEnd()} (copy)`;
}
function isStringArray(value) {
	return Array.isArray(value) && value.every((item) => typeof item === "string");
}
/** 校验 `server → 工具名[]` 映射（disabledTools/knownTools 共用）。 */
function isToolMap(value) {
	return isPlainObject(value) && Object.values(value).every((tools) => isStringArray(tools));
}
/** 磁盘上可接受的 mode：缺省、四态枚举 + 旧值 `replace`（迁移前）。 */
function isStoredPromptMode(value) {
	return value === void 0 || value === "append" || value === "replace" || value === "replace-prefix" || value === "replace-suffix" || value === "replace-both";
}
/** placement 的基本结构校验（完整字段校验由 validatePlacement 负责）。 */
function isPlacementShape(value) {
	if (!isPlainObject(value)) return false;
	const prefix = value.prefix;
	const suffix = value.suffix;
	const profile = value.profile;
	const actionOk = (a) => a === "keep" || a === "remove" || a === "custom";
	return isPlainObject(prefix) && actionOk(prefix.action) && typeof prefix.body === "string" && isPlainObject(suffix) && actionOk(suffix.action) && typeof suffix.body === "string" && isPlainObject(profile) && typeof profile.enabled === "boolean" && typeof profile.body === "string";
}
function isPromptProfile(value) {
	if (!isPlainObject(value)) return false;
	return typeof value.id === "string" && typeof value.name === "string" && typeof value.description === "string" && typeof value.body === "string" && isStoredPromptMode(value.mode) && (value.placement === void 0 || isPlacementShape(value.placement)) && isStringArray(value.tags) && typeof value.createdAt === "string" && typeof value.updatedAt === "string" && (value.deletedAt === void 0 || typeof value.deletedAt === "string");
}
function isPlan(value) {
	if (!isPlainObject(value)) return false;
	const skills = value.skills;
	const mcp = value.mcp;
	const pluginTools = value.pluginTools;
	return typeof value.id === "string" && typeof value.name === "string" && typeof value.description === "string" && (value.promptId === null || typeof value.promptId === "string") && (value.tags === void 0 || isStringArray(value.tags)) && typeof value.createdAt === "string" && typeof value.updatedAt === "string" && (value.deletedAt === void 0 || typeof value.deletedAt === "string") && isPlainObject(skills) && (skills.mode === void 0 || skills.mode === "all" || skills.mode === "only") && isStringArray(skills.enabled) && isStringArray(skills.disabled) && isPlainObject(mcp) && (mcp.mode === "all" || mcp.mode === "only") && isStringArray(mcp.servers) && isStringArray(mcp.disabled) && isToolMap(mcp.disabledTools) && (mcp.knownTools === void 0 || isToolMap(mcp.knownTools)) && isPlainObject(pluginTools) && (pluginTools.mode === "all" || pluginTools.mode === "only") && isStringArray(pluginTools.groups) && isStringArray(pluginTools.disabled) && isToolMap(pluginTools.disabledTools);
}
function isScopeLayer(value) {
	if (!isPlainObject(value)) return false;
	if (!(value.scope === "global" || value.scope === "workspace" || value.scope === "session")) return false;
	if (typeof value.key !== "string") return false;
	if (!(value.planId === null || typeof value.planId === "string")) return false;
	if (!(value.promptId === void 0 || value.promptId === null || typeof value.promptId === "string")) return false;
	if (!(value.cwd === void 0 || typeof value.cwd === "string")) return false;
	if (!isPlainObject(value.overrides)) return false;
	if (typeof value.updatedAt !== "string") return false;
	if (value.derived !== void 0 && typeof value.derived !== "boolean") return false;
	if (value.frozenAt !== void 0 && typeof value.frozenAt !== "string") return false;
	if (value.snapshot !== void 0) {
		if (value.scope !== "session") return false;
		try {
			validateLayerSnapshot(value.snapshot);
		} catch {
			return false;
		}
	}
	return true;
}
function isSkillSettings(value) {
	if (!isPlainObject(value)) return false;
	if (value.openaiSkills !== void 0 && typeof value.openaiSkills !== "boolean") return false;
	if (value.agentsRoots !== void 0 && !isStringArray(value.agentsRoots)) return false;
	if (value.disabledPluginToolSources !== void 0 && !isStringArray(value.disabledPluginToolSources)) return false;
	if (value.disabledInstructionSources !== void 0 && !isStringArray(value.disabledInstructionSources)) return false;
	if (value.projectMcp !== void 0) {
		if (!isPlainObject(value.projectMcp)) return false;
		if (value.projectMcp.enabled !== void 0 && typeof value.projectMcp.enabled !== "boolean") return false;
	}
	if (value.skillMarkets !== void 0) {
		if (!Array.isArray(value.skillMarkets) || !value.skillMarkets.every(isStoredSkillMarketSource)) return false;
	}
	return isStringArray(value.skillRoots) && isStringArray(value.disabledSkillSources) && typeof value.updatedAt === "string";
}
/** 列表排序：最近更新在前，同时间按 id。 */
function sortByUpdatedDesc(items) {
	return items.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || left.id.localeCompare(right.id));
}
/** 归一化方案：旧数据没有 `skills.mode`，读取时补成显式模式，不写回磁盘。 */
function normalizePlan(plan) {
	return {
		...plan,
		skills: normalizeSkillSelection(plan.skills)
	};
}
/** 从层文件名解析作用域；非法名返回 undefined。 */
function layerScopeOf(filename) {
	for (const scope of [
		"global",
		"workspace",
		"session"
	]) if (filename.startsWith(`${scope}-`)) return scope;
}
/** 归一化真实 MCP 选择：`all` 模式清空名单；未提供 mode 视为 `all`。 */
function toMcpSelection(input) {
	const mode = input?.mode ?? "all";
	const mcp = {
		mode,
		servers: mode === "all" ? [] : [...input?.servers ?? []],
		disabled: [...input?.disabled ?? []],
		disabledTools: cloneToolMap(input?.disabledTools)
	};
	if (input?.knownTools !== void 0) mcp.knownTools = cloneToolMap(input.knownTools);
	return mcp;
}
/** 归一化插件工具组选择：`all` 模式清空名单；未提供 mode 视为 `all`。 */
function toPluginToolsSelection(input) {
	const mode = input?.mode ?? "all";
	return {
		mode,
		groups: mode === "all" ? [] : [...input?.groups ?? []],
		disabled: [...input?.disabled ?? []],
		disabledTools: cloneToolMap(input?.disabledTools)
	};
}
/** 深拷贝真实 MCP 选择。 */
function cloneMcpSelection(source) {
	return {
		mode: source.mode,
		servers: [...source.servers],
		disabled: [...source.disabled],
		disabledTools: cloneToolMap(source.disabledTools),
		...source.knownTools !== void 0 ? { knownTools: cloneToolMap(source.knownTools) } : {}
	};
}
/** 深拷贝插件工具组选择。 */
function clonePluginToolsSelection(source) {
	return {
		mode: source.mode,
		groups: [...source.groups],
		disabled: [...source.disabled],
		disabledTools: cloneToolMap(source.disabledTools)
	};
}
/** 提示词/能力方案存储。实例无可变缓存，文件是唯一权威状态。 */
var PromptScopeStore = class {
	/** 数据目录的绝对路径（只读）。 */
	dataDir;
	config;
	constructor(dataDir, config) {
		this.dataDir = resolve(dataDir);
		this.config = config;
		ensureDataDir(this.dataDir);
		this.migrateLegacyLayout();
	}
	/**
	* 迁移 0.2.2 之前的历史命名：`presets/` 目录、层里的 `presetId`、回收站 `preset-*` 引用。
	*
	* 迁移在构造期完成，之后运行时只认 `plans/`、`planId`、`plan-*`。已是新布局的数据
	* 不受影响；单个文件迁移失败时保留原文件并告警，由正常读取路径继续暴露问题。
	*/
	migrateLegacyLayout() {
		const legacyDir = this.dirOf(LEGACY_PRESETS_DIR);
		const plansDir = this.dirOf(DIRS.plans);
		if (existsSync(legacyDir)) {
			for (const entry of readdirSync(legacyDir, { withFileTypes: true })) {
				if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
				const source = resolveWithin(legacyDir, entry.name);
				const target = resolveWithin(plansDir, entry.name);
				if (existsSync(target)) continue;
				try {
					renameSync(source, target);
				} catch {
					this.warnCorrupt(source);
				}
			}
			try {
				rmdirSync(legacyDir);
			} catch {}
		}
		for (const file of listJsonFiles(this.dirOf(DIRS.layers))) {
			const raw = readJson$1(file, void 0);
			if (!isPlainObject(raw) || !("presetId" in raw)) continue;
			const next = { ...raw };
			if (!("planId" in next)) next.planId = next.presetId;
			delete next.presetId;
			try {
				atomicWriteJson(file, next, this.config.maxBackups, { backupRoot: this.dirOf(DIRS.backups) });
			} catch {
				this.warnCorrupt(file);
			}
		}
		const trashDir = this.dirOf(DIRS.trash);
		for (const entry of readdirSync(trashDir, { withFileTypes: true })) {
			if (!entry.isFile() || !entry.name.startsWith("preset-") || !entry.name.endsWith(".json")) continue;
			const source = resolveWithin(trashDir, entry.name);
			const target = resolveWithin(trashDir, `plan-${entry.name.slice(7)}`);
			if (existsSync(target)) continue;
			try {
				renameSync(source, target);
			} catch {
				this.warnCorrupt(source);
			}
		}
		this.migratePromptModes();
	}
	/**
	* 迁移旧人设档案（活动 + 回收站）：
	*   1. 旧注入方式 `replace` → `replace-both`；
	*   2. 缺失 `placement` 的档案按 `mode` + `body` 补齐三段配置。
	*
	* 幂等、区别于 `config.locked`：这是数据格式升级，只读模式下也要完成。
	* 其他字段损坏的文件交给正常读取路径告警，不在此处理。
	*/
	migratePromptModes() {
		for (const directory of [DIRS.prompts, DIRS.trash]) for (const file of listJsonFiles(this.dirOf(directory))) {
			const raw = readJson$1(file, void 0);
			if (!isPlainObject(raw)) continue;
			const mode = raw.mode === "replace" ? "replace-both" : typeof raw.mode === "string" && [
				"append",
				"replace-prefix",
				"replace-suffix",
				"replace-both"
			].includes(raw.mode) ? raw.mode : "append";
			const needsMode = raw.mode === void 0 || raw.mode === "replace";
			const needsPlacement = raw.placement === void 0 && typeof raw.body === "string";
			if (!needsMode && !needsPlacement) continue;
			const next = {
				...raw,
				mode
			};
			if (needsPlacement) next.placement = placementFromLegacyMode(mode === "append" || mode === "replace-prefix" || mode === "replace-suffix" || mode === "replace-both" ? mode : void 0, raw.body);
			try {
				atomicWriteJson(file, next, this.config.maxBackups, { backupRoot: this.dirOf(DIRS.backups) });
			} catch {
				this.warnCorrupt(file);
			}
		}
	}
	/**
	* 列出人设档案。
	*
	* @param includeDeleted - 为 true 时把回收站中的提示词也并入结果（带 deletedAt）。
	*/
	listPrompts(includeDeleted = false) {
		const items = this.readRecords(DIRS.prompts, isPromptProfile).filter((item) => includeDeleted || item.deletedAt === void 0);
		if (includeDeleted) {
			const active = new Set(items.map((item) => item.id));
			for (const entry of this.readTrashEntries()) {
				if (entry.kind !== "prompt" || active.has(entry.id)) continue;
				items.push(entry.item);
			}
		}
		return sortByUpdatedDesc(items);
	}
	/** 按 ID 读取人设档案；不存在（或已在回收站）抛 not-found。 */
	getPrompt(id) {
		const item = this.getRecord(DIRS.prompts, assertSlug(id, "id"), isPromptProfile, "提示词");
		if (item.deletedAt !== void 0) throw new StoreError("not-found", `提示词已在回收站：${id}`);
		return item;
	}
	/** 新建人设档案；ID 由名称生成并保证唯一。 */
	createPrompt(input) {
		this.assertWritable();
		const clean = validatePromptInput(input);
		const id = this.allocateId(DIRS.prompts, clean.name, "prompt");
		const timestamp = nowIso();
		const item = {
			id,
			name: clean.name,
			description: clean.description ?? "",
			placement: clean.placement,
			body: clean.placement.profile.body,
			mode: clean.mode ?? "append",
			tags: clean.tags !== void 0 ? [...clean.tags] : [],
			createdAt: timestamp,
			updatedAt: timestamp
		};
		this.writeJson(this.recordFile(DIRS.prompts, id), item);
		return item;
	}
	/** 部分更新人设档案；未提供的字段保持不变。 */
	updatePrompt(id, patch) {
		this.assertWritable();
		const current = this.getPrompt(id);
		const clean = validatePromptPatch(patch);
		let placement = clean.placement ?? current.placement;
		if (clean.placement === void 0 && clean.body !== void 0) placement = {
			...placement,
			profile: {
				...placement.profile,
				body: clean.body
			}
		};
		const item = {
			id: current.id,
			name: clean.name ?? current.name,
			description: clean.description ?? current.description,
			placement,
			body: placement.profile.body,
			mode: clean.mode ?? "append",
			tags: clean.tags !== void 0 ? [...clean.tags] : [...current.tags],
			createdAt: current.createdAt,
			updatedAt: nowIso()
		};
		this.writeJson(this.recordFile(DIRS.prompts, current.id), item);
		return item;
	}
	/** 复制人设档案（名称追加 ` (copy)`，ID 重新分配）。 */
	duplicatePrompt(id) {
		this.assertWritable();
		const source = this.getPrompt(id);
		const timestamp = nowIso();
		const item = {
			id: this.allocateId(DIRS.prompts, `${source.id}-copy`, "prompt"),
			name: withCopySuffix(source.name),
			description: source.description,
			placement: {
				prefix: { ...source.placement.prefix },
				profile: { ...source.placement.profile },
				suffix: { ...source.placement.suffix }
			},
			body: source.placement.profile.body,
			mode: source.mode,
			tags: [...source.tags],
			createdAt: timestamp,
			updatedAt: timestamp
		};
		this.writeJson(this.recordFile(DIRS.prompts, item.id), item);
		return item;
	}
	/** 软删除提示词：移入回收站，返回带 deletedAt 的快照。 */
	deletePrompt(id) {
		this.assertWritable();
		const item = this.getPrompt(id);
		return this.moveToTrash("prompt", this.recordFile(DIRS.prompts, item.id), item);
	}
	/** 列出能力方案（不含回收站）。 */
	listPlans() {
		return sortByUpdatedDesc(this.readRecords(DIRS.plans, isPlan).map(normalizePlan).filter((item) => item.deletedAt === void 0));
	}
	/** 按 ID 读取能力方案；不存在抛 not-found。 */
	getPlan(id) {
		const item = this.getRecord(DIRS.plans, assertSlug(id, "id"), isPlan, "能力方案");
		if (item.deletedAt !== void 0) throw new StoreError("not-found", `能力方案已在回收站：${id}`);
		return normalizePlan(item);
	}
	/**
	* 保存能力方案：无 id=新建；有 id=整份替换（未提供的可选字段回落到默认值）。
	*/
	savePlan(input) {
		this.assertWritable();
		const clean = validatePlanInput(input);
		const timestamp = nowIso();
		const skills = normalizeSkillSelection(clean.skills);
		const mcp = toMcpSelection(clean.mcp);
		const pluginTools = toPluginToolsSelection(clean.pluginTools);
		if (clean.id !== void 0) {
			const existing = this.getPlan(clean.id);
			const item = {
				id: existing.id,
				name: clean.name,
				description: clean.description ?? "",
				tags: [...clean.tags ?? []],
				promptId: null,
				skills,
				mcp,
				pluginTools,
				createdAt: existing.createdAt,
				updatedAt: timestamp
			};
			this.writeJson(this.recordFile(DIRS.plans, item.id), item);
			return item;
		}
		const item = {
			id: this.allocateId(DIRS.plans, clean.name, "plan"),
			name: clean.name,
			description: clean.description ?? "",
			tags: [...clean.tags ?? []],
			promptId: null,
			skills,
			mcp,
			pluginTools,
			createdAt: timestamp,
			updatedAt: timestamp
		};
		this.writeJson(this.recordFile(DIRS.plans, item.id), item);
		return item;
	}
	/** 复制能力方案（名称追加 ` (copy)`，ID 重新分配）。 */
	duplicatePlan(id) {
		this.assertWritable();
		const source = this.getPlan(id);
		const timestamp = nowIso();
		const item = {
			id: this.allocateId(DIRS.plans, `${source.id}-copy`, "plan"),
			name: withCopySuffix(source.name),
			description: source.description,
			tags: [...source.tags ?? []],
			promptId: null,
			skills: {
				mode: source.skills.mode,
				enabled: [...source.skills.enabled],
				disabled: [...source.skills.disabled]
			},
			mcp: cloneMcpSelection(source.mcp),
			pluginTools: clonePluginToolsSelection(source.pluginTools),
			createdAt: timestamp,
			updatedAt: timestamp
		};
		this.writeJson(this.recordFile(DIRS.plans, item.id), item);
		return item;
	}
	/** 软删除能力方案：移入回收站，返回带 deletedAt 的快照。 */
	deletePlan(id) {
		this.assertWritable();
		const item = this.getPlan(id);
		return this.moveToTrash("plan", this.recordFile(DIRS.plans, item.id), item);
	}
	/** 读取某一层；不存在返回 null。 */
	getLayer(scopeInput, keyInput) {
		const scope = validateScope(scopeInput);
		const { key } = normalizeLayerKey(scope, keyInput);
		const file = this.layerFile(scope, key);
		const raw = this.readJsonFile(file);
		if (raw === void 0) return null;
		if (!isScopeLayer(raw)) {
			this.warnCorrupt(file);
			return null;
		}
		return raw;
	}
	/**
	* 写入/替换一层；`updatedAt` 由存储层生成。
	*
	* @throws StoreError not-found：`planId` 非 null 但能力方案不存在。
	*/
	setLayer(input, options) {
		this.assertWritable();
		const clean = validateLayerSetInput(input, { allowSession: true });
		const promptId = clean.promptId ?? null;
		if (options?.allowMissingPlan !== true && clean.planId !== null && !existsSync(this.recordFile(DIRS.plans, clean.planId))) throw new StoreError("not-found", `能力方案不存在：${clean.planId}`);
		if (options?.allowMissingPlan !== true && promptId !== null && !existsSync(this.recordFile(DIRS.prompts, promptId))) throw new StoreError("not-found", `人设档案不存在：${promptId}`);
		const existing = this.getLayer(clean.scope, clean.key);
		const layer = {
			scope: clean.scope,
			key: clean.key,
			planId: clean.planId,
			promptId,
			...clean.cwd !== void 0 ? { cwd: clean.cwd } : {},
			overrides: clean.overrides ?? {},
			...clean.snapshot !== void 0 ? { snapshot: clean.snapshot } : {},
			...clean.derived !== void 0 ? { derived: clean.derived } : {},
			...clean.frozenAt !== void 0 ? { frozenAt: clean.frozenAt } : existing?.frozenAt !== void 0 ? { frozenAt: existing.frozenAt } : {},
			updatedAt: options?.preserveUpdatedAt === true && existing?.updatedAt !== void 0 ? existing.updatedAt : nowIso()
		};
		this.writeJson(this.layerFile(layer.scope, layer.key), layer);
		return layer;
	}
	/** 删除一层；返回是否真的删除了文件。 */
	clearLayer(scopeInput, keyInput) {
		const scope = validateScope(scopeInput);
		const { key } = normalizeLayerKey(scope, keyInput);
		this.assertWritable();
		const file = this.layerFile(scope, key);
		if (!existsSync(file)) return false;
		unlinkSync(file);
		return true;
	}
	/**
	* 软删除一层：先把层快照写入回收站，再移除活动文件。
	*
	* 只用于「已无对应会话」的会话层清理；正常会话层的清除仍走运行时，
	* 以免绕过冻结语义（见 `layer.clear` op 与会话面板的「恢复默认」）。
	*
	* @returns 是否真的删除；文件不存在或内容损坏时返回 false。
	*/
	moveLayerToTrash(scopeInput, keyInput) {
		const scope = validateScope(scopeInput);
		const { key } = normalizeLayerKey(scope, keyInput);
		this.assertWritable();
		const file = this.layerFile(scope, key);
		if (!existsSync(file)) return false;
		const raw = this.readJsonFile(file);
		if (!isScopeLayer(raw) || raw.scope !== scope || raw.key !== key) {
			this.warnCorrupt(file);
			return false;
		}
		this.writeJson(this.trashFile(this.allocateTrashRef("layer", key)), {
			...raw,
			deletedAt: nowIso()
		});
		unlinkSync(file);
		return true;
	}
	/** 列出全部作用域层，按 global→workspace→session、同层按 key 排序。 */
	listLayers() {
		const dir = this.dirOf(DIRS.layers);
		if (!existsSync(dir)) return [];
		const layers = [];
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
			const base = entry.name.slice(0, -5);
			const scope = layerScopeOf(base);
			if (scope === void 0) {
				this.warnCorrupt(resolveWithin(dir, entry.name));
				continue;
			}
			const key = base.slice(scope.length + 1);
			try {
				if (normalizeLayerKey(scope, key).key !== key) throw badRequest("层文件名与 key 不一致");
			} catch {
				this.warnCorrupt(resolveWithin(dir, entry.name));
				continue;
			}
			const raw = this.readJsonFile(resolveWithin(dir, entry.name));
			if (!isScopeLayer(raw) || raw.scope !== scope || raw.key !== key) {
				this.warnCorrupt(resolveWithin(dir, entry.name));
				continue;
			}
			layers.push(raw);
		}
		return layers.sort((left, right) => SCOPE_ORDER[left.scope] - SCOPE_ORDER[right.scope] || left.key.localeCompare(right.key));
	}
	/** 列出回收站条目，最近删除在前。 */
	trashList() {
		return this.readTrashEntries().map((entry) => {
			const deletedAt = entry.item.deletedAt ?? new Date(entry.stamp).toISOString();
			return {
				ref: entry.ref,
				kind: entry.kind,
				id: entry.id,
				name: entry.kind === "layer" ? entry.item.key : entry.item.name,
				...entry.kind === "layer" ? { scope: entry.item.scope } : {},
				deletedAt
			};
		}).sort((left, right) => right.deletedAt.localeCompare(left.deletedAt) || left.ref.localeCompare(right.ref));
	}
	/**
	* 从回收站恢复对象。
	*
	* @throws StoreError not-found：快照不存在；conflict：同 ID 活动对象已存在；bad-request：快照损坏。
	*/
	trashRestore(ref) {
		const { parsed, file } = this.trashSnapshotOf(ref);
		const raw = this.readJsonFile(file);
		if (raw === void 0) throw new StoreError("not-found", `回收站条目不存在：${parsed.ref}`);
		if (parsed.kind === "prompt") return this.restorePrompt(parsed.id, file, raw);
		if (parsed.kind === "plan") return this.restorePlan(parsed.id, file, raw);
		return this.restoreLayer(parsed.id, file, raw);
	}
	/**
	* 从回收站永久删除一条（不可恢复），其余条目保留。
	*
	* 条目早已从活动目录移除，因此只删快照文件，不联动运行时状态。
	*
	* @throws StoreError not-found：快照不存在。
	*/
	trashDelete(ref) {
		const { parsed, file } = this.trashSnapshotOf(ref);
		unlinkSync(file);
		return { ref: parsed.ref };
	}
	/**
	* 解析回收站引用并确认快照存在。
	*
	* 恢复与永久删除共用：先拒绝只读模式、再判定快照存在，保证两条路径的
	* 锁语义优先顺序与错误码完全一致。
	*
	* @throws StoreError not-found：快照不存在。
	*/
	trashSnapshotOf(ref) {
		const parsed = parseTrashRef(ref);
		this.assertWritable();
		const file = this.trashFile(parsed.ref);
		if (!existsSync(file)) throw new StoreError("not-found", `回收站条目不存在：${parsed.ref}`);
		return {
			parsed,
			file
		};
	}
	/** 清空回收站；返回删除的条目数。 */
	trashClear() {
		this.assertWritable();
		const dir = this.dirOf(DIRS.trash);
		if (!existsSync(dir)) return 0;
		let removed = 0;
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
			unlinkSync(resolveWithin(dir, entry.name));
			removed += 1;
		}
		return removed;
	}
	/** 读取用户级技能来源设置；无文件或文件损坏时返回 null。 */
	getSkillSettings() {
		const file = this.settingsFile();
		const raw = this.readJsonFile(file);
		if (raw === void 0) return null;
		if (!isSkillSettings(raw)) {
			this.warnCorrupt(file);
			return null;
		}
		return {
			skillRoots: raw.skillRoots,
			agentsRoots: raw.agentsRoots ?? [],
			disabledSkillSources: raw.disabledSkillSources,
			disabledInstructionSources: raw.disabledInstructionSources ?? [],
			disabledPluginToolSources: raw.disabledPluginToolSources ?? [],
			projectMcp: { enabled: raw.projectMcp?.enabled ?? false },
			skillMarkets: raw.skillMarkets ?? [],
			updatedAt: raw.updatedAt
		};
	}
	/**
	* 保存技能来源设置（按字段部分更新）。
	*
	* @param input - op 原始入参；由 `validateSkillSettingsInput` 做类型、路径与来源标签校验。
	*/
	saveSkillSettings(input) {
		this.assertWritable();
		const clean = validateSkillSettingsInput(input);
		const previous = this.getSkillSettings();
		const item = {
			skillRoots: clean.skillRoots ?? previous?.skillRoots ?? [],
			agentsRoots: clean.agentsRoots ?? previous?.agentsRoots ?? [],
			disabledSkillSources: clean.disabledSkillSources ?? previous?.disabledSkillSources ?? [],
			disabledInstructionSources: clean.disabledInstructionSources ?? previous?.disabledInstructionSources ?? [],
			disabledPluginToolSources: clean.disabledPluginToolSources ?? previous?.disabledPluginToolSources ?? [],
			projectMcp: { enabled: clean.projectMcp?.enabled ?? previous?.projectMcp.enabled ?? false },
			skillMarkets: clean.skillMarkets ?? previous?.skillMarkets ?? [],
			updatedAt: nowIso()
		};
		this.writeJson(this.settingsFile(), item);
		return item;
	}
	/** 清空全部插件数据（保留数据目录与子目录本身）；返回删除的条目数。 */
	purgeAll() {
		this.assertWritable();
		let removed = 0;
		for (const name of [
			DIRS.prompts,
			DIRS.plans,
			LEGACY_PRESETS_DIR,
			DIRS.layers,
			DIRS.trash,
			DIRS.backups,
			DIRS.sessions,
			"skills"
		]) {
			const dir = this.dirOf(name);
			if (!existsSync(dir)) continue;
			for (const entry of readdirSync(dir, { withFileTypes: true })) {
				rmSync(resolveWithin(dir, entry.name), {
					recursive: true,
					force: true
				});
				removed += 1;
			}
		}
		for (const filename of [
			"state.json",
			"settings.json",
			"skill-installs.json"
		]) {
			const file = resolveWithin(this.dataDir, filename);
			if (!existsSync(file)) continue;
			unlinkSync(file);
			removed += 1;
		}
		return removed;
	}
	dirOf(name) {
		return resolveWithin(this.dataDir, name);
	}
	recordFile(dirName, id) {
		return resolveWithin(this.dirOf(dirName), `${id}.json`);
	}
	layerFile(scope, key) {
		return resolveWithin(this.dirOf(DIRS.layers), `${scope}-${key}.json`);
	}
	settingsFile() {
		return resolveWithin(this.dataDir, "settings.json");
	}
	trashFile(ref) {
		return resolveWithin(this.dirOf(DIRS.trash), ref);
	}
	assertWritable() {
		if (this.config.locked) throw new StoreError("locked", "插件处于只读模式（config.locked=true），写操作被拒绝");
	}
	/** 读取 JSON；文件存在但损坏时记录警告并返回 undefined。 */
	readJsonFile(file) {
		const value = readJson$1(file, void 0);
		if (value === void 0 && existsSync(file)) this.warnCorrupt(file);
		return value;
	}
	warnCorrupt(file) {
		console.warn(`[prompt-scope] 数据文件损坏，已忽略：${file}`);
	}
	readRecords(dirName, guard) {
		const dir = this.dirOf(dirName);
		if (!existsSync(dir)) return [];
		const items = [];
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
			const filenameId = entry.name.slice(0, -5);
			if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(filenameId)) continue;
			const raw = this.readJsonFile(resolveWithin(dir, entry.name));
			if (!guard(raw)) {
				if (raw !== void 0) this.warnCorrupt(resolveWithin(dir, entry.name));
				continue;
			}
			items.push({
				...raw,
				id: filenameId
			});
		}
		return items;
	}
	getRecord(dirName, id, guard, label) {
		const file = this.recordFile(dirName, id);
		const raw = this.readJsonFile(file);
		if (!guard(raw)) throw new StoreError("not-found", `${label}不存在或已损坏：${id}`);
		return raw;
	}
	/** 分配唯一 ID：优先用名称 slug，冲突时追加 -2/-3…，中文名用时间戳兜底。 */
	allocateId(dirName, preferred, prefix) {
		const isTaken = (id) => existsSync(this.recordFile(dirName, id));
		const fallback = `${prefix}-${Date.now().toString(36)}`;
		const base = slugify(preferred) || fallback;
		if (!isTaken(base)) return base;
		for (let index = 2; index <= 100; index += 1) {
			const suffix = `-${index}`;
			const candidate = `${base.slice(0, LIMITS$1.id - suffix.length).replace(/-+$/g, "")}${suffix}`;
			if (!isTaken(candidate)) return candidate;
		}
		for (let attempt = 0; attempt < 10; attempt += 1) {
			const candidate = `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
			if (!isTaken(candidate)) return candidate;
		}
		throw new StoreError("conflict", "无法分配唯一 ID");
	}
	/**
	* 写 JSON：原子写入（tmp+rename），写前由 `storage.atomicWriteJson` 备份到
	* `dataDir/backups/<path-hash>/` 并保留最近 `config.maxBackups` 份。
	*/
	writeJson(file, value) {
		this.assertWritable();
		atomicWriteJson(file, value, this.config.maxBackups, { backupRoot: this.dirOf(DIRS.backups) });
	}
	/** 读取回收站快照。 */
	readTrashEntries() {
		const dir = this.dirOf(DIRS.trash);
		if (!existsSync(dir)) return [];
		const entries = [];
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
			let parsed;
			try {
				parsed = parseTrashRef(entry.name);
			} catch {
				this.warnCorrupt(resolveWithin(dir, entry.name));
				continue;
			}
			const raw = this.readJsonFile(resolveWithin(dir, entry.name));
			const item = parsed.kind === "prompt" ? isPromptProfile(raw) ? raw : void 0 : parsed.kind === "plan" ? isPlan(raw) ? raw : void 0 : isScopeLayer(raw) ? raw : void 0;
			const idOf = (value) => "id" in value ? value.id : value.key;
			if (item === void 0 || idOf(item) !== parsed.id) {
				if (raw !== void 0) this.warnCorrupt(resolveWithin(dir, entry.name));
				continue;
			}
			entries.push({
				ref: parsed.ref,
				kind: parsed.kind,
				id: parsed.id,
				stamp: parsed.stamp,
				item
			});
		}
		return entries;
	}
	/** 生成回收站文件名（同毫秒冲突时递增时间戳）。 */
	allocateTrashRef(kind, id) {
		let stamp = Date.now();
		for (;;) {
			const ref = `${kind}-${id}-${stamp}.json`;
			if (!existsSync(this.trashFile(ref))) return ref;
			stamp += 1;
		}
	}
	/** 软删除：写回收站快照后删除活动文件。 */
	moveToTrash(kind, file, item) {
		this.assertWritable();
		const snapshot = {
			...item,
			deletedAt: nowIso()
		};
		this.writeJson(this.trashFile(this.allocateTrashRef(kind, item.id)), snapshot);
		unlinkSync(file);
		return snapshot;
	}
	restorePrompt(id, trashFile, raw) {
		if (!isPromptProfile(raw) || raw.id !== id) throw badRequest("回收站提示词快照已损坏");
		const target = this.recordFile(DIRS.prompts, id);
		if (existsSync(target)) throw new StoreError("conflict", `同 ID 的提示词仍在数据目录中：${id}`);
		const clean = validatePromptInput({
			name: raw.name,
			description: raw.description,
			...raw.placement !== void 0 ? { placement: raw.placement } : {
				body: raw.body,
				mode: raw.mode
			},
			mode: raw.mode,
			tags: raw.tags
		});
		const item = {
			id,
			name: clean.name,
			description: clean.description ?? "",
			placement: clean.placement,
			body: clean.placement.profile.body,
			mode: clean.mode ?? "append",
			tags: clean.tags !== void 0 ? [...clean.tags] : [],
			createdAt: raw.createdAt,
			updatedAt: nowIso()
		};
		this.writeJson(target, item);
		unlinkSync(trashFile);
		return {
			kind: "prompt",
			item
		};
	}
	restorePlan(id, trashFile, raw) {
		if (!isPlan(raw) || raw.id !== id) throw badRequest("回收站能力方案快照已损坏");
		const target = this.recordFile(DIRS.plans, id);
		if (existsSync(target)) throw new StoreError("conflict", `同 ID 的能力方案仍在数据目录中：${id}`);
		const clean = validatePlanInput({
			name: raw.name,
			description: raw.description,
			tags: raw.tags,
			promptId: raw.promptId,
			skills: raw.skills,
			mcp: raw.mcp
		});
		const item = {
			id,
			name: clean.name,
			description: clean.description ?? "",
			tags: [...clean.tags ?? []],
			promptId: null,
			skills: normalizeSkillSelection(clean.skills),
			mcp: toMcpSelection(clean.mcp),
			pluginTools: toPluginToolsSelection(clean.pluginTools),
			createdAt: raw.createdAt,
			updatedAt: nowIso()
		};
		this.writeJson(target, item);
		unlinkSync(trashFile);
		return {
			kind: "plan",
			item
		};
	}
	/**
	* 从回收站恢复一个作用域层。
	*
	* 层文件格式与正常写入保持一致：只保留层自身字段，去掉回收站附加的 `deletedAt`。
	*/
	restoreLayer(key, trashFile, raw) {
		if (!isScopeLayer(raw) || raw.key !== key) throw badRequest("回收站会话配置快照已损坏");
		const target = this.layerFile(raw.scope, raw.key);
		if (existsSync(target)) throw new StoreError("conflict", `相同 key 的作用域层仍在数据目录中：${raw.key}`);
		const rawOverrides = { ...raw.overrides };
		const legacyOverride = rawOverrides.promptId;
		let promptId = raw.promptId ?? null;
		if (raw.promptId === void 0) {
			if (typeof legacyOverride === "string" || legacyOverride === null) promptId = legacyOverride;
			else if (raw.planId !== null) try {
				promptId = this.getPlan(raw.planId).promptId ?? null;
			} catch {
				promptId = null;
			}
		}
		delete rawOverrides.promptId;
		const layer = {
			scope: raw.scope,
			key: raw.key,
			planId: raw.planId,
			promptId,
			...raw.cwd !== void 0 ? { cwd: raw.cwd } : {},
			overrides: rawOverrides,
			...raw.snapshot !== void 0 ? { snapshot: raw.snapshot } : {},
			...raw.derived !== void 0 ? { derived: raw.derived } : {},
			...raw.frozenAt !== void 0 ? { frozenAt: raw.frozenAt } : {},
			updatedAt: raw.updatedAt
		};
		this.writeJson(target, layer);
		unlinkSync(trashFile);
		return {
			kind: "layer",
			item: layer
		};
	}
};
// src/ops/store-ops.ts
/**
* 存储层 CRUD op 实现（prompt.* / plan.* / layer.* / trash.*）。
*
* `session.*`、`catalog.*`、`preview.prompt`、`data.purge`、`ping` 由 Host 运行时与路由层实现，
* 不在本模块。所有写 op 在 `config.locked=true` 时抛 `StoreError('locked')`（存储层统一判定）。
*
* @module dsh-prompt-scope/ops/store-ops
*/
/** 校验 op 入参：必须是对象且不含未知字段。 */
function argsOf(args, allowed, op) {
	const record = assertRecord(args, `op ${op} 的 args`);
	assertKnownKeys(record, allowed, `op ${op} 的 args`);
	return record;
}
/** 读取可选布尔参数。 */
function optionalBoolean(record, key, fallback) {
	const value = record[key];
	if (value === void 0) return fallback;
	if (typeof value !== "boolean") throw new StoreError("bad-request", `${key} 必须是布尔值`);
	return value;
}
/**
* 注册存储层 op。
*
* @param registry - 路由层的 op 注册表。
* @param deps - 数据目录与配置；本函数内部创建 `PromptScopeStore`（无缓存，每次读文件）。
*/
function registerStoreOps(registry, deps) {
	const store = deps.store ?? new PromptScopeStore(deps.dataDir, deps.config);
	const handlers = {
		"prompt.list": (args) => {
			const input = argsOf(args, ["includeDeleted"], "prompt.list");
			return { items: store.listPrompts(optionalBoolean(input, "includeDeleted", false)) };
		},
		"prompt.get": (args) => {
			const input = argsOf(args, ["id"], "prompt.get");
			return { item: store.getPrompt(assertSlug(input.id, "id")) };
		},
		"prompt.create": (args) => {
			const input = argsOf(args, [
				"name",
				"description",
				"body",
				"mode",
				"placement",
				"tags"
			], "prompt.create");
			return { item: store.createPrompt(validatePromptInput(input)) };
		},
		"prompt.update": (args) => {
			const input = argsOf(args, ["id", "patch"], "prompt.update");
			const id = assertSlug(input.id, "id");
			return { item: store.updatePrompt(id, validatePromptPatch(input.patch)) };
		},
		"prompt.duplicate": (args) => {
			const input = argsOf(args, ["id"], "prompt.duplicate");
			return { item: store.duplicatePrompt(assertSlug(input.id, "id")) };
		},
		"prompt.delete": (args) => {
			const input = argsOf(args, ["id"], "prompt.delete");
			return { item: store.deletePrompt(assertSlug(input.id, "id")) };
		},
		"plan.list": (args) => {
			argsOf(args, [], "plan.list");
			return { items: store.listPlans() };
		},
		"plan.get": (args) => {
			const input = argsOf(args, ["id"], "plan.get");
			return { item: store.getPlan(assertSlug(input.id, "id")) };
		},
		"plan.save": (args) => {
			const input = argsOf(args, [
				"id",
				"name",
				"description",
				"tags",
				"promptId",
				"skills",
				"mcp",
				"pluginTools"
			], "plan.save");
			return { item: store.savePlan(validatePlanInput(input)) };
		},
		"plan.delete": (args) => {
			const input = argsOf(args, ["id"], "plan.delete");
			return { item: store.deletePlan(assertSlug(input.id, "id")) };
		},
		"plan.duplicate": (args) => {
			const input = argsOf(args, ["id"], "plan.duplicate");
			return { item: store.duplicatePlan(assertSlug(input.id, "id")) };
		},
		"layer.list": (args) => {
			argsOf(args, [], "layer.list");
			return { items: store.listLayers() };
		},
		"layer.set": (args) => {
			const input = argsOf(args, [
				"scope",
				"key",
				"planId",
				"promptId",
				"overrides",
				"cwd"
			], "layer.set");
			return { item: store.setLayer(validateLayerSetInput(input)) };
		},
		"layer.clear": (args) => {
			const input = argsOf(args, ["scope", "key"], "layer.clear");
			const scope = validateScope(input.scope);
			const { key } = normalizeLayerKey(scope, input.key);
			if (scope === "session") throw new StoreError("bad-request", "会话层由插件自动管理，不能在作用域面板中清除；如需恢复默认，请在对应会话中操作");
			store.clearLayer(scope, key);
			return { ok: true };
		},
		"trash.list": (args) => {
			argsOf(args, [], "trash.list");
			return { items: store.trashList() };
		},
		"trash.restore": (args) => {
			const parsed = parseTrashRef(argsOf(args, ["ref"], "trash.restore").ref);
			return { item: store.trashRestore(parsed.ref).item };
		},
		"trash.delete": (args) => {
			const parsed = parseTrashRef(argsOf(args, ["ref"], "trash.delete").ref);
			return store.trashDelete(parsed.ref);
		},
		"trash.clear": (args) => {
			argsOf(args, [], "trash.clear");
			store.trashClear();
			return { ok: true };
		}
	};
	const notifyAfterWrite = /* @__PURE__ */ new Set([
		"prompt.update",
		"prompt.delete",
		"plan.save",
		"plan.delete",
		"layer.set",
		"layer.clear",
		"trash.restore"
	]);
	for (const [op, handler] of Object.entries(handlers)) {
		const notify = deps.onConfigChanged;
		if (notify === void 0 || !notifyAfterWrite.has(op)) {
			registry.register(op, handler);
			continue;
		}
		registry.register(op, (args) => {
			const result = handler(args);
			notify();
			return result;
		});
	}
}
// src/plugin-tools.ts
/**
* 插件工具（由其它插件注册、名字不以 `mcp__` 开头的宿主工具）的归组规则。
*
* 这类工具不是 MCP server 工具，没有 `mcp__<server>__<tool>` 结构，但同样注册在
* 宿主工具表里、同样会占用模型的工具清单。宿主不提供「工具属于哪个插件」的元数据，
* 因此按工具名聚合成伪 server `plugin:<组名>`，复用能力方案与会话面板的
* 「server / tool」启用语义。
*
* 分组取**前两段**（至少三段时才截断）：`mcp_connector_tool_search` 与
* `mcp_connector_status` 都归到 `mcp_connector`；`read_file` 这类两段名保留整名
* （各自一组）；无下划线的 `shell` 自成一组。取首段会把 `mcp_connector_*` 误归到
* 宽泛的 `mcp`，取全名则同插件的每个工具各自一组，都无法成组排除。
*
* 纯函数，store 的入参校验与运行时采集共用同一份命名规则。
*
* @module dsh-prompt-scope/plugin-tools
*/
/** 伪 server 名前缀。 */
const PLUGIN_TOOL_SERVER_PREFIX = "plugin:";
/** 工具名分组分隔符。 */
const GROUP_SEPARATOR = "_";
/**
* 由工具名推导所属组。
*
* @param publicName - 宿主工具名。
* @returns 组名；空名或 MCP 命名空间（`mcp__*`）返回 undefined。
*/
function pluginToolGroupOf(publicName) {
	if (publicName === "" || publicName.startsWith("mcp__")) return void 0;
	const parts = publicName.split(GROUP_SEPARATOR).filter((part) => part !== "");
	return parts.length >= 3 ? `${parts[0]}_${parts[1]}` : publicName;
}
/**
* 由组名派生伪 server 名。
*
* @param group - 工具名首段（如 `mcp_connector`）。
* @returns 伪 server 名（如 `plugin:mcp_connector`）。
*/
function pluginToolServer(group) {
	return `${PLUGIN_TOOL_SERVER_PREFIX}${group}`;
}
// src/runtime/merge.ts
/**
* 作用域合并：session > workspace > global。
*
* 纯函数，便于单测；不读写文件。
*
* MCP 选择分两个独立子域：`mcp`（真实 server）与 `pluginTools`（插件工具组）。
* 两者各自带 `mode`，互不影响；`disabled` 在各自域内恒优先。
*
* @module dsh-prompt-scope/runtime/merge
*/
/** 空技能选择：全部启用（新技能默认开）。 */
const EMPTY_SKILLS = {
	mode: "all",
	enabled: [],
	disabled: []
};
/** 空真实 MCP 选择：全部启用、无禁用项。 */
const EMPTY_MCP = {
	mode: "all",
	servers: [],
	disabled: [],
	disabledTools: {}
};
/** 空插件工具组选择：全部启用、无禁用项。 */
const EMPTY_PLUGIN_TOOLS = {
	mode: "all",
	groups: [],
	disabled: [],
	disabledTools: {}
};
/** 空指令文件禁用名单。 */
const EMPTY_AGENTS_MD = { disabled: [] };
/** 从粗到细的层顺序。 */
const LAYER_ORDER = [
	"global",
	"workspace",
	"session"
];
/**
* 方案来源层在 `layers` 里的下标。
*
* 从最细到最粗找到第一个「显式绑定」了能力方案的层；`planId === null` 表示该层
* 没有绑定方案、跟随上层，不能挡住更粗层的方案。没有方案时返回 0（从最粗层开始）。
*
* 这个下标同时决定覆盖项的起点：**方案与覆盖同源**。会话显式选方案时只取会话层
* 的覆盖，不再把工作区/全局层的覆盖叠到选中的方案上；继承工作区方案时才从工作区
* 层开始累计。
*/
function planSourceIndex(layers) {
	for (let index = layers.length - 1; index >= 0; index -= 1) {
		const candidate = layers[index]?.planId;
		if (candidate !== void 0 && candidate !== null) return index;
	}
	return 0;
}
/**
* 合并三层作用域，得到会话生效配置。
*
* @param input - 三层记录与能力方案查询。
* @returns 生效配置。
*/
function mergeEffective(input) {
	const layers = LAYER_ORDER.map((scope) => input[scope]).filter((layer) => layer !== null && layer !== void 0);
	let planId = null;
	let hasPlan = false;
	const planIndex = planSourceIndex(layers);
	if (planIndex < layers.length) {
		const candidate = layers[planIndex].planId;
		if (candidate !== void 0 && candidate !== null) {
			planId = candidate;
			hasPlan = true;
		}
	}
	const plan = planId === null ? void 0 : input.getPlan(planId);
	const overrides = {};
	for (let index = planIndex; index < layers.length; index += 1) {
		const layer = layers[index];
		applyOverrides(overrides, layer.overrides, layer.scope === "session");
	}
	let promptId = null;
	for (const layer of layers) {
		const candidate = layer.promptId;
		if (candidate !== void 0 && candidate !== null) promptId = candidate;
	}
	const baseSkills = plan?.skills ?? EMPTY_SKILLS;
	const baseMcp = plan?.mcp ?? EMPTY_MCP;
	const basePluginTools = plan?.pluginTools ?? EMPTY_PLUGIN_TOOLS;
	const baseAgentsMd = plan?.agentsMd ?? EMPTY_AGENTS_MD;
	return {
		promptId,
		promptAppend: overrides.promptAppend ?? "",
		skills: mergeSkills(baseSkills, overrides.skills),
		mcp: mergeMcp(baseMcp, overrides.mcp),
		pluginTools: mergePluginTools(basePluginTools, overrides.pluginTools),
		agentsMd: { disabled: [...overrides.agentsMd?.disabled ?? baseAgentsMd.disabled] },
		sources: {
			planId: hasPlan ? planId : null,
			sessionLayer: input.session !== void 0,
			workspaceLayer: input.workspace !== void 0,
			globalLayer: input.global !== void 0
		}
	};
}
/**
* 逐字段合并覆盖（后者覆盖前者）。
*
* @param allowPromptAppend - 是否采纳 `promptAppend`；只有会话层为 true。
*/
function applyOverrides(target, next, allowPromptAppend) {
	if (next === void 0) return;
	if (allowPromptAppend && next.promptAppend !== void 0) target.promptAppend = next.promptAppend;
	if (next.skills !== void 0) target.skills = {
		...target.skills,
		...next.skills
	};
	if (next.agentsMd !== void 0) target.agentsMd = { disabled: [...next.agentsMd.disabled ?? []] };
	if (next.mcp !== void 0) target.mcp = {
		...target.mcp,
		...next.mcp,
		disabled: next.mcp.disabled ?? target.mcp?.disabled,
		disabledTools: {
			...target.mcp?.disabledTools,
			...next.mcp.disabledTools
		},
		knownTools: {
			...target.mcp?.knownTools,
			...next.mcp.knownTools
		}
	};
	if (next.pluginTools !== void 0) target.pluginTools = {
		...target.pluginTools,
		...next.pluginTools,
		disabled: next.pluginTools.disabled ?? target.pluginTools?.disabled,
		disabledTools: {
			...target.pluginTools?.disabledTools,
			...next.pluginTools.disabledTools
		}
	};
}
/**
* 合并技能名单。
*
* `mode` 缺省时按旧语义推断：覆盖层显式给了 `enabled` 时，非空=only、空=all；
* 只覆盖 `disabled` 时继承基准的 `mode` 与 `enabled`，不把上层白名单意外清空。
* 结果不与入参共享引用。
*/
function mergeSkills(base, override) {
	const baseMode = base.mode ?? (base.enabled.length > 0 ? "only" : "all");
	const mode = override?.mode ?? (override?.enabled !== void 0 ? override.enabled.length > 0 ? "only" : "all" : baseMode);
	return {
		mode,
		enabled: mode === "all" ? [] : [...override?.enabled ?? base.enabled],
		disabled: [...override?.disabled ?? base.disabled]
	};
}
/** 合并真实 MCP 选择：mode 与名单整体替换，工具映射按 server 合并；结果不与入参共享引用。 */
function mergeMcp(base, override) {
	const mode = override?.mode ?? base.mode;
	return {
		mode,
		servers: mode === "all" ? [] : [...override?.servers ?? base.servers],
		disabled: [...override?.disabled ?? base.disabled],
		disabledTools: {
			...base.disabledTools,
			...override?.disabledTools
		},
		...base.knownTools !== void 0 || override?.knownTools !== void 0 ? { knownTools: {
			...base.knownTools,
			...override?.knownTools
		} } : {}
	};
}
/** 合并插件工具组选择：mode 与名单整体替换，工具映射按组合并。 */
function mergePluginTools(base, override) {
	const mode = override?.mode ?? base.mode;
	return {
		mode,
		groups: mode === "all" ? [] : [...override?.groups ?? base.groups],
		disabled: [...override?.disabled ?? base.disabled],
		disabledTools: {
			...base.disabledTools,
			...override?.disabledTools
		}
	};
}
/**
* 技能是否启用。
*/
function isSkillEnabled(skills, name) {
	return isAllowed(name, skills);
}
/**
* 真实 MCP server 是否启用。
*
* 语义：`disabled` 黑名单优先；`mode === "all"` 时全部启用（新接入的 server 默认开）；
* `mode === "only"` 时只启用 `servers` 名单内的项，空名单表示全部停用。
*/
function isMcpServerEnabled(mcp, server) {
	if (mcp.disabled.includes(server)) return false;
	return mcp.mode === "all" || mcp.servers.includes(server);
}
/**
* MCP 工具是否启用。
*
* 语义：server 级关闭 → 全部隐藏；`disabledTools[server]` 命中 → 隐藏；
* 该 server 已有 `knownTools` 时，不在已知集合里的新工具默认隐藏。
*/
function isMcpToolEnabled(mcp, server, rawName) {
	if (!isMcpServerEnabled(mcp, server)) return false;
	const disabled = mcp.disabledTools[server];
	if (disabled !== void 0 && disabled.includes(rawName)) return false;
	const known = mcp.knownTools?.[server];
	if (known !== void 0 && !known.includes(rawName)) return false;
	return true;
}
/**
* 插件工具组是否启用。
*
* 语义：`disabled` 黑名单优先；`mode === "all"` 时全部启用；
* `mode === "only"` 时只启用 `groups` 名单内的组，空名单表示全部停用。
*/
function isPluginGroupEnabled(pluginTools, group) {
	if (pluginTools.disabled.includes(group)) return false;
	return pluginTools.mode === "all" || pluginTools.groups.includes(group);
}
/**
* 插件工具是否启用。
*
* 组级关闭 → 全部隐藏；`disabledTools[group]` 命中 → 隐藏。
* 组内工具不支持单独勾选，`disabledTools` 用于全局排除之外的精确隐藏。
*/
function isPluginToolEnabled(pluginTools, group, publicName) {
	if (!isPluginGroupEnabled(pluginTools, group)) return false;
	const disabled = pluginTools.disabledTools[group];
	return disabled === void 0 || !disabled.includes(publicName);
}
// src/runtime/project-mcp.ts
/**
* 项目 `.mcp.json` 的发现、解析与映射。
*
* 只做纯函数：不连接、不写盘、不读本插件设置。调用方负责：
*   - 用 {@link findProjectMcpFile} 定位项目文件；
*   - 读取文本后交给 {@link parseProjectMcp}；
*   - 按用户的显式确认决定是否连接（这里不自动执行任何命令）。
*
* 支持的范围：
*   - stdio（`command` / `args` / `env` / `cwd`）；
*   - streamable-http（`url` / 静态 `headers`）。
* 不支持：`sse` 等其它 transport、OAuth 授权、`${...}` 变量/凭据展开。
* 这些项会以 `reason` 标记，面板只展示、不挂载。
*
* @module dsh-prompt-scope/runtime/project-mcp
*/
/** 项目 MCP 声明文件名。 */
const PROJECT_MCP_FILE = ".mcp.json";
/** 读取上限：超过后不解析（避免误读大文件）。 */
const PROJECT_MCP_MAX_BYTES = 262144;
/** 向上查找的最大层数（防御异常路径）。 */
const MAX_LOOKUP_DEPTH = 20;
/** mcp-client 的 serverName 约束。 */
const SERVER_NAME = /^[A-Za-z0-9_-]{1,32}$/;
/** 任何 `${...}` 都视为不支持的模板（本版本不展开变量或凭据）。 */
const TEMPLATE_TOKEN = /\$\{[^}]*\}/;
/** 面板展示的目标摘要上限。 */
const TARGET_MAX = 240;
/** 从 cwd 向上查找最近的 `.mcp.json`；遇到 `.git` 或文件系统根停止。 */
function findProjectMcpFile(cwd) {
	let current = resolve(cwd);
	for (let depth = 0; depth < MAX_LOOKUP_DEPTH; depth += 1) {
		const file = join(current, PROJECT_MCP_FILE);
		if (existsSync(file)) return file;
		if (existsSync(join(current, ".git"))) return void 0;
		const parent = dirname(current);
		if (parent === current) return void 0;
		current = parent;
	}
}
/** 解析项目文件；不抛错，所有问题都落到 `error` / `reason`。 */
function parseProjectMcp(text, file, sessionCwd) {
	const base = {
		file,
		root: dirname(file),
		hash: createHash("sha256").update(text, "utf8").digest("hex")
	};
	let raw;
	try {
		raw = JSON.parse(text);
	} catch (error) {
		return {
			...base,
			items: [],
			error: `JSON 解析失败：${String(error.message)}`
		};
	}
	if (!isPlainObject(raw)) return {
		...base,
		items: [],
		error: "顶层必须是对象"
	};
	const servers = raw.mcpServers;
	if (!isPlainObject(servers)) return {
		...base,
		items: [],
		error: "缺少 mcpServers 对象"
	};
	const items = Object.entries(servers).map(([name, value]) => mapServer(name, value, base.root, sessionCwd));
	return {
		...base,
		items
	};
}
/** 一个声明的映射结果。 */
function mapServer(name, value, root, sessionCwd) {
	if (!SERVER_NAME.test(name)) return {
		name,
		transport: "stdio",
		target: name,
		reason: "服务器名必须是 1~32 位字母、数字、下划线或连字符"
	};
	if (!isPlainObject(value)) return {
		name,
		transport: "stdio",
		target: name,
		reason: "声明必须是对象"
	};
	const type = value.type === void 0 ? "stdio" : value.type;
	if (type === "stdio") return mapStdio(name, value, root, sessionCwd);
	if (type === "http" || type === "streamable-http") return mapHttp(name, value);
	return {
		name,
		transport: "stdio",
		target: name,
		reason: `不支持的 transport：${String(type)}（仅支持 stdio 与 streamable-http）`
	};
}
/** stdio 声明。 */
function mapStdio(name, value, root, sessionCwd) {
	const command = value.command;
	if (typeof command !== "string" || command.trim() === "") return {
		name,
		transport: "stdio",
		target: name,
		reason: "缺少非空 command"
	};
	if (TEMPLATE_TOKEN.test(command)) return {
		name,
		transport: "stdio",
		target: command,
		reason: "不支持 ${...} 变量或凭据展开"
	};
	const args = readStringArray$1(value.args);
	if (args === void 0) return {
		name,
		transport: "stdio",
		target: command,
		reason: "args 必须是字符串数组"
	};
	const env = readStringMap$1(value.env);
	if (env === void 0) return {
		name,
		transport: "stdio",
		target: command,
		reason: "env 必须是字符串映射"
	};
	const rawCwd = value.cwd;
	if (rawCwd !== void 0 && typeof rawCwd !== "string") return {
		name,
		transport: "stdio",
		target: command,
		reason: "cwd 必须是字符串"
	};
	const cwd = rawCwd === void 0 || rawCwd === "" ? sessionCwd : isAbsolute(rawCwd) ? rawCwd : resolve(root, rawCwd);
	const target = truncate([command, ...args].join(" "));
	if ([
		...args,
		...Object.values(env),
		cwd
	].find((text) => TEMPLATE_TOKEN.test(text)) !== void 0) return {
		name,
		transport: "stdio",
		target,
		reason: "不支持 ${...} 变量或凭据展开"
	};
	return {
		name,
		transport: "stdio",
		target,
		config: {
			transport: "stdio",
			serverName: name,
			command,
			args,
			env,
			cwd,
			failOnStartupError: true
		}
	};
}
/** streamable-http 声明。 */
function mapHttp(name, value) {
	const url = value.url;
	if (typeof url !== "string" || url === "") return {
		name,
		transport: "streamable-http",
		target: name,
		reason: "缺少非空 url"
	};
	if (TEMPLATE_TOKEN.test(url)) return {
		name,
		transport: "streamable-http",
		target: url,
		reason: "不支持 ${...} 变量或凭据展开"
	};
	let parsed;
	try {
		parsed = new URL(url);
	} catch {
		return {
			name,
			transport: "streamable-http",
			target: url,
			reason: "url 不是合法 URL"
		};
	}
	if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return {
		name,
		transport: "streamable-http",
		target: url,
		reason: "url 必须是 http(s)"
	};
	const headers = readStringMap$1(value.headers);
	if (headers === void 0) return {
		name,
		transport: "streamable-http",
		target: url,
		reason: "headers 必须是字符串映射"
	};
	if (Object.values(headers).find((text) => TEMPLATE_TOKEN.test(text)) !== void 0) return {
		name,
		transport: "streamable-http",
		target: url,
		reason: "不支持 ${...} 变量或凭据展开"
	};
	return {
		name,
		transport: "streamable-http",
		target: url,
		config: {
			transport: "streamable-http",
			serverName: name,
			url,
			headers,
			failOnStartupError: true
		}
	};
}
/** 读取可选字符串数组；字段缺省返回空数组，类型非法返回 undefined。 */
function readStringArray$1(value) {
	if (value === void 0) return [];
	if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) return void 0;
	return [...value];
}
/** 读取可选字符串映射；字段缺省返回空对象，类型非法返回 undefined。 */
function readStringMap$1(value) {
	if (value === void 0) return {};
	if (!isPlainObject(value)) return void 0;
	const output = {};
	for (const [key, item] of Object.entries(value)) {
		if (typeof item !== "string") return void 0;
		output[key] = item;
	}
	return output;
}
/** 截断展示文本。 */
function truncate(value) {
	return value.length <= TARGET_MAX ? value : `${value.slice(0, 239)}…`;
}
// src/runtime/project-mcp-runtime.ts
/**
* 项目 `.mcp.json` 的会话级运行时。
*
* 语义只有两个状态：
* - 启动：工作区层允许这个项目 server 待命；自己不执行命令；
* - 连接：在已启动的前提下，为当前会话挂载 mcp-client（此时才执行命令）。
*
* 继承工作区的会话：启动只读工作区，本会话只能连接/断开；显式选能力方案的会话：
* 启动与连接合并成一个开关。文件内容变化后，绑定旧 hash 的状态整体失效。
*
* 这两个状态都是会话层配置：只在 `session.set` 保存时写入，本运行时从不自行写层。
* 挂载与卸载一律由 {@link ProjectMcpRuntime.sync} 按已保存的层状态对账完成。
*
* @module dsh-prompt-scope/runtime/project-mcp-runtime
*/
/** 首轮等待连接/断开的较长时间；超时放行，后台继续。 */
const PROJECT_MCP_AWAIT_MS = 15e3;
/** 预览期临时连接的等待上限：超时按失败处理，不让预览请求一直挂着。 */
const PREVIEW_CONNECT_TIMEOUT_MS = PROJECT_MCP_AWAIT_MS;
/**
* 项目 MCP 会话运行时。
*
* 持久状态全部在作用域层里：工作区层保存启动与默认连接，会话层保存本会话的连接覆盖；
* 运行时只保留已挂载实例、失败原因与进行中的任务。
*/
var ProjectMcpRuntime = class {
	mounted = /* @__PURE__ */ new Map();
	/** 预览期临时挂在派生作用域上的 server（不写层、不进 `mounted`）。 */
	previewing = /* @__PURE__ */ new Map();
	failures = /* @__PURE__ */ new Map();
	pending = /* @__PURE__ */ new Map();
	deps;
	constructor(deps) {
		this.deps = deps;
	}
	/** 发现总开关；旧数据缺少该字段按关闭处理。 */
	discoveryEnabled() {
		try {
			return this.deps.store.getSkillSettings()?.projectMcp.enabled ?? false;
		} catch (error) {
			this.deps.logger.warn(`[prompt-scope] 读取项目 MCP 设置失败：${errorMessage(error)}`);
			return false;
		}
	}
	/**
	* 当前视图（不执行任何命令）。
	*
	* @param planId - 面板里尚未保存的方案选择：`undefined`＝按已保存的方案，
	*   `null`＝继承，字符串＝显式方案。面板切方案时用它预览「保存后会看到的状态」，
	*   否则已绑定方案的会话切回继承仍会显示显式方案的启动态。
	*/
	view(agent, planId) {
		const enabled = this.discoveryEnabled();
		const found = this.discoveryOf(agent);
		const discovery = found.discovery;
		const override = planId === void 0 ? void 0 : planId === null ? "inherited" : "plan";
		const state = discovery === void 0 ? {
			mode: override ?? (this.explicitPlan(agent) ? "plan" : "inherited"),
			stale: false,
			started: /* @__PURE__ */ new Set(),
			shouldConnect: /* @__PURE__ */ new Set()
		} : this.scopeState(agent, discovery, override);
		if (discovery === void 0) return {
			enabled,
			mode: state.mode,
			cwd: found.cwd,
			pending: this.pending.has(agent),
			stale: false,
			items: [],
			...found.error === void 0 ? {} : { error: found.error }
		};
		const mounted = this.mountedOf(agent);
		const failures = this.failuresOf(agent);
		const existing = this.existingServerNames(agent);
		const items = discovery.items.map((item) => {
			const started = state.started.has(item.name);
			const shouldConnect = enabled && state.shouldConnect.has(item.name);
			const connected = mounted.has(item.name) && (override === void 0 || shouldConnect);
			const base = {
				name: item.name,
				transport: item.transport,
				target: item.target,
				started,
				shouldConnect,
				connected,
				canConnect: false
			};
			if (item.config === void 0) return {
				...base,
				status: "unsupported",
				...item.reason === void 0 ? {} : { reason: item.reason }
			};
			if (existing.has(item.name)) return {
				...base,
				status: "conflict",
				reason: "宿主已注册同名 MCP server；请改名或改用官方连接器管理"
			};
			if (connected) return {
				...base,
				canConnect: enabled,
				status: "connected",
				toolCount: this.toolCount(agent, item.name)
			};
			const failure = failures.get(item.name);
			if (failure !== void 0) return {
				...base,
				canConnect: enabled && (state.mode === "plan" || started),
				status: "failed",
				reason: failure
			};
			return {
				...base,
				canConnect: enabled && (state.mode === "plan" || started),
				status: "pending"
			};
		});
		return {
			enabled,
			mode: state.mode,
			cwd: found.cwd,
			file: discovery.file,
			root: discovery.root,
			fileHash: discovery.hash,
			pending: this.pending.has(agent),
			stale: state.stale,
			items,
			...discovery.error === void 0 ? {} : { error: discovery.error }
		};
	}
	/**
	* 按 cwd 只读发现（无 Agent 的层预演）。
	*
	* 不读任何层的启动/连接状态：层预演页用自己的草稿状态展示，这里只提供文件内容。
	*/
	viewForCwd(cwd) {
		const found = this.discoveryAt(cwd);
		const discovery = found.discovery;
		if (discovery === void 0) return {
			enabled: this.discoveryEnabled(),
			mode: "inherited",
			cwd,
			pending: false,
			stale: false,
			items: [],
			...found.error === void 0 ? {} : { error: found.error }
		};
		return {
			enabled: this.discoveryEnabled(),
			mode: "inherited",
			cwd,
			file: discovery.file,
			root: discovery.root,
			fileHash: discovery.hash,
			pending: false,
			stale: false,
			items: discovery.items.map((item) => ({
				name: item.name,
				transport: item.transport,
				target: item.target,
				status: item.config === void 0 ? "unsupported" : "pending",
				...item.config === void 0 && item.reason !== void 0 ? { reason: item.reason } : {},
				started: false,
				shouldConnect: false,
				connected: false,
				canConnect: false
			})),
			...discovery.error === void 0 ? {} : { error: discovery.error }
		};
	}
	/** 当前会话已挂载的项目 server 名。 */
	mountedNames(agent) {
		return [...this.mounted.get(agent)?.keys() ?? []];
	}
	/**
	* 该名字是不是当前会话已挂载的项目 server。
	*
	* 只看已挂载项：声明但未挂载（未连接、冲突、不支持）的名字没有工具，不能把同名
	* 宿主 server 误判成项目 server。
	*/
	isProjectServer(agent, name) {
		return this.mounted.get(agent)?.has(name) === true || this.previewing.get(agent)?.has(name) === true;
	}
	/**
	* 按当前层配置同步会话：未冻结会话跟随工作区/会话状态连接或断开。
	*
	* 继承会话在工作区「启动+连接」后连上；只启动未连接时保持待命。
	*/
	sync(agent) {
		if (this.isFrozen(agent)) return;
		this.runTask(agent, () => this.reconcile(agent));
	}
	/**
	* 重试连接失败的 server：只按已保存状态重新对账，不写任何层。
	*
	* 普通同步会跳过失败项（避免每次配置刷新都反复执行坏命令），用户点「重试」
	* 时才清掉失败记录再试一次。
	*/
	async retry(agent, names) {
		const failures = this.failures.get(agent);
		for (const name of names) failures?.delete(name);
		this.sync(agent);
		await this.awaitPending(agent);
	}
	/**
	* 保存前预览：按草稿开关临时连接项目 MCP，装配完立即断开，不写任何层。
	*
	* 预览要展示「保存后会拿到的系统提示词」，而项目 server 的 instructions 段只有连上
	* 才会出现，只能临时连一次；工具注册在派生作用域里，不进本会话的 Agent scope。
	* 草稿里关掉、但当前已挂载的 server 不真的断开，只从预览结果里排除它的段。
	*
	* @param agent - 目标会话。
	* @param names - 草稿里打开的 server 名；`undefined` 表示不是草稿预览，按真实装配。
	* @param run - 预览装配回调，接收需要排除的项目 server 名与装配作用域
	*   （临时挂载了 server 时是派生作用域，否则 `undefined`＝本会话）。
	* @returns 装配结果与临时连接/排除信息。
	*/
	async withPreviewServers(agent, names, run) {
		const empty = {
			connected: [],
			failed: [],
			hidden: []
		};
		if (names === void 0 || this.isFrozen(agent) || !this.discoveryEnabled()) return {
			result: await run([], void 0),
			...empty
		};
		const discovery = this.discoveryOf(agent).discovery;
		if (discovery === void 0) return {
			result: await run([], void 0),
			...empty
		};
		const wanted = new Set(names);
		const mounted = new Set(this.mountedNames(agent));
		const hidden = [...mounted].filter((name) => !wanted.has(name));
		const candidates = this.view(agent).items.filter((item) => wanted.has(item.name) && !mounted.has(item.name) && item.status !== "unsupported" && item.status !== "conflict");
		if (candidates.length === 0) return {
			result: await run(hidden, void 0),
			...empty,
			hidden
		};
		const previewKey = {};
		const scope = createScope(this.deps.ctx, previewKey, { parent: agent });
		const previewing = this.previewingOf(agent);
		const connected = [];
		const failed = [];
		const fibers = [];
		for (const candidate of candidates) previewing.add(candidate.name);
		try {
			for (const candidate of candidates) {
				const source = discovery.items.find((item) => item.name === candidate.name);
				if (source?.config === void 0) continue;
				try {
					const fiber = scope.ctx.plugin(McpClient, source.config);
					await settleWithin(fiber, PREVIEW_CONNECT_TIMEOUT_MS, `项目 MCP ${source.name} 预览连接`);
					fibers.push(fiber);
					connected.push(source.name);
				} catch (error) {
					failed.push({
						name: candidate.name,
						message: errorMessage(error)
					});
					this.deps.logger.warn(`[prompt-scope] 预览项目 MCP ${candidate.name} 失败：${errorMessage(error)}`);
				}
			}
			return {
				result: await run(hidden, previewKey),
				connected,
				failed,
				hidden
			};
		} finally {
			for (const candidate of candidates) previewing.delete(candidate.name);
			for (const fiber of fibers) try {
				await fiber.dispose();
			} catch (error) {
				this.deps.logger.warn(`[prompt-scope] 结束项目 MCP 预览失败：${errorMessage(error)}`);
			}
			try {
				await scope.dispose();
			} catch (error) {
				this.deps.logger.warn(`[prompt-scope] 回收项目 MCP 预览作用域失败：${errorMessage(error)}`);
			}
		}
	}
	/** 冻结会话接管时按冻结时保存的状态恢复连接，不跟随上层后续变化。 */
	restore(agent) {
		this.runTask(agent, async () => {
			const sessionLayer = this.readLayer("session", String(agent.id));
			if (sessionLayer?.frozenAt !== void 0 && sessionLayer.overrides.projectMcp === void 0) return;
			const discovery = this.discoveryOf(agent).discovery;
			if (discovery === void 0) return;
			const state = this.scopeState(agent, discovery);
			const desired = state.mode === "plan" ? new Set([...state.started].filter((name) => state.shouldConnect.has(name))) : new Set([...state.shouldConnect].filter((name) => state.started.has(name)));
			for (const item of discovery.items) {
				if (!desired.has(item.name) || item.config === void 0) continue;
				if (this.existingServerNames(agent).has(item.name)) continue;
				if (!this.mountedOf(agent).has(item.name)) await this.mount(agent, item);
			}
		});
	}
	/**
	* 冻结前把当前解析出的状态写回会话层，确保重启后恢复同一批连接。
	*/
	freezeState(agent) {
		const discovery = this.discoveryOf(agent).discovery;
		if (discovery === void 0) return void 0;
		const state = this.scopeState(agent, discovery);
		const connected = [...state.shouldConnect].filter((name) => state.started.has(name));
		return {
			root: discovery.root,
			fileHash: discovery.hash,
			started: state.mode === "plan" ? [...state.started] : [],
			connected
		};
	}
	/**
	* 子代理接管时继承父会话已挂载的项目 MCP。
	*
	* 父 Agent 运行时挂载的 mcp-client 工具不会沿 scope 链被子 Agent 看到；
	* 这里把父已挂载的配置在子 Agent ctx 上重放。只复制已连接的项目 server。
	*/
	inherit(parent, child) {
		const parentPending = this.pending.get(parent);
		if ((this.mounted.get(parent)?.size ?? 0) === 0 && parentPending === void 0) return;
		this.runTask(child, async () => {
			if (parentPending !== void 0) await parentPending.catch(() => {});
			const mounted = this.mounted.get(parent);
			if (mounted === void 0) return;
			for (const [name, entry] of mounted) {
				if (this.mountedOf(child).has(name)) continue;
				if (this.existingServerNames(child).has(name)) {
					this.failuresOf(child).set(name, "宿主已注册同名 MCP server，未继承父会话的项目 server");
					continue;
				}
				try {
					const fiber = child.ctx.plugin(McpClient, entry.config);
					await fiber;
					this.mountedOf(child).set(name, {
						fiber,
						config: entry.config
					});
				} catch (error) {
					this.failuresOf(child).set(name, errorMessage(error));
					this.deps.logger.warn(`[prompt-scope] 子代理继承项目 MCP ${name} 失败：${errorMessage(error)}`);
				}
			}
		});
	}
	/** 等待进行中的对账任务（首轮请求与保存后刷新用），超时后放行。 */
	async awaitPending(agent, timeoutMs = PROJECT_MCP_AWAIT_MS) {
		const task = this.pending.get(agent);
		if (task === void 0) return;
		let timer;
		try {
			await Promise.race([task.catch((error) => {
				this.deps.logger.warn(`[prompt-scope] 项目 MCP 同步失败：${errorMessage(error)}`);
			}), new Promise((resolve) => {
				timer = setTimeout(resolve, timeoutMs);
				timer.unref?.();
			})]);
		} finally {
			if (timer !== void 0) clearTimeout(timer);
		}
	}
	/** 会话回收：释放所有挂载实例（Agent ctx 销毁也会自动释放，这里清内存表）。 */
	async disposeAgent(agent) {
		const mounted = this.mounted.get(agent);
		this.mounted.delete(agent);
		this.previewing.delete(agent);
		this.failures.delete(agent);
		this.pending.delete(agent);
		if (mounted === void 0) return;
		for (const [name, entry] of mounted) try {
			await entry.fiber.dispose();
		} catch (error) {
			this.deps.logger.warn(`[prompt-scope] 回收项目 MCP ${name} 失败：${errorMessage(error)}`);
		}
	}
	/** 一次对账：挂载「应连未连」的项，卸载「不该再连」的项。 */
	async reconcile(agent) {
		const view = this.view(agent);
		const desired = new Set(view.items.filter((item) => item.shouldConnect && item.canConnect && item.status !== "unsupported" && item.status !== "conflict").map((item) => item.name));
		const mounted = this.mountedNames(agent);
		await this.unmount(agent, mounted.filter((name) => !desired.has(name)));
		for (const item of view.items) {
			if (!desired.has(item.name) || mounted.includes(item.name)) continue;
			if (this.failures.get(agent)?.has(item.name) === true) continue;
			await this.mount(agent, this.discoveryItem(item.name, view));
		}
	}
	/**
	* 后台执行一次同步任务；同一 Agent 的任务串行执行。
	*
	* 串行而不是「进行中就丢弃」：保存后的对账必须按最新层状态落地，丢掉这次同步
	* 会让挂载停在旧状态（例如保存了关闭却仍然连着）。
	*/
	runTask(agent, run) {
		const previous = this.pending.get(agent);
		const task = (async () => {
			if (previous !== void 0) await previous.catch(() => {});
			await run();
		})().catch((error) => {
			this.deps.logger.warn(`[prompt-scope] 项目 MCP 同步失败：${errorMessage(error)}`);
		}).finally(() => {
			if (this.pending.get(agent) === task) this.pending.delete(agent);
		});
		this.pending.set(agent, task);
	}
	/** 挂载一个 server；失败记录原因。 */
	async mount(agent, item) {
		if (item?.config === void 0) return false;
		const failures = this.failuresOf(agent);
		failures.delete(item.name);
		if (this.existingServerNames(agent).has(item.name)) {
			failures.set(item.name, "宿主已注册同名 MCP server；请改名或改用官方连接器管理");
			return false;
		}
		try {
			const fiber = agent.ctx.plugin(McpClient, item.config);
			await fiber;
			this.mountedOf(agent).set(item.name, {
				fiber,
				config: item.config
			});
			return true;
		} catch (error) {
			failures.set(item.name, errorMessage(error));
			this.deps.logger.warn(`[prompt-scope] 项目 MCP ${item.name} 连接失败：${errorMessage(error)}`);
			return false;
		}
	}
	/** 断开并回收若干 server。 */
	async unmount(agent, names) {
		const mounted = this.mountedOf(agent);
		for (const name of names) {
			const entry = mounted.get(name);
			if (entry === void 0) continue;
			mounted.delete(name);
			try {
				await entry.fiber.dispose();
			} catch (error) {
				this.deps.logger.warn(`[prompt-scope] 项目 MCP ${name} 断开失败：${errorMessage(error)}`);
			}
			this.failuresOf(agent).delete(name);
		}
	}
	/** 从视图里找回 discovery item（sync 用）。 */
	discoveryItem(name, view) {
		return this.discoveryAt(view.cwd).discovery?.items.find((item) => item.name === name);
	}
	/** 读取并计算当前作用域状态；`modeOverride` 让面板按尚未保存的方案预览。 */
	scopeState(agent, discovery, modeOverride) {
		const sessionLayer = this.readLayer("session", String(agent.id));
		const cwd = this.deps.cwdOf(agent);
		const workspaceLayer = this.readLayer("workspace", workspaceKey(cwd));
		const sessionState = sessionLayer?.overrides.projectMcp;
		const workspaceState = workspaceLayer?.overrides.projectMcp;
		const sessionFresh = freshState(sessionState, discovery);
		const workspaceFresh = freshState(workspaceState, discovery);
		const mode = modeOverride ?? (sessionLayer?.planId !== null && sessionLayer?.planId !== void 0 ? "plan" : "inherited");
		const sessionStarted = new Set(sessionFresh ? sessionState.started : []);
		const sessionConnected = new Set(sessionFresh ? sessionState.connected : []);
		const workspaceStarted = new Set(workspaceFresh ? workspaceState.started : []);
		const workspaceConnected = new Set(workspaceFresh ? workspaceState.connected : []);
		const started = mode === "plan" ? /* @__PURE__ */ new Set([...sessionStarted, ...sessionConnected]) : workspaceStarted;
		const shouldConnect = new Set([...mode === "plan" ? sessionConnected : sessionFresh ? sessionConnected : workspaceConnected].filter((name) => started.has(name)));
		const stale = mode === "plan" ? sessionState !== void 0 && !sessionFresh : workspaceState !== void 0 && !workspaceFresh || sessionState !== void 0 && !sessionFresh;
		return {
			mode,
			...sessionLayer === void 0 ? {} : { sessionLayer },
			...sessionState === void 0 ? {} : { sessionState },
			...workspaceState === void 0 ? {} : { workspaceState },
			workspaceFresh,
			sessionFresh,
			stale,
			started,
			shouldConnect
		};
	}
	/** 会话是否显式选了能力方案（planId 非 null）。 */
	explicitPlan(agent) {
		const layer = this.readLayer("session", String(agent.id));
		return layer !== void 0 && layer.planId !== null;
	}
	/** 会话是否已冻结。 */
	isFrozen(agent) {
		return this.readLayer("session", String(agent.id))?.frozenAt !== void 0;
	}
	/** 读取并解析项目文件；不抛错。 */
	discoveryOf(agent) {
		return this.discoveryAt(this.deps.cwdOf(agent));
	}
	/** 按 cwd 读取并解析项目文件；不抛错。 */
	discoveryAt(cwd) {
		let file;
		try {
			file = findProjectMcpFile(cwd);
		} catch (error) {
			return {
				cwd,
				error: `查找 .mcp.json 失败：${errorMessage(error)}`
			};
		}
		if (file === void 0) return { cwd };
		try {
			const stat = statSync(file);
			if (!stat.isFile()) return {
				cwd,
				error: `.mcp.json 不是普通文件：${file}`
			};
			if (stat.size > 262144) return {
				cwd,
				error: `.mcp.json 超过 ${String(Math.round(PROJECT_MCP_MAX_BYTES / 1024))}KB，已跳过：${file}`
			};
			return {
				cwd,
				discovery: parseProjectMcp(readFileSync(file, "utf8"), file, cwd)
			};
		} catch (error) {
			return {
				cwd,
				error: `读取 .mcp.json 失败：${errorMessage(error)}`
			};
		}
	}
	/** 读取一层；失败按不存在处理。 */
	readLayer(scope, key) {
		try {
			return this.deps.store.getLayer(scope, key) ?? void 0;
		} catch (error) {
			this.deps.logger.warn(`[prompt-scope] 读取 ${scope} 层失败（${key}）：${errorMessage(error)}`);
			return;
		}
	}
	/** 该 Agent 已挂载的表。 */
	mountedOf(agent) {
		let mounted = this.mounted.get(agent);
		if (mounted === void 0) {
			mounted = /* @__PURE__ */ new Map();
			this.mounted.set(agent, mounted);
		}
		return mounted;
	}
	/** 该 Agent 的失败记录表。 */
	failuresOf(agent) {
		let failures = this.failures.get(agent);
		if (failures === void 0) {
			failures = /* @__PURE__ */ new Map();
			this.failures.set(agent, failures);
		}
		return failures;
	}
	/** 该 Agent 预览期临时挂载的 server 名。 */
	previewingOf(agent) {
		let names = this.previewing.get(agent);
		if (names === void 0) {
			names = /* @__PURE__ */ new Set();
			this.previewing.set(agent, names);
		}
		return names;
	}
	/** 会话视图里已有的真实 MCP server 名（冲突检测；不含本插件刚挂载的）。 */
	existingServerNames(agent) {
		const mounted = this.mountedOf(agent);
		const names = /* @__PURE__ */ new Set();
		for (const definition of this.deps.toolDefinitions(agent)) {
			if (!definition.name.startsWith("mcp__")) continue;
			const rest = definition.name.slice(5);
			const separator = rest.indexOf("__");
			if (separator <= 0) continue;
			const server = rest.slice(0, separator);
			if (!mounted.has(server)) names.add(server);
		}
		return names;
	}
	/** 某个项目 server 当前注册的工具数。 */
	toolCount(agent, name) {
		const prefix = `mcp__${name}__`;
		return this.deps.toolDefinitions(agent).filter((definition) => definition.name.startsWith(prefix)).length;
	}
};
/** 状态存在且绑定的是当前这份文件。 */
function freshState(state, discovery) {
	return state !== void 0 && state.root === discovery.root && state.fileHash === discovery.hash;
}
/** 等一个 thenable 就绪；超时按失败抛出，避免预览请求挂着。 */
async function settleWithin(thenable, timeoutMs, label) {
	let timer;
	try {
		return await Promise.race([Promise.resolve(thenable), new Promise((_resolve, reject) => {
			timer = setTimeout(() => reject(/* @__PURE__ */ new Error(`${label}超时（${String(timeoutMs)}ms）`)), timeoutMs);
			timer.unref?.();
		})]);
	} finally {
		if (timer !== void 0) clearTimeout(timer);
	}
}
/** 错误转文本。 */
function errorMessage(error) {
	return error instanceof Error ? error.message : String(error);
}
/** 使用这些名字作为 server 参数的工具。 */
const MCP_RESOURCE_TOOLS = [
	"list_mcp_resources",
	"list_mcp_resource_templates",
	"read_mcp_resource"
];
/** 提示段里 server 名单的 JSON 数组形式，如 `["dw", "github"]`。 */
const SERVER_LIST = /(\[\s*(?:"(?:[^"\\]|\\.)*"\s*(?:,\s*)?)*\])/;
/**
* 从共享提示段文本中移除被禁用的 server 名。
*
* 文本形如：`Use list_mcp_resources ... as the server argument: ["dw"].`
* 只改名单数组，不改段名、不改其它措辞，避免无谓的 model-visible 变化。
*
* @param text - 宿主装配出的段文本。
* @param enabled - 判断 server 在本会话是否启用的函数。
* @returns 过滤后的文本；名单为空时返回空串（保留段名以正确撤回已准入指令）。
*/
function filterMcpResourceSection(text, enabled) {
	const match = SERVER_LIST.exec(text);
	if (match === null || match.index === void 0) return text;
	let names;
	try {
		names = JSON.parse(match[1]);
	} catch {
		return text;
	}
	if (!Array.isArray(names) || !names.every((name) => typeof name === "string")) return text;
	const kept = names.filter(enabled);
	if (kept.length === names.length) return text;
	return kept.length === 0 ? "" : text.slice(0, match.index) + JSON.stringify(kept) + text.slice(match.index + match[1].length);
}
/**
* 读取一次资源工具调用里的 server 参数。
*
* @param args - 工具调用的原始参数。
* @returns server 名；参数形状不符时返回 undefined（交由工具自身的 schema 校验处理）。
*/
function resourceToolServer(args) {
	if (args === null || typeof args !== "object" || Array.isArray(args)) return void 0;
	const server = args.server;
	return typeof server === "string" ? server : void 0;
}
// src/runtime/instruction-injection.ts
/** `<system-reminder>` 帧（与宿主渲染一致）。 */
const FRAME_OPEN = "<system-reminder>";
const FRAME_CLOSE = "</system-reminder>";
/** 段首前缀；与宿主的 `sectionText` 保持一致，裁剪逻辑按它切段。 */
const INSTRUCTION_SECTION_PREFIX = "Instructions from: ";
/** 本插件注入内容的总体上限；宿主对每条指令链也是 65536 字节。 */
const MAX_INJECTED_BYTES = 65536;
/** 单个指令文件的读取上限；超过则跳过（宿主同类限制）。 */
const MAX_SOURCE_BYTES = 1048576;
/** 基线形态的介绍句，取自宿主 `render.ts` 的 `AGENT_INSTRUCTIONS_INTRO`。 */
const INTRO = "The following workspace instructions may be relevant to your work. Use them as guidance when applicable. More specific instructions take precedence over broader ones. They do not override system, developer, or direct user instructions.";
/** 文件变化时的提示句，取自宿主 `render.ts`。 */
const UPDATE_TEXT = "This file changed after it was loaded. Use the following content instead of the previously loaded instructions from this file.";
/** 文件被删除/禁用时的提示句，取自宿主 `render.ts`。 */
const REMOVE_TEXT = "The previously loaded instructions from this file no longer apply.";
/** 转义帧结束标记，避免文件内容提前截断 `<system-reminder>`。 */
function escapeFrameBody(body) {
	return body.replaceAll(FRAME_CLOSE, "<\\/system-reminder>");
}
/** 从消息 content 块里拼出文本（与宿主的 `textOfContent` 同口径）。 */
function messageText(content) {
	if (!Array.isArray(content)) return void 0;
	const parts = [];
	for (const block of content) {
		const record = block;
		if (record?.type === "text" && typeof record.text === "string") parts.push(record.text);
	}
	return parts.length === 0 ? void 0 : parts.join("\n");
}
/**
* 解析一段指令消息文本里的分段。
*
* @param text - 指令消息的完整文本（含 `<system-reminder>` 帧）。
* @returns 按出现顺序的分段；`replace` 的内容已去掉变化提示句。
*/
function instructionSectionsFromText(text) {
	const sections = [];
	let current;
	const flush = () => {
		if (current === void 0) return;
		const body = current.lines.join("\n").trim();
		const content = current.action === "replace" && body.startsWith(UPDATE_TEXT) ? body.slice(126).trim() : body;
		sections.push({
			action: current.action,
			displayPath: current.displayPath,
			content
		});
	};
	for (const line of text.split("\n")) {
		if (line.trim() === FRAME_CLOSE) {
			flush();
			current = void 0;
			continue;
		}
		const header = /^(Instructions from|Updated instructions from|Instructions removed): (.+)$/.exec(line.trim());
		if (header !== null) {
			flush();
			current = {
				action: header[1] === "Instructions from" ? "set" : header[1] === "Updated instructions from" ? "replace" : "remove",
				displayPath: header[2].trim(),
				lines: []
			};
			continue;
		}
		if (current !== void 0) current.lines.push(line);
	}
	flush();
	return sections;
}
/** 已知内容表：把历史里的分段折叠成「路径 → 当前生效内容」。 */
function mergeInstructionSections(target, sections) {
	for (const section of sections) if (section.action === "remove") target.delete(section.displayPath);
	else target.set(section.displayPath, section.content.trim());
	return target;
}
/**
* 规划本次要发送的分段。
*
* @param desired - 当前启用且存在的文件（绝对路径 + 原文）。
* @param known - 会话历史里已下发的「路径 → 内容」。
* @param managed - 本插件负责的全部候选路径（含已删除/被禁用的，用于发撤回）。
* @returns 需要发送的分段；空数组表示无需注入。
*/
function planInstructionSections(desired, known, managed) {
	const sections = [];
	const desiredPaths = /* @__PURE__ */ new Set();
	for (const item of desired) {
		desiredPaths.add(item.path);
		const previous = known.get(item.path);
		if (previous !== void 0 && previous === item.content.trim()) continue;
		sections.push({
			action: previous === void 0 ? "set" : "replace",
			displayPath: item.path,
			content: item.content
		});
	}
	for (const path of managed) {
		if (desiredPaths.has(path)) continue;
		if (!known.has(path)) continue;
		sections.push({
			action: "remove",
			displayPath: path,
			content: ""
		});
	}
	return sections;
}
/**
* 标记指令文件的合并关系（靠前者赢）。
*
* 两种重复都要合并：同一个真实文件（`~/.dsh/AGENTS.md` 软链到 `~/.agents/AGENTS.md`）
* 与同一份内容（两份相同副本）。宿主的去重只发生在同一个候选组内，这里按整条链去重，
* 因为追加目录注入的文本如果和宿主已下发的内容重复，模型会收到两遍。
*
* 实现约定：内容或真实路径比较都用「靠前且启用」的文件当赢家；禁用的文件既不参与比较，
* 也不会被并进任何组（用户禁用后，同内容的另一份应当能顶上）。空文件不参与内容比较。
*
* @param files - 按读取顺序排列的候选文件。
* @returns 与 `files` 等长的合并关系；`group` 缺省表示它自己独立下发。
*/
function markInstructionDuplicates(files) {
	const winnersByRealPath = /* @__PURE__ */ new Map();
	const winnersByContent = /* @__PURE__ */ new Map();
	const leaders = [];
	for (const file of files) {
		if (!file.enabled) {
			leaders.push(void 0);
			continue;
		}
		const content = file.content?.trim();
		const duplicate = winnersByRealPath.get(file.realPath) ?? (content === void 0 || content === "" ? void 0 : winnersByContent.get(content));
		leaders.push(duplicate === file.displayPath ? void 0 : duplicate);
		if (duplicate !== void 0) continue;
		winnersByRealPath.set(file.realPath, file.displayPath);
		if (content !== void 0 && content !== "") winnersByContent.set(content, file.displayPath);
	}
	const followerLeaders = new Set(leaders.filter((leader) => leader !== void 0));
	const groupOf = files.map((file, index) => leaders[index] ?? (followerLeaders.has(file.displayPath) ? file.displayPath : void 0));
	const members = /* @__PURE__ */ new Map();
	groupOf.forEach((group, index) => {
		if (group === void 0) return;
		const bucket = members.get(group);
		if (bucket === void 0) members.set(group, [files[index].displayPath]);
		else bucket.push(files[index].displayPath);
	});
	return files.map((file, index) => {
		const group = groupOf[index];
		if (group === void 0) return { mergedWith: [] };
		const others = (members.get(group) ?? []).filter((path) => path !== file.displayPath);
		return others.length === 0 ? { mergedWith: [] } : {
			group,
			mergedWith: others
		};
	});
}
/**
* 一份指令文件属于哪个来源。
*
* 基线清单（宿主发现 + 本插件追加目录）里的路径直接查表；动态补读的子目录文件
* 不在清单里，按「会话内动态」归类——这是排除 `session-nested` 的判定依据。
*
* @param sourceByPath - displayPath → 来源标签。
* @param displayPath - 待判定的模型可见路径。
* @returns 来源标签。
*/
function instructionSourceOf(sourceByPath, displayPath) {
	return sourceByPath.get(displayPath) ?? "session-nested";
}
/**
* 这份指令文件是否因所属来源被全局排除而不应下发。
*
* @param sourceByPath - displayPath → 来源标签。
* @param disabledSources - 被全局排除的来源标签。
* @param displayPath - 待判定的模型可见路径。
*/
function isInstructionExcludedBySource(sourceByPath, disabledSources, displayPath) {
	if (disabledSources.size === 0) return false;
	return disabledSources.has(instructionSourceOf(sourceByPath, displayPath));
}
/**
* 按当前配置推算指令消息（**预览**，不等会话先发一次请求）。
*
* 形态与真实下发一致：宿主读取的文件合成一条 `<system-reminder>`（带介绍句），
* 本插件追加目录再合成一条，段首都是 `Instructions from: <路径>`。
* 调用方负责先过滤「禁用」与「合并组里不下发的那几份」，这里的 `files` 就是要发的内容。
*
* @param files - 将下发的文件（按读取顺序，已去重）。
* @returns 每条消息的原文与文件清单。
*/
function previewInstructionMessages(files) {
	const hostFiles = files.filter((file) => file.step !== 5);
	const pluginFiles = files.filter((file) => file.step === 5);
	const messages = [];
	for (const [label, group] of [["host", hostFiles], ["plugin", pluginFiles]]) {
		if (group.length === 0) continue;
		const text = renderInstructionText(group.map((file) => ({
			action: "set",
			displayPath: file.displayPath,
			content: file.content
		})));
		if (text === void 0) continue;
		messages.push({
			label,
			sections: group.map((file) => ({
				displayPath: file.displayPath,
				chars: file.content.length,
				tokens: estimateTokens(file.content)
			})),
			text,
			chars: text.length,
			tokens: estimateTokens(text)
		});
	}
	return {
		messages,
		files: files.map((file) => ({
			displayPath: file.displayPath,
			chars: file.content.length,
			tokens: estimateTokens(file.content)
		})),
		chars: files.reduce((sum, file) => sum + file.content.length, 0),
		tokens: files.reduce((sum, file) => sum + estimateTokens(file.content), 0)
	};
}
/**
* 这份文件是否需要单独下发（`false` = 它已被组内更靠前的一份代表）。
*
* 首领的 `group` 等于自己，所以不能只看 `group` 是否存在——这是「合并组互相可见」之后
* 最容易踩的坑：写错会把首领也当成重复，结果一条都不发。
*
* @param mark - 去重关系。
* @param displayPath - 这份文件自己的路径。
*/
function isDuplicateInstruction(mark, displayPath) {
	return mark.group !== void 0 && mark.group !== displayPath;
}
/** 单段文本。 */
function sectionText(section) {
	switch (section.action) {
		case "set": return `${INSTRUCTION_SECTION_PREFIX}${section.displayPath}\n\n${section.content}`;
		case "replace": return `Updated instructions from: ${section.displayPath}\n\n${UPDATE_TEXT}\n\n${section.content}`;
		case "remove": return `Instructions removed: ${section.displayPath}\n\n${REMOVE_TEXT}`;
	}
}
/**
* 把分段渲染成一条 `<system-reminder>` 消息文本。
*
* 全部是首次下发（`set`）时带上宿主那句介绍；只要有变化或撤回就不带，
* 与宿主「基线带介绍、增量不带」的行为一致。
*
* @param sections - 分段列表。
* @param maxBytes - 本帧的总字节上限；超出的分段被略过并记入提示。
* @returns 消息文本；没有可发送的分段时 undefined。
*/
function renderInstructionText(sections, maxBytes = MAX_INJECTED_BYTES) {
	if (sections.length === 0) return void 0;
	const allSet = sections.every((section) => section.action === "set");
	const blocks = [];
	const omitted = [];
	let bytes = 0;
	for (const section of sections) {
		const block = sectionText(section);
		const size = Buffer.byteLength(block, "utf8");
		if (bytes + size > maxBytes) {
			omitted.push(section.displayPath);
			continue;
		}
		bytes += size;
		blocks.push(block);
	}
	if (blocks.length === 0) return void 0;
	const body = [
		omitted.length === 0 ? "" : `Workspace instruction budget ${String(maxBytes)} bytes: omitted ${omitted.join(", ")}`,
		allSet ? INTRO : "",
		...blocks
	].filter((block) => block !== "").join("\n\n");
	return [
		FRAME_OPEN,
		escapeFrameBody(body),
		FRAME_CLOSE
	].join("\n");
}
// src/runtime/notify.ts
/** 宿主事件名；`@deepseek-ai/dsh-api-remotes` 会把它转发给已连接的浏览器。 */
const CLIENT_SKILL_CATALOG_EVENT = "agent-preset/selected";
/**
* 让浏览器端丢弃某会话缓存的技能目录。
*
* @param ctx - 插件上下文。
* @param sessionId - 会话标识，与 `skills/list` 的缓存键一致。
* @param planId - 当前生效能力方案；仅用于满足事件形状（空串＝未绑定）。
* @param logger - 通知失败时记录警告，不影响保存结果。
*/
function invalidateClientSkillCatalog(ctx, sessionId, planId, logger) {
	try {
		ctx.emit(CLIENT_SKILL_CATALOG_EVENT, sessionId, planId ?? "");
	} catch (error) {
		logger.warn(`[prompt-scope] 通知前端刷新技能目录失败：${errorMessage$1(error)}`);
	}
}
// src/runtime/openai-skills.ts
/**
* 项目级 `.agents/skills` 与用户自定义技能根的发现与读取。
*
* 扫描范围只含 DSH 自己不覆盖的部分：
*   - 项目级：从会话 cwd 逐层向上到仓库根（含）的 `.agents/skills`；
*   - 自定义根：配置与设置页追加的绝对路径。
* 每个技能是 `<name>/SKILL.md`（YAML frontmatter 的 `name` + `description`，正文为指令）
* 或平铺的 `<name>.md`。
*
* 发现的技能与宿主技能一样进入会话级开关与模型可见目录；同名技能以宿主已发现的为准（去重）。
*
* @module dsh-prompt-scope/runtime/openai-skills
*/
/** 扫描缓存时长（毫秒）：技能目录通常很小，短 TTL 兼顾实时与开销。 */
const CACHE_TTL_MS$1 = 2e3;
/** 目录扫描缓存（进程级；随插件卸载自然释放）。 */
const cache$1 = /* @__PURE__ */ new Map();
/** 重置缓存（测试用）。 */
function resetSkillCache() {
	cache$1.clear();
}
/**
* 解析项目级技能根：从 cwd 向上到仓库根（含 `.git` 的目录），逐层收集 `.agents/skills`。
* 找不到仓库根时按 OpenAI 习惯只扫 cwd 一层。
*
* @param cwd - 会话工作目录。
* @returns 从最具体到最宽的项目级根。
*/
function projectSkillRoots(cwd) {
	const roots = [];
	let current = resolve(cwd);
	const chain = [];
	let repoRoot;
	for (;;) {
		chain.push(current);
		if (existsSync(join(current, ".git"))) {
			repoRoot = current;
			break;
		}
		const parent = dirname(current);
		if (parent === current) break;
		current = parent;
	}
	const stop = repoRoot ?? chain[0];
	for (const directory of chain) {
		roots.push({
			path: join(directory, ".agents", "skills"),
			source: "openai-project",
			rank: 150
		});
		if (directory === stop) break;
	}
	return roots;
}
/**
* 解析本次会话要扫描的补充技能根。
*
* 默认集合刻意**只包含 DSH 自己不覆盖的部分**：
*   - 项目级：DSH 只扫最近项目根一层的 `.agents/skills`，本插件补 cwd 向上的逐层增量；
*   - 用户自定义根：显式配置，只增不减。
*
* DSH 已覆盖的根（`~/.agents/skills`、`$DSH_HOME/skills`、`$DSH_BUNDLED_SKILL_DIR`、
* 预设 `customSkillDirs`）由宿主的 `skill-filesystem` 提供，插件通过父 scope 读取，
* 这里不重复扫描——重复扫会带来来源标签冲突与同名覆盖。
*
* @param options - cwd 与自定义根。
* @returns 去重后的根列表。
*/
function resolveSkillRoots(options) {
	const roots = [...projectSkillRoots(options.cwd)];
	for (const extra of options.extraRoots) roots.push({
		path: resolve(extra),
		source: "openai-custom",
		rank: 400
	});
	if (options.installedRoot !== void 0 && options.installedRoot.trim() !== "") roots.push({
		path: resolve(options.installedRoot),
		source: "skill-market",
		rank: 450
	});
	const seen = /* @__PURE__ */ new Set();
	return roots.filter((root) => {
		if (seen.has(root.path)) return false;
		seen.add(root.path);
		return true;
	});
}
/** 从 frontmatter 文本解析简单 YAML 键值（支持单行、折叠与字面块）。 */
function parseFrontmatter(source) {
	const fields = /* @__PURE__ */ new Map();
	if (!source.startsWith("---")) return {
		fields,
		body: source.trim()
	};
	const end = source.indexOf("\n---", 3);
	if (end === -1) return {
		fields,
		body: source.trim()
	};
	const header = source.slice(3, end);
	const body = source.slice(end + 4).replace(/^\r?\n/, "").trim();
	const lines = header.split(/\r?\n/);
	for (let index = 0; index < lines.length; index += 1) {
		const line = lines[index] ?? "";
		const match = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line);
		if (match === null) continue;
		const key = match[1].toLowerCase();
		let value = match[2].trim();
		if (/^[>|][+-]?$/.test(value)) {
			const parts = [];
			for (index += 1; index < lines.length; index += 1) {
				const next = lines[index] ?? "";
				if (next.trim() === "") {
					parts.push("");
					continue;
				}
				if (!/^\s+/.test(next)) {
					index -= 1;
					break;
				}
				parts.push(next.trim());
			}
			value = value.startsWith("|") ? parts.join("\n") : parts.join(" ").replace(/\s+/g, " ").trim();
		}
		fields.set(key, value.replaceAll(/^["']|["']$/g, ""));
	}
	return {
		fields,
		body
	};
}
/** 解析布尔 frontmatter 值；缺失时返回 `fallback`。 */
function flag(value, fallback) {
	if (value === void 0) return fallback;
	return !/^(?:false|no|off|0)$/i.test(value.trim());
}
/** 技能名合法性（kebab-case）。 */
const SKILL_NAME$1 = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** 由 frontmatter 与正文构造一条技能；字段非法时返回 undefined。 */
function buildSkill(text, file, directory, root, fallbackName) {
	const { fields, body } = parseFrontmatter(text);
	const name = (fields.get("name") ?? fallbackName).trim();
	if (!SKILL_NAME$1.test(name)) return void 0;
	const description = (fields.get("description") ?? "").trim();
	if (description === "") return void 0;
	const whenToUse = fields.get("when-to-use")?.trim() || fields.get("when_to_use")?.trim() || void 0;
	return {
		name,
		description,
		content: body,
		path: file,
		directory,
		source: root.source,
		rank: root.rank,
		modelInvocable: !flag(fields.get("disable-model-invocation"), false),
		userInvocable: flag(fields.get("user-invocable"), true),
		...whenToUse !== void 0 && whenToUse !== "" ? { whenToUse } : {}
	};
}
/** 读取目录形态的技能：`<dir>/SKILL.md`。 */
function readDirectorySkill(directory, root) {
	const file = join(directory, "SKILL.md");
	let text;
	try {
		if (!statSync(file).isFile()) return void 0;
		text = readFileSync(file, "utf8");
	} catch {
		return;
	}
	return buildSkill(text, file, directory, root, directory.split(/[\\/]/).pop() ?? "");
}
/** 读取平铺形态的技能：`<root>/<name>.md`。 */
function readFlatSkill(file, root) {
	let text;
	try {
		if (!statSync(file).isFile()) return void 0;
		text = readFileSync(file, "utf8");
	} catch {
		return;
	}
	return buildSkill(text, file, dirname(file), root, file.split(/[\\/]/).pop()?.replace(/\.md$/i, "") ?? "");
}
/** 扫描一个技能根目录。 */
function scanRoot(root) {
	let entries;
	try {
		if (!statSync(root.path).isDirectory()) return [];
		entries = readdirSync(root.path, { withFileTypes: true });
	} catch {
		return [];
	}
	const skills = [];
	for (const entry of entries) {
		if (entry.name.startsWith(".")) continue;
		const full = join(root.path, entry.name);
		const discovered = entry.isDirectory() ? readDirectorySkill(full, root) : entry.isFile() && /\.md$/i.test(entry.name) ? readFlatSkill(full, root) : void 0;
		if (discovered !== void 0) skills.push(discovered);
	}
	return skills;
}
/**
* 发现全部自定义技能（带 2s 缓存）。
*
* 同名技能按 rank 优先（项目级 > 自定义 > 用户级 > 管理级），跨根不合并。
*
* @param options - 根解析选项。
* @returns 去重排序后的技能列表。
*/
function discoverOpenAiSkills(options) {
	const roots = resolveSkillRoots(options);
	const rootsKey = roots.map((root) => `${String(root.rank)}:${root.source}:${root.path}`).join("|");
	const cached = cache$1.get("all");
	if (cached !== void 0 && cached.rootsKey === rootsKey && Date.now() - cached.at < CACHE_TTL_MS$1) return cached.skills;
	const merged = /* @__PURE__ */ new Map();
	for (const root of roots) for (const skill of scanRoot(root)) {
		const existing = merged.get(skill.name);
		if (existing !== void 0 && existing.rank <= skill.rank) continue;
		merged.set(skill.name, skill);
	}
	const skills = [...merged.values()].sort((left, right) => left.name.localeCompare(right.name));
	cache$1.set("all", {
		at: Date.now(),
		rootsKey,
		skills
	});
	return skills;
}
/** 把发现结果转成 registry 候选。 */
function toCandidate(skill) {
	return {
		name: skill.name,
		description: skill.description,
		invocation: {
			modelInvocable: skill.modelInvocable,
			userInvocable: skill.userInvocable
		},
		source: skill.source,
		provider: "prompt-scope:skills",
		rank: skill.rank,
		path: skill.path,
		resourceBase: {
			kind: "directory",
			path: skill.directory
		},
		locator: {
			kind: "openai-skill",
			path: skill.path,
			source: skill.source,
			rank: skill.rank
		},
		...skill.whenToUse !== void 0 ? { whenToUse: skill.whenToUse } : {}
	};
}
// src/runtime/settings.ts
/**
* 技能来源设置的合并。
*
* 部署配置（`config.extraSkillRoots` / `config.disabledSkillSources` /
* `config.disabledInstructionSources`）提供默认值；
* 用户在设置页保存的 `$DSH_HOME/prompt-scope/settings.json` 覆盖排除项并追加自定义根。
* 纯函数，便于单测；不读写文件。
*
* @module dsh-prompt-scope/runtime/settings
*/
/**
* 合并部署配置与用户级技能来源设置。
*
* - `disabledSkillSources`：用户设置存在时整体覆盖部署值；
* - `disabledInstructionSources`：同上，用户设置存在时整体覆盖部署值；
* - 自定义根：部署根 + 用户根合并去重（部署配置不能被用户删除）。
*
* @param config - 部署配置。
* @param stored - 用户设置；缺失时全部继承部署配置。
* @returns 生效技能来源。
*/
function mergeSkillSources(config, stored) {
	return {
		extraRoots: mergePaths(config.extraSkillRoots, stored?.skillRoots),
		extraAgentsRoots: mergePaths(config.extraAgentsRoots, stored?.agentsRoots),
		disabledSkillSources: stored?.disabledSkillSources ?? config.disabledSkillSources,
		disabledInstructionSources: stored?.disabledInstructionSources ?? config.disabledInstructionSources
	};
}
/**
* 合并部署配置与用户追加的路径：部署项在前且不可删除，按解析后的值去重。
*
* @param deployment - 部署配置提供的路径。
* @param stored - 用户在设置页追加的路径；缺失时只用部署值。
* @returns 去重后的绝对路径。
*/
function mergePaths(deployment, stored) {
	const unique = [];
	const seen = /* @__PURE__ */ new Set();
	for (const path of [...deployment, ...stored ?? []]) {
		const resolved = resolve(path);
		if (seen.has(resolved)) continue;
		seen.add(resolved);
		unique.push(resolved);
	}
	return unique;
}
// src/runtime/fork-lineage.ts
/** Cordis 可追踪代理上指向原服务实例的符号。 */
const ORIGINAL$1 = Symbol.for("cordis.original");
/** 未消费的 fork 来源保留时间；会话创建失败时条目靠这个过期清理。 */
const FORK_SOURCE_TTL_MS = 3e5;
/**
* 已 fork、尚未接管的子会话 → 父会话。
*
* DSH 普通 fork 的子会话在 `agent/created` 时没有 header 来源；本表保存
* `sessionData.create` 传入的 `parentSource`，接管时一次性消费。
*/
var ForkSourceTracker = class {
	entries = /* @__PURE__ */ new Map();
	ttlMs;
	constructor(ttlMs = FORK_SOURCE_TTL_MS) {
		this.ttlMs = ttlMs;
	}
	/** 记录一个子会话的父会话。 */
	remember(childId, parentSessionId, now = Date.now()) {
		this.prune(now);
		if (childId === "" || parentSessionId === "" || childId === parentSessionId) return;
		this.entries.set(childId, {
			parentSessionId,
			at: now
		});
	}
	/** 取出并删除一个子会话的父会话；过期条目按未记录处理。 */
	take(childId, now = Date.now()) {
		this.prune(now);
		const entry = this.entries.get(childId);
		if (entry === void 0) return void 0;
		this.entries.delete(childId);
		return entry.parentSessionId;
	}
	/** 丢弃一个子会话的来源（header 已直接给出来源时清理捕获记录）。 */
	forget(childId) {
		this.entries.delete(childId);
	}
	prune(now) {
		const deadline = now - this.ttlMs;
		for (const [childId, entry] of this.entries) if (entry.at < deadline) this.entries.delete(childId);
	}
};
function asRecord(value) {
	return value !== null && typeof value === "object" ? value : void 0;
}
/**
* 从 `sessionData.create` 的参数中读取 fork 来源。
*
* 兼容 `create(header, options)` 与 `create(id, meta, options)` 两种重载；只有真正的
* fork 创建会带 `options.parentSource`。
*/
function forkSourceOfCreateArgs(args) {
	const [headerOrId, second, third] = args;
	let childId;
	let options;
	if (typeof headerOrId === "string") {
		childId = headerOrId;
		options = asRecord(third);
	} else {
		const header = asRecord(headerOrId);
		childId = typeof header?.id === "string" ? header.id : void 0;
		options = asRecord(second);
	}
	const parentSessionId = asRecord(options?.parentSource)?.sessionId;
	if (childId === void 0 || typeof parentSessionId !== "string" || parentSessionId === "" || parentSessionId === childId) return;
	return {
		childId,
		parentSessionId
	};
}
/** 取包装目标：`ctx.sessionData` 可能是 Cordis 的可追踪代理。 */
function rawServiceOf(service) {
	const record = asRecord(service);
	if (record === void 0) return void 0;
	const original = Reflect.get(record, ORIGINAL$1);
	if (original !== null && (typeof original === "object" || typeof original === "function")) return original;
	return record;
}
/** 创建完成后的子会话 id；正常情况下与 create 参数里的 id 一致。 */
function createdSessionId(created, fallback) {
	const header = asRecord(asRecord(created)?.header);
	return typeof header?.id === "string" ? header.id : fallback;
}
/**
* 包装一个运行中的 `sessionData` 服务，记录 fork 创建来源。
*
* 直接修改服务实例而不是导入的类：profile 里可能解析到另一份
* `@deepseek-ai/dsh-session-data` 副本，改原型不会影响宿主正在用的实例。
*
* @param service - 运行中的 `sessionData` 服务（或其 Cordis 代理）。
* @param tracker - 来源记录表。
* @returns 撤销包装的清理函数；服务没有可包装的 `create` 时返回空清理。
*/
function wrapSessionDataCreate(service, tracker) {
	const raw = rawServiceOf(service);
	if (raw === void 0) return () => {};
	const original = raw.create;
	if (typeof original !== "function") return () => {};
	const previous = Object.getOwnPropertyDescriptor(raw, "create");
	const wrapper = function(...args) {
		const fork = forkSourceOfCreateArgs(args);
		const result = Reflect.apply(original, this, args);
		if (fork === void 0) return result;
		if (typeof (result !== null && (typeof result === "object" || typeof result === "function") ? result.then : void 0) === "function") return Promise.resolve(result).then((created) => {
			tracker.remember(createdSessionId(created, fork.childId), fork.parentSessionId);
			return created;
		});
		tracker.remember(createdSessionId(result, fork.childId), fork.parentSessionId);
		return result;
	};
	Object.defineProperty(raw, "create", {
		value: wrapper,
		configurable: true,
		writable: true
	});
	let disposed = false;
	return () => {
		if (disposed) return;
		disposed = true;
		if (Object.getOwnPropertyDescriptor(raw, "create")?.value !== wrapper) return;
		if (previous === void 0) Reflect.deleteProperty(raw, "create");
		else Object.defineProperty(raw, "create", previous);
	};
}
/**
* 在 `sessionData` 服务可用时安装来源捕获，并随插件/服务生命周期回收。
*
* `sessionData` 不是本插件的必需依赖（非持久化组合可能没有它），因此不写进
* `inject`，而是用 `ctx.inject` 可选监听。
*
* @param ctx - 插件上下文。
* @param tracker - 来源记录表。
*/
function installForkSourceCapture(ctx, tracker) {
	ctx.inject(["sessionData"], (sctx) => {
		sctx.effect(() => wrapSessionDataCreate(sctx.get("sessionData"), tracker), "prompt-scope: fork source capture");
	});
}
/**
* 判断插件数据目录是否位于当前 DSH_HOME 内。
*
* `storageDir` 可以自定义到任意绝对路径；一旦它落在 DSH_HOME 之外，就无法确认
* 这份数据只被当前 Home 使用（用户可能在多个 Home 间共用同一个数据目录）。
* 此时孤儿判定会误伤另一个 Home 的会话，因此调用方应降级为「无法确认」。
*
* @param home - 当前 `$DSH_HOME`（绝对路径）。
* @param dataDir - 插件数据目录（绝对路径）。
* @returns 数据目录是否位于 Home 内。
*/
function dataDirBelongsToHome(home, dataDir) {
	const rel = relative(resolve(home), resolve(dataDir));
	return rel === "" || !rel.startsWith("..") && !isAbsolute(rel);
}
/** 把可读错误压成日志文本。 */
function errorText(error) {
	return error instanceof Error ? error.message : String(error);
}
/** 收集存活 Agent id；服务缺失或读取失败时返回空集，不阻断其他来源。 */
function liveAgentIds(ctx, warn) {
	const ids = /* @__PURE__ */ new Set();
	try {
		const agents = ctx.get("agents");
		for (const agent of agents?.list?.() ?? []) {
			const id = agent.id;
			if (typeof id === "string" && id !== "") ids.add(id);
			else if (typeof id === "number") ids.add(String(id));
		}
	} catch (error) {
		warn?.(`[prompt-scope] 读取存活会话失败：${errorText(error)}`);
	}
	return ids;
}
/**
* 扫描 DSH 会话存档目录，返回全部会话 id。
*
* 目录布局：`sessions/<工作目录编码>/<sessionId>/`。只认目录——会话目录里可能有
* `session.lock` 等文件；目录名就是会话 id（普通会话 `session-<uuid>`，子 agent 为裸 uuid）。
*
* @param homeDir - `$DSH_HOME`。
* @returns 会话 id 集合；存档根不可读时返回 `undefined`（未知，不能据此判孤儿）。
*/
function collectArchiveSessionIds(homeDir) {
	const root = join(homeDir, "sessions");
	let projects;
	try {
		projects = readdirSync(root);
	} catch {
		return;
	}
	const ids = /* @__PURE__ */ new Set();
	for (const project of projects) {
		let entries;
		try {
			entries = readdirSync(join(root, project), { withFileTypes: true });
		} catch {
			continue;
		}
		for (const entry of entries) if (entry.isDirectory()) ids.add(entry.name);
	}
	return ids;
}
/**
* 解析当前仍存在的会话集合。
*
* @param deps - 宿主上下文、DSH 用户目录与日志钩子。
* @returns `known:false` 表示无法确认，调用方不得标记孤儿。
*/
async function resolveSessionPresence(deps) {
	const ids = liveAgentIds(deps.ctx, deps.warn);
	if (deps.dataDir !== void 0 && !dataDirBelongsToHome(deps.home, deps.dataDir)) {
		deps.warn?.(`[prompt-scope] 数据目录 ${deps.dataDir} 不在 DSH_HOME ${deps.home} 内，无法确认会话层归属；跳过孤儿判定`);
		return {
			known: false,
			ids
		};
	}
	const query = deps.ctx.get("sessionQuery");
	if (typeof query?.listSessions === "function") try {
		const records = await query.listSessions(deps.signal);
		let complete = true;
		for (const record of records) {
			const id = record?.header?.id;
			if (typeof id === "string" && id !== "") ids.add(id);
			else complete = false;
		}
		if (complete) return {
			known: true,
			ids
		};
		deps.warn?.("[prompt-scope] 会话清单含无法识别的记录，回退到存档目录对账");
	} catch (error) {
		deps.warn?.(`[prompt-scope] 读取会话清单失败，回退到存档目录对账：${errorText(error)}`);
	}
	const archived = collectArchiveSessionIds(deps.home);
	if (archived === void 0) return {
		known: false,
		ids
	};
	for (const id of archived) ids.add(id);
	return {
		known: true,
		ids
	};
}
/**
* 给找不到对应会话的会话层打上运行时标记。
*
* @param layers - 存储层返回的全部作用域层（不修改原数组元素）。
* @param presence - 对账结果；`known:false` 时原样返回。
* @returns 标记后的层列表与孤儿 id 列表（供概览计数）。
*/
function markOrphanSessionLayers(layers, presence) {
	if (!presence.known) return {
		layers: [...layers],
		orphaned: []
	};
	const orphaned = [];
	return {
		layers: layers.map((layer) => {
			if (layer.scope !== "session" || presence.ids.has(layer.key)) return layer;
			orphaned.push(layer.key);
			return {
				...layer,
				orphaned: true
			};
		}),
		orphaned
	};
}
// src/runtime/tool-view.ts
/**
* 读取一个 scope 的工具视图。
*
* @param tools - 宿主 `ctx.tools`。
* @param scope - 查看范围；缺省读未限定视图。
* @returns 工具定义与是否 PTC 根。
* @throws 宿主在读取条目或绑定时抛出的错误（原样上抛，由调用方决定降级）。
*/
function toolViewOf(tools, scope) {
	const entries = tools.getAll(scope);
	const root = tools.selectRoot?.(scope);
	if (typeof root?.bindings !== "function") return {
		definitions: entries,
		ptc: false
	};
	return {
		definitions: [...root.bindings(scope), ...entries],
		ptc: true
	};
}
/**
* 合并多个 scope 的视图：靠前的 scope 优先，按名字去重。
*
* @param views - 按优先级排列的视图。
* @returns 名字唯一的工具定义。
*/
function unionToolViews(views) {
	const byName = /* @__PURE__ */ new Map();
	for (const view of views) for (const definition of view.definitions) if (!byName.has(definition.name)) byName.set(definition.name, definition);
	return [...byName.values()];
}
// src/runtime/session-runtime.ts
/**
* 会话运行时：为每个活跃 Agent 建立 agent 作用域的提示词/技能/MCP 覆盖。
*
* 机制：
*   - `createScope(pluginCtx, agent)` 以 agent 为 key mint 一个作用域上下文，
*     注册内容只对该会话可见，dispose 时全部回收；
*   - `systemPrompt.section()` 注入本插件的提示词段；
*   - `skills.registerProvider()` 返回「被禁用技能的同名 mask 候选」，
*     使技能目录、`skill` 工具与 `/` 菜单同时过滤；
*   - `system-prompt/assemble` waterfall 过滤 MCP instructions 段与工具 schema；
*   - `tools.guard()` 兜底拒绝被禁用 MCP 工具的调用。
*
* @module dsh-prompt-scope/runtime/session-runtime
*/
/** 插件注入的提示词段名。 */
const PROFILE_SECTION = "prompt-scope:profile";
/** 指令文件候选名；与宿主 `agent-instructions` 的默认一致。 */
const INSTRUCTION_FILE_NAMES = ["AGENTS.md", "CLAUDE.md"];
/** 技能 mask provider 名。 */
const SKILL_MASK_PROVIDER = "prompt-scope:skills";
/** MCP 工具 public 名前缀。 */
const MCP_TOOL_PREFIX = "mcp__";
/** MCP instructions 段名前缀。 */
const MCP_SECTION_PREFIX = "mcp:";
/** on-demand server 的工具目录段后缀（`mcp:<server>:tools`）。 */
const MCP_TOOLS_SECTION_SUFFIX = ":tools";
/**
* 从一个 MCP 段名解析出 server 名。
*
* `mcp-client` 会为同一 server 贡献 `mcp:<server>` 与 `mcp:<server>:tools` 两种段，
* 二者必须映射到同一个 server；直接截前缀会把 `github:tools` 当成 server 名。
*
* @param sectionName - 段名。
* @returns server 名；不是 MCP 段或无法解析时返回 undefined。
*/
function mcpSectionServer(sectionName) {
	if (!sectionName.startsWith(MCP_SECTION_PREFIX)) return void 0;
	let rest = sectionName.slice(4);
	if (rest.endsWith(MCP_TOOLS_SECTION_SUFFIX)) rest = rest.slice(0, -6);
	return rest === "" ? void 0 : rest;
}
/** 等待中的会话前选择文件后缀。 */
const PENDING_SUFFIX = ".json";
/**
* 从一个指令文本块里移除指定文件的段落。
*
* 宿主的 baseline 是**单个 text block**，多个文件依次以
* `Instructions from: <displayPath>\n\n<content>` 拼接。删除一段即从该前缀行起，
* 切到下一个同前缀行为止（或到结尾）。
*
* 边界：若某个文件正文里恰好出现同名前缀，会被误判为段界。调用方先用
* `source.changes[].path` 限制了只切确知存在的文件，这里不再重复防御。
*
* @param text - 原始文本块。
* @param disabled - 要移除的 displayPath 集合。
* @returns 移除后的文本；无命中时原样返回。
*/
function stripInstructionSections(text, disabled) {
	if (disabled.size === 0) return text;
	const lines = text.split("\n");
	const kept = [];
	let skipping = false;
	let removed = false;
	for (const line of lines) {
		if (line.startsWith("Instructions from: ")) {
			const path = line.slice(19).trim();
			skipping = disabled.has(path);
			if (skipping) {
				removed = true;
				continue;
			}
		}
		if (!skipping) kept.push(line);
	}
	return removed ? kept.join("\n") : text;
}
/**
* 解析真实路径（跟随符号链接）；解析失败时退回原路径。
*
* 指令文件去重要用它：`~/.dsh/AGENTS.md` 可能是指向 `~/.agents/AGENTS.md` 的软链，
* 两者路径不同但其实是同一份文件。
*/
function realpathOf$1(path) {
	try {
		return realpathSync(path);
	} catch {
		return path;
	}
}
/** 去重判定输入：被禁用或读不到正文的文件不参与「谁赢」。 */
function toDedupeInputs(entries) {
	return entries.map((entry) => ({
		displayPath: entry.displayPath,
		realPath: entry.realPath,
		enabled: entry.enabled && entry.content !== void 0,
		...entry.content === void 0 ? {} : { content: entry.content }
	}));
}
/**
* 真正要单独下发的候选：有正文，且不是合并组里被代表的那一份。
*
* 首领的 `group` 等于自己，判重要走 `isDuplicateInstruction`，不能只看 `group` 是否存在。
*/
function sendableEntries(entries, marks) {
	const sendable = [];
	entries.forEach((entry, index) => {
		if (entry.content === void 0) return;
		if (isDuplicateInstruction(marks[index], entry.displayPath)) return;
		sendable.push({
			...entry,
			content: entry.content
		});
	});
	return sendable;
}
/** 全集工具定义的缓存时长。 */
const ALL_TOOLS_TTL_MS = 3e4;
/** 取运行时的 `Symbol.asyncDispose`（编译目标 lib 未声明该符号时仍可访问）。 */
function asyncDisposeSymbol() {
	return Symbol.asyncDispose;
}
/** 释放一次预设 scope 租约；租约没有可调用的 disposer 时静默跳过。 */
async function releasePresetScope(lease) {
	const symbol = asyncDisposeSymbol();
	if (symbol === void 0) return;
	const dispose = lease[symbol];
	if (typeof dispose !== "function") return;
	await dispose.call(lease);
}
/** 深拷贝各名单，切断与来源对象的共享引用。 */
function cloneSelection(source) {
	return {
		skills: {
			mode: source.skills.mode ?? (source.skills.enabled.length > 0 ? "only" : "all"),
			enabled: [...source.skills.enabled],
			disabled: [...source.skills.disabled]
		},
		mcp: {
			mode: source.mcp.mode,
			servers: [...source.mcp.servers],
			disabled: [...source.mcp.disabled],
			disabledTools: { ...source.mcp.disabledTools },
			...source.mcp.knownTools !== void 0 ? { knownTools: { ...source.mcp.knownTools } } : {}
		},
		pluginTools: {
			mode: source.pluginTools.mode,
			groups: [...source.pluginTools.groups],
			disabled: [...source.pluginTools.disabled],
			disabledTools: { ...source.pluginTools.disabledTools }
		},
		agentsMd: { disabled: [...source.agentsMd.disabled] }
	};
}
/** 生效配置 → 快照：丢掉 `sources`，其余字段深拷贝。 */
function snapshotOf(config) {
	return {
		promptId: config.promptId,
		promptAppend: config.promptAppend,
		...cloneSelection(config)
	};
}
/**
* 保存会话配置时保留项目 MCP 状态。
*
* 会话面板只在项目 MCP 开关有改动时提交 `projectMcp`；只改技能/方案等其它字段的保存
* 不带它，直接替换 overrides 会把连接覆盖或显式方案的合并状态清掉。
*
* 切换能力方案时**不丢弃**：启动/连接是运行时状态，与方案选择无关，只是两种模式的
* 表达不同（见 {@link normalizeProjectMcpForMode}）。丢弃会让「先连接、后保存方案」
* 静默失效——保存后显式方案读到空启动名单，用户必须再点一次开关、再保存一次才生效。
*/
function preserveProjectMcp(existing, planId, overrides) {
	const next = { ...overrides };
	const state = next.projectMcp ?? existing?.overrides.projectMcp;
	if (state === void 0) return next;
	next.projectMcp = normalizeProjectMcpForMode(state, planId);
	return next;
}
/**
* 把项目 MCP 状态换成目标方案模式的表达。
*
* - 显式方案：一个「启动并连接」开关，已连接的必然已启动，因此 `started` 取并集；
* - 继承方案：启动由工作区层决定，会话层只保存本会话的连接覆盖。
*
* `root` / `fileHash` 原样保留：文件变了由运行时判 stale，不在这里假装失效。
*/
function normalizeProjectMcpForMode(state, planId) {
	if (planId === null) return {
		...state,
		started: []
	};
	const connected = [...state.connected];
	return {
		...state,
		started: [.../* @__PURE__ */ new Set([...state.started, ...connected])],
		connected
	};
}
/**
* 快照 → 生效配置。
*
* `sources` 按「该会话已物化」补齐：装配不再合并上层，因此 workspace/global 恒为 false。
*/
function snapshotToEffective(layer) {
	const snapshot = layer.snapshot;
	return {
		promptId: snapshot.promptId,
		promptAppend: snapshot.promptAppend,
		...cloneSelection(snapshot),
		sources: {
			planId: layer.planId,
			sessionLayer: true,
			workspaceLayer: false,
			globalLayer: false
		}
	};
}
/**
* 空配置快照：代表「全部技能与 MCP 启用、不追加提示词、不绑定方案」。
*
* 由 {@link snapshotOf} 从空配置派生，而不是手写字面量——手写会与字段定义各维护一份。
*/
const EMPTY_SNAPSHOT = snapshotOf({
	promptId: null,
	promptAppend: "",
	skills: {
		mode: "all",
		enabled: [],
		disabled: []
	},
	mcp: {
		mode: "all",
		servers: [],
		disabled: [],
		disabledTools: {}
	},
	pluginTools: {
		mode: "all",
		groups: [],
		disabled: [],
		disabledTools: {}
	},
	agentsMd: { disabled: [] },
	sources: {
		planId: null,
		sessionLayer: true,
		workspaceLayer: false,
		globalLayer: false
	}
});
/**
* 会话运行时。
*/
var SessionRuntime = class SessionRuntime {
	deps;
	forkSources;
	/** 项目 `.mcp.json` 的会话级发现与挂载。 */
	projectMcp;
	bindings = /* @__PURE__ */ new Map();
	pending = /* @__PURE__ */ new Map();
	/** 保存前预览的临时配置栈：仅装配期间存在，不写存储；支持同一会话并发预览。 */
	effectiveOverrides = /* @__PURE__ */ new Map();
	/**
	* 在途的作用域回收：`detach` 不阻塞事件派发，但必须留下句柄，
	* 否则插件卸载时无法确认这些注册已经释放。
	*/
	recycling = /* @__PURE__ */ new Set();
	started = false;
	/** 会话清单对账缓存；`overview` 与清理共用，避免每次刷新都扫盘。 */
	presenceCache;
	/**
	* 全局排除的插件工具组缓存。
	*
	* 该名单在每次工具调用前都会被 `deniedToolReason` 读取，不能每次都读磁盘；
	* 保存设置时经 `refreshAllSkillCatalogs()` 失效。
	*/
	pluginToolSourceCache;
	/** 全集工具定义的短缓存：枚举会挂载预设子树，不必每次打开页面都重扫。 */
	allToolsCache;
	/**
	* 读不到会话历史时的兜底标记：这种宿主上只能保证「每个会话注入一次」，
	* 否则每个 pre-step 都会重复下发同一条指令消息。
	*/
	injectedWithoutHistory = /* @__PURE__ */ new WeakSet();
	constructor(deps) {
		this.deps = deps;
		this.forkSources = deps.forkSources ?? new ForkSourceTracker();
		this.projectMcp = new ProjectMcpRuntime({
			ctx: deps.ctx,
			store: deps.store,
			logger: deps.logger,
			cwdOf: (agent) => this.cwdOf(agent),
			toolDefinitions: (agent) => this.mcpToolDefinitions(agent)
		});
	}
	/** 开始监听 Agent 生命周期；随插件卸载自动撤销。 */
	start() {
		if (this.started) return;
		this.started = true;
		const ctx = this.deps.ctx;
		this.migrateLegacyPromptBindings();
		this.migrateSessionLayers();
		ctx.on("agent/created", ({ agent }) => {
			this.attach(agent);
		});
		ctx.on("agent/disposed", ({ agent }) => {
			this.detach(agent);
		});
		ctx.on("tools/change", () => {
			for (const binding of this.bindings.values()) if (binding.ready) binding.refresh();
		});
		for (const agent of this.liveAgents()) this.attach(agent, false);
	}
	/**
	* 启动时把能力方案里旧的人设档案绑定下放到作用域层。
	*
	* 旧版能力方案带 `promptId`，各层通过 `planId` 间接使用它；现在人设档案直接绑定在
	* 作用域层（`ScopeLayer.promptId`，null＝不指定、跟随更宽层）。迁移规则：
	* - 层已有 `promptId` 字段（含 null）→ 已迁移，跳过；
	* - 旧层 `overrides.promptId` 有值 → 以它为层值，并从 overrides 中移除；
	* - 否则该层显式绑定方案 → 用方案的旧 `promptId`（方案缺失按 null）；
	* - 否则 → null（不指定，继续继承更宽层）。
	*
	* 保持原生效效果：显式绑定方案的层在旧语义下取该方案的人设档案（或显式覆盖），
	* 未绑定方案的层在旧语义下继续继承。写回时保留原 `updatedAt`，幂等且失败只记日志。
	*/
	migrateLegacyPromptBindings() {
		let layers;
		try {
			layers = this.deps.store.listLayers();
		} catch (error) {
			this.deps.logger.warn(`[prompt-scope] 读取作用域层失败，跳过人设档案迁移：${errorMessage$1(error)}`);
			return;
		}
		let migrated = 0;
		for (const layer of layers) {
			if (layer.promptId !== void 0) continue;
			const legacyOverride = layer.overrides.promptId;
			let promptId = null;
			if (typeof legacyOverride === "string" || legacyOverride === null) promptId = legacyOverride;
			else if (layer.planId !== null) try {
				promptId = this.deps.store.getPlan(layer.planId)?.promptId ?? null;
			} catch {
				promptId = null;
			}
			const overrides = { ...layer.overrides };
			delete overrides.promptId;
			try {
				this.deps.store.setLayer({
					scope: layer.scope,
					key: layer.key,
					planId: layer.planId,
					promptId,
					...layer.cwd !== void 0 ? { cwd: layer.cwd } : {},
					overrides,
					...layer.snapshot !== void 0 ? { snapshot: layer.snapshot } : {},
					...layer.derived !== void 0 ? { derived: layer.derived } : {},
					...layer.frozenAt !== void 0 ? { frozenAt: layer.frozenAt } : {}
				}, {
					allowMissingPlan: true,
					preserveUpdatedAt: true
				});
				migrated += 1;
			} catch (error) {
				this.deps.logger.warn(`[prompt-scope] 迁移作用域层 ${layer.scope}/${layer.key} 的人设档案失败：${errorMessage$1(error)}`);
			}
		}
		if (migrated > 0) this.deps.logger.warn(`[prompt-scope] 人设档案迁移完成：${String(migrated)} 个作用域层已改为直接绑定人设档案`);
	}
	/**
	* 启动时把历史会话层物化为快照。
	*
	* 旧版会话层只记 `planId` + `overrides`，是「活引用」：上层一变它就跟着变。
	* 新版要求会话配置定型，因此启动时一次性展开成完整快照。
	*
	* 幂等：已有 `snapshot` 或已冻结的层跳过。失败只记日志，不阻断插件加载——
	* 一个损坏的会话层不应该让整个插件起不来。
	*/
	migrateSessionLayers() {
		let layers;
		try {
			layers = this.deps.store.listLayers();
		} catch (error) {
			this.deps.logger.warn(`[prompt-scope] 读取作用域层失败，跳过会话层迁移：${errorMessage$1(error)}`);
			return;
		}
		const index = this.sessionArchiveIndex();
		let snapshotted = 0;
		let frozen = 0;
		for (const layer of layers) {
			if (layer.scope !== "session") continue;
			const needsSnapshot = layer.snapshot === void 0;
			const needsFreeze = layer.frozenAt === void 0 && index.answered(layer.key);
			if (!needsSnapshot && !needsFreeze) continue;
			const config = needsSnapshot ? this.mergedForLayer(layer) : void 0;
			try {
				this.deps.store.setLayer({
					scope: "session",
					key: layer.key,
					planId: layer.planId,
					promptId: layer.promptId ?? null,
					...layer.cwd !== void 0 ? { cwd: layer.cwd } : {},
					overrides: layer.overrides,
					...needsSnapshot ? { snapshot: config === void 0 ? EMPTY_SNAPSHOT : snapshotOf(config) } : layer.snapshot !== void 0 ? { snapshot: layer.snapshot } : {},
					derived: layer.planId !== null && Object.keys(layer.overrides).length > 0,
					...needsFreeze ? { frozenAt: nowIso() } : {}
				}, {
					allowMissingPlan: true,
					preserveUpdatedAt: true
				});
				if (needsSnapshot) snapshotted += 1;
				if (needsFreeze) frozen += 1;
			} catch (error) {
				this.deps.logger.warn(`[prompt-scope] 迁移会话层 ${layer.key} 失败：${errorMessage$1(error)}`);
			}
		}
		if (snapshotted > 0 || frozen > 0) this.deps.logger.warn(`[prompt-scope] 历史会话层迁移完成：物化快照 ${String(snapshotted)} 个、补齐冻结 ${String(frozen)} 个`);
	}
	/**
	* 建立「会话 id → 是否有用户消息」的索引。
	*
	* DSH 把每个会话的日志存成 `sessions/<工作目录编码>/<sessionId>/session.v4.jsonl.zstd`。
	* 存量会话不在内存里，`SessionStore.get()` 拿不到，只能读存档。
	*
	* 失败一律按「无用户消息」处理：宁可让一个未使用的会话保持可编辑，
	* 也不要把用户还没开始用的会话误锁。
	*/
	sessionArchiveIndex() {
		const roots = [];
		try {
			roots.push(join(this.deps.dataDir, "..", "sessions"));
		} catch {}
		const answered = /* @__PURE__ */ new Set();
		for (const root of roots) {
			let dirs;
			try {
				if (!existsSync(root)) continue;
				dirs = readdirSync(root);
			} catch (error) {
				this.deps.logger.warn(`[prompt-scope] 读取会话存档目录失败：${errorMessage$1(error)}`);
				continue;
			}
			for (const dir of dirs) {
				const parent = join(root, dir);
				let sessions;
				try {
					sessions = readdirSync(parent);
				} catch {
					continue;
				}
				for (const sessionId of sessions) {
					if (answered.has(sessionId)) continue;
					if (this.archiveHasUserMessage(join(parent, sessionId))) answered.add(sessionId);
				}
			}
		}
		return { answered: (sessionId) => answered.has(sessionId) };
	}
	/**
	* 判断单个会话存档里是否有用户消息。
	*
	* 存档是 zstd 压缩的 JSONL；Node 内置 zstd，无需额外依赖。
	* 损坏或不可读时返回 false，由调用方按「未开始」处理。
	*/
	archiveHasUserMessage(sessionDir) {
		const file = join(sessionDir, "session.v4.jsonl.zstd");
		if (!existsSync(file)) return false;
		try {
			const raw = zstdDecompressSync(readFileSync(file)).toString("utf8");
			for (const line of raw.split("\n")) {
				if (line === "" || !line.includes("user/message")) continue;
				try {
					if (JSON.parse(line).type === "user/message") return true;
				} catch {}
			}
			return false;
		} catch (error) {
			this.deps.logger.warn(`[prompt-scope] 读取会话存档 ${sessionDir} 失败：${errorMessage$1(error)}`);
			return false;
		}
	}
	/**
	* 合并出生效值，不读已有快照。
	*
	* 建档、重算快照与启动迁移都只要「若取这组层，结果是什么」，与「当前已生效什么」无关，
	* 因此共用这一条路径；`effectiveWith` 不在此列——它要优先读快照。
	*
	* @param session - 会话层；`undefined` 表示按「没有会话层」合并。
	* @param cwd - 会话目录，决定工作区层。
	* @param label - 日志里标识这次合并的对象。
	*/
	mergeLayers(session, cwd, label) {
		try {
			return mergeEffective({
				global: this.readLayer("global", "global"),
				workspace: cwd === void 0 ? void 0 : this.readLayer("workspace", workspaceKey(cwd)),
				session,
				getPlan: (id) => this.deps.store.getPlan(id)
			});
		} catch (error) {
			this.deps.logger.warn(`[prompt-scope] 合并 ${label} 配置失败：${errorMessage$1(error)}`);
			return;
		}
	}
	/** 按一条会话层自身配置合并出生效值（迁移用）。 */
	mergedForLayer(layer) {
		return this.mergeLayers(layer, layer.cwd, `历史会话层 ${layer.key}`);
	}
	/**
	* 为未运行的会话写入带快照的会话层。
	*
	* 走这里而不是让调用方直接 `store.setLayer`，是为了守住「会话层必带快照」：
	* 层一旦落盘，装配就只读快照，没有快照的会话层会被当成「待物化」，
	* 下次补绑时按当时的上层配置补齐——那可能已经不是用户保存时的值了。
	*
	* @param sessionId - 目标会话。
	* @param planId - 能力方案绑定。
	* @param promptId - 人设档案绑定；null＝不指定、跟随上层。
	* @param overrides - 逐字段覆盖。
	* @param cwd - 会话目录；参与工作区层查找。
	* @returns 写入的会话层。
	*/
	setSessionLayerOffline(sessionId, planId, promptId, overrides, cwd) {
		const existing = this.readLayer("session", sessionId);
		const nextOverrides = preserveProjectMcp(existing, planId, overrides);
		const draft = {
			scope: "session",
			key: sessionId,
			planId,
			promptId,
			...cwd !== void 0 ? { cwd } : existing?.cwd !== void 0 ? { cwd: existing.cwd } : {},
			overrides: nextOverrides,
			updatedAt: existing?.updatedAt ?? nowIso()
		};
		const config = this.mergedForLayer(draft);
		return this.deps.store.setLayer({
			scope: "session",
			key: sessionId,
			planId,
			promptId,
			...draft.cwd !== void 0 ? { cwd: draft.cwd } : {},
			overrides: nextOverrides,
			...config !== void 0 ? { snapshot: snapshotOf(config) } : {},
			derived: planId !== null && Object.keys(overrides).length > 0
		});
	}
	/** 会话配置变化后刷新该会话的派生注册；未接管时无事可做（配置等接管时生效）。 */
	refreshSession(sessionId) {
		for (const binding of this.bindings.values()) {
			if (!binding.ready || String(binding.agent.id) !== sessionId) continue;
			binding.refresh();
			this.syncProjectMcp(binding.agent);
			return;
		}
	}
	/**
	* 让已挂载的项目 MCP 跟随工作区/会话层状态。
	*
	* 冻结会话不在此列：它的启动与连接状态在冻结时已写回会话层，接管时按那份状态恢复。
	*/
	syncProjectMcp(agent) {
		this.projectMcp.sync(agent);
	}
	/**
	* 带 Agent 的 server 判定：已挂载的项目 server 恒可用，宿主 MCP 看能力方案名单。
	*
	* 项目 server 的启动/连接在挂载前已由 {@link ProjectMcpRuntime} 裁决；能走到这里的
	* 项目工具都是已挂载的，不能再被能力方案的 `mcp` 名单二次过滤。
	*/
	isServerEnabledForAgent(agent, config, server) {
		if (this.projectMcp.isProjectServer(agent, server)) return true;
		return isMcpServerEnabled(config.mcp, server);
	}
	/**
	* 带 Agent 的工具判定：项目 server 的工具按项目级名单，其余沿用现有规则。
	*/
	isToolEnabledForAgent(agent, config, publicName, disabledPluginToolSources = []) {
		const parsed = SessionRuntime.parseMcpToolName(publicName);
		if (parsed !== void 0) {
			if (this.projectMcp.isProjectServer(agent, parsed.server)) return true;
			return isMcpToolEnabled(config.mcp, parsed.server, parsed.raw);
		}
		const group = pluginToolGroupOf(publicName);
		if (group === void 0) return true;
		if (disabledPluginToolSources.includes(group)) return false;
		return isPluginToolEnabled(config.pluginTools, group, publicName);
	}
	/**
	* 让浏览器端丢弃该会话缓存的技能目录。
	*
	* `/` 技能菜单按会话缓存 `skills/list`，Host 侧失效不会自动通知浏览器。
	* 保存或恢复会话能力后调用；见 {@link invalidateClientSkillCatalog}。
	*/
	notifyClientSkillCatalog(sessionId, planId) {
		invalidateClientSkillCatalog(this.deps.ctx, sessionId, planId, this.deps.logger);
	}
	/**
	* 当前生效的技能来源：部署配置 + 用户设置。
	*
	* 每次读取 `settings.json`，保存后无需等待缓存过期；文件损坏时 store 返回 null，
	* 自动回退部署配置。
	*/
	skillSources() {
		let stored = null;
		try {
			stored = this.deps.store.getSkillSettings();
		} catch (error) {
			this.deps.logger.warn(`[prompt-scope] 读取技能来源设置失败：${errorMessage$1(error)}`);
		}
		return mergeSkillSources(this.deps.config, stored);
	}
	/**
	* 全局排除的插件工具组（`settings.json` 的 `disabledPluginToolSources`）。
	*
	* 与 {@link skillSources} 不同：这个名单在工具调用的热路径上被读取，必须缓存。
	* 设置保存后 `refreshAllSkillCatalogs()` 会让缓存失效。
	*/
	disabledPluginToolSources() {
		if (this.pluginToolSourceCache !== void 0) return this.pluginToolSourceCache;
		let sources = [];
		try {
			sources = [...this.deps.store.getSkillSettings()?.disabledPluginToolSources ?? []];
		} catch (error) {
			this.deps.logger.warn(`[prompt-scope] 读取插件工具排除名单失败：${errorMessage$1(error)}`);
		}
		this.pluginToolSourceCache = sources;
		return sources;
	}
	/**
	* 配置变化后刷新全部派生注册。
	*
	* 用于技能来源设置变化，以及能力方案 / 作用域层 / 人设档案的写入：这些都会改变
	* 运行中会话的生效配置（未冻结会话实时合并），必须重算段注册、技能 mask 与 MCP restrict。
	* 同时清 OpenAI 扫描缓存，并通知浏览器端丢弃 `/` 菜单缓存。
	*/
	refreshAllSkillCatalogs() {
		resetSkillCache();
		this.pluginToolSourceCache = void 0;
		for (const binding of this.bindings.values()) {
			if (!binding.ready) continue;
			binding.refresh();
			const agent = binding.agent;
			this.syncProjectMcp(agent);
			this.notifyClientSkillCatalog(String(agent.id), this.effective(agent).config.sources.planId);
		}
	}
	/**
	* 停止并回收全部绑定。
	*
	* 单条回收失败不能阻断其余：否则剩余作用域与注册会在进程内残留。
	* 无论成败都要清空索引，并等待 `detach` 留下的在途回收结束。
	*/
	async dispose() {
		const agents = [...this.bindings.keys()];
		const scopes = [...this.bindings.values()].map((binding) => binding.scope);
		this.bindings.clear();
		this.effectiveOverrides.clear();
		const results = await Promise.allSettled([
			...agents.map((agent) => this.projectMcp.disposeAgent(agent)),
			...scopes.map(async (scope) => scope.dispose()),
			...this.recycling
		]);
		for (const result of results) if (result.status === "rejected") this.deps.logger.warn(`[prompt-scope] 插件卸载时回收会话作用域失败：${errorMessage$1(result.reason)}`);
		this.recycling.clear();
	}
	/** 插件级上下文（服务访问入口）。 */
	context() {
		return this.deps.ctx;
	}
	/** 运行时捕获的工具归属；未安装捕获时 undefined。 */
	toolProvenance() {
		return this.deps.toolProvenance;
	}
	/** 全部存活 Agent（进程内还有运行体的会话），按注册顺序。 */
	liveAgents() {
		const registry = this.deps.ctx.get("agents");
		return registry === void 0 ? [] : registry.list();
	}
	/** 按会话 id 取存活的 Agent；不存在表示该对话已不在运行。 */
	liveAgentOf(sessionId) {
		return this.liveAgents().find((agent) => String(agent.id) === sessionId);
	}
	/**
	* 当前仍存在的会话清单。
	*
	* 会话层按 sessionId 落盘，但插件只感知 Agent 生命周期；会话被外部删除后层会留下。
	* 这里读取宿主会话清单（`sessionQuery` 优先、存档目录兜底）用于识别这些无主层。
	*
	* @param force - 跳过缓存；清理前强制重算，避免用过期清单误删。
	* @returns `known:false` 表示无法确认，调用方不得标记或清理。
	*/
	async sessionPresence(force = false) {
		const now = Date.now();
		if (!force && this.presenceCache !== void 0 && now - this.presenceCache.at < 1e4) return this.presenceCache.presence;
		const presence = await resolveSessionPresence({
			ctx: this.deps.ctx,
			home: resolveDshHome(),
			dataDir: this.deps.dataDir,
			warn: (message) => this.deps.logger.warn(message)
		});
		this.presenceCache = {
			at: now,
			presence
		};
		return presence;
	}
	/** 使会话清单缓存失效（清理后调用，下一次读取重新对账）。 */
	invalidateSessionPresence() {
		this.presenceCache = void 0;
	}
	/** 该 Agent 是否已被本插件接管（装配已成功）。 */
	isBound(agent) {
		return this.bindings.get(agent)?.ready === true;
	}
	/** 已接管的会话 id 列表。 */
	boundSessionIds() {
		return [...this.bindings.values()].filter((binding) => binding.ready).map((binding) => String(binding.agent.id));
	}
	/** 会话 cwd；拿不到运行时目录时退回会话创建目录，最后退回进程 cwd。 */
	cwdOf(agent) {
		const workingDirectory = this.deps.ctx.get("workingDirectory");
		if (workingDirectory !== void 0) try {
			return workingDirectory.get(agent.session);
		} catch {}
		return agent.session.header.cwd ?? process.cwd();
	}
	/** 合并出会话生效配置。 */
	effective(agent) {
		return this.effectiveWith(agent);
	}
	/**
	* 保存前预览：按草稿重算配置，不写会话层。
	*
	* 用原始 Agent 的字段装配（cwd、provider/模型变量都不变），但在装配期临时把
	* 「读取会话配置」指向草稿结果；水落线过滤与技能 mask 也跟着读草稿，
	* 同时重算三段定制位的注册状态（注册与否也属于「装配期读到的配置」），
	* 因此预览所见即保存后所得。调用结束（含异常）立即恢复。
	*/
	async withDraftConfig(agent, planId, promptId, overrides, run) {
		const cwd = this.cwdOf(agent);
		const saved = this.readLayer("session", String(agent.id));
		if (saved?.frozenAt !== void 0 && saved.snapshot !== void 0) return run();
		const draftPlanId = planId === void 0 ? saved?.planId ?? null : planId === "" ? null : planId;
		const draftPromptId = promptId === void 0 ? saved?.promptId ?? null : promptId;
		const draftOverrides = overrides ?? saved?.overrides ?? {};
		const sessionLayer = {
			scope: "session",
			key: String(agent.id),
			planId: draftPlanId,
			promptId: draftPromptId,
			overrides: draftOverrides,
			cwd,
			updatedAt: saved?.updatedAt ?? ""
		};
		const config = mergeEffective({
			global: this.readLayer("global", "global"),
			workspace: this.readLayer("workspace", workspaceKey(cwd)),
			session: sessionLayer,
			getPlan: (id) => {
				try {
					return this.deps.store.getPlan(id);
				} catch {
					return;
				}
			}
		});
		const preview = {
			config,
			prompt: config.promptId === null ? void 0 : this.promptById(config.promptId),
			cwd
		};
		const stack = this.effectiveOverrides.get(agent) ?? [];
		stack.push(preview);
		this.effectiveOverrides.set(agent, stack);
		const binding = this.bindings.get(agent);
		const resync = () => {
			try {
				binding?.syncSections();
			} catch (error) {
				this.deps.logger.warn(`[prompt-scope] 预览期同步提示词段失败（${String(agent.id)}）：${errorMessage$1(error)}`);
			}
		};
		resync();
		try {
			return await run();
		} finally {
			stack.pop();
			if (stack.length === 0) this.effectiveOverrides.delete(agent);
			resync();
		}
	}
	/** 合并会话生效配置；`withDraftConfig` 期间返回栈顶草稿覆盖值。 */
	effectiveWith(agent) {
		const draft = this.effectiveOverrides.get(agent)?.at(-1);
		if (draft !== void 0) return draft;
		const cwd = this.cwdOf(agent);
		const sessionLayer = this.readLayer("session", String(agent.id));
		if (sessionLayer?.frozenAt !== void 0 && sessionLayer.snapshot !== void 0) {
			const config = snapshotToEffective(sessionLayer);
			return {
				config,
				prompt: config.promptId === null ? void 0 : this.promptById(config.promptId),
				cwd
			};
		}
		const config = mergeEffective({
			global: this.readLayer("global", "global"),
			workspace: this.readLayer("workspace", workspaceKey(cwd)),
			session: sessionLayer,
			getPlan: (id) => {
				try {
					return this.deps.store.getPlan(id);
				} catch {
					return;
				}
			}
		});
		return {
			config,
			prompt: config.promptId === null ? void 0 : this.promptById(config.promptId),
			cwd
		};
	}
	/**
	* 读取一层；不存在或读取失败都返回 undefined。
	*
	* 配置是「尽量给出结果」的查询：单层读不到时退化为不参与合并，由调用方继续，
	* 而不是让整个装配失败。
	*/
	readLayer(scope, key) {
		try {
			return this.deps.store.getLayer(scope, key) ?? void 0;
		} catch (error) {
			this.deps.logger.warn(`[prompt-scope] 读取 ${scope} 层失败（${key}）：${errorMessage$1(error)}`);
			return;
		}
	}
	/**
	* 读取会话层；不存在返回 undefined。
	*/
	sessionLayerOf(agent) {
		return this.readLayer("session", String(agent.id));
	}
	/**
	* 建档：为会话写一份已物化的会话层。
	*
	* 接管成功后立即调用，即使未绑定任何能力方案也建档——空配置是合法配置，
	* 它代表「全部技能与 MCP 启用、不追加提示词」。这样每个被接管的会话都有
	* 对应文件，界面不必再用「未保存配置」这类补丁解释状态。
	*
	* @param planId - 建档时绑定的能力方案；用于溯源，不参与后续装配。
	* @param derived - 是否在方案基础上做过调整。
	* @returns 写入的会话层；失败时返回 undefined（已记日志，不影响接管）。
	*/
	materialize(agent, planId, derived) {
		const config = this.mergedFor(agent);
		if (config === void 0) return void 0;
		try {
			return this.deps.store.setLayer({
				scope: "session",
				key: String(agent.id),
				planId,
				promptId: null,
				cwd: this.cwdOf(agent),
				overrides: {},
				snapshot: snapshotOf(config),
				derived
			});
		} catch (error) {
			this.deps.logger.warn(`[prompt-scope] 为会话 ${String(agent.id)} 建档失败：${errorMessage$1(error)}`);
			return;
		}
	}
	/**
	* 重算并覆盖会话层快照。
	*
	* 任何一次配置变更都要调用：快照是「当前生效配置」的唯一权威副本，
	* 改了配置却不刷新快照，装配仍读旧值，用户的操作等于没生效。
	*
	* @param agent - 目标会话；会话层不存在时不动（建档由 {@link materialize} 负责）。
	* @param planId - 变更后的方案绑定。
	* @param derived - 是否在方案基础上做过调整。
	*/
	refreshSnapshot(agent, planId, derived) {
		const existing = this.sessionLayerOf(agent);
		if (existing === void 0) return;
		if (existing.frozenAt !== void 0) return;
		const config = this.mergedFor(agent, {
			planId,
			promptId: existing.promptId ?? null,
			overrides: existing.overrides
		});
		if (config === void 0) return;
		try {
			this.deps.store.setLayer({
				scope: "session",
				key: String(agent.id),
				planId,
				promptId: existing.promptId ?? null,
				cwd: this.cwdOf(agent),
				overrides: existing.overrides,
				snapshot: snapshotOf(config),
				derived
			}, { allowMissingPlan: true });
		} catch (error) {
			this.deps.logger.warn(`[prompt-scope] 重算会话 ${String(agent.id)} 快照失败：${errorMessage$1(error)}`);
		}
	}
	/**
	* 按给定的会话层配置合并出生效值（建档与重算快照用）。
	*
	* 与 {@link effectiveWith} 的区别：这里不接受草稿栈，也不读已有快照，
	* 只回答「若按这组会话层配置，合并结果是什么」。
	*
	* @param sessionOverride - 覆盖会话层的 `planId` / `overrides`；省略则用已保存的会话层。
	*/
	mergedFor(agent, sessionOverride) {
		const cwd = this.cwdOf(agent);
		const existing = this.sessionLayerOf(agent);
		const sessionLayer = sessionOverride === void 0 ? existing : {
			scope: "session",
			key: String(agent.id),
			planId: sessionOverride.planId,
			promptId: sessionOverride.promptId,
			cwd,
			overrides: sessionOverride.overrides,
			updatedAt: existing?.updatedAt ?? nowIso()
		};
		return this.mergeLayers(sessionLayer, cwd, `会话 ${String(agent.id)}`);
	}
	/**
	* 判断会话是否已冻结（用户在会话中发出过第一条消息）。
	*/
	isFrozen(sessionId) {
		try {
			return this.deps.store.getLayer("session", sessionId)?.frozenAt !== void 0;
		} catch (error) {
			this.deps.logger.warn(`[prompt-scope] 读取会话冻结状态失败（${sessionId}）：${errorMessage$1(error)}`);
			return false;
		}
	}
	/**
	* 会话历史里是否已有用户消息。
	*
	* 这是「会话是否已开始」的唯一判据：用户没发过消息就不会有任何一轮推理，
	* 也不会有系统消息，因此不需要额外的边界条件。
	*
	* `agent/pre-step` 只在产生新消息时触发，无法覆盖「插件上线前就已经聊过很多轮」的
	* 历史会话；接管时用本方法补齐，这些会话第一次打开就是锁定的。
	*
	* @param agent - 目标会话。
	* @returns 是否已开始对话。读取失败按「未开始」处理，避免误锁用户尚未使用的会话。
	*/
	hasUserMessage(agent) {
		try {
			const events = agent.session.snapshotEvents?.();
			if (events === void 0) return false;
			return events.some((event) => event.type === "user/message");
		} catch (error) {
			this.deps.logger.warn(`[prompt-scope] 读取会话 ${String(agent.id)} 历史失败：${errorMessage$1(error)}`);
			return false;
		}
	}
	/**
	* 若会话历史里已有用户消息，立即冻结。
	*
	* 与 `agent/pre-step` 的分工：`pre-step` 负责新增会话的首次发言（首次见到消息就锁），
	* 本方法负责接管瞬间的补判——历史会话在插件上线前就聊过很多轮，`pre-step` 不会
	* 为那些既成事实再跑一次，只能在这里比对历史。
	*
	* @param agent - 目标会话。
	* @returns 是否因此变成冻结态。
	*/
	freezeIfStarted(agent) {
		if (this.isFrozen(String(agent.id))) return false;
		this.ensureSessionLayer(agent);
		if (!this.hasUserMessage(agent)) return false;
		return this.freeze(agent);
	}
	/**
	* 冻结会话配置。
	*
	* 由 `agent/pre-step` 首次见到用户消息时调用。写入后不可撤销，
	* 此后该会话的配置变更一律被拒绝。
	*
	* @returns 是否发生了状态变化（已是冻结态返回 false）。
	*/
	freeze(agent) {
		const sessionId = String(agent.id);
		const existing = this.sessionLayerOf(agent);
		if (existing === void 0) {
			if (this.materialize(agent, null, false) === void 0) return false;
			return this.freeze(agent);
		}
		if (existing.frozenAt !== void 0) return false;
		const config = this.mergedFor(agent);
		const overrides = { ...existing.overrides };
		const projectState = this.projectMcp.freezeState(agent);
		if (projectState !== void 0) overrides.projectMcp = projectState;
		try {
			this.deps.store.setLayer({
				scope: "session",
				key: sessionId,
				planId: existing.planId,
				promptId: existing.promptId ?? null,
				cwd: this.cwdOf(agent),
				overrides,
				...config !== void 0 ? { snapshot: snapshotOf(config) } : existing.snapshot !== void 0 ? { snapshot: existing.snapshot } : {},
				...existing.derived !== void 0 ? { derived: existing.derived } : {},
				frozenAt: nowIso()
			}, { allowMissingPlan: true });
			return true;
		} catch (error) {
			this.deps.logger.warn(`[prompt-scope] 冻结会话 ${sessionId} 失败：${errorMessage$1(error)}`);
			return false;
		}
	}
	/** 按 id 取未删除的人设档案。 */
	promptById(id) {
		try {
			const prompt = this.deps.store.getPrompt(id);
			return prompt?.deletedAt === void 0 ? prompt : void 0;
		} catch {
			return;
		}
	}
	/**
	* 渲染会话的三个定制位（模板变量已替换）。
	*
	* profile 段还会追加会话级临时文本 `promptAppend`；该值随会话快照定型，开始对话后不再变。
	* 若档案没有 placement（ migration 前的极端情况），退回 append 行为：
	* 正文放 profile。
	*/
	renderSegments(agent, effective) {
		const context = effective ?? this.effective(agent);
		const vars = this.templateVars(agent, context.cwd);
		const placement = context.prompt?.placement;
		if (placement === void 0) return {
			prefix: void 0,
			profile: [context.prompt === void 0 ? "" : renderTemplate(context.prompt.body, vars), renderTemplate(context.config.promptAppend, vars).trim()].filter((part) => part.trim() !== "").join("\n\n").trim() || void 0,
			suffix: void 0
		};
		const render = (body) => renderTemplate(body, vars);
		const append = render(context.config.promptAppend).trim();
		const prefix = placement.prefix.action === "keep" ? void 0 : placement.prefix.action === "remove" ? "" : render(placement.prefix.body);
		let profile = placement.profile.enabled ? render(placement.profile.body) : void 0;
		if (profile !== void 0 && append !== "") profile = [profile, append].filter((p) => p.trim() !== "").join("\n\n").trim();
		else if (profile === void 0 && append !== "") profile = append;
		const suffix = placement.suffix.action === "keep" ? void 0 : placement.suffix.action === "remove" ? "" : render(placement.suffix.body);
		return {
			prefix,
			profile,
			suffix
		};
	}
	/** 兼容旧调用：返回 profile 段文本。 */
	promptText(agent, effective) {
		return this.renderSegments(agent, effective).profile ?? "";
	}
	/** 模板变量。 */
	templateVars(agent, cwd) {
		const options = agent.options ?? {};
		const current = typeof agent.model?.current === "function" ? agent.model.current() : void 0;
		return {
			cwd,
			model: current?.model ?? options.model ?? "",
			provider: current?.provider ?? options.provider ?? "",
			session: String(agent.id),
			workspace: cwd,
			date: (/* @__PURE__ */ new Date()).toISOString().slice(0, 10)
		};
	}
	/** 判断一个 MCP server 在当前配置下是否启用。 */
	isServerEnabled(config, server) {
		return isMcpServerEnabled(config.mcp, server);
	}
	/** 从 public 工具名解析 server 与原始工具名。 */
	static parseMcpToolName(publicName) {
		if (!publicName.startsWith(MCP_TOOL_PREFIX)) return void 0;
		const rest = publicName.slice(5);
		const separator = rest.indexOf("__");
		if (separator <= 0) return void 0;
		return {
			server: rest.slice(0, separator),
			raw: rest.slice(separator + 2)
		};
	}
	/**
	* 判断 public 工具名当前是否启用。
	*
	* 两类工具分属两个子域：`mcp__<server>__<tool>` 按 `config.mcp` 判定；
	* 插件工具按 `config.pluginTools` 的组判定。全局排除的插件工具组优先于会话配置。
	*
	* @param config - 生效配置。
	* @param publicName - 宿主工具名。
	* @param disabledPluginToolSources - 全局排除的插件工具组（缺省视为未排除）。
	*/
	static isToolEnabled(config, publicName, disabledPluginToolSources = []) {
		const parsed = SessionRuntime.parseMcpToolName(publicName);
		if (parsed !== void 0) return isMcpToolEnabled(config.mcp, parsed.server, parsed.raw);
		const group = pluginToolGroupOf(publicName);
		if (group === void 0) return true;
		if (disabledPluginToolSources.includes(group)) return false;
		return isPluginToolEnabled(config.pluginTools, group, publicName);
	}
	/** 被禁用工具的拒绝原因；未禁用返回 undefined。 */
	deniedToolReason(publicName, agent) {
		const { config } = this.effective(agent);
		const parsed = SessionRuntime.parseMcpToolName(publicName);
		if (parsed !== void 0) {
			if (this.isToolEnabledForAgent(agent, config, publicName)) return void 0;
			return `[prompt-scope] 本会话已禁用 MCP 工具 ${publicName}（server：${parsed.server}）；如需使用请在会话能力面板中启用。`;
		}
		const excluded = this.disabledPluginToolSources();
		const group = pluginToolGroupOf(publicName);
		if (group === void 0 || this.isToolEnabledForAgent(agent, config, publicName, excluded)) return void 0;
		if (excluded.includes(group)) return `[prompt-scope] 插件工具组 ${group} 已在「MCP → 插件工具」中被排除；如需使用请取消排除。`;
		return `[prompt-scope] 本会话已禁用插件工具 ${publicName}（组：${group}）；如需使用请在会话能力面板中启用。`;
	}
	/**
	* AGENTS.md 等指令文件的候选清单，复用宿主的发现逻辑。
	*
	* 不自己重写扫描：宿主的 `discoverBaselineInstructionFiles` 已经实现了
	* user-global 两条根 + 项目根到 cwd 的逐层候选（含 `.local` 覆盖名），
	* 这里只是拿它的结果给面板展示与会话级禁用用。
	*
	* @param agent - 目标会话。
	* @param signal - 取消信号。
	* @returns 指令文件清单；宿主包不可用时返回空数组。
	*/
	async agentsFiles(agent, signal) {
		const hosted = await this.hostedAgentsFiles(agent, signal);
		return [...hosted, ...this.extraAgentsFiles(hosted)];
	}
	/**
	* 宿主自己发现的指令文件（user-global 两条根 + 仓库根到 cwd 逐层）。
	*
	* @param agent - 目标会话。
	* @param signal - 取消信号。
	* @returns 宿主清单；宿主包不可用时返回空数组。
	*/
	async hostedAgentsFiles(agent, signal) {
		return this.hostedAgentsFilesAt(this.cwdOf(agent), signal);
	}
	/**
	* 指定 cwd 的宿主指令文件（user-global 两条根 + 仓库根到 cwd 逐层）。
	*
	* 与 {@link hostedAgentsFiles} 共用同一套发现；无会话的层预演直接按工作区 cwd 调用。
	*
	* @param cwd - 工作区目录。
	* @param signal - 取消信号。
	*/
	async hostedAgentsFilesAt(cwd, signal) {
		const files = [];
		try {
			const discovered = await (await import("@deepseek-ai/dsh-agent-instructions")).discoverBaselineInstructionFiles({
				cwd,
				...signal === void 0 ? {} : { signal }
			});
			for (const file of discovered) files.push({
				displayPath: file.displayPath,
				absolutePath: file.absolutePath
			});
		} catch (error) {
			this.deps.logger.warn(`[prompt-scope] 读取 AGENTS.md 清单失败：${errorMessage$1(error)}`);
		}
		return files;
	}
	/**
	* 追加目录下的候选路径全集（不递归，只取目录顶层的候选文件名）。
	*
	* 既用于发现当前存在的文件，也作为「受管路径」给历史里已下发过的文件发撤回
	* ——后者要包含当前已不存在/被禁用的路径。
	*/
	extraAgentsPaths() {
		const paths = [];
		for (const directory of this.skillSources().extraAgentsRoots) for (const name of INSTRUCTION_FILE_NAMES) paths.push(join(directory, name));
		return paths;
	}
	/**
	* 用户追加目录里当前存在的指令文件。
	*
	* 宿主只认它自己的几个位置；这里的追加根是 DSH 读不到的部分，属于本插件的
	* 增量能力。已出现在宿主清单里的文件跳过，避免同一份文件出现两次。
	*/
	extraAgentsFiles(hosted) {
		const seen = new Set(hosted.map((file) => file.absolutePath));
		const found = [];
		for (const absolutePath of this.extraAgentsPaths()) {
			if (seen.has(absolutePath)) continue;
			try {
				if (!statSync(absolutePath).isFile()) continue;
			} catch {
				continue;
			}
			seen.add(absolutePath);
			found.push({
				displayPath: absolutePath,
				absolutePath
			});
		}
		return found;
	}
	/**
	* 指令文件在面板里的清单：带读取序号、来源标签与重复标记。
	*
	* 逐行给出它属于哪个读取序号（1 用户级 `$DSH_HOME`、2 `$DSH_AGENTS_HOME`、3 项目链、
	* 5 本插件追加目录），并标出「与前面某一份内容/真实路径相同」的文件——它们不会单独下发。
	* 判定与注入共用 `markInstructionDuplicates`，避免面板说一套、实际发另一套。
	*
	* @param agent - 目标会话。
	* @returns 按读取顺序排列的指令文件。
	*/
	async agentsFileItems(agent) {
		return this.fileItemsOf(await this.instructionEntries(agent, new Set(this.effective(agent).config.agentsMd.disabled)));
	}
	/**
	* 无会话的指令清单（工作区层预演）：按 cwd 解析宿主指令链与插件追加目录。
	*
	* 与 `agentsFileItems` 共用同一套发现、读取序号与去重标记；`disabled` 传该层合并后的
	* 禁用名单（层预演里就是「跟随 / 覆盖」后的结果）。
	*
	* @param cwd - 工作区目录。
	* @param disabled - 视为禁用的 displayPath 集合。
	*/
	async agentsFileItemsForCwd(cwd, disabled = []) {
		return this.fileItemsOf(await this.instructionEntriesAt(cwd, new Set(disabled)));
	}
	/** 指令条目 → 面板清单（读取序号、来源、合并标记）。 */
	fileItemsOf(entries) {
		const marks = markInstructionDuplicates(toDedupeInputs(entries));
		return entries.map((entry, index) => {
			const mark = marks[index];
			return {
				displayPath: entry.displayPath,
				absolutePath: entry.absolutePath,
				enabled: entry.enabled,
				step: entry.step,
				source: entry.source,
				...entry.sourceExcluded ? { sourceExcluded: true } : {},
				...mark.group === void 0 ? {} : { mergeLeader: mark.group },
				...mark.mergedWith.length === 0 ? {} : { mergedWith: [...mark.mergedWith] }
			};
		});
	}
	/**
	* 指令预览：按当前配置推算「会下发哪些指令消息」。
	*
	* 不等会话先发一次请求——与「预览提示词」同一口径：宿主发现哪些文件、我们补发哪些，
	* 都按当下的目录与勾选算出来（含面板里未保存的禁用改动）。
	*
	* @param agent - 目标会话。
	* @param disabledOverride - 草稿里的禁用名单；缺省用会话生效配置。
	* @returns 预计下发的消息与文件清单。
	*/
	async previewInstructions(agent, disabledOverride) {
		const disabled = new Set(disabledOverride ?? this.effective(agent).config.agentsMd.disabled);
		const entries = await this.instructionEntries(agent, disabled);
		return previewInstructionMessages(sendableEntries(entries, markInstructionDuplicates(toDedupeInputs(entries))).map((entry) => ({
			displayPath: entry.displayPath,
			content: entry.content,
			step: entry.step
		})));
	}
	/**
	* 无会话的指令预览（工作区层 / 全局层预演）：按 cwd 解析待下发的指令消息。
	*
	* 与 `previewInstructions` 共用同一套发现、去重与消息帧构造；`disabled` 传该层合并后的
	* 禁用名单（层预演里就是「跟随 / 覆盖」后的结果）。
	*
	* @param cwd - 工作区目录（全局层用中性根 `$DSH_HOME`）。
	* @param disabledOverride - 层合并后的禁用名单。
	*/
	async previewInstructionsForCwd(cwd, disabledOverride) {
		const entries = await this.instructionEntriesAt(cwd, new Set(disabledOverride ?? []));
		return previewInstructionMessages(sendableEntries(entries, markInstructionDuplicates(toDedupeInputs(entries))).map((entry) => ({
			displayPath: entry.displayPath,
			content: entry.content,
			step: entry.step
		})));
	}
	/**
	* 指令文件的全部候选（宿主读取的位置 + 本插件追加目录）：面板清单、预览、注入共用。
	*
	* @param agent - 目标会话。
	* @param disabled - 本次判定下视为禁用的 displayPath 集合（可以是草稿）。
	*/
	async instructionEntries(agent, disabled, disabledSources) {
		return this.instructionEntriesAt(this.cwdOf(agent), disabled, disabledSources);
	}
	/**
	* 指定 cwd 的指令文件全部候选（宿主读取的位置 + 本插件追加目录）。
	*
	* 无会话的层预演直接按工作区 cwd 调用；追加目录与 cwd 无关，仍按全局设置。
	*
	* @param cwd - 工作区目录。
	* @param disabled - 本次判定下视为禁用的 displayPath 集合。
	*/
	async instructionEntriesAt(cwd, disabled, disabledSources) {
		const hosted = await this.hostedAgentsFilesAt(cwd);
		const extra = this.extraAgentsFiles(hosted);
		const dshGlobal = join(resolveDshHome(), "AGENTS.md");
		const agentsGlobal = join(resolveAgentsHome(), "AGENTS.md");
		const excludedSources = disabledSources ?? new Set(this.skillSources().disabledInstructionSources);
		const entryOf = (file, isExtra) => {
			const step = isExtra ? 5 : file.absolutePath === dshGlobal ? 1 : file.absolutePath === agentsGlobal ? 2 : 3;
			const source = step === 1 ? "user-dsh" : step === 2 ? "user-agents" : step === 3 ? "project" : "plugin-extra";
			const sourceExcluded = excludedSources.has(source);
			const enabled = !disabled.has(file.displayPath) && !sourceExcluded;
			return {
				displayPath: file.displayPath,
				absolutePath: file.absolutePath,
				realPath: realpathOf$1(file.absolutePath),
				step,
				source,
				sourceExcluded,
				enabled,
				extra: isExtra,
				content: enabled ? this.readInstructionSource(file.absolutePath) : void 0
			};
		};
		return [...hosted.map((file) => entryOf(file, false)), ...extra.map((file) => entryOf(file, true))];
	}
	/**
	* 读一份指令文件的正文；超过单文件上限或读不到时返回 undefined。
	*
	* @param absolutePath - 绝对路径。
	*/
	readInstructionSource(absolutePath) {
		let size;
		try {
			size = statSync(absolutePath).size;
		} catch {
			return;
		}
		if (size > 1048576) {
			this.deps.logger.warn(`[prompt-scope] 指令文件超过 ${String(MAX_SOURCE_BYTES)} 字节，已跳过：${absolutePath}`);
			return;
		}
		try {
			const content = readFileSync(absolutePath, "utf8");
			return content.trim() === "" ? void 0 : content;
		} catch {
			return;
		}
	}
	/**
	* 会话历史里已下发的指令分段（宿主与本插件的都算），按路径折叠成当前生效内容。
	*
	* 注入去重靠它：同一份内容不会重复发送，内容变了发 `Updated instructions from:`，
	* 文件被删/被禁用发 `Instructions removed:`。
	*
	* @param agent - 目标会话。
	* @returns 路径 → 已下发内容（已 trim）；宿主不提供历史读取时 `undefined`。
	*/
	instructionHistory(agent) {
		const known = /* @__PURE__ */ new Map();
		const session = agent.session;
		const eventAt = session.eventAt;
		if (typeof eventAt !== "function") return void 0;
		for (let index = 0; index < session.seq; index += 1) {
			const event = eventAt.call(session, index);
			if (event?.type !== "user/message") continue;
			const data = event.data;
			if (data?.source?.kind !== "agent-instructions") continue;
			const text = messageText(data.content);
			if (text === void 0) continue;
			mergeInstructionSections(known, instructionSectionsFromText(text));
		}
		return known;
	}
	/**
	* 把追加目录的指令文件下发成一条 `<system-reminder>` user 消息（与宿主同形态）。
	*
	* 宿主只读它自己的几条根，追加目录的内容必须由本插件补发；只在内容/文件集合
	* 发生变化时发送，避免每步重复刷提示词。
	*
	* @param agent - 目标会话。
	* @param decision - 宿主 `agent/pre-step` 的决策。
	* @returns 追加了指令消息的决策；无需发送时原样返回。
	*/
	async injectExtraInstructions(agent, decision) {
		if (decision.kind !== "enter") return decision;
		if (this.skillSources().extraAgentsRoots.length === 0) return decision;
		const disabled = new Set(this.effective(agent).config.agentsMd.disabled);
		const entries = await this.instructionEntries(agent, disabled);
		const desired = sendableEntries(entries, markInstructionDuplicates(toDedupeInputs(entries))).filter((entry) => entry.extra).map((entry) => ({
			path: entry.displayPath,
			content: entry.content
		}));
		const known = this.instructionHistory(agent);
		if (known === void 0 && this.injectedWithoutHistory.has(agent)) return decision;
		const sections = planInstructionSections(desired, known ?? /* @__PURE__ */ new Map(), this.extraAgentsPaths());
		const text = renderInstructionText(sections);
		if (text === void 0) return decision;
		if (known === void 0) this.injectedWithoutHistory.add(agent);
		const message = {
			id: randomUUID(),
			role: "user",
			content: [{
				type: "text",
				text
			}],
			source: {
				kind: "agent-instructions",
				form: "instructions",
				changes: sections.map((section) => ({
					action: section.action,
					scope: dirname(section.displayPath),
					path: section.displayPath
				}))
			}
		};
		const messages = [...decision.messages];
		let lastInstruction = -1;
		messages.forEach((item, index) => {
			if (item.source?.kind === "agent-instructions") lastInstruction = index;
		});
		messages.splice(lastInstruction < 0 ? messages.length : lastInstruction + 1, 0, message);
		return {
			...decision,
			messages
		};
	}
	/**
	* 宿主侧技能视图的作用域。
	*
	* 插件自己也在 `agent` 这个 key 上注册了 mask provider（见 `attach`），
	* 直接把 `agent` 传给 `skills.snapshot()` 会读到自己 → 递归。
	* 预设层是 agent scope 的父层（`bindScopeParent(agentKey, presetKey)`），
	* 读父层即可覆盖 global + 预设的全集，且不含本插件。
	*/
	hostSkillScope(agent) {
		const key = scopeOf(agent.ctx);
		return key === void 0 ? void 0 : scopeParentOf(key);
	}
	/** 宿主 `ctx.tools` 的工具视图形状；`selectRoot` 在宿主类型里是私有的，只能在这里放宽。 */
	get toolsView() {
		return this.deps.ctx.tools;
	}
	/**
	* 会话面板用的工具视图：agent 实际能调用的工具。
	*
	* = 父 scope 视图 ∪ agent 自身 scope 视图。父视图覆盖 global + 预设层；agent 视图补上
	* 只在 agent scope 可见的注册（Team 任务板、联网工具等按 Agent 注册的工具）与 PTC 根
	* 在程序里绑定的工具。agent 视图会读到本插件自己的 restrict，但被隐藏的名字仍在父
	* 视图里，所以并集不受影响——刷新 deny 名单用的是 {@link mcpToolNames}（只看父视图）。
	*
	* @param agent - 目标会话。
	* @returns 工具定义列表（名字唯一）。
	*/
	mcpToolDefinitions(agent) {
		const key = scopeOf(agent.ctx);
		return unionToolViews([toolViewOf(this.toolsView, this.hostSkillScope(agent)), toolViewOf(this.toolsView, key)]);
	}
	/**
	* agent 继承到的工具名（global + Agent 预设层的父 scope 视图，含 PTC 根的程序绑定）。
	*
	* 刷新 deny 名单只能用这个视图：插件自己的 agent scope key 就是 `agent` 对象，
	* 传入它会读到本插件注册的工具 restrict——等于「用自己的上一版结果推断这一版」，
	* 被禁工具会从视图里消失，恢复启用后反而算不出需要撤销的限制。
	*
	* @param agent - 目标会话。
	* @returns 工具名列表；父 scope 不可解析时退回全局视图。
	*/
	mcpToolNames(agent) {
		return toolViewOf(this.toolsView, this.hostSkillScope(agent)).definitions.map((definition) => definition.name);
	}
	/**
	* 会话是否运行在 PTC 根注册表下（模型只能直接调用 `run_code`）。
	*
	* @param agent - 目标会话。
	* @returns 是否 PTC 根；读不到根注册表时按否处理。
	*/
	isPtcSession(agent) {
		return toolViewOf(this.toolsView, scopeOf(agent.ctx)).ptc;
	}
	/**
	* 宿主上「所有」工具定义：全局 + 每个已声明预设的当前版本 + 存活 Agent 的 scope 链。
	*
	* 管理页与能力方案要列全集（否则核心工具只在会话里看得见、无法全局排除）；具体会话
	* 用 {@link mcpToolDefinitions} 取所选预设的交集。预设可能尚未被任何会话挂载，
	* `agentPresets.acquireScope(id)` 会给出该预设当前版本的 scope key（冷读租约，读完即释放）。
	*
	* 结果按名字去重并缓存一小段时间：枚举会挂载预设子树，频繁重扫没有意义。
	*
	* @returns 工具定义列表（名字唯一）。
	*/
	async allToolDefinitions() {
		if (this.allToolsCache !== void 0 && Date.now() - this.allToolsCache.at < ALL_TOOLS_TTL_MS) return this.allToolsCache.items;
		const byName = /* @__PURE__ */ new Map();
		/** 单个视图读失败（名字有多份定义等）时跳过该视图，不影响其余视图。 */
		const collect = (scope) => {
			try {
				for (const definition of toolViewOf(this.toolsView, scope).definitions) if (!byName.has(definition.name)) byName.set(definition.name, definition);
			} catch (error) {
				this.deps.logger.warn(`[prompt-scope] 读取工具视图失败：${errorMessage$1(error)}`);
			}
		};
		collect();
		for (const agent of this.liveAgents()) for (const key of scopeChainOf(scopeOf(agent.ctx))) collect(key);
		const presets = this.deps.ctx.get("agentPresets");
		if (presets !== void 0 && typeof presets.acquireScope === "function") try {
			const ids = typeof presets.list === "function" ? (await presets.list()).map((preset) => preset.id) : [void 0];
			for (const id of ids) try {
				const lease = await presets.acquireScope(id);
				try {
					collect(lease.key);
				} finally {
					await releasePresetScope(lease);
				}
			} catch (error) {
				this.deps.logger.warn(`[prompt-scope] 读取预设 ${String(id)} 的工具视图失败：${errorMessage$1(error)}`);
			}
		} catch (error) {
			this.deps.logger.warn(`[prompt-scope] 枚举预设工具视图失败：${errorMessage$1(error)}`);
		}
		const items = [...byName.values()];
		this.allToolsCache = {
			at: Date.now(),
			items
		};
		return items;
	}
	/** 宿主可见的技能目录（global + Agent 预设层，不含本插件 mask）。 */
	async globalSkills(agent, cwd, signal) {
		const scope = this.hostSkillScope(agent);
		return (await this.deps.ctx.skills.snapshot({
			cwd,
			...scope === void 0 ? {} : { scope },
			...signal !== void 0 ? { signal } : {}
		})).skills;
	}
	/** 按宿主视图加载技能完整定义。 */
	async globalSkill(agent, name, cwd, signal) {
		const scope = this.hostSkillScope(agent);
		return this.deps.ctx.skills.get(name, {
			cwd,
			...scope === void 0 ? {} : { scope },
			...signal !== void 0 ? { signal } : {}
		});
	}
	/**
	* 无活跃 Agent 时的宿主技能视图（预设 scope + global）。
	*
	* 预设层技能（预设内 `skill-filesystem` 的 `customSkillDirs`，如 `dsh-doc`）只挂在
	* 预设 scope 上，没有 Agent 就无法通过 agent scope 解析。这里向预设注册表**临时租用**
	* 默认预设的 scope 读一次快照，读完立即释放引用计数；宿主没有 `agentPresets` 服务、
	* 或其版本不支持 `acquireScope()` 时退回只读 global 层。
	*
	* 只用于配置页等「尚未有会话」的浏览场景；会话内仍按该会话绑定的预设读取。
	*/
	async hostSkillsGlobalView(cwd, signal) {
		const presets = this.deps.ctx.get("agentPresets");
		if (presets === void 0 || typeof presets.acquireScope !== "function") return this.hostSkillsInScope(cwd, void 0, signal);
		let lease;
		try {
			lease = await presets.acquireScope();
			return await this.hostSkillsInScope(cwd, lease.key, signal);
		} catch (error) {
			if (signal?.aborted === true) throw error;
			this.deps.logger.warn(`[prompt-scope] 读取默认预设技能失败，回退全局视图：${errorMessage$1(error)}`);
			return this.hostSkillsInScope(cwd, void 0, signal);
		} finally {
			if (lease !== void 0) try {
				await releasePresetScope(lease);
			} catch (error) {
				this.deps.logger.warn(`[prompt-scope] 释放默认预设 scope 失败：${errorMessage$1(error)}`);
			}
		}
	}
	/** 在指定（可选）scope 下快照宿主技能；`scope` 缺省时只读 global 层。 */
	async hostSkillsInScope(cwd, scope, signal) {
		return (await this.deps.ctx.skills.snapshot({
			cwd,
			...scope === void 0 ? {} : { scope },
			...signal !== void 0 ? { signal } : {}
		})).skills;
	}
	/**
	* 发现 DSH 未覆盖的补充技能：cwd 向上逐层的 `.agents/skills`，以及用户自定义根。
	*
	* DSH 已覆盖的根（`~/.agents/skills`、`$DSH_HOME/skills`、预设 customSkillDirs 等）
	* 通过父 scope 读取，不在本方法里重复扫描。
	*/
	customSkills(cwd) {
		const sources = this.skillSources();
		try {
			const skills = discoverOpenAiSkills({
				cwd,
				extraRoots: sources.extraRoots,
				installedRoot: join(this.deps.dataDir, "skills")
			});
			if (sources.disabledSkillSources.length === 0) return skills;
			return skills.filter((skill) => !sources.disabledSkillSources.includes(skill.source));
		} catch (error) {
			this.deps.logger.warn(`[prompt-scope] 扫描补充技能目录失败：${errorMessage$1(error)}`);
			return [];
		}
	}
	/** 按名字取一条自定义技能定义。 */
	findCustomSkill(name, cwd) {
		return this.customSkills(cwd).find((skill) => skill.name === name);
	}
	/** 把自定义技能转成完整定义。 */
	customDefinition(skill, masked) {
		return {
			name: skill.name,
			description: skill.description,
			content: skill.content,
			path: skill.path,
			source: skill.source,
			provider: "prompt-scope:skills",
			resourceBase: {
				kind: "directory",
				path: skill.directory
			},
			invocation: masked ? {
				modelInvocable: false,
				userInvocable: false
			} : {
				modelInvocable: skill.modelInvocable,
				userInvocable: skill.userInvocable
			},
			...skill.whenToUse !== void 0 ? { whenToUse: skill.whenToUse } : {}
		};
	}
	/** 写入一条会话前选择记录（新建会话时按 cwd 消费）。 */
	prepareSelection(input) {
		const record = {
			token: input.token,
			cwd: input.cwd,
			planId: input.planId,
			promptId: input.promptId ?? null,
			overrides: input.overrides,
			createdAt: nowIso()
		};
		this.pending.set(record.token, record);
		return record;
	}
	/** 列出尚未消费的会话前选择。 */
	pendingSelections() {
		this.prunePending();
		return [...this.pending.values()];
	}
	/** 把一个 agent 的当前状态写入会话层（恢复默认时用 null 覆盖）。 */
	setSessionLayer(agent, planId, promptId, overrides) {
		const nextOverrides = preserveProjectMcp(this.sessionLayerOf(agent), planId, overrides);
		const config = this.mergedFor(agent, {
			planId,
			promptId,
			overrides: nextOverrides
		});
		return this.deps.store.setLayer({
			scope: "session",
			key: String(agent.id),
			planId,
			promptId,
			cwd: this.cwdOf(agent),
			overrides: nextOverrides,
			...config !== void 0 ? { snapshot: snapshotOf(config) } : {}
		});
	}
	/**
	/** 清理过期的 pending 记录。 */
	prunePending() {
		const ttl = this.deps.config.pendingSelectionTtlMs;
		const deadline = Date.now() - ttl;
		for (const [token, record] of this.pending) {
			const created = Date.parse(record.createdAt);
			if (!Number.isFinite(created) || created < deadline) this.pending.delete(token);
		}
	}
	/**
	* 是否为 DSH 的子 agent 会话（spawn / fork / team 成员）。
	*
	* `parentSession` 单独不可靠：普通 fork 也可能保留来源 id；`origin` 才是
	* subagent 的分类标记（见 dsh-session `SessionHeader`）。
	*/
	isSubagentSession(agent) {
		const header = agent.session.header;
		return header.origin === "subagent" && header.parentSession !== void 0;
	}
	/**
	* 会话是否源自父会话、可以继承父会话层。
	*
	* 子 agent、side、rewind 在 header 中带 `origin` + `parentSession`；普通 fork 的
	* header 不带来源，但带 `isSeeded`，来源由 `ForkSourceTracker` 在数据创建时补上。
	* 只有 fork 历史或明确派生类型才算继承，避免把仅有历史 `parentSession` 的普通会话
	* 误当成子会话。
	*/
	isInheritedSession(agent) {
		const header = agent.session.header;
		if (header.parentSession === void 0) return false;
		return header.isSeeded || header.origin === "subagent" || header.origin === "side" || header.origin === "rewind";
	}
	/**
	* 取本次接管要继承的父会话 id。
	*
	* header 直接给出时以 header 为准（子 agent、side、rewind、历史普通 fork）；
	* 普通 fork 的 header 没有来源，则消费运行时捕获的 `sessionData.create.parentSource`
	* 记录（一次性）。普通新建会话没有可继承来源。
	*/
	forkParentOf(agent) {
		const header = agent.session.header;
		const key = String(agent.id);
		if (header.parentSession !== void 0 && this.isInheritedSession(agent)) {
			this.forkSources.forget(key);
			return String(header.parentSession);
		}
		if (header.isSeeded) return this.forkSources.take(key);
	}
	/**
	* 派生会话（子 agent、side、rewind、普通 fork）继承父会话的会话层。
	*
	* DSH 的子 agent 与普通 fork 都是新 Session，本插件的 session 层按会话 id
	* 隔离；不复制时父会话的能力方案、技能开关、MCP 名单和提示词都不会传给子会话。
	* 父会话若本身也是派生会话，它创建时已经复制过自己的父层，所以这里只取直接父会话
	* 的层即可覆盖整条链。子会话已有自己的层（用户改过或恢复过）时不覆盖。
	*/
	inheritSessionLayer(agent, parentSession = agent.session.header.parentSession) {
		if (parentSession === void 0) return;
		const key = String(agent.id);
		try {
			const existing = this.deps.store.getLayer("session", key);
			if (existing !== null && existing !== void 0) return;
		} catch (error) {
			this.deps.logger.warn(`[prompt-scope] 读取会话层 ${key} 失败：${errorMessage$1(error)}`);
			return;
		}
		let parentLayer;
		try {
			parentLayer = this.deps.store.getLayer("session", String(parentSession));
		} catch (error) {
			this.deps.logger.warn(`[prompt-scope] 读取父会话层 ${String(parentSession)} 失败：${errorMessage$1(error)}`);
			return;
		}
		if (parentLayer === null || parentLayer === void 0) return;
		try {
			this.deps.store.setLayer({
				scope: "session",
				key,
				planId: parentLayer.planId,
				promptId: parentLayer.promptId ?? null,
				cwd: this.cwdOf(agent),
				overrides: parentLayer.overrides,
				...parentLayer.derived !== void 0 ? { derived: parentLayer.derived } : {},
				...parentLayer.snapshot !== void 0 ? { snapshot: parentLayer.snapshot } : {},
				...parentLayer.frozenAt !== void 0 ? { frozenAt: parentLayer.frozenAt } : {}
			}, { allowMissingPlan: true });
		} catch (error) {
			this.deps.logger.warn(`[prompt-scope] 子会话 ${key} 继承父会话层失败：${errorMessage$1(error)}`);
		}
	}
	/**
	* 子代理继承父会话已挂载的项目 MCP。
	*
	* DSH 的 Agent scope 由 `createScope(loopCtx, agent)` 创建，父子 Agent 的 scope 是
	* 兄弟而非父子链；父 Agent 运行时挂载的 mcp-client 工具不会自动可见。这里按父会话
	* 的挂载表在子 Agent ctx 上重放配置，只复制已确认连接的项目 server。
	*/
	inheritProjectMcp(agent) {
		const parentSession = agent.session.header.parentSession;
		if (parentSession === void 0) return;
		const parent = this.liveAgents().find((candidate) => String(candidate.id) === String(parentSession));
		if (parent === void 0) {
			this.deps.logger.warn(`[prompt-scope] 子代理 ${String(agent.id)} 未找到父会话 ${String(parentSession)}，跳过项目 MCP 继承`);
			return;
		}
		this.projectMcp.inherit(parent, agent);
	}
	/**
	* 把一个 Agent 接入作用域运行时。
	*
	* 装配成功才标 `ready`：失败时先回收作用域再移出 `bindings`，因此「已接管但装配失败」
	* 不可表达。失败的会话对调用方呈现为「存活、未接管」——可见的降级，不是静默的半接管。
	* 生命周期口径上 `bindings` 是存活集合的子集，但宿主先删注册表再派发 `agent/disposed`，
	* 这条不变量在派发完成前有一个同步窗口，对外聚合必须与 `liveAgents()` 求交。
	*
	* @param consumePending - 是否消费对话前选择。只有真正新建的会话才消费；
	*   启动补绑的既有会话在插件加载前就存在，消费会误占用户为下一个新会话做的选择。
	*/
	attach(agent, consumePending = true) {
		if (this.bindings.has(agent)) return;
		let scope;
		try {
			const subagent = this.isSubagentSession(agent);
			const inheritedParent = this.forkParentOf(agent);
			if (inheritedParent !== void 0) this.inheritSessionLayer(agent, inheritedParent);
			scope = createScope(this.deps.ctx, agent);
			const binding = {
				agent,
				scope,
				refresh: () => {},
				syncSections: () => {},
				ready: false
			};
			this.bindings.set(agent, binding);
			const installed = this.install(agent, scope.ctx);
			binding.refresh = installed.refresh;
			binding.syncSections = installed.syncSections;
			binding.ready = true;
			if (consumePending && !subagent) {
				this.applyPendingSelection(agent);
				binding.refresh();
			}
			if (!subagent) this.ensureSessionLayer(agent);
			if (!subagent) this.freezeIfStarted(agent);
			if (subagent) this.inheritProjectMcp(agent);
			else if (this.isFrozen(String(agent.id))) this.projectMcp.restore(agent);
			else this.projectMcp.sync(agent);
		} catch (error) {
			this.deps.logger.warn(`[prompt-scope] 接管会话 ${String(agent.id)} 失败：${errorMessage$1(error)}`);
			this.bindings.delete(agent);
			if (scope !== void 0) this.recycle(scope);
		}
	}
	/** 卸载一个 Agent 的绑定。 */
	detach(agent) {
		const binding = this.bindings.get(agent);
		if (binding === void 0) return;
		this.bindings.delete(agent);
		this.projectMcp.disposeAgent(agent);
		this.recycle(binding.scope);
	}
	/**
	* 回收一个作用域并登记在途句柄。
	*
	* 事件派发是同步的，不能在这里 await；但必须留下句柄，否则插件卸载时
	* 无法确认注册已经释放。失败只记录，不影响其他会话的回收。
	*/
	recycle(scope) {
		const task = scope.dispose().catch((error) => {
			this.deps.logger.warn(`[prompt-scope] 回收会话作用域失败：${errorMessage$1(error)}`);
		}).finally(() => {
			this.recycling.delete(task);
		});
		this.recycling.add(task);
	}
	/**
	* 在 agent 作用域注册全部贡献。
	*
	* @returns `refresh`：配置变化后刷新全部派生注册；
	*          `syncSections`：只重算三段定制位的注册状态（草稿预览用）。
	*/
	install(agent, scoped) {
		const sectionState = {
			prefix: {
				dispose: void 0,
				active: false
			},
			profile: {
				dispose: void 0,
				active: false
			},
			suffix: {
				dispose: void 0,
				active: false
			}
		};
		const readText = (slot) => this.renderSegments(agent)[slot];
		const syncSection = (slot, name, order, shouldRegister) => {
			const state = sectionState[slot];
			if (state.active === shouldRegister) return;
			state.active = shouldRegister;
			state.dispose?.();
			state.dispose = void 0;
			if (!shouldRegister) return;
			state.dispose = scoped.systemPrompt.section({
				name,
				order,
				interpolate: false,
				text: () => readText(slot) ?? ""
			});
		};
		const syncSegments = () => {
			const segments = this.renderSegments(agent);
			syncSection("prefix", PERSONA_PREFIX_SECTION, scoped.systemPrompt.getSectionOrder("DEPLOYMENT_PERSONA_PREFIX"), segments.prefix !== void 0);
			syncSection("profile", PROFILE_SECTION, 3050, segments.profile !== void 0);
			syncSection("suffix", PERSONA_SUFFIX_SECTION, scoped.systemPrompt.getSectionOrder("DEPLOYMENT_PERSONA_SUFFIX"), segments.suffix !== void 0);
		};
		syncSegments();
		let skillControl;
		scoped.skills.registerProvider((control) => {
			skillControl = control;
			return {
				name: SKILL_MASK_PROVIDER,
				list: async (options) => {
					const cwd = options.cwd ?? this.cwdOf(agent);
					const { config } = this.effective(agent);
					const sources = this.skillSources();
					const candidates = [];
					const seen = /* @__PURE__ */ new Set();
					try {
						const hosted = await this.globalSkills(agent, cwd, options.signal);
						for (const summary of hosted) {
							seen.add(summary.name);
							if (sources.disabledSkillSources.includes(summary.source) || !isSkillEnabled(config.skills, summary.name)) candidates.push(this.maskedCandidate(summary));
						}
					} catch (error) {
						this.deps.logger.warn(`[prompt-scope] 技能 mask 失败：${errorMessage$1(error)}`);
					}
					for (const skill of this.customSkills(cwd)) {
						if (seen.has(skill.name)) continue;
						seen.add(skill.name);
						const enabled = isSkillEnabled(config.skills, skill.name);
						const candidate = toCandidate(skill);
						candidates.push(enabled ? candidate : {
							...candidate,
							invocation: {
								modelInvocable: false,
								userInvocable: false
							},
							locator: {
								kind: "openai-skill",
								path: skill.path,
								masked: true
							}
						});
					}
					return candidates;
				},
				get: async (candidate, options) => {
					const cwd = options.cwd ?? this.cwdOf(agent);
					const locator = candidate.locator;
					if (locator?.kind === "openai-skill") {
						const skill = this.findCustomSkill(candidate.name, cwd);
						if (skill === void 0) return void 0;
						return this.customDefinition(skill, locator.masked === true);
					}
					if (locator?.masked !== true) return void 0;
					const definition = await this.globalSkill(agent, candidate.name, cwd, options.signal);
					if (definition === void 0) return void 0;
					return {
						...definition,
						invocation: {
							modelInvocable: false,
							userInvocable: false
						}
					};
				}
			};
		});
		scoped.on("system-prompt/assemble", (_assembly, _context, next) => {
			return next().then((result) => this.filterPresentation(agent, result));
		});
		scoped.on("agent/pre-step", async (payload, next) => {
			if (payload.messages.length > 0) this.freeze(agent);
			await this.projectMcp.awaitPending(agent);
			const decision = await next();
			try {
				const filtered = await this.filterInstructionMessages(agent, decision);
				return await this.injectExtraInstructions(agent, filtered);
			} catch (error) {
				this.deps.logger.warn(`[prompt-scope] 过滤/注入 AGENTS.md 失败：${errorMessage$1(error)}`);
				return decision;
			}
		});
		scoped.tools.guard((execution) => {
			if (!MCP_RESOURCE_TOOLS.includes(execution.name)) return void 0;
			const server = resourceToolServer(execution.arguments);
			if (server === void 0) return void 0;
			if (this.isServerEnabledForAgent(agent, this.effective(agent).config, server)) return void 0;
			return `[prompt-scope] 本会话已禁用 MCP server ${server}；如需使用请在会话能力面板中启用。`;
		});
		let restrictionDispose;
		let restrictedNames = "";
		let refreshing = false;
		const refresh = () => {
			if (refreshing) return;
			refreshing = true;
			try {
				try {
					syncSegments();
				} catch (error) {
					this.deps.logger.warn(`[prompt-scope] 刷新提示词段失败（${String(agent.id)}）：${errorMessage$1(error)}`);
				}
				try {
					skillControl?.invalidate();
				} catch {}
				try {
					const { config } = this.effective(agent);
					const deny = this.disabledMcpToolNames(agent, config);
					const signature = deny.join("\0");
					if (signature === restrictedNames) return;
					restrictedNames = signature;
					const previous = restrictionDispose;
					restrictionDispose = void 0;
					try {
						previous?.();
					} catch (error) {
						this.deps.logger.warn(`[prompt-scope] 移除旧工具限制失败（${String(agent.id)}）：${errorMessage$1(error)}`);
					}
					if (deny.length > 0) restrictionDispose = scoped.tools.restrict({ deny });
				} catch (error) {
					this.deps.logger.warn(`[prompt-scope] 刷新工具限制失败（${String(agent.id)}）：${errorMessage$1(error)}`);
				}
			} finally {
				refreshing = false;
			}
		};
		refresh();
		scoped.tools.guard((execution) => this.deniedToolReason(execution.name, agent));
		return {
			refresh,
			syncSections: syncSegments
		};
	}
	/** 当前配置下应隐藏的 MCP 工具 public 名（供 scope restrict 使用）。 */
	/**
	* 当前配置下应隐藏的 MCP 工具 public 名（供 scope restrict 使用）。
	*
	* 用父 scope 视图而非全局视图：预设层与祖先 scope 里的 MCP client 才看得见；
	* PTC 根下父视图还要带上程序绑定，否则被禁的工具仍会出现在 SDK 声明里。
	* `tools.restrict()` 只接受它自己那份 restrictableNames（global + inherited），
	* 传进去一个不在其中的名字会抛错，因此这里只保留"全局视图里也存在"的名字；
	* agent 自有 scope 里的注册（如 on-demand loader 加载的工具）交给 `tools.guard()` 兜底。
	*/
	disabledMcpToolNames(agent, config) {
		const restritable = new Set(this.deps.ctx.tools.getAll().map((definition) => definition.name));
		const excluded = this.disabledPluginToolSources();
		const names = [];
		for (const name of this.mcpToolNames(agent)) {
			if (SessionRuntime.parseMcpToolName(name) !== void 0) {
				if (!restritable.has(name)) continue;
				if (!this.isToolEnabledForAgent(agent, config, name)) names.push(name);
				continue;
			}
			if (pluginToolGroupOf(name) === void 0) continue;
			if (name === RUN_CODE_NAME) continue;
			if (!this.isToolEnabledForAgent(agent, config, name, excluded)) names.push(name);
		}
		return names.sort();
	}
	/** 把全局技能摘要转成 mask 候选。 */
	maskedCandidate(summary) {
		return {
			name: summary.name,
			description: summary.description,
			invocation: {
				modelInvocable: false,
				userInvocable: false
			},
			source: summary.source,
			provider: SKILL_MASK_PROVIDER,
			rank: 0,
			locator: {
				masked: true,
				reason: "disabled-in-session"
			},
			...summary.path !== void 0 ? { path: summary.path } : {},
			...summary.whenToUse !== void 0 ? { whenToUse: summary.whenToUse } : {},
			...summary.resourceBase !== void 0 ? { resourceBase: summary.resourceBase } : {}
		};
	}
	/**
	* 从 pre-step 决策里移除被禁用的指令文件段。
	*
	* 宿主把多个指令文件拼进**单个 text block**，段间以 `Instructions from: <displayPath>`
	* 开头（见 `render.ts` 的 `sectionText`）。删除只能按这个前缀切文本，属有损操作，
	* 所以先用 `source.changes[].path` 确认该路径确实在本条消息里。
	*
	* @param agent - 会话。
	* @param decision - 宿主 `next()` 返回的决策。
	* @returns 过滤后的决策；未命中任何禁用项时原样返回。
	*/
	async filterInstructionMessages(agent, decision) {
		const disabled = new Set(this.effective(agent).config.agentsMd.disabled);
		const disabledSources = new Set(this.skillSources().disabledInstructionSources);
		if (disabled.size === 0 && disabledSources.size === 0) return decision;
		if (decision.kind !== "enter") return decision;
		const sourceByPath = disabledSources.size === 0 ? /* @__PURE__ */ new Map() : await this.instructionSourceMap(agent, disabled, disabledSources);
		let changed = false;
		const messages = decision.messages.map((message) => {
			const filtered = this.filterInstructionMessage(message, disabled, sourceByPath, disabledSources);
			if (filtered !== message) changed = true;
			return filtered;
		});
		return changed ? {
			...decision,
			messages
		} : decision;
	}
	/**
	* 来源排除用的「displayPath → 来源」表。
	*
	* 与面板、预览共用同一套发现：宿主的基线清单（用户级 + 项目链）来自
	* `discoverBaselineInstructionFiles`，本插件追加目录按 `plugin-extra` 记。
	* 只在确实有来源被排除时才扫描（例如会话内动态补读的路径交给兜底判定）。
	*
	* @param agent - 会话。
	* @param disabled - 会话级禁用名单（不参与来源判定，只为与别处共用发现逻辑）。
	* @param disabledSources - 被全局排除的来源标签。
	*/
	async instructionSourceMap(agent, disabled, disabledSources) {
		const entries = await this.instructionEntries(agent, disabled, disabledSources);
		return new Map(entries.map((entry) => [entry.displayPath, entry.source]));
	}
	/** 过滤单条消息：按 `Instructions from:` 前缀切掉被禁用或来源被排除的段落。 */
	filterInstructionMessage(message, disabled, sourceByPath, disabledSources) {
		const record = message;
		if (record === null || typeof record !== "object") return message;
		if (record.source?.kind !== "agent-instructions") return message;
		if (!Array.isArray(record.content)) return message;
		const targets = [...new Set((record.source.changes ?? []).map((change) => change?.path).filter((path) => typeof path === "string"))].filter((path) => disabled.has(path) || isInstructionExcludedBySource(sourceByPath, disabledSources, path));
		if (targets.length === 0) return message;
		let changed = false;
		const content = record.content.map((block) => {
			const textBlock = block;
			if (textBlock === null || typeof textBlock !== "object" || textBlock.type !== "text") return block;
			if (typeof textBlock.text !== "string") return block;
			const next = stripInstructionSections(textBlock.text, new Set(targets));
			if (next === textBlock.text) return block;
			changed = true;
			return next.trim() === "" ? null : {
				...textBlock,
				text: next
			};
		});
		if (!changed) return message;
		return {
			...record,
			content: content.filter((block) => block !== null)
		};
	}
	/**
	* 处理一次真实装配的 presentation：禁用 MCP 段置空，保留段名以产生撤回写入。
	*
	* persona 段（0/10200）与 profile 段（3050）的文本由同名 section 直接在
	* agent scope 提供（custom 带正文 / remove 空段 / keep 不注册），装配结果
	* 已经是期望值，这里不再干预，否则会把 custom 正文误置空。
	*/
	filterPresentation(agent, presentation) {
		const effective = this.effective(agent);
		let changed = false;
		const sections = presentation.sections.map((section) => {
			if (this.hiddenSection(section, agent, effective.config) && section.text !== "") {
				changed = true;
				return {
					...section,
					text: ""
				};
			}
			if (section.name === "mcp-resource-servers") {
				const text = filterMcpResourceSection(section.text, (server) => this.isServerEnabledForAgent(agent, effective.config, server));
				if (text !== section.text) {
					changed = true;
					return {
						...section,
						text
					};
				}
			}
			return section;
		});
		if (!changed) return presentation;
		return {
			...presentation,
			sections
		};
	}
	/** 判断一个 MCP 段是否应被置空。 */
	hiddenSection(section, agent, config) {
		if (!section.name.startsWith(MCP_SECTION_PREFIX)) return false;
		const server = mcpSectionServer(section.name);
		return server === void 0 || !this.isServerEnabledForAgent(agent, config, server);
	}
	/**
	* 确保会话有已物化的会话层。
	*
	* 三种情况：
	* 1. 没有层文件 → 建档（含快照）；
	* 2. 有层文件但没有快照（历史数据或外部写入）→ 就地物化，保留其 planId/overrides；
	* 3. 已有快照 → 不动。
	*
	* 已冻结的会话不做任何写入：它的快照就是冻结时的值，不得重算。
	*/
	ensureSessionLayer(agent) {
		const existing = this.sessionLayerOf(agent);
		if (existing?.frozenAt !== void 0) return;
		if (existing?.snapshot !== void 0) return;
		if (existing === void 0) {
			this.materialize(agent, null, false);
			return;
		}
		const config = this.mergedFor(agent, {
			planId: existing.planId,
			promptId: existing.promptId ?? null,
			overrides: existing.overrides
		});
		if (config === void 0) return;
		try {
			this.deps.store.setLayer({
				scope: "session",
				key: String(agent.id),
				planId: existing.planId,
				promptId: existing.promptId ?? null,
				cwd: this.cwdOf(agent),
				overrides: existing.overrides,
				snapshot: snapshotOf(config),
				derived: existing.planId !== null && Object.keys(existing.overrides).length > 0
			}, { allowMissingPlan: true });
		} catch (error) {
			this.deps.logger.warn(`[prompt-scope] 为会话 ${String(agent.id)} 物化快照失败：${errorMessage$1(error)}`);
		}
	}
	/** 新建会话时消费一条匹配 cwd 的 pending 选择。 */
	applyPendingSelection(agent) {
		this.prunePending();
		if (this.pending.size === 0) return;
		const sessionId = String(agent.id);
		try {
			if (this.deps.store.getLayer("session", sessionId) !== void 0) return;
		} catch {}
		const cwd = this.cwdOf(agent);
		for (const [token, record] of this.pending) {
			if (record.cwd !== cwd) continue;
			this.pending.delete(token);
			try {
				this.setSessionLayer(agent, record.planId, record.promptId ?? null, record.overrides);
			} catch (error) {
				this.deps.logger.warn(`[prompt-scope] 应用会话前选择失败：${errorMessage$1(error)}`);
			}
			return;
		}
	}
	/** pending 文件的路径（当前实现存内存，留接口给后续持久化）。 */
	pendingSuffix() {
		return PENDING_SUFFIX;
	}
};
// src/runtime/host-roots.ts
/**
* 技能来源的目录说明：把每个来源标签解释成「硬盘上可能是哪个目录」。
*
* 技能来源页有两组内容——「DSH 提供的来源」与「排除来源」——用户要回答的都是同一个
* 问题：这个标签到底对应哪里。因此两边共用一张表：能解析出真实目录就给真实目录，
* 解析不出来就给候选写法与原因，不留只有标签名的裸条目。
*
* DSH 前三个根由 `dsh-home-paths` 按其自身优先级（显式配置 > 环境变量 > `~/` 默认）
* 解析；`custom` 从预设包解析；`bundled` 只认环境变量。
*
* @module dsh-prompt-scope/runtime/host-roots
*/
/** 构造一条 Host 文案引用，交给客户端按当前语言从 locale 字典求值。 */
function text$1(key, params) {
	return params === void 0 ? { key } : {
		key,
		params
	};
}
/**
* 各来源的 rank（数值小的优先）。
*
* 前六个取自 DSH 源码：`skill-filesystem` 的 100/200/300/400/500 与
* `dsh-skill` 的 BUNDLED_SKILL_RANK=600；`runtime` 是 `dsh-skill` 的
* RUNTIME_RANK=250。`openai-project`(150) 与 `openai-custom`(400) 是本插件补充
* 发现的来源，`skill-market`(450) 是 Skills 市场安装目录；取值插在语义最接近的
* DSH 档位之间。
*/
const RANK_PROJECT_DSH = 100;
const RANK_OPENAI_PROJECT = 150;
const RANK_PROJECT_AGENTS = 200;
const RANK_RUNTIME = 250;
const RANK_CUSTOM = 300;
const RANK_USER_DSH = 400;
const RANK_OPENAI_CUSTOM = 400;
const RANK_SKILL_MARKET = 450;
const RANK_USER_AGENTS = 500;
const RANK_BUNDLED = 600;
/** 预设包名：其 `skills/` 目录即 DSH 的自定义技能根。 */
const PRESET_PACKAGE = "@deepseek-ai/dsh-agent-preset/package.json";
/** 探测一个目录是否存在；权限类错误按不存在处理，不阻断页面。 */
function directoryExists(path) {
	try {
		return existsSync(path);
	} catch {
		return false;
	}
}
/**
* 解析基准的候选来源，按可靠性从高到低。
*
* 不能用 `process.cwd()` 当兜底：web 实例的 cwd 可能是任意用户目录，
* 从那里解析包名必然失败。
*
* 1. `$DSH_INSTALL_DIR`：显式指定，最可靠，但 launcher 不一定设置；
* 2. `process.argv[1]`：`dsh web` 时它就是 DSH 入口（可能是 bin 软链，取真实路径），
*    与宿主在同一安装树内，实测稳定命中；
* 3. `PATH` 上的 `dsh`：宿主被其他方式启动时（脚本、测试、嵌入）兜底；
* 4. 本模块自身位置：插件与宿主同处一棵 node_modules 树时命中。
*/
function resolveBases() {
	const bases = [];
	const configured = process.env.DSH_INSTALL_DIR?.trim();
	if (configured !== void 0 && configured !== "") bases.push({
		base: configured,
		origin: "$DSH_INSTALL_DIR"
	});
	const entry = process.argv[1];
	if (entry !== void 0 && entry !== "") {
		const real = realpathOf(entry);
		if (real !== void 0) bases.push({
			base: real,
			origin: "DSH 入口文件"
		});
	}
	for (const directory of (process.env.PATH ?? "").split(delimiter)) {
		if (directory === "") continue;
		const real = realpathOf(join(directory, "dsh"));
		if (real !== void 0) {
			bases.push({
				base: real,
				origin: "PATH 上的 dsh"
			});
			break;
		}
	}
	bases.push({
		base: fileURLToPath(import.meta.url),
		origin: "插件自身位置"
	});
	return bases;
}
/** 取一个存在的路径的真实形式；不存在时返回 undefined。 */
function realpathOf(path) {
	try {
		return realpathSync(path);
	} catch {
		return;
	}
}
/**
* 解析预设的 `skills/` 目录。
*
* 预设通过 `customSkillDirs` 指向自己包内的 `skills/`；这里用同样的机制解析，
* 而不是把安装布局写死。逐个基准尝试，全都失败时把实际试过的基准写进原因，
* 便于用户判断是环境问题还是插件问题。
*/
function resolvePresetSkillsDir() {
	const tried = [];
	for (const { base, origin } of resolveBases()) try {
		const manifest = createRequire(base).resolve(PRESET_PACKAGE);
		return { path: join(dirname(manifest), "skills") };
	} catch {
		tried.push(origin);
	}
	return { reason: text$1("root.unresolved.presetNotFound", {
		package: PRESET_PACKAGE,
		tried: tried.join(" / ")
	}) };
}
/** 构造一行来源说明。 */
function rootInfo(path, source, rank, note, resolved) {
	if (resolved.path === void 0) return {
		path,
		source,
		rank,
		note,
		unresolved: resolved.reason ?? text$1("root.unresolved.noDirectoryGeneric")
	};
	return {
		path,
		source,
		rank,
		note,
		resolvedPath: resolved.path,
		exists: directoryExists(resolved.path)
	};
}
/**
* 项目级技能根的候选位置。
*
* `project-dsh` / `project-agents` 由 DSH 扫描，基准是仓库根（从 cwd 向上找到的第一个
* 含 `.git` 的目录）；`openai-project` 是本插件补充的逐层扫描，覆盖 cwd 到仓库根之间
* 的每一层。三者都不能在服务端一次性给出绝对路径（随会话 cwd 变化），所以写成候选
* 写法并由前端提示「按会话解析」。
*/
const PROJECT_ROOT_CANDIDATES = {
	"project-dsh": text$1("root.projectDsh.path"),
	"project-agents": text$1("root.projectAgents.path"),
	"openai-project": text$1("root.openaiProject.path")
};
/**
* `bundled` 来源的真实目录。
*
* 该来源由两部分构成：可选的 `$DSH_BUNDLED_SKILL_DIR`，以及各插件包通过
* `ctx.skills.registerProvider` 注册的内置技能（资源在各包的 `assets/` 下，例如
* `@deepseek-ai/dsh-skill-office`）。后者没有统一目录，因此只在设置了环境变量时
* 给出单一绝对路径，否则如实说明「见技能清单里的真实路径」。
*/
function bundledRoot() {
	const configured = process.env.DSH_BUNDLED_SKILL_DIR?.trim();
	if (configured !== void 0 && configured !== "") return { path: configured };
	return { reason: text$1("root.unresolved.bundled") };
}
/**
* 每个来源标签的完整说明。
*
* 结构服务于界面：`path` 是符号写法，`note` 讲它是什么，`resolved` 给出当前环境的
* 真实目录或无法解析的原因。项目级与运行时来源没有单一的绝对路径，因此
* `resolved` 留空、由 `unresolved` 说明它是随会话变化的。
*/
function sourceRoots(dataDir) {
	const dshHome = resolveDshHome();
	const agentsHome = resolveAgentsHome();
	const preset = resolvePresetSkillsDir();
	const pluginDataDir = dataDir ?? join(dshHome, "prompt-scope");
	return [
		rootInfo(PROJECT_ROOT_CANDIDATES["project-dsh"], "project-dsh", RANK_PROJECT_DSH, text$1("root.projectDsh.note"), { reason: text$1("root.unresolved.sessionRepo") }),
		rootInfo(PROJECT_ROOT_CANDIDATES["openai-project"], "openai-project", RANK_OPENAI_PROJECT, text$1("root.openaiProject.note"), { reason: text$1("root.unresolved.sessionEachLevel") }),
		rootInfo(PROJECT_ROOT_CANDIDATES["project-agents"], "project-agents", RANK_PROJECT_AGENTS, text$1("root.projectAgents.note"), { reason: text$1("root.unresolved.sessionRepo") }),
		rootInfo(text$1("root.runtime.path"), "runtime", RANK_RUNTIME, text$1("root.runtime.note"), { reason: text$1("root.unresolved.noDirectory") }),
		rootInfo(text$1("root.custom.path"), "custom", RANK_CUSTOM, text$1("root.custom.note"), preset),
		rootInfo(text$1("root.userDsh.path"), "user-dsh", RANK_USER_DSH, text$1("root.userDsh.note"), { path: join(dshHome, "skills") }),
		rootInfo(text$1("root.openaiCustom.path"), "openai-custom", RANK_OPENAI_CUSTOM, text$1("root.openaiCustom.note"), { reason: text$1("root.unresolved.customRoots") }),
		rootInfo(text$1("root.userAgents.path"), "user-agents", RANK_USER_AGENTS, text$1("root.userAgents.note"), { path: join(agentsHome, "skills") }),
		rootInfo(text$1("root.skillMarket.path"), "skill-market", RANK_SKILL_MARKET, text$1("root.skillMarket.note"), { path: join(pluginDataDir, "skills") }),
		rootInfo(text$1("root.bundled.path"), "bundled", RANK_BUNDLED, text$1("root.bundled.note"), bundledRoot())
	].sort((left, right) => left.rank - right.rank);
}
/**
* 全部来源标签，按 rank 升序（数值小的先匹配）。
*
* 面板与验收都用它，避免调用方各自排序后顺序不一致。
*
* @returns 来源标签列表。
*/
function skillSourceLabels(dataDir) {
	return sourceRoots(dataDir).sort((left, right) => left.rank - right.rank).map((root) => root.source);
}
/** 每个来源标签的目录说明，按来源名索引。 */
function skillSourceRoots(dataDir) {
	const table = {};
	for (const root of sourceRoots(dataDir)) table[root.source] = root;
	return table;
}
/**
* 全部来源的目录说明，按 rank 升序。
*
* 技能列表按来源分组展示时，组顺序与组内说明都取自这里；返回数组而不是映射，
* 调用方无需再依赖对象的插入顺序。
*
* @returns 按 rank 升序的来源行。
*/
function skillSourceList(dataDir) {
	return sourceRoots(dataDir);
}
/**
* 列出 DSH 提供的技能根（面板「DSH 提供的来源」区）。
*
* 只包含 DSH 自己扫描的根；插件补充的 `openai-*` 与运行时注册的 `runtime` 不在此列，
* 它们出现在「排除来源」里并带同样的目录说明。
*
* @returns 面板展示用的来源行；顺序与 DSH 的优先级一致（先出现的优先）。
*/
function hostSkillRoots(dataDir) {
	return sourceRoots(dataDir).filter((root) => DSH_OWNED_SOURCES.has(root.source));
}
/**
* 由 DSH 提供的来源。
*
* 六个文件系统根由 `skill-filesystem` 扫描；`runtime` 由 `dsh-skill` 的
* 运行时注册通道产生（RUNTIME_PROVIDER / RUNTIME_RANK=250），同样属于 DSH。
* 只有 `openai-*` 与 `skill-market` 是本插件补充发现的。
*/
const DSH_OWNED_SOURCES = /* @__PURE__ */ new Set([
	"project-dsh",
	"project-agents",
	"custom",
	"user-dsh",
	"user-agents",
	"bundled",
	"runtime"
]);
// src/runtime/instruction-roots.ts
/**
* 指令来源表：DSH 到底从哪里读 `AGENTS.md` 这类指令文件。
*
* 与 `host-roots.ts`（技能来源）同一套做法：能解析出真实路径就给真实路径，
* 解析不出来就给候选写法与原因，不留只有名字的裸条目。内容取自宿主
* `@deepseek-ai/dsh-agent-instructions` 的实现（`config.ts` 的默认候选名、
* `files.ts` 的 `discoverInstructionFiles`、`state.ts` 的动态补读）：
*
*   1. user-global：`<dshHome>/AGENTS.md`，然后 `<agentsHome>/AGENTS.md`
*      （两条根同属一个候选组，内容相同只下发一次）；
*   2. 项目链：从 cwd 向上找到第一个含 `.git` 的目录作为仓库根，再从仓库根
*      逐层向下到 cwd，每层先读 `AGENTS.md` / `CLAUDE.md`，再读
*      `AGENTS.local.md` / `CLAUDE.local.md` 覆盖层；
*   3. 会话内动态：模型经 fs 工具读写某个子目录时，补读该目录的同一组候选名；
*   4. 本插件补充：`extraAgentsRoots` 各目录顶层（不递归），DSH 不会读这些位置。
*
* 这里的编号只是**读取序号**（1、2、3…），与另外两套编号无关：
* 技能来源用 skill 注册表的 `rank`（100 起、数值小者胜出），system prompt 段用
* `order`（「顺序值」0 / 3050 / 10200）。宿主 `agent-instructions` 两者都没有——
* 顺序完全由 `discoverInstructionFiles` 的遍历决定——所以不复用、也不仿造这两套数字，
* 免得 100/300 被读成技能 rank、或被读成某个 system 段的顺序值。
*
* @module dsh-prompt-scope/runtime/instruction-roots
*/
/** 构造一条 Host 文案引用，交给客户端按当前语言从 locale 字典求值。 */
function text(key) {
	return { key };
}
/**
* 读取序号（1 起的连续整数，与 `docs/development-guide.md` §3.1 的「读取序号」一致）。
*
* 不是 rank、不是顺序值：见本模块开头的说明。
*/
const STEP_USER_DSH = 1;
const STEP_USER_AGENTS = 2;
const STEP_PROJECT = 3;
const STEP_SESSION_NESTED = 4;
const STEP_PLUGIN_EXTRA = 5;
/** 宿主的基础候选名（`DEFAULT_INSTRUCTION_FILE_CANDIDATES`）。 */
const HOST_FILE_NAMES = ["AGENTS.md", "CLAUDE.md"];
/** 宿主的本地覆盖候选名（`DEFAULT_LOCAL_INSTRUCTION_FILE_CANDIDATES`）。 */
const HOST_LOCAL_FILE_NAMES = ["AGENTS.local.md", "CLAUDE.local.md"];
/** 项目链每层实际读的候选名：基础文件在前，`.local` 覆盖层在后。 */
const PROJECT_FILE_NAMES = [...HOST_FILE_NAMES, ...HOST_LOCAL_FILE_NAMES];
/** 本插件补充目录读取的候选名；与宿主的默认基础候选一致，不含 `.local`。 */
const PLUGIN_FILE_NAMES = HOST_FILE_NAMES;
/** 项目级与动态来源都无法在服务端给出固定绝对路径，统一的解释。 */
const PROJECT_UNRESOLVED = text("instruction.unresolved.project");
/** 探测路径是否存在；权限类错误按不存在处理，不阻断页面。 */
function pathExists(path) {
	try {
		return existsSync(path);
	} catch {
		return false;
	}
}
/** 构造一行指令来源。 */
function sourceInfo(spec) {
	const base = {
		source: spec.source,
		step: spec.step,
		path: spec.path,
		files: [...spec.files],
		owner: spec.owner,
		note: spec.note
	};
	if (spec.resolvedPath === void 0) return {
		...base,
		unresolved: spec.unresolved ?? text("instruction.unresolved.noPath")
	};
	return {
		...base,
		resolvedPath: spec.resolvedPath,
		exists: pathExists(spec.resolvedPath)
	};
}
/**
* 全部指令来源，按读取序号升序。
*
* @returns 面板展示用的来源行。
*/
function instructionSourceList() {
	const dshHome = resolveDshHome();
	const agentsHome = resolveAgentsHome();
	return [
		sourceInfo({
			source: "user-dsh",
			step: STEP_USER_DSH,
			path: text("instruction.userDsh.path"),
			files: ["AGENTS.md"],
			owner: "host",
			note: text("instruction.userDsh.note"),
			resolvedPath: join(dshHome, "AGENTS.md")
		}),
		sourceInfo({
			source: "user-agents",
			step: STEP_USER_AGENTS,
			path: text("instruction.userAgents.path"),
			files: ["AGENTS.md"],
			owner: "host",
			note: text("instruction.userAgents.note"),
			resolvedPath: join(agentsHome, "AGENTS.md")
		}),
		sourceInfo({
			source: "project",
			step: STEP_PROJECT,
			path: text("instruction.project.path"),
			files: PROJECT_FILE_NAMES,
			owner: "host",
			note: text("instruction.project.note"),
			unresolved: PROJECT_UNRESOLVED
		}),
		sourceInfo({
			source: "session-nested",
			step: STEP_SESSION_NESTED,
			path: text("instruction.sessionNested.path"),
			files: PROJECT_FILE_NAMES,
			owner: "host",
			note: text("instruction.sessionNested.note"),
			unresolved: text("instruction.unresolved.sessionNested")
		}),
		sourceInfo({
			source: "plugin-extra",
			step: STEP_PLUGIN_EXTRA,
			path: text("instruction.pluginExtra.path"),
			files: PLUGIN_FILE_NAMES,
			owner: "plugin",
			note: text("instruction.pluginExtra.note"),
			unresolved: text("instruction.unresolved.pluginExtra")
		})
	];
}
// src/runtime/inspect.ts
/** 段来源推断。 */
function sectionSource(name) {
	if (name === "prompt-scope:profile") return "prompt-scope";
	if (name.startsWith("plugin:")) {
		const plugin = name.slice(7).split(":")[0];
		return plugin === "" ? "plugin" : `plugin:${plugin}`;
	}
	if (name.startsWith("mcp:")) return `mcp:${name.slice(4)}`;
	if (name.startsWith("deployment:")) return "deployment";
	if (name.startsWith("harness:")) return "harness";
	if (name.startsWith("tool:")) return `tool:${name.slice(5)}`;
	if (name.startsWith("web:")) return "web";
	if (name.startsWith("plan:")) return "plan";
	return "host";
}
/** 段是否允许用户在预览面板里停用（只有本插件段可编辑）。 */
function sectionReadonly(name) {
	return name !== PROFILE_SECTION;
}
/**
* 技能目录项：宿主可见的技能（global + Agent 预设层）+ 插件补充发现的目录技能。
*
* 宿主那部分走 `runtime.globalSkills(agent, ...)`，与 mask provider 用同一套读取函数，
* 避免"面板列到的"与"能开关的"出现两套口径。没有活跃 Agent（配置页）时走
* `runtime.hostSkillsGlobalView`，按默认 Agent 预设的 scope 读取，保证预设
* `customSkillDirs`（如 dsh-doc）同样出现在列表里。
*/
async function skillsCatalog(runtime, agent, cwd) {
	const effective = agent === void 0 ? void 0 : runtime.effective(agent).config;
	const enabledOf = (name) => effective === void 0 ? true : isSkillEnabled(effective.skills, name);
	const disabledSources = runtime.skillSources().disabledSkillSources;
	const hosted = agent === void 0 ? await runtime.hostSkillsGlobalView(cwd) : await runtime.globalSkills(agent, cwd);
	const hostedNames = new Set(hosted.map((summary) => summary.name));
	const items = hosted.filter((summary) => !disabledSources.includes(summary.source)).map((summary) => ({
		name: summary.name,
		description: summary.description,
		source: summary.source,
		provider: summary.provider,
		...summary.path !== void 0 ? { path: summary.path } : {},
		...summary.whenToUse !== void 0 ? { whenToUse: summary.whenToUse } : {},
		modelInvocable: summary.invocation.modelInvocable,
		userInvocable: summary.invocation.userInvocable,
		enabled: enabledOf(summary.name)
	}));
	for (const skill of runtime.customSkills(cwd)) {
		if (hostedNames.has(skill.name)) continue;
		if (disabledSources.includes(skill.source)) continue;
		items.push({
			name: skill.name,
			description: skill.description,
			source: skill.source,
			provider: "prompt-scope:skills",
			path: skill.path,
			...skill.whenToUse !== void 0 ? { whenToUse: skill.whenToUse } : {},
			modelInvocable: skill.modelInvocable,
			userInvocable: skill.userInvocable,
			enabled: enabledOf(skill.name)
		});
	}
	return items.sort((left, right) => left.name.localeCompare(right.name));
}
/**
* MCP 目录：从全局工具名与全局装配的 instructions 段推断 server 与工具。
*
* 非 `mcp__` 的宿主工具按名字首段聚成伪 server `plugin:<组名>`：宿主不提供
* 「工具属于哪个插件」的元数据，首段是唯一能自动推导的分组依据
*（`mcp_connector_*` 一组、`read_file` 一组、无下划线的 `shell` 自成一组）。
*
* @param runtime - 会话运行时。
* @param agent - 查看者；缺省时按“全部启用”展示。
* @param options.includeExcluded - 是否返回已被全局排除的组（管理页需要，会话面板不需要）。
* @returns server 列表。
*/
async function mcpCatalog(runtime, agent, options = {}) {
	const ctx = runtime.context();
	const excluded = runtime.disabledPluginToolSources();
	const includeExcluded = options.includeExcluded === true;
	const servers = /* @__PURE__ */ new Map();
	const ensure = (server) => {
		let entry = servers.get(server);
		if (entry === void 0) {
			entry = {
				toolNames: /* @__PURE__ */ new Map(),
				hasSection: false
			};
			servers.set(server, entry);
		}
		return entry;
	};
	/** 伪 server：由工具名首段聚合出的插件工具组（没有 instructions 段）。 */
	const ensurePlugin = (server, group) => {
		const entry = ensure(server);
		entry.kind = "plugin";
		entry.group = group;
		return entry;
	};
	const toolNames = agent === void 0 ? ctx.tools.getAll().map((definition) => definition.name) : runtime.mcpToolDefinitions(agent).map((definition) => definition.name);
	for (const name of toolNames) {
		const parsed = SessionRuntime.parseMcpToolName(name);
		if (parsed !== void 0) {
			ensure(parsed.server).toolNames.set(parsed.raw, {
				name: parsed.raw,
				publicName: name,
				enabled: true
			});
			continue;
		}
		if (name.startsWith("pscope_")) continue;
		const group = pluginToolGroupOf(name);
		if (group === void 0) continue;
		if (!includeExcluded && excluded.includes(group)) continue;
		ensurePlugin(pluginToolServer(group), group).toolNames.set(name, {
			name,
			publicName: name,
			enabled: true
		});
	}
	try {
		const assembly = agent === void 0 ? await ctx.systemPrompt.assemble() : await ctx.systemPrompt.assemble({
			scope: agent,
			agent
		});
		for (const section of assembly.sections) {
			if (!section.name.startsWith("mcp:")) continue;
			const server = mcpSectionServer(section.name);
			if (server === void 0) continue;
			ensure(server).hasSection = true;
		}
	} catch {}
	const effective = agent === void 0 ? void 0 : runtime.effective(agent).config;
	const items = [];
	for (const [server, entry] of servers) {
		const groupExcluded = entry.group !== void 0 && excluded.includes(entry.group);
		const serverEnabled = groupExcluded ? false : effective === void 0 ? true : entry.group !== void 0 ? isPluginGroupEnabled(effective.pluginTools, entry.group) : runtime.isServerEnabledForAgent(agent, effective, server);
		const tools = [...entry.toolNames.values()].map((tool) => ({
			...tool,
			enabled: groupExcluded ? false : effective === void 0 ? true : runtime.isToolEnabledForAgent(agent, effective, tool.publicName, excluded)
		})).sort((left, right) => left.name.localeCompare(right.name));
		items.push({
			name: server,
			enabled: serverEnabled,
			connected: entry.hasSection || tools.length > 0,
			tools,
			...entry.kind === void 0 ? {} : { kind: entry.kind },
			...entry.group === void 0 ? {} : { group: entry.group }
		});
	}
	return items.sort((left, right) => left.name.localeCompare(right.name));
}
/**
* 系统提示词预览（**只含 system 段**）。
*
* 指令文件（`AGENTS.md` / `CLAUDE.md`）是 durable user 消息，与 system prompt 是两个
* 独立对象，不混进这里——由 `preview.instructions`（`SessionRuntime.previewInstructions`）单独预览。
*
* @param runtime - 会话运行时。
* @param agent - 目标会话的活跃 Agent。
* @param override - 可选的段落文本覆盖（编辑时预演）。
* @param options - 段过滤：项目 MCP 的开关还是草稿时，排除保存后会断开的 server 段。
* @returns 段落元数据与渲染全文。
*/
async function previewPrompt(runtime, agent, override, options) {
	const assembly = await runtime.context().systemPrompt.assemble({
		scope: options?.assembleScope ?? agent,
		agent
	});
	const hidden = new Set(options?.hiddenMcpServers ?? []);
	const overriddenSections = (override?.profileText === void 0 ? assembly.sections : assembly.sections.map((section) => section.name === "prompt-scope:profile" ? {
		...section,
		text: override.profileText
	} : section)).filter((section) => {
		const server = mcpSectionServer(section.name);
		return server === void 0 || !hidden.has(server);
	}).map((section) => {
		if (section.name !== "mcp-resource-servers" || hidden.size === 0) return section;
		const text = filterMcpResourceSection(section.text, (server) => !hidden.has(server));
		return text === section.text ? section : {
			...section,
			text
		};
	});
	const sections = overriddenSections.map((section) => {
		const order = section.order;
		return {
			name: section.name,
			...typeof order === "number" ? { order } : {},
			source: sectionSource(section.name),
			text: section.text,
			chars: section.text.length,
			tokens: estimateTokens(section.text),
			enabled: true,
			readonly: sectionReadonly(section.name)
		};
	});
	let rendered;
	try {
		const unchanged = hidden.size === 0 && override?.profileText === void 0;
		rendered = renderPrompt(unchanged ? assembly : {
			...assembly,
			sections: overriddenSections
		});
	} catch {
		rendered = overriddenSections.map((section) => section.text).join("\n\n");
	}
	return {
		sections,
		rendered,
		chars: rendered.length,
		tokens: estimateTokens(rendered)
	};
}
// src/runtime/tool-scan.ts
const IDENT_START = /[A-Za-z_$]/;
const IDENT_PART = /[A-Za-z0-9_$]/;
const TOOL_NAME = /^[A-Za-z0-9_]+$/;
/** 工具声明对象才有的字段；普通 `name`/`description` 记录不构成工具声明。 */
const TOOL_SPEC_KEYS = /* @__PURE__ */ new Set([
	"parameters",
	"inputSchema",
	"execute",
	"buildScript",
	"output"
]);
/** 这些关键字后面的 `/` 开始正则字面量，而不是除号。 */
const REGEX_KEYWORDS = /* @__PURE__ */ new Set([
	"return",
	"typeof",
	"instanceof",
	"in",
	"of",
	"new",
	"delete",
	"void",
	"throw",
	"case",
	"do",
	"else",
	"yield",
	"await"
]);
/** 读一个引号/模板字面量；模板含 `${` 时不可作静态名。 */
function readQuoted(text, start) {
	const quote = text[start];
	const content = [];
	let dynamic = false;
	let i = start + 1;
	while (i < text.length) {
		const ch = text[i];
		if (ch === "\\") {
			const escaped = text[i + 1];
			if (escaped === void 0) break;
			content.push(escaped);
			i += 2;
			continue;
		}
		if (ch === quote) return {
			value: content.join(""),
			dynamic,
			next: i + 1
		};
		if (quote === "`" && ch === "$" && text[i + 1] === "{") dynamic = true;
		content.push(ch);
		i += 1;
	}
	return {
		value: content.join(""),
		dynamic,
		next: text.length
	};
}
/** 前一个 token 是否允许 `/` 开始正则字面量。 */
function canStartRegex(tokens) {
	const prev = tokens[tokens.length - 1];
	if (prev === void 0) return true;
	if (prev.kind === "ident") return REGEX_KEYWORDS.has(prev.value);
	if (prev.kind !== "punct") return false;
	return !")]}.".includes(prev.value);
}
/** 跳过正则字面量（含 flags）。 */
function skipRegex(text, start) {
	let i = start + 1;
	let inClass = false;
	while (i < text.length) {
		const ch = text[i];
		if (ch === "\\") {
			i += 2;
			continue;
		}
		if (ch === "\n") return i;
		if (ch === "[") inClass = true;
		else if (ch === "]") inClass = false;
		else if (ch === "/" && !inClass) {
			i += 1;
			while (i < text.length && /[A-Za-z]/.test(text[i])) i += 1;
			return i;
		}
		i += 1;
	}
	return i;
}
/** 轻量词法切分：跳过注释、字符串与正则，保留标识符、字符串值与标点。 */
function tokenize(text) {
	const tokens = [];
	let i = 0;
	while (i < text.length) {
		const ch = text[i];
		if (/\s/.test(ch)) {
			i += 1;
			continue;
		}
		if (ch === "/" && text[i + 1] === "/") {
			const end = text.indexOf("\n", i);
			if (end < 0) break;
			i = end + 1;
			continue;
		}
		if (ch === "/" && text[i + 1] === "*") {
			const end = text.indexOf("*/", i + 2);
			if (end < 0) break;
			i = end + 2;
			continue;
		}
		if (ch === "\"" || ch === "'" || ch === "`") {
			const quoted = readQuoted(text, i);
			tokens.push({
				kind: quoted.dynamic ? "other" : "string",
				value: quoted.value
			});
			i = quoted.next;
			continue;
		}
		if (ch === "/" && canStartRegex(tokens)) {
			i = skipRegex(text, i);
			tokens.push({
				kind: "other",
				value: "/"
			});
			continue;
		}
		if (IDENT_START.test(ch)) {
			let j = i + 1;
			while (j < text.length && IDENT_PART.test(text[j])) j += 1;
			tokens.push({
				kind: "ident",
				value: text.slice(i, j)
			});
			i = j;
			continue;
		}
		if (/[0-9]/.test(ch)) {
			let j = i + 1;
			while (j < text.length && /[0-9A-Za-z_.]/.test(text[j])) j += 1;
			tokens.push({
				kind: "other",
				value: text.slice(i, j)
			});
			i = j;
			continue;
		}
		tokens.push({
			kind: "punct",
			value: ch
		});
		i += 1;
	}
	return tokens;
}
/** 读取一个对象字面量的顶层属性，判断它是否像工具声明。 */
function readToolSpec(tokens, openBrace) {
	let depth = 0;
	let name;
	let hasDescription = false;
	let hasToolKey = false;
	for (let i = openBrace; i < tokens.length; i += 1) {
		const tok = tokens[i];
		if (tok.kind === "punct") {
			if (tok.value === "{" || tok.value === "[" || tok.value === "(") depth += 1;
			else if (tok.value === "}" || tok.value === "]" || tok.value === ")") {
				depth -= 1;
				if (depth === 0) break;
			}
			continue;
		}
		if (depth !== 1 || tok.kind !== "ident") continue;
		const before = tokens[i - 1];
		if (before?.value !== "{" && before?.value !== ",") continue;
		if (tok.value === "get" && tokens[i + 1]?.kind === "ident" && tokens[i + 1].value === "description") {
			hasDescription = true;
			continue;
		}
		const colon = tokens[i + 1];
		const value = tokens[i + 2];
		if (colon?.value !== ":") continue;
		if (tok.value === "name" && value?.kind === "string" && TOOL_NAME.test(value.value)) name = value.value;
		else if (tok.value === "description" && value?.kind === "string") hasDescription = true;
		else if (TOOL_SPEC_KEYS.has(tok.value)) hasToolKey = true;
	}
	return name !== void 0 && hasDescription && hasToolKey ? name : void 0;
}
/**
* 提取一段 JS 文本里的工具声明名。
*
* @param text - 包内 JS 文本。
* @returns 工具名；动态拼装或非字面量的名字不返回。
*/
function scanToolNames(text) {
	const tokens = tokenize(text);
	const found = /* @__PURE__ */ new Set();
	for (let i = 0; i < tokens.length; i += 1) {
		if (tokens[i]?.kind !== "punct" || tokens[i].value !== "{") continue;
		const before = tokens[i - 1];
		if (!(before?.value === "(" || before?.value === "," || before?.value === "=" || before?.kind === "ident" && before.value === "return")) continue;
		const name = readToolSpec(tokens, i);
		if (name !== void 0) found.add(name);
	}
	return [...found];
}
// src/runtime/plugin-inventory.ts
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
/** 包清单缓存：profile 与安装目录在运行中基本不变，不必每次打开面板都扫盘。 */
const CACHE_TTL_MS = 3e4;
let cache;
/** 包内 JS 文本缓存：同一轮里多个工具组会反复查同一批包。 */
const textCache = /* @__PURE__ */ new Map();
/** DSH 工具目录的「工具名 → 包名」映射缓存。 */
let catalogCache;
/** 已安装包源码扫描出的「工具名 → 包名」缓存。 */
let staticOwnersCache;
/**
* 列出已安装包：profile 插件 + DSH 发行版自带包。
*
* 同一包在多个 profile 里出现时只保留第一份：展示用途下安装目录取任一 profile
* 的真实路径都成立。
*
* @returns 去重后的包，按包名排序。
*/
function listInstalledPlugins() {
	if (cache !== void 0 && Date.now() - cache.at < CACHE_TTL_MS) return cache.items;
	const found = /* @__PURE__ */ new Map();
	for (const item of scanProfiles()) found.set(item.packageName, item);
	for (const item of scanDshInstall()) if (!found.has(item.packageName)) found.set(item.packageName, item);
	const items = [...found.values()].sort((left, right) => left.packageName.localeCompare(right.packageName));
	cache = {
		at: Date.now(),
		items
	};
	return items;
}
/** 扫描 `$DSH_HOME/profiles` 下所有 profile 的 bundle 清单。 */
function scanProfiles() {
	const profilesDir = join(resolveDshHome(), "profiles");
	if (!existsSync(profilesDir)) return [];
	const found = [];
	const seen = /* @__PURE__ */ new Set();
	for (const profile of safeList(profilesDir)) {
		const profileDir = join(profilesDir, profile);
		const manifest = readJson(join(profileDir, "package.json"));
		for (const packageName of readBundles(manifest)) {
			if (seen.has(packageName)) continue;
			const dir = profilePackageDir(profileDir, packageName);
			if (dir === void 0) continue;
			const pkg = readJson(join(dir, "package.json"));
			if (pkg === void 0) continue;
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
function scanDshInstall() {
	const root = dshPackageDir();
	if (root === void 0) return [];
	const scopeDir = join(root, "node_modules", "@deepseek-ai");
	const found = [];
	for (const name of safeList(scopeDir)) {
		if (name.startsWith("dsh-client-")) continue;
		const packageName = `@deepseek-ai/${name}`;
		const dir = join(scopeDir, name);
		const pkg = readJson(join(dir, "package.json"));
		if (pkg === void 0) continue;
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
function profilePackageDir(profileDir, packageName) {
	const direct = join(profileDir, "node_modules", packageName);
	if (existsSync(join(direct, "package.json"))) return direct;
	const pnpmDir = join(profileDir, "node_modules", ".pnpm");
	const prefix = `${packageName.replace("/", "+")}@`;
	for (const entry of safeList(pnpmDir)) {
		if (!entry.startsWith(prefix)) continue;
		const dir = join(pnpmDir, entry, "node_modules", packageName);
		if (existsSync(join(dir, "package.json"))) return dir;
	}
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
function dshPackageDir() {
	const starts = [];
	const argv = process.argv[1];
	if (typeof argv === "string" && argv !== "") try {
		starts.push(realpathSync(argv));
	} catch {
		starts.push(argv);
	}
	starts.push(join(dirname(process.execPath), "..", "lib", "node_modules", "@deepseek-ai", "dsh"));
	for (const start of starts) {
		const found = findDshPackage(start);
		if (found !== void 0) return found;
	}
}
/** 从文件或目录向上找 `@deepseek-ai/dsh` 包根。 */
function findDshPackage(start) {
	let dir = start;
	try {
		if (statSync(start).isFile()) dir = dirname(start);
	} catch {
		dir = dirname(start);
	}
	for (let depth = 0; depth < 8; depth += 1) {
		if (readJson(join(dir, "package.json"))?.name === "@deepseek-ai/dsh") return dir;
		const parent = dirname(dir);
		if (parent === dir) break;
		dir = parent;
	}
}
/** 组装包信息。 */
function toInstalled(packageName, dir, pkg, origin) {
	return {
		packageName,
		...typeof pkg.version === "string" ? { version: pkg.version } : {},
		...typeof pkg.description === "string" ? { description: pkg.description } : {},
		path: dir,
		origin
	};
}
/** 读目录项；不可读时返回空列表。 */
function safeList(dir) {
	try {
		return readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
	} catch {
		return [];
	}
}
/** 读 JSON 对象；文件缺失、损坏或不是对象时返回 undefined。 */
function readJson(file) {
	try {
		const value = JSON.parse(readFileSync(file, "utf8"));
		return typeof value === "object" && value !== null && !Array.isArray(value) ? value : void 0;
	} catch {
		return;
	}
}
/** 从 profile 清单的 `dsh.profile.bundles` 取包名列表。 */
function readBundles(manifest) {
	const dsh = manifest?.dsh;
	if (typeof dsh !== "object" || dsh === null) return [];
	const profile = dsh.profile;
	if (typeof profile !== "object" || profile === null) return [];
	const bundles = profile.bundles;
	if (!Array.isArray(bundles)) return [];
	return bundles.filter((item) => typeof item === "string" && item !== "");
}
/**
* 包名/组名的规范化键：去掉 scope 与 `dsh-` 前缀，只保留小写字母数字。
*
* `@deepseek-ai/dsh-tool-mcp` → `toolmcp`，`dsh-mcp-connector` → `mcpconnector`，
* `mcp_connector` → `mcpconnector`。
*/
function pluginKeyOf(value) {
	return value.toLowerCase().replace(/^@[^/]+\//, "").replace(/^dsh-/, "").replace(/[^a-z0-9]/g, "");
}
/** 包内 JS 文本（`lib` / `dist` / `src` 下两层，总量上限 4 MB）。 */
function packageText(dir) {
	const cached = textCache.get(dir);
	if (cached !== void 0) return cached;
	let text = "";
	for (const rootName of [
		"lib",
		"dist",
		"src"
	]) {
		const root = join(dir, rootName);
		if (!existsSync(root)) continue;
		for (const file of jsFiles(root, 2)) {
			try {
				text += readFileSync(file, "utf8");
			} catch {}
			if (text.length > 4e6) break;
		}
		if (text.length > 4e6) break;
	}
	textCache.set(dir, text);
	return text;
}
/** 递归收集 JS 文件。 */
function jsFiles(dir, depth) {
	const out = [];
	let entries;
	try {
		entries = readdirSync(dir, { withFileTypes: true });
	} catch {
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
function staticToolOwners(packages) {
	const candidates = packages.filter((pkg) => pkg.origin === "profile");
	const signature = candidates.map((pkg) => `${pkg.packageName}@${pkg.path}`).join("|");
	if (staticOwnersCache !== void 0 && staticOwnersCache.signature === signature && Date.now() - staticOwnersCache.at < CACHE_TTL_MS) return staticOwnersCache.owners;
	const ownersByName = /* @__PURE__ */ new Map();
	for (const pkg of candidates) {
		const text = packageText(pkg.path);
		if (text === "") continue;
		for (const name of scanToolNames(text)) {
			const existing = ownersByName.get(name);
			if (existing === void 0) ownersByName.set(name, pkg.packageName);
			else if (existing !== pkg.packageName) ownersByName.set(name, null);
		}
	}
	const owners = /* @__PURE__ */ new Map();
	for (const [name, owner] of ownersByName) if (owner !== null) owners.set(name, owner);
	staticOwnersCache = {
		at: Date.now(),
		signature,
		owners
	};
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
function dshToolCatalog() {
	if (catalogCache !== void 0) return catalogCache.size === 0 ? void 0 : catalogCache;
	const root = dshPackageDir();
	if (root === void 0) {
		catalogCache = /* @__PURE__ */ new Map();
		return;
	}
	let text = "";
	for (const file of ["docs/tool-catalog.md", "docs/tool-catalog.zh.md"]) try {
		text = readFileSync(join(root, file), "utf8");
		break;
	} catch {}
	const map = /* @__PURE__ */ new Map();
	for (const line of text.split("\n")) {
		if (!line.startsWith("| `@")) continue;
		const cells = line.split("|").map((cell) => cell.trim());
		const packageName = cells[1]?.replaceAll("`", "");
		if (packageName === void 0 || !packageName.startsWith("@deepseek-ai/")) continue;
		for (const match of cells[2]?.matchAll(/`([^`]+)`/g) ?? []) map.set(match[1], packageName);
	}
	catalogCache = map;
	return map.size === 0 ? void 0 : map;
}
/** 包名是否像工具包（`@deepseek-ai/dsh-tool-*` / `-tool-`）。 */
function isToolPackage(pkg) {
	return pkg.packageName.includes("-tool-") || pkg.packageName.endsWith("-tool");
}
/**
* 包名里不构成领域的通用词：出现在包名中不代表该包提供了同名工具。
*
* `apply_patch` 这类工具名很容易被 `dsh-app` 的 `app` 抢走，
* `session` 这类词又会让 `blender_session` 误配到 `dsh-session`。
*/
const GENERIC_WORDS = /* @__PURE__ */ new Set([
	"dsh",
	"plugin",
	"plugins",
	"bundle",
	"bundles",
	"app",
	"apps",
	"tool",
	"tools",
	"client",
	"ui",
	"extension",
	"extensions",
	"server",
	"servers"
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
function domainWordsOf(packageName) {
	return packageName.replace(/^@[^/]+\//, "").split(/[-_.+@/]+/).map((word) => word.toLowerCase()).filter((word) => word.length >= 4 && !GENERIC_WORDS.has(word));
}
/** 词字符判定。 */
function isWordChar(char) {
	return char !== "" && /[A-Za-z0-9_]/.test(char);
}
/** 文本里是否出现独立词（前后不是字母/数字/下划线）。 */
function containsToken(text, token) {
	let from = 0;
	for (;;) {
		const index = text.indexOf(token, from);
		if (index < 0) return false;
		const before = index === 0 ? "" : text[index - 1] ?? "";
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
function matchInstalledPlugin(group, tools, packages, provenance) {
	if (provenance !== void 0) for (const name of tools) {
		const packageName = provenance.packageOf(name);
		if (packageName === void 0) continue;
		const hit = packages.find((pkg) => pkg.packageName === packageName);
		if (hit !== void 0) return hit;
	}
	const catalog = dshToolCatalog();
	if (catalog !== void 0) for (const name of tools) {
		const packageName = catalog.get(name);
		if (packageName === void 0) continue;
		const hit = packages.find((pkg) => pkg.packageName === packageName);
		if (hit !== void 0) return hit;
	}
	const key = pluginKeyOf(group);
	if (key.length >= 3) {
		const exact = packages.find((pkg) => pluginKeyOf(pkg.packageName) === key);
		if (exact !== void 0) return exact;
		const aligned = packages.find((pkg) => {
			const normalized = pluginKeyOf(pkg.packageName);
			if (normalized.length < 4 || GENERIC_WORDS.has(normalized)) return false;
			return key.startsWith(normalized) || normalized.startsWith(key);
		});
		if (aligned !== void 0) return aligned;
	}
	const firstSegments = new Set(tools.map((name) => pluginKeyOf(name.split("_")[0] ?? "")).filter((segment) => segment.length >= 4));
	if (firstSegments.size > 0) {
		const byDomain = packages.find((pkg) => pkg.origin === "profile" && domainWordsOf(pkg.packageName).some((word) => firstSegments.has(word)));
		if (byDomain !== void 0) return byDomain;
	}
	if (tools.length === 0) return void 0;
	return packages.filter(isToolPackage).find((pkg) => {
		const text = packageText(pkg.path);
		return text !== "" && tools.some((name) => containsToken(text, name));
	});
}
/** 收集当前宿主可见的插件工具来源。 */
function pluginToolSources(runtime, packages = listInstalledPlugins(), definitions) {
	const excluded = new Set(runtime.disabledPluginToolSources());
	const groups = /* @__PURE__ */ new Map();
	for (const definition of definitions ?? runtime.context().tools.getAll()) {
		const name = definition.name;
		if (name.startsWith("mcp__") || name.startsWith("pscope_")) continue;
		const group = pluginToolGroupOf(name);
		if (group === void 0) continue;
		const bucket = groups.get(group) ?? [];
		bucket.push({
			name,
			description: typeof definition.description === "string" ? definition.description : ""
		});
		groups.set(group, bucket);
	}
	const captured = runtime.toolProvenance?.();
	const staticOwners = staticToolOwners(packages);
	const provenance = captured === void 0 && staticOwners.size === 0 ? void 0 : { packageOf: (name) => captured?.packageOf(name) ?? staticOwners.get(name) };
	const sources = /* @__PURE__ */ new Map();
	for (const [group, tools] of groups) {
		const sorted = tools.sort((left, right) => left.name.localeCompare(right.name));
		const plugin = matchInstalledPlugin(group, sorted.map((tool) => tool.name), packages, provenance);
		const key = plugin?.packageName ?? `runtime:${group}`;
		const entry = sources.get(key) ?? {
			...plugin === void 0 ? {} : { plugin },
			groups: []
		};
		entry.groups.push({
			group,
			excluded: excluded.has(group),
			tools: sorted
		});
		sources.set(key, entry);
	}
	const items = [...sources.entries()].map(([key, entry]) => ({
		key,
		...entry.plugin === void 0 ? {} : { plugin: entry.plugin },
		builtin: entry.plugin === void 0,
		excluded: entry.groups.every((group) => group.excluded),
		groups: entry.groups.sort((left, right) => left.group.localeCompare(right.group))
	}));
	const rankOf = (item) => {
		if (item.plugin === void 0) return 2;
		return item.plugin.origin === "dsh" ? 1 : 0;
	};
	return items.sort((left, right) => {
		const byRank = rankOf(left) - rankOf(right);
		if (byRank !== 0) return byRank;
		return left.key.localeCompare(right.key);
	});
}
// src/runtime/ops.ts
/**
* 运行时 op：会话状态、能力目录、提示词预览、数据清理。
*
* 与 store 的 CRUD op（`src/ops/**`）互补；两边都注册到同一个 op 表。
*
* @module dsh-prompt-scope/runtime/ops
*/
/** 字符串参数校验。 */
function readString$1(args, key, options = {}) {
	const value = args[key];
	if (value === void 0 || value === null) {
		if (options.required === true) throw new OpError("bad-request", `缺少参数 ${key}`);
		return;
	}
	if (typeof value !== "string") throw new OpError("bad-request", `参数 ${key} 必须是字符串`);
	if (value.length > (options.max ?? 4096)) throw new OpError("bad-request", `参数 ${key} 过长`);
	if (options.allowAbsolutePath === true && !isAbsolute(value)) throw new OpError("bad-request", `参数 ${key} 必须是绝对路径`);
	return value;
}
/** 会话 id 参数。 */
function readSessionId(args) {
	return readString$1(args, "sessionId", {
		required: true,
		max: 200
	});
}
/**
* 读取可选的草稿方案参数。
*
* @returns `undefined`＝调用方没提供（保持旧行为）；`null`＝切回继承；字符串＝显式方案。
*/
function readOptionalPlanId(args) {
	if (args.planId === void 0) return void 0;
	if (args.planId === null) return null;
	const raw = readString$1(args, "planId", { max: 100 }) ?? "";
	return raw === "" ? null : raw;
}
/** 字符串数组校验。 */
function readStringArray(value, field, maxItems = 500, maxLength = 200) {
	if (value === void 0) return [];
	if (!Array.isArray(value)) throw new OpError("bad-request", `${field} 必须是字符串数组`);
	if (value.length > maxItems) throw new OpError("bad-request", `${field} 条目过多`);
	return value.map((item) => {
		if (typeof item !== "string" || item.length === 0 || item.length > maxLength) throw new OpError("bad-request", `${field} 含非法条目`);
		return item;
	});
}
/** 字符串映射校验。 */
function readStringMap(value, field) {
	if (value === void 0) return {};
	if (!isPlainObject(value)) throw new OpError("bad-request", `${field} 必须是对象`);
	const output = {};
	for (const [key, items] of Object.entries(value)) output[key] = readStringArray(items, `${field}.${key}`);
	return output;
}
/** 启用模式校验。 */
function readMode(value, field) {
	if (value === "all" || value === "only") return value;
	throw new OpError("bad-request", `${field} 必须是 "all" 或 "only"`);
}
/** overrides 入参校验。 */
function readOverrides(value) {
	if (value === void 0) return {};
	if (!isPlainObject(value)) throw new OpError("bad-request", "overrides 必须是对象");
	const output = {};
	if (value.promptAppend !== void 0) {
		if (value.promptAppend === null) output.promptAppend = null;
		else if (typeof value.promptAppend === "string" && value.promptAppend.length <= 2e5) output.promptAppend = value.promptAppend;
		else throw new OpError("bad-request", "overrides.promptAppend 非法");
	}
	if (value.skills !== void 0) {
		if (!isPlainObject(value.skills)) throw new OpError("bad-request", "overrides.skills 必须是对象");
		output.skills = {
			...value.skills.mode !== void 0 ? { mode: readMode(value.skills.mode, "overrides.skills.mode") } : {},
			...value.skills.enabled !== void 0 ? { enabled: readStringArray(value.skills.enabled, "overrides.skills.enabled") } : {},
			...value.skills.disabled !== void 0 ? { disabled: readStringArray(value.skills.disabled, "overrides.skills.disabled") } : {}
		};
	}
	if (value.agentsMd !== void 0) {
		if (!isPlainObject(value.agentsMd)) throw new OpError("bad-request", "overrides.agentsMd 必须是对象");
		output.agentsMd = { ...value.agentsMd.disabled !== void 0 ? { disabled: readStringArray(value.agentsMd.disabled, "overrides.agentsMd.disabled") } : {} };
	}
	if (value.mcp !== void 0) {
		if (!isPlainObject(value.mcp)) throw new OpError("bad-request", "overrides.mcp 必须是对象");
		output.mcp = {
			...value.mcp.mode !== void 0 ? { mode: readMode(value.mcp.mode, "overrides.mcp.mode") } : {},
			...value.mcp.servers !== void 0 ? { servers: readStringArray(value.mcp.servers, "overrides.mcp.servers") } : {},
			...value.mcp.disabled !== void 0 ? { disabled: readStringArray(value.mcp.disabled, "overrides.mcp.disabled") } : {},
			...value.mcp.disabledTools !== void 0 ? { disabledTools: readStringMap(value.mcp.disabledTools, "overrides.mcp.disabledTools") } : {},
			...value.mcp.knownTools !== void 0 ? { knownTools: readStringMap(value.mcp.knownTools, "overrides.mcp.knownTools") } : {}
		};
	}
	if (value.projectMcp !== void 0) {
		if (!isPlainObject(value.projectMcp)) throw new OpError("bad-request", "overrides.projectMcp 必须是对象");
		const project = value.projectMcp;
		output.projectMcp = {
			root: readString$1(project, "root", {
				required: true,
				max: 4096,
				allowAbsolutePath: true
			}),
			fileHash: readString$1(project, "fileHash", {
				required: true,
				max: 64
			}),
			started: readStringArray(project.started, "overrides.projectMcp.started", 50, 32),
			connected: readStringArray(project.connected, "overrides.projectMcp.connected", 50, 32)
		};
	}
	if (value.pluginTools !== void 0) {
		if (!isPlainObject(value.pluginTools)) throw new OpError("bad-request", "overrides.pluginTools 必须是对象");
		output.pluginTools = {
			...value.pluginTools.mode !== void 0 ? { mode: readMode(value.pluginTools.mode, "overrides.pluginTools.mode") } : {},
			...value.pluginTools.groups !== void 0 ? { groups: readStringArray(value.pluginTools.groups, "overrides.pluginTools.groups") } : {},
			...value.pluginTools.disabled !== void 0 ? { disabled: readStringArray(value.pluginTools.disabled, "overrides.pluginTools.disabled") } : {},
			...value.pluginTools.disabledTools !== void 0 ? { disabledTools: readStringMap(value.pluginTools.disabledTools, "overrides.pluginTools.disabledTools") } : {}
		};
	}
	return output;
}
/**
* 读取可选的人设档案绑定参数。
*
* @returns `undefined`＝调用方没提供；`null`＝不指定、跟随上层；字符串＝显式档案。
*/
function readOptionalPromptId(args, key = "promptId") {
	if (args[key] === void 0) return void 0;
	if (args[key] === null) return null;
	const raw = readString$1(args, key, { max: 100 }) ?? "";
	return raw === "" ? null : raw;
}
/** 校验人设档案存在且未删除。 */
function assertPromptSelectable(store, promptId) {
	if (promptId === null) return;
	const prompt = store.getPrompt(promptId);
	if (prompt === void 0 || prompt.deletedAt !== void 0) throw new OpError("not-found", `人设档案不存在或已删除：${promptId}`);
}
/** 列出会话相关层。 */
function layersOfSession(store, sessionId, cwd) {
	const globalLayer = store.getLayer("global", "global");
	const workspace = cwd === void 0 ? void 0 : store.getLayer("workspace", workspaceKey(cwd));
	const session = store.getLayer("session", sessionId);
	return {
		...session !== null && session !== void 0 ? { session } : {},
		...workspace !== null && workspace !== void 0 ? { workspace } : {},
		...globalLayer !== null && globalLayer !== void 0 ? { global: globalLayer } : {}
	};
}
/** 层预演的固定口径说明：只含本插件贡献的段。 */
const LAYER_PREVIEW_NOTE = "只含本插件贡献的段；宿主装配（技能目录、MCP 段等）不在此预览";
/**
* 无 Agent 的层预演：按该层已保存配置（可带草稿覆盖）投射本插件贡献的提示词段。
*
* 不注册 scope、不写会话层、不读会话快照；`effective` 供界面展示「跟随 / 覆盖」后的
* 选择结果。只渲染人设三位置——技能目录、MCP 段与指令文件属于宿主装配，不在预览内。
*
* @param store - 存储层。
* @param scope - 目标层作用域。
* @param layer - 已保存的层记录。
* @param cwdArg - 调用方指定的 cwd（工作区层缺省用层里记录的 cwd）。
* @param draft - 未保存的草稿覆盖（整块字段替换）。
* @param draftPromptId - 未保存的草稿人设档案；`undefined`＝用层里已保存的值。
*/
function previewLayer(store, scope, layer, key, cwdArg, draft, draftPromptId) {
	const saved = layer ?? {
		scope,
		key,
		planId: null,
		promptId: null,
		overrides: {},
		updatedAt: (/* @__PURE__ */ new Date()).toISOString()
	};
	const mergedLayer = {
		...saved,
		...draftPromptId !== void 0 ? { promptId: draftPromptId } : {},
		...draft === void 0 ? {} : { overrides: {
			...saved.overrides,
			...draft
		} }
	};
	const global = scope === "global" ? mergedLayer : store.getLayer("global", "global") ?? void 0;
	const workspace = scope === "workspace" ? mergedLayer : void 0;
	const effective = mergeEffective({
		...global === void 0 ? {} : { global },
		...workspace === void 0 ? {} : { workspace },
		getPlan: (id) => store.getPlan(id)
	});
	const cwd = scope === "workspace" ? cwdArg ?? mergedLayer.cwd ?? "" : cwdArg ?? "";
	const prompt = effective.promptId === null ? void 0 : store.getPrompt(effective.promptId);
	const vars = {
		cwd,
		model: "",
		provider: "",
		session: "",
		workspace: "",
		date: (/* @__PURE__ */ new Date()).toISOString().slice(0, 10)
	};
	const parts = prompt === void 0 || prompt.deletedAt !== void 0 ? [] : placementPreviewSections(prompt.placement, prompt.body, "", (text) => renderTemplate(text, vars));
	const text = parts.map((part) => part.text).filter((part) => part.trim() !== "").join("\n\n");
	return {
		mode: "layer",
		sections: parts.map((part) => ({
			name: part.name,
			order: part.order,
			source: "prompt-scope",
			text: part.text,
			chars: part.text.length,
			tokens: estimateTokens(part.text),
			enabled: true,
			readonly: false
		})),
		rendered: text,
		chars: text.length,
		tokens: estimateTokens(text),
		effective,
		note: LAYER_PREVIEW_NOTE,
		...layer === null ? { unsaved: true } : {}
	};
}
/**
* 项目 MCP 的预览说明：临时连接了哪些 server、哪些连不上、哪些保存后会断开。
*
* 临时连接会执行项目声明的本地命令（装配结束即断开、不写配置），必须在预览里写明；
* 保存后才会断开、因此被排除的段同样要说明，否则用户会以为预览漏了内容。
*/
function projectMcpPreviewNote(preview) {
	const parts = [];
	if (preview.connected.length > 0) parts.push(`为展示 MCP 段，预览临时连接了项目 MCP：${preview.connected.join("、")}（装配结束已断开，不写配置）。`);
	if (preview.failed.length > 0) parts.push(`项目 MCP 预览连接失败：${preview.failed.map((item) => `${item.name}（${item.message}）`).join("；")}。`);
	if (preview.hidden.length > 0) parts.push(`保存后会断开：${preview.hidden.join("、")}；预览已排除它们的 MCP 段。`);
	return parts.length === 0 ? void 0 : parts.join(" ");
}
/** 注册运行时 op。 */
function registerRuntimeOps(registry, deps) {
	const { runtime, store, config } = deps;
	const assertWritable = () => {
		if (config.locked) throw new OpError("locked", "插件处于只读模式（locked=true），写操作被拒绝");
	};
	/**
	* 项目 MCP 的连接状态属于会话能力的一部分：会话开始后与提示词、技能、MCP 名单
	* 一样定型，不允许再改连。
	*/
	const assertSessionUnfrozen = (sessionId) => {
		if (!runtime.isFrozen(sessionId)) return;
		throw new OpError("locked", "本会话已开始对话，项目 MCP 的连接状态已锁定；如需不同配置，请新建会话。");
	};
	registry.register("overview", async () => {
		const agents = runtime.liveAgents();
		const presence = await runtime.sessionPresence();
		const marked = markOrphanSessionLayers(store.listLayers(), presence);
		return {
			plugin: "dsh-prompt-scope",
			dataDir: deps.dataDir,
			locked: config.locked,
			promptMode: config.promptMode,
			agents: agents.map((agent) => ({
				sessionId: String(agent.id),
				cwd: runtime.cwdOf(agent),
				bound: runtime.isBound(agent)
			})),
			bound: agents.filter((agent) => runtime.isBound(agent)).length,
			layers: marked.layers,
			/** 无主会话层 id；界面据此渲染「已删除的会话」分组。 */
			orphaned: marked.orphaned,
			/** `unknown` 表示无法读取会话清单，本次不做孤儿判定。 */
			reconcile: presence.known ? "ok" : "unknown"
		};
	});
	registry.register("session.agents", () => ({ items: runtime.liveAgents().map((agent) => {
		const effective = runtime.effective(agent);
		return {
			sessionId: String(agent.id),
			cwd: effective.cwd,
			planId: effective.config.sources.planId,
			bound: runtime.isBound(agent)
		};
	}) }));
	registry.register("session.state", (args) => {
		const sessionId = readSessionId(args);
		const frozen = runtime.isFrozen(sessionId);
		const agent = runtime.liveAgentOf(sessionId);
		if (agent === void 0) {
			const cwd = readString$1(args, "cwd", { max: 4096 });
			return {
				active: false,
				bound: false,
				frozen,
				layers: layersOfSession(store, sessionId, cwd)
			};
		}
		const effective = runtime.effective(agent);
		return {
			active: true,
			bound: runtime.isBound(agent),
			frozen,
			sessionId,
			cwd: effective.cwd,
			prompt: effective.prompt ?? null,
			effective: effective.config,
			layers: layersOfSession(store, sessionId, effective.cwd)
		};
	});
	registry.register("session.set", async (args) => {
		assertWritable();
		const sessionId = readSessionId(args);
		if (runtime.isFrozen(sessionId)) throw new OpError("locked", "本会话已开始对话，配置已锁定，不能再修改。如需不同配置，请新建会话。");
		const planId = args.planId === null || args.planId === void 0 ? null : readString$1(args, "planId", {
			required: true,
			max: 100
		});
		const promptId = readOptionalPromptId(args) ?? null;
		assertPromptSelectable(store, promptId);
		const overrides = readOverrides(args.overrides);
		if (planId !== null && store.getPlan(planId) === void 0) throw new OpError("not-found", `能力方案不存在：${planId}`);
		const agent = runtime.liveAgentOf(sessionId);
		if (agent !== void 0) {
			const layer = runtime.setSessionLayer(agent, planId, promptId, overrides);
			runtime.refreshSnapshot(agent, planId, planId !== null && Object.keys(overrides).length > 0);
			runtime.refreshSession(sessionId);
			const effective = runtime.effective(agent).config;
			runtime.notifyClientSkillCatalog(sessionId, effective.sources.planId);
			await runtime.projectMcp.awaitPending(agent);
			return {
				layer,
				effective
			};
		}
		const cwd = readString$1(args, "cwd", { max: 4096 });
		const layer = runtime.setSessionLayerOffline(sessionId, planId, promptId, overrides, cwd);
		runtime.notifyClientSkillCatalog(sessionId, planId);
		return { layer };
	});
	registry.register("session.reset", (args) => {
		assertWritable();
		const sessionId = readSessionId(args);
		if (runtime.isFrozen(sessionId)) throw new OpError("locked", "本会话已开始对话，配置已锁定，不能恢复默认。如需不同配置，请新建会话。");
		store.clearLayer("session", sessionId);
		runtime.refreshSession(sessionId);
		runtime.notifyClientSkillCatalog(sessionId, null);
		return { ok: true };
	});
	/**
	* 清理已删除会话留下的会话层（软删除进回收站）。
	*
	* 与 `session.reset` 的区别：这里**不受冻结限制**——冻结保护的是活跃会话已定型的配置，
	* 而会话已经不存在；但必须在 Host 侧重算会话清单，确认目标确实无主，
	* 不能相信客户端传来的标记（会话可能在两次请求之间被恢复）。
	*/
	registry.register("session.prune", async (args) => {
		assertWritable();
		const sessionIds = readStringArray(args.sessionIds, "sessionIds", 500, 200);
		if (sessionIds.length === 0) throw new OpError("bad-request", "至少提供一个会话 id");
		const presence = await runtime.sessionPresence(true);
		if (!presence.known) throw new OpError("unavailable", "暂时无法读取宿主会话清单，不能确认哪些配置已无主；请稍后重试。");
		const live = new Set(runtime.liveAgents().map((agent) => String(agent.id)));
		const cleaned = [];
		const skipped = [];
		for (const sessionId of sessionIds) {
			if (live.has(sessionId)) {
				skipped.push({
					sessionId,
					reason: "running"
				});
				continue;
			}
			if (presence.ids.has(sessionId)) {
				skipped.push({
					sessionId,
					reason: "exists"
				});
				continue;
			}
			if (!store.moveLayerToTrash("session", sessionId)) {
				skipped.push({
					sessionId,
					reason: "missing"
				});
				continue;
			}
			cleaned.push(sessionId);
		}
		runtime.invalidateSessionPresence();
		return {
			cleaned,
			skipped
		};
	});
	registry.register("session.prepare", (args) => {
		assertWritable();
		const cwd = readString$1(args, "cwd", {
			required: true,
			max: 4096,
			allowAbsolutePath: true
		});
		const planId = args.planId === null || args.planId === void 0 ? null : readString$1(args, "planId", { max: 100 });
		const promptId = readOptionalPromptId(args) ?? null;
		assertPromptSelectable(store, promptId);
		const overrides = readOverrides(args.overrides);
		if (planId !== null && store.getPlan(planId) === void 0) throw new OpError("not-found", `能力方案不存在：${planId}`);
		const token = `pending-${String(Date.now())}-${Math.random().toString(36).slice(2, 10)}`;
		return { item: runtime.prepareSelection({
			cwd,
			planId,
			promptId,
			overrides,
			token
		}) };
	});
	registry.register("session.pending", () => ({ items: runtime.pendingSelections() }));
	registry.register("settings.get", () => {
		const effective = runtime.skillSources();
		const stored = store.getSkillSettings();
		const skillMarkets = mergeDefaultSkillMarkets(stored?.skillMarkets ?? []);
		const settings = stored === null ? {
			skillRoots: [],
			agentsRoots: [],
			disabledSkillSources: [],
			disabledInstructionSources: [],
			disabledPluginToolSources: [],
			projectMcp: { enabled: false },
			skillMarkets,
			updatedAt: ""
		} : {
			...stored,
			skillMarkets
		};
		return {
			deployment: {
				extraSkillRoots: [...config.extraSkillRoots],
				extraAgentsRoots: [...config.extraAgentsRoots],
				disabledSkillSources: [...config.disabledSkillSources],
				disabledInstructionSources: [...config.disabledInstructionSources]
			},
			settings,
			effective,
			hostRoots: hostSkillRoots(deps.dataDir),
			knownSources: skillSourceLabels(deps.dataDir),
			sourceRoots: skillSourceRoots(deps.dataDir),
			instructionSources: instructionSourceList()
		};
	});
	registry.register("settings.save", (args) => {
		assertWritable();
		const item = store.saveSkillSettings(args);
		runtime.refreshAllSkillCatalogs();
		return {
			settings: item,
			effective: runtime.skillSources()
		};
	});
	registry.register("catalog.skills", async (args) => {
		const sessionId = readString$1(args, "sessionId", { max: 200 });
		const agent = sessionId === void 0 ? void 0 : runtime.liveAgentOf(sessionId);
		if (sessionId !== void 0 && agent === void 0) throw new OpError("not-active", `会话不在运行中：${sessionId}`);
		const cwd = agent !== void 0 ? runtime.cwdOf(agent) : readString$1(args, "cwd", {
			max: 4096,
			allowAbsolutePath: true
		}) ?? resolveDshHome();
		return {
			items: await skillsCatalog(runtime, agent, cwd),
			cwd,
			sources: skillSourceList(deps.dataDir)
		};
	});
	registry.register("catalog.plugin-tools", async () => ({ items: pluginToolSources(runtime, listInstalledPlugins(), await runtime.allToolDefinitions()) }));
	registry.register("catalog.mcp", async (args) => {
		const sessionId = readString$1(args, "sessionId", { max: 200 });
		const cwd = readString$1(args, "cwd", {
			max: 4096,
			allowAbsolutePath: true
		});
		const agent = sessionId === void 0 ? void 0 : runtime.liveAgentOf(sessionId);
		if (sessionId !== void 0 && agent === void 0) throw new OpError("not-active", `会话不在运行中：${sessionId}`);
		const servers = await mcpCatalog(runtime, agent, { includeExcluded: agent === void 0 });
		const project = agent === void 0 && cwd !== void 0 ? runtime.projectMcp.viewForCwd(cwd) : void 0;
		return {
			servers,
			ptc: agent !== void 0 && runtime.isPtcSession(agent),
			...project === void 0 ? {} : { project }
		};
	});
	registry.register("mcp.discovery", (args) => {
		const sessionId = readString$1(args, "sessionId", { max: 200 });
		if (sessionId === void 0) {
			const cwd = readString$1(args, "cwd", {
				required: true,
				max: 4096,
				allowAbsolutePath: true
			});
			return { discovery: runtime.projectMcp.viewForCwd(cwd) };
		}
		const agent = runtime.liveAgentOf(sessionId);
		if (agent === void 0) throw new OpError("not-active", `会话不在运行中：${sessionId}`);
		return { discovery: runtime.projectMcp.view(agent, readOptionalPlanId(args)) };
	});
	registry.register("mcp.discovery.retry", async (args) => {
		assertWritable();
		const sessionId = readSessionId(args);
		const agent = runtime.liveAgentOf(sessionId);
		if (agent === void 0) throw new OpError("not-active", `会话不在运行中：${sessionId}`);
		assertSessionUnfrozen(sessionId);
		const names = readStringArray(args.names, "names", 50, 32);
		if (names.length === 0) throw new OpError("bad-request", "names 不能为空");
		await runtime.projectMcp.retry(agent, names);
		return { discovery: runtime.projectMcp.view(agent) };
	});
	registry.register("catalog.agents", async (args) => {
		const sessionId = readString$1(args, "sessionId", { max: 200 });
		const cwd = readString$1(args, "cwd", {
			max: 4096,
			allowAbsolutePath: true
		});
		const disabled = args.disabled === void 0 ? [] : readStringArray(args.disabled, "disabled", 500, 4096);
		const agent = sessionId === void 0 ? void 0 : runtime.liveAgentOf(sessionId);
		if (sessionId !== void 0 && agent === void 0) throw new OpError("not-active", `会话不在运行中：${sessionId}`);
		if (agent !== void 0) return { items: await runtime.agentsFileItems(agent) };
		const root = cwd ?? resolveDshHome();
		return { items: await runtime.agentsFileItemsForCwd(root, disabled) };
	});
	registry.register("preview.prompt", async (args) => {
		const previewScope = readString$1(args, "scope", { max: 20 });
		if (previewScope !== void 0) {
			if (previewScope !== "global" && previewScope !== "workspace") throw new OpError("bad-request", "scope 只支持 global / workspace");
			const cwdArg = readString$1(args, "cwd", {
				max: 4096,
				allowAbsolutePath: true
			});
			const keyArg = readString$1(args, "key", { max: 200 });
			const key = keyArg === void 0 || keyArg === "" ? previewScope === "workspace" ? cwdArg === void 0 ? "" : workspaceKey(cwdArg) : "global" : keyArg;
			if (key === "") throw new OpError("bad-request", "工作区层预览需要 key 或 cwd");
			const draft = args.draft === void 0 || args.draft === null ? void 0 : readOverrides(args.draft);
			const draftPromptId = readOptionalPromptId(args, "draftPromptId");
			return previewLayer(store, previewScope, store.getLayer(previewScope, key) ?? null, key, cwdArg, draft, draftPromptId);
		}
		const sessionId = readString$1(args, "sessionId", { max: 200 });
		const promptId = args.promptId === void 0 || args.promptId === null ? void 0 : readString$1(args, "promptId", { max: 100 });
		const append = args.append === void 0 || args.append === null ? void 0 : readString$1(args, "append", { max: 2e5 });
		const draftPlanId = args.planId === void 0 || args.planId === null ? void 0 : readString$1(args, "planId", { max: 100 });
		const draft = args.draft === void 0 || args.draft === null ? void 0 : readOverrides(args.draft);
		const draftPromptId = readOptionalPromptId(args, "draftPromptId");
		const draftProjectMcp = args.projectMcp === void 0 ? void 0 : readStringArray(args.projectMcp, "projectMcp", 50, 32);
		const isDraftPreview = draft !== void 0 || draftPlanId !== void 0 || draftPromptId !== void 0;
		if (isDraftPreview && sessionId === void 0) throw new OpError("bad-request", "草稿预览需要 sessionId");
		if (sessionId === void 0) {
			if (promptId === void 0) throw new OpError("bad-request", "预览需要 sessionId 或 promptId");
			const prompt = store.getPrompt(promptId);
			if (prompt === void 0 || prompt.deletedAt !== void 0) throw new OpError("not-found", `人设档案不存在或已删除：${promptId}`);
			const vars = {
				cwd: readString$1(args, "cwd", {
					max: 4096,
					allowAbsolutePath: true
				}) ?? process.cwd(),
				model: "",
				provider: "",
				session: "",
				workspace: "",
				date: (/* @__PURE__ */ new Date()).toISOString().slice(0, 10)
			};
			const parts = placementPreviewSections(prompt.placement, prompt.body, append ?? "", (text) => renderTemplate(text, vars));
			const text = parts.map((part) => part.text).filter((part) => part.trim() !== "").join("\n\n");
			return {
				mode: "prompt-only",
				sections: parts.map((part) => ({
					name: part.name,
					order: part.order,
					source: "prompt-scope",
					text: part.text,
					chars: part.text.length,
					tokens: estimateTokens(part.text),
					enabled: true,
					readonly: false
				})),
				rendered: text,
				chars: text.length,
				tokens: estimateTokens(text),
				effective: null
			};
		}
		const agent = runtime.liveAgentOf(sessionId);
		if (agent === void 0) throw new OpError("not-active", "预览需要该会话正在运行");
		if (!runtime.isBound(agent)) throw new OpError("not-bound", "会话在运行，但本插件尚未接管该会话，真实装配暂不可预览");
		const effective = runtime.effective(agent);
		let overrideText;
		if (promptId !== void 0 || append !== void 0) {
			const selected = promptId === void 0 ? void 0 : store.getPrompt(promptId);
			if (promptId !== void 0 && (selected === void 0 || selected.deletedAt !== void 0)) throw new OpError("not-found", `人设档案不存在或已删除：${promptId}`);
			const body = selected === void 0 ? effective.prompt?.body ?? "" : selected.body;
			const tail = append !== void 0 ? append : effective.config.promptAppend;
			const vars = runtime.templateVars(agent, effective.cwd);
			overrideText = [renderTemplate(body, vars), tail.trim() === "" ? "" : renderTemplate(tail, vars)].filter((part) => part.trim() !== "").join("\n\n");
		}
		const runPreview = (hidden, assembleScope) => previewPrompt(runtime, agent, overrideText === void 0 ? {} : { profileText: overrideText }, {
			...hidden.length === 0 ? {} : { hiddenMcpServers: hidden },
			...assembleScope === void 0 ? {} : { assembleScope }
		});
		const preview = isDraftPreview ? await runtime.withDraftConfig(agent, draftPlanId, draftPromptId, draft, () => runtime.projectMcp.withPreviewServers(agent, draftProjectMcp, runPreview)) : {
			result: await runPreview([], void 0),
			connected: [],
			failed: [],
			hidden: []
		};
		const effectiveConfig = effective.config;
		const note = projectMcpPreviewNote(preview);
		return {
			...preview.result,
			mode: "session",
			effective: effectiveConfig,
			...note === void 0 ? {} : { note }
		};
	});
	registry.register("preview.instructions", async (args) => {
		const sessionId = readString$1(args, "sessionId", { max: 200 });
		const disabled = args.disabled === void 0 ? void 0 : readStringArray(args.disabled, "disabled", 500, 4096);
		if (sessionId === void 0) {
			const cwd = readString$1(args, "cwd", {
				max: 4096,
				allowAbsolutePath: true
			}) ?? resolveDshHome();
			return runtime.previewInstructionsForCwd(cwd, disabled);
		}
		const agent = runtime.liveAgentOf(sessionId);
		if (agent === void 0) throw new OpError("not-active", `会话不在运行中：${sessionId}`);
		return runtime.previewInstructions(agent, disabled);
	});
	registry.register("data.purge", (args) => {
		assertWritable();
		if (args.confirm !== "DELETE") throw new OpError("bad-request", "清理数据需要 confirm: 'DELETE'");
		store.purgeAll();
		runtime.refreshAllSkillCatalogs();
		return { ok: true };
	});
}
// src/runtime/skill-market.ts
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
/** 技能名合法性（kebab-case）。 */
const SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
/** 单个技能目录 / SKILL.md / 下载包的上限。 */
const LIMITS = {
	/** SKILL.md 最大字节数。 */
	skillFileBytes: 2097152,
	/** 单个技能全部文件最大字节数。 */
	skillTotalBytes: 16777216,
	/** 单个技能最大文件数。 */
	skillFiles: 400,
	/** 一个技能库里最多发现的技能数。 */
	libraryEntries: 500,
	/** 技能库递归扫描最大深度。 */
	libraryDepth: 5,
	/** 市场 JSON 响应最大字节数。 */
	indexBytes: 8388608,
	/** 市场技能下载 JSON 最大字节数。 */
	downloadBytes: 25165824,
	/** 描述展示长度上限。 */
	descriptionLength: 2e3
};
/** 安装记录文件名。 */
const INSTALL_FILE = "skill-installs.json";
/** 安装目录名（位于插件数据目录下）。 */
const SKILLS_DIR_NAME = "skills";
/** 单次网络请求超时（毫秒）。 */
const FETCH_TIMEOUT_MS = 2e4;
/** GitHub 目录结果缓存时长（毫秒）。 */
const GITHUB_CACHE_TTL_MS = 3e5;
/** skills.sh 榜单每个远端页的条数（该 API 固定为 200）。 */
const SKILLS_SH_REMOTE_PAGE_SIZE = 200;
/** skills.sh 搜索一次最多返回的条目数。 */
const SKILLS_SH_SEARCH_LIMIT = 200;
/** 目录分页默认与上限。 */
const DEFAULT_PAGE_SIZE = 10;
const MAX_PAGE_SIZE = 200;
/** skills.sh 榜单页缓存时长（毫秒）。 */
const SKILLS_SH_CACHE_TTL_MS = 3e5;
/** 市场业务错误；路由层按 `code` 原样返回给 Client。 */
var SkillMarketError = class extends Error {
	code;
	constructor(code, message) {
		super(message);
		this.name = "SkillMarketError";
		this.code = code;
	}
};
/** 把完整列表切成一页；页码与每页条数由调用方校验。 */
function paginateItems(items, page, pageSize) {
	const offset = (page - 1) * pageSize;
	const sliced = items.slice(offset, offset + pageSize);
	return {
		items: sliced,
		total: items.length,
		hasMore: offset + sliced.length < items.length,
		page,
		pageSize
	};
}
/** 解析并校验分页参数。 */
function normalizePage(value) {
	const page = value === void 0 ? 1 : value;
	if (!Number.isInteger(page) || page < 1 || page > 1e5) throw new SkillMarketError("bad-request", "page 必须是正整数");
	return page;
}
/** 解析并校验每页条数。 */
function normalizePageSize(value) {
	const pageSize = value === void 0 ? DEFAULT_PAGE_SIZE : value;
	if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > MAX_PAGE_SIZE) throw new SkillMarketError("bad-request", `pageSize 必须是 1..${String(MAX_PAGE_SIZE)} 的整数`);
	return pageSize;
}
/** 把 GitHub 仓库内的 POSIX 路径逐段编码（保留 `/`）。 */
function encodePath(path) {
	return path.split("/").map((part) => encodeURIComponent(part)).join("/");
}
/** 校验远程文件路径：拒绝绝对路径、`..`、空段与反斜杠。 */
function normalizeRemotePath(path) {
	if (typeof path !== "string" || path === "" || path.includes("\0") || path.includes("\\")) throw new SkillMarketError("bad-request", `文件路径非法：${String(path)}`);
	if (path.startsWith("/") || /^[A-Za-z]:/u.test(path)) throw new SkillMarketError("bad-request", `文件路径不能是绝对路径：${path}`);
	const parts = path.split("/");
	for (const part of parts) if (part === "" || part === "." || part === "..") throw new SkillMarketError("bad-request", `文件路径非法：${path}`);
	const normalized = posix.normalize(path);
	if (normalized === "." || normalized === ".." || normalized.startsWith("../")) throw new SkillMarketError("bad-request", `文件路径非法：${path}`);
	return normalized;
}
/** 校验并解析技能 meta；缺 name/description 时按 `requireDescription` 决定是否丢弃。 */
function parseSkillMeta(text, fallbackName, requireDescription) {
	const { fields } = parseFrontmatter(text);
	const name = (fields.get("name") ?? fallbackName).trim();
	if (!SKILL_NAME.test(name)) return void 0;
	const description = (fields.get("description") ?? "").trim().slice(0, LIMITS.descriptionLength);
	if (requireDescription && description === "") return void 0;
	const version = (fields.get("version") ?? "").trim();
	return {
		name,
		description,
		...version === "" ? {} : { version: version.slice(0, 64) }
	};
}
/** 读取 SKILL.md 元数据；文件过大或读取失败返回 undefined。 */
function readSkillFileMeta(file, fallbackName, requireDescription) {
	try {
		const stat = statSync(file);
		if (!stat.isFile() || stat.size > LIMITS.skillFileBytes) return void 0;
		return parseSkillMeta(readFileSync(file, "utf8"), fallbackName, requireDescription);
	} catch {
		return;
	}
}
/** 限制并发地执行异步映射。 */
async function mapLimit(items, limit, worker) {
	const results = new Array(items.length);
	let next = 0;
	const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
		for (;;) {
			const index = next;
			next += 1;
			if (index >= items.length) return;
			results[index] = await worker(items[index], index);
		}
	});
	await Promise.all(runners);
	return results;
}
/** 收集本地技能目录的文件（跳过隐藏项、符号链接与 node_modules，带大小/数量上限）。 */
function collectLocalFiles(directory, prefix, files, totals) {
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
		if (stat.size > LIMITS.skillFileBytes) throw new SkillMarketError("bad-request", `技能文件过大：${relative}`);
		totals.bytes += stat.size;
		if (totals.bytes > LIMITS.skillTotalBytes) throw new SkillMarketError("bad-request", "技能文件总大小超过上限");
		totals.count += 1;
		if (totals.count > LIMITS.skillFiles) throw new SkillMarketError("bad-request", "技能文件数量超过上限");
		files.set(relative, readFileSync(full));
	}
}
/** 校验安装记录基本形态。 */
function isInstallRecord(value) {
	if (!isPlainObject(value)) return false;
	return typeof value.name === "string" && typeof value.sourceId === "string" && typeof value.sourceName === "string" && (value.kind === "skills-sh" || value.kind === "github" || value.kind === "local") && typeof value.sourceLocation === "string" && typeof value.skillId === "string" && (value.origin === void 0 || typeof value.origin === "string") && (value.contentHash === void 0 || typeof value.contentHash === "string") && typeof value.installedAt === "string" && typeof value.updatedAt === "string";
}
/** Skills 市场服务：持有一个数据目录的目录发现、安装与卸载状态。 */
var SkillMarketService = class {
	deps;
	fetchImpl;
	githubCache = /* @__PURE__ */ new Map();
	skillsShPageCache = /* @__PURE__ */ new Map();
	/** 串行化安装/卸载写入：安装记录是单个 JSON 文件，并发读改写会丢记录。 */
	mutationQueue = Promise.resolve();
	constructor(deps) {
		this.deps = deps;
		this.fetchImpl = deps.fetchImpl ?? globalThis.fetch.bind(globalThis);
	}
	/** 安装目录：`<dataDir>/skills`。 */
	skillsDir() {
		return join(this.deps.dataDir, SKILLS_DIR_NAME);
	}
	/** 读取已安装技能记录；文件缺失或损坏时返回空列表。 */
	readInstallRecords() {
		const raw = readJson$1(join(this.deps.dataDir, INSTALL_FILE), {
			version: 1,
			items: []
		});
		if (!isPlainObject(raw) || !Array.isArray(raw.items)) return [];
		return raw.items.filter(isInstallRecord);
	}
	/** 原子写安装记录（走统一的备份与临时文件机制）。 */
	writeInstallRecords(items) {
		const payload = {
			version: 1,
			items
		};
		atomicWriteJson(join(this.deps.dataDir, INSTALL_FILE), payload, this.deps.maxBackups, { backupRoot: join(this.deps.dataDir, "backups") });
	}
	/** 列出已安装技能（以磁盘上的 SKILL.md 为准，并关联安装记录）。 */
	listInstalled() {
		const root = this.skillsDir();
		let entries;
		try {
			entries = readdirSync(root, { withFileTypes: true });
		} catch {
			return [];
		}
		const records = new Map(this.readInstallRecords().map((record) => [record.name, record]));
		const items = [];
		for (const entry of entries) {
			if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
			const file = join(root, entry.name, "SKILL.md");
			const meta = readSkillFileMeta(file, entry.name, true);
			if (meta === void 0) continue;
			const record = records.get(meta.name) ?? records.get(entry.name);
			items.push({
				name: meta.name,
				description: meta.description,
				path: file,
				...record === void 0 ? {} : {
					sourceId: record.sourceId,
					sourceName: record.sourceName,
					kind: record.kind,
					...record.origin === void 0 ? {} : { origin: record.origin },
					installedAt: record.installedAt
				}
			});
		}
		return items.sort((left, right) => left.name.localeCompare(right.name));
	}
	/** 查询一个来源的目录；结果中的 `installed` 按已安装技能名标记。 */
	async catalog(source, options = {}) {
		const query = (options.query ?? "").trim();
		const page = normalizePage(options.page);
		const pageSize = normalizePageSize(options.pageSize);
		let result;
		if (source.kind === "local") result = paginateItems(this.localCatalog(source, query), page, pageSize);
		else if (source.kind === "github") result = paginateItems(await this.githubCatalog(source, query, options.refresh === true), page, pageSize);
		else if (remoteMarketPlatform(source.location) === "skillsmp") result = await this.skillsMpCatalog(source, query, page, pageSize);
		else if (remoteMarketPlatform(source.location) === "tessl") result = await this.tesslCatalog(query, page, pageSize);
		else result = await this.skillsShCatalog(source, query, page, pageSize, options.refresh === true);
		return {
			...result,
			items: this.markInstalled(result.items, source.id)
		};
	}
	/** 安装一个条目；成功返回最新已安装信息。 */
	async install(source, skillId, options = {}) {
		return this.enqueueMutation(() => this.installUnlocked(source, skillId, options));
	}
	/** 读取一个条目的预览详情：SKILL.md 原文与文件清单，不写入安装目录。 */
	async detail(source, skillId) {
		if (typeof skillId !== "string" || skillId.trim() === "" || skillId.length > 1024) throw new SkillMarketError("bad-request", "缺少或非法的 skillId");
		const id = skillId.trim();
		if (source.kind === "local") return this.detailFromFiles(this.readLocalSkill(source.location, id).files);
		if (source.kind === "github") return await this.readGithubSkillDetail(source, id);
		if (remoteMarketPlatform(source.location) !== "skills-sh") {
			const github = this.githubSkillFromTreeUrl(id);
			return await this.readGithubDirectoryDetail(github.source, github.dir);
		}
		return this.detailFromFiles((await this.readSkillsShSkill(source, id)).files);
	}
	/** 从已读取的文件表组装预览详情。 */
	detailFromFiles(files) {
		const skillFile = files.get("SKILL.md");
		if (skillFile === void 0) throw new SkillMarketError("bad-request", "技能缺少 SKILL.md");
		return {
			skillMd: skillFile.toString("utf8"),
			files: [...files.keys()].sort()
		};
	}
	/** 安装主体；由 {@link enqueueMutation} 串行执行。 */
	async installUnlocked(source, skillId, options) {
		if (typeof skillId !== "string" || skillId.trim() === "" || skillId.length > 1024) throw new SkillMarketError("bad-request", "缺少或非法的 skillId");
		const id = skillId.trim();
		let files;
		let meta;
		let origin;
		let contentHash;
		if (source.kind === "local") {
			const local = this.readLocalSkill(source.location, id);
			files = local.files;
			meta = local.meta;
		} else if (source.kind === "github") {
			const github = await this.readGithubSkill(source, id);
			files = github.files;
			meta = github.meta;
			origin = source.location;
		} else if (remoteMarketPlatform(source.location) !== "skills-sh") {
			const github = this.githubSkillFromTreeUrl(id);
			const read = await this.readGithubDirectorySkill(github.source, github.dir);
			files = read.files;
			meta = read.meta;
			origin = github.source.location;
		} else {
			const remote = await this.readSkillsShSkill(source, id);
			files = remote.files;
			meta = remote.meta;
			origin = remote.origin;
			contentHash = remote.hash;
		}
		return this.writeInstalledSkill(source, id, files, meta, {
			overwrite: options.overwrite === true,
			origin,
			contentHash
		});
	}
	/** 卸载一个由本插件安装的技能。 */
	uninstall(name) {
		return this.enqueueMutation(() => {
			this.uninstallUnlocked(name);
		});
	}
	/** 卸载主体；由 {@link enqueueMutation} 串行执行。 */
	uninstallUnlocked(name) {
		if (!SKILL_NAME.test(name)) throw new SkillMarketError("bad-request", `技能名非法：${name}`);
		const root = this.skillsDir();
		const target = resolve(root, name);
		if (!resolve(target).startsWith(`${resolve(root)}${sep}`)) throw new SkillMarketError("bad-request", `技能路径越界：${name}`);
		const flat = resolve(root, `${name}.md`);
		if (existsSync(target)) rmSync(target, {
			recursive: true,
			force: true
		});
		else if (existsSync(flat)) rmSync(flat, { force: true });
		else throw new SkillMarketError("not-found", `技能未安装：${name}`);
		const records = this.readInstallRecords().filter((record) => record.name !== name);
		this.writeInstallRecords(records);
	}
	/** 把一次安装/卸载排入串行队列；前一次失败不阻断后续操作。 */
	enqueueMutation(work) {
		const next = this.mutationQueue.then(work, work);
		this.mutationQueue = next.then(() => void 0, () => void 0);
		return next;
	}
	/** 标记目录条目是否已安装（按同名技能或同来源 + 条目 id 匹配）。 */
	markInstalled(items, sourceId) {
		const installed = this.listInstalled();
		const byName = new Map(installed.map((item) => [item.name, item]));
		const records = this.readInstallRecords();
		return items.map((item) => {
			const record = records.find((entry) => entry.sourceId === sourceId && entry.skillId === item.id);
			const hit = byName.get(item.name) ?? (record === void 0 ? void 0 : byName.get(record.name));
			if (hit === void 0) return {
				...item,
				installed: false
			};
			return {
				...item,
				installed: true,
				...hit.sourceId === void 0 ? {} : { installedSourceId: hit.sourceId }
			};
		});
	}
	/** 扫描本地库目录；目录不存在时抛错。 */
	localCatalog(source, query) {
		const root = resolve(source.location);
		let stat;
		try {
			stat = statSync(root);
		} catch {
			throw new SkillMarketError("market-unavailable", `本地技能库不可访问：${root}`);
		}
		if (!stat.isDirectory()) throw new SkillMarketError("market-unavailable", `本地技能库不是目录：${root}`);
		const items = [];
		const rootSkill = join(root, "SKILL.md");
		if (existsSync(rootSkill)) {
			const meta = readSkillFileMeta(rootSkill, basename(root), true);
			if (meta !== void 0) items.push({
				id: ".",
				name: meta.name,
				description: meta.description,
				path: ".",
				...meta.version === void 0 ? {} : { version: meta.version }
			});
		} else this.scanLocalLibrary(root, "", 0, items);
		return this.filterLocalItems(items, query);
	}
	/** 递归扫描本地技能库。 */
	scanLocalLibrary(directory, prefix, depth, items) {
		if (depth > LIMITS.libraryDepth || items.length >= LIMITS.libraryEntries) return;
		let entries;
		try {
			entries = readdirSync(directory, { withFileTypes: true }).sort((left, right) => left.name.localeCompare(right.name));
		} catch {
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
					if (meta !== void 0) items.push({
						id: relative,
						name: meta.name,
						description: meta.description,
						path: relative,
						...meta.version === void 0 ? {} : { version: meta.version }
					});
					continue;
				}
				this.scanLocalLibrary(full, relative, depth + 1, items);
				continue;
			}
			if (depth === 0 && entry.isFile() && /\.md$/iu.test(entry.name)) {
				const meta = readSkillFileMeta(full, entry.name.replace(/\.md$/iu, ""), true);
				if (meta !== void 0) items.push({
					id: relative,
					name: meta.name,
					description: meta.description,
					path: relative,
					...meta.version === void 0 ? {} : { version: meta.version }
				});
			}
		}
	}
	/** 按关键字过滤本地目录条目（名称、描述与路径）。 */
	filterLocalItems(items, query) {
		return (query === "" ? items : items.filter((item) => `${item.name}\n${item.description}\n${item.path ?? ""}`.toLowerCase().includes(query.toLowerCase()))).sort((left, right) => left.name.localeCompare(right.name) || left.id.localeCompare(right.id));
	}
	/** 读取本地库中一个技能的全部文件与元数据。 */
	readLocalSkill(rootInput, id) {
		const root = resolve(rootInput);
		const target = resolve(root, id);
		if (target !== root && !target.startsWith(`${root}${sep}`)) throw new SkillMarketError("bad-request", `技能路径越界：${id}`);
		let stat;
		try {
			stat = statSync(target);
		} catch {
			throw new SkillMarketError("not-found", `技能不存在：${id}`);
		}
		const files = /* @__PURE__ */ new Map();
		if (stat.isFile()) {
			if (!/\.md$/iu.test(target)) throw new SkillMarketError("bad-request", `不是技能文件：${id}`);
			if (stat.size > LIMITS.skillFileBytes) throw new SkillMarketError("bad-request", "技能文件过大");
			const content = readFileSync(target);
			const meta = parseSkillMeta(content.toString("utf8"), basename(target).replace(/\.md$/iu, ""), true);
			if (meta === void 0) throw new SkillMarketError("bad-request", `技能定义无效：${id}`);
			files.set("SKILL.md", content);
			return {
				meta,
				files
			};
		}
		if (!stat.isDirectory()) throw new SkillMarketError("bad-request", `技能路径不是目录：${id}`);
		const meta = readSkillFileMeta(join(target, "SKILL.md"), basename(target), true);
		if (meta === void 0) throw new SkillMarketError("bad-request", `技能定义无效：${id}`);
		collectLocalFiles(target, "", files, {
			bytes: 0,
			count: 0
		});
		if (!files.has("SKILL.md")) throw new SkillMarketError("bad-request", `技能缺少 SKILL.md：${id}`);
		return {
			meta,
			files
		};
	}
	/** 解析 GitHub `owner/repo`。 */
	githubRepo(source) {
		const [owner, repo] = source.location.split("/");
		if (owner === void 0 || repo === void 0 || owner === "" || repo === "") throw new SkillMarketError("bad-request", `GitHub 仓库来源非法：${source.location}`);
		return {
			owner,
			repo,
			ref: source.ref ?? "HEAD"
		};
	}
	/** 拉取 GitHub 仓库树（按来源缓存，`refresh` 绕过缓存）。 */
	async githubTree(source, refresh) {
		const cached = this.githubCache.get(source.id);
		if (!refresh && cached !== void 0 && Date.now() - cached.at < GITHUB_CACHE_TTL_MS) return cached;
		const { owner, repo, ref } = this.githubRepo(source);
		const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/${encodeURIComponent(ref)}?recursive=1`;
		const payload = await this.fetchJson(url, LIMITS.indexBytes);
		if (!isPlainObject(payload) || !Array.isArray(payload.tree)) throw new SkillMarketError("market-unavailable", `GitHub 返回了无法识别的仓库树：${source.location}`);
		if (payload.truncated === true) throw new SkillMarketError("market-unavailable", "GitHub 仓库文件树过大（响应被截断）；请在来源的 path 字段指定子目录");
		const entries = [];
		for (const raw of payload.tree) {
			if (!isPlainObject(raw) || typeof raw.path !== "string" || typeof raw.type !== "string") continue;
			entries.push({
				path: raw.path,
				type: raw.type
			});
		}
		const items = await this.githubItems(source, entries);
		const entry = {
			at: Date.now(),
			entries,
			items
		};
		this.githubCache.set(source.id, entry);
		return entry;
	}
	/** 从仓库树中解析技能（读取每个 SKILL.md 的 frontmatter）。 */
	async githubItems(source, entries) {
		const { owner, repo, ref } = this.githubRepo(source);
		const prefix = source.path === void 0 || source.path === "" ? "" : `${source.path.replace(/\/+$/u, "")}/`;
		const candidates = [];
		for (const entry of entries) {
			if (entry.type !== "blob" || !entry.path.endsWith("SKILL.md")) continue;
			if (prefix !== "" && !entry.path.startsWith(prefix)) continue;
			if (entry.path !== "SKILL.md" && !entry.path.endsWith("/SKILL.md")) continue;
			const dir = entry.path === "SKILL.md" ? "." : entry.path.slice(0, -9);
			candidates.push({
				dir,
				file: entry.path
			});
		}
		if (candidates.length > LIMITS.libraryEntries) throw new SkillMarketError("market-unavailable", `仓库技能数量超过上限（${String(LIMITS.libraryEntries)}）；请在来源的 path 字段指定子目录`);
		const rawBase = `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodePath(ref)}`;
		return (await mapLimit(candidates, 6, async (candidate) => {
			const meta = parseSkillMeta(await this.fetchText(`${rawBase}/${encodePath(candidate.file)}`, LIMITS.skillFileBytes, "text/plain"), candidate.dir === "." ? repo : basename(candidate.dir), true);
			if (meta === void 0) return void 0;
			return {
				id: candidate.dir,
				name: meta.name,
				description: meta.description,
				origin: `${owner}/${repo}`,
				path: candidate.dir,
				...meta.version === void 0 ? {} : { version: meta.version }
			};
		})).filter((item) => item !== void 0).sort((left, right) => left.name.localeCompare(right.name) || left.id.localeCompare(right.id));
	}
	/** GitHub 目录查询；按关键字在已解析的条目中过滤。 */
	async githubCatalog(source, query, refresh) {
		const tree = await this.githubTree(source, refresh);
		const lower = query.toLowerCase();
		return lower === "" ? tree.items : tree.items.filter((item) => `${item.name}\n${item.description}\n${item.path ?? ""}`.toLowerCase().includes(lower));
	}
	/** 读取 GitHub 技能目录下全部文件。 */
	async readGithubSkill(source, skillId) {
		const { owner, repo, ref } = this.githubRepo(source);
		const tree = await this.githubTree(source, false);
		const item = tree.items.find((candidate) => candidate.id === skillId);
		if (item === void 0) throw new SkillMarketError("not-found", `GitHub 技能不存在：${skillId}`);
		const dir = item.id;
		const prefix = dir === "." ? "" : `${dir}/`;
		const blobs = tree.entries.filter((entry) => entry.type === "blob" && (dir === "." || entry.path.startsWith(prefix)) && entry.path !== "");
		if (blobs.length > LIMITS.skillFiles) throw new SkillMarketError("bad-request", `技能文件数量超过上限：${skillId}`);
		const rawBase = `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodePath(ref)}`;
		const files = /* @__PURE__ */ new Map();
		let totalBytes = 0;
		await mapLimit(blobs, 6, async (entry) => {
			const relative = normalizeRemotePath(dir === "." ? entry.path : entry.path.slice(prefix.length));
			const buffer = await this.fetchBytes(`${rawBase}/${encodePath(entry.path)}`, LIMITS.skillFileBytes, "application/octet-stream");
			totalBytes += buffer.byteLength;
			if (totalBytes > LIMITS.skillTotalBytes) throw new SkillMarketError("bad-request", `技能总大小超过上限：${skillId}`);
			files.set(relative, buffer);
		});
		return {
			meta: this.metaFromFiles(files, skillId),
			files
		};
	}
	/** 读取 GitHub 技能的预览详情：只抓 SKILL.md，文件清单取自仓库树（不下载全部文件）。 */
	async readGithubSkillDetail(source, skillId) {
		const { owner, repo, ref } = this.githubRepo(source);
		const tree = await this.githubTree(source, false);
		const item = tree.items.find((candidate) => candidate.id === skillId);
		if (item === void 0) throw new SkillMarketError("not-found", `GitHub 技能不存在：${skillId}`);
		const dir = item.id;
		const prefix = dir === "." ? "" : `${dir}/`;
		const blobs = tree.entries.filter((entry) => entry.type === "blob" && entry.path !== "" && (dir === "." || entry.path.startsWith(prefix)));
		if (blobs.length > LIMITS.skillFiles) throw new SkillMarketError("bad-request", `技能文件数量超过上限：${skillId}`);
		const skillEntry = blobs.find((entry) => entry.path === `${prefix}SKILL.md`);
		if (skillEntry === void 0) throw new SkillMarketError("bad-request", `技能缺少 SKILL.md：${skillId}`);
		const rawBase = `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodePath(ref)}`;
		return {
			skillMd: await this.fetchText(`${rawBase}/${encodePath(skillEntry.path)}`, LIMITS.skillFileBytes, "text/plain"),
			files: blobs.map((entry) => normalizeRemotePath(dir === "." ? entry.path : entry.path.slice(prefix.length))).sort()
		};
	}
	/** 把市场条目里的 GitHub 目录地址解析成 GitHub 来源与技能目录（空串表示仓库根）。 */
	githubSkillFromTreeUrl(url) {
		let source;
		try {
			source = normalizeSkillMarketSource({
				kind: "github",
				location: url
			});
		} catch (error) {
			throw new SkillMarketError("bad-request", error instanceof Error ? error.message : String(error));
		}
		return {
			source,
			dir: source.path ?? ""
		};
	}
	/** 技能所在仓库的 raw 文件基础地址（使用来源的 ref，缺省为 HEAD）。 */
	githubRawBase(source) {
		const { owner, repo, ref } = this.githubRepo(source);
		return `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodePath(ref)}`;
	}
	/**
	* 通过 GitHub Contents API 递归列出技能目录下的相对文件路径（不下载内容）。
	*
	* 市场条目已给出精确的技能目录，直接列目录比拉取整个仓库树更可靠：
	* 大型仓库的递归树会截断或超过大小限制。
	*/
	async listGithubDirectory(source, dir) {
		const { owner, repo, ref } = this.githubRepo(source);
		const base = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents`;
		const prefix = dir === "" ? "" : `${dir}/`;
		const files = [];
		const walk = async (path, depth) => {
			if (depth > LIMITS.libraryDepth) throw new SkillMarketError("bad-request", `技能目录层级超过上限：${dir === "" ? "/" : dir}`);
			const url = path === "" ? `${base}?ref=${encodeURIComponent(ref)}` : `${base}/${encodePath(path)}?ref=${encodeURIComponent(ref)}`;
			const payload = await this.fetchJson(url, LIMITS.indexBytes);
			if (!Array.isArray(payload)) throw new SkillMarketError("market-unavailable", `GitHub 目录响应无法识别：${path === "" ? "/" : path}`);
			for (const raw of payload) {
				if (!isPlainObject(raw)) continue;
				const fullPath = typeof raw.path === "string" ? raw.path : "";
				if (fullPath === "") continue;
				if (raw.type === "dir") {
					await walk(fullPath, depth + 1);
					continue;
				}
				if (raw.type !== "file") continue;
				if (files.length >= LIMITS.skillFiles) throw new SkillMarketError("bad-request", `技能文件数量超过上限：${dir === "" ? "/" : dir}`);
				const relative = prefix !== "" && fullPath.startsWith(prefix) ? fullPath.slice(prefix.length) : fullPath;
				files.push(normalizeRemotePath(relative));
			}
		};
		await walk(dir, 0);
		if (files.length === 0) throw new SkillMarketError("not-found", `技能目录为空：${dir === "" ? "/" : dir}`);
		return files.sort();
	}
	/** 列出技能目录并下载全部文件（限文件数、单文件与总大小）。 */
	async readGithubDirectoryFiles(source, dir) {
		const paths = await this.listGithubDirectory(source, dir);
		const rawBase = this.githubRawBase(source);
		const prefix = dir === "" ? "" : `${dir}/`;
		const files = /* @__PURE__ */ new Map();
		let totalBytes = 0;
		for (const relative of paths) {
			const buffer = await this.fetchBytes(`${rawBase}/${encodePath(`${prefix}${relative}`)}`, LIMITS.skillFileBytes, "application/octet-stream");
			totalBytes += buffer.byteLength;
			if (totalBytes > LIMITS.skillTotalBytes) throw new SkillMarketError("bad-request", `技能总大小超过上限：${dir === "" ? "/" : dir}`);
			files.set(relative, buffer);
		}
		return files;
	}
	/** 读取技能目录全部文件并解析元数据（安装用）。 */
	async readGithubDirectorySkill(source, dir) {
		const files = await this.readGithubDirectoryFiles(source, dir);
		const fallbackName = dir === "" ? source.location.split("/")[1] ?? source.location : basename(dir);
		return {
			meta: this.metaFromFiles(files, fallbackName),
			files
		};
	}
	/** 只读取 SKILL.md 与文件清单（预览用，不下载其他文件内容）。 */
	async readGithubDirectoryDetail(source, dir) {
		const files = await this.listGithubDirectory(source, dir);
		if (!files.includes("SKILL.md")) throw new SkillMarketError("bad-request", "技能缺少 SKILL.md");
		const prefix = dir === "" ? "" : `${dir}/`;
		return {
			skillMd: await this.fetchText(`${this.githubRawBase(source)}/${encodePath(`${prefix}SKILL.md`)}`, LIMITS.skillFileBytes, "text/plain"),
			files
		};
	}
	/** SkillsMP 搜索：关键词必填，条目通过 githubUrl 指向 GitHub 技能目录。 */
	async skillsMpCatalog(source, query, page, pageSize) {
		if (query === "") throw new SkillMarketError("bad-request", "SkillsMP 需要输入关键词后搜索");
		const size = Math.min(pageSize, 50);
		const url = new URL("/api/v1/skills/search", source.location);
		url.searchParams.set("q", query.slice(0, 200));
		url.searchParams.set("sortBy", "stars");
		url.searchParams.set("limit", String(size));
		url.searchParams.set("page", String(page));
		const payload = await this.fetchJson(url.toString(), LIMITS.indexBytes);
		if (!isPlainObject(payload) || payload.success !== true || !isPlainObject(payload.data) || !Array.isArray(payload.data.skills)) throw new SkillMarketError("market-unavailable", isPlainObject(payload) && typeof payload.error === "string" ? payload.error : "SkillsMP 返回了无法识别的目录");
		const items = payload.data.skills.map((raw) => this.skillsMpItem(raw)).filter((item) => item !== void 0);
		const pagination = isPlainObject(payload.data.pagination) ? payload.data.pagination : {};
		const total = typeof pagination.total === "number" && Number.isFinite(pagination.total) ? pagination.total : void 0;
		const hasMore = total === void 0 ? pagination.hasNext === true : (page - 1) * size + items.length < total;
		return {
			items,
			...total === void 0 ? {} : { total },
			hasMore,
			page,
			pageSize: size
		};
	}
	/** 把一条 SkillsMP 结果映射成统一目录条目。 */
	skillsMpItem(raw) {
		if (!isPlainObject(raw)) return void 0;
		const name = typeof raw.name === "string" && raw.name.trim() !== "" ? raw.name.trim() : void 0;
		const githubUrl = typeof raw.githubUrl === "string" ? raw.githubUrl.trim() : "";
		if (name === void 0 || githubUrl === "" || githubUrl.length > 1024) return void 0;
		let repo;
		try {
			repo = normalizeSkillMarketSource({
				kind: "github",
				location: githubUrl
			});
		} catch {
			return;
		}
		return {
			id: githubUrl,
			name,
			description: typeof raw.description === "string" ? raw.description.slice(0, LIMITS.descriptionLength) : "",
			origin: repo.location,
			...repo.path === void 0 ? {} : { path: repo.path }
		};
	}
	/** Tessl Registry 搜索：`q` 可留空表示全部技能；条目带 GitHub 来源与 SKILL.md 路径。 */
	async tesslCatalog(query, page, pageSize) {
		const size = Math.min(pageSize, 100);
		const url = new URL("https://api.tessl.io/experimental/search");
		if (query !== "") url.searchParams.set("q", query.slice(0, 500));
		url.searchParams.set("filter[type][eq]", "skill");
		url.searchParams.set("page[number]", String(page));
		url.searchParams.set("page[size]", String(size));
		const payload = await this.fetchJson(url.toString(), LIMITS.indexBytes);
		if (!isPlainObject(payload) || !Array.isArray(payload.data)) throw new SkillMarketError("market-unavailable", "Tessl 返回了无法识别的目录");
		const items = payload.data.map((raw) => this.tesslItem(raw)).filter((item) => item !== void 0);
		const meta = isPlainObject(payload.meta) ? payload.meta : {};
		const pagination = isPlainObject(meta.pagination) ? meta.pagination : {};
		const total = typeof pagination.total === "number" && Number.isFinite(pagination.total) ? pagination.total : void 0;
		const hasMore = total === void 0 ? typeof pagination.pages === "number" ? page < pagination.pages : false : (page - 1) * size + items.length < total;
		return {
			items,
			...total === void 0 ? {} : { total },
			hasMore,
			page,
			pageSize: size
		};
	}
	/** 把一条 Tessl 结果映射成统一目录条目（跳过私有或非 GitHub 来源）。 */
	tesslItem(raw) {
		if (!isPlainObject(raw)) return void 0;
		const attributes = raw.attributes;
		if (!isPlainObject(attributes) || attributes.isPrivate === true) return void 0;
		const name = typeof attributes.name === "string" ? attributes.name.trim() : "";
		const sourceUrl = typeof attributes.sourceUrl === "string" ? attributes.sourceUrl.trim() : "";
		const skillPath = typeof attributes.path === "string" ? attributes.path.trim() : "";
		if (name === "" || sourceUrl === "" || skillPath === "") return void 0;
		let repo;
		try {
			repo = normalizeSkillMarketSource({
				kind: "github",
				location: sourceUrl
			});
		} catch {
			return;
		}
		let relativeDir;
		if (skillPath === "SKILL.md") relativeDir = void 0;
		else if (skillPath.endsWith("/SKILL.md")) relativeDir = skillPath.slice(0, -9);
		else return void 0;
		const dir = relativeDir !== void 0 && repo.path !== void 0 ? `${repo.path}/${relativeDir}` : relativeDir ?? repo.path;
		const ref = repo.ref ?? "HEAD";
		const githubUrl = `https://github.com/${repo.location}/tree/${ref}${dir === void 0 ? "" : `/${dir}`}`;
		if (githubUrl.length > 1024) return void 0;
		return {
			id: githubUrl,
			name,
			description: typeof attributes.description === "string" ? attributes.description.slice(0, LIMITS.descriptionLength) : "",
			origin: repo.location,
			...dir === void 0 || dir === "" ? {} : { path: dir }
		};
	}
	/** 把 skills.sh 返回的技能数组映射为统一目录条目。 */
	parseSkillsShItems(rawList) {
		const items = [];
		for (const raw of rawList) {
			if (!isPlainObject(raw)) continue;
			const origin = typeof raw.source === "string" && raw.source !== "" ? raw.source : void 0;
			const skillId = typeof raw.skillId === "string" && raw.skillId !== "" ? raw.skillId : void 0;
			const name = typeof raw.name === "string" && raw.name !== "" ? raw.name : skillId;
			if (name === void 0) continue;
			const id = typeof raw.id === "string" && raw.id !== "" ? raw.id : origin !== void 0 && skillId !== void 0 ? `${origin}/${skillId}` : void 0;
			if (id === void 0) continue;
			const description = typeof raw.description === "string" ? raw.description.slice(0, LIMITS.descriptionLength) : "";
			items.push({
				id,
				name,
				description,
				...origin === void 0 ? {} : { origin },
				...typeof raw.installs === "number" && Number.isFinite(raw.installs) ? { installs: raw.installs } : {}
			});
		}
		return items;
	}
	/** 读取 skills.sh 榜单的一个远端页（按 200 条固定分页，带缓存）。 */
	async skillsShLeaderboardPage(base, remotePage, refresh) {
		const key = `${base}\n${String(remotePage)}`;
		const cached = this.skillsShPageCache.get(key);
		if (!refresh && cached !== void 0 && Date.now() - cached.at < SKILLS_SH_CACHE_TTL_MS) return cached;
		const url = `${base}/api/skills/all-time/${String(remotePage)}`;
		const payload = await this.fetchJson(url, LIMITS.indexBytes);
		if (!isPlainObject(payload) || !Array.isArray(payload.skills)) throw new SkillMarketError("market-unavailable", `市场返回了无法识别的目录：${url}`);
		const total = typeof payload.total === "number" && Number.isFinite(payload.total) ? payload.total : void 0;
		const page = {
			at: Date.now(),
			items: this.parseSkillsShItems(payload.skills),
			...total === void 0 ? {} : { total },
			hasMore: payload.hasMore === true
		};
		this.skillsShPageCache.set(key, page);
		return page;
	}
	/** skills.sh 目录查询：有关键字走搜索（一次取最多 200 条再本地分页），否则按榜单远端页拼出请求页。 */
	async skillsShCatalog(source, query, page, pageSize, refresh) {
		const base = source.location;
		if (query !== "" && query.length < 2) throw new SkillMarketError("bad-request", "Skills.sh 搜索词至少需要 2 个字符");
		if (query !== "") {
			const url = `${base}/api/search?q=${encodeURIComponent(query)}&limit=${String(SKILLS_SH_SEARCH_LIMIT)}`;
			const payload = await this.fetchJson(url, LIMITS.indexBytes);
			if (!isPlainObject(payload) || !Array.isArray(payload.skills)) throw new SkillMarketError("market-unavailable", `市场返回了无法识别的目录：${url}`);
			return paginateItems(this.parseSkillsShItems(payload.skills), page, pageSize);
		}
		const offset = (page - 1) * pageSize;
		const firstRemotePage = Math.floor(offset / SKILLS_SH_REMOTE_PAGE_SIZE);
		const lastRemotePage = Math.floor((offset + pageSize - 1) / SKILLS_SH_REMOTE_PAGE_SIZE);
		const remotePages = [];
		for (let remotePage = firstRemotePage; remotePage <= lastRemotePage; remotePage += 1) remotePages.push(await this.skillsShLeaderboardPage(base, remotePage, refresh));
		const combined = remotePages.flatMap((entry) => entry.items);
		const start = offset - firstRemotePage * SKILLS_SH_REMOTE_PAGE_SIZE;
		const pageItems = combined.slice(start, start + pageSize);
		const total = remotePages[0]?.total;
		const hasMore = total === void 0 ? remotePages[remotePages.length - 1]?.hasMore === true : offset + pageItems.length < total;
		return {
			items: pageItems,
			...total === void 0 ? {} : { total },
			hasMore,
			page,
			pageSize
		};
	}
	/** 从 skills.sh 下载一个技能条目。 */
	async readSkillsShSkill(source, skillId) {
		const slash = skillId.lastIndexOf("/");
		if (slash <= 0 || slash === skillId.length - 1) throw new SkillMarketError("bad-request", `市场条目 id 非法：${skillId}`);
		const repo = skillId.slice(0, slash);
		const name = skillId.slice(slash + 1);
		const repoParts = repo.split("/");
		if (repoParts.length !== 2 || repoParts.some((part) => part === "" || part === "." || part === "..")) throw new SkillMarketError("market-unavailable", `市场条目 ${skillId} 不是 GitHub 仓库来源，暂不支持下载安装`);
		const url = `${source.location}/api/download/${repoParts.map(encodeURIComponent).join("/")}/${encodeURIComponent(name)}`;
		const payload = await this.fetchJson(url, LIMITS.downloadBytes);
		if (!isPlainObject(payload) || !Array.isArray(payload.files)) throw new SkillMarketError("market-unavailable", `市场返回了无法识别的下载结果：${url}`);
		if (payload.files.length > LIMITS.skillFiles) throw new SkillMarketError("bad-request", "下载的技能文件数量超过上限");
		const files = /* @__PURE__ */ new Map();
		let totalBytes = 0;
		for (const raw of payload.files) {
			if (!isPlainObject(raw) || typeof raw.path !== "string" || typeof raw.contents !== "string") throw new SkillMarketError("market-unavailable", "下载结果包含非法文件条目");
			const path = normalizeRemotePath(raw.path);
			const buffer = Buffer$1.from(raw.contents, "utf8");
			totalBytes += buffer.byteLength;
			if (totalBytes > LIMITS.skillTotalBytes) throw new SkillMarketError("bad-request", "下载的技能总大小超过上限");
			if (files.has(path)) throw new SkillMarketError("market-unavailable", `下载结果包含重复路径：${path}`);
			files.set(path, buffer);
		}
		return {
			meta: this.metaFromFiles(files, name),
			files,
			origin: repo,
			...typeof payload.hash === "string" && payload.hash !== "" ? { hash: payload.hash } : {}
		};
	}
	/** 从文件表中解析 SKILL.md，并要求描述非空。 */
	metaFromFiles(files, fallbackName) {
		const skillFile = files.get("SKILL.md");
		if (skillFile === void 0) throw new SkillMarketError("bad-request", "技能缺少 SKILL.md");
		const meta = parseSkillMeta(skillFile.toString("utf8"), fallbackName, true);
		if (meta === void 0) throw new SkillMarketError("bad-request", "技能的 SKILL.md 缺少合法的 name 或 description");
		return meta;
	}
	/** 把技能文件写到临时目录并原子替换安装目录，同时更新安装记录。 */
	writeInstalledSkill(source, skillId, files, meta, options) {
		const root = this.skillsDir();
		const target = join(root, meta.name);
		const existed = existsSync(target);
		if (existed && !options.overwrite) throw new SkillMarketError("conflict", `同名技能已安装：${meta.name}；确认后覆盖`);
		mkdirSync(root, { recursive: true });
		const stage = join(root, `.stage-${randomUUID()}`);
		const backup = join(root, `.old-${randomUUID()}`);
		const previousRecords = this.readInstallRecords();
		const now = (/* @__PURE__ */ new Date()).toISOString();
		const record = {
			name: meta.name,
			sourceId: source.id,
			sourceName: source.name,
			kind: source.kind,
			sourceLocation: source.location,
			skillId,
			...options.origin === void 0 ? {} : { origin: options.origin },
			...options.contentHash === void 0 ? {} : { contentHash: options.contentHash },
			installedAt: previousRecords.find((item) => item.name === meta.name)?.installedAt ?? now,
			updatedAt: now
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
			} catch (error) {
				rmSync(target, {
					recursive: true,
					force: true
				});
				if (existed) renameSync(backup, target);
				throw error;
			}
			if (existed) rmSync(backup, {
				recursive: true,
				force: true
			});
		} catch (error) {
			rmSync(stage, {
				recursive: true,
				force: true
			});
			if (existed && existsSync(backup) && !existsSync(target)) try {
				renameSync(backup, target);
			} catch {}
			if (error instanceof SkillMarketError) throw error;
			throw new SkillMarketError("market-unavailable", `写入技能失败：${error instanceof Error ? error.message : String(error)}`);
		}
		return {
			name: meta.name,
			description: meta.description,
			path: join(target, "SKILL.md"),
			sourceId: source.id,
			sourceName: source.name,
			kind: source.kind,
			...options.origin === void 0 ? {} : { origin: options.origin },
			installedAt: record.installedAt
		};
	}
	/** 读取 JSON（限制大小与超时）；解析失败按市场错误返回。 */
	async fetchJson(url, maxBytes) {
		const text = await this.fetchText(url, maxBytes, "application/json");
		try {
			return JSON.parse(text);
		} catch {
			throw new SkillMarketError("market-unavailable", `响应不是合法 JSON：${url}`);
		}
	}
	/** 读取原始字节（限制大小与超时）。 */
	async fetchBytes(url, maxBytes, accept) {
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
		try {
			const response = await this.fetchImpl(url, {
				method: "GET",
				headers: {
					accept,
					"user-agent": "dsh-prompt-scope"
				},
				redirect: "follow",
				signal: controller.signal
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
				const buffer = Buffer$1.from(await response.arrayBuffer());
				if (buffer.byteLength > maxBytes) throw new SkillMarketError("market-unavailable", `响应超过大小限制：${url}`);
				return buffer;
			}
			const reader = response.body.getReader();
			const chunks = [];
			let total = 0;
			for (;;) {
				const { done, value } = await reader.read();
				if (done) break;
				if (value === void 0) continue;
				total += value.byteLength;
				if (total > maxBytes) {
					await reader.cancel();
					throw new SkillMarketError("market-unavailable", `响应超过大小限制：${url}`);
				}
				chunks.push(Buffer$1.from(value));
			}
			return Buffer$1.concat(chunks);
		} catch (error) {
			if (error instanceof SkillMarketError) throw error;
			throw new SkillMarketError("market-unavailable", `无法访问 ${url}：${error instanceof Error ? error.message : String(error)}`);
		} finally {
			clearTimeout(timer);
		}
	}
	/** 读取文本（按 UTF-8 解码）。 */
	async fetchText(url, maxBytes, accept) {
		return (await this.fetchBytes(url, maxBytes, accept)).toString("utf8");
	}
};
// src/runtime/market-ops.ts
/** 读取可选字符串参数。 */
function readString(args, key, options = {}) {
	const value = args[key];
	if (value === void 0 || value === null) {
		if (options.required === true) throw new OpError("bad-request", `缺少参数 ${key}`);
		return;
	}
	if (typeof value !== "string") throw new OpError("bad-request", `参数 ${key} 必须是字符串`);
	if (value.length > (options.max ?? 4096)) throw new OpError("bad-request", `参数 ${key} 过长`);
	return value;
}
/** 读取可选布尔参数。 */
function readBoolean(args, key) {
	const value = args[key];
	if (value === void 0 || value === null) return void 0;
	if (typeof value !== "boolean") throw new OpError("bad-request", `参数 ${key} 必须是布尔值`);
	return value;
}
/** 读取可选的 1 起页码。 */
function readPage(args) {
	const value = args.page;
	if (value === void 0 || value === null) return void 0;
	if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 1e5) throw new OpError("bad-request", "参数 page 必须是 1..100000 的整数");
	return value;
}
/** 读取可选每页条数（1..200）。 */
function readPageSize(args) {
	const value = args.pageSize;
	if (value === void 0 || value === null) return void 0;
	if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 200) throw new OpError("bad-request", "参数 pageSize 必须是 1..200 的整数");
	return value;
}
/** 读取已保存的市场来源；找不到时抛 not-found。 */
function findSource(store, sourceId) {
	let sources = [];
	try {
		sources = mergeDefaultSkillMarkets(store.getSkillSettings()?.skillMarkets ?? []);
	} catch {
		sources = [];
	}
	const source = sources.find((item) => item.id === sourceId);
	if (source === void 0) throw new OpError("not-found", `技能市场来源不存在：${sourceId}`);
	return source;
}
/**
* 注册 Skills 市场 op。
*
* @param registry - 共享 op 注册表。
* @param deps - 数据目录、配置、存储与会话运行时。
*/
function registerMarketOps(registry, deps) {
	const { config, store, runtime } = deps;
	const service = new SkillMarketService({
		dataDir: deps.dataDir,
		maxBackups: config.maxBackups,
		fetchImpl: deps.fetchImpl
	});
	const assertWritable = () => {
		if (config.locked) throw new OpError("locked", "插件处于只读模式（locked=true），写操作被拒绝");
	};
	registry.register("market.installed", () => {
		let sources = [];
		try {
			sources = mergeDefaultSkillMarkets(store.getSkillSettings()?.skillMarkets ?? []);
		} catch {
			sources = [];
		}
		const names = new Map(sources.map((source) => [source.id, source.name]));
		return { items: service.listInstalled().map((item) => {
			const name = item.sourceId === void 0 ? void 0 : names.get(item.sourceId);
			return name === void 0 ? item : {
				...item,
				sourceName: name
			};
		}) };
	});
	registry.register("market.catalog", async (args) => {
		const sourceId = readString(args, "sourceId", {
			required: true,
			max: 100
		});
		const source = findSource(store, sourceId);
		const query = readString(args, "query", { max: 200 });
		const page = readPage(args);
		const pageSize = readPageSize(args);
		const refresh = readBoolean(args, "refresh") === true;
		return {
			source,
			...await service.catalog(source, {
				...query === void 0 ? {} : { query },
				...page === void 0 ? {} : { page },
				...pageSize === void 0 ? {} : { pageSize },
				...refresh ? { refresh: true } : {}
			})
		};
	});
	registry.register("market.detail", async (args) => {
		const sourceId = readString(args, "sourceId", {
			required: true,
			max: 100
		});
		const skillId = readString(args, "skillId", {
			required: true,
			max: 1024
		});
		const source = findSource(store, sourceId);
		return { ...await service.detail(source, skillId) };
	});
	registry.register("market.install", async (args) => {
		assertWritable();
		const sourceId = readString(args, "sourceId", {
			required: true,
			max: 100
		});
		const skillId = readString(args, "skillId", {
			required: true,
			max: 1024
		});
		const overwrite = readBoolean(args, "overwrite") === true;
		const source = findSource(store, sourceId);
		const item = await service.install(source, skillId, { overwrite });
		resetSkillCache();
		runtime.refreshAllSkillCatalogs();
		return { item };
	});
	registry.register("market.uninstall", async (args) => {
		assertWritable();
		const name = readString(args, "name", {
			required: true,
			max: 100
		});
		await service.uninstall(name);
		resetSkillCache();
		runtime.refreshAllSkillCatalogs();
		return { ok: true };
	});
}
// src/runtime/tool-provenance.ts
const ORIGINAL = Symbol.for("cordis.original");
/** 运行时捕获的工具名 → 包名。同名重复注册以后一次为准。 */
var RuntimeToolProvenance = class {
	stacks = /* @__PURE__ */ new Map();
	/**
	* 记录一次注册。
	*
	* @param name - 工具名。
	* @param packageName - 注册发起的插件入口名（Loader 的 `entry.options.name`）。
	* @returns 撤销本次记录的清理函数；重复注册同名工具时后一次覆盖前一次。
	*/
	record(name, packageName) {
		const entry = { packageName };
		const list = this.stacks.get(name) ?? [];
		list.push(entry);
		this.stacks.set(name, list);
		let active = true;
		return () => {
			if (!active) return;
			active = false;
			const current = this.stacks.get(name);
			if (current === void 0) return;
			const index = current.lastIndexOf(entry);
			if (index >= 0) current.splice(index, 1);
			if (current.length === 0) this.stacks.delete(name);
		};
	}
	/**
	* 最近一次注册的包名。
	*
	* @param name - 工具名。
	* @returns 包名；没有记录时 undefined。
	*/
	packageOf(name) {
		const list = this.stacks.get(name);
		return list?.[list.length - 1]?.packageName;
	}
};
/** 取调用方入口的模块名；loader 未挂 entry 的编程式注册没有归属。 */
function callerPackageName(ctx) {
	const name = ctx?.fiber?.entry?.options?.name;
	return typeof name === "string" && name !== "" ? name : void 0;
}
/**
* 安装 `tools.register` 包装，捕获后续注册的调用方入口。
*
* 直接包运行中的服务实例（而非导入的类）：profile 里可能解析到另一份
* `@deepseek-ai/dsh-tools` 副本，改那个类的原型不会影响宿主正在用的实例。
* 返回的清理函数只在包装仍是当前实现时恢复，避免覆盖后装的包装。
*
* @param ctx - 插件上下文（只读取 `ctx.tools`）。
* @returns 捕获句柄；宿主没有可包装的 `register` 时返回空句柄。
*/
function installToolProvenanceCapture(ctx) {
	const provenance = new RuntimeToolProvenance();
	const noop = {
		provenance,
		dispose: () => {}
	};
	const tools = ctx?.tools;
	if (tools === void 0 || tools === null || typeof tools !== "object") return noop;
	const raw = tools[ORIGINAL] ?? tools;
	const original = raw.register;
	if (typeof original !== "function") return noop;
	const previous = Object.getOwnPropertyDescriptor(raw, "register");
	const wrapper = function(...args) {
		const tool = args[0];
		const packageName = callerPackageName(this.ctx);
		const release = packageName === void 0 || typeof tool?.name !== "string" ? void 0 : provenance.record(tool.name, packageName);
		try {
			const dispose = original.apply(this, args);
			return () => {
				release?.();
				dispose();
			};
		} catch (error) {
			release?.();
			throw error;
		}
	};
	Object.defineProperty(raw, "register", {
		value: wrapper,
		configurable: true,
		writable: true
	});
	let disposed = false;
	return {
		provenance,
		dispose() {
			if (disposed) return;
			disposed = true;
			if (Object.getOwnPropertyDescriptor(raw, "register")?.value !== wrapper) return;
			if (previous === void 0) Reflect.deleteProperty(raw, "register");
			else Object.defineProperty(raw, "register", previous);
		}
	};
}
/** 数据目录根下的版本标记文件。 */
const DATA_STATE_FILE = "state.json";
/** 旧结构证据最多展示的条目数。 */
const MAX_EVIDENCE = 3;
/** 读取 JSON 文件并返回对象；文件缺失返回 undefined。 */
function readObject(file) {
	try {
		const value = JSON.parse(readFileSync(file, "utf8"));
		return isPlainObject(value) ? value : void 0;
	} catch {
		return;
	}
}
/** 列出目录下的 JSON 文件；目录缺失时为空。 */
function jsonFilesOf(dir) {
	try {
		return readdirSync(dir).filter((name) => name.endsWith(".json")).sort().map((name) => join(dir, name));
	} catch {
		return [];
	}
}
/** 是否为旧版人设档案：0.2.3 之前的档案没有 `placement` 三段配置。 */
function isLegacyPrompt(value) {
	return value !== void 0 && !("placement" in value);
}
/** 是否为旧版能力方案：0.2.3 之前没有 `pluginTools`（MCP 也只有 servers 白名单）。 */
function isLegacyPlan(value) {
	return value !== void 0 && !("pluginTools" in value);
}
/** 是否为旧版作用域层：0.2.2 之前层文件用 `presetId`。 */
function isLegacyLayer(value) {
	return value !== void 0 && "presetId" in value;
}
/** 收集旧版结构证据（相对数据目录的路径）。 */
function collectLegacyEvidence(dataDir) {
	const evidence = [];
	const relative = (file) => file.slice(dataDir.length + 1);
	if (existsSync(join(dataDir, "presets"))) evidence.push("presets/");
	for (const file of jsonFilesOf(join(dataDir, "prompts"))) if (isLegacyPrompt(readObject(file))) evidence.push(relative(file));
	for (const file of jsonFilesOf(join(dataDir, "plans"))) if (isLegacyPlan(readObject(file))) evidence.push(relative(file));
	for (const file of jsonFilesOf(join(dataDir, "layers"))) if (isLegacyLayer(readObject(file))) evidence.push(relative(file));
	for (const file of jsonFilesOf(join(dataDir, "trash"))) {
		const value = readObject(file);
		const name = file.slice(file.lastIndexOf("/") + 1);
		if (name.startsWith("prompt-") && isLegacyPrompt(value)) evidence.push(relative(file));
		if (name.startsWith("plan-") && isLegacyPlan(value)) evidence.push(relative(file));
	}
	return evidence;
}
/**
* 检测数据目录的 schema 版本。
*
* 有 `state.json` 时按记录值判断；缺失时先看目录里有没有旧版结构：
* 有则提示过旧，没有则视为全新/未打标的当前格式，由调用方补写版本标记。
*
* @param dataDir - 插件数据目录（绝对路径）。
*/
function inspectDataSchema(dataDir) {
	const file = join(dataDir, DATA_STATE_FILE);
	if (!existsSync(file)) {
		const evidence = collectLegacyEvidence(dataDir);
		if (evidence.length > 0) return {
			kind: "outdated",
			evidence
		};
		return { kind: "fresh" };
	}
	let parsed;
	try {
		parsed = JSON.parse(readFileSync(file, "utf8"));
	} catch (error) {
		return {
			kind: "corrupt",
			error: String(error.message)
		};
	}
	if (!isPlainObject(parsed) || !Number.isInteger(parsed.schemaVersion)) return {
		kind: "corrupt",
		error: "state.json 缺少整数 schemaVersion"
	};
	const version = parsed.schemaVersion;
	if (version === 1) return {
		kind: "current",
		version
	};
	if (version > 1) return {
		kind: "newer",
		version
	};
	return {
		kind: "legacy",
		version
	};
}
/** 状态对应的警告文案；无需告警时返回 undefined。 */
function dataSchemaWarning(status) {
	switch (status.kind) {
		case "current":
		case "fresh": return;
		case "legacy": return `[prompt-scope] 数据版本过旧：${DATA_STATE_FILE} 记录 schemaVersion=${String(status.version)}，当前插件要求 ${String(1)}。请先迁移或清空数据目录；旧结构数据不会被自动兼容。`;
		case "newer": return `[prompt-scope] 数据版本过新：${DATA_STATE_FILE} 记录 schemaVersion=${String(status.version)}，当前插件只支持 ${String(1)}。请升级插件后再使用该数据目录。`;
		case "outdated": {
			const shown = status.evidence.slice(0, MAX_EVIDENCE).join("、");
			const rest = status.evidence.length - MAX_EVIDENCE;
			return `[prompt-scope] 数据版本过旧：数据目录缺少 ${DATA_STATE_FILE}（schemaVersion=${String(1)}），且发现旧版结构（${shown}${rest > 0 ? ` 等 ${String(status.evidence.length)} 项` : ""}）。请先迁移或清空数据目录；旧结构数据不会被自动兼容。`;
		}
		case "corrupt": return `[prompt-scope] 数据版本标记损坏：${DATA_STATE_FILE} 无法解析（${status.error}）。请先修复、迁移或清空数据目录。`;
	}
}
/**
* 写入当前 schema 版本标记。
*
* @param dataDir - 插件数据目录（绝对路径）。
*/
function writeDataSchema(dataDir) {
	const value = {
		schemaVersion: 1,
		updatedAt: nowIso()
	};
	atomicWriteJson(join(dataDir, DATA_STATE_FILE), value, 0);
}
// src/index.ts
/** Cordis 插件名，供 loader 诊断使用。 */
const name = "prompt-scope";
/** 插件版本（与 package.json 同步；发布时由发版脚本校验）。 */
const PLUGIN_VERSION = "0.4.1-alpha.1";
/**
* 必需服务。
*
* `agents` / `systemPrompt` / `skills` / `tools` 是运行时核心；
* `connection` 与 `workingDirectory` 通过 `ctx.inject` / `ctx.get` 按需使用，
* 因此非 web 组合下插件也能加载（只是没有管理路由）。
*/
const inject = [
	"agents",
	"systemPrompt",
	"skills",
	"tools"
];
/**
* 插件入口。
*
* @param ctx - Cordis 插件上下文。
* @param config - 已由 Schemastery 校验并填充默认值的配置。
*/
function apply(ctx, config) {
	assertConfig(config);
	const dataDir = resolveDataDir(config);
	ensureDataDir(dataDir);
	const schemaStatus = inspectDataSchema(dataDir);
	const schemaWarning = dataSchemaWarning(schemaStatus);
	if (schemaWarning !== void 0) console.warn(schemaWarning);
	else if (schemaStatus.kind === "fresh") try {
		writeDataSchema(dataDir);
	} catch (error) {
		console.warn(`[prompt-scope] 写入数据版本标记失败：${String(error.message)}`);
	}
	const store = new PromptScopeStore(dataDir, config);
	const provenanceCapture = installToolProvenanceCapture(ctx);
	ctx.effect(() => () => provenanceCapture.dispose(), "prompt-scope: tool provenance capture");
	const forkSources = new ForkSourceTracker();
	installForkSourceCapture(ctx, forkSources);
	const runtime = new SessionRuntime({
		ctx,
		store,
		config,
		logger: ctx.logger,
		dataDir,
		toolProvenance: provenanceCapture.provenance,
		forkSources
	});
	runtime.start();
	ctx.effect(() => () => runtime.dispose(), "prompt-scope: session runtime");
	const ops = createOpRegistry();
	registerStoreOps(ops, {
		dataDir,
		config,
		store,
		onConfigChanged: () => runtime.refreshAllSkillCatalogs()
	});
	registerRuntimeOps(ops, {
		runtime,
		config,
		store,
		dataDir
	});
	registerMarketOps(ops, {
		runtime,
		config,
		store,
		dataDir
	});
	ctx.inject(["connection"], (sctx) => {
		sctx.effect(() => {
			const connection = sctx.get("connection");
			if (connection === void 0) return () => {};
			return registerRoute({
				connection,
				ops,
				logger: ctx.logger,
				info: () => ({
					version: PLUGIN_VERSION,
					dataDir,
					locked: config.locked,
					ops: ops.list(),
					agents: runtime.liveAgents().map((agent) => String(agent.id))
				})
			});
		}, "prompt-scope: http route");
	});
}
export { Config, PLUGIN_VERSION, apply, inject, name };
