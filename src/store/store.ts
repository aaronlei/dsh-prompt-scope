/**
 * 存储层：提示词/能力方案 CRUD、三层作用域、回收站、备份与原子写。
 *
 * 所有写入都走 `storage.atomicWriteJson`（tmp+rename），
 * 写前把旧文件快照到 `dataDir/backups/<path-hash>/<ts>.json`，最多保留 `config.maxBackups` 份。
 * 删除是软删除：对象整体移入 `dataDir/trash/`，通过 `trashRestore` 恢复。
 *
 * @module dsh-prompt-scope/store
 */
import { existsSync, readdirSync, renameSync, rmdirSync, rmSync, unlinkSync } from "node:fs";
import { resolve } from "node:path";
import type { Config } from "../config.ts";
import { placementFromLegacyMode } from "../placement.ts";
import { isPlainObject, nowIso } from "../shared.ts";
import { atomicWriteJson, ensureDataDir, listJsonFiles, readJson } from "../storage.ts";
import { isStoredSkillMarketSource } from "../skill-market-source.ts";
import { cloneToolMap } from "./merge.ts";
import type {
	Plan,
	PlanInput,
	ProjectMcpSettings,
	PromptInput,
	PromptPatch,
	PromptProfile,
	Scope,
	ScopeLayer,
	ScopeLayerInput,
	SkillSettings,
	TrashEntry,
	TrashKind,
	TrashRestoreResult,
} from "./types.ts";
import {
	LIMITS,
	assertSlug,
	badRequest,
	normalizeLayerKey,
	normalizeSkillSelection,
	parseTrashRef,
	resolveWithin,
	StoreError,
	validateLayerSetInput,
	validateLayerSnapshot,
	validatePlanInput,
	validatePromptInput,
	validatePromptPatch,
	validateScope,
	validateSkillSettingsInput,
} from "./validate.ts";

/** 0.2.2 之前的历史数据目录名（仅迁移使用）。 */
const LEGACY_PRESETS_DIR = "presets";

/** 子目录名。 */
const DIRS = {
	prompts: "prompts",
	plans: "plans",
	layers: "layers",
	trash: "trash",
	backups: "backups",
	sessions: "sessions",
} as const;

/** 层在列表中的排序权重。 */
const SCOPE_ORDER: Record<Scope, number> = { global: 1, workspace: 2, session: 3 };

/** 把任意文本压成合法 slug；无法产出时返回空串。 */
function slugify(value: string, max = LIMITS.id): string {
	const slug = value
		.normalize("NFKD")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, max)
		.replace(/-+$/g, "");
	return /^[a-z0-9]/.test(slug) ? slug : "";
}

/** 复制项的展示名：截断后追加 ` (copy)`。 */
function withCopySuffix(name: string, max = LIMITS.name): string {
	const suffix = " (copy)";
	return `${name.slice(0, max - suffix.length).trimEnd()}${suffix}`;
}

function isStringArray(value: unknown): value is string[] {
	return Array.isArray(value) && value.every((item) => typeof item === "string");
}

/** 校验 `server → 工具名[]` 映射（disabledTools/knownTools 共用）。 */
function isToolMap(value: unknown): value is Record<string, string[]> {
	return isPlainObject(value) && Object.values(value).every((tools) => isStringArray(tools));
}

/** 磁盘上可接受的 mode：缺省、四态枚举 + 旧值 `replace`（迁移前）。 */
function isStoredPromptMode(value: unknown): boolean {
	return value === undefined || value === "append" || value === "replace"
		|| value === "replace-prefix" || value === "replace-suffix" || value === "replace-both";
}

/** placement 的基本结构校验（完整字段校验由 validatePlacement 负责）。 */
function isPlacementShape(value: unknown): boolean {
	if (!isPlainObject(value)) return false;
	const prefix = value.prefix;
	const suffix = value.suffix;
	const profile = value.profile;
	const actionOk = (a: unknown): boolean => a === "keep" || a === "remove" || a === "custom";
	return isPlainObject(prefix) && actionOk(prefix.action) && typeof prefix.body === "string"
		&& isPlainObject(suffix) && actionOk(suffix.action) && typeof suffix.body === "string"
		&& isPlainObject(profile) && typeof profile.enabled === "boolean" && typeof profile.body === "string";
}

function isPromptProfile(value: unknown): value is PromptProfile {
	if (!isPlainObject(value)) return false;
	return typeof value.id === "string"
		&& typeof value.name === "string"
		&& typeof value.description === "string"
		&& typeof value.body === "string"
		&& isStoredPromptMode(value.mode)
		&& (value.placement === undefined || isPlacementShape(value.placement))
		&& isStringArray(value.tags)
		&& typeof value.createdAt === "string"
		&& typeof value.updatedAt === "string"
		&& (value.deletedAt === undefined || typeof value.deletedAt === "string");
}

function isPlan(value: unknown): value is Plan {
	if (!isPlainObject(value)) return false;
	const skills = value.skills;
	const mcp = value.mcp;
	const pluginTools = value.pluginTools;
	return typeof value.id === "string"
		&& typeof value.name === "string"
		&& typeof value.description === "string"
		&& (value.promptId === null || typeof value.promptId === "string")
		// `tags` 是后加字段：旧方案文件没有，缺失合法；读取方按空列表处理。
		&& (value.tags === undefined || isStringArray(value.tags))
		&& typeof value.createdAt === "string"
		&& typeof value.updatedAt === "string"
		&& (value.deletedAt === undefined || typeof value.deletedAt === "string")
		// `skills.mode` 是后加字段：旧方案文件没有，缺失合法（读取时按名单推断模式）。
		&& isPlainObject(skills) && (skills.mode === undefined || skills.mode === "all" || skills.mode === "only")
		&& isStringArray(skills.enabled) && isStringArray(skills.disabled)
		&& isPlainObject(mcp) && (mcp.mode === "all" || mcp.mode === "only")
		&& isStringArray(mcp.servers) && isStringArray(mcp.disabled) && isToolMap(mcp.disabledTools)
		&& (mcp.knownTools === undefined || isToolMap(mcp.knownTools))
		&& isPlainObject(pluginTools) && (pluginTools.mode === "all" || pluginTools.mode === "only")
		&& isStringArray(pluginTools.groups) && isStringArray(pluginTools.disabled)
		&& isToolMap(pluginTools.disabledTools);
}

function isScopeLayer(value: unknown): value is ScopeLayer {
	if (!isPlainObject(value)) return false;
	if (!(value.scope === "global" || value.scope === "workspace" || value.scope === "session")) return false;
	if (typeof value.key !== "string") return false;
	if (!(value.planId === null || typeof value.planId === "string")) return false;
	// promptId 是后加字段：旧层文件没有，由启动迁移补齐；存在时必须是 slug 或 null。
	if (!(value.promptId === undefined || value.promptId === null || typeof value.promptId === "string")) return false;
	if (!(value.cwd === undefined || typeof value.cwd === "string")) return false;
	if (!isPlainObject(value.overrides)) return false;
	if (typeof value.updatedAt !== "string") return false;
	// 会话层快照字段：旧文件没有，缺失合法；存在时必须是正确形态。
	if (value.derived !== undefined && typeof value.derived !== "boolean") return false;
	if (value.frozenAt !== undefined && typeof value.frozenAt !== "string") return false;
	if (value.snapshot !== undefined) {
		if (value.scope !== "session") return false;
		try {
			validateLayerSnapshot(value.snapshot);
		}
		catch {
			return false;
		}
	}
	return true;
}

function isSkillSettings(value: unknown): value is SkillSettings {
	if (!isPlainObject(value)) return false;
	// `openaiSkills` 已废弃；旧文件里可能还有，存在时只做类型宽松校验。
	if (value.openaiSkills !== undefined && typeof value.openaiSkills !== "boolean") return false;
	// `agentsRoots` 是后加字段：旧文件缺失视为空列表，不是损坏。
	if (value.agentsRoots !== undefined && !isStringArray(value.agentsRoots)) return false;
	// `disabledPluginToolSources` 同上：旧文件没有该字段时按空列表处理。
	if (value.disabledPluginToolSources !== undefined && !isStringArray(value.disabledPluginToolSources)) return false;
	// `disabledInstructionSources` 同样是后加字段：缺失合法，存在时必须是字符串数组。
	if (value.disabledInstructionSources !== undefined && !isStringArray(value.disabledInstructionSources)) return false;
	// `projectMcp` 是后加字段：旧文件缺失合法；存在时只做宽松形态校验。
	if (value.projectMcp !== undefined) {
		if (!isPlainObject(value.projectMcp)) return false;
		if (value.projectMcp.enabled !== undefined && typeof value.projectMcp.enabled !== "boolean") return false;
	}
	// `skillMarkets` 是后加字段：旧文件缺失合法；存在时逐项校验基本形态。
	if (value.skillMarkets !== undefined) {
		if (!Array.isArray(value.skillMarkets) || !value.skillMarkets.every(isStoredSkillMarketSource)) return false;
	}
	return isStringArray(value.skillRoots)
		&& isStringArray(value.disabledSkillSources)
		&& typeof value.updatedAt === "string";
}

/** 列表排序：最近更新在前，同时间按 id。 */
function sortByUpdatedDesc<T extends { id: string; updatedAt: string }>(items: T[]): T[] {
	return items.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || left.id.localeCompare(right.id));
}

/** 归一化方案：旧数据没有 `skills.mode`，读取时补成显式模式，不写回磁盘。 */
function normalizePlan(plan: Plan): Plan {
	return { ...plan, skills: normalizeSkillSelection(plan.skills) };
}

/** 从层文件名解析作用域；非法名返回 undefined。 */
function layerScopeOf(filename: string): Scope | undefined {
	for (const scope of ["global", "workspace", "session"] as const) {
		if (filename.startsWith(`${scope}-`)) return scope;
	}
	return undefined;
}

/** 归一化真实 MCP 选择：`all` 模式清空名单；未提供 mode 视为 `all`。 */
function toMcpSelection(input: Partial<Plan["mcp"]> | undefined): Plan["mcp"] {
	const mode = input?.mode ?? "all";
	const mcp: Plan["mcp"] = {
		mode,
		servers: mode === "all" ? [] : [...(input?.servers ?? [])],
		disabled: [...(input?.disabled ?? [])],
		disabledTools: cloneToolMap(input?.disabledTools),
	};
	if (input?.knownTools !== undefined) mcp.knownTools = cloneToolMap(input.knownTools);
	return mcp;
}

/** 归一化插件工具组选择：`all` 模式清空名单；未提供 mode 视为 `all`。 */
function toPluginToolsSelection(input: Partial<Plan["pluginTools"]> | undefined): Plan["pluginTools"] {
	const mode = input?.mode ?? "all";
	return {
		mode,
		groups: mode === "all" ? [] : [...(input?.groups ?? [])],
		disabled: [...(input?.disabled ?? [])],
		disabledTools: cloneToolMap(input?.disabledTools),
	};
}

/** 深拷贝真实 MCP 选择。 */
function cloneMcpSelection(source: Plan["mcp"]): Plan["mcp"] {
	return {
		mode: source.mode,
		servers: [...source.servers],
		disabled: [...source.disabled],
		disabledTools: cloneToolMap(source.disabledTools),
		...(source.knownTools !== undefined ? { knownTools: cloneToolMap(source.knownTools) } : {}),
	};
}

/** 深拷贝插件工具组选择。 */
function clonePluginToolsSelection(source: Plan["pluginTools"]): Plan["pluginTools"] {
	return {
		mode: source.mode,
		groups: [...source.groups],
		disabled: [...source.disabled],
		disabledTools: cloneToolMap(source.disabledTools),
	};
}

/** 提示词/能力方案存储。实例无可变缓存，文件是唯一权威状态。 */
export class PromptScopeStore {
	/** 数据目录的绝对路径（只读）。 */
	readonly dataDir: string;
	private readonly config: Config;

	constructor(dataDir: string, config: Config) {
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
	private migrateLegacyLayout(): void {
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
				}
				catch {
					this.warnCorrupt(source);
				}
			}
			try {
				rmdirSync(legacyDir);
			}
			catch {
				/* 仍有冲突或非 JSON 文件，保留原目录。 */
			}
		}

		for (const file of listJsonFiles(this.dirOf(DIRS.layers))) {
			const raw = readJson<unknown>(file, undefined);
			if (!isPlainObject(raw) || !("presetId" in raw)) continue;
			const next: Record<string, unknown> = { ...raw };
			if (!("planId" in next)) next.planId = next.presetId;
			delete next.presetId;
			try {
				atomicWriteJson(file, next, this.config.maxBackups, { backupRoot: this.dirOf(DIRS.backups) });
			}
			catch {
				this.warnCorrupt(file);
			}
		}

		const trashDir = this.dirOf(DIRS.trash);
		for (const entry of readdirSync(trashDir, { withFileTypes: true })) {
			if (!entry.isFile() || !entry.name.startsWith("preset-") || !entry.name.endsWith(".json")) continue;
			const source = resolveWithin(trashDir, entry.name);
			const target = resolveWithin(trashDir, `plan-${entry.name.slice("preset-".length)}`);
			if (existsSync(target)) continue;
			try {
				renameSync(source, target);
			}
			catch {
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
	private migratePromptModes(): void {
		for (const directory of [DIRS.prompts, DIRS.trash]) {
			for (const file of listJsonFiles(this.dirOf(directory))) {
				const raw = readJson<unknown>(file, undefined);
				if (!isPlainObject(raw)) continue;
				const validModes = ["append", "replace-prefix", "replace-suffix", "replace-both"] as const;
				const mode = raw.mode === "replace" ? "replace-both"
					: (typeof raw.mode === "string" && (validModes as readonly string[]).includes(raw.mode)
						? raw.mode : "append");
				const needsMode = raw.mode === undefined || raw.mode === "replace";
				const needsPlacement = raw.placement === undefined && typeof raw.body === "string";
				if (!needsMode && !needsPlacement) continue;
				const next: Record<string, unknown> = { ...raw, mode };
				if (needsPlacement) {
					next.placement = placementFromLegacyMode(
						mode === "append" || mode === "replace-prefix" || mode === "replace-suffix" || mode === "replace-both"
							? mode : undefined,
						raw.body as string,
					);
				}
				try {
					atomicWriteJson(file, next, this.config.maxBackups, {
						backupRoot: this.dirOf(DIRS.backups),
					});
				}
				catch {
					this.warnCorrupt(file);
				}
			}
		}
	}

	// ---------------------------------------------------------------- 提示词

	/**
	 * 列出人设档案。
	 *
	 * @param includeDeleted - 为 true 时把回收站中的提示词也并入结果（带 deletedAt）。
	 */
	listPrompts(includeDeleted = false): PromptProfile[] {
		const items = this.readRecords(DIRS.prompts, isPromptProfile).filter((item) => includeDeleted || item.deletedAt === undefined);
		if (includeDeleted) {
			const active = new Set(items.map((item) => item.id));
			for (const entry of this.readTrashEntries()) {
				if (entry.kind !== "prompt" || active.has(entry.id)) continue;
				items.push(entry.item as PromptProfile);
			}
		}
		return sortByUpdatedDesc(items);
	}

	/** 按 ID 读取人设档案；不存在（或已在回收站）抛 not-found。 */
	getPrompt(id: string): PromptProfile {
		const item = this.getRecord(DIRS.prompts, assertSlug(id, "id"), isPromptProfile, "提示词");
		if (item.deletedAt !== undefined) throw new StoreError("not-found", `提示词已在回收站：${id}`);
		return item;
	}

	/** 新建人设档案；ID 由名称生成并保证唯一。 */
	createPrompt(input: PromptInput): PromptProfile {
		this.assertWritable();
		const clean = validatePromptInput(input);
		const id = this.allocateId(DIRS.prompts, clean.name, "prompt");
		const timestamp = nowIso();
		const item: PromptProfile = {
			id,
			name: clean.name,
			description: clean.description ?? "",
			placement: clean.placement,
			body: clean.placement.profile.body,
			mode: clean.mode ?? "append",
			tags: clean.tags !== undefined ? [...clean.tags] : [],
			createdAt: timestamp,
			updatedAt: timestamp,
		};
		this.writeJson(this.recordFile(DIRS.prompts, id), item);
		return item;
	}

	/** 部分更新人设档案；未提供的字段保持不变。 */
	updatePrompt(id: string, patch: PromptPatch): PromptProfile {
		this.assertWritable();
		const current = this.getPrompt(id);
		const clean = validatePromptPatch(patch);
		let placement = clean.placement ?? current.placement;
		// 旧客户端只传 body：同步到 profile 段，保持 body 与 placement 一致。
		if (clean.placement === undefined && clean.body !== undefined) {
			placement = { ...placement, profile: { ...placement.profile, body: clean.body } };
		}
		const item: PromptProfile = {
			id: current.id,
			name: clean.name ?? current.name,
			description: clean.description ?? current.description,
			placement,
			body: placement.profile.body,
			mode: clean.mode ?? "append",
			tags: clean.tags !== undefined ? [...clean.tags] : [...current.tags],
			createdAt: current.createdAt,
			updatedAt: nowIso(),
		};
		this.writeJson(this.recordFile(DIRS.prompts, current.id), item);
		return item;
	}

	/** 复制人设档案（名称追加 ` (copy)`，ID 重新分配）。 */
	duplicatePrompt(id: string): PromptProfile {
		this.assertWritable();
		const source = this.getPrompt(id);
		const timestamp = nowIso();
		const item: PromptProfile = {
			id: this.allocateId(DIRS.prompts, `${source.id}-copy`, "prompt"),
			name: withCopySuffix(source.name),
			description: source.description,
			placement: {
				prefix: { ...source.placement.prefix },
				profile: { ...source.placement.profile },
				suffix: { ...source.placement.suffix },
			},
			body: source.placement.profile.body,
			mode: source.mode,
			tags: [...source.tags],
			createdAt: timestamp,
			updatedAt: timestamp,
		};
		this.writeJson(this.recordFile(DIRS.prompts, item.id), item);
		return item;
	}

	/** 软删除提示词：移入回收站，返回带 deletedAt 的快照。 */
	deletePrompt(id: string): PromptProfile {
		this.assertWritable();
		const item = this.getPrompt(id);
		return this.moveToTrash("prompt", this.recordFile(DIRS.prompts, item.id), item);
	}

	// ---------------------------------------------------------------- 能力方案

	/** 列出能力方案（不含回收站）。 */
	listPlans(): Plan[] {
		return sortByUpdatedDesc(
			this.readRecords(DIRS.plans, isPlan)
				.map(normalizePlan)
				.filter((item) => item.deletedAt === undefined),
		);
	}

	/** 按 ID 读取能力方案；不存在抛 not-found。 */
	getPlan(id: string): Plan {
		const item = this.getRecord(DIRS.plans, assertSlug(id, "id"), isPlan, "能力方案");
		if (item.deletedAt !== undefined) throw new StoreError("not-found", `能力方案已在回收站：${id}`);
		return normalizePlan(item);
	}

	/**
	 * 保存能力方案：无 id=新建；有 id=整份替换（未提供的可选字段回落到默认值）。
	 */
	savePlan(input: PlanInput): Plan {
		this.assertWritable();
		const clean = validatePlanInput(input);
		const timestamp = nowIso();
		const skills = normalizeSkillSelection(clean.skills);
		const mcp = toMcpSelection(clean.mcp);
		const pluginTools = toPluginToolsSelection(clean.pluginTools);
		if (clean.id !== undefined) {
			const existing = this.getPlan(clean.id);
			const item: Plan = {
				id: existing.id,
				name: clean.name,
				description: clean.description ?? "",
				tags: [...(clean.tags ?? [])],
				// 人设档案已不再随能力方案保存；保留字段写 null 以兼容旧读取方。
				promptId: null,
				skills,
				mcp,
				pluginTools,
				createdAt: existing.createdAt,
				updatedAt: timestamp,
			};
			this.writeJson(this.recordFile(DIRS.plans, item.id), item);
			return item;
		}
		const item: Plan = {
			id: this.allocateId(DIRS.plans, clean.name, "plan"),
			name: clean.name,
			description: clean.description ?? "",
			tags: [...(clean.tags ?? [])],
			promptId: null,
			skills,
			mcp,
			pluginTools,
			createdAt: timestamp,
			updatedAt: timestamp,
		};
		this.writeJson(this.recordFile(DIRS.plans, item.id), item);
		return item;
	}

	/** 复制能力方案（名称追加 ` (copy)`，ID 重新分配）。 */
	duplicatePlan(id: string): Plan {
		this.assertWritable();
		const source = this.getPlan(id);
		const timestamp = nowIso();
		const item: Plan = {
			id: this.allocateId(DIRS.plans, `${source.id}-copy`, "plan"),
			name: withCopySuffix(source.name),
			description: source.description,
			tags: [...(source.tags ?? [])],
			promptId: null,
			skills: {
				mode: source.skills.mode,
				enabled: [...source.skills.enabled],
				disabled: [...source.skills.disabled],
			},
			mcp: cloneMcpSelection(source.mcp),
			pluginTools: clonePluginToolsSelection(source.pluginTools),
			createdAt: timestamp,
			updatedAt: timestamp,
		};
		this.writeJson(this.recordFile(DIRS.plans, item.id), item);
		return item;
	}

	/** 软删除能力方案：移入回收站，返回带 deletedAt 的快照。 */
	deletePlan(id: string): Plan {
		this.assertWritable();
		const item = this.getPlan(id);
		return this.moveToTrash("plan", this.recordFile(DIRS.plans, item.id), item);
	}

	// ---------------------------------------------------------------- 作用域层

	/** 读取某一层；不存在返回 null。 */
	getLayer(scopeInput: Scope, keyInput: string): ScopeLayer | null {
		const scope = validateScope(scopeInput);
		const { key } = normalizeLayerKey(scope, keyInput);
		const file = this.layerFile(scope, key);
		const raw = this.readJsonFile(file);
		if (raw === undefined) return null;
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
	setLayer(input: ScopeLayerInput, options?: { allowMissingPlan?: boolean; preserveUpdatedAt?: boolean }): ScopeLayer {
		this.assertWritable();
		const clean = validateLayerSetInput(input, { allowSession: true });
		const promptId = clean.promptId ?? null;
		// allowMissingPlan：迁移与冻结改写已有层时用。方案被删除后，引用它的旧层
		// 仍然要能补快照、补冻结标记，否则这些层永远停在半迁移状态。
		// 用户侧写入不传该开关，仍然要求方案存在。
		if (options?.allowMissingPlan !== true && clean.planId !== null && !existsSync(this.recordFile(DIRS.plans, clean.planId))) {
			throw new StoreError("not-found", `能力方案不存在：${clean.planId}`);
		}
		// 迁移/冻结改写已有层时同样放宽人设档案校验：旧绑定可能指向已被删除的档案，
		// 迁移仍要能把它固定下来，由合并层按「档案缺失＝不追加」处理。
		if (options?.allowMissingPlan !== true && promptId !== null && !existsSync(this.recordFile(DIRS.prompts, promptId))) {
			throw new StoreError("not-found", `人设档案不存在：${promptId}`);
		}
		// 读取既有层：会话层用它继承冻结标记，各作用域都用它判断是否保留 updatedAt。
		const existing = this.getLayer(clean.scope, clean.key);
		const layer: ScopeLayer = {
			scope: clean.scope,
			key: clean.key,
			planId: clean.planId,
			promptId,
			...(clean.cwd !== undefined ? { cwd: clean.cwd } : {}),
			overrides: clean.overrides ?? {},
			...(clean.snapshot !== undefined ? { snapshot: clean.snapshot } : {}),
			...(clean.derived !== undefined ? { derived: clean.derived } : {}),
			// 冻结不可逆：写入后不接受普通编辑把它清掉。
			...(clean.frozenAt !== undefined
				? { frozenAt: clean.frozenAt }
				: existing?.frozenAt !== undefined ? { frozenAt: existing.frozenAt } : {}),
			// preserveUpdatedAt：迁移补字段时用。迁移不是用户行为，不该把「配置更新于」
			// 刷成启动时刻，否则列表按时间排序会被一次性打平。
			updatedAt: options?.preserveUpdatedAt === true && existing?.updatedAt !== undefined
				? existing.updatedAt
				: nowIso(),
		};
		this.writeJson(this.layerFile(layer.scope, layer.key), layer);
		return layer;
	}

	/** 删除一层；返回是否真的删除了文件。 */
	clearLayer(scopeInput: Scope, keyInput: string): boolean {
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
	moveLayerToTrash(scopeInput: Scope, keyInput: string): boolean {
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
		this.writeJson(this.trashFile(this.allocateTrashRef("layer", key)), { ...raw, deletedAt: nowIso() });
		unlinkSync(file);
		return true;
	}

	/** 列出全部作用域层，按 global→workspace→session、同层按 key 排序。 */
	listLayers(): ScopeLayer[] {
		const dir = this.dirOf(DIRS.layers);
		if (!existsSync(dir)) return [];
		const layers: ScopeLayer[] = [];
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
			const base = entry.name.slice(0, -".json".length);
			const scope = layerScopeOf(base);
			if (scope === undefined) {
				this.warnCorrupt(resolveWithin(dir, entry.name));
				continue;
			}
			const key = base.slice(scope.length + 1);
			try {
				const normalized = normalizeLayerKey(scope, key);
				if (normalized.key !== key) throw badRequest("层文件名与 key 不一致");
			}
			catch {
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

	// ---------------------------------------------------------------- 回收站

	/** 列出回收站条目，最近删除在前。 */
	trashList(): TrashEntry[] {
		return this.readTrashEntries()
			.map((entry) => {
				const deletedAt = (entry.item as { deletedAt?: string }).deletedAt ?? new Date(entry.stamp).toISOString();
				return {
					ref: entry.ref,
					kind: entry.kind,
					id: entry.id,
					name: entry.kind === "layer" ? (entry.item as ScopeLayer).key : (entry.item as PromptProfile | Plan).name,
					...(entry.kind === "layer" ? { scope: (entry.item as ScopeLayer).scope } : {}),
					deletedAt,
				};
			})
			.sort((left, right) => right.deletedAt.localeCompare(left.deletedAt) || left.ref.localeCompare(right.ref));
	}

	/**
	 * 从回收站恢复对象。
	 *
	 * @throws StoreError not-found：快照不存在；conflict：同 ID 活动对象已存在；bad-request：快照损坏。
	 */
	trashRestore(ref: string): TrashRestoreResult {
		const { parsed, file } = this.trashSnapshotOf(ref);
		const raw = this.readJsonFile(file);
		if (raw === undefined) throw new StoreError("not-found", `回收站条目不存在：${parsed.ref}`);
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
	trashDelete(ref: string): { ref: string } {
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
	private trashSnapshotOf(ref: string): { parsed: ReturnType<typeof parseTrashRef>; file: string } {
		const parsed = parseTrashRef(ref);
		// 只读模式下先拒绝，再判断快照是否存在（锁语义优先于业务 not-found）。
		this.assertWritable();
		const file = this.trashFile(parsed.ref);
		if (!existsSync(file)) throw new StoreError("not-found", `回收站条目不存在：${parsed.ref}`);
		return { parsed, file };
	}

	/** 清空回收站；返回删除的条目数。 */
	trashClear(): number {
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

	// ---------------------------------------------------------------- 技能来源设置

	/** 读取用户级技能来源设置；无文件或文件损坏时返回 null。 */
	getSkillSettings(): SkillSettings | null {
		const file = this.settingsFile();
		const raw = this.readJsonFile(file);
		if (raw === undefined) return null;
		if (!isSkillSettings(raw)) {
			this.warnCorrupt(file);
			return null;
		}
		// 旧文件缺少后加字段时补空列表，调用方无需区分版本。
		return {
			skillRoots: raw.skillRoots,
			agentsRoots: raw.agentsRoots ?? [],
			disabledSkillSources: raw.disabledSkillSources,
			disabledInstructionSources: raw.disabledInstructionSources ?? [],
			disabledPluginToolSources: raw.disabledPluginToolSources ?? [],
			// 旧文件缺少 projectMcp 时按关闭处理；旧 trusted 字段直接忽略。
			projectMcp: {
				enabled: (raw as { projectMcp?: Partial<ProjectMcpSettings> }).projectMcp?.enabled ?? false,
			},
			skillMarkets: raw.skillMarkets ?? [],
			updatedAt: raw.updatedAt,
		};
	}

	/**
	 * 保存技能来源设置（按字段部分更新）。
	 *
	 * @param input - op 原始入参；由 `validateSkillSettingsInput` 做类型、路径与来源标签校验。
	 */
	saveSkillSettings(input: unknown): SkillSettings {
		this.assertWritable();
		const clean = validateSkillSettingsInput(input);
		// 部分更新：未提交的字段沿用已有值，避免某个页签保存时清空另一个页签的配置。
		const previous = this.getSkillSettings();
		const item: SkillSettings = {
			skillRoots: clean.skillRoots ?? previous?.skillRoots ?? [],
			agentsRoots: clean.agentsRoots ?? previous?.agentsRoots ?? [],
			disabledSkillSources: clean.disabledSkillSources ?? previous?.disabledSkillSources ?? [],
			disabledInstructionSources: clean.disabledInstructionSources ?? previous?.disabledInstructionSources ?? [],
			disabledPluginToolSources: clean.disabledPluginToolSources ?? previous?.disabledPluginToolSources ?? [],
			projectMcp: {
				enabled: clean.projectMcp?.enabled ?? previous?.projectMcp.enabled ?? false,
			},
			skillMarkets: clean.skillMarkets ?? previous?.skillMarkets ?? [],
			updatedAt: nowIso(),
		};
		this.writeJson(this.settingsFile(), item);
		return item;
	}

	// ---------------------------------------------------------------- 数据清理

	/** 清空全部插件数据（保留数据目录与子目录本身）；返回删除的条目数。 */
	purgeAll(): number {
		this.assertWritable();
		let removed = 0;
		for (const name of [DIRS.prompts, DIRS.plans, LEGACY_PRESETS_DIR, DIRS.layers, DIRS.trash, DIRS.backups, DIRS.sessions, "skills"]) {
			const dir = this.dirOf(name);
			if (!existsSync(dir)) continue;
			for (const entry of readdirSync(dir, { withFileTypes: true })) {
				rmSync(resolveWithin(dir, entry.name), { recursive: true, force: true });
				removed += 1;
			}
		}
		for (const filename of ["state.json", "settings.json", "skill-installs.json"]) {
			const file = resolveWithin(this.dataDir, filename);
			if (!existsSync(file)) continue;
			unlinkSync(file);
			removed += 1;
		}
		return removed;
	}

	// ---------------------------------------------------------------- 内部实现

	private dirOf(name: string): string {
		return resolveWithin(this.dataDir, name);
	}

	private recordFile(dirName: typeof DIRS.prompts | typeof DIRS.plans, id: string): string {
		return resolveWithin(this.dirOf(dirName), `${id}.json`);
	}

	private layerFile(scope: Scope, key: string): string {
		return resolveWithin(this.dirOf(DIRS.layers), `${scope}-${key}.json`);
	}

	private settingsFile(): string {
		return resolveWithin(this.dataDir, "settings.json");
	}

	private trashFile(ref: string): string {
		return resolveWithin(this.dirOf(DIRS.trash), ref);
	}

	private assertWritable(): void {
		if (this.config.locked) {
			throw new StoreError("locked", "插件处于只读模式（config.locked=true），写操作被拒绝");
		}
	}

	/** 读取 JSON；文件存在但损坏时记录警告并返回 undefined。 */
	private readJsonFile(file: string): unknown {
		const value = readJson<unknown>(file, undefined);
		if (value === undefined && existsSync(file)) this.warnCorrupt(file);
		return value;
	}

	private warnCorrupt(file: string): void {
		console.warn(`[prompt-scope] 数据文件损坏，已忽略：${file}`);
	}

	private readRecords<T extends { id: string }>(dirName: string, guard: (value: unknown) => value is T): T[] {
		const dir = this.dirOf(dirName);
		if (!existsSync(dir)) return [];
		const items: T[] = [];
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
			const filenameId = entry.name.slice(0, -".json".length);
			if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(filenameId)) continue;
			const raw = this.readJsonFile(resolveWithin(dir, entry.name));
			if (!guard(raw)) {
				if (raw !== undefined) this.warnCorrupt(resolveWithin(dir, entry.name));
				continue;
			}
			items.push({ ...raw, id: filenameId });
		}
		return items;
	}

	private getRecord<T>(dirName: string, id: string, guard: (value: unknown) => value is T, label: string): T {
		const file = this.recordFile(dirName as typeof DIRS.prompts | typeof DIRS.plans, id);
		const raw = this.readJsonFile(file);
		if (!guard(raw)) throw new StoreError("not-found", `${label}不存在或已损坏：${id}`);
		return raw;
	}

	/** 分配唯一 ID：优先用名称 slug，冲突时追加 -2/-3…，中文名用时间戳兜底。 */
	private allocateId(dirName: typeof DIRS.prompts | typeof DIRS.plans, preferred: string, prefix: string): string {
		const isTaken = (id: string): boolean => existsSync(this.recordFile(dirName, id));
		const fallback = `${prefix}-${Date.now().toString(36)}`;
		const base = slugify(preferred) || fallback;
		if (!isTaken(base)) return base;
		for (let index = 2; index <= 100; index += 1) {
			const suffix = `-${index}`;
			const candidate = `${base.slice(0, LIMITS.id - suffix.length).replace(/-+$/g, "")}${suffix}`;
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
	private writeJson(file: string, value: unknown): void {
		this.assertWritable();
		atomicWriteJson(file, value, this.config.maxBackups, { backupRoot: this.dirOf(DIRS.backups) });
	}

	/** 读取回收站快照。 */
	private readTrashEntries(): Array<{ ref: string; kind: TrashKind; id: string; stamp: number; item: PromptProfile | Plan | ScopeLayer }> {
		const dir = this.dirOf(DIRS.trash);
		if (!existsSync(dir)) return [];
		const entries: Array<{ ref: string; kind: TrashKind; id: string; stamp: number; item: PromptProfile | Plan | ScopeLayer }> = [];
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
			let parsed: ReturnType<typeof parseTrashRef>;
			try {
				parsed = parseTrashRef(entry.name);
			}
			catch {
				this.warnCorrupt(resolveWithin(dir, entry.name));
				continue;
			}
			const raw = this.readJsonFile(resolveWithin(dir, entry.name));
			const item = parsed.kind === "prompt"
				? (isPromptProfile(raw) ? raw : undefined)
				: parsed.kind === "plan"
					? (isPlan(raw) ? raw : undefined)
					: (isScopeLayer(raw) ? raw : undefined);
			const idOf = (value: PromptProfile | Plan | ScopeLayer): string => "id" in value ? value.id : value.key;
			if (item === undefined || idOf(item) !== parsed.id) {
				if (raw !== undefined) this.warnCorrupt(resolveWithin(dir, entry.name));
				continue;
			}
			entries.push({ ref: parsed.ref, kind: parsed.kind, id: parsed.id, stamp: parsed.stamp, item });
		}
		return entries;
	}

	/** 生成回收站文件名（同毫秒冲突时递增时间戳）。 */
	private allocateTrashRef(kind: TrashKind, id: string): string {
		let stamp = Date.now();
		for (;;) {
			const ref = `${kind}-${id}-${stamp}.json`;
			if (!existsSync(this.trashFile(ref))) return ref;
			stamp += 1;
		}
	}

	/** 软删除：写回收站快照后删除活动文件。 */
	private moveToTrash<T extends PromptProfile | Plan>(kind: TrashKind, file: string, item: T): T {
		this.assertWritable();
		const snapshot = { ...item, deletedAt: nowIso() } as T;
		this.writeJson(this.trashFile(this.allocateTrashRef(kind, item.id)), snapshot);
		unlinkSync(file);
		return snapshot;
	}

	private restorePrompt(id: string, trashFile: string, raw: unknown): TrashRestoreResult {
		if (!isPromptProfile(raw) || raw.id !== id) throw badRequest("回收站提示词快照已损坏");
		const target = this.recordFile(DIRS.prompts, id);
		if (existsSync(target)) throw new StoreError("conflict", `同 ID 的提示词仍在数据目录中：${id}`);
		const clean = validatePromptInput({
			name: raw.name,
			description: raw.description,
			...(raw.placement !== undefined ? { placement: raw.placement } : { body: raw.body, mode: raw.mode }),
			mode: raw.mode,
			tags: raw.tags,
		});
		const item: PromptProfile = {
			id,
			name: clean.name,
			description: clean.description ?? "",
			placement: clean.placement,
			body: clean.placement.profile.body,
			mode: clean.mode ?? "append",
			tags: clean.tags !== undefined ? [...clean.tags] : [],
			createdAt: raw.createdAt,
			updatedAt: nowIso(),
		};
		this.writeJson(target, item);
		unlinkSync(trashFile);
		return { kind: "prompt", item };
	}

	private restorePlan(id: string, trashFile: string, raw: unknown): TrashRestoreResult {
		if (!isPlan(raw) || raw.id !== id) throw badRequest("回收站能力方案快照已损坏");
		const target = this.recordFile(DIRS.plans, id);
		if (existsSync(target)) throw new StoreError("conflict", `同 ID 的能力方案仍在数据目录中：${id}`);
		const clean = validatePlanInput({
			name: raw.name,
			description: raw.description,
			tags: raw.tags,
			promptId: raw.promptId,
			skills: raw.skills,
			mcp: raw.mcp,
		});
		const item: Plan = {
			id,
			name: clean.name,
			description: clean.description ?? "",
			tags: [...(clean.tags ?? [])],
			// 人设档案已不再随能力方案保存；保留字段写 null 以兼容旧读取方。
			promptId: null,
			skills: normalizeSkillSelection(clean.skills),
			mcp: toMcpSelection(clean.mcp),
			pluginTools: toPluginToolsSelection(clean.pluginTools),
			createdAt: raw.createdAt,
			updatedAt: nowIso(),
		};
		this.writeJson(target, item);
		unlinkSync(trashFile);
		return { kind: "plan", item };
	}

	/**
	 * 从回收站恢复一个作用域层。
	 *
	 * 层文件格式与正常写入保持一致：只保留层自身字段，去掉回收站附加的 `deletedAt`。
	 */
	private restoreLayer(key: string, trashFile: string, raw: unknown): TrashRestoreResult {
		if (!isScopeLayer(raw) || raw.key !== key) throw badRequest("回收站会话配置快照已损坏");
		const target = this.layerFile(raw.scope, raw.key);
		if (existsSync(target)) throw new StoreError("conflict", `相同 key 的作用域层仍在数据目录中：${raw.key}`);
		// 旧回收站层没有层顶层 promptId：按启动迁移同一规则把旧方案/旧覆盖的人设档案补上。
		const rawOverrides = { ...raw.overrides } as Record<string, unknown>;
		const legacyOverride = rawOverrides.promptId;
		let promptId: string | null = raw.promptId ?? null;
		if (raw.promptId === undefined) {
			if (typeof legacyOverride === "string" || legacyOverride === null) {
				promptId = legacyOverride;
			}
			else if (raw.planId !== null) {
				try {
					promptId = this.getPlan(raw.planId).promptId ?? null;
				}
				catch {
					promptId = null;
				}
			}
		}
		delete rawOverrides.promptId;
		const layer: ScopeLayer = {
			scope: raw.scope,
			key: raw.key,
			planId: raw.planId,
			promptId,
			...(raw.cwd !== undefined ? { cwd: raw.cwd } : {}),
			overrides: rawOverrides as ScopeLayer["overrides"],
			...(raw.snapshot !== undefined ? { snapshot: raw.snapshot } : {}),
			...(raw.derived !== undefined ? { derived: raw.derived } : {}),
			...(raw.frozenAt !== undefined ? { frozenAt: raw.frozenAt } : {}),
			updatedAt: raw.updatedAt,
		};
		this.writeJson(target, layer);
		unlinkSync(trashFile);
		return { kind: "layer", item: layer };
	}
}
