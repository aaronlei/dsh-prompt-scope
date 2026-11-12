/**
 * dsh-prompt-scope — Host 入口。
 *
 * 目标：按会话管理模型收到的系统提示词、技能与 MCP。当前为骨架：
 *   - 配置校验与数据目录初始化；
 *   - `webServer` 可用时挂载 `/api/prompt-scope`（骨架只实现 `ping`）；
 *   - 会话级提示词 / 技能 / MCP 的注册与过滤逻辑按 `docs/requirements.md` 实现。
 *
 * 实现时注意：
 *   - 提示词必须注册在 **agent 作用域**，不要全局注册与宿主同名段落；
 *   - 不用 complete 标记覆盖整个系统提示词（会吞掉宿主其他段落）；
 *   - 所有注册走 `ctx.effect` / `ctx.on` / `ctx.tools.register`，卸载必须无残留。
 *
 * @module dsh-prompt-scope
 */
import type { Context } from "@deepseek-ai/cordis";
import { Config, type Config as PromptScopeConfig } from "./config.ts";
import { registerRoute, type IncomingRequest } from "./http.ts";
import { ensureDataDir, resolveDataDir } from "./storage.ts";

/** Cordis 插件名，供 loader 诊断使用。 */
export const name = "prompt-scope";

/**
 * 必需服务。骨架不强制依赖：`webServer` 通过 `ctx.inject` 按需等待，
 * 非 web 组合下路由自然不挂载。
 */
export const inject: string[] = [];

/**
 * 插件入口。
 *
 * @param ctx - Cordis 插件上下文。
 * @param config - 已由 Schemastery 校验并填充默认值的配置。
 */
export function apply(ctx: Context, config: PromptScopeConfig): void {
	/** 数据目录在加载期解析；`storageDir` 非法会在这里抛错并阻止插件加载。 */
	const dataDir = resolveDataDir(config);
	ensureDataDir(dataDir);

	ctx.inject(["webServer"], (sctx) => {
		sctx.effect(() => {
			/**
			 * `connection` 是宿主门禁服务：存在时用它校验回环地址与浏览器会话。
			 * 缺席时路由退化为仅校验 `x-dsh-plugin` header（并允许非 web 组合启动）。
			 */
			const connection = (sctx as unknown as {
				get?: (name: string, strict?: boolean) => {
					admit?: (req: IncomingRequest) => Promise<{ ok?: boolean; error?: string } | undefined> | { ok?: boolean; error?: string } | undefined;
				} | undefined;
			}).get?.("connection", false);
			return registerRoute(sctx, {
				dataDir,
				config,
				...(connection?.admit !== undefined ? { admit: connection.admit } : {}),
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

export { Config };
