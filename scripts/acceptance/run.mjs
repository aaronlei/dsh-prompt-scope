#!/usr/bin/env node
/**
 * dsh-prompt-scope 真机验收脚本。
 *
 * 目标：在**不影响用户正在运行的 3080 实例**的前提下，用独立 profile、独立端口、
 * 临时数据目录跑通 `docs/acceptance.md` §1 的验收标准，并逐项输出 PASS/FAIL/SKIP。
 *
 * 用法（详细说明见 docs/acceptance.md）：
 *   pnpm run build                                   # 先构建 lib/index.js 与 lib/client.js
 *   node scripts/acceptance/run.mjs                  # 全量验收
 *   node scripts/acceptance/run.mjs --fresh           # 重建临时 profile 后验收
 *   node scripts/acceptance/run.mjs --skip-api        # 只验证安装/启动/门禁/卸载基础设施
 *   node scripts/acceptance/run.mjs --only dump       # 只跑 id/标题匹配的检查
 *   node scripts/acceptance/run.mjs --cleanup         # 验收后删除临时 profile
 *   node scripts/acceptance/run.mjs --cleanup-only    # 只删除临时 profile 与残留
 *
 * 退出码：0 = 全部通过（允许 SKIP），1 = 存在 FAIL，2 = 用法错误。
 *
 * @module dsh-prompt-scope/acceptance/run
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { readFile, readdir, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
	DEFAULT_PROFILE,
	PROJECT_ROOT,
	USER_INSTANCE_PORT,
	addPlugin,
	assertCustomProfileName,
	buildChildEnv,
	createArtifactsDir,
	dumpConfig,
	diffDumpLines,
	ensureProfile,
	exchangeLaunchToken,
	pathMtimeMs,
	postOp,
	postWithHost,
	readProfileManifest,
	removePlugin,
	removeProfileDir,
	resolveDshHome,
	runDsh,
	spawnWeb,
	writeArtifact,
	writeInvalidConfigOverlay,
	writeStorageOverlay,
} from "./harness.mjs";

/** 发布物（package.json files）里不允许出现的开发机绝对路径。 */
const DEV_ABSOLUTE_PATH = /\/(?:root|home|Users)\//;

/** 插件包名与路由 id（与 package.json / cordis.patch.yml 保持一致）。 */
const PLUGIN_PACKAGE = "dsh-prompt-scope";

/** 保留端口：用户主实例 3080、Lead spike 实例 3199 等，验收实例一律避开。 */
const RESERVED_PORTS = new Set([USER_INSTANCE_PORT, 3199, 8080]);

/** 启动 QA 实例的最大重试次数（仅当 OS 分配了保留端口时重试）。 */
const BOOT_ATTEMPTS = 3;

/** `--serve` 模式只执行到实例就绪为止的检查。 */
const SERVE_CHECK_IDS = new Set(["preflight", "profile", "plugin-add", "boot"]);

/** 安装到就绪的前置检查链：`--only` 选中依赖它们的检查时自动补齐。 */
const SETUP_CHECK_IDS = ["preflight", "profile", "dump-baseline", "plugin-add", "dump-delta", "boot", "auth", "gate", "ping"];

/** 需要 `ping` 就绪的 API 检查 id。 */
const API_CHECK_IDS = new Set([
	"real-assembly", "real-session-api",
	"catalog", "mcp-all-off", "plugin-tools", "project-mcp", "project-mcp-freeze", "settings-sources", "skill-market", "client-bundle", "overview", "prompt-crud", "plan-crud", "plan-editor-cleanup", "layer-scope", "workspace-layer", "prompt-append-scope",
	"session-isolation", "preview-guard", "preview-modes", "layer-preview", "pending-selection",
	"request-validation", "data-purge", "data-schema",
]);

/**
 * 计算本次要执行的检查 id 集合。
 *
 * @param {RegExp|undefined} only - `--only` 正则。
 * @returns {Set<string>|undefined} undefined 表示全部执行。
 */
function selectCheckIds(only) {
	if (only === undefined) return undefined;
	const matched = new Set(CHECKS.filter((check) => only.test(`${check.id} ${check.title}`)).map((check) => check.id));
	if (matched.size === 0) throw new Error(`--only ${only.source} 未匹配任何检查`);
	const runIds = new Set(matched);
	for (const id of matched) {
		if (API_CHECK_IDS.has(id) || id === "invalid-config" || id === "uninstall" || id === "no-residual" || id === "isolation") {
			for (const setupId of SETUP_CHECK_IDS) runIds.add(setupId);
		}
	}
	return runIds;
}

/** `--serve` 模式打印的手动验收入口说明。 */
function printServeInfo(state, report) {
	console.log("\n手动 UI 验收（Ctrl-C 结束并停止实例）：");
	console.log(`  1. 用浏览器打开：${state.url.href}`);
	console.log("     （token 只用于首次换 cookie，浏览器会 303 到 / 并持有 dsh-auth cookie）");
	console.log(`  2. 数据目录（临时）：${state.storageDir}`);
	console.log(`  3. profile：${state.options?.profile ?? DEFAULT_PROFILE}；实例端口：${state.url.port}（非 3080/3199）`);
	console.log("  4. 手动项见 docs/acceptance.md：设置页与输入框按钮、真实会话提示词注入、技能过滤、MCP 过滤、预览一致性");
	report.print();
}

/** 等待 Ctrl-C / SIGTERM；用于 --serve 模式。 */
function waitForInterrupt() {
	return new Promise((resolve) => {
		const done = () => resolve();
		process.once("SIGINT", done);
		process.once("SIGTERM", done);
	});
}

/** 验收临时会话 id（无活跃 Agent，仅用于作用域层读写）。 */
const SESSION_A = "qa-session-a";
const SESSION_B = "qa-session-b";

/** 环境探测默认超时。 */
const PROBE_TIMEOUT_MS = 2_000;

// ---------------------------------------------------------------------------
// 报告与断言
// ---------------------------------------------------------------------------

/** 跳过：表示前置条件未满足（如 Host 未就绪），不算失败。 */
class SkipCheck extends Error {
	constructor(reason) {
		super(reason);
		this.name = "SkipCheck";
	}
}

/** 标记跳过。 */
function skip(reason) {
	throw new SkipCheck(reason);
}

/** 断言：失败时抛出带上下文的错误。 */
function assert(condition, message) {
	if (!condition) throw new Error(message);
}

/** 断言 HTTP 状态在允许集合内。 */
function assertStatus(response, allowed, label) {
	assert(allowed.includes(response.status), `${label}：期望状态 ${allowed.join("/")}，实际 ${response.status}；响应：${truncate(response.text)}`);
}

/** 断言响应是 `{ok:true,...}` 并返回 JSON。 */
function expectOk(response, label) {
	assertStatus(response, [200], label);
	assert(response.json !== undefined && response.json.ok === true, `${label}：期望 {ok:true}，实际：${truncate(response.text)}`);
	return response.json;
}

/** 断言响应是业务错误（HTTP 200 + ok:false + code），返回 JSON。 */
function expectBusinessError(response, label, code) {
	assertStatus(response, [200, 400, 404], label);
	assert(response.json !== undefined && response.json.ok === false, `${label}：期望 {ok:false,...}，实际：${truncate(response.text)}`);
	if (code !== undefined) assert(response.json.code === code, `${label}：期望 code=${code}，实际 ${String(response.json.code)}`);
	return response.json;
}

/** 截断长文本用于错误消息。 */
function truncate(text, limit = 400) {
	const value = String(text ?? "");
	return value.length <= limit ? value : `${value.slice(0, limit)}…`;
}

/** 汇总报告：记录每项 PASS/FAIL/SKIP，最后输出摘要。 */
function createReport() {
	const checks = [];
	return {
		checks,
		pass(id, title, detail) {
			checks.push({ id, title, status: "PASS", detail });
		},
		fail(id, title, detail) {
			checks.push({ id, title, status: "FAIL", detail });
		},
		skip(id, title, detail) {
			checks.push({ id, title, status: "SKIP", detail });
		},
		counts() {
			return {
				pass: checks.filter((check) => check.status === "PASS").length,
				fail: checks.filter((check) => check.status === "FAIL").length,
				skip: checks.filter((check) => check.status === "SKIP").length,
			};
		},
		print() {
			console.log("\n================ 验收结果 ================");
			const counts = this.counts();
			console.log(`合计：PASS ${counts.pass}，FAIL ${counts.fail}，SKIP ${counts.skip}`);
			const skipped = checks.filter((check) => check.status === "SKIP");
			if (skipped.length > 0) console.log(`跳过：${skipped.map((check) => check.id).join(", ")}`);
			const failed = checks.filter((check) => check.status === "FAIL");
			if (failed.length > 0) console.log(`失败：${failed.map((check) => check.id).join(", ")}`);
		},
	};
}

/**
 * 执行一项检查；异常转换为 FAIL（SkipCheck 转换为 SKIP）。
 *
 * @param {ReturnType<typeof createReport>} report - 报告。
 * @param {{id: string, title: string, fn: (ctx: object) => Promise<void>}} check - 检查定义。
 * @param {object} ctx - 运行上下文。
 */
async function runCheck(report, check, ctx) {
	const startedAt = Date.now();
	try {
		await check.fn(ctx);
		report.pass(check.id, check.title);
	}
	catch (error) {
		const elapsed = Date.now() - startedAt;
		if (error instanceof SkipCheck) report.skip(check.id, check.title, error.message);
		else report.fail(check.id, check.title, `耗时 ${elapsed}ms；${error instanceof Error ? error.message : String(error)}`);
	}
}

// ---------------------------------------------------------------------------
// 命令行参数
// ---------------------------------------------------------------------------

/** 打印用法。 */
function printUsage() {
	console.log(`用法：node scripts/acceptance/run.mjs [选项]

选项：
  --profile <name>   临时 profile 名（默认 ${DEFAULT_PROFILE}；必须是自定义名，不能是 web/acp/headless/sdk/desktop）
  --fresh            删除并重建临时 profile（默认复用）
  --skip-api         跳过依赖 Host 管理路由的 API 检查（只验证安装/启动/门禁/卸载）
  --with-assembly    全量检查结束后再跑独立装配专项脚本 scripts/acceptance/assembly-check.mjs
  --serve            安装并启动验收实例后保持运行，打印 URL 供手动 UI 验收（Ctrl-C 结束）
  --only <pattern>   只运行 id 或标题匹配该正则的检查
  --timeout <ms>     等待 dsh web 就绪的超时（默认 120000）
  --keep-artifacts   成功时也保留临时目录（失败时总是保留）
  --cleanup          验收结束后删除临时 profile
  --cleanup-only     只删除临时 profile，不执行验收
  --help             显示本帮助

前置：先运行 pnpm run build 生成 lib/index.js 与 lib/client.js。
安全：脚本使用 --port 0 选空闲端口，只改写 $DSH_HOME/profiles/<临时 profile>，
      插件数据目录通过 --patch 指向本次运行的临时目录，不触碰 3080 实例与 $DSH_HOME/prompt-scope。`);
}

/** 解析命令行参数。 */
function parseOptions(argv) {
	const options = {
		profile: DEFAULT_PROFILE,
		fresh: false,
		skipApi: false,
		withAssembly: false,
		serve: false,
		only: undefined,
		timeoutMs: 120_000,
		keepArtifacts: false,
		cleanup: false,
		cleanupOnly: false,
		help: false,
	};
	for (let index = 0; index < argv.length; index += 1) {
		const argument = argv[index];
		switch (argument) {
			case "--":
				// pnpm 会把分隔符 `--` 原样转发：忽略，兼容 `pnpm run accept -- --fresh` 与直接传参两种写法。
				break;
			case "--profile":
				options.profile = argv[++index];
				break;
			case "--fresh":
				options.fresh = true;
				break;
			case "--skip-api":
				options.skipApi = true;
				break;
			case "--with-assembly":
				options.withAssembly = true;
				break;
			case "--serve":
				options.serve = true;
				break;
			case "--only":
				options.only = new RegExp(argv[++index], "iu");
				break;
			case "--timeout":
				options.timeoutMs = Number(argv[++index]);
				break;
			case "--keep-artifacts":
				options.keepArtifacts = true;
				break;
			case "--cleanup":
				options.cleanup = true;
				break;
			case "--cleanup-only":
				options.cleanupOnly = true;
				break;
			case "--help":
			case "-h":
				options.help = true;
				break;
			default:
				throw new Error(`未知参数：${argument}`);
		}
	}
	if (!Number.isFinite(options.timeoutMs) || options.timeoutMs < 10_000) throw new Error("--timeout 至少 10000ms");
	assertCustomProfileName(options.profile);
	return options;
}

// ---------------------------------------------------------------------------
// 公共辅助
// ---------------------------------------------------------------------------

/** 读取项目 package.json。 */
async function readProjectManifest() {
	return JSON.parse(await readFile(join(PROJECT_ROOT, "package.json"), "utf8"));
}

/** 从项目 cordis.patch.yml 读期望插入的 id 与包名。 */
async function readExpectedPluginRow() {
	const patch = await readFile(join(PROJECT_ROOT, "cordis.patch.yml"), "utf8");
	const row = /-\s+id:\s*(\S+)\s*\n\s+name:\s*['"]?([^'"\n]+)['"]?/u.exec(patch);
	assert(row !== null, "cordis.patch.yml 缺少 insert 行（id/name）");
	return { id: row[1], name: row[2].trim() };
}

/**
 * 复现宿主会话目录的 projectKey 编码（`session-persistence-jsonl`）：
 * 用于断言验收会话的日志落在临时会话根目录，而不是用户的 `$DSH_HOME/sessions`。
 *
 * @param {string} cwd - 会话 cwd。
 * @returns {string} 会话项目目录名（形如 `--tmp-x--`）。
 */
function sessionProjectKey(cwd) {
	let readable = "";
	let separatorRun = false;
	for (const character of cwd) {
		if (character === "/" || character === "\\" || character === ":") {
			if (!separatorRun) readable += "-";
			separatorRun = true;
		}
		else if (character !== "~" && /^[A-Za-z0-9._-]$/u.test(character)) {
			readable += character;
			separatorRun = false;
		}
		else {
			readable += `~${character.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}`;
			separatorRun = false;
		}
	}
	const slug = readable.replace(/^-+/u, "") || "root";
	return `--${slug.slice(0, 251)}--`;
}

/** 读取目录条目；目录不存在返回 []。 */
async function listEntries(directory) {
	try {
		return (await readdir(directory)).sort();
	}
	catch {
		return [];
	}
}

/** 探测一个 URL 的存活状态；连接失败返回 undefined。 */
async function probeUrl(url) {
	try {
		const response = await fetch(url, { signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
		return response.status;
	}
	catch {
		return undefined;
	}
}

/** 要求 dsh web 已就绪（boot 检查通过），否则跳过。 */
function requireBooted(state) {
	if (state.origin === undefined) skip("dsh web 未就绪（boot 检查未通过），跳过依赖实例的检查");
}

/** 要求已拿到浏览器 cookie（auth 检查通过），否则跳过。 */
function requireCookie(state) {
	requireBooted(state);
	if (state.cookie === undefined) skip("浏览器 cookie 未取得（auth 检查未通过），跳过依赖认证的检查");
}

/** 要求 Host 管理路由就绪；否则跳过（框架阶段 Host 未就绪属预期）。 */
function requireHost(ctx) {
	if (ctx.options.skipApi) skip("--skip-api：跳过 Host 管理路由检查");
	if (ctx.state.hostReady !== true) skip("Host 管理路由未就绪（ping 检查未通过），跳过依赖 op 的检查");
}

/** 读 JSON 值并确认是对象。 */
function asRecord(value, label) {
	assert(value !== null && typeof value === "object" && !Array.isArray(value), `${label} 必须是对象，实际：${JSON.stringify(value)}`);
	return value;
}

/** 读字符串数组。 */
function asStringArray(value, label) {
	assert(Array.isArray(value), `${label} 必须是数组，实际：${JSON.stringify(value)}`);
	return value.map((item) => {
		assert(typeof item === "string", `${label} 含非字符串条目：${JSON.stringify(item)}`);
		return item;
	});
}

/**
 * 执行检查主体并保证收尾恢复。
 *
 * 主体失败时仍执行恢复（设置/会话层不能污染后续检查）；恢复失败不掩盖原始失败，
 * 而是把两条错误合并在同一条 FAIL 详情里。
 *
 * @param body - 检查主体断言。
 * @param restore - 恢复动作（回写设置、会话层覆盖等）。
 */
async function withRestore(body, restore) {
	let failure;
	try {
		await body();
	}
	catch (error) {
		failure = error;
	}
	try {
		await restore();
	}
	catch (error) {
		const restoreMessage = error instanceof Error ? error.message : String(error);
		if (failure === undefined) failure = error;
		else {
			const bodyMessage = failure instanceof Error ? failure.message : String(failure);
			failure = new Error(`${bodyMessage}；恢复失败：${restoreMessage}`);
		}
	}
	if (failure !== undefined) throw failure;
}

// ---------------------------------------------------------------------------
// 检查 1：环境预检与安全边界
// ---------------------------------------------------------------------------

async function checkPreflight(ctx) {
	const { state, report } = ctx;
	const version = await runDsh(["--version"], { timeoutMs: 30_000 });
	assert(version.code === 0, `dsh --version 失败：${version.stderr}`);
	// 与 engines.dsh（>=0.2.3-alpha.3 <0.4.0）保持一致：插件同时支持 0.2.3 与 0.3.x 宿主线。
	assert(/^0\.[23]\./u.test(version.stdout.trim()), `目标宿主应为 dsh 0.2.x / 0.3.x，实际：${version.stdout.trim()}`);
	state.dshVersion = version.stdout.trim();

	for (const file of ["package.json", "cordis.patch.yml", "lib/index.js", "lib/client.js"]) {
		assert(existsSync(join(PROJECT_ROOT, file)), `缺少 ${file}：先运行 pnpm run build`);
	}
	const manifest = await readProjectManifest();
	assert(manifest.name === PLUGIN_PACKAGE, `项目包名应为 ${PLUGIN_PACKAGE}，实际 ${manifest.name}`);

	state.home = resolveDshHome();
	state.userSessionsDir = join(state.home, "sessions");
	state.userSessionsBefore = await listEntries(state.userSessionsDir);
	state.userDataDir = join(state.home, "prompt-scope");
	state.userDataMtime = await pathMtimeMs(state.userDataDir);
	state.webProfileManifestMtime = await pathMtimeMs(join(state.home, "profiles", "web", "package.json"));
	state.agentsHomeMtime = await pathMtimeMs(join(homedir(), ".agents"));
	state.mainInstanceStatus = await probeUrl(`http://127.0.0.1:${USER_INSTANCE_PORT}/`);
	if (state.mainInstanceStatus !== undefined) {
		report.pass("preflight-note", "用户主实例存活（只读探测）", `127.0.0.1:${USER_INSTANCE_PORT} 返回 ${state.mainInstanceStatus}`);
	}
}

// ---------------------------------------------------------------------------
// 检查 2：临时 profile 创建/复用
// ---------------------------------------------------------------------------

async function checkProfile(ctx) {
	const { state, options } = ctx;
	const result = await ensureProfile({ profile: options.profile, fresh: options.fresh });
	state.profileDir = result.dir;
	assert(existsSync(join(result.dir, "package.json")), `profile 创建后缺少 package.json：${result.dir}`);
	assert(resolve(result.dir) !== resolve(join(state.home, "profiles", "web")), "临时 profile 不能是 web");
	ctx.report.pass("profile-note", "临时 profile", result.created ? `已创建 ${options.profile}` : `复用 ${options.profile}`);
}

// ---------------------------------------------------------------------------
// 检查 3：卸载插件得到干净基线（dump-config）
// ---------------------------------------------------------------------------

async function checkDumpBaseline(ctx) {
	const { state, options } = ctx;
	// 未安装时 pnpm remove 会报 ERR_PNPM_CANNOT_REMOVE_MISSING_DEPS，先查清单再决定是否卸载。
	const before = await readProfileManifest(options.profile);
	const installed = before?.dependencies?.[PLUGIN_PACKAGE] !== undefined
		|| before?.dsh?.profile?.bundles?.includes(PLUGIN_PACKAGE) === true;
	if (installed) {
		const removed = await removePlugin(options.profile);
		assert(removed.code === 0, `dsh plugin remove 失败：${truncate(removed.stderr)}`);
	}
	const dump = await dumpConfig(options.profile);
	assert(dump.code === 0, `--dump-config（基线）失败：${truncate(dump.stderr)}`);
	assert(!dump.stdout.includes(PLUGIN_PACKAGE) && !dump.stdout.includes("prompt-scope"), "基线 dump 不应包含本插件");
	assert(!/(warning|did not activate|skipped)/iu.test(dump.stderr), `基线 dump 有警告：${truncate(dump.stderr)}`);
	state.baselineDump = dump.stdout;
	await writeArtifact(ctx.artifacts, "dump-baseline.yml", dump.stdout);
}

// ---------------------------------------------------------------------------
// 检查 4：link 安装到临时 profile
// ---------------------------------------------------------------------------

async function checkPluginAdd(ctx) {
	const { options } = ctx;
	const added = await addPlugin(options.profile);
	assert(added.code === 0, `dsh plugin add 失败：${truncate(added.stderr)}`);
	const manifest = await readProfileManifest(options.profile);
	assert(manifest !== undefined, "安装后 profile package.json 缺失");
	const dependency = manifest.dependencies?.[PLUGIN_PACKAGE];
	assert(typeof dependency === "string" && /^(?:link|file):/u.test(dependency), `插件必须 link 安装，实际依赖：${String(dependency)}`);
	assert(manifest.dsh?.profile?.bundles?.includes(PLUGIN_PACKAGE) === true, "插件必须加入 profile 的 dsh.profile.bundles");
	ctx.state.installedDependency = dependency;
}

// ---------------------------------------------------------------------------
// 检查 5：dump-config 只多出插件一行
// ---------------------------------------------------------------------------

async function checkDumpDelta(ctx) {
	const { state, options } = ctx;
	if (state.baselineDump === undefined) skip("缺少 dump 基线（dump-baseline 检查未通过）");
	const dump = await dumpConfig(options.profile);
	assert(dump.code === 0, `--dump-config（安装后）失败：${truncate(dump.stderr)}`);
	assert(!/(warning|did not activate|skipped)/iu.test(dump.stderr), `安装后 dump 有警告：${truncate(dump.stderr)}`);
	await writeArtifact(ctx.artifacts, "dump-installed.yml", dump.stdout);

	const expected = await readExpectedPluginRow();
	const { added, removed } = diffDumpLines(state.baselineDump, dump.stdout);
	assert(removed.length === 0, `dump 差异不应删除任何行：${truncate(removed.join("\n"))}`);
	assert(added.length === 3, `dump 差异应恰好新增 3 行（层注释 + id + name），实际 ${added.length} 行：${truncate(added.join("\n"))}`);
	assert(/^# == .*dsh-prompt-scope$/u.test(added[0] ?? ""), `首行应是 bundle 分层注释，实际：${added[0]}`);
	assert(added.some((line) => new RegExp(`^-\\s+id:\\s*${expected.id}$`, "u").test(line)), `缺少 id 行 ${expected.id}：${truncate(added.join("\n"))}`);
	assert(added.some((line) => new RegExp(`^\\s+name:\\s*${expected.name}$`, "u").test(line)), `缺少 name 行 ${expected.name}：${truncate(added.join("\n"))}`);
}

/** 生成夹具行覆盖：fake-mcp（全局 mcp 段与工具）+ probe（真实 Agent 内验证装配）。 */
async function writeFixtureOverlay(directory) {
	const fixturesDir = join(PROJECT_ROOT, "scripts", "acceptance", "fixtures");
	const rows = [
		{ id: "qa-fake-mcp", name: join(fixturesDir, "fake-mcp.mjs") },
		{ id: "qa-probe", name: join(fixturesDir, "probe.mjs") },
	];
	const lines = ["- insert:"];
	for (const row of rows) {
		lines.push(`    - id: ${row.id}`, `      name: ${JSON.stringify(row.name)}`);
	}
	const file = join(directory, "overlay-fixtures.yml");
	await writeFile(file, `${lines.join("\n")}\n`, "utf8");
	return file;
}

/** 轮询探针结果文件，直到出现完整 JSON 或超时。 */
async function waitForProbeResult(state, timeoutMs = 20_000) {
	const deadline = Date.now() + timeoutMs;
	for (;;) {
		if (existsSync(state.probe.out)) {
			try {
				const parsed = JSON.parse(await readFile(state.probe.out, "utf8"));
				if (typeof parsed.sessionA === "string" && typeof parsed.sessionB === "string") return parsed;
			}
			catch {
				// 文件可能正在写入：继续轮询。
			}
		}
		if (Date.now() >= deadline) {
			const tail = state.server?.output().slice(-1500) ?? "（实例未就绪）";
			throw new Error(`探针未在 ${timeoutMs}ms 内写出 ${state.probe.out}\n实例日志尾部：${tail}`);
		}
		await new Promise((resolve) => setTimeout(resolve, 250));
	}
}

/**
 * 等待探针写出项目 MCP 子代理的会话 id。
 *
 * @param file - `<trigger>.result.json` 路径。
 * @param timeoutMs - 超时时间。
 * @returns 子会话 id。
 */
async function waitForMcpChildSession(file, timeoutMs = 20_000) {
	const deadline = Date.now() + timeoutMs;
	for (;;) {
		if (existsSync(file)) {
			const text = await readFile(file, "utf8");
			try {
				const parsed = JSON.parse(text);
				if (typeof parsed.childSession === "string") return parsed.childSession;
				if (typeof parsed.error === "string") throw new Error(`探针创建项目 MCP 子代理失败：${parsed.error}`);
			}
			catch (error) {
				if (error instanceof SyntaxError || text.trim() === "") {
					// 文件可能正在写入：继续轮询。
				}
				else {
					throw error;
				}
			}
		}
		if (Date.now() >= deadline) throw new Error(`等待项目 MCP 子代理结果超时：${file}`);
		await new Promise((resolve) => setTimeout(resolve, 200));
	}
}

/**
 * 轮询子代理的 `catalog.mcp`，等待父会话的项目 MCP 继承挂载完成。
 *
 * @param call - 已绑定实例与 cookie 的 op 调用函数。
 * @param sessionId - 子代理会话 id。
 * @param timeoutMs - 超时时间。
 * @returns 命中的 server 条目；超时返回 undefined。
 */
async function waitForProjectMcpInheritance(call, sessionId, timeoutMs = 15_000) {
	const deadline = Date.now() + timeoutMs;
	for (;;) {
		const catalog = await call("catalog.mcp", { sessionId });
		const found = (catalog.json?.servers ?? []).find((server) => server?.name === "minimal");
		// mcp-client 先注册 instructions 段、连接就绪后才注册工具：必须等到工具出现，
		// 否则会把「连接中的空 server」当成继承完成。
		if (found !== undefined && (found.tools ?? []).some((tool) => tool?.publicName === "mcp__minimal__project_mcp_echo")) return found;
		if (Date.now() >= deadline) return undefined;
		await new Promise((resolve) => setTimeout(resolve, 250));
	}
}

/** 轮询会话的 catalog.mcp，等待 minimal 从工具列表消失。 */
async function waitForProjectMcpAbsent(call, sessionId, timeoutMs = 15_000) {
	const deadline = Date.now() + timeoutMs;
	for (;;) {
		const catalog = await call("catalog.mcp", { sessionId });
		const found = (catalog.json?.servers ?? []).find((server) => server?.name === "minimal");
		if (found === undefined) return true;
		if (Date.now() >= deadline) return false;
		await new Promise((resolve) => setTimeout(resolve, 250));
	}
}

/** 与 `src/shared.ts` 的 workspaceKey 一致：sha1(cwd) 前 16 位。 */
function workspaceKeyOf(cwd) {
	return createHash("sha1").update(cwd, "utf8").digest("hex").slice(0, 16);
}

/** 插件数据目录下的会话层文件（检查方与探针同口径直接写盘）。 */
function sessionLayerFile(state, sessionId) {
	return join(state.storageDir, "layers", `session-${sessionId}.json`);
}

/**
 * 空配置快照：与运行时 `snapshotOf(空配置)` 同形。
 *
 * 冻结层必须带快照才能读到 effective；检查方预写冻结层时用它做基准，
 * 再按用例覆盖技能/MCP 名单。
 */
const QA_EMPTY_SNAPSHOT = {
	promptId: null,
	promptAppend: "",
	skills: { mode: "all", enabled: [], disabled: [] },
	mcp: { mode: "all", servers: [], disabled: [], disabledTools: {} },
	pluginTools: { mode: "all", groups: [], disabled: [], disabledTools: {} },
	agentsMd: { disabled: [] },
};

/** 读取 JSON 文件；不存在返回 undefined。 */
async function readJsonIfExists(file) {
	if (!existsSync(file)) return undefined;
	return JSON.parse(await readFile(file, "utf8"));
}

/**
 * 预写一份冻结的会话层。
 *
 * 用于「会话层先存在、Agent 后接管」的检查：探针按该 id 建 Agent 后，接管路径
 * 会读到冻结标记（锁定写操作）与快照（定型配置），项目 MCP 状态则由 restore 恢复。
 *
 * @param state - 运行上下文（取临时数据目录与探针 workDir）。
 * @param sessionId - 会话 id（同时是层 key）。
 * @param overrides - 覆盖项（如 `projectMcp`）。
 * @param snapshotPatch - 覆盖空快照里的字段（如技能白名单）。
 */
function writeFrozenSessionLayer(state, sessionId, overrides, snapshotPatch = {}) {
	const now = new Date().toISOString();
	mkdirSync(join(state.storageDir, "layers"), { recursive: true });
	writeFileSync(
		sessionLayerFile(state, sessionId),
		JSON.stringify({
			scope: "session",
			key: sessionId,
			planId: null,
			cwd: state.probe.workDir,
			overrides,
			snapshot: { ...QA_EMPTY_SNAPSHOT, ...snapshotPatch },
			frozenAt: now,
			updatedAt: now,
		}, null, "\t"),
		"utf8",
	);
}

/**
 * 通过探针创建一个指定 id 的真实 Agent。
 *
 * 检查方先把会话层写盘，再调用本方法；`agent/created` 接管时读到的就是那份层。
 *
 * @param ctx - 运行上下文。
 * @param sessionId - 目标会话 id。
 * @returns 创建成功的会话 id。
 */
async function createProbeAgent(ctx, sessionId) {
	const { state } = ctx;
	const trigger = state.probe.agentTrigger;
	const resultFile = `${trigger}.result.json`;
	rmSync(resultFile, { force: true });
	writeFileSync(trigger, JSON.stringify({ sessionId, cwd: state.probe.workDir }), "utf8");
	const deadline = Date.now() + 30_000;
	for (;;) {
		const parsed = await readJsonIfExists(resultFile);
		if (parsed !== undefined) {
			if (typeof parsed.error === "string") throw new Error(`探针创建 Agent 失败：${truncate(parsed.error)}`);
			if (typeof parsed.sessionId === "string") {
				rmSync(resultFile, { force: true });
				return parsed.sessionId;
			}
		}
		if (Date.now() >= deadline) throw new Error(`探针未在 30s 内创建 Agent：${sessionId}`);
		await new Promise((resolve) => setTimeout(resolve, 200));
	}
}

/** 恢复检查前的层：原本不存在则清空。 */
async function restoreLayer(call, scope, layer, cwd) {
	if (layer === undefined) {
		const key = scope === "global" ? "global" : workspaceKeyOf(cwd);
		await call("layer.clear", { scope, key }).catch(() => undefined);
		return;
	}
	const record = asRecord(layer, "original layer");
	await call("layer.set", {
		scope,
		...(scope === "global" ? { key: "global" } : { cwd: record.cwd ?? cwd }),
		planId: record.planId ?? null,
		overrides: asRecord(record.overrides ?? {}, "original overrides"),
	}).catch(() => undefined);
}

/**
 * 把会话层还原成检查前的样子。
 *
 * `session.set` 会保留未提交的 `overrides.projectMcp`（面板只改其它字段时不能把项目 MCP
 * 状态清掉），所以原层没有项目 MCP 状态时先 `session.reset` 再按原样写回。
 */
async function restoreSessionLayer(call, sessionId, original) {
	const overrides = asRecord(original.overrides ?? {}, "original session overrides");
	if (overrides.projectMcp === undefined) {
		await call("session.reset", { sessionId });
	}
	await call("session.set", { sessionId, planId: original.planId ?? null, overrides });
}

/** 排序后比较两个字符串数组。 */
function assertSortedEqual(actual, expected, label) {
	assert(Array.isArray(actual), `${label} 必须是数组，实际：${JSON.stringify(actual)}`);
	const sortedActual = [...actual].sort();
	const sortedExpected = [...expected].sort();
	assert(JSON.stringify(sortedActual) === JSON.stringify(sortedExpected), `${label} 应为 ${JSON.stringify(sortedExpected)}，实际 ${JSON.stringify(sortedActual)}`);
}

// ---------------------------------------------------------------------------
// 检查 6：独立端口启动 dsh web
// ---------------------------------------------------------------------------

async function checkBoot(ctx) {
	const { state, options } = ctx;
	state.storageDir = join(ctx.artifacts, "prompt-scope-data");
	state.sessionsDir = join(ctx.artifacts, "sessions");
	state.storageOverlay = await writeStorageOverlay(ctx.artifacts, state.storageDir, { sessionsDir: state.sessionsDir });
	state.fixturesOverlay = await writeFixtureOverlay(ctx.artifacts);
	state.probe = {
		out: join(ctx.artifacts, "probe-result.json"),
		dataDir: state.storageDir,
		workDir: join(ctx.artifacts, "probe-work"),
		// 项目 MCP 子代理继承检查：检查写这个文件，探针创建新的子 Agent。
		mcpTrigger: join(ctx.artifacts, "probe-mcp-trigger"),
		// 冻结/恢复检查：检查写 {sessionId}，探针按该 id 建 Agent（会话层可先预写）。
		agentTrigger: join(ctx.artifacts, "probe-agent-trigger"),
	};
	const probeEnv = {
		PSCOPE_PROBE_OUT: state.probe.out,
		PSCOPE_PROBE_DATA_DIR: state.probe.dataDir,
		PSCOPE_PROBE_WORKDIR: state.probe.workDir,
		PSCOPE_PROBE_MCP_TRIGGER: state.probe.mcpTrigger,
		PSCOPE_PROBE_AGENT_TRIGGER: state.probe.agentTrigger,
	};
	// `--port 0` 由 OS 分配空闲端口；若撞上保留端口（3080 / Lead spike 3199）则重试，
	// 任何时刻都不与用户主实例或 Lead 的 spike 实例争端口。
	for (let attempt = 0; attempt < BOOT_ATTEMPTS; attempt += 1) {
		const handle = spawnWeb({
			profile: options.profile,
			patchFiles: [state.storageOverlay, state.fixturesOverlay],
			env: buildChildEnv({ extra: probeEnv }),
			agentsHome: join(ctx.artifacts, "agents"),
			timeoutMs: options.timeoutMs,
		});
		// 先登记句柄，任何后续失败由 finally 统一停止，避免遗留进程。
		state.server = handle;
		const url = new URL(await handle.launchUrl);
		if (RESERVED_PORTS.has(Number(url.port))) {
			await handle.stop();
			state.server = undefined;
			continue;
		}
		state.url = url;
		state.origin = url.origin;
		assert(url.pathname === "/", `就绪 URL 路径应为 /，实际 ${url.pathname}`);
		assert(url.searchParams.get("token") !== null, "就绪 URL 必须携带 launch token");
		assert(url.hostname === "127.0.0.1" || url.hostname === "localhost", `只允许回环地址，实际 ${url.hostname}`);
		await writeArtifact(ctx.artifacts, "server-boot.log", handle.output());
		return;
	}
	throw new Error(`连续 ${BOOT_ATTEMPTS} 次分配到保留端口，无法启动验收实例`);
}

// ---------------------------------------------------------------------------
// 检查 7：launch token 换 cookie
// ---------------------------------------------------------------------------

async function checkAuth(ctx) {
	const { state } = ctx;
	requireBooted(state);
	const exchange = await exchangeLaunchToken(state.url.href);
	assert(exchange.status === 303, `token 换 cookie 应 303，实际 ${exchange.status}`);
	assert(exchange.location === "./", `303 Location 应为 ./，实际 ${String(exchange.location)}`);
	assert(/^dsh-auth-[A-Za-z0-9_-]+=v1\./u.test(exchange.cookie), `cookie 形状不符：${truncate(exchange.cookie)}`);
	assert(/HttpOnly/u.test(exchange.setCookie), "cookie 必须 HttpOnly");
	assert(/SameSite=Strict/u.test(exchange.setCookie), "cookie 必须 SameSite=Strict");
	assert(!/; Secure/u.test(exchange.setCookie), "回环 HTTP 下 cookie 不应带 Secure");
	state.cookie = exchange.cookie;
}

// ---------------------------------------------------------------------------
// 检查 8：门禁（无 cookie / 伪造 Host）
// ---------------------------------------------------------------------------

async function checkGate(ctx) {
	const { state } = ctx;
	requireBooted(state);
	const anonymous = await postOp(state.origin, undefined, "ping");
	assertStatus(anonymous, [401, 403], "无 cookie 的 /api 请求必须被拒绝");
	assert(anonymous.json?.ok !== true, "无 cookie 的请求不得拿到业务响应");

	const forged = await postWithHost({ origin: state.origin, host: "evil.example" });
	assert(forged.status === 403, `伪造 Host 必须被 Host/Origin 门禁拒绝为 403，实际 ${forged.status}`);
}

// ---------------------------------------------------------------------------
// 检查 9：ping 探针与数据目录隔离
// ---------------------------------------------------------------------------

async function checkPing(ctx) {
	const { state } = ctx;
	requireCookie(state);
	const response = await postOp(state.origin, state.cookie, "ping");
	const body = expectOk(response, "ping");
	assert(body.plugin === PLUGIN_PACKAGE, `ping.plugin 应为 ${PLUGIN_PACKAGE}，实际 ${String(body.plugin)}`);
	assert(typeof body.version === "string" && body.version.length > 0, "ping.version 缺失");
	const dataDir = resolve(String(body.dataDir));
	assert(dataDir === resolve(state.storageDir), `ping.dataDir 必须是本次运行的临时目录（--patch 覆盖未生效）：${dataDir}`);
	assert(!dataDir.startsWith(join(state.home, "prompt-scope")), "ping.dataDir 命中了用户数据目录");
	assert(body.locked === false, "ping.locked 应为 false");
	const manifest = await readProjectManifest();
	assert(body.version === manifest.version, `ping.version 必须与 package.json 同步（期望 ${manifest.version}，实际 ${String(body.version)}）`);
	const ops = asStringArray(body.ops, "ping.ops");
	for (const op of [
		"overview", "prompt.list", "prompt.create", "plan.save", "layer.set",
		"session.state", "session.set", "session.prepare", "session.pending", "preview.prompt",
		"settings.get", "settings.save",
	]) {
		assert(ops.includes(op), `ping.ops 缺少 op：${op}`);
	}
	state.hostReady = true;
	state.ping = body;
}

// ---------------------------------------------------------------------------
// 检查 9b：真实装配（夹具探针创建两个真实 Agent）
// ---------------------------------------------------------------------------

/** 真实装配断言：提示词段注入/多会话隔离/技能 mask/MCP 四种过滤视图。 */
async function checkRealAssembly(ctx) {
	const { state } = ctx;
	requireBooted(state);
	const result = await waitForProbeResult(state);
	state.probeResult = result;
	await writeArtifact(ctx.artifacts, "probe-result.json", JSON.stringify(result, undefined, 2));

	assert(result.fatal === undefined || result.fatal === null, `探针 fatal：${truncate(String(result.fatal))}`);
	assert(result.sessionA !== result.sessionB, "探针必须创建两个不同会话");

	// 1) 提示词段注入与变量渲染（会话 A）。
	// 新语义：未配置时 3050 独立段不注册（不再有空段）；写入配置并刷新后才出现。
	assert(result.baseHasProfileSection === false, "未配置的基础装配不应包含 prompt-scope:profile 段（新语义：不填即不存在）");
	const profileText = String(result.profileSectionText ?? "");
	assert(profileText.includes("你是探针会话"), `会话 A 的提示词未进入真实装配：${truncate(profileText)}`);
	assert(profileText.includes(`cwd=${state.probe.workDir}`), `{{cwd}} 未渲染：${truncate(profileText)}`);
	assert(profileText.includes("补充要求"), "promptAppend 未进入真实装配");
	assert(profileText.includes("{{nope}}"), "未知模板变量不应导致崩溃或吞掉文本");

	// 2) 多会话隔离：会话 B 的本插件段为空。
	assert(String(result.sessionBProfileText ?? "") === "", `会话 B 不应看到会话 A 的提示词，实际：${truncate(String(result.sessionBProfileText))}`);

	// 2.5) 子 agent 继承父会话层：提示词、技能开关与持久化的 session 层都要复制过去。
	assert(typeof result.childSession === "string" && result.childSession.length > 0, "探针未创建子 agent 会话");
	assert(result.childHeader?.origin === "subagent", `子 agent 会话 origin 应为 subagent，实际：${String(result.childHeader?.origin)}`);
	assert(result.childHeader?.parentSession === result.sessionA, "子 agent 会话的 parentSession 应为探针会话 A");
	assert(String(result.childProfileText ?? "").includes("你是探针会话"), `子 agent 未继承父会话提示词：${truncate(String(result.childProfileText))}`);
	assert(result.childVictim?.modelInvocable === false && result.childVictim?.userInvocable === false, `子 agent 未继承父会话的技能禁用：${result.victim}`);
	assert(result.childLayer?.scope === "session" && result.childLayer?.key === result.childSession, "子 agent 必须有持久化的 session 层");
	assert(result.childLayer?.overrides?.promptId === "probe-prompt", "子 agent 的 session 层应复制父层的 overrides");

	// 3) 技能 mask：A 禁用后不可调用，B 仍可调用。
	assert(typeof result.victim === "string" && result.victim.length > 0, "未找到可用于 mask 验证的技能");
	assert(result.victimA?.modelInvocable === false && result.victimA?.userInvocable === false, `会话 A 的被禁技能 ${result.victim} 必须 modelInvocable/userInvocable=false`);
	assert(result.victimB?.modelInvocable === true && result.victimB?.userInvocable === true, `会话 B 的技能 ${result.victim} 不应被禁用`);

	// 4) MCP 四种配置的 sections + tools 视图（mcp:<server> / mcp__<server>__<tool>）。
	assertSortedEqual(result.mcpDefault?.sections, ["mcp:fake", "mcp:other"], "MCP 默认：instructions 段");
	assertSortedEqual(result.mcpDefault?.tools, ["mcp__fake__alpha", "mcp__fake__beta", "mcp__other__gamma"], "MCP 默认：工具");
	assertSortedEqual(result.mcpServerFiltered?.sections, ["mcp:fake"], "MCP server 白名单 + 工具级禁用：instructions 段");
	assertSortedEqual(result.mcpServerFiltered?.tools, ["mcp__fake__beta"], "MCP server 白名单 + 工具级禁用：工具");
	assertSortedEqual(result.mcpAllOff?.sections, [], "MCP 全关：instructions 段");
	assertSortedEqual(result.mcpAllOff?.tools, [], "MCP 全关：工具");
	assertSortedEqual(result.mcpKnownEmpty?.sections, ["mcp:fake", "mcp:other"], "knownTools 为空：instructions 段仍保留");
	assertSortedEqual(result.mcpKnownEmpty?.tools, [], "knownTools 为空：未显式勾选的新工具必须默认隐藏");

	assert(result.agentsList.includes(result.sessionA) && result.agentsList.includes(result.sessionB), "宿主 agents 列表缺少探针会话");

	// 9b.1) 三段 placement 专项：keep/remove/custom 在真实装配中的表现。
	assert(result.placementError === undefined, `placement 探针异常：${truncate(String(result.placementError))}`);
	assert(typeof result.placementSession === "string" && result.placementSession.length > 0, "placement 探针未创建独立会话");
	const kept = result.placementKeep ?? {};
	assert(typeof kept.prefix === "string" && kept.prefix.includes("coding agent"), `keep：persona-prefix 应为宿主默认正文，实际 ${truncate(String(kept.prefix))}`);
	assert(kept.profile === null, `keep：不填时 3050 段应不存在，实际 ${truncate(String(kept.profile))}`);
	const custom = result.placementCustom ?? {};
	assert(String(custom.prefix).includes("PLACEMENT-PREFIX"), `custom：prefix 未写入正文，实际 ${truncate(String(custom.prefix))}`);
	assert(String(custom.profile).includes("PLACEMENT-PROFILE"), `custom：profile 未写入正文，实际 ${truncate(String(custom.profile))}`);
	assert(String(custom.suffix).includes("PLACEMENT-SUFFIX"), `custom：suffix 未写入正文，实际 ${truncate(String(custom.suffix))}`);
	assert(String(custom.profile).includes(state.probe.workDir), "custom：profile 的 {{cwd}} 未渲染");
	const removed = result.placementRemoved ?? {};
	assert(removed.prefix === "" || removed.prefix === null, `remove：prefix 应为空/不存在，实际 ${truncate(String(removed.prefix))}`);
	assert(removed.suffix === "" || removed.suffix === null, `remove：suffix 应为空/不存在，实际 ${truncate(String(removed.suffix))}`);
	assert(removed.profile === null, `remove+不填：3050 段应不存在，实际 ${truncate(String(removed.profile))}`);
	const restored = result.placementRestored ?? {};
	assert(typeof restored.prefix === "string" && restored.prefix.includes("coding agent"), `切回 keep：宿主 prefix 应自动恢复，实际 ${truncate(String(restored.prefix))}`);
	assert(restored.profile === null, "切回 keep：3050 段应保持不存在");
}

// ---------------------------------------------------------------------------
// 检查 9c：真实会话的 API 视图（session.state / preview 三模式 / session.agents）
// ---------------------------------------------------------------------------

/** 按名字取 preview sections 中的段落。 */
function findSection(sections, name) {
	return Array.isArray(sections) ? sections.find((section) => section?.name === name) : undefined;
}

async function checkRealSessionApi(ctx) {
	const { state } = ctx;
	requireHost(ctx);
	const result = state.probeResult;
	if (result === undefined) skip("探针结果缺失（real-assembly 未通过）");
	const call = callOp(state);

	// 1) session.state：活跃会话的合并结果来自探针写入的会话层。
	const stateA = expectOk(await call("session.state", { sessionId: result.sessionA }), "session.state(探针 A)");
	assert(stateA.active === true, "探针会话 A 应处于运行中");
	assert(stateA.bound === true, "探针会话 A 应已被本插件接管");
	assert(stateA.effective?.promptId === "probe-prompt", `会话 A 的 effective.promptId 不符：${String(stateA.effective?.promptId)}`);
	assert(String(stateA.effective?.promptAppend ?? "").includes("补充要求"), "会话 A 的 effective.promptAppend 缺失");
	assert(asStringArray(stateA.effective?.skills?.disabled ?? [], "effective.skills.disabled").includes(result.victim), "会话 A 的技能禁用未体现在 effective");
	assert(stateA.effective?.sources?.sessionLayer === true, "会话 A 应声明 session 层来源");

	// 1.5) 子 agent 会话通过 API 查看时也应看到从父会话复制的会话层。
	const stateChild = expectOk(await call("session.state", { sessionId: result.childSession }), "session.state(子 agent)");
	assert(stateChild.active === true, "子 agent 会话应处于运行中");
	assert(stateChild.bound === true, "子 agent 会话应已被本插件接管");
	assert(stateChild.effective?.promptId === "probe-prompt", `子 agent 的 effective.promptId 未继承父会话：${String(stateChild.effective?.promptId)}`);
	assert(asStringArray(stateChild.effective?.skills?.disabled ?? [], "child effective.skills.disabled").includes(result.victim), "子 agent 的技能禁用未继承父会话");
	assert(stateChild.effective?.sources?.sessionLayer === true, "子 agent 应声明自己的 session 层来源（复制自父会话）");

	// 2) preview.prompt({sessionId}) 必须与真实装配一致（段落集合与文本）。
	const previewA = expectOk(await call("preview.prompt", { sessionId: result.sessionA }), "preview.prompt(会话 A)");
	assert(previewA.mode === "session", `真实装配预览 mode 应为 session，实际 ${String(previewA.mode)}`);
	assert(previewA.effective !== null, "真实装配预览必须返回 effective");
	const sectionA = findSection(previewA.sections, "prompt-scope:profile");
	assert(sectionA !== undefined, "真实装配预览缺少 prompt-scope:profile 段");
	assert(sectionA.text === result.profileSectionText, "预览段落文本与真实装配不一致");
	assert(String(previewA.rendered).includes("你是探针会话"), "预览 rendered 缺少注入的提示词");
	// 段落基准必须取「配置后」的装配：新语义下配置会新增 3050 段，配置前的 baseSections 不含它。
	// 提示词预览只含 system 段；指令文件由「预览指令」（preview.instructions）单独提供。
	assert(JSON.stringify(previewA.sections.map((section) => section.name)) === JSON.stringify(result.patchedSections.map((section) => section.name)), "预览段集合/顺序与真实装配不一致");
	assert(
		!previewA.sections.some((section) => String(section?.name ?? "").startsWith("agent-instructions:")),
		"提示词预览不应混入指令文件段（应走 preview.instructions）",
	);
	// order 必须是段顺序值而非数组下标：真实装配里的独立段同样是 3050。
	const previewProfile = previewA.sections.find((section) => section.name === "prompt-scope:profile");
	const previewProfileOrder = asRecord(previewProfile, "preview.prompt(会话 A) profile 段").order;
	// 目标运行时（0.2.3+）的 AssembledSection 携带 order，必须拿到真实的 3050，不允许省略。
	assert(previewProfileOrder === 3050, `真实装配预览的 order 应为 3050，实际 ${String(previewProfileOrder)}`);

	// 3) 会话 B 的预览不含 A 的文本（隔离）。
	const previewB = expectOk(await call("preview.prompt", { sessionId: result.sessionB }), "preview.prompt(会话 B)");
	assert(String(findSection(previewB.sections, "prompt-scope:profile")?.text ?? "") === "", "会话 B 的提示词段必须为空");
	assert(!String(previewB.rendered).includes("你是探针会话"), "会话 B 的预览泄漏了会话 A 的提示词");

	// 3.5) 指令预览是独立 op：与系统提示词分开，未跑过 step 的会话返回空消息列表。
	const instructionsPreview = expectOk(
		await call("preview.instructions", { sessionId: result.sessionA }),
		"preview.instructions",
	);
	assert(Array.isArray(instructionsPreview.messages), "preview.instructions.messages 必须是数组");
	assert(Array.isArray(instructionsPreview.files), "preview.instructions.files 必须是数组");
	assert(typeof instructionsPreview.chars === "number" && typeof instructionsPreview.tokens === "number",
		"preview.instructions 必须给出 chars/tokens");

	// 4) 编辑预演模式 {sessionId, promptId, append}：替换本插件段文本。
	const created = expectOk(await call("prompt.create", { name: "编辑预演模板", body: "# 编辑预演 {{cwd}}" }), "prompt.create(编辑预演模板)");
	const editId = asRecord(created.item, "编辑预演模板 item").id;
	const edit = expectOk(await call("preview.prompt", { sessionId: result.sessionA, promptId: editId, append: "编辑预演追加" }), "preview.prompt(编辑预演)");
	assert(edit.mode === "session", "编辑预演 mode 应为 session");
	const editSection = findSection(edit.sections, "prompt-scope:profile");
	assert(editSection !== undefined && editSection.text.includes("# 编辑预演") && editSection.text.includes("编辑预演追加"), "编辑预演未替换本插件段文本");

	// 5) session.agents 能看到探针会话。
	const agents = expectOk(await call("session.agents", {}), "session.agents");
	const ids = asStringArray(agents.items.map((item) => item.sessionId), "session.agents ids");
	assert(ids.includes(result.sessionA) && ids.includes(result.sessionB), "session.agents 缺少探针会话");
}

// ---------------------------------------------------------------------------
// 检查 10：能力目录（skills / mcp）
// ---------------------------------------------------------------------------

async function checkCatalog(ctx) {
	const { state } = ctx;
	requireHost(ctx);
	const skills = expectOk(await postOp(state.origin, state.cookie, "catalog.skills", { cwd: PROJECT_ROOT }), "catalog.skills");
	const items = asRecord(skills, "catalog.skills 响应").items;
	assert(Array.isArray(items), "catalog.skills 必须返回 items 数组");
	for (const item of items) {
		asRecord(item, "catalog.skills item");
		assert(typeof item.name === "string" && item.name.length > 0, "技能条目必须有 name");
	}
	assert(skills.cwd === PROJECT_ROOT, `显式 cwd 应原样用于解析，实际 ${String(skills.cwd)}`);
	// 技能发现必须落到真实文件：bundled 等来源没有单一目录，只能逐条核对 path。
	for (const item of items) {
		if (typeof item.path === "string" && item.path !== "") {
			assert(existsSync(item.path), `技能 ${String(item.name)} 的 path 不存在：${item.path}`);
		}
	}
	// 无会话且未指定 cwd 时使用中性根（$DSH_HOME），不能把 dsh web 的启动目录当成项目根。
	const neutral = expectOk(await postOp(state.origin, state.cookie, "catalog.skills", {}), "catalog.skills(中性根)");
	assert(
		neutral.cwd === resolveDshHome(),
		`无会话未指定 cwd 时应使用中性根 $DSH_HOME，实际 ${String(neutral.cwd)}`,
	);
	assert(Array.isArray(neutral.items), "中性视图必须返回 items 数组");
	const mcp = expectOk(await postOp(state.origin, state.cookie, "catalog.mcp", {}), "catalog.mcp");
	assert(Array.isArray(mcp.servers), "catalog.mcp 必须返回 servers 数组");
	state.skillCount = items.length;

	// 来源表：技能分组排序（rank）与配置页组说明（note）都依赖它。
	const sources = asRecord(skills, "catalog.skills 响应").sources;
	assert(Array.isArray(sources) && sources.length > 0, "catalog.skills 必须返回来源表 sources");
	const knownSources = new Set();
	for (const source of sources) {
		const entry = asRecord(source, "catalog.skills source");
		assert(typeof entry.source === "string" && entry.source.length > 0, "来源表条目必须有 source");
		assert(typeof entry.rank === "number", "来源表条目必须有 rank");
		assert(typeof entry.note === "string" && entry.note.trim() !== "", "来源表条目必须有说明 note");
		knownSources.add(entry.source);
	}
	for (const item of items) {
		if (typeof item.source !== "string" || item.source === "") continue;
		assert(knownSources.has(item.source), `来源表缺少技能来源 ${item.source}`);
	}
	for (let index = 1; index < sources.length; index += 1) {
		const previous = asRecord(sources[index - 1], "source");
		const current = asRecord(sources[index], "source");
		assert(Number(previous.rank) <= Number(current.rank), "来源表必须按 rank 升序");
	}

	// 无会话（配置页）也要列出默认 Agent 预设的技能：与活跃会话目录里预设来源的
	// 技能集对比。修复前无会话只读 global 层，预设 customSkillDirs（如 dsh-doc）会缺。
	const probeSessionId = state.probeResult?.sessionA;
	if (typeof probeSessionId === "string") {
		const sessionSkills = expectOk(await postOp(state.origin, state.cookie, "catalog.skills", { sessionId: probeSessionId }), "catalog.skills(session)");
		const sessionItems = asRecord(sessionSkills, "catalog.skills 会话响应").items;
		const visible = new Set(items.map((item) => item.name));
		for (const item of sessionItems) {
			const skill = asRecord(item, "catalog.skills 会话 item");
			if (skill.source !== "custom") continue;
			assert(visible.has(skill.name), `配置页目录缺少默认预设技能 ${String(skill.name)}`);
		}
	}

	// AGENTS.md 清单：需要活跃会话才能解析 cwd；探针建过会话，取其中一个。
	const sessionId = state.probeResult?.sessionA;
	if (typeof sessionId === "string") {
		const agents = expectOk(await postOp(state.origin, state.cookie, "catalog.agents", { sessionId }), "catalog.agents");
		assert(Array.isArray(agents.items), "catalog.agents 必须返回 items 数组");
		for (const item of agents.items) {
			assert(typeof item.displayPath === "string" && item.displayPath.length > 0, "指令文件条目必须有 displayPath");
			assert(typeof item.absolutePath === "string", "指令文件条目必须有 absolutePath");
			assert(typeof item.enabled === "boolean", "指令文件条目必须有 enabled");
		}
	}
	// 无 sessionId 时不应报错（返回空清单）
	const noSession = expectOk(await postOp(state.origin, state.cookie, "catalog.agents", {}), "catalog.agents(no session)");
	assert(Array.isArray(noSession.items), "catalog.agents 无会话时应返回空数组");
}

// ---------------------------------------------------------------------------
// 检查 10a：MCP server 全部停用（显式 only + 空 servers 名单）
// ---------------------------------------------------------------------------

/**
 * 回归：「全部停用 MCP」写成 `mcp.mode = "only"` + 空 `servers` 名单。
 *
 * 0.2.3 起 `mode` 是显式选择模式：`only` 下空名单表示不启用任何 server，
 * 不再靠 `disabled` 停用名单表达；保存后生效配置与目录都必须显示为全部停用。
 */
async function checkMcpAllOff(ctx) {
	const { state } = ctx;
	requireHost(ctx);
	const call = (op, args) => postOp(state.origin, state.cookie, op, args);
	const sessionId = state.probeResult?.sessionA;
	if (typeof sessionId !== "string") {
		skip("缺少探针会话（需 real-assembly 先运行），跳过 MCP 全部停用检查");
	}
	const before = expectOk(await call("session.state", { sessionId }), "session.state(mcp-all-off)");
	const original = asRecord(before.layers?.session?.overrides ?? {}, "会话层覆盖");
	const originalPlan = before.layers?.session?.planId ?? null;
	const catalog = expectOk(await call("catalog.mcp", { sessionId }), "catalog.mcp(mcp-all-off)");
	const servers = (Array.isArray(catalog.servers) ? catalog.servers : [])
		.map((server) => asRecord(server, "catalog.mcp server"))
		// 插件工具组是独立子域，不参与真实 MCP server 的「全部停用」。
		.filter((server) => server.kind !== "plugin");
	assert(servers.length > 0, "MCP 全部停用检查需要至少一个已注册的真实 server");
	try {
		expectOk(await call("session.set", {
			sessionId,
			planId: originalPlan,
			overrides: { ...original, mcp: { mode: "only", servers: [], disabled: [], disabledTools: {} } },
		}), "session.set(mcp-all-off)");
		const after = expectOk(await call("session.state", { sessionId }), "session.state(after mcp-all-off)");
		const mcp = asRecord(after.effective?.mcp ?? {}, "mcp-all-off effective.mcp");
		assert(
			mcp.mode === "only" && Array.isArray(mcp.servers) && mcp.servers.length === 0,
			`全部停用应写成 mode=only + 空名单：${JSON.stringify(mcp)}`,
		);
		const afterCatalog = expectOk(await call("catalog.mcp", { sessionId }), "catalog.mcp(after mcp-all-off)");
		for (const raw of afterCatalog.servers ?? []) {
			const server = asRecord(raw, "catalog.mcp server");
			if (server.kind === "plugin") continue;
			assert(server.enabled === false, `server ${String(server.name)} 应显示停用`);
			for (const tool of server.tools ?? []) {
				assert(asRecord(tool, "catalog.mcp tool").enabled === false, `停用 server 的工具 ${String(tool.name)} 应显示禁用`);
			}
		}
	}
	finally {
		// 恢复探针写入的原始覆盖，避免影响后续检查。
		expectOk(await call("session.set", { sessionId, planId: originalPlan, overrides: original }), "session.set(恢复探针覆盖)");
	}
}

// ---------------------------------------------------------------------------
// 检查 10a.2：插件工具（来源表形状 / 全局排除 / 会话级启停 / 缺失组数据前提）
// ---------------------------------------------------------------------------

/**
 * 校验 `catalog.plugin-tools` 的来源表形状并建立「工具小组 → 来源」索引。
 *
 * 形状约定（插件工具页与会话面板共用同一张表）：
 * - `items` 一个插件包一张卡（`plugin.packageName` 唯一），卡内按工具小组展开；
 * - 每个小组 `{ group, excluded, tools: [{ name, description }] }`，组名取工具名的
 *   公共前缀（前两段规则），工具名不带 `mcp__` / `pscope_` 前缀（MCP 工具走 `catalog.mcp`）；
 * - 未匹配到已安装包的动态注册组 `builtin=true`、没有 `plugin` 字段、`key=runtime:<组名>`；
 * - 来源级 `excluded` 是「该来源下所有组都被排除」的派生值。
 *
 * @param body - `catalog.plugin-tools` 响应。
 * @param label - 断言标签。
 * @returns 来源数组与组索引。
 */
function validatePluginToolSources(body, label) {
	const items = asRecord(body, `${label} 响应`).items;
	assert(Array.isArray(items) && items.length > 0, `${label} 必须返回非空 items（至少一个工具来源）`);
	const sources = [];
	const index = new Map();
	const packageNames = new Set();
	for (const raw of items) {
		const source = asRecord(raw, `${label} 来源`);
		sources.push(source);
		assert(typeof source.key === "string" && source.key !== "", `${label} 来源必须有非空 key`);
		assert(typeof source.builtin === "boolean", `${label} 来源 ${source.key} 必须标注 builtin`);
		assert(typeof source.excluded === "boolean", `${label} 来源 ${source.key} 必须标注 excluded`);
		assert(Array.isArray(source.groups) && source.groups.length > 0, `${label} 来源 ${source.key} 必须包含至少一个工具小组`);
		if (source.plugin !== undefined) {
			const plugin = asRecord(source.plugin, `${label} 来源 ${source.key}.plugin`);
			assert(typeof plugin.packageName === "string" && plugin.packageName !== "", `${label} 来源 ${source.key} 缺少包名`);
			assert(typeof plugin.path === "string" && plugin.path !== "", `${label} 来源 ${plugin.packageName} 缺少安装目录`);
			assert(plugin.origin === "profile" || plugin.origin === "dsh", `${label} 来源 ${plugin.packageName} 的 origin 非法：${String(plugin.origin)}`);
			assert(source.builtin === false, `${label} 来源 ${plugin.packageName} 匹配到包时 builtin 必须为 false`);
			assert(source.key === plugin.packageName, `${label} 来源键应为包名 ${plugin.packageName}，实际 ${source.key}`);
			assert(!packageNames.has(plugin.packageName), `${label} 中插件 ${plugin.packageName} 出现了多张卡（应一个插件一张卡）`);
			packageNames.add(plugin.packageName);
		}
		else {
			assert(source.builtin === true, `${label} 来源 ${source.key} 未匹配到包时必须标注 builtin=true`);
			assert(source.key.startsWith("runtime:"), `${label} 运行时注册来源键应以 runtime: 开头，实际 ${source.key}`);
		}
		for (const rawGroup of source.groups) {
			const group = asRecord(rawGroup, `${label} 工具小组`);
			assert(typeof group.group === "string" && group.group !== "", `${label} 来源 ${source.key} 含非法工具小组名`);
			assert(typeof group.excluded === "boolean", `${label} 工具小组 ${group.group} 必须标注 excluded`);
			assert(Array.isArray(group.tools) && group.tools.length > 0, `${label} 工具小组 ${group.group} 必须包含工具`);
			assert(!index.has(group.group), `${label} 工具小组 ${group.group} 出现在多个来源`);
			for (const rawTool of group.tools) {
				const tool = asRecord(rawTool, `${label} 工具`);
				assert(typeof tool.name === "string" && tool.name !== "", `${label} 工具小组 ${group.group} 含非法工具名`);
				assert(!tool.name.startsWith("mcp__"), `${label} 不应包含 MCP 工具 ${tool.name}（MCP 走 catalog.mcp）`);
				assert(!tool.name.startsWith("pscope_"), `${label} 不应包含本插件管理工具 ${tool.name}`);
				assert(
					tool.name === group.group || tool.name.startsWith(`${group.group}_`),
					`${label} 工具 ${tool.name} 与小组 ${group.group} 的命名不一致`,
				);
				assert(typeof tool.description === "string", `${label} 工具 ${tool.name} 的 description 必须是字符串`);
			}
			index.set(group.group, { group, source });
		}
	}
	// 来源级 excluded 必须与组级派生一致（客户端据此渲染来源卡的三态）。
	for (const source of sources) {
		const groups = source.groups.map((entry) => asRecord(entry, "工具小组"));
		assert(
			source.excluded === groups.every((entry) => entry.excluded === true),
			`${label} 来源 ${source.key} 的 excluded 与组级排除状态不一致`,
		);
	}
	return { sources, index };
}

/** 从生效配置的 `pluginTools` 判定某插件组是否启用（与运行时 `isPluginGroupEnabled` 同义）。 */
function effectivePluginGroupEnabled(pluginTools, group) {
	const record = asRecord(
		pluginTools ?? { mode: "all", groups: [], disabled: [], disabledTools: {} },
		"effective.pluginTools",
	);
	assert(record.mode === "all" || record.mode === "only", `effective.pluginTools.mode 非法：${String(record.mode)}`);
	if (asStringArray(record.disabled ?? [], "effective.pluginTools.disabled").includes(group)) return false;
	return record.mode === "all" || asStringArray(record.groups ?? [], "effective.pluginTools.groups").includes(group);
}

/** 插件工具真机检查：来源表形状、全局排除、会话级组启停与「当前会话未提供」的数据前提。 */
async function checkPluginTools(ctx) {
	const { state } = ctx;
	requireHost(ctx);
	const call = (op, args) => postOp(state.origin, state.cookie, op, args);

	// `--only plugin-tools` 时 real-assembly 不在执行链里：boot 阶段创建的探针结果
	// 要在这里补等，否则会误判为「缺少探针会话」。
	if (state.probeResult === undefined) state.probeResult = await waitForProbeResult(state);
	const sessionId = state.probeResult?.sessionA;
	assert(typeof sessionId === "string" && sessionId.length > 0, "插件工具检查需要探针会话 A（boot 未创建 / probe 结果缺失）");

	// 1) 来源表全集：一个插件一张卡、卡内按工具小组，组名取工具名的公共前缀。
	const { index } = validatePluginToolSources(
		expectOk(await call("catalog.plugin-tools", {}), "catalog.plugin-tools"),
		"catalog.plugin-tools",
	);
	assert(index.size > 0, "插件工具来源表必须至少包含一个工具小组");

	// 2) 会话视图：伪 server 名/组/工具形状，且每个小组都能归属到来源表。
	const sessionCatalog = expectOk(await call("catalog.mcp", { sessionId }), "catalog.mcp(插件工具)");
	const sessionServers = new Map();
	for (const raw of sessionCatalog.servers ?? []) {
		const server = asRecord(raw, "catalog.mcp server");
		if (server.kind !== "plugin") continue;
		assert(typeof server.group === "string" && server.group !== "", "插件伪 server 必须给出 group");
		assert(server.name === `plugin:${server.group}`, `伪 server 名应为 plugin:${server.group}，实际 ${String(server.name)}`);
		assert(Array.isArray(server.tools), `伪 server ${server.name} 的 tools 必须是数组`);
		const known = index.get(server.group);
		assert(known !== undefined, `会话视图的插件小组 ${server.group} 未出现在 catalog.plugin-tools 全集`);
		const knownTools = new Set(known.group.tools.map((tool) => asRecord(tool, "来源工具").name));
		for (const rawTool of server.tools) {
			const tool = asRecord(rawTool, `伪 server ${server.name} 工具`);
			assert(typeof tool.name === "string" && tool.name !== "", `伪 server ${server.name} 含非法工具名`);
			assert(knownTools.has(tool.name), `会话工具 ${tool.name} 不在来源表小组 ${server.group} 下`);
		}
		sessionServers.set(server.group, server);
	}
	assert(sessionServers.size > 0, "会话 A 的 catalog.mcp 应至少包含一个插件工具伪 server（否则无法验证组级启停）");

	// 3) 会话级启停：会话 A 的 session 层写 overrides.pluginTools（only + 指定组），
	//    目录里对应伪 server/工具 enabled=true，其余插件组停用；结束后恢复原始覆盖。
	//    全局排除的组在会话面板不出现，因此目标组选当前会话可见的第一个组。
	const targetGroup = [...sessionServers.keys()][0];
	console.log(`  插件工具组级启停：目标组 ${targetGroup}（本会话可见 ${sessionServers.size} 组）`);
	const beforeState = expectOk(await call("session.state", { sessionId }), "session.state(plugin-tools)");
	assert(beforeState.active === true, "探针会话 A 应处于运行中");
	assert(beforeState.bound === true, "探针会话 A 应已被本插件接管");
	const originalOverrides = asRecord(beforeState.layers?.session?.overrides ?? {}, "会话层覆盖");
	const originalPlan = beforeState.layers?.session?.planId ?? null;
	const baselineEnabled = effectivePluginGroupEnabled(beforeState.effective?.pluginTools, targetGroup);
	await withRestore(
		async () => {
			expectOk(await call("session.set", {
				sessionId,
				planId: originalPlan,
				overrides: { ...originalOverrides, pluginTools: { mode: "only", groups: [targetGroup] } },
			}), "session.set(pluginTools=only)");
			const onlyState = expectOk(await call("session.state", { sessionId }), "session.state(after pluginTools=only)");
			const effective = asRecord(onlyState.effective?.pluginTools ?? {}, "pluginTools=only effective");
			assert(effective.mode === "only", `会话级 pluginTools 模式应为 only，实际 ${String(effective.mode)}`);
			assert(
				asStringArray(effective.groups ?? [], "effective.pluginTools.groups").includes(targetGroup),
				`会话级 pluginTools 名单缺少 ${targetGroup}`,
			);
			const onlyCatalog = expectOk(await call("catalog.mcp", { sessionId }), "catalog.mcp(after pluginTools=only)");
			const enabledGroups = [];
			for (const raw of onlyCatalog.servers ?? []) {
				const server = asRecord(raw, "catalog.mcp server");
				if (server.kind !== "plugin") continue;
				const expected = server.group === targetGroup;
				assert(
					server.enabled === expected,
					`only 模式下插件组 ${server.group} 的 enabled 应为 ${String(expected)}，实际 ${String(server.enabled)}`,
				);
				for (const rawTool of server.tools ?? []) {
					const tool = asRecord(rawTool, `伪 server ${server.name} 工具`);
					assert(
						tool.enabled === expected,
						`only 模式下插件组 ${server.group} 的工具 ${String(tool.name)} enabled 应为 ${String(expected)}`,
					);
				}
				if (server.enabled === true) enabledGroups.push(server.group);
			}
			assertSortedEqual(enabledGroups, [targetGroup], "only 模式下启用的插件组");
		},
		async () => {
			expectOk(
				await call("session.set", { sessionId, planId: originalPlan, overrides: originalOverrides }),
				"session.set(恢复探针覆盖)",
			);
		},
	);
	// 恢复后必须回到原始启用状态（探针原始层默认 all，不依赖具体组名）。
	const restoredSession = expectOk(await call("catalog.mcp", { sessionId }), "catalog.mcp(会话级恢复后)");
	const restoredServer = (restoredSession.servers ?? [])
		.map((raw) => asRecord(raw, "catalog.mcp server"))
		.find((server) => server.kind === "plugin" && server.group === targetGroup);
	assert(restoredServer !== undefined, `恢复会话覆盖后插件组 ${targetGroup} 应重新出现在会话面板`);
	assert(
		restoredServer.enabled === baselineEnabled,
		`恢复会话覆盖后插件组 ${targetGroup} 的 enabled 应为 ${String(baselineEnabled)}，实际 ${String(restoredServer.enabled)}`,
	);

	// 4) 全局排除：settings.save 写 disabledPluginToolSources，来源表 group.excluded=true，
	//    会话面板不再列出该组（全局排除优先于会话配置）；保存前记录原值，finally 恢复。
	const settingsBefore = expectOk(await call("settings.get", {}), "settings.get(plugin-tools)");
	const stored = settingsBefore.settings === null || settingsBefore.settings === undefined
		? undefined
		: asRecord(settingsBefore.settings, "settings.get settings");
	const originalDisabled = stored?.disabledPluginToolSources === undefined
		? []
		: asStringArray(stored.disabledPluginToolSources, "settings.disabledPluginToolSources");
	await withRestore(
		async () => {
			const saved = expectOk(
				await call("settings.save", { disabledPluginToolSources: [...new Set([...originalDisabled, targetGroup])] }),
				"settings.save(排除插件工具组)",
			);
			const savedSettings = asRecord(saved.settings, "settings.save settings");
			assert(
				asStringArray(savedSettings.disabledPluginToolSources, "settings.disabledPluginToolSources").includes(targetGroup),
				`settings.save 未保存插件工具组排除：${targetGroup}`,
			);
			const excluded = validatePluginToolSources(
				expectOk(await call("catalog.plugin-tools", {}), "catalog.plugin-tools(排除后)"),
				"catalog.plugin-tools(排除后)",
			);
			const entry = excluded.index.get(targetGroup);
			assert(entry !== undefined, `排除后来源表仍应包含 ${targetGroup}（管理页要能取消排除）`);
			assert(entry.group.excluded === true, `全局排除后工具组 ${targetGroup} 的 group.excluded 应为 true`);
			const excludedSession = expectOk(await call("catalog.mcp", { sessionId }), "catalog.mcp(全局排除后)");
			assert(
				!(excludedSession.servers ?? []).some((raw) => {
					const server = asRecord(raw, "catalog.mcp server");
					return server.kind === "plugin" && server.group === targetGroup;
				}),
				`全局排除的插件组 ${targetGroup} 不应出现在会话面板`,
			);
			// 管理页（无会话）仍要列出被排除的组并显示为停用，用户才能取消排除。
			const manageCatalog = expectOk(await call("catalog.mcp", {}), "catalog.mcp(管理页)");
			const manageServer = (manageCatalog.servers ?? [])
				.map((raw) => asRecord(raw, "catalog.mcp server"))
				.find((server) => server.kind === "plugin" && server.group === targetGroup);
			if (manageServer !== undefined) {
				assert(manageServer.enabled === false, `管理页中被全局排除的组 ${targetGroup} 应显示为停用`);
			}
		},
		async () => {
			expectOk(
				await call("settings.save", { disabledPluginToolSources: originalDisabled }),
				"settings.save(恢复插件工具组)",
			);
		},
	);
	const restoredSources = validatePluginToolSources(
		expectOk(await call("catalog.plugin-tools", {}), "catalog.plugin-tools(恢复后)"),
		"catalog.plugin-tools(恢复后)",
	);
	const restoredEntry = restoredSources.index.get(targetGroup);
	assert(
		restoredEntry !== undefined && restoredEntry.group.excluded === false,
		`恢复设置后工具组 ${targetGroup} 不应仍被排除`,
	);

	// 5) 「当前会话未提供」置灰的数据前提：来源表（全集）含某组，而会话 A 的 catalog.mcp
	//    不含对应伪 server。客户端（groupPluginServers）据此合成只读卡片并置灰。
	//    是否存在取决于当前预设提供的工具集，故不做硬断言、不依赖具体组名。
	const missingGroups = [...restoredSources.index.entries()]
		.filter(([group, entry]) => !sessionServers.has(group) && entry.group.excluded === false)
		.map(([group]) => group);
	if (missingGroups.length > 0) {
		// 两次响应的数据差异必须真实成立：来源全集的组在会话目录里没有对应伪 server。
		const sessionServerNames = new Set([...sessionServers.keys()].map((group) => `plugin:${group}`));
		for (const group of missingGroups) {
			assert(!sessionServerNames.has(`plugin:${group}`), `「当前会话未提供」的组 ${group} 不应出现在 catalog.mcp 会话视图`);
		}
		const sample = missingGroups.slice(0, 3).join(", ");
		console.log(`  插件工具数据前提：来源全集含 ${missingGroups.length} 个本会话未提供的组（${sample}${missingGroups.length > 3 ? "…" : ""}）`);
	}
	else {
		console.log("  插件工具数据前提：本环境默认预设覆盖来源全集，未自然出现「当前会话未提供」的组（柔性判据，跳过该子断言）");
	}
}

// ---------------------------------------------------------------------------
// 检查 10c：项目 .mcp.json 的发现、启动与连接
// ---------------------------------------------------------------------------

/**
 * 项目 MCP 检查。
 *
 * 在探针会话 A 的 workDir 写一份 `.mcp.json`（最小 stdio MCP server + 冲突/不支持项），
 * 验证：发现只展示不执行；工作区层「启动+连接」后继承会话连上；继承会话保存断开/重连；
 * 工作区停止后会话保存的连接不会挂载；文件变化使状态失效；子代理继承；显式方案会话
 * 未保存时只是预览、保存后才启动并连接；检查结束恢复设置、工作区层与会话层。
 */
async function checkProjectMcp(ctx) {
	const { state } = ctx;
	requireHost(ctx);
	const call = (op, args) => postOp(state.origin, state.cookie, op, args);
	// 单独跑 `--only project-mcp` 时 real-assembly 不在链里，需补等探针结果。
	if (state.probeResult === undefined) state.probeResult = await waitForProbeResult(state);
	const sessionId = state.probeResult?.sessionA;
	const workDir = state.probe.workDir;
	assert(typeof sessionId === "string" && sessionId !== "", "项目 MCP 检查需要探针会话 A");
	const file = join(workDir, ".mcp.json");
	const fixture = join(PROJECT_ROOT, "scripts", "acceptance", "fixtures", "minimal-mcp.mjs");
	const trigger = state.probe.mcpTrigger;
	const triggerResult = `${trigger}.result.json`;
	assert(existsSync(fixture), `缺少最小 MCP server 夹具：${fixture}`);

	const before = expectOk(await call("settings.get", {}), "settings.get(project-mcp)");
	const originalSettings = before.settings?.projectMcp ?? { enabled: false };
	const beforeLayers = expectOk(await call("layer.list", {}), "layer.list(project-mcp)");
	const originalLayer = (beforeLayers.items ?? []).find(
		(layer) => asRecord(layer, "layer").scope === "workspace" && asRecord(layer, "layer").cwd === workDir,
	);
	const originalSession = asRecord(
		expectOk(await call("session.state", { sessionId }), "session.state(project-mcp)").layers?.session ?? {},
		"session layer(project-mcp)",
	);
	const workspaceKey = workspaceKeyOf(workDir);
	/** 保存工作区的项目 MCP 状态；保留该层原有的其他覆盖与方案绑定。 */
	const saveWorkspaceState = async (started, connected, fileHash) => {
		const current = expectOk(await call("layer.list", {}), "layer.list(current)").items?.find(
			(layer) => asRecord(layer, "layer").scope === "workspace" && asRecord(layer, "layer").cwd === workDir,
		);
		const existing = current === undefined ? undefined : asRecord(current, "layer");
		expectOk(await call("layer.set", {
			scope: "workspace",
			cwd: workDir,
			planId: existing?.planId ?? null,
			overrides: {
				...(asRecord(existing?.overrides ?? {}, "workspace overrides")),
				projectMcp: { root: workDir, fileHash, started, connected },
			},
			}), "layer.set(项目 MCP 状态)");
	};
	/**
	 * 保存会话层的项目 MCP 状态（等同面板点「保存到本会话」）。
	 *
	 * 面板上的勾选在保存前只是草稿，Host 侧只有 `session.set` 会写会话层；
	 * 这里保留会话层原有的其它覆盖，只替换 `projectMcp`。
	 */
	const saveSessionState = async (started, connected, fileHash, planId) => {
		const current = asRecord(
			expectOk(await call("session.state", { sessionId }), "session.state(current)").layers?.session ?? {},
			"session layer(current)",
		);
		expectOk(await call("session.set", {
			sessionId,
			...(planId === undefined ? {} : { planId }),
			overrides: {
				...(asRecord(current.overrides ?? {}, "session overrides")),
				projectMcp: { root: workDir, fileHash, started, connected },
			},
		}), "session.set(项目 MCP 状态)");
	};
	/** 把会话层还原成检查前的样子。 */
	const restoreSession = () => restoreSessionLayer(call, sessionId, originalSession);
	try {
		expectOk(await call("settings.save", { projectMcp: { enabled: true } }), "settings.save(项目 MCP 开关)");
		writeFileSync(
			file,
			JSON.stringify({
				mcpServers: {
					minimal: {
						command: process.execPath,
						args: [fixture],
						env: { MINIMAL_MCP_PREFIX: "project_mcp" },
					},
					// 与宿主夹具的 fake server 同名：应是冲突，不挂载。
					fake: { command: process.execPath, args: [fixture] },
					// 不支持的 transport 与变量展开：只展示原因，不挂载。
					"sse-server": { type: "sse", url: "https://example.com/sse" },
					templated: { command: process.execPath, args: ["${TOKEN}"] },
				},
			}, null, 2),
			"utf8",
		);

		const discovered = expectOk(await call("mcp.discovery", { sessionId }), "mcp.discovery");
		const view = asRecord(discovered.discovery, "mcp.discovery.discovery");
		assert(view.enabled === true, "项目 MCP 开关应已打开");
		assert(view.mode === "inherited", `探针会话应继承工作区，实际 mode=${String(view.mode)}`);
		assert(view.file === file, `发现文件应为 ${file}，实际 ${String(view.file)}`);
		assert(view.root === workDir, `项目根应为 ${workDir}，实际 ${String(view.root)}`);
		assert(typeof view.fileHash === "string" && /^[0-9a-f]{64}$/u.test(view.fileHash), "项目 MCP 文件应计算 sha256");
		const ping = expectOk(await call("ping", {}), "ping");
		const ops = Array.isArray(ping.ops) ? ping.ops : [];
		assert(
			!ops.includes("mcp.discovery.connect") && !ops.includes("mcp.discovery.disconnect"),
			"项目 MCP 不得有不经保存就写会话层的 op",
		);
		assert(ops.includes("mcp.discovery.retry"), "重试 op 应保留（只重新对账，不改配置）");
		const items = new Map((view.items ?? []).map((raw) => {
			const item = asRecord(raw, "mcp.discovery item");
			return [String(item.name), item];
		}));
		assert(items.get("minimal")?.status === "pending", "发现后 minimal 应处于待命状态（不自动执行）");
		assert(items.get("minimal")?.started === false, "工作区未启动时 minimal 不应处于启动态");
		assert(items.get("minimal")?.shouldConnect === false, "工作区未启动时不应触发连接");
		assert(items.get("fake")?.status === "conflict", "与宿主同名 server 应标记冲突");
		assert(items.get("sse-server")?.status === "unsupported", "sse transport 应标记不支持");
		assert(items.get("templated")?.status === "unsupported", "${...} 变量展开应标记不支持");

		// 工作区层：启动 + 默认连接，继承会话应自动连上。
		await saveWorkspaceState(["minimal"], ["minimal"], view.fileHash);
		const connectedServer = await waitForProjectMcpInheritance(call, sessionId);
		assert(connectedServer !== undefined, "工作区启动并连接后，继承会话应自动挂上 minimal");
		const afterStart = asRecord(
			expectOk(await call("mcp.discovery", { sessionId }), "mcp.discovery(已启动)").discovery,
			"mcp.discovery(已启动)",
		);
		const startedItem = (afterStart.items ?? []).map((raw) => asRecord(raw, "已启动 item"))
			.find((item) => item.name === "minimal");
		assert(startedItem?.started === true, "工作区启动后视图应标记 started");
		assert(startedItem?.shouldConnect === true, "工作区默认连接后视图应标记 shouldConnect");
		assert(Number(startedItem?.toolCount) >= 1, "连接后应至少有 1 个工具");

		// 旧的信任字段已删除；设置里只保留发现开关。
		const afterConnect = expectOk(await call("settings.get", {}), "settings.get(连接后)");
		assert(
			afterConnect.settings?.projectMcp?.trusted === undefined,
			"项目 MCP 设置不应再有 trusted 字段",
		);

		// 真实会话目录里出现 minimal server 与工具。
		const catalog = expectOk(await call("catalog.mcp", { sessionId }), "catalog.mcp(项目 MCP)");
		const server = (catalog.servers ?? []).map((raw) => asRecord(raw, "catalog.mcp server")).find((item) => item.name === "minimal");
		assert(server !== undefined, "连接后 catalog.mcp 应列出 minimal");
		assert(server.enabled === true && server.connected === true, "minimal 在会话中应启用且已连接");
		assert(
			(server.tools ?? []).some((raw) => {
				const tool = asRecord(raw, "catalog.mcp tool");
				return tool.publicName === "mcp__minimal__project_mcp_echo" && tool.enabled === true;
			}),
			"minimal 的工具 mcp__minimal__project_mcp_echo 应进入会话",
		);

		// 继承会话只能管连接：保存「断开」后回到待命，工作区状态不变。
		await saveSessionState([], [], view.fileHash);
		const afterDisconnect = asRecord(
			expectOk(await call("mcp.discovery", { sessionId }), "mcp.discovery(断开后)").discovery,
			"mcp.discovery(断开后)",
		);
		const disconnectedItem = (afterDisconnect.items ?? []).map((raw) => asRecord(raw, "断开后 item"))
			.find((item) => item.name === "minimal");
		assert(disconnectedItem?.started === true, "会话断开不应改变工作区启动态");
		assert(disconnectedItem?.shouldConnect === false, "会话断开后不应再自动连接");
		assert(await waitForProjectMcpAbsent(call, sessionId), "断开后工具应从会话消失");

		// 继承会话可以重新连接（工作区仍处于启动态）。
		await saveSessionState([], ["minimal"], view.fileHash);
		assert(await waitForProjectMcpInheritance(call, sessionId) !== undefined, "重新连接后 minimal 应恢复");

		// 子代理继承：父会话挂载的项目 MCP 应复制到新的子 Agent scope。
		rmSync(triggerResult, { force: true });
		writeFileSync(trigger, "go", "utf8");
		const childSession = await waitForMcpChildSession(triggerResult);
		const inherited = await waitForProjectMcpInheritance(call, childSession);
		console.log(`  子代理继承检查：child=${childSession} server=${JSON.stringify(inherited)}`);
		assert(inherited !== undefined, "子代理应继承父会话已挂载的项目 MCP（catalog.mcp 应出现 minimal）");
		assert(
			(inherited.tools ?? []).some((raw) => asRecord(raw, "子代理 catalog.mcp tool").publicName === "mcp__minimal__project_mcp_echo"),
			"子代理继承的项目 MCP 工具应进入其会话",
		);

		// 显式方案会话：按草稿方案预览不写层、不改变连接；保存「启动并连接」后才挂上，保存关闭后断开。
		await ensureFixtures(ctx);
		const planId = state.planA.id;
		// 先还原会话层，去掉本会话的连接覆盖：会话回到「工作区默认连接」，没有会话级项目 MCP 状态。
		await restoreSession();
		assert(await waitForProjectMcpInheritance(call, sessionId) !== undefined, "还原会话层后应按工作区默认连上");
		const preview = asRecord(
			expectOk(await call("mcp.discovery", { sessionId, planId }), "mcp.discovery(草稿方案预览)").discovery,
			"mcp.discovery(草稿方案预览).discovery",
		);
		assert(preview.mode === "plan", `按草稿方案预览应为显式方案模式，实际 mode=${String(preview.mode)}`);
		const previewItem = (preview.items ?? []).map((raw) => asRecord(raw, "预览 item")).find((item) => item.name === "minimal");
		assert(previewItem?.started === false && previewItem?.shouldConnect === false, "显式方案不继承工作区：预览里 minimal 应未启动");
		const afterPreview = asRecord(
			expectOk(await call("session.state", { sessionId }), "session.state(预览后)").layers?.session ?? {},
			"session layer(预览后)",
		);
		assert((afterPreview.planId ?? null) === (originalSession.planId ?? null), "预览不得把方案写进会话层");
		assert(
			JSON.stringify(afterPreview.overrides ?? {}) === JSON.stringify(originalSession.overrides ?? {}),
			"预览不得改写会话层的覆盖项",
		);
		assert(await waitForProjectMcpInheritance(call, sessionId) !== undefined, "预览不得改变现有连接");

		await saveSessionState(["minimal"], ["minimal"], view.fileHash, planId);
		assert(await waitForProjectMcpInheritance(call, sessionId) !== undefined, "保存「启动并连接」后 minimal 应挂上");
		const explicit = asRecord(
			expectOk(await call("mcp.discovery", { sessionId }), "mcp.discovery(显式方案)").discovery,
			"mcp.discovery(显式方案).discovery",
		);
		assert(explicit.mode === "plan", "保存后应按显式方案模式运行");
		await saveSessionState([], [], view.fileHash, planId);
		assert(await waitForProjectMcpAbsent(call, sessionId), "保存关闭后 minimal 应断开");

		// 预览提示词：草稿里勾上「启动并连接」但没保存时，也要能看到它的 MCP 段。
		const beforeDraftPreview = asRecord(
			expectOk(await call("session.state", { sessionId }), "session.state(草稿预览前)").layers?.session ?? {},
			"session layer(草稿预览前)",
		);
		const draftPreview = expectOk(
			await call("preview.prompt", { sessionId, planId, projectMcp: ["minimal"] }),
			"preview.prompt(草稿项目 MCP)",
		);
		const draftSections = (draftPreview.sections ?? []).map((raw) => asRecord(raw, "草稿预览段"));
		const draftProjectSection = draftSections.find((section) => section.name === "mcp:minimal");
		assert(draftProjectSection !== undefined, "勾选「启动并连接」后，预览应包含 mcp:minimal 段");
		assert(Number(draftProjectSection.chars) > 0, "预览的 mcp:minimal 段应带上 server 的 instructions");
		assert(
			typeof draftPreview.note === "string" && draftPreview.note.includes("临时连接"),
			"预览要说明为展示 MCP 段临时连接了项目 server",
		);
		const afterDraftPreview = asRecord(
			expectOk(await call("session.state", { sessionId }), "session.state(草稿预览后)").layers?.session ?? {},
			"session layer(草稿预览后)",
		);
		assert(JSON.stringify(afterDraftPreview) === JSON.stringify(beforeDraftPreview), "预览不得写会话层");
		assert(await waitForProjectMcpAbsent(call, sessionId), "预览不得把 minimal 真的挂上");

		// 还原会话层，回到继承工作区（工作区仍是启动+连接）。
		await restoreSession();
		assert(await waitForProjectMcpInheritance(call, sessionId) !== undefined, "还原会话层后应按工作区默认重新连上");

		// 草稿里关掉已挂载的项目 MCP：预览要排除它的 MCP 段，但真实连接保持不变。
		const realPreview = expectOk(await call("preview.prompt", { sessionId }), "preview.prompt(真实装配)");
		assert(
			(realPreview.sections ?? []).some((raw) => asRecord(raw, "真实预览段").name === "mcp:minimal"),
			"真实装配应包含 minimal 的 MCP 段",
		);
		const hidePreview = expectOk(
			await call("preview.prompt", { sessionId, planId: "", projectMcp: [] }),
			"preview.prompt(草稿关掉项目 MCP)",
		);
		assert(
			!(hidePreview.sections ?? []).some((raw) => asRecord(raw, "排除预览段").name === "mcp:minimal"),
			"草稿关掉的项目 MCP 段不应出现在预览里",
		);
		assert(
			typeof hidePreview.note === "string" && hidePreview.note.includes("保存后会断开"),
			"预览要说明该 server 保存后会断开",
		);
		assert(await waitForProjectMcpInheritance(call, sessionId) !== undefined, "预览不得真的断开");

		// 工作区停止：继承会话不能再连接，已挂载项应被断开。
		await saveWorkspaceState([], [], view.fileHash);
		assert(await waitForProjectMcpAbsent(call, sessionId), "工作区停止后已挂载项应断开");
		const stopped = asRecord(
			expectOk(await call("mcp.discovery", { sessionId }), "mcp.discovery(未启动)").discovery,
			"mcp.discovery(未启动)",
		);
		const stoppedItem = (stopped.items ?? []).map((raw) => asRecord(raw, "未启动 item"))
			.find((item) => item.name === "minimal");
		assert(stoppedItem?.started === false, "工作区停止后视图应标记未启动");
		// 未启动时即使会话层保存了连接也不会挂载。
		await saveSessionState([], ["minimal"], view.fileHash);
		assert(await waitForProjectMcpAbsent(call, sessionId), "工作区未启动时会话保存的连接不得挂载 minimal");

		// 重新启动并连接，再修改文件：旧 hash 状态失效，需要重新启动。
		await saveWorkspaceState(["minimal"], ["minimal"], view.fileHash);
		assert(await waitForProjectMcpInheritance(call, sessionId) !== undefined, "重新启动后 minimal 应恢复");
		writeFileSync(
			file,
			JSON.stringify({
				mcpServers: {
					minimal: {
						command: process.execPath,
						args: [fixture],
						env: { MINIMAL_MCP_PREFIX: "project_mcp_v2" },
					},
				},
			}, null, 2),
			"utf8",
		);
		// 文件变化本身不会触发同步；重写一次工作区层让运行时重新对账（旧 hash 因此失效）。
		await saveWorkspaceState(["minimal"], ["minimal"], view.fileHash);
		const changed = expectOk(await call("mcp.discovery", { sessionId }), "mcp.discovery(文件变化)");
		assert(changed.discovery?.stale === true, "文件内容变化后旧状态应标记 stale");
		const changedItem = (changed.discovery?.items ?? []).map((raw) => asRecord(raw, "变更后 item"))
			.find((item) => item.name === "minimal");
		assert(changedItem?.started === false, "文件变化后启动状态应失效");
		assert(changedItem?.shouldConnect === false, "文件变化后不应再自动连接");
		assert(await waitForProjectMcpAbsent(call, sessionId), "文件变化后工具应从会话消失");
	}
	finally {
		try {
			rmSync(file, { force: true });
			rmSync(trigger, { force: true });
			rmSync(triggerResult, { force: true });
		}
		catch {
			// 清理失败不掩盖主体断言。
		}
		await restoreSession().catch(() => undefined);
		// 恢复原设置与工作区层；即使主体失败也要执行。
		await call("settings.save", { projectMcp: { enabled: originalSettings.enabled === true } }).catch(() => undefined);
		if (originalLayer === undefined) {
			await call("layer.clear", { scope: "workspace", key: workspaceKey }).catch(() => undefined);
		}
		else {
			const layer = asRecord(originalLayer, "original layer");
			await call("layer.set", {
				scope: "workspace",
				cwd: workDir,
				planId: layer.planId ?? null,
				overrides: asRecord(layer.overrides ?? {}, "original overrides"),
			}).catch(() => undefined);
		}
	}
}

// ---------------------------------------------------------------------------
// 检查 9f：项目 MCP 的冻结语义（locked / 重新接管恢复 / 未启动拒绝连接）
// ---------------------------------------------------------------------------

/**
 * 项目 MCP 冻结检查。
 *
 * 1. 冻结会话调用 `mcp.discovery.retry`（以及 `session.set` / `session.reset`）返回 `locked`；
 * 2. 冻结时写回的启动/连接状态在重新接管时按它恢复，之后不再跟随工作区；
 * 3. 工作区取消启动后，继承会话保存的连接不会挂载。
 *
 * 冻结本身由「会话层先存在、Agent 后接管」复现：检查方按运行时同形写好
 * `frozenAt` + `snapshot` + `overrides.projectMcp`，再由探针按该 id 建 Agent。
 */
async function checkProjectMcpFreeze(ctx) {
	const { state } = ctx;
	requireHost(ctx);
	const call = callOp(state);
	if (state.probeResult === undefined) state.probeResult = await waitForProbeResult(state);
	const probeSession = state.probeResult.sessionA;
	const workDir = state.probe.workDir;
	const file = join(workDir, ".mcp.json");
	const fixture = join(PROJECT_ROOT, "scripts", "acceptance", "fixtures", "minimal-mcp.mjs");
	assert(existsSync(fixture), `缺少最小 MCP server 夹具：${fixture}`);

	const before = expectOk(await call("settings.get", {}), "settings.get(project-mcp-freeze)");
	const originalSettings = before.settings?.projectMcp ?? { enabled: false };
	const beforeLayers = expectOk(await call("layer.list", {}), "layer.list(project-mcp-freeze)");
	const originalLayer = (beforeLayers.items ?? []).find(
		(layer) => asRecord(layer, "layer").scope === "workspace" && asRecord(layer, "layer").cwd === workDir,
	);
	const frozenId = `qa-frozen-mcp-${String(Date.now())}`;
	const originalProbeSession = asRecord(
		expectOk(await call("session.state", { sessionId: probeSession }), "session.state(project-mcp-freeze)").layers?.session ?? {},
		"probe session layer(project-mcp-freeze)",
	);
	/** 把探针会话层还原成检查前的样子（会话层是整份替换，必须带回原有覆盖）。 */
	const restoreProbeSession = () => restoreSessionLayer(call, probeSession, originalProbeSession);
	/** 保存工作区层的项目 MCP 状态；保留该层原有的其他覆盖与方案绑定。 */
	const saveWorkspaceState = async (started, connected, fileHash) => {
		const current = expectOk(await call("layer.list", {}), "layer.list(current)").items?.find(
			(layer) => asRecord(layer, "layer").scope === "workspace" && asRecord(layer, "layer").cwd === workDir,
		);
		const existing = current === undefined ? undefined : asRecord(current, "layer");
		expectOk(await call("layer.set", {
			scope: "workspace",
			cwd: workDir,
			planId: existing?.planId ?? null,
			overrides: {
				...(asRecord(existing?.overrides ?? {}, "workspace overrides")),
				projectMcp: { root: workDir, fileHash, started, connected },
			},
		}), "layer.set(项目 MCP 状态)");
	};
	try {
		expectOk(await call("settings.save", { projectMcp: { enabled: true } }), "settings.save(项目 MCP 开关)");
		writeFileSync(
			file,
			JSON.stringify({
				mcpServers: {
					minimal: {
						command: process.execPath,
						args: [fixture],
						env: { MINIMAL_MCP_PREFIX: "project_mcp" },
					},
				},
			}, null, 2),
			"utf8",
		);
		const discovered = asRecord(
			expectOk(await call("mcp.discovery", { sessionId: probeSession }), "mcp.discovery(冻结基线)").discovery,
			"mcp.discovery(冻结基线)",
		);
		const fileHash = discovered.fileHash;
		assert(typeof fileHash === "string" && /^[0-9a-f]{64}$/u.test(fileHash), "项目 MCP 文件应计算 sha256");

		// 工作区启动并连接：未冻结会话先连上，作为冻结后的对照。
		await saveWorkspaceState(["minimal"], ["minimal"], fileHash);
		assert(await waitForProjectMcpInheritance(call, probeSession) !== undefined, "工作区启动后继承会话应连上 minimal");

		// 冻结层：快照 + 冻结时写回的启动/连接状态；Agent 后接管，restore 应按它恢复。
		writeFrozenSessionLayer(state, frozenId, {
			projectMcp: { root: workDir, fileHash, started: ["minimal"], connected: ["minimal"] },
		});
		assert((await createProbeAgent(ctx, frozenId)) === frozenId, "探针应按指定 id 创建冻结会话");
		const frozenState = expectOk(await call("session.state", { sessionId: frozenId }), "session.state(冻结)");
		assert(frozenState.frozen === true, "预写 frozenAt 的会话应被识别为冻结");
		assert(await waitForProjectMcpInheritance(call, frozenId) !== undefined, "冻结会话重新接管时应按冻结状态恢复 minimal");
		const frozenDiscovery = asRecord(
			expectOk(await call("mcp.discovery", { sessionId: frozenId }), "mcp.discovery(冻结)").discovery,
			"mcp.discovery(冻结)",
		);
		const frozenItem = (frozenDiscovery.items ?? [])
			.map((raw) => asRecord(raw, "冻结 item"))
			.find((item) => item.name === "minimal");
		assert(frozenItem?.started === true, "冻结视图应保留启动状态");
		assert(frozenItem?.shouldConnect === true, "冻结视图应保留连接状态");

		// 冻结后连接状态与配置都不可改。
		expectBusinessError(await call("mcp.discovery.retry", { sessionId: frozenId, names: ["minimal"] }), "冻结后 retry", "locked");
		expectBusinessError(await call("session.set", { sessionId: frozenId, planId: null }), "冻结后 session.set", "locked");
		expectBusinessError(await call("session.reset", { sessionId: frozenId }), "冻结后 session.reset", "locked");

		// 冻结会话不跟随工作区：取消启动后已挂载项保持。
		await saveWorkspaceState([], [], fileHash);
		const stillThere = expectOk(await call("catalog.mcp", { sessionId: frozenId }), "catalog.mcp(冻结,工作区已停)");
		assert(
			(stillThere.servers ?? []).some((server) => server?.name === "minimal"),
			"冻结会话不应跟随工作区取消启动",
		);

		// 未启动时继承会话保存的连接不会挂载。
		const probeState = asRecord(
			expectOk(await call("session.state", { sessionId: probeSession }), "session.state(未启动)").layers?.session ?? {},
			"probe session layer",
		);
		expectOk(await call("session.set", {
			sessionId: probeSession,
			planId: probeState.planId ?? null,
			overrides: {
				...(asRecord(probeState.overrides ?? {}, "probe session overrides")),
				projectMcp: { root: workDir, fileHash, started: [], connected: ["minimal"] },
			},
		}), "session.set(未启动时保存连接)");
		assert(await waitForProjectMcpAbsent(call, probeSession), "工作区未启动时保存的连接不得挂载 minimal");
		await restoreProbeSession();

		// 恢复工作区启动态，避免影响后续检查（finally 还会按原始层恢复）。
		await saveWorkspaceState(["minimal"], ["minimal"], fileHash);
	}
	finally {
		rmSync(file, { force: true });
		rmSync(sessionLayerFile(state, frozenId), { force: true });
		rmSync(`${state.probe.agentTrigger}.result.json`, { force: true });
		await restoreProbeSession().catch(() => undefined);
		await call("settings.save", { projectMcp: { enabled: originalSettings.enabled === true } }).catch(() => undefined);
		if (originalLayer === undefined) {
			await call("layer.clear", { scope: "workspace", key: workspaceKeyOf(workDir) }).catch(() => undefined);
		}
		else {
			const layer = asRecord(originalLayer, "original layer");
			await call("layer.set", {
				scope: "workspace",
				cwd: workDir,
				planId: layer.planId ?? null,
				overrides: asRecord(layer.overrides ?? {}, "original overrides"),
			}).catch(() => undefined);
		}
	}
}

// ---------------------------------------------------------------------------
// 检查 10b：技能来源设置（settings.get/save、热生效与路径校验）
// ---------------------------------------------------------------------------

async function checkSettingsSources(ctx) {
	const { state } = ctx;
	requireHost(ctx);
	const call = (op, args) => postOp(state.origin, state.cookie, op, args);

	const before = expectOk(await call("settings.get", {}), "settings.get");
	const effective = asRecord(before.effective, "settings.get effective");
	assert(!("openaiSkills" in effective), "settings.get effective 不应再有 openaiSkills（该开关已移除）");
	assert(Array.isArray(effective.extraRoots), "settings.get effective.extraRoots 必须是数组");
	assert(Array.isArray(before.hostRoots), "settings.get hostRoots 必须是数组（DSH 提供的技能根）");
	assert(Array.isArray(before.knownSources), "settings.get knownSources 必须是数组");
	// Host 下发的文案引用：{key, params?}，纯文本兼容旧版 Host / 第三方来源。
	const isLocalizedText = (value) => {
		if (typeof value === "string") return value.trim() !== "";
		return value !== null && typeof value === "object" && typeof value.key === "string" && value.key !== "";
	};
	// 「排除来源」列出的每个标签都要能说明自己对应哪个目录（与 hostRoots 同一套字段）。
	const sourceRoots = asRecord(before.sourceRoots, "settings.get sourceRoots");
	for (const label of before.knownSources) {
		assert(typeof label === "string" && label !== "", "knownSources 元素必须是非空字符串");
		const info = asRecord(sourceRoots[label], `sourceRoots.${String(label)}`);
		assert(isLocalizedText(info.path), `来源 ${String(label)} 缺少候选路径写法`);
		assert(isLocalizedText(info.note), `来源 ${String(label)} 缺少说明文案`);
		const hasReal = typeof info.resolvedPath === "string" && info.resolvedPath.startsWith("/");
		const hasReason = info.unresolved !== undefined && isLocalizedText(info.unresolved);
		assert(hasReal || hasReason, `来源 ${String(label)} 既没有真实目录也没有说明原因`);
	}
	// 每个来源都要能被解释：要么给出真实目录，要么说明解析不出来的原因。
	const hostRoots = before.hostRoots;
	assert(hostRoots.length > 0, "hostRoots 不应为空");
	for (const entry of hostRoots) {
		const root = asRecord(entry, "hostRoots 条目");
		assert(isLocalizedText(root.path), "hostRoots 条目的 path 必须是文案引用或符号写法");
		assert(typeof root.source === "string" && root.source !== "", "hostRoots 条目的 source 必须是非空字符串");
		assert(isLocalizedText(root.note), `hostRoots 条目 ${JSON.stringify(root.path)} 缺少说明文案`);
		const hasReal = typeof root.resolvedPath === "string" && root.resolvedPath.startsWith("/");
		const hasReason = root.unresolved !== undefined && isLocalizedText(root.unresolved);
		assert(
			hasReal || hasReason,
			`hostRoots 条目 ${JSON.stringify(root.path)} 既没有真实目录也没有说明原因`,
		);
		if (hasReal) {
			assert(typeof root.exists === "boolean", `hostRoots 条目 ${JSON.stringify(root.path)} 的真实目录要标注是否存在`);
		}
	}
	// 当前环境设置了 $DSH_HOME，因此这一行必须解析出真实目录。
	const userDsh = hostRoots.find((entry) => asRecord(entry, "entry").source === "user-dsh");
	assert(userDsh !== undefined, "hostRoots 应包含 user-dsh 来源");
	assert(
		typeof asRecord(userDsh, "user-dsh").resolvedPath === "string",
		"$DSH_HOME/skills 应解析出真实目录",
	);

	// 指令来源：宿主的读取位置（含两条用户级根）+ 本插件补充目录。
	// `step` 是 1 起的读取序号，不是技能 rank，也不是 system prompt 的顺序值。
	const instructionSources = before.instructionSources;
	assert(
		Array.isArray(instructionSources) && instructionSources.length > 0,
		"settings.get instructionSources 必须是数组（指令来源表）",
	);
	for (const entry of instructionSources) {
		const source = asRecord(entry, "instructionSources 条目");
		assert(typeof source.source === "string" && source.source !== "", "instructionSources 条目的 source 必须是非空字符串");
		assert(
			Number.isInteger(source.step) && source.step >= 1 && source.step <= 10,
			`instructionSources 条目 ${String(source.source)} 的 step 必须是 1 起的读取序号`,
		);
		assert(
			Array.isArray(source.files) && source.files.length > 0,
			`instructionSources 条目 ${String(source.source)} 应说明读取哪些文件名`,
		);
		assert(isLocalizedText(source.note), `instructionSources 条目 ${String(source.source)} 缺少说明文案`);
		const hasReal = typeof source.resolvedPath === "string" && source.resolvedPath.startsWith("/");
		const hasReason = source.unresolved !== undefined && isLocalizedText(source.unresolved);
		assert(hasReal || hasReason, `instructionSources 条目 ${String(source.source)} 既没有真实路径也没有说明原因`);
		if (hasReal) {
			assert(typeof source.exists === "boolean", `instructionSources 条目 ${String(source.source)} 的真实路径要标注是否存在`);
		}
	}
	const instructionSteps = instructionSources.map((entry) => asRecord(entry, "entry").step);
	assert(
		JSON.stringify(instructionSteps) === JSON.stringify([...instructionSteps].sort((left, right) => left - right)),
		"instructionSources 必须按读取序号升序",
	);
	assert(
		instructionSources.some((entry) => asRecord(entry, "entry").source === "user-dsh"),
		"instructionSources 应包含 user-dsh（$DSH_HOME/AGENTS.md）",
	);

	const root = mkdtempSync(join(tmpdir(), "pscope-skills-"));
	try {
		const skillDir = join(root, "settings-probe-skill");
		mkdirSync(skillDir);
		writeFileSync(join(skillDir, "SKILL.md"), "---\nname: settings-probe-skill\ndescription: acceptance probe\n---\n# Probe\n", "utf8");
		const saved = expectOk(
			await call("settings.save", { skillRoots: [root], disabledSkillSources: [] }),
			"settings.save",
		);
		const savedSettings = asRecord(saved.settings, "settings.save settings");
		assert(Array.isArray(savedSettings.skillRoots) && savedSettings.skillRoots.includes(root), "settings.save 未保存技能根");
		const catalogBody = expectOk(await call("catalog.skills", { cwd: PROJECT_ROOT }), "catalog.skills(settings)");
		const items = catalogBody.items;
		assert(Array.isArray(items), "catalog.skills items 必须是数组");
		assert(
			items.some((item) => item?.name === "settings-probe-skill" && item?.source === "openai-custom"),
			"保存自定义技能根后 catalog.skills 未发现新技能",
		);
		expectOk(
			await call("settings.save", { skillRoots: [root], disabledSkillSources: ["openai-custom"] }),
			"settings.save(exclude source)",
		);
		const filtered = expectOk(await call("catalog.skills", { cwd: PROJECT_ROOT }), "catalog.skills(exclude source)");
		assert(
			!filtered.items.some((item) => item?.name === "settings-probe-skill"),
			"排除 openai-custom 来源后 catalog.skills 仍返回该技能",
		);
		// 旧客户端仍可能带 openaiSkills：接受但忽略，不落盘。
		const legacy = expectOk(
			await call("settings.save", { openaiSkills: true, skillRoots: [root], disabledSkillSources: [] }),
			"settings.save(legacy openaiSkills)",
		);
		assert(
			!("openaiSkills" in asRecord(legacy.settings, "settings.save settings")),
			"废弃的 openaiSkills 不应写回 settings.json",
		);
		const bad = await call("settings.save", { skillRoots: ["./relative"], disabledSkillSources: [] });
		assert(bad.status === 200 && bad.json?.ok === false && bad.json.code === "bad-request", "相对路径技能根必须返回 bad-request");
	}
	finally {
		try {
			await call("settings.save", { skillRoots: [], disabledSkillSources: [] });
		}
		catch {
			/* 清理失败不覆盖原始断言结果；临时根随后删除。 */
		}
		rmSync(root, { recursive: true, force: true });
	}

	// 指令来源排除：设置持久化、生效值与 catalog.agents 的排除态必须一致。
	try {
		const excludedSave = expectOk(
			await call("settings.save", { disabledInstructionSources: ["user-dsh"] }),
			"settings.save(disabledInstructionSources)",
		);
		assert(
			asStringArray(asRecord(excludedSave.settings, "settings.save settings").disabledInstructionSources ?? [], "disabledInstructionSources")
				.includes("user-dsh"),
			"settings.save 未保存 disabledInstructionSources",
		);
		assert(
			asStringArray(asRecord(excludedSave.effective, "settings.save effective").disabledInstructionSources ?? [], "effective.disabledInstructionSources")
				.includes("user-dsh"),
			"settings.save 的生效值应包含被排除的指令来源",
		);
		const excludedAgents = expectOk(await call("catalog.agents", { cwd: PROJECT_ROOT }), "catalog.agents(excluded source)");
		for (const item of excludedAgents.items) {
			const entry = asRecord(item, "catalog.agents item");
			assert(typeof entry.source === "string" && entry.source !== "", "catalog.agents 条目应带来源标签");
			if (entry.source === "user-dsh") {
				assert(entry.sourceExcluded === true, "被排除来源的指令文件应标记 sourceExcluded");
				assert(entry.enabled === false, "被排除来源的指令文件应显示为未启用");
			}
			else {
				assert(entry.sourceExcluded !== true, `未排除来源 ${String(entry.source)} 不应被标记 sourceExcluded`);
			}
		}
		const badSource = await call("settings.save", { disabledInstructionSources: ["Bad Source!"] });
		assert(
			badSource.status === 200 && badSource.json?.ok === false && badSource.json.code === "bad-request",
			"非法指令来源标签必须返回 bad-request",
		);
	}
	finally {
		await call("settings.save", { disabledInstructionSources: [] });
	}
	const resetAgents = expectOk(await call("catalog.agents", { cwd: PROJECT_ROOT }), "catalog.agents(reset source)");
	assert(
		resetAgents.items.every((item) => asRecord(item, "item").sourceExcluded !== true),
		"取消指令来源排除后不应残留 sourceExcluded",
	);
}

/**
 * Skills 市场：多来源设置、本地技能库发现、安装/覆盖/卸载与 skill-market 发现。
 *
 * 全程只使用本地临时技能库，不访问远端市场，因此验收不依赖网络。
 */
async function checkSkillMarket(ctx) {
	const { state } = ctx;
	requireHost(ctx);
	const call = (op, args) => postOp(state.origin, state.cookie, op, args);
	const before = expectOk(await call("settings.get", {}), "settings.get(market)");
	const previousMarkets = Array.isArray(asRecord(before.settings ?? {}, "settings").skillMarkets)
		? asRecord(before.settings ?? {}, "settings").skillMarkets
		: [];
	const root = mkdtempSync(join(tmpdir(), "pscope-market-"));
	try {
		const lib = join(root, "lib");
		const skillDir = join(lib, "market-probe-skill");
		mkdirSync(skillDir, { recursive: true });
		writeFileSync(
			join(skillDir, "SKILL.md"),
			"---\nname: market-probe-skill\ndescription: Skills market acceptance probe\n---\n# Probe\n",
			"utf8",
		);
		writeFileSync(join(skillDir, "extra.md"), "extra file\n", "utf8");

		const saved = expectOk(
			await call("settings.save", { skillMarkets: [{ kind: "local", location: lib, name: "验收技能库" }] }),
			"settings.save(skillMarkets)",
		);
		const markets = asRecord(saved.settings, "settings.save settings").skillMarkets;
		assert(Array.isArray(markets) && markets.length === 1, "settings.save 应保存一个 Skills 市场来源");
		const source = asRecord(markets[0], "skillMarkets[0]");
		assert(source.kind === "local", "本地技能库来源 kind 应为 local");
		assert(typeof source.id === "string" && /^market-[0-9a-f]{12}$/u.test(source.id), "来源 id 应为稳定哈希");

		const catalog = expectOk(await call("market.catalog", { sourceId: source.id }), "market.catalog");
		const items = Array.isArray(catalog.items) ? catalog.items : [];
		const item = items.map((raw) => asRecord(raw, "market item")).find((entry) => entry.name === "market-probe-skill");
		assert(item !== undefined, "market.catalog 应发现本地技能库中的技能");
		assert(item.installed === false, "安装前条目应标 installed=false");
		const skillId = String(item.id);

		const installed = expectOk(
			await call("market.install", { sourceId: source.id, skillId }),
			"market.install",
		);
		assert(asRecord(installed.item, "market.install item").name === "market-probe-skill", "安装返回的技能名不符");

		const afterInstall = expectOk(await call("market.catalog", { sourceId: source.id }), "market.catalog(installed)");
		assert(
			(afterInstall.items ?? []).some((raw) => {
				const entry = asRecord(raw, "market item(after)");
				return entry.id === skillId && entry.installed === true;
			}),
			"安装后目录条目标 installed=true",
		);
		const catalogSkills = expectOk(await call("catalog.skills", { cwd: PROJECT_ROOT }), "catalog.skills(market)");
		const discovered = (catalogSkills.items ?? []).map((raw) => asRecord(raw, "catalog.skills item")).find((entry) => entry.name === "market-probe-skill");
		assert(discovered !== undefined, "安装后的技能应进入 catalog.skills");
		assert(discovered.source === "skill-market", "安装后的技能来源应为 skill-market");
		assert(
			typeof discovered.path === "string" && discovered.path.endsWith("/skills/market-probe-skill/SKILL.md"),
			`安装后的技能路径应位于插件数据目录 skills/ 下，实际：${String(discovered.path)}`,
		);

		const conflict = await call("market.install", { sourceId: source.id, skillId });
		assert(
			conflict.status === 200 && conflict.json?.ok === false && conflict.json.code === "conflict",
			"同名技能未显式 overwrite 时应返回 conflict",
		);
		expectOk(
			await call("market.install", { sourceId: source.id, skillId, overwrite: true }),
			"market.install(overwrite)",
		);
		const installedList = expectOk(await call("market.installed", {}), "market.installed");
		assert(
			(installedList.items ?? []).some((raw) => asRecord(raw, "installed item").name === "market-probe-skill"),
			"market.installed 应列出已安装技能",
		);
		expectOk(await call("market.uninstall", { name: "market-probe-skill" }), "market.uninstall");
		const afterUninstall = expectOk(await call("catalog.skills", { cwd: PROJECT_ROOT }), "catalog.skills(uninstalled)");
		assert(
			!(afterUninstall.items ?? []).some((raw) => asRecord(raw, "catalog.skills item(after)").name === "market-probe-skill"),
			"卸载后 catalog.skills 不应再包含该技能",
		);
		const bad = await call("market.install", { sourceId: source.id, skillId: "../escape" });
		assert(
			bad.status === 200 && bad.json?.ok === false && bad.json.code === "bad-request",
			"越界技能 id 必须返回 bad-request",
		);
	}
	finally {
		try {
			await call("market.uninstall", { name: "market-probe-skill" });
		}
		catch {
			/* 清理失败不覆盖原始断言结果。 */
		}
		try {
			await call("settings.save", { skillMarkets: previousMarkets });
		}
		catch {
			/* 清理失败不覆盖原始断言结果。 */
		}
		rmSync(root, { recursive: true, force: true });
	}
}

// ---------------------------------------------------------------------------
// 检查 10d：读取范围对齐（面板 catalog.skills ⊇ 宿主 agent 视图）
// ---------------------------------------------------------------------------

/**
 * 断言插件面板列出的技能覆盖宿主在 agent scope 里能看到的全部技能。
 *
 * 这是"读取范围与 DSH 完全一致"的核心回归项：宿主看到而面板看不到的技能，
 * 用户就无法在本会话里开关它。
 */
async function checkSkillAlignment(ctx) {
	const { state } = ctx;
	requireHost(ctx);
	const sessionId = state.probeResult?.sessionA;
	assert(typeof sessionId === "string", "需要探针创建的会话来比对技能视图");
	const hostNames = state.probeResult?.scopedSkillNames;
	assert(Array.isArray(hostNames) && hostNames.length > 0, "探针未产出宿主 agent 视图技能列表");

	const body = expectOk(await postOp(state.origin, state.cookie, "catalog.skills", { sessionId }), "catalog.skills(align)");
	assert(Array.isArray(body.items), "catalog.skills items 必须是数组");
	const panelNames = new Set(body.items.map((item) => item.name));
	const missing = hostNames.filter((name) => !panelNames.has(name));
	assert(
		missing.length === 0,
		`面板缺少宿主可见技能（本会话将无法开关）：${JSON.stringify(missing)}`,
	);
	state.alignmentHostCount = hostNames.length;
	state.alignmentPanelCount = panelNames.size;
}

// ---------------------------------------------------------------------------
// 检查 10c：AGENTS.md 会话级禁用（catalog.agents + session.set）
// ---------------------------------------------------------------------------

async function checkAgentsMd(ctx) {
	const { state } = ctx;
	requireHost(ctx);
	const sessionId = state.probeResult?.sessionA;
	assert(typeof sessionId === "string", "需要探针创建的会话来验证 AGENTS.md");
	const call = (op, args) => postOp(state.origin, state.cookie, op, args);

	const before = expectOk(await call("catalog.agents", { sessionId }), "catalog.agents(before)");
	assert(Array.isArray(before.items), "catalog.agents items 必须是数组");
	// 所有条目默认启用；把其中一份写进会话层禁用名单。
	const first = before.items[0];
	if (first === undefined) return; // 该 cwd 没有指令文件时无可验证内容
	assert(first.enabled === true, "初始状态下指令文件应全部启用");

	expectOk(await call("session.set", {
		sessionId,
		planId: null,
		overrides: { agentsMd: { disabled: [first.displayPath] } },
	}), "session.set(agentsMd)");

	const after = expectOk(await call("catalog.agents", { sessionId }), "catalog.agents(after)");
	const target = after.items.find((item) => item.displayPath === first.displayPath);
	assert(target !== undefined, "禁用后该条目仍应出现在清单里");
	assert(target.enabled === false, `禁用后 ${first.displayPath} 应显示为未启用`);

	// 恢复：清空禁用名单，避免影响后续检查。
	expectOk(await call("session.set", { sessionId, planId: null, overrides: {} }), "session.set(reset)");
	const restored = expectOk(await call("catalog.agents", { sessionId }), "catalog.agents(restored)");
	assert(restored.items.every((item) => item.enabled === true), "恢复后指令文件应重新启用");
}

// ---------------------------------------------------------------------------
// 检查 10d：阶段 3 —— 追加指令目录
// ---------------------------------------------------------------------------

async function checkExtraRoots(ctx) {
	const { state } = ctx;
	requireHost(ctx);
	const sessionId = state.probeResult?.sessionA;
	assert(typeof sessionId === "string", "需要探针创建的会话来验证追加根");
	const call = (op, args) => postOp(state.origin, state.cookie, op, args);

	const agentsDir = mkdtempSync(join(tmpdir(), "pscope-xagents-"));
	// 第二份是内容完全相同的副本：清单要标成同一合并组（勾选联动），而不是两条独立行。
	const dupDir = mkdtempSync(join(tmpdir(), "pscope-xagents-dup-"));
	try {
		writeFileSync(join(agentsDir, "AGENTS.md"), "# EXTRA-INSTRUCTION-MARKER\n", "utf8");
		writeFileSync(join(dupDir, "AGENTS.md"), "# EXTRA-INSTRUCTION-MARKER\n", "utf8");
		const saved = expectOk(await call("settings.save", {
			skillRoots: [],
			agentsRoots: [agentsDir, dupDir],
			disabledSkillSources: [],
		}), "settings.save(extraRoots)");
		const savedSettings = asRecord(saved.settings, "settings.save settings");
		assert(Array.isArray(savedSettings.agentsRoots) && savedSettings.agentsRoots.includes(agentsDir),
			"settings.save 未保存 agentsRoots");

		const agentsBody = expectOk(await call("catalog.agents", { sessionId }), "catalog.agents(extra)");
		const extra = agentsBody.items.find((item) => item.absolutePath === join(agentsDir, "AGENTS.md"));
		assert(extra !== undefined, `追加目录里的 AGENTS.md 未出现在清单：${JSON.stringify(agentsBody.items.map((i) => i.absolutePath))}`);

		const duplicate = agentsBody.items.find((item) => item.absolutePath === join(dupDir, "AGENTS.md"));
		assert(duplicate !== undefined, "同内容副本也应出现在清单里");
		assert(duplicate.mergeLeader === extra.displayPath,
			`同内容副本应挂在同一合并组下，实际 leader=${String(duplicate.mergeLeader)}`);
		assert(asStringArray(duplicate.mergedWith ?? [], "duplicate.mergedWith").includes(extra.displayPath),
			"合并组里应能看到组内其它文件（供界面展开）");

		// 指令预览按当前配置推算：会话还没发过请求也要能看见追加目录的内容。
		const preview = expectOk(await call("preview.instructions", { sessionId }), "preview.instructions(extra)");
		const pluginMessage = preview.messages.find((message) => message.label === "plugin");
		assert(pluginMessage !== undefined,
			`指令预览应给出本插件追加目录的消息（无需会话先发请求）；`
			+ `labels=${JSON.stringify(preview.messages.map((message) => message.label))}`);
		assert(String(pluginMessage.text).includes("EXTRA-INSTRUCTION-MARKER"), "预览内容应包含追加目录的正文");
		const files = asStringArray(preview.files.map((file) => file.displayPath), "preview.instructions files");
		assert(files.includes(join(agentsDir, "AGENTS.md")), "预览的文件清单应包含追加目录的文件");
		assert(!files.includes(join(dupDir, "AGENTS.md")), "同内容副本不应重复出现在预览文件清单里");

		// 草稿禁用（未保存）同样参与推算：两份同内容都禁用后，预览里不再出现该内容。
		const offPreview = expectOk(await call("preview.instructions", {
			sessionId,
			disabled: [join(agentsDir, "AGENTS.md"), join(dupDir, "AGENTS.md")],
		}), "preview.instructions(disabled)");
		assert(!JSON.stringify(offPreview.messages).includes("EXTRA-INSTRUCTION-MARKER"),
			"禁用后预览不应再包含该文件的内容");
		state.extraAgentsRoots = agentsDir;
	}
	finally {
		// 恢复默认设置，避免影响后续检查。
		await call("settings.save", { skillRoots: [], agentsRoots: [], disabledSkillSources: [] });
		await call("session.set", { sessionId, planId: null, overrides: {} });
		rmSync(agentsDir, { recursive: true, force: true });
		rmSync(dupDir, { recursive: true, force: true });
	}
}

// ---------------------------------------------------------------------------
// 检查 11：提示词 CRUD 与回收站
// ---------------------------------------------------------------------------

async function checkPromptCrud(ctx) {
	const { state } = ctx;
	requireHost(ctx);
	const call = (op, args) => postOp(state.origin, state.cookie, op, args);

	const created = expectOk(await call("prompt.create", { name: "验收提示词", body: "# 验收\nhello", mode: "append", tags: ["qa"] }), "prompt.create");
	const prompt = asRecord(created.item, "prompt.create item");
	// 不回写 state.promptId：project-mcp 等先跑的检查已用夹具 prompt 建 planA，
	// 这里再建一个同名提示词会得到不同 id（allocateId 去重），覆盖后 plan-crud 的
	// 「plan.get 未保留 promptId」断言就会拿新 id 比对旧 plan 而误报。
	assert(typeof prompt.id === "string" && /^[a-z0-9][a-z0-9-]{0,63}$/u.test(prompt.id), `非法 prompt id：${String(prompt.id)}`);
	assert(prompt.body === "# 验收\nhello", "prompt.create 未保存 body");

	const fetched = expectOk(await call("prompt.get", { id: prompt.id }), "prompt.get");
	assert(fetched.item?.id === prompt.id, "prompt.get 返回了错误的 id");

	const updated = expectOk(await call("prompt.update", { id: prompt.id, patch: { name: "验收提示词-改" } }), "prompt.update");
	assert(updated.item?.name === "验收提示词-改", "prompt.update 未更新 name");

	const listed = expectOk(await call("prompt.list", {}), "prompt.list");
	assert(asStringArray(listed.items.map((item) => item.id), "prompt.list ids").includes(prompt.id), "prompt.list 缺少新建项");

	const duplicated = expectOk(await call("prompt.duplicate", { id: prompt.id }), "prompt.duplicate");
	const copy = asRecord(duplicated.item, "prompt.duplicate item");
	assert(copy.id !== prompt.id, "prompt.duplicate 必须生成新 id");

	const deleted = expectOk(await call("prompt.delete", { id: copy.id }), "prompt.delete");
	assert(deleted.item?.deletedAt !== undefined, "prompt.delete 必须软删除（写入 deletedAt）");
	const afterDelete = expectOk(await call("prompt.list", {}), "prompt.list(默认)");
	assert(!afterDelete.items.some((item) => item.id === copy.id), "软删除的提示词不应出现在默认列表");
	const withDeleted = expectOk(await call("prompt.list", { includeDeleted: true }), "prompt.list(includeDeleted)");
	assert(withDeleted.items.some((item) => item.id === copy.id), "includeDeleted 列表应包含回收站条目");

	const trash = expectOk(await call("trash.list", {}), "trash.list");
	const entry = trash.items.find((item) => item.kind === "prompt" && item.id === copy.id);
	assert(entry !== undefined && typeof entry.ref === "string", "trash.list 缺少被删提示词的 ref");
	const restored = expectOk(await call("trash.restore", { ref: entry.ref }), "trash.restore");
	assert(restored.item?.id === copy.id && restored.item.deletedAt === undefined, "trash.restore 未恢复条目");
}

// ---------------------------------------------------------------------------
// 共用夹具：提示词与两个能力方案（检查间可独立执行时按需创建）
// ---------------------------------------------------------------------------

const callOp = (state) => async (op, args) => postOp(state.origin, state.cookie, op, args);

/** 确保夹具提示词与能力方案 A/B 存在（--only 单跑某检查时使用）。 */
async function ensureFixtures(ctx) {
	const { state } = ctx;
	requireHost(ctx);
	const call = callOp(state);
	if (state.promptId === undefined) {
		const created = expectOk(await call("prompt.create", { name: "验收提示词", body: "# 验收\nhello", mode: "append", tags: ["qa"] }), "prompt.create(夹具)");
		state.promptId = asRecord(created.item, "prompt.create(夹具) item").id;
	}
	if (state.planA === undefined) {
		const saved = expectOk(await call("plan.save", {
			name: "验收能力方案 A",
			promptId: state.promptId,
			skills: { enabled: [], disabled: ["qa-disabled-skill"] },
			mcp: { mode: "all", servers: [], disabled: [], disabledTools: {} },
		}), "plan.save(夹具 A)");
		state.planA = asRecord(saved.item, "plan.save(夹具 A) item");
	}
	if (state.planB === undefined) {
		const saved = expectOk(await call("plan.save", {
			name: "验收能力方案 B",
			promptId: null,
			skills: { enabled: [], disabled: [] },
			mcp: { mode: "all", servers: [], disabled: [], disabledTools: {} },
		}), "plan.save(夹具 B)");
		state.planB = asRecord(saved.item, "plan.save(夹具 B) item");
	}
}

// ---------------------------------------------------------------------------
// 检查 12：能力方案 CRUD
// ---------------------------------------------------------------------------

async function checkPlanCrud(ctx) {
	const { state } = ctx;
	requireHost(ctx);
	const call = (op, args) => postOp(state.origin, state.cookie, op, args);
	await ensureFixtures(ctx);
	assert(state.planA.id !== state.planB.id, "两次 plan.save 必须得到不同 id");

	const listed = expectOk(await call("plan.list", {}), "plan.list");
	const ids = listed.items.map((item) => item.id);
	for (const id of [state.planA.id, state.planB.id]) assert(ids.includes(id), `plan.list 缺少 ${id}`);

	const fetched = expectOk(await call("plan.get", { id: state.planA.id }), "plan.get");
	assert(fetched.item?.promptId === state.promptId, "plan.get 未保留 promptId");

	const copied = expectOk(await call("plan.duplicate", { id: state.planA.id }), "plan.duplicate");
	const copy = asRecord(copied.item, "plan.duplicate item");

	// 标签往返：tags 不在旧 Host 的白名单里会被拒，能存进去就说明入参校验已放行。
	const tagged = asRecord(expectOk(await call("plan.save", {
		id: copy.id,
		name: copy.name,
		description: "带标签的副本",
		tags: ["qa", "验收"],
		promptId: copy.promptId,
		skills: { enabled: copy.skills.enabled, disabled: copy.skills.disabled },
		mcp: copy.mcp,
		pluginTools: copy.pluginTools,
	}), "plan.save(带标签)").item, "plan.save(带标签) item");
	assert(
		JSON.stringify(tagged.tags) === JSON.stringify(["qa", "验收"]),
		`plan.save 未保留 tags：${JSON.stringify(tagged.tags)}`,
	);

	expectOk(await call("plan.delete", { id: copy.id }), "plan.delete");
	const afterDelete = expectOk(await call("plan.list", {}), "plan.list(删除后)");
	assert(!afterDelete.items.some((item) => item.id === copy.id), "已删除能力方案不应出现在列表");

	// 回收站单条永久删除：只删指定 ref，其它条目保留。
	const trash = expectOk(await call("trash.list", {}), "trash.list");
	const trashed = trash.items.find((entry) => entry.kind === "plan" && entry.id === copy.id);
	assert(trashed !== undefined, "回收站缺少刚删除的能力方案");
	expectOk(await call("trash.delete", { ref: trashed.ref }), "trash.delete");
	const afterTrashDelete = expectOk(await call("trash.list", {}), "trash.list(单条删除后)");
	assert(!afterTrashDelete.items.some((entry) => entry.ref === trashed.ref), "trash.delete 未删除指定条目");
	assert(afterTrashDelete.items.length === trash.items.length - 1, "trash.delete 影响了其它条目");
}

// ---------------------------------------------------------------------------
// 检查 12b：能力方案编辑器已移除「项目级技能解析目录」
// ---------------------------------------------------------------------------

/**
 * 能力方案编辑器的清理检查。
 *
 * 该输入曾把「按哪个 cwd 解析项目级技能」挂在能力方案上（`skillCwd` 只存在于前端，
 * 不落盘）。现在项目级来源只按会话/工作区 cwd 解析，方案不再接受该字段：
 * 1. `plan.save` 带 `skillCwd` 必须被拒绝（字段白名单已收紧）；
 * 2. 真机加载的 client bundle 不再包含该控件的文案与 locale key；
 * 3. 已保存能力方案的字段里没有技能解析目录。
 */
async function checkPlanEditorCleanup(ctx) {
	const { state } = ctx;
	requireHost(ctx);
	requireCookie(state);
	const call = callOp(state);

	const rejected = expectBusinessError(
		await call("plan.save", { name: "qa-plan-cleanup", skillCwd: PROJECT_ROOT }),
		"plan.save(带已删除的 skillCwd)",
		"bad-request",
	);
	assert(/skillCwd/u.test(String(rejected.error)), `错误应点名 skillCwd，实际：${truncate(String(rejected.error))}`);

	const { source } = await fetchClientBundle(state);
	for (const removed of ["plan.skillCwd", "项目级技能解析目录", "按此目录刷新"]) {
		assert(!source.includes(removed), `client bundle 仍包含已删除的「${removed}」`);
	}

	await ensureFixtures(ctx);
	const fetched = expectOk(await call("plan.get", { id: state.planA.id }), "plan.get(plan-editor-cleanup)");
	const keys = Object.keys(asRecord(fetched.item, "plan.item"));
	assert(
		!keys.some((key) => /skill/i.test(key) && /cwd|dir|root/i.test(key)),
		`能力方案不应再有技能解析目录字段，实际字段：${keys.join(",")}`,
	);
}

// ---------------------------------------------------------------------------
// 检查 13：作用域层（global / workspace / session）与优先级来源
// ---------------------------------------------------------------------------

async function checkLayerScope(ctx) {
	const { state } = ctx;
	requireHost(ctx);
	await ensureFixtures(ctx);
	const call = callOp(state);

	expectOk(await call("layer.set", { scope: "global", key: "global", planId: state.planA.id }), "layer.set(global)");
	const workspace = expectOk(await call("layer.set", { scope: "workspace", cwd: PROJECT_ROOT, planId: state.planA.id }), "layer.set(workspace)");
	assert(/^[0-9a-f]{16}$/u.test(workspace.item?.key ?? ""), `workspace key 应为 sha1(cwd) 前 16 位，实际 ${String(workspace.item?.key)}`);
	// 会话层入口唯一化（需求书 FR-15）：作用域面板不得手工建/清会话层，
	// 会话层只能由 session.set / session.reset 经运行时建档与清除。
	expectBusinessError(
		await call("layer.set", { scope: "session", key: SESSION_A, planId: state.planB.id, overrides: { skills: { disabled: ["qa-layer-skill"] } } }),
		"layer.set(session) 应被拒绝",
		"bad-request",
	);
	expectOk(
		await call("session.set", { sessionId: SESSION_A, planId: state.planB.id, overrides: { skills: { disabled: ["qa-layer-skill"] } }, cwd: PROJECT_ROOT }),
		"session.set(A)",
	);

	const layers = expectOk(await call("layer.list", {}), "layer.list");
	const scopes = layers.items.map((item) => item.scope);
	for (const scope of ["global", "workspace", "session"]) assert(scopes.includes(scope), `layer.list 缺少 ${scope} 层`);

	const sessionA = expectOk(await call("session.state", { sessionId: SESSION_A, cwd: PROJECT_ROOT }), "session.state(A)");
	assert(sessionA.active === false, "无活跃 Agent 的会话应返回 active:false");
	assert(sessionA.bound === false, "没有存活 Agent 时 bound 也应为 false");
	const resolvedA = asRecord(sessionA.layers, "session.state(A).layers");
	assert(resolvedA.session?.planId === state.planB.id, "session 层能力方案未生效（session 应优先于 global）");
	assert(resolvedA.global?.planId === state.planA.id, "global 层未记录");
	assert(resolvedA.workspace?.planId === state.planA.id, "workspace 层未按 cwd 解析");
	assert(asStringArray(resolvedA.session.overrides?.skills?.disabled ?? [], "session overrides").includes("qa-layer-skill"), "session overrides 未保存");

	const sessionB = expectOk(await call("session.state", { sessionId: SESSION_B, cwd: PROJECT_ROOT }), "session.state(B)");
	const resolvedB = asRecord(sessionB.layers, "session.state(B).layers");
	assert(resolvedB.session === undefined, "会话 B 不应看到会话 A 的 session 层");
	assert(resolvedB.workspace?.planId === state.planA.id, "会话 B 应继承 workspace 层");

	expectBusinessError(await call("layer.clear", { scope: "session", key: SESSION_A }), "layer.clear(session) 应被拒绝", "bad-request");
	expectOk(await call("session.reset", { sessionId: SESSION_A }), "session.reset(A)");
	const clearedA = expectOk(await call("session.state", { sessionId: SESSION_A, cwd: PROJECT_ROOT }), "session.state(A, cleared)");
	assert(clearedA.layers?.session === undefined, "session.reset 后 session 层应消失");
}

// ---------------------------------------------------------------------------
// 检查 13b：工作区层「跟随 / 本层覆盖 / 恢复跟随」三态
// ---------------------------------------------------------------------------

/**
 * 工作区层三态与冻结隔离。
 *
 * 1. 层不存在 = 跟随：预览按上层合并并返回 `unsaved`；
 * 2. 本层覆盖：只写被覆盖的块，其余块字段缺席（= 跟随）；
 * 3. 覆盖后未冻结会话实时生效，已冻结会话只读快照、不跟随工作区变化；
 * 4. 清空覆盖字段 = 恢复跟随，重新继承上层。
 */
async function checkWorkspaceLayer(ctx) {
	const { state } = ctx;
	requireHost(ctx);
	await ensureFixtures(ctx);
	const call = callOp(state);
	if (state.probeResult === undefined) state.probeResult = await waitForProbeResult(state);
	const probe = state.probeResult;
	// 工作区层按 cwd 定 key：必须用探针会话的 cwd，否则会话 A 读不到这份覆盖。
	const cwd = state.probe.workDir;
	mkdirSync(cwd, { recursive: true });
	const workspaceKey = workspaceKeyOf(cwd);
	const before = expectOk(await call("layer.list", {}), "layer.list(workspace-layer)");
	const items = (before.items ?? []).map((item) => asRecord(item, "layer"));
	const originalGlobal = items.find((layer) => layer.scope === "global");
	const originalWorkspace = items.find((layer) => layer.scope === "workspace" && layer.cwd === cwd);
	const frozenId = `qa-frozen-workspace-${String(Date.now())}`;
	try {
		// 清空上层，保证「跟随」读到的是默认值而不是其他检查留下的方案。
		await call("layer.clear", { scope: "global", key: "global" }).catch(() => undefined);
		await call("layer.clear", { scope: "workspace", key: workspaceKey }).catch(() => undefined);

		// 1) 跟随：层不存在时按上层合并，并标记 unsaved。
		const follow = expectOk(await call("preview.prompt", { scope: "workspace", cwd }), "preview.prompt(跟随)");
		assert(follow.unsaved === true, "工作区层不存在时应返回 unsaved:true");
		assert(follow.effective !== null, "跟随态也要给出继承后的合并结果");
		assert(follow.effective.skills.mode === "all", `跟随态技能模式应继承默认 all，实际 ${String(follow.effective.skills.mode)}`);
		assert(follow.effective.sources.planId === null, "清空上层后不应有方案来源");

		// 2) 本层覆盖：只写技能块，其余块字段缺席（= 跟随）。
		const saved = asRecord(
			expectOk(await call("layer.set", {
				scope: "workspace",
				cwd,
				planId: null,
				overrides: { skills: { mode: "only", enabled: ["qa-workspace-skill"], disabled: [] } },
			}), "layer.set(覆盖技能)").item,
			"layer.set item",
		);
		assert(saved.overrides.skills?.mode === "only", "工作区层应保存技能覆盖");
		assert(
			saved.overrides.agentsMd === undefined && saved.overrides.mcp === undefined,
			"未覆盖的块不应写入该层（保持跟随）",
		);
		const overridden = expectOk(await call("preview.prompt", { scope: "workspace", cwd }), "preview.prompt(覆盖)");
		assert(overridden.unsaved === undefined, "已保存的层不应再标记 unsaved");
		assert(overridden.effective.skills.mode === "only", "覆盖态合并结果应来自本层");
		assert(
			JSON.stringify(overridden.effective.skills.enabled) === JSON.stringify(["qa-workspace-skill"]),
			`覆盖态技能白名单不符：${JSON.stringify(overridden.effective.skills.enabled)}`,
		);

		// 3) 未冻结会话按实时合并生效（探针会话 A 未发过消息）。
		const live = expectOk(await call("session.state", { sessionId: probe.sessionA }), "session.state(未冻结)");
		assert(live.active === true && live.bound === true, "探针会话 A 应存活且已接管");
		assert(live.frozen === false, "探针会话 A 不应是冻结态");
		assert(live.effective?.skills.mode === "only", "覆盖块保存后未冻结会话应生效");

		// 4) 已冻结会话不变：预写冻结层（快照白名单与工作区不同），接管后只读快照。
		writeFrozenSessionLayer(state, frozenId, {}, { skills: { mode: "only", enabled: ["qa-frozen-skill"], disabled: [] } });
		assert((await createProbeAgent(ctx, frozenId)) === frozenId, "探针应按指定 id 创建冻结会话");
		const frozenBefore = expectOk(await call("session.state", { sessionId: frozenId }), "session.state(冻结)");
		assert(frozenBefore.frozen === true, "预写 frozenAt 的会话应被识别为冻结");
		assert(
			JSON.stringify(frozenBefore.effective?.skills.enabled) === JSON.stringify(["qa-frozen-skill"]),
			`冻结会话应按快照生效，实际 ${JSON.stringify(frozenBefore.effective?.skills.enabled)}`,
		);
		expectOk(await call("layer.set", {
			scope: "workspace",
			cwd,
			planId: null,
			overrides: { skills: { mode: "only", enabled: ["qa-workspace-skill-2"], disabled: [] } },
		}), "layer.set(再次覆盖)");
		const frozenAfter = expectOk(await call("session.state", { sessionId: frozenId }), "session.state(冻结,工作区已改)");
		assert(
			JSON.stringify(frozenAfter.effective?.skills.enabled) === JSON.stringify(["qa-frozen-skill"]),
			"已冻结会话不应跟随工作区层的后续变化",
		);
		const frozenFile = await readJsonIfExists(sessionLayerFile(state, frozenId));
		assert(frozenFile?.frozenAt !== undefined, "冻结标记不得被普通编辑清除");

		// 5) 恢复跟随：清空覆盖字段后重新继承上层。
		expectOk(await call("layer.set", { scope: "workspace", cwd, planId: null, overrides: {} }), "layer.set(恢复跟随)");
		const restored = expectOk(await call("preview.prompt", { scope: "workspace", cwd }), "preview.prompt(恢复跟随)");
		assert(restored.effective.skills.mode === "all", "恢复跟随后应重新继承上层");
		assert(restored.effective.skills.enabled.length === 0, "恢复跟随后不应保留本层白名单");
	}
	finally {
		await restoreLayer(call, "global", originalGlobal);
		await restoreLayer(call, "workspace", originalWorkspace, cwd);
		rmSync(sessionLayerFile(state, frozenId), { force: true });
		rmSync(`${state.probe.agentTrigger}.result.json`, { force: true });
	}
}

// ---------------------------------------------------------------------------
// 检查 13c：promptAppend 只属于会话层
// ---------------------------------------------------------------------------

/**
 * 临时追加文本的作用域限制。
 *
 * 非会话层写 `promptAppend` 必须返回 `bad-request` 且不落盘；会话层仍可写。
 */
async function checkPromptAppendScope(ctx) {
	const { state } = ctx;
	requireHost(ctx);
	const call = callOp(state);
	const cwd = PROJECT_ROOT;
	const workspaceKey = workspaceKeyOf(cwd);
	const before = expectOk(await call("layer.list", {}), "layer.list(promptAppend)");
	const items = (before.items ?? []).map((item) => asRecord(item, "layer"));
	const originalGlobal = items.find((layer) => layer.scope === "global");
	const originalWorkspace = items.find((layer) => layer.scope === "workspace" && layer.cwd === cwd);
	try {
		for (const [label, target] of [
			["global", { scope: "global", key: "global" }],
			["workspace", { scope: "workspace", cwd }],
		]) {
			const rejected = expectBusinessError(
				await call("layer.set", { ...target, planId: null, overrides: { promptAppend: "qa-scope-append" } }),
				`layer.set(${label}) 带 promptAppend`,
				"bad-request",
			);
			assert(
				/promptAppend/u.test(String(rejected.error)),
				`错误信息应点明 promptAppend 只属于会话层，实际：${truncate(String(rejected.error))}`,
			);
		}
		// 被拒绝的写入不能留下层内容。
		const after = expectOk(await call("layer.list", {}), "layer.list(拒绝后)");
		const afterItems = (after.items ?? []).map((item) => asRecord(item, "layer"));
		const workspaceAfter = afterItems.find((layer) => layer.scope === "workspace" && layer.cwd === cwd);
		assert(
			JSON.stringify(workspaceAfter?.overrides ?? {}) === JSON.stringify(originalWorkspace?.overrides ?? {}),
			"被拒绝的写入不得改动工作区层",
		);

		// 会话层仍可写：临时追加文本只属于会话。
		const session = asRecord(
			expectOk(await call("session.set", { sessionId: SESSION_A, overrides: { promptAppend: "qa-scope-append" } }), "session.set(promptAppend)").layer,
			"session.set layer",
		);
		assert(session.overrides?.promptAppend === "qa-scope-append", "会话层应保留 promptAppend");
		expectOk(await call("session.reset", { sessionId: SESSION_A }), "session.reset(promptAppend)");
	}
	finally {
		await restoreLayer(call, "global", originalGlobal);
		await restoreLayer(call, "workspace", originalWorkspace, cwd);
	}
}

// ---------------------------------------------------------------------------
// 检查 14：多会话并发快速切换互不串扰（验收手册 §1-10）
// ---------------------------------------------------------------------------

async function checkSessionIsolation(ctx) {
	const { state } = ctx;
	requireHost(ctx);
	await ensureFixtures(ctx);
	const call = callOp(state);
	const write = (sessionId, planId) => call("session.set", { sessionId, planId });

	// 10 次快速切换：每轮 A/B 并发各写一次、轮间串行，最后一轮决定各自最终值。
	// 验证按 sessionId 分文件写入、跨会话并发不串扰（§1-10）。
	for (let round = 0; round < 5; round += 1) {
		const even = round % 2 === 0;
		const responses = await Promise.all([
			write(SESSION_A, even ? state.planA.id : state.planB.id),
			write(SESSION_B, even ? state.planB.id : state.planA.id),
		]);
		for (const response of responses) expectOk(response, `session.set(并发第 ${round + 1} 轮)`);
	}

	const sessionA = expectOk(await call("session.state", { sessionId: SESSION_A }), "session.state(A)");
	const sessionB = expectOk(await call("session.state", { sessionId: SESSION_B }), "session.state(B)");
	assert(sessionA.layers?.session?.planId === state.planA.id, `会话 A 最终能力方案应为 A，实际 ${String(sessionA.layers?.session?.planId)}`);
	assert(sessionB.layers?.session?.planId === state.planB.id, `会话 B 最终能力方案应为 B，实际 ${String(sessionB.layers?.session?.planId)}`);

	expectOk(await call("session.reset", { sessionId: SESSION_A }), "session.reset(A)");
	expectOk(await call("session.reset", { sessionId: SESSION_B }), "session.reset(B)");
}

// ---------------------------------------------------------------------------
// 检查 15：预览的在无活跃会话下返回结构化错误（不 500）
// ---------------------------------------------------------------------------

async function checkPreviewGuard(ctx) {
	const { state } = ctx;
	requireHost(ctx);
	const response = await postOp(state.origin, state.cookie, "preview.prompt", { sessionId: SESSION_A });
	const body = expectBusinessError(response, "preview.prompt(无活跃 Agent)", "not-active");
	assert(typeof body.error === "string", "业务错误必须带可读 error");
	// 真实装配预览需要活跃 Agent 与模型请求，属手动步骤（见 docs/acceptance.md）。
}

// ---------------------------------------------------------------------------
// 检查 15b：Client bundle 进入模块图并可被服务
// ---------------------------------------------------------------------------

/** 带浏览器 cookie 的 GET 请求。 */
function authedFetch(state, path) {
	return fetch(new URL(path, state.origin), {
		headers: { cookie: state.cookie },
		signal: AbortSignal.timeout(10_000),
	});
}

/** 从 index HTML 模块图取本插件的 client URL；返回 undefined 表示没进图。 */
function findClientUrl(html) {
	const entry = new RegExp(`"id":"${PLUGIN_PACKAGE}","url":"([^"]+)"`, "u").exec(html);
	return entry === null ? undefined : entry[1].replaceAll("&amp;", "&");
}

async function checkClientBundle(ctx) {
	const { state } = ctx;
	requireCookie(state);
	const index = await authedFetch(state, "/");
	assert(index.status === 200, `认证后 GET / 应 200，实际 ${index.status}`);
	const html = await index.text();
	const clientUrl = findClientUrl(html);
	assert(clientUrl !== undefined, "index HTML 模块图缺少本插件 client 条目");
	assert(new RegExp(`^plugins/\\?\\?${PLUGIN_PACKAGE}/client\\.js&rev=[0-9a-f]+$`, "u").test(clientUrl), `client URL 形状不符：${clientUrl}`);
	const entry = new RegExp(`"id":"${PLUGIN_PACKAGE}"[^}]*"inject":\\[[^\\]]*"@deepseek-ai/dsh-client-locale"[^\\]]*\\]`, "u");
	assert(entry.test(html), "模块图缺少 dsh.client.inject 声明（@deepseek-ai/dsh-client-locale）");

	const { asset, source } = await fetchClientBundle(state, clientUrl);
	assert(/javascript/u.test(asset.headers.get("content-type") ?? ""), `client bundle content-type 应含 javascript，实际 ${String(asset.headers.get("content-type"))}`);
	assert(source.startsWith("window.__ModuleLoader__.load({"), "client bundle 必须以 window.__ModuleLoader__.load 交接");
	const head = source.slice(0, 400);
	assert(head.includes(`id: "${PLUGIN_PACKAGE}"`) || head.includes("id: '" + PLUGIN_PACKAGE + "'") || head.includes("id: `" + PLUGIN_PACKAGE + "`"), "client bundle loader id 必须等于包名");
}

/**
 * 取当前加载的 client bundle。
 *
 * HMR 可能因文件 mtime 变化刷新 rev：404 时重取模块图并重试一次。
 *
 * @param state - 运行上下文（取 origin 与 cookie）。
 * @param clientUrl - 模块图里的 client URL；省略时现取。
 * @returns 响应与源码。
 */
async function fetchClientBundle(state, clientUrl) {
	let url = clientUrl;
	if (url === undefined) {
		const html = await (await authedFetch(state, "/")).text();
		url = findClientUrl(html);
		assert(url !== undefined, "index HTML 模块图缺少本插件 client 条目");
	}
	let asset = await authedFetch(state, `/${url}`);
	if (asset.status === 404) {
		const freshHtml = await (await authedFetch(state, "/")).text();
		const freshUrl = findClientUrl(freshHtml);
		assert(freshUrl !== undefined, "重取模块图后仍缺少本插件 client 条目");
		asset = await authedFetch(state, `/${freshUrl}`);
	}
	assert(asset.status === 200, `插件 client bundle 应 200，实际 ${asset.status}`);
	return { asset, source: await asset.text() };
}

// ---------------------------------------------------------------------------
// 检查 15c：overview 汇总
// ---------------------------------------------------------------------------

async function checkOverview(ctx) {
	const { state } = ctx;
	requireHost(ctx);
	const body = expectOk(await postOp(state.origin, state.cookie, "overview", {}), "overview");
	assert(body.plugin === PLUGIN_PACKAGE, "overview.plugin 不符");
	assert(resolve(String(body.dataDir)) === resolve(state.storageDir), "overview.dataDir 必须是临时目录");
	assert(body.locked === false, "overview.locked 应为 false");
	assert(body.promptMode === "append", `overview.promptMode 应为 append，实际 ${String(body.promptMode)}`);
	assert(Array.isArray(body.agents), "overview.agents 必须是数组");
	assert(Array.isArray(body.layers), "overview.layers 必须是数组");
	assert(typeof body.bound === "number", "overview.bound 必须是数字（已接管数量）");
	assert(body.bound <= body.agents.length, "已接管数量不可能超过存活会话数");
	for (const agent of body.agents) {
		assert(typeof agent.bound === "boolean", `overview.agents[${String(agent.sessionId)}].bound 必须是布尔值`);
	}
}

// ---------------------------------------------------------------------------
// 检查 15d：preview.prompt 三模式与参数校验
// ---------------------------------------------------------------------------

async function checkPreviewModes(ctx) {
	const { state } = ctx;
	requireHost(ctx);
	await ensureFixtures(ctx);
	const call = callOp(state);

	const created = expectOk(await call("prompt.create", { name: "预览模板", body: "# 预览 {{cwd}}{{unknown_var}}" }), "prompt.create(预览模板)");
	const previewId = asRecord(created.item, "prompt.create(预览模板) item").id;
	const preview = expectOk(await call("preview.prompt", {
		promptId: previewId,
		cwd: PROJECT_ROOT,
		append: "追加 {{cwd}}",
	}), "preview.prompt(prompt-only)");
	assert(preview.mode === "prompt-only", `档案预演 mode 应为 prompt-only，实际 ${String(preview.mode)}`);
	assert(preview.effective === null, "档案预演 effective 应为 null");
	const sections = preview.sections;
	assert(Array.isArray(sections) && sections.length === 1, "档案预演应返回单个 prompt-scope:profile 段");
	const section = asRecord(sections[0], "preview section");
	assert(section.name === "prompt-scope:profile", `段落名应为 prompt-scope:profile，实际 ${String(section.name)}`);
	assert(section.source === "prompt-scope" && section.readonly === false, "段落来源/可编辑标记不符");
	assert(typeof section.order === "number" && typeof section.chars === "number" && typeof section.tokens === "number", "段落缺少 order/chars/tokens");
	// 档案预演的 order 是真实段顺序值（独立段固定在 3050），不是数组下标。
	assert(section.order === 3050, `档案预演 order 应为独立段的 3050，实际 ${String(section.order)}`);
	assert(typeof preview.rendered === "string" && preview.rendered.includes(resolve(PROJECT_ROOT)), "档案预演未渲染 {{cwd}} 变量");
	assert(preview.rendered.includes("追加"), "档案预演未拼接 append 文本");
	assert(typeof preview.tokens === "number" && preview.tokens > 0, "档案预演缺少 token 估算");

	for (const [label, args, code] of [
		["无参数", {}, "bad-request"],
		["不存在的档案", { promptId: "no-such-prompt" }, "not-found"],
		["非法 slug", { promptId: "Bad Slug!" }, "bad-request"],
		["未运行会话", { sessionId: SESSION_A }, "not-active"],
	]) {
		const response = await call("preview.prompt", args);
		const body = expectBusinessError(response, `preview.prompt(${label})`, code);
		assert(typeof body.error === "string" && body.error.length > 0, `preview.prompt(${label}) 必须带可读 error`);
	}
}

// ---------------------------------------------------------------------------
// 检查 15d-2：作用域层预演（提示词 / 指令分开）
// ---------------------------------------------------------------------------

/**
 * 工作区层预演检查。
 *
 * 1. 已保存层按本层配置预演，`mode:"layer"`，只含本插件贡献的段；
 * 2. 未保存层按空层 + 草稿预演并返回 `unsaved`，预览不写配置；
 * 3. 指令预览按该层 cwd 解析宿主指令链，禁用名单生效；无 cwd 用中性根。
 */
async function checkLayerPreview(ctx) {
	const { state } = ctx;
	requireHost(ctx);
	await ensureFixtures(ctx);
	const call = callOp(state);
	const cwd = state.probe.workDir;
	mkdirSync(cwd, { recursive: true });
	const agentsFile = join(cwd, "AGENTS.md");
	const marker = `QA-LAYER-PREVIEW-${String(Date.now())}`;
	const before = expectOk(await call("layer.list", {}), "layer.list(layer-preview)");
	const originalGlobal = (before.items ?? [])
		.map((item) => asRecord(item, "layer"))
		.find((layer) => layer.scope === "global");
	try {
		// 1) 已保存的全局层：按本层配置预演。
		expectOk(
			await call("layer.set", { scope: "global", key: "global", planId: null, overrides: { promptId: state.promptId } }),
			"layer.set(global 预演)",
		);
		const globalPreview = expectOk(await call("preview.prompt", { scope: "global" }), "preview.prompt(global)");
		assert(globalPreview.mode === "layer", `层预演 mode 应为 layer，实际 ${String(globalPreview.mode)}`);
		assert(globalPreview.unsaved === undefined, "已保存的全局层不应标记 unsaved");
		assert(globalPreview.effective?.promptId === state.promptId, "全局层预览应读到本层 promptId");
		assert(Array.isArray(globalPreview.sections) && globalPreview.sections.length === 1, "层预演只返回本插件贡献的段");
		const section = asRecord(globalPreview.sections[0], "preview section");
		assert(section.name === "prompt-scope:profile", `层预演段名应为 prompt-scope:profile，实际 ${String(section.name)}`);
		assert(section.readonly === false && typeof section.order === "number", "层预演段应可编辑并带 order");
		assert(typeof globalPreview.rendered === "string" && globalPreview.rendered.includes("# 验收"), "层预演未渲染档案正文");
		assert(globalPreview.tokens > 0, "层预演应给出 token 估算");
		assert(typeof globalPreview.note === "string" && globalPreview.note.length > 0, "层预演应说明只含本插件段");
		assert(
			!globalPreview.sections.some((item) => String(item?.name ?? "").startsWith("agent-instructions:")),
			"提示词预演不应混入指令文件段",
		);

		// 2) 未保存的工作区层：按空层 + 草稿预演，且不写配置。
		const draft = expectOk(await call("preview.prompt", {
			scope: "workspace",
			cwd,
			draft: { skills: { mode: "only", enabled: ["qa-preview-skill"], disabled: [] } },
		}), "preview.prompt(workspace 草稿)");
		assert(draft.unsaved === true, "未保存的工作区层应返回 unsaved");
		assert(draft.effective?.skills.mode === "only", "草稿覆盖应参与预演");
		assert(
			JSON.stringify(draft.effective.skills.enabled) === JSON.stringify(["qa-preview-skill"]),
			"草稿技能白名单未生效",
		);
		const layersAfter = expectOk(await call("layer.list", {}), "layer.list(预演后)");
		assert(
			!(layersAfter.items ?? []).some(
				(layer) => asRecord(layer, "layer").scope === "workspace" && asRecord(layer, "layer").cwd === cwd,
			),
			"预览不得写入层文件",
		);

		// 3) 指令预览：按该层 cwd 解析宿主指令链。
		writeFileSync(agentsFile, `# ${marker}\n\n只用于层预演检查。\n`, "utf8");
		const instructions = expectOk(await call("preview.instructions", { cwd }), "preview.instructions(cwd)");
		assert(Array.isArray(instructions.files) && instructions.files.length > 0, "指令预览应给出文件清单");
		const projectFile = (instructions.files ?? []).find((file) => String(file.displayPath).endsWith("AGENTS.md"));
		assert(projectFile !== undefined, `指令预览缺少 ${agentsFile}`);
		assert(
			JSON.stringify(instructions.messages).includes(marker),
			"指令预览消息未包含刚写入的 AGENTS.md 正文",
		);
		assert(typeof instructions.chars === "number" && instructions.chars > 0, "指令预览应给出字数");
		assert(typeof instructions.tokens === "number" && instructions.tokens > 0, "指令预览应给出 token 估算");
		// 禁用名单按 displayPath 匹配：用清单里的原值回传，不假设它是相对路径还是绝对路径。
		const disabled = expectOk(
			await call("preview.instructions", { cwd, disabled: [projectFile.displayPath] }),
			"preview.instructions(禁用)",
		);
		assert(
			!(disabled.files ?? []).some((file) => file.displayPath === projectFile.displayPath),
			"禁用的指令文件不应出现在预览里",
		);
		// 全局层预演没有 cwd：用中性根，不能把 dsh web 的启动目录当项目根。
		const neutral = expectOk(await call("preview.instructions", {}), "preview.instructions(中性根)");
		assert(Array.isArray(neutral.files) && Array.isArray(neutral.messages), "中性根指令预览应返回数组");
	}
	finally {
		rmSync(agentsFile, { force: true });
		await restoreLayer(call, "global", originalGlobal);
	}
}

// ---------------------------------------------------------------------------
// 检查 15e：对话前选择（session.prepare / session.pending）
// ---------------------------------------------------------------------------

async function checkPendingSelection(ctx) {
	const { state } = ctx;
	requireHost(ctx);
	await ensureFixtures(ctx);
	const call = callOp(state);
	const prepared = expectOk(await call("session.prepare", { cwd: PROJECT_ROOT, planId: state.planA.id }), "session.prepare");
	const item = asRecord(prepared.item, "session.prepare item");
	assert(typeof item.token === "string" && item.token.length > 0, "session.prepare 必须返回 token");
	assert(item.cwd === PROJECT_ROOT, "session.prepare 未回显 cwd");
	assert(item.planId === state.planA.id, "session.prepare 未回显 planId");
	const pending = expectOk(await call("session.pending", {}), "session.pending");
	assert(Array.isArray(pending.items), "session.pending.items 必须是数组");
	assert(pending.items.some((entry) => entry.token === item.token), "session.pending 缺少刚准备的记录");
}

// ---------------------------------------------------------------------------
// 检查 15f：数据清理（data.purge）
// ---------------------------------------------------------------------------

async function checkDataPurge(ctx) {
	const { state } = ctx;
	requireHost(ctx);
	const call = callOp(state);
	expectBusinessError(await call("data.purge", { confirm: "nope" }), "data.purge(错误确认)", "bad-request");
	const created = expectOk(await call("prompt.create", { name: "待清理", body: "x" }), "prompt.create(待清理)");
	expectOk(await call("prompt.delete", { id: asRecord(created.item, "item").id }), "prompt.delete(待清理)");
	const trashBefore = expectOk(await call("trash.list", {}), "trash.list(清理前)");
	assert(trashBefore.items.length >= 1, "清理前应存在回收站条目");
	expectOk(await call("data.purge", { confirm: "DELETE" }), "data.purge");
	const listed = expectOk(await call("prompt.list", { includeDeleted: true }), "prompt.list(清理后)");
	assert(listed.items.length === 0, "data.purge 后不应残留提示词");
	const trashAfter = expectOk(await call("trash.list", {}), "trash.list(清理后)");
	assert(trashAfter.items.length === 0, "data.purge 后垃圾桶应为空");
}

// ---------------------------------------------------------------------------
// 检查 16：请求参数校验（未知 op / 未知字段 / 非法 JSON）
// ---------------------------------------------------------------------------

async function checkRequestValidation(ctx) {
	const { state } = ctx;
	requireHost(ctx);
	const call = (op, args) => postOp(state.origin, state.cookie, op, args);

	const unknownOp = await call("no.such.op", {});
	assertStatus(unknownOp, [404], "未知 op 必须 404");
	assert(unknownOp.json?.ok === false, "未知 op 必须返回 ok:false");

	const unknownField = await call("prompt.create", { name: "x", body: "y", admin: true });
	expectBusinessError(unknownField, "未知字段必须被拒绝", "bad-request");

	const badJson = await fetch(`${state.origin}/api/prompt-scope`, {
		method: "POST",
		headers: { "content-type": "application/json", cookie: state.cookie },
		body: "{not json",
	});
	assert(badJson.status === 400, `非法 JSON 应 400，实际 ${badJson.status}`);
}

// ---------------------------------------------------------------------------
// 检查 17：非法配置加载期报错（验收手册 §1-7）
// ---------------------------------------------------------------------------

async function checkInvalidConfig(ctx) {
	const { state, options } = ctx;
	const invalidOverlay = await writeInvalidConfigOverlay(ctx.artifacts);
	const handle = spawnWeb({
		profile: options.profile,
		patchFiles: [invalidOverlay],
		agentsHome: join(ctx.artifacts, "agents-invalid"),
		timeoutMs: options.timeoutMs,
	});
	try {
		const outcome = await Promise.race([
			handle.launchUrl.then((url) => ({ url })).catch(() => ({ url: undefined })),
			handle.exit.then((result) => ({ exit: result })),
		]);
		const output = handle.output();
		await writeArtifact(ctx.artifacts, "invalid-config.log", output);
		assert(/storageDir.*绝对路径|绝对路径.*storageDir/u.test(output), `非法配置必须在加载期明确报错，输出：${truncate(output, 1200)}`);
		assert(/did not activate|Error:/u.test(output), `非法配置必须打印加载失败诊断，输出：${truncate(output, 1200)}`);

		if (outcome.url !== undefined) {
			const exchange = await exchangeLaunchToken(outcome.url);
			const ping = await postOp(new URL(outcome.url).origin, exchange.cookie, "ping");
			assert(ping.status !== 200 || ping.json?.ok !== true, `非法配置下插件不得静默可用，ping 实际：${ping.status} ${truncate(ping.text)}`);
		}
		else if (outcome.exit !== undefined) {
			assert(outcome.exit.code !== 0, "若宿主直接退出，退出码必须非零");
		}
	}
	finally {
		const stopped = await handle.stop();
		assert(stopped.forced !== true, "非法配置实例未能正常退出");
	}
}

// ---------------------------------------------------------------------------
// 检查 17b：旧数据目录的版本提示（schemaVersion）
// ---------------------------------------------------------------------------

/**
 * 构造一个只有旧结构的独立数据目录并启动实例：
 *   - 启动日志必须出现「数据版本过旧」与 schemaVersion 提示；
 *   - 同目录里当前格式的提示词仍可读（不被误判为损坏）；
 *   - 旧结构方案不会被当作有效方案加载。
 */
async function checkDataSchema(ctx) {
	const { options } = ctx;
	const legacyDir = join(ctx.artifacts, "legacy-data");
	const promptsDir = join(legacyDir, "prompts");
	const plansDir = join(legacyDir, "plans");
	mkdirSync(promptsDir, { recursive: true });
	mkdirSync(plansDir, { recursive: true });
	const stamp = "2026-01-01T00:00:00.000Z";
	// 当前格式提示词：带 placement（迁移后的 0.2.3 结构）。
	writeFileSync(join(promptsDir, "keep.json"), JSON.stringify({
		id: "keep",
		name: "keep",
		description: "",
		placement: {
			prefix: { action: "keep", body: "" },
			profile: { enabled: true, body: "placeholder" },
			suffix: { action: "keep", body: "" },
		},
		body: "placeholder",
		mode: "append",
		tags: [],
		createdAt: stamp,
		updatedAt: stamp,
	}));
	// 旧结构方案：缺 pluginTools，也没有显式 mcp.mode。
	writeFileSync(join(plansDir, "legacy-plan.json"), JSON.stringify({
		id: "legacy-plan",
		name: "legacy-plan",
		description: "",
		promptId: null,
		skills: { enabled: [], disabled: [] },
		mcp: { servers: [], disabled: [], disabledTools: {} },
		createdAt: stamp,
		updatedAt: stamp,
	}));

	const sessionsDir = join(ctx.artifacts, "legacy-sessions");
	const overlay = join(ctx.artifacts, "overlay-data-schema.yml");
	await writeFile(
		overlay,
		[
			"- id: prompt-scope",
			"  config:",
			`    storageDir: ${JSON.stringify(legacyDir)}`,
			"- id: session-persistence-jsonl",
			"  config:",
			`    root: ${JSON.stringify(sessionsDir)}`,
			"",
		].join("\n"),
		"utf8",
	);
	const handle = spawnWeb({
		profile: options.profile,
		patchFiles: [overlay],
		agentsHome: join(ctx.artifacts, "agents-schema"),
		timeoutMs: options.timeoutMs,
	});
	try {
		const url = await handle.launchUrl;
		const origin = new URL(url).origin;
		const exchange = await exchangeLaunchToken(url);
		const prompts = expectOk(
			await postOp(origin, exchange.cookie, "prompt.list"),
			"prompt.list(data-schema)",
		);
		assert(
			Array.isArray(prompts.items) && prompts.items.some((item) => item.id === "keep"),
			"旧数据目录中当前格式的提示词应照常可读，不能被误判为损坏",
		);
		const plans = expectOk(await postOp(origin, exchange.cookie, "plan.list"), "plan.list(data-schema)");
		assert(
			Array.isArray(plans.items) && !plans.items.some((item) => item.id === "legacy-plan"),
			"旧结构方案不应被当作有效方案加载",
		);
		const output = handle.output();
		await writeArtifact(ctx.artifacts, "data-schema.log", output);
		assert(output.includes("数据版本过旧"), `旧数据目录启动日志缺少明确版本提示：${truncate(output, 1200)}`);
		assert(output.includes("schemaVersion"), `旧数据目录启动日志应指出 schemaVersion：${truncate(output, 1200)}`);
	}
	finally {
		const stopped = await handle.stop();
		assert(stopped.forced !== true, "旧数据目录检查实例未能正常退出");
	}
}

// ---------------------------------------------------------------------------
// 检查 18：停止实例 + 卸载（无残留、数据保留）
// ---------------------------------------------------------------------------

async function checkUninstall(ctx) {
	const { state, options } = ctx;
	if (state.server !== undefined) {
		const handle = state.server;
		state.server = undefined;
		const stopped = await handle.stop();
		await writeArtifact(ctx.artifacts, "server-final.log", handle.output());
		assert(stopped.forced !== true, "SIGTERM 后 20s 内未退出，需要 SIGKILL");
		assert(stopped.code === 0, `dsh web 应正常退出（SIGTERM→0），实际 code=${String(stopped.code)} signal=${String(stopped.signal)}`);
	}

	const removed = await removePlugin(options.profile);
	assert(removed.code === 0, `dsh plugin remove 失败：${truncate(removed.stderr)}`);
	const manifest = await readProfileManifest(options.profile);
	assert(manifest?.dependencies?.[PLUGIN_PACKAGE] === undefined, "卸载后仍残留依赖声明");
	assert(manifest?.dsh?.profile?.bundles?.includes(PLUGIN_PACKAGE) !== true, "卸载后仍残留 bundle 声明");
	const dump = await dumpConfig(options.profile);
	assert(dump.code === 0, `卸载后 --dump-config 失败：${truncate(dump.stderr)}`);
	assert(!dump.stdout.includes(PLUGIN_PACKAGE) && !dump.stdout.includes("prompt-scope"), "卸载后 dump 仍包含本插件行");
	assert(existsSync(state.storageDir), "卸载后插件数据目录应保留");
}

// ---------------------------------------------------------------------------
// 检查 19：卸载后重新启动，无残留路由
// ---------------------------------------------------------------------------

async function checkNoResidual(ctx) {
	const { state, options } = ctx;
	const handle = spawnWeb({
		profile: options.profile,
		agentsHome: join(ctx.artifacts, "agents-residual"),
		timeoutMs: options.timeoutMs,
	});
	state.server = handle;
	try {
		const launchUrl = await handle.launchUrl;
		const exchange = await exchangeLaunchToken(launchUrl);
		const ping = await postOp(new URL(launchUrl).origin, exchange.cookie, "ping");
		assert(ping.status === 404 || ping.json?.ok !== true, `卸载后 /api/prompt-scope 不应仍可用：${ping.status} ${truncate(ping.text)}`);
	}
	finally {
		const stopped = await handle.stop();
		state.server = undefined;
		assert(stopped.forced !== true, "卸载后实例未能正常退出");
		assert(stopped.code === 0, `卸载后实例应正常退出（code=0），实际 code=${String(stopped.code)}`);
	}
}

// ---------------------------------------------------------------------------
// 检查 20：全程隔离（未碰 3080 / 用户数据 / ~/.agents / web profile）
// ---------------------------------------------------------------------------

async function checkIsolation(ctx) {
	const { state } = ctx;
	const userDataMtime = await pathMtimeMs(state.userDataDir);
	if (state.userDataMtime !== undefined) {
		assert(userDataMtime === state.userDataMtime, `用户插件数据目录被改动：${state.userDataDir}`);
	}
	const webProfileMtime = await pathMtimeMs(join(state.home, "profiles", "web", "package.json"));
	if (state.webProfileManifestMtime !== undefined) {
		assert(webProfileMtime === state.webProfileManifestMtime, "用户 web profile 的 package.json 被改动");
	}
	const agentsHomeMtime = await pathMtimeMs(join(homedir(), ".agents"));
	if (state.agentsHomeMtime !== undefined) {
		assert(agentsHomeMtime === state.agentsHomeMtime, "~/.agents 目录被改动（验收必须使用 DSH_AGENTS_HOME 隔离）");
	}
	if (state.mainInstanceStatus !== undefined) {
		const status = await probeUrl(`http://127.0.0.1:${USER_INSTANCE_PORT}/`);
		assert(status !== undefined, "用户主实例在验收期间不可达（脚本不应影响它）");
	}

	// 会话日志必须落在临时会话根目录：不能往用户的 $DSH_HOME/sessions 里写探针会话。
	const probeKey = sessionProjectKey(state.probe.workDir);
	assert(!existsSync(join(state.userSessionsDir, probeKey)), `用户会话目录出现验收会话：${join(state.userSessionsDir, probeKey)}`);
	assert(existsSync(join(state.sessionsDir, probeKey)), `探针会话日志应写入临时会话根目录：${join(state.sessionsDir, probeKey)}`);
	const leaked = (await listEntries(state.userSessionsDir)).filter((entry) => !state.userSessionsBefore.includes(entry) && entry === probeKey);
	assert(leaked.length === 0, `用户会话目录在验收期间新增了验收会话：${leaked.join(", ")}`);
}

// ---------------------------------------------------------------------------
// 检查 21：发布物不含开发机绝对路径
// ---------------------------------------------------------------------------

async function checkPublishedPaths(ctx) {
	const manifest = await readProjectManifest();
	const files = [];
	for (const entry of manifest.files ?? []) {
		const path = join(PROJECT_ROOT, entry);
		if (entry === "lib") {
			for (const name of readdirSync(path)) {
				if (name.endsWith(".js") || name.endsWith(".mjs")) files.push(join(path, name));
			}
		}
		else if (existsSync(path)) files.push(path);
	}
	assert(files.length > 0, "package.json files 白名单没有可检查的发布物");
	const offenders = [];
	for (const file of files) {
		const text = await readFile(file, "utf8");
		if (DEV_ABSOLUTE_PATH.test(text)) offenders.push(file.replace(`${PROJECT_ROOT}/`, ""));
	}
	assert(offenders.length === 0, `发布物含开发机绝对路径：${offenders.join(", ")}（改为占位符，如 <项目根>）`);
}

// ---------------------------------------------------------------------------
// 检查 21b：独立装配专项脚本（可选，--with-assembly）
// ---------------------------------------------------------------------------

/** 以子进程运行 assembly-check.mjs，断言其 18 项装配断言全部通过。 */
async function checkAssemblyScript(ctx) {
	const { options } = ctx;
	if (!options.withAssembly) skip("未指定 --with-assembly");
	const script = join(PROJECT_ROOT, "scripts", "acceptance", "assembly-check.mjs");
	assert(existsSync(script), `缺少装配专项脚本：${script}`);
	const child = await new Promise((resolvePromise, rejectPromise) => {
		const handle = spawn(process.execPath, [script], {
			cwd: PROJECT_ROOT,
			env: buildChildEnv(),
			stdio: ["ignore", "pipe", "pipe"],
		});
		let stdout = "";
		let stderr = "";
		const timer = setTimeout(() => handle.kill("SIGKILL"), 240_000);
		handle.stdout?.on("data", (chunk) => { stdout += String(chunk); });
		handle.stderr?.on("data", (chunk) => { stderr += String(chunk); });
		handle.once("error", rejectPromise);
		handle.once("exit", (code, signal) => {
			clearTimeout(timer);
			resolvePromise({ code, signal, stdout, stderr });
		});
	});
	await writeArtifact(ctx.artifacts, "assembly-check.log", `${child.stdout}\n${child.stderr}`);
	assert(child.code === 0, `assembly-check 未通过（code=${String(child.code)}）：\n${truncate(child.stdout + child.stderr, 2000)}`);
	const summary = /PASS (\d+) \/ FAIL (\d+)/u.exec(child.stdout);
	assert(summary !== null, `assembly-check 缺少汇总行：\n${truncate(child.stdout, 1500)}`);
	assert(summary[2] === "0", `assembly-check 存在失败项：\n${truncate(child.stdout, 1500)}`);
	assert(Number(summary[1]) >= 18, `assembly-check 通过项少于 18：\n${truncate(child.stdout, 1500)}`);
}

// ---------------------------------------------------------------------------
// 检查 22：清理
// ---------------------------------------------------------------------------

async function checkCleanup(ctx) {
	const { options } = ctx;
	if (!options.cleanup) skip("未指定 --cleanup");
	const removed = await removeProfileDir(options.profile);
	ctx.report.pass("cleanup-note", "清理临时 profile", removed ? `已删除 ${options.profile}` : "目录不存在");
}

// ---------------------------------------------------------------------------
// 运行上下文与主流程
// ---------------------------------------------------------------------------

/** 全部检查，按执行顺序排列；API 检查自行判断前置条件。 */
const CHECKS = [
	{ id: "preflight", title: "环境预检与安全边界", fn: checkPreflight },
	{ id: "profile", title: "临时 profile 创建/复用", fn: checkProfile },
	{ id: "dump-baseline", title: "卸载后 dump-config 基线干净", fn: checkDumpBaseline },
	{ id: "plugin-add", title: "dsh plugin add link 安装成功", fn: checkPluginAdd },
	{ id: "dump-delta", title: "dump-config 只多出插件一行", fn: checkDumpDelta },
	{ id: "boot", title: "独立端口启动 dsh web", fn: checkBoot },
	{ id: "auth", title: "launch token 换浏览器 cookie", fn: checkAuth },
	{ id: "gate", title: "/api 门禁（无 cookie / 伪造 Host）", fn: checkGate },
	{ id: "ping", title: "ping 探针与数据目录隔离", fn: checkPing },
	{ id: "real-assembly", title: "真实装配：提示词/隔离/技能 mask/MCP 过滤", fn: checkRealAssembly },
	{ id: "real-session-api", title: "真实会话 API：state/preview 三模式/agents", fn: checkRealSessionApi },
	{ id: "catalog", title: "能力目录 skills/mcp", fn: checkCatalog },
	{ id: "mcp-all-off", title: "MCP server 全部停用（显式 only + 空名单）", fn: checkMcpAllOff },
	{ id: "plugin-tools", title: "插件工具来源/全局排除/会话级启停", fn: checkPluginTools },
	{ id: "project-mcp", title: "项目 .mcp.json 发现/启动/连接", fn: checkProjectMcp },
	{ id: "project-mcp-freeze", title: "项目 MCP 冻结：locked 与重新接管恢复", fn: checkProjectMcpFreeze },
	{ id: "settings-sources", title: "技能来源设置与热生效", fn: checkSettingsSources },
	{ id: "skill-market", title: "Skills 市场：多来源、安装/覆盖/卸载", fn: checkSkillMarket },
	{ id: "agents-md", title: "AGENTS.md 会话级禁用", fn: checkAgentsMd },
	{ id: "extra-roots", title: "追加指令目录", fn: checkExtraRoots },
	{ id: "skill-alignment", title: "读取范围对齐：面板覆盖宿主技能视图", fn: checkSkillAlignment },
	{ id: "client-bundle", title: "Client bundle 进入模块图并可服务", fn: checkClientBundle },
	{ id: "overview", title: "overview 汇总接口", fn: checkOverview },
	{ id: "prompt-crud", title: "提示词 CRUD 与回收站", fn: checkPromptCrud },
	{ id: "plan-crud", title: "能力方案 CRUD", fn: checkPlanCrud },
	{ id: "plan-editor-cleanup", title: "能力方案编辑器已移除项目级技能解析目录", fn: checkPlanEditorCleanup },
	{ id: "layer-scope", title: "作用域层与优先级来源", fn: checkLayerScope },
	{ id: "workspace-layer", title: "工作区层跟随/覆盖/恢复跟随三态", fn: checkWorkspaceLayer },
	{ id: "prompt-append-scope", title: "promptAppend 只属于会话层", fn: checkPromptAppendScope },
	{ id: "session-isolation", title: "多会话并发切换不串扰", fn: checkSessionIsolation },
	{ id: "preview-guard", title: "预览无活跃会话返回结构化错误", fn: checkPreviewGuard },
	{ id: "preview-modes", title: "preview.prompt 三模式与参数校验", fn: checkPreviewModes },
	{ id: "layer-preview", title: "作用域层预演（提示词 / 指令分开）", fn: checkLayerPreview },
	{ id: "pending-selection", title: "对话前选择 session.prepare/pending", fn: checkPendingSelection },
	{ id: "request-validation", title: "请求参数校验", fn: checkRequestValidation },
	{ id: "data-purge", title: "数据清理 data.purge", fn: checkDataPurge },
	{ id: "invalid-config", title: "非法配置加载期报错", fn: checkInvalidConfig },
	{ id: "data-schema", title: "旧数据目录的版本提示", fn: checkDataSchema },
	{ id: "uninstall", title: "停止实例并卸载，数据保留", fn: checkUninstall },
	{ id: "no-residual", title: "卸载后重启无残留路由", fn: checkNoResidual },
	{ id: "isolation", title: "全程隔离（3080/用户数据/~/.agents）", fn: checkIsolation },
	{ id: "published-paths", title: "发布物不含开发机绝对路径", fn: checkPublishedPaths },
	{ id: "assembly-check", title: "独立装配专项脚本（--with-assembly）", fn: checkAssemblyScript },
	{ id: "cleanup", title: "清理临时 profile", fn: checkCleanup },
];

/** 统一停止可能遗留的验收实例。 */
async function stopServerQuietly(ctx) {
	if (ctx.state.server === undefined) return;
	const handle = ctx.state.server;
	ctx.state.server = undefined;
	try {
		await handle.stop(10_000);
	}
	catch {
		// 停止失败不覆盖原始错误；进程句柄已随 finally 记录到 artifacts。
	}
}

/**
 * 主流程。
 *
 * @param {string[]} argv - 命令行参数（不含 node 与脚本路径）。
 * @returns {Promise<number>} 退出码。
 */
async function main(argv) {
	let options;
	let selectedIds;
	try {
		options = parseOptions(argv);
		selectedIds = selectCheckIds(options.only);
	}
	catch (error) {
		console.error(`参数错误：${error instanceof Error ? error.message : String(error)}`);
		printUsage();
		return 2;
	}
	if (options.help) {
		printUsage();
		return 0;
	}
	if (options.cleanupOnly) {
		const removed = await removeProfileDir(options.profile);
		console.log(removed ? `已删除临时 profile：${options.profile}` : `临时 profile 不存在：${options.profile}`);
		return 0;
	}

	const artifacts = await createArtifactsDir();
	const report = createReport();
	const ctx = {
		options,
		artifacts,
		report,
		state: { home: resolveDshHome() },
	};
	console.log(`dsh-prompt-scope 真机验收\n  项目：${PROJECT_ROOT}\n  临时 profile：${options.profile}\n  artifacts：${artifacts}\n`);
	ctx.state.options = options;
	try {
		if (options.serve) {
			for (const check of CHECKS) {
				if (!SERVE_CHECK_IDS.has(check.id)) continue;
				await runCheck(report, check, ctx);
			}
			if (ctx.state.url === undefined) {
				report.print();
				await writeArtifact(artifacts, "report.json", JSON.stringify({ checks: report.checks }, undefined, 2));
				console.log(`\n实例未能就绪，日志保留在：${artifacts}`);
				return 1;
			}
			printServeInfo(ctx.state, report);
			try {
				await waitForInterrupt();
			}
			finally {
				const handle = ctx.state.server;
				ctx.state.server = undefined;
				const stopped = await handle.stop();
				await writeArtifact(artifacts, "report.json", JSON.stringify({ checks: report.checks }, undefined, 2));
				if (!options.keepArtifacts) await rm(artifacts, { recursive: true, force: true });
				const removed = options.cleanup ? await removeProfileDir(options.profile) : false;
				console.log(`\n实例已停止（code=${String(stopped.code)}，forced=${String(stopped.forced)}）${removed ? "，临时 profile 已删除" : ""}`);
				if (options.keepArtifacts) console.log(`artifacts 保留在：${artifacts}`);
			}
			return 0;
		}
		for (const check of CHECKS) {
			if (selectedIds !== undefined && !selectedIds.has(check.id)) continue;
			await runCheck(report, check, ctx);
			const last = report.checks[report.checks.length - 1];
			if (last !== undefined && last.id === check.id) {
				const marker = last.status === "PASS" ? "PASS" : last.status === "SKIP" ? "SKIP" : "FAIL";
				console.log(`[${marker}] ${check.id}: ${check.title}${last.detail === undefined ? "" : ` — ${truncate(last.detail, 300)}`}`);
			}
		}
	}
	finally {
		await stopServerQuietly(ctx);
	}
	report.print();

	const counts = report.counts();
	const failed = counts.fail > 0;
	if (ctx.state.hostReady !== true) {
		console.log("\n提示：Host 管理路由未就绪（Host 半由 Lead 并行实现中）。安装/启动/门禁/卸载类检查仍有效，");
		console.log("      依赖 op 的检查已记为 SKIP；Host 就绪后重跑即可。");
	}
	await writeArtifact(artifacts, "report.json", JSON.stringify({
		generatedAt: new Date().toISOString(),
		dshVersion: ctx.state.dshVersion,
		profile: options.profile,
		projectRoot: PROJECT_ROOT,
		hostReady: ctx.state.hostReady === true,
		counts,
		checks: report.checks,
	}, undefined, 2));
	if (failed) {
		console.log(`\n失败项：${report.checks.filter((check) => check.status === "FAIL").map((check) => check.id).join(", ")}`);
		console.log(`日志保留在：${artifacts}`);
	}
	else if (!options.keepArtifacts) {
		await rm(artifacts, { recursive: true, force: true });
		console.log("\n全部通过；临时目录已清理（--keep-artifacts 可保留）。");
	}
	else {
		console.log(`\nartifacts 保留在：${artifacts}`);
	}
	return failed ? 1 : 0;
}

const exitCode = await main(process.argv.slice(2));
process.exit(exitCode);
