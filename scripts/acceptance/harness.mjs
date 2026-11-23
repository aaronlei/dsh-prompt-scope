/**
 * 真机验收夹具：独立 profile、独立端口、临时数据目录。
 *
 * 安全边界（脚本的任何一步都不允许越过）：
 *   - 不启动、不停止、不修改用户正在使用的 3080 实例；
 *   - 只操作 `$DSH_HOME/profiles/<自定义 profile>`，拒绝 profile 名撞车 shipped profile；
 *   - 插件的 storageDir 由 `--patch` 覆盖到本次运行的临时目录，不碰 `$DSH_HOME/prompt-scope`；
 *   - 子进程用 `DSH_AGENTS_HOME` 指向临时目录，不读写真实 `~/.agents`。
 *
 * 本模块只提供机制，不含断言；检查项在 run.mjs。
 *
 * @module dsh-prompt-scope/acceptance/harness
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** 项目根目录：由脚本位置推导，仓库可移动，脚本内不写开发机绝对路径。 */
export const PROJECT_ROOT = fileURLToPath(new URL("../../", import.meta.url));

/** 本包名，用于 `dsh plugin remove`。 */
const PROJECT_ROOT_PACKAGE_NAME = "dsh-prompt-scope";

/** shipped profile 名（含 Desktop 保留名）：绝不能被验收脚本当成临时 profile。 */
export const SHIPPED_PROFILE_NAMES = new Set(["web", "acp", "headless", "sdk", "sdk-minimal", "desktop"]);

/** 临时 profile 的默认名。 */
export const DEFAULT_PROFILE = "pscope-qa";

/** 从 shipped profile 复制的模板名。 */
export const PROFILE_TEMPLATE = "web";

/** 用户主实例的固定端口；验收脚本永不使用。 */
export const USER_INSTANCE_PORT = 3080;

/** dsh web 就绪行：`dsh web: http://127.0.0.1:PORT/?token=TOKEN`。 */
const LAUNCH_URL_PATTERN = /dsh web: (https?:\/\/\S+)/u;

/** 子进程输出保留上限（只保留末尾，避免长日志吃内存）。 */
const OUTPUT_LIMIT = 200_000;

/** 从环境里剔除的敏感变量名特征：验收不需要模型凭证，也不该把它们传给子进程。 */
const SECRET_ENV_PATTERN = /(?:KEY|SECRET|TOKEN|PASSWORD)/iu;

/** 解析 Harness home：与 dsh 一致，优先 `$DSH_HOME`，否则 `~/.dsh`。 */
export function resolveDshHome() {
	const configured = process.env.DSH_HOME?.trim();
	return configured === "" || configured === undefined ? join(homedir(), ".dsh") : resolve(configured);
}

/** 解析 dsh 可执行文件；`DSH_BIN` 可覆盖（测试脚本自身用）。 */
export function resolveDshBin() {
	const configured = process.env.DSH_BIN?.trim();
	return configured === "" || configured === undefined ? "dsh" : configured;
}

/**
 * 断言 profile 名是本脚本专属的自定义名。
 *
 * @param {string} profile - 待校验的 profile 名。
 */
export function assertCustomProfileName(profile) {
	if (typeof profile !== "string" || profile.trim() === "") throw new Error("profile 名不能为空");
	if (!/^[a-z][a-z0-9-]{0,31}$/u.test(profile)) throw new Error(`非法 profile 名：${JSON.stringify(profile)}`);
	if (SHIPPED_PROFILE_NAMES.has(profile.toLowerCase())) {
		throw new Error(`拒绝操作 shipped profile ${JSON.stringify(profile)}：验收必须使用独立 profile`);
	}
}

/** profile 目录（不校验存在性）。 */
export function resolveProfileDir(profile) {
	assertCustomProfileName(profile);
	return join(resolveDshHome(), "profiles", profile);
}

/** 构造子进程环境：保留 PATH/HOME 等，剔除凭证，隔离 agents home。 */
export function buildChildEnv({ agentsHome, extra = {} } = {}) {
	const env = {};
	for (const [name, value] of Object.entries(process.env)) {
		if (value === undefined || SECRET_ENV_PATTERN.test(name)) continue;
		env[name] = value;
	}
	env.DSH_TELEMETRY_DISABLED = "1";
	env.NODE_NO_WARNINGS = "1";
	env.SSH_CONNECTION = "";
	env.SSH_TTY = "";
	if (agentsHome !== undefined) env.DSH_AGENTS_HOME = agentsHome;
	return { ...env, ...extra };
}

/**
 * 运行一次 dsh 命令并收集输出；非零退出不抛错，由调用方断言。
 *
 * @param {string[]} args - 传给 dsh 的参数。
 * @param {{cwd?: string, env?: Record<string, string>, timeoutMs?: number}} options - 运行参数。
 * @returns {Promise<{code: number|null, signal: string|null, stdout: string, stderr: string, timedOut: boolean}>}
 */
export function runDsh(args, options = {}) {
	const { cwd = PROJECT_ROOT, env = buildChildEnv(), timeoutMs = 180_000 } = options;
	return new Promise((resolvePromise, rejectPromise) => {
		let settled = false;
		let timedOut = false;
		const child = spawn(resolveDshBin(), args, { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
		let stdout = "";
		let stderr = "";
		const append = (current, chunk) => (current + String(chunk)).slice(-OUTPUT_LIMIT);
		const timer = setTimeout(() => {
			timedOut = true;
			child.kill("SIGKILL");
		}, timeoutMs);
		const finish = (result) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			resolvePromise({ ...result, stdout, stderr, timedOut });
		};
		child.stdout?.on("data", (chunk) => { stdout = append(stdout, chunk); });
		child.stderr?.on("data", (chunk) => { stderr = append(stderr, chunk); });
		child.once("error", (error) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			rejectPromise(new Error(`无法执行 ${resolveDshBin()}：${error.message}（确认 dsh 在 PATH 中）`));
		});
		child.once("exit", (code, signal) => finish({ code, signal }));
	});
}

/**
 * 确保临时 profile 存在：缺失时从 shipped 模板创建，存在时复用。
 *
 * 关键语义：`--from-default-profile` 是**替换**（删除旧目录后重建），
 * 因此只允许在 profile 缺失或显式 `fresh` 时调用。
 *
 * @param {{profile: string, fresh?: boolean}} options - profile 名与是否重建。
 * @returns {Promise<{created: boolean, dir: string, dump: string}>}
 */
export async function ensureProfile({ profile, fresh = false }) {
	const dir = resolveProfileDir(profile);
	const manifestPath = join(dir, "package.json");
	if (fresh && existsSync(dir)) {
		verifyProfileDirRemovable(dir, profile);
		await rm(dir, { recursive: true, force: true });
	}
	if (existsSync(manifestPath)) {
		return { created: false, dir, dump: "" };
	}
	const result = await runDsh(["--from-default-profile", PROFILE_TEMPLATE, "--profile", profile, "--dump-config"]);
	if (result.code !== 0 || !existsSync(manifestPath)) {
		throw new Error(`创建 profile ${profile} 失败（exit=${String(result.code)}）：\n${result.stderr || result.stdout}`);
	}
	return { created: true, dir, dump: result.stdout };
}

/**
 * 删除临时 profile 目录；调用前校验目标就是 `$DSH_HOME/profiles/<profile>`。
 *
 * @param {string} profile - 临时 profile 名。
 * @returns {Promise<boolean>} 是否真的删除了目录。
 */
export async function removeProfileDir(profile) {
	const dir = resolveProfileDir(profile);
	verifyProfileDirRemovable(dir, profile);
	if (!existsSync(dir)) return false;
	await rm(dir, { recursive: true, force: true });
	return true;
}

/** 断言路径确实是 `$DSH_HOME/profiles/<profile>`，防止拼错路径误删。 */
function verifyProfileDirRemovable(dir, profile) {
	const expectedParent = join(resolveDshHome(), "profiles");
	if (dirname(resolve(dir)) !== expectedParent || basename(resolve(dir)) !== profile) {
		throw new Error(`拒绝删除非临时 profile 目录：${dir}`);
	}
	assertCustomProfileName(profile);
}

/** 读取 profile 的 package.json；缺失返回 undefined。 */
export async function readProfileManifest(profile) {
	const file = join(resolveProfileDir(profile), "package.json");
	if (!existsSync(file)) return undefined;
	return JSON.parse(await readFile(file, "utf8"));
}

/**
 * 安装本插件到临时 profile（link 安装，走真实 `dsh plugin add`）。
 *
 * @param {string} profile - 临时 profile 名。
 * @returns {Promise<{code: number|null, stdout: string, stderr: string, log: string}>}
 */
export function addPlugin(profile) {
	return runDsh(["plugin", "--profile", profile, "add", PROJECT_ROOT]);
}

/** 从临时 profile 卸载本插件。 */
export function removePlugin(profile) {
	return runDsh(["plugin", "--profile", profile, "remove", PROJECT_ROOT_PACKAGE_NAME]);
}

/**
 * 打印 compose 后的 profile 配置树（不启动宿主）。
 *
 * @param {string} profile - 临时 profile 名。
 * @returns {Promise<{code: number|null, stdout: string, stderr: string, log: string}>}
 */
export function dumpConfig(profile) {
	return runDsh(["--profile", profile, "--dump-config"]);
}

/**
 * 生成隔离覆盖的 `--patch` 文件：把插件数据目录与会话目录都重定向到临时目录。
 *
 * 会话目录（`session-persistence-jsonl.root`）必须一起重定向：验收探针会创建真实 Agent，
 * 否则会话日志会写进用户的 `$DSH_HOME/sessions`。
 *
 * @param {string} directory - patch 文件所在目录。
 * @param {string} storageDir - 绝对路径的临时插件数据目录。
 * @param {{sessionsDir?: string}} options - `sessionsDir` 存在时同时覆盖会话根目录。
 * @returns {Promise<string>} patch 文件路径。
 */
export async function writeStorageOverlay(directory, storageDir, options = {}) {
	const lines = ["- id: prompt-scope", "  config:", `    storageDir: ${JSON.stringify(storageDir)}`];
	if (options.sessionsDir !== undefined) {
		lines.push("- id: session-persistence-jsonl", "  config:", `    root: ${JSON.stringify(options.sessionsDir)}`);
	}
	const file = join(directory, "overlay-storage.yml");
	await writeFile(file, `${lines.join("\n")}\n`, "utf8");
	return file;
}

/**
 * 生成非法配置的 `--patch` 文件：storageDir 是相对路径，插件必须在加载期报错。
 *
 * @param {string} directory - patch 文件所在目录。
 * @returns {Promise<string>} patch 文件路径。
 */
export async function writeInvalidConfigOverlay(directory) {
	const file = join(directory, "overlay-invalid.yml");
	await writeFile(file, "- id: prompt-scope\n  config:\n    storageDir: relative/path\n", "utf8");
	return file;
}

/**
 * 后台启动 `dsh web`；不等待就绪，返回可观察的句柄。
 *
 * @param {{profile: string, patchFiles?: string[], port?: number, cwd?: string, env?: Record<string, string>, timeoutMs?: number, agentsHome?: string}} options - 启动参数。
 * @returns {{child: import("node:child_process").ChildProcess, launchUrl: Promise<string>, exit: Promise<{code: number|null, signal: string|null}>, output: () => string, stop: (graceMs?: number) => Promise<{code: number|null, signal: string|null, forced: boolean}>}}
 */
export function spawnWeb(options) {
	const {
		profile,
		patchFiles = [],
		port = 0,
		cwd = PROJECT_ROOT,
		env = buildChildEnv(),
		timeoutMs = 120_000,
		agentsHome,
	} = options;
	assertCustomProfileName(profile);
	const args = ["--profile", profile];
	for (const patchFile of patchFiles) args.push("--patch", patchFile);
	// `--no-open` 是 app 侧参数：launcher 在第一个不认识的 token 处止步，后续原样交给 web-app。
	args.push("--no-open", "--port", String(port));
	const child = spawn(resolveDshBin(), args, {
		cwd,
		env: agentsHome === undefined ? env : { ...env, DSH_AGENTS_HOME: agentsHome },
		stdio: ["ignore", "pipe", "pipe"],
	});
	let output = "";
	const append = (chunk) => { output = (output + String(chunk)).slice(-OUTPUT_LIMIT); };
	child.stdout?.on("data", append);
	child.stderr?.on("data", append);

	const exit = new Promise((resolveExit, rejectExit) => {
		child.once("error", (error) => rejectExit(new Error(`无法启动 dsh web：${error.message}`)));
		child.once("exit", (code, signal) => resolveExit({ code, signal }));
	});
	const launchUrl = new Promise((resolveUrl, rejectUrl) => {
		let settled = false;
		const settleError = (message) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			rejectUrl(new Error(`${message}\n--- dsh web 输出 ---\n${output}`));
		};
		const timer = setTimeout(() => settleError(`等待 dsh web 就绪超时（${timeoutMs}ms）`), timeoutMs);
		const scan = () => {
			const match = LAUNCH_URL_PATTERN.exec(output);
			if (match === null || settled) return;
			settled = true;
			clearTimeout(timer);
			resolveUrl(match[1]);
		};
		child.stdout?.on("data", scan);
		child.stderr?.on("data", scan);
		exit.then(({ code, signal }) => settleError(`dsh web 在打印就绪 URL 前退出（code=${String(code)}, signal=${String(signal)}）`))
			.catch((error) => settleError(String(error?.message ?? error)));
	});

	/** 停止子进程：先 SIGTERM，超时 SIGKILL；返回真实退出状态。 */
	const stop = async (graceMs = 20_000) => {
		const alreadyExited = child.exitCode !== null || child.signalCode !== null;
		if (alreadyExited) return { ...(await exit), forced: child.signalCode === "SIGKILL" };
		const exited = exit.then((result) => ({ ...result, forced: false }));
		child.kill("SIGTERM");
		const timer = setTimeout(() => { child.kill("SIGKILL"); }, graceMs);
		try {
			return await exited;
		}
		finally {
			clearTimeout(timer);
		}
	};

	return { child, launchUrl, exit, output: () => output, stop };
}

/**
 * 启动并等待就绪 URL。
 *
 * @param {Parameters<typeof spawnWeb>[0]} options - 启动参数。
 * @returns {Promise<ReturnType<typeof spawnWeb> & {url: URL}>}
 */
export async function startWeb(options) {
	const handle = spawnWeb(options);
	const url = new URL(await handle.launchUrl);
	return { ...handle, url };
}

/**
 * 用 launch token 换浏览器会话 cookie：真实浏览器流程
 * `GET /?token=<token>` → 303 + `Set-Cookie: dsh-auth-<hash>=v1...`。
 *
 * @param {string} launchUrl - dsh web 打印的带 token URL。
 * @returns {Promise<{status: number, location: string|null, cookie: string, setCookie: string}>}
 */
export async function exchangeLaunchToken(launchUrl) {
	const response = await fetch(launchUrl, { redirect: "manual" });
	const setCookies = typeof response.headers.getSetCookie === "function"
		? response.headers.getSetCookie()
		: [response.headers.get("set-cookie")].filter((value) => value !== null);
	const setCookie = setCookies[0] ?? "";
	const cookie = setCookie.split(";", 1)[0]?.trim() ?? "";
	return {
		status: response.status,
		location: response.headers.get("location"),
		cookie,
		setCookie,
	};
}

/**
 * 调用插件管理路由。
 *
 * @param {string} origin - `http://127.0.0.1:<port>`。
 * @param {string|undefined} cookie - 浏览器会话 cookie；undefined 表示匿名请求。
 * @param {string} op - op 名。
 * @param {Record<string, unknown>|undefined} args - op 参数。
 * @returns {Promise<{status: number, text: string, json: unknown}>}
 */
export async function postOp(origin, cookie, op, args = undefined) {
	const payload = args === undefined ? { op } : { op, args };
	const response = await fetch(`${origin}/api/prompt-scope`, {
		method: "POST",
		headers: {
			"content-type": "application/json",
			...(cookie === undefined ? {} : { cookie }),
		},
		body: JSON.stringify(payload),
	});
	const text = await response.text();
	return { status: response.status, text, json: parseJsonSafe(text) };
}

/** 尽力把文本解析成 JSON；失败返回 undefined（响应可能是纯文本门禁错误）。 */
function parseJsonSafe(text) {
	try {
		return JSON.parse(text);
	}
	catch {
		return undefined;
	}
}

/**
 * 用可控 Host 头发一次 POST，验证 DNS rebinding 门禁。
 *
 * @param {{origin: string, host: string, path?: string, cookie?: string, body?: string}} request - 请求参数。
 * @returns {Promise<{status: number, text: string}>}
 */
export function postWithHost({ origin, host, path = "/api/prompt-scope", cookie, body = "{\"op\":\"ping\"}" }) {
	const url = new URL(origin);
	return new Promise((resolvePromise, rejectPromise) => {
		const req = httpRequest({
			hostname: url.hostname,
			port: url.port,
			path,
			method: "POST",
			headers: {
				host,
				"content-type": "application/json",
				"content-length": Buffer.byteLength(body),
				...(cookie === undefined ? {} : { cookie }),
			},
		}, (res) => {
			let text = "";
			res.on("data", (chunk) => { text += String(chunk); });
			res.on("end", () => resolvePromise({ status: res.statusCode ?? 0, text }));
		});
		req.once("error", rejectPromise);
		req.end(body);
	});
}

/** 取路径的 mtime（毫秒）；不存在返回 undefined。 */
export async function pathMtimeMs(path) {
	try {
		return (await stat(path)).mtimeMs;
	}
	catch {
		return undefined;
	}
}

/** 创建本次运行的临时目录（artifacts）。 */
export async function createArtifactsDir() {
	return mkdtemp(join(tmpdir(), "dsh-prompt-scope-accept-"));
}

/**
 * 写 artifact 文件并返回路径。
 *
 * @param {string} directory - artifacts 目录。
 * @param {string} name - 文件名。
 * @param {string} text - 内容。
 * @returns {Promise<string>} 绝对路径。
 */
export async function writeArtifact(directory, name, text) {
	const file = join(directory, name);
	await writeFile(file, text, "utf8");
	return file;
}

/**
 * 计算两份配置树 dump 的行差异（多重集合语义，忽略行序）。
 *
 * @param {string} before - 基线文本。
 * @param {string} after - 对比文本。
 * @returns {{added: string[], removed: string[]}}
 */
export function diffDumpLines(before, after) {
	const counts = new Map();
	for (const line of splitLines(before)) counts.set(line, (counts.get(line) ?? 0) + 1);
	const added = [];
	for (const line of splitLines(after)) {
		const remaining = counts.get(line) ?? 0;
		if (remaining > 0) counts.set(line, remaining - 1);
		else added.push(line);
	}
	const removed = [];
	for (const [line, count] of counts) {
		for (let index = 0; index < count; index += 1) removed.push(line);
	}
	return { added, removed };
}

/** 按行切分，去掉末尾空行。 */
function splitLines(text) {
	const lines = text.split("\n").map((line) => line.replace(/\r$/u, ""));
	while (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
	return lines;
}
