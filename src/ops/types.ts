/**
 * op 注册契约：路由层（`src/http.ts`）持有 registry，存储层把自己的 handler 注册进去。
 *
 * handler 直接返回业务载荷（如 `{ items }` / `{ item }` / `{ ok }`），
 * 成功响应外壳 `ok:true` 由路由层统一补上；失败统一抛 `StoreError`（见 `store/validate.ts`）。
 *
 * 注册表接口与 `src/http.ts` 的 `OpRegistry` 结构兼容：只要求有 `register(op, handler)`。
 *
 * @module dsh-prompt-scope/ops/types
 */
import type { Config } from "../config.ts";
import type { PromptScopeStore } from "../store/store.ts";

/** 单个 op 的处理函数；入参已由路由层解析成 JSON 对象。 */
export type OpHandler = (args: Record<string, unknown>) => unknown;

/** 路由层的 op 注册表。 */
export interface OpRegistry {
	/** 注册一个 op；重复注册同名 op 由路由层决定如何报错。 */
	register(op: string, handler: OpHandler): void;
}

/** 存储层 op 的依赖。 */
export interface StoreOpDeps {
	/** 数据目录绝对路径（由 `resolveDataDir` 解析）。 */
	dataDir: string;
	/** 插件配置（读写用 locked/maxBackups）。 */
	config: Config;
	/** Host 入口创建的 store 实例（可选）：传入则与运行时共享，不传则由本层自建。 */
	store?: PromptScopeStore;
	/**
	 * 配置写入后的刷新钩子。
	 *
	 * 能力方案、作用域层、提示词档案都会改变运行中会话的生效配置（未冻结会话实时合并），
	 * 段文本、技能 mask 与 MCP restrict 必须跟着重算，否则「改完方案，工具限制还是旧的」。
	 */
	onConfigChanged?: () => void;
}

/** 便捷入口：实现位于 `./store-ops.ts`，此处转出以统一集成路径。 */
export { registerStoreOps } from "./store-ops.ts";
