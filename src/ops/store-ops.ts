/**
 * 存储层 CRUD op 实现（prompt.* / plan.* / layer.* / trash.*）。
 *
 * `session.*`、`catalog.*`、`preview.prompt`、`data.purge`、`ping` 由 Host 运行时与路由层实现，
 * 不在本模块。所有写 op 在 `config.locked=true` 时抛 `StoreError('locked')`（存储层统一判定）。
 *
 * @module dsh-prompt-scope/ops/store-ops
 */
import { PromptScopeStore } from "../store/store.ts";
import {
	assertKnownKeys,
	assertRecord,
	assertSlug,
	normalizeLayerKey,
	parseTrashRef,
	StoreError,
	validateLayerSetInput,
	validatePlanInput,
	validatePromptInput,
	validatePromptPatch,
	validateScope,
} from "../store/validate.ts";
import type { OpHandler, OpRegistry, StoreOpDeps } from "./types.ts";

/** 校验 op 入参：必须是对象且不含未知字段。 */
function argsOf(args: unknown, allowed: readonly string[], op: string): Record<string, unknown> {
	const record = assertRecord(args, `op ${op} 的 args`);
	assertKnownKeys(record, allowed, `op ${op} 的 args`);
	return record;
}

/** 读取可选布尔参数。 */
function optionalBoolean(record: Record<string, unknown>, key: string, fallback: boolean): boolean {
	const value = record[key];
	if (value === undefined) return fallback;
	if (typeof value !== "boolean") throw new StoreError("bad-request", `${key} 必须是布尔值`);
	return value;
}

/**
 * 注册存储层 op。
 *
 * @param registry - 路由层的 op 注册表。
 * @param deps - 数据目录与配置；本函数内部创建 `PromptScopeStore`（无缓存，每次读文件）。
 */
export function registerStoreOps(registry: OpRegistry, deps: StoreOpDeps): void {
	const store = deps.store ?? new PromptScopeStore(deps.dataDir, deps.config);

	const handlers: Record<string, OpHandler> = {
		"prompt.list": (args) => {
			const input = argsOf(args, ["includeDeleted"], "prompt.list");
			return { items: store.listPrompts(optionalBoolean(input, "includeDeleted", false)) };
		},
		"prompt.get": (args) => {
			const input = argsOf(args, ["id"], "prompt.get");
			return { item: store.getPrompt(assertSlug(input.id, "id")) };
		},
		"prompt.create": (args) => {
			const input = argsOf(args, ["name", "description", "body", "mode", "placement", "tags"], "prompt.create");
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
			const input = argsOf(args, ["id", "name", "description", "tags", "promptId", "skills", "mcp", "pluginTools"], "plan.save");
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
			const input = argsOf(args, ["scope", "key", "planId", "promptId", "overrides", "cwd"], "layer.set");
			return { item: store.setLayer(validateLayerSetInput(input)) };
		},
		"layer.clear": (args) => {
			const input = argsOf(args, ["scope", "key"], "layer.clear");
			const scope = validateScope(input.scope);
			const { key } = normalizeLayerKey(scope, input.key);
			// 会话层由运行时管理：清除等于绕过冻结与建档约定，用户侧一律拒绝。
			if (scope === "session") {
				throw new StoreError("bad-request", "会话层由插件自动管理，不能在作用域面板中清除；如需恢复默认，请在对应会话中操作");
			}
			store.clearLayer(scope, key);
			return { ok: true };
		},

		"trash.list": (args) => {
			argsOf(args, [], "trash.list");
			return { items: store.trashList() };
		},
		"trash.restore": (args) => {
			const input = argsOf(args, ["ref"], "trash.restore");
			const parsed = parseTrashRef(input.ref);
			return { item: store.trashRestore(parsed.ref).item };
		},
		"trash.delete": (args) => {
			const input = argsOf(args, ["ref"], "trash.delete");
			const parsed = parseTrashRef(input.ref);
			return store.trashDelete(parsed.ref);
		},
		"trash.clear": (args) => {
			argsOf(args, [], "trash.clear");
			store.trashClear();
			return { ok: true };
		},
	};

	// 这些写操作会改变运行中会话的生效配置（未冻结会话实时合并），完成后必须让运行时
	// 重新计算派生注册；否则改完方案/层，会话的 MCP 工具限制与段注册仍是旧值。
	const notifyAfterWrite: ReadonlySet<string> = new Set([
		"prompt.update",
		"prompt.delete",
		"plan.save",
		"plan.delete",
		"layer.set",
		"layer.clear",
		"trash.restore",
	]);
	for (const [op, handler] of Object.entries(handlers)) {
		const notify = deps.onConfigChanged;
		if (notify === undefined || !notifyAfterWrite.has(op)) {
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
