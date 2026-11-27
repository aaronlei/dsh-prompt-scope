/**
 * 存储层共用的映射工具。
 *
 * 会话生效配置的合并由 `src/runtime/merge.ts` 负责（按 agent 的层链计算）；
 * 本模块只保留存储层读写数据时要用的纯函数。
 *
 * @module dsh-prompt-scope/store/merge
 */

/** 克隆 `server → 工具名[]` 映射，避免结果与输入共享引用。 */
export function cloneToolMap(source: Record<string, string[]> | undefined): Record<string, string[]> {
	const result: Record<string, string[]> = {};
	for (const [server, tools] of Object.entries(source ?? {})) result[server] = [...tools];
	return result;
}
