/**
 * Skills 市场 HTTP op：列出已安装技能、浏览来源目录、安装与卸载。
 *
 * 来源列表本身存放在 `settings.json` 的 `skillMarkets` 字段，通过现有的
 * `settings.get` / `settings.save` 读写；这里只负责目录与安装动作。
 *
 * @module dsh-prompt-scope/runtime/market-ops
 */
import type { Config } from "../config.ts";
import { OpError, type OpRegistry } from "../http.ts";
import { mergeDefaultSkillMarkets, type SkillMarketSource } from "../skill-market-source.ts";
import { resetSkillCache } from "./openai-skills.ts";
import { SkillMarketService } from "./skill-market.ts";
import type { StoreLike } from "./types.ts";

/** 市场 op 依赖。 */
export interface MarketOpDeps {
	/** 插件数据目录（安装目录与安装记录都位于其下）。 */
	dataDir: string;
	/** 插件配置（只读开关与备份份数）。 */
	config: Config;
	/** 存储层（读取 `skillMarkets` 来源列表）。 */
	store: StoreLike;
	/** 会话运行时：安装/卸载后刷新技能目录与客户端缓存。 */
	runtime: { refreshAllSkillCatalogs(): void };
	/** 测试可注入的 fetch；缺省使用全局 fetch。 */
	fetchImpl?: typeof fetch;
}

/** 读取可选字符串参数。 */
function readString(
	args: Record<string, unknown>,
	key: string,
	options: { required?: boolean; max?: number } = {},
): string | undefined {
	const value = args[key];
	if (value === undefined || value === null) {
		if (options.required === true) throw new OpError("bad-request", `缺少参数 ${key}`);
		return undefined;
	}
	if (typeof value !== "string") throw new OpError("bad-request", `参数 ${key} 必须是字符串`);
	if (value.length > (options.max ?? 4096)) throw new OpError("bad-request", `参数 ${key} 过长`);
	return value;
}

/** 读取可选布尔参数。 */
function readBoolean(args: Record<string, unknown>, key: string): boolean | undefined {
	const value = args[key];
	if (value === undefined || value === null) return undefined;
	if (typeof value !== "boolean") throw new OpError("bad-request", `参数 ${key} 必须是布尔值`);
	return value;
}

/** 读取可选的 1 起页码。 */
function readPage(args: Record<string, unknown>): number | undefined {
	const value = args.page;
	if (value === undefined || value === null) return undefined;
	if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 100_000) {
		throw new OpError("bad-request", "参数 page 必须是 1..100000 的整数");
	}
	return value;
}

/** 读取可选每页条数（1..200）。 */
function readPageSize(args: Record<string, unknown>): number | undefined {
	const value = args.pageSize;
	if (value === undefined || value === null) return undefined;
	if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 200) {
		throw new OpError("bad-request", "参数 pageSize 必须是 1..200 的整数");
	}
	return value;
}

/** 读取已保存的市场来源；找不到时抛 not-found。 */
function findSource(store: StoreLike, sourceId: string): SkillMarketSource {
	let sources: SkillMarketSource[] = [];
	try {
		sources = mergeDefaultSkillMarkets(store.getSkillSettings()?.skillMarkets ?? []);
	}
	catch {
		sources = [];
	}
	const source = sources.find((item) => item.id === sourceId);
	if (source === undefined) throw new OpError("not-found", `技能市场来源不存在：${sourceId}`);
	return source;
}

/**
 * 注册 Skills 市场 op。
 *
 * @param registry - 共享 op 注册表。
 * @param deps - 数据目录、配置、存储与会话运行时。
 */
export function registerMarketOps(registry: OpRegistry, deps: MarketOpDeps): void {
	const { config, store, runtime } = deps;
	const service = new SkillMarketService({
		dataDir: deps.dataDir,
		maxBackups: config.maxBackups,
		fetchImpl: deps.fetchImpl,
	});
	const assertWritable = (): void => {
		if (config.locked) throw new OpError("locked", "插件处于只读模式（locked=true），写操作被拒绝");
	};

	registry.register("market.installed", () => {
		// 来源改名后安装记录里仍是旧名称；按当前来源列表刷新展示名（来源 id 不因改名变化）。
		let sources: SkillMarketSource[] = [];
		try {
		sources = mergeDefaultSkillMarkets(store.getSkillSettings()?.skillMarkets ?? []);
		}
		catch {
			sources = [];
		}
		const names = new Map(sources.map((source) => [source.id, source.name]));
		const items = service.listInstalled().map((item) => {
			const name = item.sourceId === undefined ? undefined : names.get(item.sourceId);
			return name === undefined ? item : { ...item, sourceName: name };
		});
		return { items };
	});

	registry.register("market.catalog", async (args) => {
		const sourceId = readString(args, "sourceId", { required: true, max: 100 })!;
		const source = findSource(store, sourceId);
		const query = readString(args, "query", { max: 200 });
		const page = readPage(args);
		const pageSize = readPageSize(args);
		const refresh = readBoolean(args, "refresh") === true;
		const catalog = await service.catalog(source, {
			...(query === undefined ? {} : { query }),
			...(page === undefined ? {} : { page }),
			...(pageSize === undefined ? {} : { pageSize }),
			...(refresh ? { refresh: true } : {}),
		});
		return { source, ...catalog };
	});

	registry.register("market.detail", async (args) => {
		const sourceId = readString(args, "sourceId", { required: true, max: 100 })!;
		const skillId = readString(args, "skillId", { required: true, max: 1024 })!;
		const source = findSource(store, sourceId);
		const detail = await service.detail(source, skillId);
		return { ...detail };
	});

	registry.register("market.install", async (args) => {
		assertWritable();
		const sourceId = readString(args, "sourceId", { required: true, max: 100 })!;
		const skillId = readString(args, "skillId", { required: true, max: 1024 })!;
		const overwrite = readBoolean(args, "overwrite") === true;
		const source = findSource(store, sourceId);
		const item = await service.install(source, skillId, { overwrite });
		resetSkillCache();
		runtime.refreshAllSkillCatalogs();
		return { item };
	});

	registry.register("market.uninstall", async (args) => {
		assertWritable();
		const name = readString(args, "name", { required: true, max: 100 })!;
		await service.uninstall(name);
		resetSkillCache();
		runtime.refreshAllSkillCatalogs();
		return { ok: true };
	});
}
