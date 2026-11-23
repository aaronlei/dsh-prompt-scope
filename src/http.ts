/**
 * 本地 HTTP 路由。
 *
 * 走宿主的 `connection.fetch` 精确 Fetch 路由：请求已经过 `/api` 共享通道的
 * Host/Origin 校验与浏览器 cookie 认证，只有 owner principal 能到达这里。
 * 因此本插件不再重复实现门禁；请求体与 op 参数仍需自行校验。
 *
 * 协议：`POST /api/prompt-scope`，body `{ op, args? }`，响应
 * `{ ok: true, ... }` / `{ ok: false, code, error }`。
 *
 * @module dsh-prompt-scope/http
 */
import { errorMessage } from "./runtime/util.ts";

/** 插件 id，同时用于诊断与路由归属。 */
export const PLUGIN_ID = "dsh-prompt-scope";

/** 路由路径。 */
export const ROUTE = "/api/prompt-scope";

/** 请求体上限：管理面板的 JSON 不会超过它。 */
const MAX_BODY_BYTES = 1024 * 1024;

/** 单个 op 的处理函数。 */
export type OpHandler = (args: Record<string, unknown>) => unknown | Promise<unknown>;

/** op 注册表：Host 各模块在自己的作用域里登记 op。 */
export interface OpRegistry {
	/** 注册一个 op；名字非法或重复注册抛错。 */
	register(op: string, handler: OpHandler): void;
	/** 取一个 op；未注册返回 undefined。 */
	get(op: string): OpHandler | undefined;
	/** 已注册 op 列表（排序后）。 */
	list(): string[];
}

/** 业务错误：`code` 原样返回给 Client，HTTP 状态仍为 200。 */
export class OpError extends Error {
	/** 稳定的业务错误码。 */
	readonly code: string;

	constructor(code: string, message: string) {
		super(message);
		this.name = "OpError";
		this.code = code;
	}
}

/** 建一个空的 op 注册表。 */
export function createOpRegistry(): OpRegistry {
	const handlers = new Map<string, OpHandler>();
	return {
		register(op, handler) {
			if (!/^[a-z][a-z0-9]*(?:\.[a-z][a-z0-9-]*)*$/.test(op)) {
				throw new Error(`[prompt-scope] 非法 op 名：${op}`);
			}
			if (handlers.has(op)) throw new Error(`[prompt-scope] op 重复注册：${op}`);
			handlers.set(op, handler);
		},
		get: (op) => handlers.get(op),
		list: () => [...handlers.keys()].sort(),
	};
}

/** 宿主 Fetch 路由的最小形状。 */
interface FetchRouteLike {
	path: string;
	methods: readonly string[];
	requestBody: "buffered" | "streaming";
	fetch: (request: Request) => Promise<Response>;
}

/** 宿主 `connection` 服务的最小形状。 */
export interface ConnectionLike {
	fetch: {
		register(route: FetchRouteLike): (() => Promise<void> | void) | Promise<() => Promise<void> | void>;
	};
}

/** 路由依赖。 */
export interface RouteDeps {
	/** 宿主 connection 服务（门禁由共享 /api 通道承担）。 */
	connection: ConnectionLike;
	/** 全部 op。 */
	ops: OpRegistry;
	/** 插件 logger。 */
	logger: { warn(message: string): void };
	/** 附加到 ping 响应的诊断信息。 */
	info?: () => Record<string, unknown>;
}

/** 构造 JSON 响应。 */
function jsonResponse(status: number, payload: unknown): Response {
	return new Response(JSON.stringify(payload), {
		status,
		headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
	});
}

/** 从错误对象取业务码。 */
function errorCode(error: unknown): string | undefined {
	const code = (error as { code?: unknown } | null)?.code;
	return typeof code === "string" ? code : undefined;
}

/**
 * 注册路由。
 *
 * @param deps - connection 服务、op 表与诊断信息。
 * @returns 路由的 disposer。
 */
export function registerRoute(deps: RouteDeps): () => void {
	const route: FetchRouteLike = {
		path: ROUTE,
		methods: ["POST"],
		requestBody: "buffered",
		fetch: async (request) => {
			const text = await request.text();
			if (text.length > MAX_BODY_BYTES) {
				return jsonResponse(413, { ok: false, code: "body-too-large", error: "请求体过大" });
			}
			let payload: unknown;
			try {
				payload = text.trim() === "" ? {} : JSON.parse(text);
			}
			catch (error) {
				return jsonResponse(400, { ok: false, code: "bad-json", error: `请求体不是合法 JSON：${errorMessage(error)}` });
			}
			if (payload === null || typeof payload !== "object" || Array.isArray(payload)) {
				return jsonResponse(400, { ok: false, code: "bad-request", error: "请求体必须是对象" });
			}
			const body = payload as { op?: unknown; args?: unknown };
			const op = typeof body.op === "string" ? body.op : "";
			if (op === "") {
				return jsonResponse(400, { ok: false, code: "bad-request", error: "缺少 op" });
			}
			const args = body.args !== null && typeof body.args === "object" && !Array.isArray(body.args)
				? body.args as Record<string, unknown>
				: {};
			if (op === "ping") {
				return jsonResponse(200, { ok: true, plugin: PLUGIN_ID, ...(deps.info?.() ?? {}) });
			}
			const handler = deps.ops.get(op);
			if (handler === undefined) {
				return jsonResponse(404, { ok: false, code: "unknown-op", error: `未知 op：${op}` });
			}
			try {
				const result = await handler(args);
				return jsonResponse(200, { ok: true, ...(result as Record<string, unknown> | undefined) });
			}
			catch (error) {
				const code = errorCode(error);
				if (code !== undefined) {
					return jsonResponse(200, { ok: false, code, error: errorMessage(error) });
				}
				deps.logger.warn(`[prompt-scope] op ${op} 失败：${errorMessage(error)}`);
				return jsonResponse(500, { ok: false, code: "internal", error: errorMessage(error) });
			}
		},
	};
	const dispose = deps.connection.fetch.register(route);
	return () => {
		void Promise.resolve(dispose)
			.then((release) => release())
			.catch((error: unknown) => deps.logger.warn(`[prompt-scope] 路由卸载失败：${errorMessage(error)}`));
	};
}
