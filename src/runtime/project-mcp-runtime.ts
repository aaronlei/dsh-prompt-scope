/**
 * 项目 `.mcp.json` 的会话级运行时。
 *
 * 职责：按会话 cwd 发现项目声明；管理「显式确认后挂载」的 mcp-client 实例；
 * 处理自动连接（仅限已信任且文件未变化）、首轮等待、断开与回收。
 *
 * 安全边界：
 *   - 发现本身不执行任何命令；只有 `connect()`（用户操作）或已信任项目的
 *     `autoConnect()` 才会挂载；
 *   - 挂载点是 `agent.ctx`（Agent scope），随 Agent 销毁自动卸载；
 *   - 冲突（宿主已有同名 server 的工具）与不支持项（sse、${...}）不挂载。
 *
 * @module dsh-prompt-scope/runtime/project-mcp-runtime
 */
import { readFileSync, statSync } from "node:fs";
import type { Context } from "@deepseek-ai/cordis";
import type { Agent } from "@deepseek-ai/dsh-agent";
import * as McpClient from "@deepseek-ai/dsh-mcp-client";
import type { ConfigInput } from "@deepseek-ai/dsh-mcp-client";
import type { ProjectMcpSettings } from "../store/types.ts";
import type { StoreLike } from "./types.ts";
import {
	PROJECT_MCP_MAX_BYTES,
	findProjectMcpFile,
	parseProjectMcp,
	type ProjectMcpDiscovery,
	type ProjectMcpItem,
} from "./project-mcp.ts";

/** 首轮等待自动连接的最长时间；超时放行，连接在后台继续。 */
export const PROJECT_MCP_AWAIT_MS = 15_000;

/** 已挂载的 mcp-client 实例。 */
interface MountedServer {
	/** Cordis fiber（PromiseLike），dispose 后工具卸载。 */
	fiber: { dispose: () => Promise<void> };
	/** 挂载时的配置：子代理继承时用同一套参数重放。 */
	config: ConfigInput;
}

/** 运行时依赖。 */
export interface ProjectMcpRuntimeDeps {
	/** 存储层（读设置、写信任记录）。 */
	store: StoreLike;
	/** 日志。 */
	logger: { warn(message: string): void };
	/** 会话 cwd。 */
	cwdOf(agent: Agent): string;
	/** 当前会话可见的工具名（用于冲突检测与工具计数）。 */
	toolDefinitions(agent: Agent): readonly { name: string }[];
}

/** 一个发现项的运行时状态。 */
export interface ProjectMcpViewItem {
	name: string;
	transport: "stdio" | "streamable-http";
	target: string;
	status: "pending" | "connected" | "failed" | "unsupported" | "conflict";
	reason?: string;
	/** 已连接时的工具数。 */
	toolCount?: number;
	/** 当前文件里该 server 是否已被信任（下次会话自动连接）。 */
	trusted: boolean;
}

/** 会话面板需要的完整视图。 */
export interface ProjectMcpView {
	/** 管理页开关。 */
	enabled: boolean;
	/** 会话 cwd。 */
	cwd: string;
	/** 找到的 `.mcp.json`。 */
	file?: string;
	/** 项目根。 */
	root?: string;
	/** 文件内容 hash。 */
	fileHash?: string;
	/** 当前文件是否整体处于信任状态。 */
	trusted: boolean;
	/** 自动连接仍在进行。 */
	pending: boolean;
	items: ProjectMcpViewItem[];
	error?: string;
}

/** 发现（或读取失败）的内部结果。 */
interface DiscoveryResult {
	cwd: string;
	discovery?: ProjectMcpDiscovery;
	error?: string;
}

/**
 * 项目 MCP 会话运行时。
 *
 * 纯内存状态：挂载表、失败原因、进行中的自动连接；持久状态只有 settings.json
 * 的 `projectMcp`（开关与信任记录）。
 */
export class ProjectMcpRuntime {
	private readonly mounted = new Map<Agent, Map<string, MountedServer>>();
	private readonly failures = new Map<Agent, Map<string, string>>();
	private readonly pending = new Map<Agent, Promise<void>>();
	private readonly deps: ProjectMcpRuntimeDeps;

	constructor(deps: ProjectMcpRuntimeDeps) {
		this.deps = deps;
	}

	/** 读取设置；旧数据按关闭处理。 */
	projectSettings(): ProjectMcpSettings {
		const settings = this.deps.store.getSkillSettings();
		return settings?.projectMcp ?? { enabled: false, trusted: [] };
	}

	/** 当前视图（不执行任何命令）。 */
	view(agent: Agent): ProjectMcpView {
		const settings = this.projectSettings();
		const found = this.discoveryOf(agent);
		const discovery = found.discovery;
		if (discovery === undefined) {
			return {
				enabled: settings.enabled,
				cwd: found.cwd,
				trusted: false,
				pending: this.pending.has(agent),
				items: [],
				...(found.error === undefined ? {} : { error: found.error }),
			};
		}
		const trusted = this.trustedServers(settings, discovery);
		const mounted = this.mountedOf(agent);
		const failures = this.failuresOf(agent);
		const existing = this.existingServerNames(agent);
		const items = discovery.items.map((item): ProjectMcpViewItem => {
			const base = {
				name: item.name,
				transport: item.transport,
				target: item.target,
				trusted: trusted.has(item.name),
			};
			if (item.config === undefined) return { ...base, status: "unsupported", ...(item.reason === undefined ? {} : { reason: item.reason }) };
			if (mounted.has(item.name)) {
				return { ...base, status: "connected", toolCount: this.toolCount(agent, item.name) };
			}
			const failure = failures.get(item.name);
			if (failure !== undefined) return { ...base, status: "failed", reason: failure };
			if (existing.has(item.name)) {
				return { ...base, status: "conflict", reason: "宿主已注册同名 MCP server；请在官方连接器里管理，或在 .mcp.json 里改名" };
			}
			return { ...base, status: "pending" };
		});
		return {
			enabled: settings.enabled,
			cwd: found.cwd,
			file: discovery.file,
			root: discovery.root,
			fileHash: discovery.hash,
			trusted: trusted.size > 0,
			pending: this.pending.has(agent),
			items,
			...(discovery.error === undefined ? {} : { error: discovery.error }),
		};
	}

	/**
	 * 显式连接选中的 server（用户操作）。
	 *
	 * 成功的项会写入信任记录（按 root + 文件 hash），下次会话自动连接。
	 * 连接失败不抛错，写入失败原因后由视图展示。
	 */
	async connect(agent: Agent, names: readonly string[]): Promise<ProjectMcpView> {
		const found = this.discoveryOf(agent);
		if (found.discovery === undefined) throw new Error(found.error ?? "未找到项目 .mcp.json");
		const wanted = new Set(names);
		const succeeded: string[] = [];
		for (const item of found.discovery.items) {
			if (!wanted.has(item.name) || item.config === undefined) continue;
			if (this.mountedOf(agent).has(item.name)) {
				succeeded.push(item.name);
				continue;
			}
			if (await this.mount(agent, item)) succeeded.push(item.name);
		}
		await this.rememberTrust(found.discovery, succeeded);
		return this.view(agent);
	}

	/** 断开当前会话已连接的 server（不撤销项目信任）。 */
	async disconnect(agent: Agent, names: readonly string[]): Promise<ProjectMcpView> {
		const mounted = this.mountedOf(agent);
		for (const name of names) {
			const entry = mounted.get(name);
			if (entry === undefined) continue;
			mounted.delete(name);
			try {
				await entry.fiber.dispose();
			}
			catch (error) {
				this.deps.logger.warn(`[prompt-scope] 项目 MCP ${name} 断开失败：${errorMessage(error)}`);
			}
			this.failuresOf(agent).delete(name);
		}
		return this.view(agent);
	}

	/**
	 * 撤销当前项目的信任（不强制断开当前会话）。
	 *
	 * @returns 撤销后的视图。
	 */
	forgetProject(agent: Agent): ProjectMcpView {
		const found = this.discoveryOf(agent);
		const discovery = found.discovery;
		if (discovery === undefined) return this.view(agent);
		const settings = this.projectSettings();
		const trusted = settings.trusted.filter((entry) => entry.root !== discovery.root);
		this.deps.store.saveSkillSettings({ projectMcp: { trusted } });
		return this.view(agent);
	}

	/**
	 * 接管时按开关 + 信任自动连接；只启动后台任务，不阻塞接管。
	 *
	 * 首轮请求由 {@link awaitPending} 等待（带超时）。
	 */
	autoConnect(agent: Agent): void {
		if (this.pending.has(agent)) return;
		const settings = this.projectSettings();
		if (!settings.enabled) return;
		const found = this.discoveryOf(agent);
		if (found.discovery === undefined) return;
		const trusted = this.trustedServers(settings, found.discovery);
		if (trusted.size === 0) return;
		const targets = found.discovery.items.filter((item) => trusted.has(item.name) && item.config !== undefined);
		if (targets.length === 0) return;
		const task = (async (): Promise<void> => {
			for (const item of targets) {
				if (this.mountedOf(agent).has(item.name)) continue;
				await this.mount(agent, item);
			}
		})().finally(() => {
			this.pending.delete(agent);
		});
		this.pending.set(agent, task);
	}

	/**
	 * 子代理接管时继承父会话已挂载的项目 MCP。
	 *
	 * DSH 的 Agent scope 是 loop 层的兄弟（`createScope(loopCtx, agent)`），父 Agent
	 * 运行时挂载的 mcp-client 工具不会沿 scope 链被子 Agent 看到；这里把父已挂载的
	 * 配置在子 Agent ctx 上重放。只复制已确认连接的项目 server，不重新发现、不写信任。
	 * 父会话的自动连接仍在进行时先等它完成。
	 *
	 * @param parent - 父会话 Agent。
	 * @param child - 子代理 Agent。
	 */
	inherit(parent: Agent, child: Agent): void {
		if (this.pending.has(child)) return;
		const parentMounted = this.mounted.get(parent);
		const parentPending = this.pending.get(parent);
		if ((parentMounted === undefined || parentMounted.size === 0) && parentPending === undefined) return;
		const task = (async (): Promise<void> => {
			if (parentPending !== undefined) await parentPending.catch(() => {});
			const mounted = this.mounted.get(parent);
			if (mounted === undefined) return;
			for (const [name, entry] of mounted) {
				if (this.mountedOf(child).has(name)) continue;
				if (this.existingServerNames(child).has(name)) {
					this.failuresOf(child).set(name, "宿主已注册同名 MCP server，未继承父会话的项目 server");
					continue;
				}
				try {
					const agentCtx = child.ctx as unknown as Context;
					const fiber = agentCtx.plugin(McpClient, entry.config);
					await fiber;
					this.mountedOf(child).set(name, { fiber, config: entry.config });
				}
				catch (error) {
					this.failuresOf(child).set(name, errorMessage(error));
					this.deps.logger.warn(`[prompt-scope] 子代理继承项目 MCP ${name} 失败：${errorMessage(error)}`);
				}
			}
		})().finally(() => {
			this.pending.delete(child);
		});
		this.pending.set(child, task);
	}

	/** 等待进行中的自动连接（首轮调用），超时后放行。 */
	async awaitPending(agent: Agent, timeoutMs = PROJECT_MCP_AWAIT_MS): Promise<void> {
		const task = this.pending.get(agent);
		if (task === undefined) return;
		let timer: ReturnType<typeof setTimeout> | undefined;
		try {
			await Promise.race([
				task.catch((error: unknown) => {
					this.deps.logger.warn(`[prompt-scope] 项目 MCP 自动连接失败：${errorMessage(error)}`);
				}),
				new Promise<void>((resolve) => {
					timer = setTimeout(resolve, timeoutMs);
					timer.unref?.();
				}),
			]);
		}
		finally {
			if (timer !== undefined) clearTimeout(timer);
		}
	}

	/** 会话回收：释放所有挂载实例（Agent ctx 销毁也会自动释放，这里清内存表）。 */
	async disposeAgent(agent: Agent): Promise<void> {
		const mounted = this.mounted.get(agent);
		this.mounted.delete(agent);
		this.failures.delete(agent);
		this.pending.delete(agent);
		if (mounted === undefined) return;
		for (const [name, entry] of mounted) {
			try {
				await entry.fiber.dispose();
			}
			catch (error) {
				this.deps.logger.warn(`[prompt-scope] 回收项目 MCP ${name} 失败：${errorMessage(error)}`);
			}
		}
	}

	/** 挂载一个 server；失败记录原因并返回 false。 */
	private async mount(agent: Agent, item: ProjectMcpItem): Promise<boolean> {
		if (item.config === undefined) return false;
		const failures = this.failuresOf(agent);
		failures.delete(item.name);
		// 与宿主已注册的同名 server 不挂载：工具名会重叠，近层遮蔽会让用户以为
		// 项目配置生效、实际排查不到来源。改名或在官方连接器里管理。
		if (this.existingServerNames(agent).has(item.name)) {
			failures.set(item.name, "宿主已注册同名 MCP server；请改名或改用官方连接器管理");
			return false;
		}
		try {
			const agentCtx = agent.ctx as unknown as Context;
			const fiber = agentCtx.plugin(McpClient, item.config);
			await fiber;
			this.mountedOf(agent).set(item.name, { fiber, config: item.config });
			return true;
		}
		catch (error) {
			failures.set(item.name, errorMessage(error));
			this.deps.logger.warn(`[prompt-scope] 项目 MCP ${item.name} 连接失败：${errorMessage(error)}`);
			return false;
		}
	}

	/** 合并写入信任记录（root + fileHash + 成功连接的 server）。 */
	private async rememberTrust(discovery: ProjectMcpDiscovery, names: readonly string[]): Promise<void> {
		if (names.length === 0) return;
		const settings = this.projectSettings();
		const trusted = [...settings.trusted];
		const index = trusted.findIndex((entry) => entry.root === discovery.root && entry.fileHash === discovery.hash);
		if (index >= 0) {
			const merged = [...new Set([...trusted[index]!.servers, ...names])];
			trusted[index] = { ...trusted[index]!, servers: merged };
		}
		else {
			trusted.push({ root: discovery.root, fileHash: discovery.hash, servers: [...new Set(names)] });
		}
		this.deps.store.saveSkillSettings({ projectMcp: { trusted } });
	}

	/** 当前文件已信任的 server 名（root + hash 精确匹配；文件变化后旧记录不生效）。 */
	private trustedServers(settings: ProjectMcpSettings, discovery: ProjectMcpDiscovery): Set<string> {
		const entry = settings.trusted.find((item) => item.root === discovery.root && item.fileHash === discovery.hash);
		return new Set(entry?.servers ?? []);
	}

	/** 读取并解析项目文件；不抛错。 */
	private discoveryOf(agent: Agent): DiscoveryResult {
		const cwd = this.deps.cwdOf(agent);
		let file: string | undefined;
		try {
			file = findProjectMcpFile(cwd);
		}
		catch (error) {
			return { cwd, error: `查找 .mcp.json 失败：${errorMessage(error)}` };
		}
		if (file === undefined) return { cwd };
		try {
			const stat = statSync(file);
			if (!stat.isFile()) return { cwd, error: `.mcp.json 不是普通文件：${file}` };
			if (stat.size > PROJECT_MCP_MAX_BYTES) {
				return { cwd, error: `.mcp.json 超过 ${String(Math.round(PROJECT_MCP_MAX_BYTES / 1024))}KB，已跳过：${file}` };
			}
			return { cwd, discovery: parseProjectMcp(readFileSync(file, "utf8"), file, cwd) };
		}
		catch (error) {
			return { cwd, error: `读取 .mcp.json 失败：${errorMessage(error)}` };
		}
	}

	/** 该 Agent 已挂载的表。 */
	private mountedOf(agent: Agent): Map<string, MountedServer> {
		let mounted = this.mounted.get(agent);
		if (mounted === undefined) {
			mounted = new Map();
			this.mounted.set(agent, mounted);
		}
		return mounted;
	}

	/** 该 Agent 的失败记录表。 */
	private failuresOf(agent: Agent): Map<string, string> {
		let failures = this.failures.get(agent);
		if (failures === undefined) {
			failures = new Map();
			this.failures.set(agent, failures);
		}
		return failures;
	}

	/** 会话视图里已有的真实 MCP server 名（冲突检测；不含本插件刚挂载的）。 */
	private existingServerNames(agent: Agent): Set<string> {
		const mounted = this.mountedOf(agent);
		const names = new Set<string>();
		for (const definition of this.deps.toolDefinitions(agent)) {
			if (!definition.name.startsWith("mcp__")) continue;
			const rest = definition.name.slice("mcp__".length);
			const separator = rest.indexOf("__");
			if (separator <= 0) continue;
			const server = rest.slice(0, separator);
			if (!mounted.has(server)) names.add(server);
		}
		return names;
	}

	/** 某个项目 server 当前注册的工具数。 */
	private toolCount(agent: Agent, name: string): number {
		const prefix = `mcp__${name}__`;
		return this.deps.toolDefinitions(agent).filter((definition) => definition.name.startsWith(prefix)).length;
	}
}

/** 错误转文本。 */
function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}
