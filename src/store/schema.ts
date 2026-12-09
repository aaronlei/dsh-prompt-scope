/**
 * 数据目录 schema 版本。
 *
 * 0.2.3 之前的数据目录没有版本标记：结构过旧时读取方只把它当「数据文件损坏」忽略，
 * 用户很难定位。这里在数据目录根写入 `state.json`（`{ schemaVersion, updatedAt }`），
 * 加载时检测读取与缺失情况并给出明确提示。
 *
 * 版本策略：不做兼容迁移、也不阻止启动——旧数据由用户先迁移或清空，
 * 正常结构的文件仍照常读取。
 *
 * @module dsh-prompt-scope/store/schema
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { isPlainObject, nowIso } from "../shared.ts";
import { atomicWriteJson } from "../storage.ts";

/** 当前插件要求的数据 schema 版本。 */
export const DATA_SCHEMA_VERSION = 1;

/** 数据目录根下的版本标记文件。 */
export const DATA_STATE_FILE = "state.json";

/** `state.json` 磁盘格式。 */
export interface DataStateFile {
	schemaVersion: number;
	updatedAt: string;
}

/** 数据目录版本检测结果。 */
export type DataSchemaStatus =
	/** 版本标记存在且等于当前版本。 */
	| { kind: "current"; version: number }
	/** 没有版本标记，也没有任何可检测的旧结构（全新目录或 0.2.3 之前未打标的数据）：补写当前版本。 */
	| { kind: "fresh" }
	/** 版本标记过大：插件版本比数据旧。 */
	| { kind: "newer"; version: number }
	/** 版本标记小于当前版本。 */
	| { kind: "legacy"; version: number }
	/** 没有版本标记，但目录里存在旧版结构：提示先迁移或清空。 */
	| { kind: "outdated"; evidence: string[] }
	/** `state.json` 无法解析。 */
	| { kind: "corrupt"; error: string };

/** 旧结构证据最多展示的条目数。 */
const MAX_EVIDENCE = 3;

/** 读取 JSON 文件并返回对象；文件缺失返回 undefined。 */
function readObject(file: string): Record<string, unknown> | undefined {
	try {
		const value: unknown = JSON.parse(readFileSync(file, "utf8"));
		return isPlainObject(value) ? value : undefined;
	}
	catch {
		return undefined;
	}
}

/** 列出目录下的 JSON 文件；目录缺失时为空。 */
function jsonFilesOf(dir: string): string[] {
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

/** 是否为旧版人设档案：0.2.3 之前的档案没有 `placement` 三段配置。 */
function isLegacyPrompt(value: Record<string, unknown> | undefined): boolean {
	return value !== undefined && !("placement" in value);
}

/** 是否为旧版能力方案：0.2.3 之前没有 `pluginTools`（MCP 也只有 servers 白名单）。 */
function isLegacyPlan(value: Record<string, unknown> | undefined): boolean {
	return value !== undefined && !("pluginTools" in value);
}

/** 是否为旧版作用域层：0.2.2 之前层文件用 `presetId`。 */
function isLegacyLayer(value: Record<string, unknown> | undefined): boolean {
	return value !== undefined && "presetId" in value;
}

/** 收集旧版结构证据（相对数据目录的路径）。 */
function collectLegacyEvidence(dataDir: string): string[] {
	const evidence: string[] = [];
	const relative = (file: string): string => file.slice(dataDir.length + 1);
	if (existsSync(join(dataDir, "presets"))) evidence.push("presets/");
	for (const file of jsonFilesOf(join(dataDir, "prompts"))) {
		if (isLegacyPrompt(readObject(file))) evidence.push(relative(file));
	}
	for (const file of jsonFilesOf(join(dataDir, "plans"))) {
		if (isLegacyPlan(readObject(file))) evidence.push(relative(file));
	}
	for (const file of jsonFilesOf(join(dataDir, "layers"))) {
		if (isLegacyLayer(readObject(file))) evidence.push(relative(file));
	}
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
export function inspectDataSchema(dataDir: string): DataSchemaStatus {
	const file = join(dataDir, DATA_STATE_FILE);
	if (!existsSync(file)) {
		const evidence = collectLegacyEvidence(dataDir);
		if (evidence.length > 0) return { kind: "outdated", evidence };
		// 全新目录，或 0.2.3 升级前写入但没有旧结构的当前格式：补写标记即可。
		return { kind: "fresh" };
	}
	let parsed: unknown;
	try {
		parsed = JSON.parse(readFileSync(file, "utf8"));
	}
	catch (error) {
		return { kind: "corrupt", error: String((error as Error).message) };
	}
	if (!isPlainObject(parsed) || !Number.isInteger(parsed.schemaVersion)) {
		return { kind: "corrupt", error: "state.json 缺少整数 schemaVersion" };
	}
	const version = parsed.schemaVersion as number;
	if (version === DATA_SCHEMA_VERSION) return { kind: "current", version };
	if (version > DATA_SCHEMA_VERSION) return { kind: "newer", version };
	return { kind: "legacy", version };
}

/** 状态对应的警告文案；无需告警时返回 undefined。 */
export function dataSchemaWarning(status: DataSchemaStatus): string | undefined {
	switch (status.kind) {
		case "current":
		case "fresh":
			return undefined;
		case "legacy":
			return `[prompt-scope] 数据版本过旧：${DATA_STATE_FILE} 记录 schemaVersion=${String(status.version)}，`
				+ `当前插件要求 ${String(DATA_SCHEMA_VERSION)}。请先迁移或清空数据目录；旧结构数据不会被自动兼容。`;
		case "newer":
			return `[prompt-scope] 数据版本过新：${DATA_STATE_FILE} 记录 schemaVersion=${String(status.version)}，`
				+ `当前插件只支持 ${String(DATA_SCHEMA_VERSION)}。请升级插件后再使用该数据目录。`;
		case "outdated": {
			const shown = status.evidence.slice(0, MAX_EVIDENCE).join("、");
			const rest = status.evidence.length - MAX_EVIDENCE;
			return `[prompt-scope] 数据版本过旧：数据目录缺少 ${DATA_STATE_FILE}（schemaVersion=${String(DATA_SCHEMA_VERSION)}），`
				+ `且发现旧版结构（${shown}${rest > 0 ? ` 等 ${String(status.evidence.length)} 项` : ""}）。`
				+ "请先迁移或清空数据目录；旧结构数据不会被自动兼容。";
		}
		case "corrupt":
			return `[prompt-scope] 数据版本标记损坏：${DATA_STATE_FILE} 无法解析（${status.error}）。`
				+ "请先修复、迁移或清空数据目录。";
	}
}

/**
 * 写入当前 schema 版本标记。
 *
 * @param dataDir - 插件数据目录（绝对路径）。
 */
export function writeDataSchema(dataDir: string): void {
	const value: DataStateFile = { schemaVersion: DATA_SCHEMA_VERSION, updatedAt: nowIso() };
	// 元数据文件不需要备份；maxBackups=0 明确关闭快照。
	atomicWriteJson(join(dataDir, DATA_STATE_FILE), value, 0);
}
