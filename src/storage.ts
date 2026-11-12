/**
 * 数据目录与文件工具。
 *
 * 全部数据落在插件自管目录（默认 `$DSH_HOME/prompt-scope/`）：
 * 不写 profile 的 `cordis.patch.yml`，不写 `~/.agents`。
 *
 * @module dsh-prompt-scope/storage
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import type { Config } from "./config.ts";

/** 插件自管数据目录名。 */
const DATA_DIR_NAME = "prompt-scope";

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
		return configured;
	}
	const home = process.env.DSH_HOME?.trim() || join(homedir(), ".dsh");
	return join(home, DATA_DIR_NAME);
}

/** 确保数据目录与其子目录存在。 */
export function ensureDataDir(dataDir: string): void {
	for (const name of ["", "prompts", "presets", "sessions", "layers", "trash", "backups"]) {
		mkdirSync(join(dataDir, name), { recursive: true });
	}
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

/**
 * 原子写 JSON：先写临时文件，再 rename 覆盖；写前保留最近 `maxBackups` 份备份。
 *
 * @param file - 目标文件路径。
 * @param value - 要序列化的值。
 * @param maxBackups - 保留的备份份数。
 */
export function atomicWriteJson(file: string, value: unknown, maxBackups: number): void {
	mkdirSync(dirname(file), { recursive: true });
	if (existsSync(file) && maxBackups > 0) {
		const backup = `${file}.bak-${Date.now()}`;
		copyFileSync(file, backup);
	}
	const temp = `${file}.tmp-${process.pid}-${Date.now()}`;
	writeFileSync(temp, `${JSON.stringify(value, null, "\t")}\n`, "utf8");
	renameSync(temp, file);
}
