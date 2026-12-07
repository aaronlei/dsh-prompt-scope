/**
 * 工具视图：一个 scope 实际能用的工具。
 *
 * 宿主 `ctx.tools.getAll(scope)` 只返回「模型能直接调用的条目」，面板要列的却是
 * 「这个会话实际能用哪些工具」，两者有两处差距：
 *
 *   1. **按 Agent 注册的工具**（`AgentToolRegistry.set(agent, names)`：Team 任务板、
 *      联网工具等）只在 agent 自身 scope 的视图里出现，父 scope 视图里没有；
 *   2. **PTC 根注册表**只把 `run_code` 作为条目暴露给模型，其余工具绑定在程序里
 *      （`PtcToolRegistry.bindings(scope)`），`getAll()` 看不到它们。
 *
 * 这里把两者补齐。`selectRoot` 是宿主 `ToolsService` 未公开的方法（只读查询，无副作用），
 * 拿不到或根注册表没有 `bindings()` 时退回 `getAll(scope)`，即旧行为。
 *
 * @module dsh-prompt-scope/runtime/tool-view
 */
import type { ScopeKey } from "@deepseek-ai/dsh-scope";
import type { ToolDefinitionLike } from "./types.ts";

/** 宿主 `ctx.tools` 的最小形状。 */
export interface ToolsViewSource {
	getAll(scope?: ScopeKey): readonly ToolDefinitionLike[];
	/** 未公开：解析某个 scope 选中的根注册表。 */
	selectRoot?: (scope?: ScopeKey) => unknown;
}

/** PTC 根注册表上与本插件有关的方法。 */
interface PtcRootLike {
	/** 程序里绑定的工具；`scope` 是查看范围（不带模型步骤）。 */
	bindings?: (scope?: ScopeKey) => readonly ToolDefinitionLike[];
}

/** 一个 scope 的工具视图。 */
export interface ToolView {
	/** 该 scope 能用的工具定义（条目在前、程序绑定在后）。 */
	definitions: readonly ToolDefinitionLike[];
	/** 该 scope 的根是 PTC 根：模型只能直接调用 `run_code`，其余工具在程序里调用。 */
	ptc: boolean;
}

/**
 * 读取一个 scope 的工具视图。
 *
 * @param tools - 宿主 `ctx.tools`。
 * @param scope - 查看范围；缺省读未限定视图。
 * @returns 工具定义与是否 PTC 根。
 * @throws 宿主在读取条目或绑定时抛出的错误（原样上抛，由调用方决定降级）。
 */
export function toolViewOf(tools: ToolsViewSource, scope: ScopeKey | undefined): ToolView {
	const entries = tools.getAll(scope);
	const root = tools.selectRoot?.(scope) as PtcRootLike | undefined;
	if (typeof root?.bindings !== "function") return { definitions: entries, ptc: false };
	return { definitions: [...root.bindings(scope), ...entries], ptc: true };
}

/**
 * 合并多个 scope 的视图：靠前的 scope 优先，按名字去重。
 *
 * @param views - 按优先级排列的视图。
 * @returns 名字唯一的工具定义。
 */
export function unionToolViews(views: readonly ToolView[]): readonly ToolDefinitionLike[] {
	const byName = new Map<string, ToolDefinitionLike>();
	for (const view of views) {
		for (const definition of view.definitions) {
			if (!byName.has(definition.name)) byName.set(definition.name, definition);
		}
	}
	return [...byName.values()];
}
