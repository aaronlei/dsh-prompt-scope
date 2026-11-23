/**
 * 按会话挂载用户追加的 MCP server。
 *
 * 宿主的 MCP server 来自 profile 配置，装载后对所有会话生效；本插件要支持
 * 「只有这个会话用这个 server」，就得在**该 agent 的 scope** 里挂载 `mcp-client`。
 * 已实测该做法可行：工具只出现在挂载会话的 `tools.definitions(agent)` 里，
 * 其他会话与 global 视图都看不到，`mcp:<server>` 段同样按会话隔离。
 *
 * 两个约束：
 *  - `serverName` 加固定前缀，避免与宿主已注册的 server 重名（同一 scope 内重名会抛错）；
 *  - `failOnStartupError: false`，用户配置的 server 可能暂时连不上，不能因此让会话创建失败。
 *
 * @module dsh-prompt-scope/runtime/mcp-mount
 */
import type { Agent } from "@deepseek-ai/dsh-agent";
import type { Context } from "@deepseek-ai/cordis";
import type { McpFileServer } from "./mcp-files.ts";

/** 挂载名前缀：确保不与宿主的 server 名冲突。 */
export const MOUNT_PREFIX = "ps-";

/** 挂载名上限：`mcp-client` 要求 1..32 字符，留出前缀长度。 */
const MAX_MOUNT_NAME = 32;

/**
 * 追加配置里的 server 是否应在某会话挂载。
 *
 * 与宿主 server 的"白名单为空=全部启用"**相反**：追加项是用户自己加的，
 * 默认一律不启用，必须在该会话的 `mcp.servers` 里显式列出才挂载。
 * 否则加一个配置文件就会悄悄挂到所有会话上。
 *
 * @param enabledServers - 该会话生效的 `mcp.servers` 名单。
 * @param name - 配置文件里的 server 名。
 */
export function shouldMountExtraServer(enabledServers: readonly string[], name: string): boolean {
	return enabledServers.includes(name);
}

/** 一个已挂载的 server 的运行状态。 */
export interface McpMountStatus {
	/** 文件里的原始 server 名。 */
	name: string;
	/** 实际注册到 scope 的 server 名（带前缀）。 */
	mountName: string;
	/** 来自哪个配置文件。 */
	file: string;
	/** 挂载是否成功。 */
	mounted: boolean;
	/** 失败原因。 */
	error?: string;
}

/**
 * 把文件里的 server 名转成挂载名。
 *
 * 前缀保证不与宿主重名；超长时截断，但保留前缀以便识别来源。
 *
 * @param name - 文件里的 server 名。
 * @returns `ps-` 前缀的挂载名。
 */
export function mountNameOf(name: string): string {
	const candidate = `${MOUNT_PREFIX}${name.replace(/[^A-Za-z0-9_-]/gu, "-")}`;
	return candidate.slice(0, MAX_MOUNT_NAME);
}

/** 一个会话的挂载集合。 */
export interface McpMountHandle {
	/** 当前挂载状态快照。 */
	status(): McpMountStatus[];
	/**
	 * 同步到期望的 server 列表：新增的挂载、消失的卸载、名字未变的保留连接。
	 *
	 * @param servers - 当前应当挂载的 server。
	 */
	sync(servers: readonly McpFileServer[]): Promise<void>;
	/** 卸载全部并释放 scope。 */
	dispose(): Promise<void>;
}

/**
 * 为一个 agent 创建挂载集合。
 *
 * @param ctx - 宿主上下文（用于加载 `mcp-client`）。
 * @param agent - 目标会话。
 * @returns 挂载句柄；调用方负责在会话结束时 `dispose()`。
 */
export function createMcpMounts(ctx: Context, agent: Agent): McpMountHandle {
	/** 已挂载项：mountName → { server, disposer }。 */
	const mounted = new Map<string, { server: McpFileServer; dispose: () => Promise<void> }>();
	const statuses = new Map<string, McpMountStatus>();
	/** 串行队列：保证同一时刻只有一次 sync 在改动挂载集合。 */
	let queue: Promise<void> = Promise.resolve();

	const disposeOne = async (mountName: string): Promise<void> => {
		const entry = mounted.get(mountName);
		if (entry === undefined) return;
		mounted.delete(mountName);
		statuses.delete(mountName);
		try {
			await entry.dispose();
		}
		catch {
			/* 卸载失败不阻断后续同步；连接随 scope 释放一并回收。 */
		}
	};

	const mountOne = async (server: McpFileServer): Promise<void> => {
		const mountName = mountNameOf(server.name);
		const status: McpMountStatus = {
			name: server.name,
			mountName,
			file: server.file,
			mounted: false,
		};
		statuses.set(mountName, status);
		try {
			const mod = await loadMcpClient();
			const config = { ...server.config, serverName: mountName, failOnStartupError: false };
			// 关键：在 agent 的 ctx 上挂载，注册落在该 agent 的 scope，对其他会话不可见。
			const forked = await agent.ctx.plugin(mod as never, config as never);
			mounted.set(mountName, { server, dispose: async () => { await forked.dispose(); } });
			status.mounted = true;
		}
		catch (error) {
			status.error = describeError(error);
		}
	};

	/** 把挂载集合调整到目标状态。 */
	const apply = async (servers: readonly McpFileServer[]): Promise<void> => {
		const desired = new Map(servers.map((server) => [mountNameOf(server.name), server]));
		// 先卸载不再需要的，再挂新的；同名且配置未变的保留现有连接。
		for (const mountName of [...mounted.keys()]) {
			if (!desired.has(mountName)) await disposeOne(mountName);
		}
		for (const [mountName, server] of desired) {
			const existing = mounted.get(mountName);
			if (existing !== undefined) {
				if (sameConfig(existing.server, server)) continue;
				await disposeOne(mountName);
			}
			await mountOne(server);
		}
	};

	return {
		status: () => [...statuses.values()].sort((left, right) => left.name.localeCompare(right.name)),

		sync(servers) {
			// 串行化：refresh 可能被连续触发（保存设置、配置变更、多个监听器），
			// 并发执行会重复挂载同名 server，`mcp-client` 会因此抛「已在用」。
			const run = queue.then(() => apply(servers));
			// 队列本身不能因为一次失败而中断，否则后续同步永远不会执行。
			queue = run.catch(() => {});
			return run;
		},

		async dispose() {
			for (const mountName of [...mounted.keys()]) await disposeOne(mountName);
			statuses.clear();
		},
	};
}

/**
 * 解析并加载 `mcp-client` 插件。
 *
 * 它是宿主的可选插件，且不随包提供类型声明，因此按运行时依赖处理：
 * 直接 `import` 会要求构建期依赖，改为按需解析。解析基准与技能根一致——
 * 不能用 `process.cwd()`，web 实例的 cwd 是任意用户目录。
 */
async function loadMcpClient(): Promise<{ default?: unknown; apply?: unknown } & Record<string, unknown>> {
	const { createRequire } = await import("node:module");
	const { realpathSync } = await import("node:fs");
	const { fileURLToPath, pathToFileURL } = await import("node:url");
	const { dirname, join } = await import("node:path");
	const bases: string[] = [];
	const configured = process.env.DSH_INSTALL_DIR?.trim();
	if (configured !== undefined && configured !== "") bases.push(configured);
	const entry = process.argv[1];
	if (entry !== undefined && entry !== "") {
		try { bases.push(realpathSync(entry)); }
		catch { /* 入口不可读时跳过。 */ }
	}
	bases.push(fileURLToPath(import.meta.url));
	const tried: string[] = [];
	for (const base of bases) {
		try {
			const require = createRequire(base);
			const manifest = require.resolve("@deepseek-ai/dsh-mcp-client/package.json");
			return await import(pathToFileURL(join(dirname(manifest), "lib", "index.js")).href) as Record<string, unknown>;
		}
		catch {
			tried.push(base);
		}
	}
	throw new Error(
		`无法加载 @deepseek-ai/dsh-mcp-client（已尝试：${tried.join("、")}）`,
	);
}

/** 把任意抛出值转成可读文本；Cordis 的插件错误有时不是 Error 实例。 */
function describeError(error: unknown): string {
	if (error instanceof Error) return error.message || error.name;
	if (typeof error === "string") return error;
	if (error === null) return "null";
	if (typeof error === "object") {
		const record = error as Record<string, unknown>;
		if (typeof record.message === "string" && record.message !== "") return record.message;
		try {
			return JSON.stringify(record);
		}
		catch {
			return Object.prototype.toString.call(error);
		}
	}
	return String(error);
}

/** 比较两份配置是否等价（按 JSON 序列化，字段顺序稳定）。 */
function sameConfig(left: McpFileServer, right: McpFileServer): boolean {
	if (left.file !== right.file) return false;
	try {
		return JSON.stringify(left.config) === JSON.stringify(right.config);
	}
	catch {
		return false;
	}
}
