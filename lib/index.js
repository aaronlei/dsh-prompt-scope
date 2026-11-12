import Schema from "@deepseek-ai/schemastery";
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
// src/config.ts
/**
* 插件配置。
*
* 规则：任何可能因部署而不同的值都必须是配置字段；默认值写在 schema 上，
* 非法配置在插件加载期抛错（fail loudly），不要等到运行中才暴露。
*
* @module dsh-prompt-scope/config
*/
/** Schemastery schema：Cordis 在加载期用它校验配置并填充默认值。 */
const Config = Schema.object({
	storageDir: Schema.string().default(""),
	promptMode: Schema.union(["append", "replace"]).default("append"),
	exposeTools: Schema.boolean().default(false),
	maxBackups: Schema.number().default(5),
	locked: Schema.boolean().default(false),
	ignoreAgentsMd: Schema.boolean().default(true)
});
// src/http.ts
/** 插件 id，同时作为路由的 header 门禁值。 */
const PLUGIN_ID = "dsh-prompt-scope";
/** 路由路径。 */
const ROUTE = "/api/prompt-scope";
/** 请求体大小上限：管理面板的 JSON 不会超过它。 */
const MAX_BODY_BYTES = 1048576;
/** 读取请求体并解析 JSON。 */
function readBody(req) {
	return new Promise((resolve, reject) => {
		const chunks = [];
		let size = 0;
		req.on("data", (chunk) => {
			const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
			size += buffer.length;
			if (size > MAX_BODY_BYTES) {
				reject(/* @__PURE__ */ new Error("请求体过大"));
				return;
			}
			chunks.push(buffer);
		});
		req.on("end", () => {
			const text = Buffer.concat(chunks).toString("utf8").trim();
			if (text === "") return resolve({});
			try {
				resolve(JSON.parse(text));
			} catch (error) {
				reject(/* @__PURE__ */ new Error(`请求体不是合法 JSON：${String(error.message)}`));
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
function registerRoute(ctx, deps) {
	const ops = { 
	/** 连通性与版本探针。 */
ping: () => ({
		ok: true,
		plugin: PLUGIN_ID,
		dataDir: deps.dataDir,
		promptMode: deps.config.promptMode
	}) };
	return ctx.webServer.register({
		kind: "exact",
		path: ROUTE,
		handler: async (req, res) => {
			const send = (status, payload) => {
				res.writeHead(status, { "content-type": "application/json" });
				res.end(JSON.stringify(payload));
			};
			const header = (name) => {
				const value = req.headers?.[name];
				return Array.isArray(value) ? value[0] ?? "" : value ?? "";
			};
			if (String(req.method ?? "POST").toUpperCase() !== "POST") return send(405, {
				ok: false,
				error: "method not allowed"
			});
			if (header("x-dsh-plugin") !== "dsh-prompt-scope") return send(403, {
				ok: false,
				error: "missing plugin gate header"
			});
			if (deps.admit !== void 0) {
				const verdict = await deps.admit(req);
				if (verdict?.ok === false) return send(403, {
					ok: false,
					error: verdict.error ?? "调用方不是本机所有者身份"
				});
			}
			let payload;
			try {
				payload = await readBody(req);
			} catch (error) {
				return send(400, {
					ok: false,
					error: String(error.message)
				});
			}
			const op = String(payload.op ?? "");
			const handler = ops[op];
			if (handler === void 0) return send(404, {
				ok: false,
				error: `unknown op: ${op}`
			});
			const args = payload.args !== null && typeof payload.args === "object" && !Array.isArray(payload.args) ? payload.args : {};
			try {
				return send(200, {
					ok: true,
					...await handler(args)
				});
			} catch (error) {
				return send(500, {
					ok: false,
					error: String(error.message ?? error)
				});
			}
		}
	});
}
// src/storage.ts
/**
* 数据目录与文件工具。
*
* 全部数据落在插件自管目录（默认 `$DSH_HOME/prompt-scope/`）：
* 不写 profile 的 `cordis.patch.yml`，不写 `~/.agents`。
*
* @module dsh-prompt-scope/storage
*/
/** 插件自管数据目录名。 */
const DATA_DIR_NAME = "prompt-scope";
/**
* 解析数据目录。
*
* @param config - 插件配置。
* @returns 绝对路径；`storageDir` 不是绝对路径时抛错（加载期失败）。
*/
function resolveDataDir(config) {
	const configured = config.storageDir.trim();
	if (configured !== "") {
		if (!isAbsolute(configured)) throw new Error(`[prompt-scope] storageDir 必须是绝对路径，收到：${configured}`);
		return configured;
	}
	const home = process.env.DSH_HOME?.trim() || join(homedir(), ".dsh");
	return join(home, DATA_DIR_NAME);
}
/** 确保数据目录与其子目录存在。 */
function ensureDataDir(dataDir) {
	for (const name of [
		"",
		"prompts",
		"presets",
		"sessions",
		"layers",
		"trash",
		"backups"
	]) mkdirSync(join(dataDir, name), { recursive: true });
}
// src/index.ts
/** Cordis 插件名，供 loader 诊断使用。 */
const name = "prompt-scope";
/**
* 必需服务。骨架不强制依赖：`webServer` 通过 `ctx.inject` 按需等待，
* 非 web 组合下路由自然不挂载。
*/
const inject = [];
/**
* 插件入口。
*
* @param ctx - Cordis 插件上下文。
* @param config - 已由 Schemastery 校验并填充默认值的配置。
*/
function apply(ctx, config) {
	/** 数据目录在加载期解析；`storageDir` 非法会在这里抛错并阻止插件加载。 */
	const dataDir = resolveDataDir(config);
	ensureDataDir(dataDir);
	ctx.inject(["webServer"], (sctx) => {
		sctx.effect(() => {
			/**
			* `connection` 是宿主门禁服务：存在时用它校验回环地址与浏览器会话。
			* 缺席时路由退化为仅校验 `x-dsh-plugin` header（并允许非 web 组合启动）。
			*/
			const connection = sctx.get?.("connection", false);
			return registerRoute(sctx, {
				dataDir,
				config,
				...connection?.admit !== void 0 ? { admit: connection.admit } : {}
			});
		}, "prompt-scope: http route");
	});
	/**
	* 后续在此实现（按 docs/requirements.md）：
	*   - 会话状态存储与三层作用域合并（session > workspace > global）；
	*   - agent 作用域的系统提示词段落注册；
	*   - skill 过滤与 MCP 启停；
	*   - 可选 `pscope_*` 模型工具（config.exposeTools）。
	*/
}
export { Config, apply, inject, name };
