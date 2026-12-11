/**
 * 作用域层编辑器的纯选择判定。
 *
 * 从 `LayerEditor` 抽出来的原因是这些函数只依赖「合并后的名单」而不依赖 React 状态：
 * 「跟随」态读合并结果、「覆盖」态读本地编辑态，两者最后都走同一套判定，
 * 抽成模块后可以直接单测，不必渲染组件。
 *
 * 语义与运行时 `merge.ts` 的 `isSkillEnabled` / `isMcpServerEnabled` 保持一致：
 * `disabled` 恒优先；`mode === "only"` 时只认名单内的项，空名单表示全部停用。
 *
 * @module dsh-prompt-scope/client/layer-selection
 */
import type { SelectionMode } from "./types.ts";

/** 技能在给定选择下是否启用。 */
export function isSkillOn(
	skills: { mode: SelectionMode; enabled: string[]; disabled: string[] },
	name: string,
): boolean {
	if (skills.disabled.includes(name)) return false;
	return skills.mode === "all" || skills.enabled.includes(name);
}

/** 真实 MCP server 在给定选择下是否启用。 */
export function isServerOn(
	mcp: { mode: SelectionMode; servers: string[]; disabled: string[] },
	server: string,
): boolean {
	if (mcp.disabled.includes(server)) return false;
	return mcp.mode === "all" || mcp.servers.includes(server);
}

/** MCP 工具在给定选择下是否启用：server 被停用时其工具一并停用。 */
export function isToolOn(
	mcp: { mode: SelectionMode; servers: string[]; disabled: string[]; disabledTools: Record<string, string[]> },
	server: string,
	rawName: string,
): boolean {
	return isServerOn(mcp, server) && !(mcp.disabledTools[server]?.includes(rawName) ?? false);
}

/** 路径归一化：只去尾部斜杠，用于影响范围比较。 */
export function normalizePath(path: string | undefined): string {
	if (path === undefined) return "";
	return path.trim().replace(/\/+$/, "");
}
