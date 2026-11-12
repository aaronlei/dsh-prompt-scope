/**
 * 本地 HTTP 路由骨架。
 *
 * 门禁不是可选项：
 *   1. `x-dsh-plugin` 固定 header，挡住普通网页的跨站请求；
 *   2. 宿主 `connection.admit（req）`：Host 必须是回环地址（防 DNS rebinding）
 *      且请求携带浏览器会话 cookie。
 *
 * 门禁通过后按 `op` 分发；未知 op 返回 404，入参错误返回 400，内部错误返回 500。
 *
 * @module dsh-prompt-scope/http
 */
import type { Context } from "@deepseek-ai/cordis";
import type { Config } from "./config.ts";

/** 插件 id，同时作为路由的 header 门禁值。 */
export const PLUGIN_ID = "dsh-prompt-scope";

/** 路由路径。 */
export const ROUTE = "/api/prompt-scope";

/** 请求体大小上限：管理面板的 JSON 不会超过它。 */
const MAX_BODY_BYTES = 1024 * 1024;

/** 宿主 webServer 的最小形状（只声明本插件用到的部分）。 */
export interface WebServerLike {
	register(options: {
		kind: "exact";
		path: string;
		handler: (req: IncomingRequest, res: ServerResponseLike) => void | Promise<void>;
	}): () => void;
}

/** 最小请求形状。 */
export interface IncomingRequest {
	method?: string;
	headers?: Record<string, string | string[] | undefined>;
	on(event: "data" | "end" | "error", listener: (chunk?: unknown) => void): void;
	destroy?: () => void;
}

/** 最小响应形状。 */
export interface ServerResponseLike {
	writeHead(status: number, headers: Record<string, string>): void;
	end(body?: string): void;
}

/** 路由依赖。 */
export interface RouteDeps {
	/** 数据目录的只读信息（ping 回显用）。 */
	dataDir: string;
	/** 插件配置。 */
	config: Config;
	/** 宿主连接门禁；未提供时退化为仅校验 header。 */
	admit?: (req: IncomingRequest) => Promise<{ ok?: boolean; error?: string } | undefined> | { ok?: boolean; error?: string } | undefined;
}

/** 路由 op 处理表；后续按需求书逐个补充。 */
type OpHandler = (args: Record<string, unknown>) => unknown | Promise<unknown>;

/** 读取请求体并解析 JSON。 */
function readBody(req: IncomingRequest): Promise<Record<string, unknown>> {
	return new Promise((resolve, reject) => {
		const chunks: Buffer[] = [];
		let size = 0;
		req.on("data", (chunk) => {
			const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
			size += buffer.length;
			if (size > MAX_BODY_BYTES) {
				reject(new Error("请求体过大"));
				return;
			}
			chunks.push(buffer);
		});
		req.on("end", () => {
			const text = Buffer.concat(chunks).toString("utf8").trim();
			if (text === "") return resolve({});
			try {
				resolve(JSON.parse(text) as Record<string, unknown>);
			}
			catch (error) {
				reject(new Error(`请求体不是合法 JSON：${String((error as Error).message)}`));
			}
		});
		req.on("error", (error) => reject(error instanceof Error ? error : new Error(String(error))));
	});
}

/**
 * 注册路由。
 *
 * @param ctx - 提供 `webServer` 的上下文。
 * @param deps - 数据目录、配置与门禁。
 * @returns 路由的 disposer。
 */
export function registerRoute(ctx: Context, deps: RouteDeps): () => void {
	const ops: Record<string, OpHandler> = {
		/** 连通性与版本探针。 */
		ping: () => ({
			ok: true,
			plugin: PLUGIN_ID,
			dataDir: deps.dataDir,
			promptMode: deps.config.promptMode,
		}),
	};
	const webServer = (ctx as unknown as { webServer: WebServerLike }).webServer;
	return webServer.register({
		kind: "exact",
		path: ROUTE,
		handler: async (req, res) => {
			const send = (status: number, payload: unknown): void => {
				res.writeHead(status, { "content-type": "application/json" });
				res.end(JSON.stringify(payload));
			};
			const header = (name: string): string => {
				const value = req.headers?.[name];
				return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
			};
			if (String(req.method ?? "POST").toUpperCase() !== "POST") {
				return send(405, { ok: false, error: "method not allowed" });
			}
			if (header("x-dsh-plugin") !== PLUGIN_ID) {
				return send(403, { ok: false, error: "missing plugin gate header" });
			}
			if (deps.admit !== undefined) {
				const verdict = await deps.admit(req);
				if (verdict?.ok === false) {
					return send(403, { ok: false, error: verdict.error ?? "调用方不是本机所有者身份" });
				}
			}
			let payload: Record<string, unknown>;
			try {
				payload = await readBody(req);
			}
			catch (error) {
				return send(400, { ok: false, error: String((error as Error).message) });
			}
			const op = String(payload.op ?? "");
			const handler = ops[op];
			if (handler === undefined) {
				return send(404, { ok: false, error: `unknown op: ${op}` });
			}
			const args = (payload.args !== null && typeof payload.args === "object" && !Array.isArray(payload.args))
				? payload.args as Record<string, unknown>
				: {};
			try {
				const result = await handler(args);
				return send(200, { ok: true, ...(result as Record<string, unknown> | undefined) });
			}
			catch (error) {
				return send(500, { ok: false, error: String((error as Error).message ?? error) });
			}
		},
	});
}
