/**
 * dsh-prompt-scope — Host 入口。
 *
 * 按会话管理模型收到的系统提示词、技能与 MCP：
 *   - 配置校验与数据目录初始化；
 *   - 会话运行时（agent 作用域注册与装配过滤）；
 *   - `/api/prompt-scope` 管理路由（connection.fetch，门禁由宿主 /api 通道承担）；
 *   - 存储层与 CRUD op。
 *
 * @module dsh-prompt-scope
 */
import type { Context } from "@deepseek-ai/cordis";
import { Config, assertConfig, type Config as PromptScopeConfig } from "./config.ts";
import { createOpRegistry, registerRoute, type ConnectionLike } from "./http.ts";
import { registerStoreOps } from "./ops/store-ops.ts";
import { SessionRuntime } from "./runtime/session-runtime.ts";
import { registerRuntimeOps } from "./runtime/ops.ts";
import { registerMarketOps } from "./runtime/market-ops.ts";
import { ForkSourceTracker, installForkSourceCapture } from "./runtime/fork-lineage.ts";
import { installToolProvenanceCapture } from "./runtime/tool-provenance.ts";
import { dataSchemaWarning, inspectDataSchema, writeDataSchema } from "./store/schema.ts";
import { PromptScopeStore } from "./store/store.ts";
import { ensureDataDir, resolveDataDir } from "./storage.ts";

/** Cordis 插件名，供 loader 诊断使用。 */
export const name = "prompt-scope";

/** 插件版本（与 package.json 同步；发布时由发版脚本校验）。 */
export const PLUGIN_VERSION = "0.4.1-alpha.1";

/**
 * 必需服务。
 *
 * `agents` / `systemPrompt` / `skills` / `tools` 是运行时核心；
 * `connection` 与 `workingDirectory` 通过 `ctx.inject` / `ctx.get` 按需使用，
 * 因此非 web 组合下插件也能加载（只是没有管理路由）。
 */
export const inject = ["agents", "systemPrompt", "skills", "tools"];

/**
 * 插件入口。
 *
 * @param ctx - Cordis 插件上下文。
 * @param config - 已由 Schemastery 校验并填充默认值的配置。
 */
export function apply(ctx: Context, config: PromptScopeConfig): void {
	assertConfig(config);
	const dataDir = resolveDataDir(config);
	ensureDataDir(dataDir);
	// 数据版本检测：旧版结构或损坏的版本标记只告警、不自动兼容；全新/未打标的
	// 当前格式补写 schemaVersion，确保下一次启动能按版本判断。
	const schemaStatus = inspectDataSchema(dataDir);
	const schemaWarning = dataSchemaWarning(schemaStatus);
	if (schemaWarning !== undefined) {
		// 与数据文件损坏告警保持同一通道（stdout/stderr）：启动日志里必须可见，
		// 不能依赖宿主 logger 的输出级别。
		console.warn(schemaWarning);
	}
	else if (schemaStatus.kind === "fresh") {
		try {
			writeDataSchema(dataDir);
		}
		catch (error) {
			console.warn(`[prompt-scope] 写入数据版本标记失败：${String((error as Error).message)}`);
		}
	}
	const store = new PromptScopeStore(dataDir, config);

	// 尽早包装 tools.register：在注册发生点记录调用方插件入口，供「插件工具」页归属。
	// 早于本插件完成的注册由已安装包静态扫描与既有启发式兜底。
	const provenanceCapture = installToolProvenanceCapture(ctx);
	ctx.effect(() => () => provenanceCapture.dispose(), "prompt-scope: tool provenance capture");
	const forkSources = new ForkSourceTracker();
	installForkSourceCapture(ctx, forkSources);

	const runtime = new SessionRuntime({
		ctx,
		store,
		config,
		logger: ctx.logger,
		dataDir,
		toolProvenance: provenanceCapture.provenance,
		forkSources,
	});
	runtime.start();
	ctx.effect(() => () => runtime.dispose(), "prompt-scope: session runtime");

	const ops = createOpRegistry();
	registerStoreOps(ops, {
		dataDir,
		config,
		store,
		// 方案 / 作用域层 / 人设档案改动后，让运行中的会话重算派生注册
		// （未冻结的会话按实时合并，配置会立即变化）。
		onConfigChanged: () => runtime.refreshAllSkillCatalogs(),
	});
	registerRuntimeOps(ops, { runtime, config, store, dataDir });
	registerMarketOps(ops, { runtime, config, store, dataDir });

	ctx.inject(["connection"], (sctx) => {
		sctx.effect(() => {
			const connection = sctx.get("connection") as ConnectionLike | undefined;
			if (connection === undefined) return () => {};
			return registerRoute({
				connection,
				ops,
				logger: ctx.logger,
				info: () => ({
					version: PLUGIN_VERSION,
					dataDir,
					locked: config.locked,
					ops: ops.list(),
					// 诊断字段与宿主口径一致：存活会话 id（接管数见 overview.bound）。
					agents: runtime.liveAgents().map((agent) => String(agent.id)),
				}),
			});
		}, "prompt-scope: http route");
	});
}

export { Config };
