/**
 * 外部入参校验、错误类型与路径安全。
 *
 * 所有来自 HTTP op 的入参都在这里显式校验：未知字段拒绝、长度/数组上限、
 * ID slug 与路径穿越拒绝。非法输入一律抛 `StoreError`，由路由层映射为可读响应。
 *
 * @module dsh-prompt-scope/store/validate
 */
import { existsSync, statSync } from "node:fs";
import { isAbsolute, resolve, sep } from "node:path";
import type { PromptMode } from "../config.ts";
import { placementFromLegacyMode, type PersonaAction, type PromptPlacement } from "../placement.ts";
import { isPlainObject, workspaceKey } from "../shared.ts";
import { SkillMarketSourceError, normalizeSkillMarketSources } from "../skill-market-source.ts";
import type { LayerSnapshot, McpSelection, Overrides, PlanInput, PluginToolsSelection, ProjectMcpLayerState, ProjectMcpSettings, PromptInput, PromptPatch, Scope, ScopeLayerInput, SelectionMode, SkillSelection, SkillSettingsInput, TrashKind } from "./types.ts";

/** 错误码：路由层据此决定 HTTP 状态与响应体。 */
export type StoreErrorCode = "bad-request" | "not-found" | "conflict" | "locked";

/** 带业务错误码的统一错误类型。 */
export class StoreError extends Error {
	readonly code: StoreErrorCode;

	constructor(code: StoreErrorCode, message: string) {
		super(message);
		this.name = "StoreError";
		this.code = code;
	}
}

/** 判断是否为存储层业务错误。 */
export function isStoreError(error: unknown): error is StoreError {
	return error instanceof StoreError;
}

/** 构造 bad-request 错误。 */
export function badRequest(message: string): StoreError {
	return new StoreError("bad-request", message);
}

/** 字段长度与数组上限。 */
export const LIMITS = {
	/** ID 最大长度（slug 正则已含上限）。 */
	id: 64,
	/** 名称最大长度。 */
	name: 80,
	/** 说明最大长度。 */
	description: 500,
	/** 提示词正文最大长度。 */
	body: 200_000,
	/** 标签个数上限。 */
	tags: 10,
	/** 单个标签长度上限。 */
	tag: 32,
	/** 临时追加文本长度上限。 */
	promptAppend: 200_000,
	/** 名单数组长度上限。 */
	listItems: 500,
	/** 名单单项长度上限。 */
	listItem: 200,
	/** 回收站引用长度上限。 */
	trashRef: 256,
} as const;

/** 合法 ID：kebab-case slug。 */
const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** workspace 层 key：sha1(cwd) 前 16 位。 */
const WORKSPACE_KEY_PATTERN = /^[0-9a-f]{16}$/;

/** session 层 key 禁止的字符：路径分隔符、NUL 与其余控制字符。 */
const SESSION_KEY_FORBIDDEN = /[/\\\u0000-\u001f]/;

/** 回收站文件名（ref）：`<kind>-<id>-<ts>.json`；`layer` 的 id 是层 key。 */
const TRASH_REF_PATTERN = /^(prompt|plan|layer)-([a-z0-9][a-z0-9-]{0,63})-(\d{1,20})\.json$/;

/** 断言入参是普通对象。 */
export function assertRecord(value: unknown, label: string): Record<string, unknown> {
	if (!isPlainObject(value)) throw badRequest(`${label} 必须是对象`);
	return value;
}

/** 拒绝未知字段（`additionalProperties: false`）。 */
export function assertKnownKeys(record: Record<string, unknown>, allowed: readonly string[], label: string): void {
	for (const key of Object.keys(record)) {
		if (!allowed.includes(key)) throw badRequest(`${label} 含未知字段：${key}`);
	}
}

/** 断言文本字段，返回原值。 */
export function assertText(value: unknown, label: string, options: { max: number; min?: number }): string {
	if (typeof value !== "string") throw badRequest(`${label} 必须是字符串`);
	const min = options.min ?? 0;
	if (value.length < min) throw badRequest(`${label} 长度不能小于 ${min}`);
	if (value.length > options.max) throw badRequest(`${label} 长度不能超过 ${options.max}`);
	return value;
}

/** 断言名字字段：去首尾空白后 1..max，返回去空白后的值。 */
export function assertName(value: unknown, label: string, max: number = LIMITS.name): string {
	if (typeof value !== "string") throw badRequest(`${label} 必须是字符串`);
	const name = value.trim();
	if (name.length === 0) throw badRequest(`${label} 不能为空`);
	if (name.length > max) throw badRequest(`${label} 长度不能超过 ${max}`);
	return name;
}

/** 断言 ID slug。 */
export function assertSlug(value: unknown, label: string): string {
	if (typeof value !== "string" || !ID_PATTERN.test(value)) {
		throw badRequest(`${label} 必须是 kebab-case slug（^[a-z0-9][a-z0-9-]{0,63}$）`);
	}
	return value;
}

/** 断言布尔值。 */
export function assertBoolean(value: unknown, label: string): boolean {
	if (typeof value !== "boolean") throw badRequest(`${label} 必须是布尔值`);
	return value;
}

/** 断言枚举值。 */
export function assertEnum<T extends string>(value: unknown, allowed: readonly T[], label: string): T {
	if (typeof value !== "string" || !(allowed as readonly string[]).includes(value)) {
		throw badRequest(`${label} 必须是 ${allowed.join("/")} 之一`);
	}
	return value as T;
}

/** 合法的注入方式枚举（新写入只接受这四种）。 */
const PROMPT_MODES = ["append", "replace-prefix", "replace-suffix", "replace-both"] as const;

/**
 * 校验并归一化注入方式。
 *
 * 旧数据/旧客户端的 `replace` 视为 `replace-both`，在边界处直接归一，
 * 让内部只流转四态枚举。
 */
export function assertPromptMode(value: unknown): PromptMode {
	if (value === "replace") return "replace-both";
	return assertEnum(value, PROMPT_MODES, "mode");
}

/** 人设位操作枚举。 */
function assertPersonaAction(value: unknown, label: string): PersonaAction {
	return assertEnum(value, ["keep", "remove", "custom"] as const, label);
}

/**
 * 校验三段定制配置。三个位置各自独立；每段正文都有长度上限。
 * `custom` / profile.enabled=true 时正文必须先在 UI 填好，这里不强制非空
 * （允许空段作为合法的"自定义为空"，例如希望某位置留白）。
 */
export function validatePlacement(value: unknown): PromptPlacement {
	const record = assertRecord(value, "placement");
	assertKnownKeys(record, ["prefix", "profile", "suffix"], "placement");
	const prefix = assertRecord(record.prefix, "placement.prefix");
	assertKnownKeys(prefix, ["action", "body"], "placement.prefix");
	const suffix = assertRecord(record.suffix, "placement.suffix");
	assertKnownKeys(suffix, ["action", "body"], "placement.suffix");
	const profile = assertRecord(record.profile, "placement.profile");
	assertKnownKeys(profile, ["enabled", "body"], "placement.profile");
	return {
		prefix: {
			action: assertPersonaAction(prefix.action, "placement.prefix.action"),
			body: assertText(prefix.body, "placement.prefix.body", { max: LIMITS.body }),
		},
		profile: {
			enabled: assertBoolean(profile.enabled, "placement.profile.enabled"),
			body: assertText(profile.body, "placement.profile.body", { max: LIMITS.body }),
		},
		suffix: {
			action: assertPersonaAction(suffix.action, "placement.suffix.action"),
			body: assertText(suffix.body, "placement.suffix.body", { max: LIMITS.body }),
		},
	};
}

/** 校验技能名/MCP server 名/工具名：非空、无控制字符、长度受限。 */
export function assertToken(value: unknown, label: string, max: number = LIMITS.listItem): string {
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
export function normalizeStringList(value: unknown, label: string, options: { max?: number; itemMax?: number } = {}): string[] {
	if (!Array.isArray(value)) throw badRequest(`${label} 必须是字符串数组`);
	const max = options.max ?? LIMITS.listItems;
	const itemMax = options.itemMax ?? LIMITS.listItem;
	if (value.length > max) throw badRequest(`${label} 最多 ${max} 项`);
	const result: string[] = [];
	const seen = new Set<string>();
	for (const item of value) {
		const token = assertToken(item, label, itemMax);
		if (seen.has(token)) continue;
		seen.add(token);
		result.push(token);
	}
	return result;
}

/** 校验作用域。 */
export function validateScope(value: unknown): Scope {
	return assertEnum(value, ["global", "workspace", "session"] as const, "scope");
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
export function normalizeLayerKey(scope: Scope, keyInput: unknown, cwdInput?: unknown): { key: string; cwd?: string } {
	// 空串等价于未提供：global/workspace 可以只靠 cwd 推导 key。
	const providedKey = keyInput === undefined || keyInput === null || keyInput === "" ? undefined : keyInput;
	if (scope === "global") {
		if (providedKey !== undefined && providedKey !== "global") {
			throw badRequest("global 层的 key 必须是 \"global\"");
		}
		return { key: "global" };
	}
	const cwd = cwdInput === undefined || cwdInput === null || cwdInput === ""
		? undefined
		: assertText(cwdInput, "cwd", { max: 4096, min: 1 });
	if (scope === "workspace") {
		if (cwd !== undefined) {
			const derived = workspaceKey(cwd);
			if (providedKey !== undefined) {
				const provided = assertText(providedKey, "key", { max: LIMITS.id, min: 1 });
				if (provided !== derived) throw badRequest("workspace key 与 cwd 推导结果不一致");
			}
			return { key: derived, cwd };
		}
		const key = assertText(providedKey, "key", { max: LIMITS.id, min: 1 });
		if (!WORKSPACE_KEY_PATTERN.test(key)) {
			throw badRequest("workspace key 必须是 sha1(cwd) 的前 16 位小写十六进制");
		}
		return { key };
	}
	const key = assertText(providedKey, "key", { max: 128, min: 1 });
	if (key.includes("..") || SESSION_KEY_FORBIDDEN.test(key)) {
		throw badRequest("session key 必须是合法 sessionId（不含路径分隔符/控制字符/..）");
	}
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
export function validateSkillOverride(value: unknown, label: string): Partial<SkillSelection> {
	const record = assertRecord(value, label);
	assertKnownKeys(record, ["mode", "enabled", "disabled"], label);
	const result: Partial<SkillSelection> = {};
	if (record.mode !== undefined) result.mode = validateSelectionMode(record.mode, `${label}.mode`);
	if (record.enabled !== undefined) result.enabled = normalizeStringList(record.enabled, `${label}.enabled`);
	if (record.disabled !== undefined) result.disabled = normalizeStringList(record.disabled, `${label}.disabled`);
	if (result.mode !== undefined) assertModeListConsistent(result.mode, result.enabled ?? [], label);
	if (result.enabled !== undefined && result.disabled !== undefined) {
		const disabledSet = new Set(result.disabled);
		const conflict = result.enabled.filter((name) => disabledSet.has(name));
		if (conflict.length > 0) {
			throw badRequest(`${label} 中同一技能不能同时启用和禁用：${conflict.join(", ")}`);
		}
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
export function normalizeSkillSelection(input: Partial<SkillSelection> | undefined): SkillSelection {
	const mode = input?.mode ?? ((input?.enabled?.length ?? 0) > 0 ? "only" : "all");
	return {
		mode,
		enabled: mode === "all" ? [] : [...(input?.enabled ?? [])],
		disabled: [...(input?.disabled ?? [])],
	};
}

/** 校验启用模式。 */
export function validateSelectionMode(value: unknown, label: string): SelectionMode {
	if (value === "all" || value === "only") return value;
	throw badRequest(`${label} 必须是 "all" 或 "only"`);
}

/**
 * 校验 mode 与名单的一致性。
 *
 * `all` 表示「不限、新项默认开」，不允许再带名单；`only` 允许空名单（=全部停用）。
 */
function assertModeListConsistent(mode: SelectionMode, list: readonly string[], label: string): void {
	if (mode === "all" && list.length > 0) {
		throw badRequest(`${label}：mode=all 时名单必须为空`);
	}
}

/** 校验名单与黑名单不重叠。 */
function assertNoConflict(list: readonly string[], disabled: readonly string[], label: string, noun: string): void {
	const disabledSet = new Set(disabled);
	const conflict = list.filter((name) => disabledSet.has(name));
	if (conflict.length > 0) throw badRequest(`${label} 中同一 ${noun} 不能同时启用和禁用：${conflict.join(", ")}`);
}

/** 校验真实 MCP 选择覆盖对象（字段均可选；用于层覆盖与方案入参）。 */
export function validateMcpOverride(value: unknown, label: string): Partial<McpSelection> {
	const record = assertRecord(value, label);
	assertKnownKeys(record, ["mode", "servers", "disabled", "disabledTools", "knownTools"], label);
	const result: Partial<McpSelection> = {};
	if (record.mode !== undefined) result.mode = validateSelectionMode(record.mode, `${label}.mode`);
	if (record.servers !== undefined) result.servers = normalizeStringList(record.servers, `${label}.servers`, { max: 200 });
	if (record.disabled !== undefined) result.disabled = normalizeStringList(record.disabled, `${label}.disabled`, { max: 200 });
	if (result.mode !== undefined) assertModeListConsistent(result.mode, result.servers ?? [], label);
	if (result.servers !== undefined && result.disabled !== undefined) {
		assertNoConflict(result.servers, result.disabled, label, "server");
	}
	if (record.disabledTools !== undefined) result.disabledTools = validateToolMap(record.disabledTools, `${label}.disabledTools`);
	if (record.knownTools !== undefined) result.knownTools = validateToolMap(record.knownTools, `${label}.knownTools`);
	return result;
}

/** 归一化插件工具组名单：组名来自工具名前两段，字符集与全局排除名单一致。 */
function normalizeGroupList(value: unknown, label: string): string[] {
	const groups = normalizeStringList(value, label, { max: 200 });
	for (const group of groups) {
		if (!TOOL_SOURCE_PATTERN.test(group) || group.startsWith("mcp__") || group.startsWith("plugin:")) {
			throw badRequest(`${label} 含非法工具组：${group}`);
		}
	}
	return groups;
}

/** 校验插件工具组选择覆盖对象（字段均可选；用于层覆盖与方案入参）。 */
export function validatePluginToolsOverride(value: unknown, label: string): Partial<PluginToolsSelection> {
	const record = assertRecord(value, label);
	assertKnownKeys(record, ["mode", "groups", "disabled", "disabledTools"], label);
	const result: Partial<PluginToolsSelection> = {};
	if (record.mode !== undefined) result.mode = validateSelectionMode(record.mode, `${label}.mode`);
	if (record.groups !== undefined) result.groups = normalizeGroupList(record.groups, `${label}.groups`);
	if (record.disabled !== undefined) result.disabled = normalizeStringList(record.disabled, `${label}.disabled`, { max: 200 });
	if (result.mode !== undefined) assertModeListConsistent(result.mode, result.groups ?? [], label);
	if (result.groups !== undefined && result.disabled !== undefined) {
		assertNoConflict(result.groups, result.disabled, label, "工具组");
	}
	if (record.disabledTools !== undefined) result.disabledTools = validateToolMap(record.disabledTools, `${label}.disabledTools`);
	return result;
}

/** 校验完整的真实 MCP 选择（快照、方案用）：所有字段必填且一致。 */
export function validateMcpSelection(value: unknown, label: string): McpSelection {
	const record = assertRecord(value, label);
	assertKnownKeys(record, ["mode", "servers", "disabled", "disabledTools", "knownTools"], label);
	const mode = validateSelectionMode(record.mode, `${label}.mode`);
	const servers = record.servers === undefined ? [] : normalizeStringList(record.servers, `${label}.servers`, { max: 200 });
	const disabled = record.disabled === undefined ? [] : normalizeStringList(record.disabled, `${label}.disabled`, { max: 200 });
	assertModeListConsistent(mode, servers, label);
	assertNoConflict(servers, disabled, label, "server");
	return {
		mode,
		servers,
		disabled,
		disabledTools: validateToolMap(record.disabledTools ?? {}, `${label}.disabledTools`),
		...(record.knownTools !== undefined ? { knownTools: validateToolMap(record.knownTools, `${label}.knownTools`) } : {}),
	};
}

/** 校验完整的插件工具组选择（快照、方案用）：所有字段必填且一致。 */
export function validatePluginToolsSelection(value: unknown, label: string): PluginToolsSelection {
	const record = assertRecord(value, label);
	assertKnownKeys(record, ["mode", "groups", "disabled", "disabledTools"], label);
	const mode = validateSelectionMode(record.mode, `${label}.mode`);
	const groups = record.groups === undefined ? [] : normalizeGroupList(record.groups, `${label}.groups`);
	const disabled = record.disabled === undefined ? [] : normalizeStringList(record.disabled, `${label}.disabled`, { max: 200 });
	assertModeListConsistent(mode, groups, label);
	assertNoConflict(groups, disabled, label, "工具组");
	return {
		mode,
		groups,
		disabled,
		disabledTools: validateToolMap(record.disabledTools ?? {}, `${label}.disabledTools`),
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
export function validateAgentsMdOverride(value: unknown, label: string): { disabled: string[] } {
	const record = assertRecord(value, label);
	assertKnownKeys(record, ["disabled"], label);
	return {
		disabled: record.disabled === undefined
			? []
			: normalizeStringList(record.disabled, `${label}.disabled`, { max: 200 }),
	};
}

/** 校验 `server → 工具名[]` 映射（disabledTools 与 knownTools 规则相同）。 */
export function validateToolMap(value: unknown, label: string): Record<string, string[]> {
	const source = assertRecord(value, label);
	const servers = Object.keys(source);
	if (servers.length > 200) throw badRequest(`${label} 最多 200 个 server`);
	const result: Record<string, string[]> = {};
	for (const server of servers) {
		assertToken(server, `${label} 的 server 名`);
		result[server] = normalizeStringList(source[server], `${label}.${server}`);
	}
	return result;
}

/** 校验逐字段覆盖对象。 */
export function validateOverrides(value: unknown): Overrides {
	if (value === undefined || value === null) return {};
	const record = assertRecord(value, "overrides");
	// `promptId` 是旧版的人设档案覆盖字段：人设档案已改为层顶层 promptId，
	// 旧客户端或旧层仍可能携带，读取时忽略（启动迁移会把旧值下放到层）。
	assertKnownKeys(record, ["promptId", "promptAppend", "skills", "mcp", "projectMcp", "pluginTools", "agentsMd"], "overrides");
	const result: Overrides = {};
	if (record.promptAppend !== undefined) {
		result.promptAppend = record.promptAppend === null
			? null
			: assertText(record.promptAppend, "overrides.promptAppend", { max: LIMITS.promptAppend });
	}
	if (record.skills !== undefined) result.skills = validateSkillOverride(record.skills, "overrides.skills");
	if (record.mcp !== undefined) result.mcp = validateMcpOverride(record.mcp, "overrides.mcp");
	if (record.projectMcp !== undefined) {
		result.projectMcp = validateProjectMcpLayerState(record.projectMcp, "overrides.projectMcp");
	}
	if (record.pluginTools !== undefined) result.pluginTools = validatePluginToolsOverride(record.pluginTools, "overrides.pluginTools");
	if (record.agentsMd !== undefined) result.agentsMd = validateAgentsMdOverride(record.agentsMd, "overrides.agentsMd");
	return result;
}

/** 校验项目 MCP 的 server 名列表：去重，最多 50 个。 */
function validateProjectMcpServers(value: unknown, label: string): string[] {
	if (!Array.isArray(value)) throw badRequest(`${label} 必须是字符串数组`);
	if (value.length > SKILL_SETTINGS_LIMITS.projectMcpServers) {
		throw badRequest(`${label} 最多 ${String(SKILL_SETTINGS_LIMITS.projectMcpServers)} 项`);
	}
	const servers: string[] = [];
	const seen = new Set<string>();
	for (const server of value) {
		if (typeof server !== "string" || !PROJECT_MCP_SERVER_NAME.test(server)) {
			throw badRequest(`${label} 含非法 server 名：${String(server)}`);
		}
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
export function validateProjectMcpLayerState(value: unknown, label: string): ProjectMcpLayerState {
	const record = assertRecord(value, label);
	assertKnownKeys(record, ["root", "fileHash", "started", "connected"], label);
	const root = assertText(record.root, `${label}.root`, { max: 4096, min: 1 });
	if (!isAbsolute(root)) throw badRequest(`${label}.root 必须是绝对路径：${root}`);
	const fileHash = assertText(record.fileHash, `${label}.fileHash`, { max: 64, min: 64 });
	if (!SHA256.test(fileHash)) throw badRequest(`${label}.fileHash 必须是 sha256 小写十六进制`);
	return {
		root,
		fileHash,
		started: validateProjectMcpServers(record.started ?? [], `${label}.started`),
		connected: validateProjectMcpServers(record.connected ?? [], `${label}.connected`),
	};
}

/**
 * 校验 layer.set 入参。
 *
 * @param options.allowSession - 是否允许写入会话层。用户手工写入（HTTP `layer.set`）
 *   一律禁止；会话层只能由运行时在接管时建档，运行时内部写入传 `true`。
 */
export function validateLayerSetInput(value: unknown, options?: { allowSession?: boolean }): ScopeLayerInput {
	const record = assertRecord(value, "layer");
	// 快照与冻结标记只允许运行时内部写入：它们是派生数据，不接受外部构造，
	// 因此不放进用户侧的白名单，只在 allowSession 内部写入时放行。
	const internal = options?.allowSession === true;
	assertKnownKeys(
		record,
		internal
			? ["scope", "key", "planId", "promptId", "overrides", "cwd", "snapshot", "derived", "frozenAt"]
			: ["scope", "key", "planId", "promptId", "overrides", "cwd"],
		"layer",
	);
	const scope = validateScope(record.scope);
	// 会话层只能由运行时在接管时建档，用户无法手工创建（见需求书 FR-15）。
	if (scope === "session" && !internal) {
		throw badRequest("会话层由插件在接管会话时自动创建，请在对应会话的能力面板中配置");
	}
	const normalized = normalizeLayerKey(scope, record.key, record.cwd);
	const cwd = normalized.cwd
		?? (record.cwd === undefined || record.cwd === null || record.cwd === ""
			? undefined
			: assertText(record.cwd, "cwd", { max: 4096, min: 1 }));
	if (record.planId === undefined) throw badRequest("layer.planId 必须显式提供（可为 null）");
	const planId = record.planId === null ? null : assertSlug(record.planId, "layer.planId");
	// 人设档案与能力方案一样直接绑定在层上；未提供按 null（不指定、跟随更宽层）处理。
	const promptId = record.promptId === undefined || record.promptId === null
		? null
		: assertSlug(record.promptId, "layer.promptId");
	// 快照与冻结只属于会话层，其他作用域携带一律忽略，避免把派生数据写进全局/工作区层。
	const sessionOnly = scope === "session";
	const snapshot = internal && sessionOnly && record.snapshot !== undefined
		? validateLayerSnapshot(record.snapshot)
		: undefined;
	const frozenAt = internal && sessionOnly && record.frozenAt !== undefined
		? assertText(record.frozenAt, "layer.frozenAt", { max: 64, min: 1 })
		: undefined;
	const derived = internal && sessionOnly && record.derived !== undefined
		? assertBoolean(record.derived, "layer.derived")
		: undefined;
	const overrides = validateOverrides(record.overrides);
	// 临时追加文本是会话级内容：工作区/全局层写它没有语义，还会把「该层对方案的选择
	// 覆盖」和会话临时要求混在一起。写入直接拒绝，读取由合并层忽略（见 runtime/merge）。
	if (scope !== "session" && overrides.promptAppend !== undefined) {
		throw badRequest("临时追加文本只属于会话层，工作区/全局层不支持 promptAppend");
	}
	return {
		scope,
		key: normalized.key,
		planId,
		promptId,
		...(cwd !== undefined ? { cwd } : {}),
		overrides,
		...(snapshot !== undefined ? { snapshot } : {}),
		...(frozenAt !== undefined ? { frozenAt } : {}),
		...(derived !== undefined ? { derived } : {}),
	};
}

/**
 * 校验会话层快照。
 *
 * 快照由运行时从合并结果生成，不来自 HTTP 入参，因此这里只做形态校验，
 * 供读取磁盘文件时防守损坏数据。
 */
export function validateLayerSnapshot(value: unknown): LayerSnapshot {
	const record = assertRecord(value, "snapshot");
	assertKnownKeys(record, ["promptId", "promptAppend", "skills", "mcp", "pluginTools", "agentsMd"], "snapshot");
	const skills = normalizeSkillSelection(validateSkillOverride(record.skills ?? {}, "snapshot.skills"));
	const mcp = validateMcpSelection(record.mcp ?? {}, "snapshot.mcp");
	const pluginTools = validatePluginToolsSelection(record.pluginTools ?? {}, "snapshot.pluginTools");
	const agentsMd = record.agentsMd === undefined ? {} : assertRecord(record.agentsMd, "snapshot.agentsMd");
	return {
		promptId: record.promptId === null ? null : assertSlug(record.promptId, "snapshot.promptId"),
		promptAppend: record.promptAppend === undefined || record.promptAppend === null
			? ""
			: assertText(record.promptAppend, "snapshot.promptAppend", { max: LIMITS.promptAppend }),
		// 快照是完整配置：未提供的子字段按「全启用」补齐，不留 undefined。
		skills,
		mcp,
		pluginTools,
		agentsMd: {
			disabled: agentsMd.disabled === undefined
				? []
				: normalizeStringList(agentsMd.disabled, "snapshot.agentsMd.disabled"),
		},
	};
}

/** 校验新建人设档案的入参。新客户端传 placement；旧客户端传 body/mode。 */
export function validatePromptInput(value: unknown): PromptInput {
	const record = assertRecord(value, "prompt");
	assertKnownKeys(record, ["name", "description", "body", "mode", "placement", "tags"], "prompt");
	const name = assertName(record.name, "prompt.name");
	let placement: PromptPlacement;
	if (record.placement !== undefined) {
		placement = validatePlacement(record.placement);
	}
	else {
		// 旧客户端：body 必填，按 mode 派生三段配置。
		const body = assertText(record.body, "prompt.body", { max: LIMITS.body });
		placement = placementFromLegacyMode(record.mode === undefined ? undefined : assertPromptMode(record.mode), body);
	}
	const result: PromptInput = { name, placement, body: placement.profile.body };
	if (record.description !== undefined) {
		result.description = assertText(record.description, "prompt.description", { max: LIMITS.description });
	}
	if (record.mode !== undefined) result.mode = assertPromptMode(record.mode);
	if (record.tags !== undefined) {
		result.tags = normalizeStringList(record.tags, "prompt.tags", { max: LIMITS.tags, itemMax: LIMITS.tag });
	}
	return result;
}

/** 校验提示词更新补丁；空补丁拒绝。 */
export function validatePromptPatch(value: unknown): PromptPatch {
	const record = assertRecord(value, "patch");
	assertKnownKeys(record, ["name", "description", "body", "mode", "placement", "tags"], "patch");
	if (Object.keys(record).length === 0) throw badRequest("patch 不能为空");
	const result: PromptPatch = {};
	if (record.name !== undefined) result.name = assertName(record.name, "patch.name");
	if (record.description !== undefined) {
		result.description = assertText(record.description, "patch.description", { max: LIMITS.description });
	}
	if (record.placement !== undefined) {
		result.placement = validatePlacement(record.placement);
	}
	if (record.body !== undefined) result.body = assertText(record.body, "patch.body", { max: LIMITS.body });
	if (record.mode !== undefined) result.mode = assertPromptMode(record.mode);
	if (record.tags !== undefined) {
		result.tags = normalizeStringList(record.tags, "patch.tags", { max: LIMITS.tags, itemMax: LIMITS.tag });
	}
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
	projectMcpServers: 50,
} as const;

/** 项目 MCP 的 server 名与 mcp-client 的命名空间一致。 */
const PROJECT_MCP_SERVER_NAME = /^[A-Za-z0-9_-]{1,32}$/;

/** 文件内容 sha256。 */
const SHA256 = /^[0-9a-f]{64}$/;

/** 路径列表的校验规则。 */
interface PathListRule {
	/** 字段名，用于错误信息。 */
	label: string;
	/** 要求存在的是目录还是文件。 */
	kind: "directory" | "file";
}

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
function validatePathList(value: unknown, rule: PathListRule): string[] {
	if (value === undefined) return [];
	if (!Array.isArray(value)) throw badRequest(`${rule.label} 必须是字符串数组`);
	if (value.length > SKILL_SETTINGS_LIMITS.roots) {
		throw badRequest(`${rule.label} 最多 ${String(SKILL_SETTINGS_LIMITS.roots)} 项`);
	}
	const noun = rule.kind === "directory" ? "目录" : "文件";
	const paths: string[] = [];
	const seen = new Set<string>();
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
		}
		catch {
			throw badRequest(`${rule.label} 不可访问：${resolved}`);
		}
		const ok = rule.kind === "directory" ? stat.isDirectory() : stat.isFile();
		if (!ok) throw badRequest(`${rule.label} 必须是${noun}：${resolved}`);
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
export function validateSkillSettingsInput(value: unknown): Partial<SkillSettingsInput> {
	const record = assertRecord(value, "技能来源设置");
	// `openaiSkills` 是已废弃字段：旧客户端仍可能传，接受但忽略，不参与生效计算。
	assertKnownKeys(
		record,
		[
			"openaiSkills",
			"skillRoots",
			"agentsRoots",
			"disabledSkillSources",
			"disabledInstructionSources",
			"disabledPluginToolSources",
			"projectMcp",
			"skillMarkets",
		],
		"技能来源设置",
	);
	if (record.openaiSkills !== undefined && typeof record.openaiSkills !== "boolean") {
		throw badRequest("openaiSkills 必须是布尔值");
	}

	// 三个字段都按「提供才更新」处理：技能来源与指令来源是两个页签，
	// 任一页签保存都不应清空另一页签的配置。
	const result: Partial<SkillSettingsInput> = {};
	if (record.skillRoots !== undefined) {
		result.skillRoots = validatePathList(record.skillRoots, { label: "skillRoots", kind: "directory" });
	}
	if (record.agentsRoots !== undefined) {
		result.agentsRoots = validatePathList(record.agentsRoots, { label: "agentsRoots", kind: "directory" });
	}

	if (record.disabledSkillSources !== undefined) {
		const rawSources = record.disabledSkillSources;
		if (!Array.isArray(rawSources)) throw badRequest("disabledSkillSources 必须是字符串数组");
		if (rawSources.length > SKILL_SETTINGS_LIMITS.sources) throw badRequest(`disabledSkillSources 最多 ${String(SKILL_SETTINGS_LIMITS.sources)} 项`);
		const sources: string[] = [];
		const seenSources = new Set<string>();
		for (const item of rawSources) {
			if (typeof item !== "string" || !SKILL_SOURCE_LABEL.test(item)) {
				throw badRequest(`disabledSkillSources 含非法来源标签：${String(item)}`);
			}
			if (seenSources.has(item)) continue;
			seenSources.add(item);
			sources.push(item);
		}
		result.disabledSkillSources = sources;
	}

	// 指令来源与技能来源共用同一套标签规则（`user-dsh`、`session-nested` 等都符合）。
	if (record.disabledInstructionSources !== undefined) {
		const rawSources = record.disabledInstructionSources;
		if (!Array.isArray(rawSources)) throw badRequest("disabledInstructionSources 必须是字符串数组");
		if (rawSources.length > SKILL_SETTINGS_LIMITS.sources) {
			throw badRequest(`disabledInstructionSources 最多 ${String(SKILL_SETTINGS_LIMITS.sources)} 项`);
		}
		const sources: string[] = [];
		const seenSources = new Set<string>();
		for (const item of rawSources) {
			if (typeof item !== "string" || !SKILL_SOURCE_LABEL.test(item)) {
				throw badRequest(`disabledInstructionSources 含非法来源标签：${String(item)}`);
			}
			if (seenSources.has(item)) continue;
			seenSources.add(item);
			sources.push(item);
		}
		result.disabledInstructionSources = sources;
	}

	if (record.disabledPluginToolSources !== undefined) {
		const rawSources = record.disabledPluginToolSources;
		if (!Array.isArray(rawSources)) throw badRequest("disabledPluginToolSources 必须是字符串数组");
		if (rawSources.length > SKILL_SETTINGS_LIMITS.toolSources) {
			throw badRequest(`disabledPluginToolSources 最多 ${String(SKILL_SETTINGS_LIMITS.toolSources)} 项`);
		}
		const sources: string[] = [];
		const seenSources = new Set<string>();
		for (const item of rawSources) {
			if (typeof item !== "string" || !TOOL_SOURCE_PATTERN.test(item) || item.startsWith("mcp__")) {
				throw badRequest(`disabledPluginToolSources 含非法工具组：${String(item)}`);
			}
			if (seenSources.has(item)) continue;
			seenSources.add(item);
			sources.push(item);
		}
		result.disabledPluginToolSources = sources;
	}
	if (record.projectMcp !== undefined) result.projectMcp = validateProjectMcpSettings(record.projectMcp);
	if (record.skillMarkets !== undefined) {
		try {
			result.skillMarkets = normalizeSkillMarketSources(record.skillMarkets);
		}
		catch (error) {
			if (error instanceof SkillMarketSourceError) throw badRequest(error.message);
			throw error;
		}
	}
	return result;
}

/**
 * 校验项目 MCP 设置（部分更新）。
 *
 * 自动连接记录里的 `root` 只要求绝对路径，不要求目录仍存在：项目可能被删除或移动，
 * 记录本身不应因此让整份设置保存失败。
 */
export function validateProjectMcpSettings(value: unknown): Partial<ProjectMcpSettings> {
	const record = assertRecord(value, "projectMcp");
	assertKnownKeys(record, ["enabled"], "projectMcp");
	const result: Partial<ProjectMcpSettings> = {};
	if (record.enabled !== undefined) result.enabled = assertBoolean(record.enabled, "projectMcp.enabled");
	return result;
}

/** 校验能力方案保存入参。 */
export function validatePlanInput(value: unknown): PlanInput {
	const record = assertRecord(value, "plan");
	assertKnownKeys(record, ["id", "name", "description", "tags", "promptId", "skills", "mcp", "pluginTools"], "plan");
	const result: PlanInput = { name: assertName(record.name, "plan.name") };
	if (record.id !== undefined) result.id = assertSlug(record.id, "plan.id");
	if (record.description !== undefined) {
		result.description = assertText(record.description, "plan.description", { max: LIMITS.description });
	}
	if (record.tags !== undefined) {
		result.tags = normalizeStringList(record.tags, "plan.tags", { max: LIMITS.tags, itemMax: LIMITS.tag });
	}
	if (record.promptId !== undefined) {
		result.promptId = record.promptId === null ? null : assertSlug(record.promptId, "plan.promptId");
	}
	if (record.skills !== undefined) result.skills = validateSkillOverride(record.skills, "plan.skills");
	if (record.mcp !== undefined) result.mcp = validateMcpSelection(record.mcp, "plan.mcp");
	if (record.pluginTools !== undefined) result.pluginTools = validatePluginToolsSelection(record.pluginTools, "plan.pluginTools");
	return result;
}

/** 解析并校验回收站引用，返回结构化信息。 */
export function parseTrashRef(value: unknown): { ref: string; kind: TrashKind; id: string; stamp: number } {
	const ref = assertText(value, "ref", { max: LIMITS.trashRef, min: 1 });
	const match = TRASH_REF_PATTERN.exec(ref);
	if (match === null) throw badRequest(`非法的回收站引用：${ref}`);
	const [, kind, id, stamp] = match;
	assertSlug(id, "ref.id");
	return { ref, kind: kind as TrashKind, id, stamp: Number(stamp) };
}

/**
 * 拼接并校验路径：结果必须仍位于 `rootDir` 内，防路径穿越。
 *
 * @param rootDir - 根目录（绝对路径）。
 * @param segments - 相对片段。
 */
export function resolveWithin(rootDir: string, ...segments: string[]): string {
	const root = resolve(rootDir);
	const target = resolve(root, ...segments);
	if (target !== root && !target.startsWith(`${root}${sep}`)) {
		throw badRequest(`路径越界：${segments.join("/")}`);
	}
	return target;
}
