/**
 * store、runtime 与 ops 共用的通用函数。
 *
 * 这些函数不依赖任何一方，放在根目录以避免同一实现出现多份。
 *
 * @module dsh-prompt-scope/shared
 */
import { createHash } from "node:crypto";

/** 计算工作区层的 key：`sha1(cwd)` 前 16 位小写十六进制。 */
export function workspaceKey(cwd: string): string {
	return createHash("sha1").update(cwd, "utf8").digest("hex").slice(0, 16);
}

/** 是否为普通对象（排除 null 与数组）。 */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** 当前时间（ISO 8601）。 */
export function nowIso(): string {
	return new Date().toISOString();
}

/** enabled 白名单 / disabled 黑名单的名单对。 */
export interface NameSelection {
	enabled: readonly string[];
	disabled: readonly string[];
}

/**
 * 名单是否允许某个名字。
 *
 * `disabled` 优先；`enabled` 非空时只允许其中成员，空表示全部允许。
 */
export function isAllowed(name: string, selection: NameSelection): boolean {
	if (selection.disabled.includes(name)) return false;
	return selection.enabled.length === 0 || selection.enabled.includes(name);
}
