/**
 * 数据目录与文件工具。
 *
 * 全部数据落在插件自管目录（默认 `$DSH_HOME/prompt-scope/`）：
 * 不写 profile 的 `cordis.patch.yml`，不写 `~/.agents`。
 *
 * @module dsh-prompt-scope/storage
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { createHash } from "node:crypto";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { Config } from "./config.ts";

/** 插件自管数据目录名。 */
const DATA_DIR_NAME = "prompt-scope";

/** 数据目录下的固定子目录。 */
const SUB_DIRS = ["prompts", "plans", "layers", "sessions", "pending", "trash", "backups", "skills"] as const;

/**
 * 解析数据目录。
 *
 * @param config - 插件配置。
 * @returns 绝对路径；`storageDir` 不是绝对路径时抛错（加载期失败）。
 */
export function resolveDataDir(config: Config): string {
	const configured = config.storageDir.trim();
	if (configured !== "") {
		if (!isAbsolute(configured)) {
			throw new Error(`[prompt-scope] storageDir 必须是绝对路径，收到：${configured}`);
		}
		return resolve(configured);
	}
	const home = process.env.DSH_HOME?.trim() || join(homedir(), ".dsh");
	return join(home, DATA_DIR_NAME);
}

/** 确保数据目录与其子目录存在。 */
export function ensureDataDir(dataDir: string): void {
	for (const name of ["", ...SUB_DIRS]) {
		mkdirSync(join(dataDir, name), { recursive: true });
	}
}

/**
 * 校验相对路径没有逃逸出数据目录。
 *
 * @param dataDir - 数据根目录（绝对路径）。
 * @param file - 待校验的文件路径。
 * @returns 规范化后的文件路径。
 */
export function assertInside(dataDir: string, file: string): string {
	const root = resolve(dataDir);
	const target = resolve(file);
	const rel = relative(root, target);
	if (rel === "" || rel.startsWith("..") || isAbsolute(rel)) {
		throw new Error(`[prompt-scope] 路径越界：${target}`);
	}
	return target;
}

/**
 * 由数据目录、子目录与名称拼出安全文件路径。
 *
 * @param dataDir - 数据根目录。
 * @param kind - 固定子目录名。
 * @param name - 文件名（调用方已校验）。
 * @returns 绝对文件路径。
 */
export function safePath(dataDir: string, kind: (typeof SUB_DIRS)[number], name: string): string {
	if (name.includes(sep) || name.includes("/") || name.includes("\\") || name.includes("\0") || name === "." || name === "..") {
		throw new Error(`[prompt-scope] 非法文件名：${JSON.stringify(name)}`);
	}
	return assertInside(dataDir, join(dataDir, kind, name));
}

/**
 * 读取 JSON 文件；文件缺失或损坏时返回 `fallback`。
 *
 * @param file - 文件路径。
 * @param fallback - 读取失败时的返回值。
 */
export function readJson<T>(file: string, fallback: T): T {
	try {
		if (!existsSync(file)) return fallback;
		return JSON.parse(readFileSync(file, "utf8")) as T;
	}
	catch {
		return fallback;
	}
}

/** 读取 JSON；文件存在但损坏时抛错，避免静默用空数据覆盖用户数据。 */
export function readJsonStrict<T>(file: string): T {
	const text = readFileSync(file, "utf8");
	try {
		return JSON.parse(text) as T;
	}
	catch (error) {
		throw new Error(`[prompt-scope] 数据文件损坏：${file}（${String((error as Error).message)}）`);
	}
}

/** 按文件路径计算稳定的备份目录名。 */
export function backupDirFor(backupRoot: string, file: string): string {
	const hash = createHash("sha1").update(resolve(file)).digest("hex").slice(0, 16);
	return join(backupRoot, hash);
}

/**
 * 保留最近 `maxBackups` 份备份，其余删除。
 *
 * @param dir - 备份目录。
 * @param maxBackups - 保留份数。
 */
export function pruneBackups(dir: string, maxBackups: number): void {
	if (maxBackups <= 0) {
		rmSync(dir, { recursive: true, force: true });
		return;
	}
	let names: string[];
	try {
		names = readdirSync(dir).filter((name) => name.endsWith(".json")).sort();
	}
	catch {
		return;
	}
	for (const name of names.slice(0, Math.max(0, names.length - maxBackups))) {
		try {
			rmSync(join(dir, name), { force: true });
		}
		catch {
			/* 清理失败不影响本次写入，下次写入再试。 */
		}
	}
}

/** 原子写的可选参数。 */
export interface AtomicWriteOptions {
	/** 备份根目录；缺省为数据目录同级的 `.backups`。 */
	backupRoot?: string;
}

/**
 * 原子写 JSON：先写临时文件，再 rename 覆盖；写前保留最近 `maxBackups` 份备份。
 *
 * @param file - 目标文件路径。
 * @param value - 要序列化的值。
 * @param maxBackups - 保留的备份份数。
 * @param options - 备份根目录（默认 `<dirname>/.backups`）。
 */
export function atomicWriteJson(file: string, value: unknown, maxBackups: number, options?: AtomicWriteOptions): void {
	mkdirSync(dirname(file), { recursive: true });
	const resolvedFile = resolve(file);
	if (existsSync(resolvedFile) && maxBackups > 0) {
		const backupRoot = options?.backupRoot ?? join(dirname(resolvedFile), ".backups");
		const dir = backupDirFor(backupRoot, resolvedFile);
		mkdirSync(dir, { recursive: true });
		const stamp = new Date().toISOString().replaceAll(/[:.]/g, "-");
		copyFileSync(resolvedFile, join(dir, `${stamp}-${String(process.pid)}.json`));
		pruneBackups(dir, maxBackups);
	}
	const temp = `${resolvedFile}.tmp-${String(process.pid)}-${String(Date.now())}`;
	writeFileSync(temp, `${JSON.stringify(value, null, "\t")}\n`, "utf8");
	renameSync(temp, resolvedFile);
}

/** 列出目录下的 JSON 文件（绝对路径），目录缺失时为空。 */
export function listJsonFiles(dir: string): string[] {
	try {
		return readdirSync(dir)
			.filter((name) => name.endsWith(".json"))
			.sort()
			.map((name) => join(dir, name));
	}
	catch {
		return [];
	}
}

/** 删除文件；不存在时静默。 */
export function removeFile(file: string): void {
	try {
		rmSync(file, { force: true });
	}
	catch (error) {
		throw new Error(`[prompt-scope] 删除文件失败：${file}（${String((error as Error).message)}）`);
	}
}

/** 返回路径是否指向普通文件。 */
export function isFile(file: string): boolean {
	try {
		return statSync(file).isFile();
	}
	catch {
		return false;
	}
}
