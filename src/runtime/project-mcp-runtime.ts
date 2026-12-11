/**
 * 项目 `.mcp.json` 的会话级运行时。
 *
 * 语义只有两个状态：
 * - 启动：工作区层允许这个项目 server 待命；自己不执行命令；
 * - 连接：在已启动的前提下，为当前会话挂载 mcp-client（此时才执行命令）。
 *
 * 继承工作区的会话：启动只读工作区，本会话只能连接/断开；显式选能力方案的会话：
 * 启动与连接合并成一个开关。文件内容变化后，绑定旧 hash 的状态整体失效。
 *
 * @module dsh-prompt-scope/runtime/project-mcp-runtime
 */
import { readFileSync, statSync } from "node:fs";
import type { Context } from "@deepseek-ai/cordis";
import type { Agent } from "@deepseek-ai/dsh-agent";
import * as McpClient from "@deepseek-ai/dsh-mcp-client";
import type { ConfigInput } from "@deepseek-ai/dsh-mcp-client";
import type { ProjectMcpLayerState } from "../store/types.ts";
import { workspaceKey } from "../shared.ts";
import type { LayerRecord, StoreLike } from "./types.ts";
import {
	PROJECT_MCP_MAX_BYTES,
	findProjectMcpFile,
	parseProjectMcp,
	type ProjectMcpDiscovery,
	type ProjectMcpItem,
} from "./project-mcp.ts";

/** 首轮等待连接/断开的较长时间；超时放行，后台继续。 */
export const PROJECT_MCP_AWAIT_MS = 15_000;

/** 会话如何使用项目 MCP：继承工作区，还是显式选能力方案。 */
export type ProjectMcpMode = "inherited" | "plan";

/** 已挂载的 mcp-client 实例。 */
interface MountedServer {
	/** Cordis fiber（PromiseLike），dispose 后工具卸载。 */
	fiber: { dispose: () => Promise<void> };
	/** 挂载时的配置：子代理继承时用同一套参数重放。 */
	config: ConfigInput;
}

/** 运行时依赖。 */
export interface ProjectMcpRuntimeDeps {
	/** 存储层（读作用域层与发现开关）。 */
	store: StoreLike;
	/** 日志。 */
	logger: { warn(message: string): void };
	/** 会话 cwd。 */
	cwdOf(agent: Agent): string;
	/** 当前会话可见的工具名（用于冲突检测与工具计数）。 */
	toolDefinitions(agent: Agent): readonly { name: string }[];
	/** 写入会话层的项目 MCP 状态；由 SessionRuntime 保留快照与冻结校验。 */
	saveSessionState(agent: Agent, state: ProjectMcpLayerState | undefined): void;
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
	/** 这个 server 在当前作用域是否已启动。 */
	started: boolean;
	/** 按启动与连接状态，当前会话是否应当连接它。 */
	shouldConnect: boolean;
	/** 当前会话是否真的挂上了 mcp-client。 */
	connected: boolean;
	/** 现在能否发起连接：继承会话要求工作区已启动；显式方案会话允许直接打开。 */
	canConnect: boolean;
}

/** 会话面板需要的完整视图。 */
export interface ProjectMcpView {
	/** 管理页的发现总开关。 */
	enabled: boolean;
	/** 继承工作区 / 显式选能力方案。 */
	mode: ProjectMcpMode;
	/** 会话 cwd。 */
	cwd: string;
	/** 找到的 `.mcp.json`。 */
	file?: string;
	/** 项目根。 */
	root?: string;
	/** 文件内容 hash。 */
	fileHash?: string;
	/** 连接/断开仍在进行。 */
	pending: boolean;
	/** 已保存状态绑定的文件内容与当前文件不一致，需要重新启动。 */
	stale: boolean;
	items: ProjectMcpViewItem[];
	error?: string;
}

/** 发现（或读取失败）的内部结果。 */
interface DiscoveryResult {
	cwd: string;
	discovery?: ProjectMcpDiscovery;
	error?: string;
}

/** 当前会话的项目 MCP 作用域状态。 */
interface ScopeState {
	mode: ProjectMcpMode;
	sessionLayer?: LayerRecord;
	sessionState?: ProjectMcpLayerState;
	workspaceState?: ProjectMcpLayerState;
	/** 工作区/会话状态绑定的文件与当前文件一致。 */
	workspaceFresh: boolean;
	sessionFresh: boolean;
	stale: boolean;
	started: Set<string>;
	shouldConnect: Set<string>;
}

/**
 * 项目 MCP 会话运行时。
 *
 * 持久状态全部在作用域层里：工作区层保存启动与默认连接，会话层保存本会话的连接覆盖；
 * 运行时只保留已挂载实例、失败原因与进行中的任务。
 */
export class ProjectMcpRuntime {
	private readonly mounted = new Map<Agent, Map<string, MountedServer>>();
	private readonly failures = new Map<Agent, Map<string, string>>();
	private readonly pending = new Map<Agent, Promise<void>>();
	private readonly deps: ProjectMcpRuntimeDeps;

	constructor(deps: ProjectMcpRuntimeDeps) {
		this.deps = deps;
	}

	/** 发现总开关；旧数据缺少该字段按关闭处理。 */
	private discoveryEnabled(): boolean {
		try {
			return this.deps.store.getSkillSettings()?.projectMcp.enabled ?? false;
		}
		catch (error) {
			this.deps.logger.warn(`[prompt-scope] 读取项目 MCP 设置失败：${errorMessage(error)}`);
			return false;
		}
	}

	/**
	 * 当前视图（不执行任何命令）。
	 *
	 * @param planId - 面板里尚未保存的方案选择：`undefined`＝按已保存的方案，
	 *   `null`＝继承，字符串＝显式方案。面板切方案时用它预览「保存后会看到的状态」，
	 *   否则已绑定方案的会话切回继承仍会显示显式方案的启动态。
	 */
	view(agent: Agent, planId?: string | null): ProjectMcpView {
		const enabled = this.discoveryEnabled();
		const found = this.discoveryOf(agent);
		const discovery = found.discovery;
		const override = planId === undefined ? undefined : planId === null ? "inherited" as const : "plan" as const;
		const state = discovery === undefined
			? {
				mode: override ?? (this.explicitPlan(agent) ? "plan" as const : "inherited" as const),
				stale: false,
				started: new Set<string>(),
				shouldConnect: new Set<string>(),
			}
			: this.scopeState(agent, discovery, override);
		if (discovery === undefined) {
			return {
				enabled,
				mode: state.mode,
				cwd: found.cwd,
				pending: this.pending.has(agent),
				stale: false,
				items: [],
				...(found.error === undefined ? {} : { error: found.error }),
			};
		}
		const mounted = this.mountedOf(agent);
		const failures = this.failuresOf(agent);
		const existing = this.existingServerNames(agent);
		const items = discovery.items.map((item): ProjectMcpViewItem => {
			const started = state.started.has(item.name);
			const shouldConnect = enabled && state.shouldConnect.has(item.name);
			// 按草稿方案预览时，真实挂着但「保存后不该连」的项要显示成未连接，
			// 否则切回继承后仍看到「已连接」，与保存后的结果不一致。
			const connected = mounted.has(item.name) && (override === undefined || shouldConnect);
			const base = {
				name: item.name,
				transport: item.transport,
				target: item.target,
				started,
				shouldConnect,
				connected,
				canConnect: false,
			};
			if (item.config === undefined) {
				return { ...base, status: "unsupported", ...(item.reason === undefined ? {} : { reason: item.reason }) };
			}
			if (existing.has(item.name)) {
				return { ...base, status: "conflict", reason: "宿主已注册同名 MCP server；请改名或改用官方连接器管理" };
			}
			if (connected) {
				return { ...base, canConnect: enabled, status: "connected", toolCount: this.toolCount(agent, item.name) };
			}
			const failure = failures.get(item.name);
			if (failure !== undefined) {
				return { ...base, canConnect: enabled && (state.mode === "plan" || started), status: "failed", reason: failure };
			}
			return {
				...base,
				canConnect: enabled && (state.mode === "plan" || started),
				status: "pending",
			};
		});
		return {
			enabled,
			mode: state.mode,
			cwd: found.cwd,
			file: discovery.file,
			root: discovery.root,
			fileHash: discovery.hash,
			pending: this.pending.has(agent),
			stale: state.stale,
			items,
			...(discovery.error === undefined ? {} : { error: discovery.error }),
		};
	}

	/**
	 * 按 cwd 只读发现（无 Agent 的层预演）。
	 *
	 * 不读任何层的启动/连接状态：层预演页用自己的草稿状态展示，这里只提供文件内容。
	 */
	viewForCwd(cwd: string): ProjectMcpView {
		const found = this.discoveryAt(cwd);
		const discovery = found.discovery;
		if (discovery === undefined) {
			return {
				enabled: this.discoveryEnabled(),
				mode: "inherited",
				cwd,
				pending: false,
				stale: false,
				items: [],
				...(found.error === undefined ? {} : { error: found.error }),
			};
		}
		return {
			enabled: this.discoveryEnabled(),
			mode: "inherited",
			cwd,
			file: discovery.file,
			root: discovery.root,
			fileHash: discovery.hash,
			pending: false,
			stale: false,
			items: discovery.items.map((item): ProjectMcpViewItem => ({
				name: item.name,
				transport: item.transport,
				target: item.target,
				status: item.config === undefined ? "unsupported" : "pending",
				...(item.config === undefined && item.reason !== undefined ? { reason: item.reason } : {}),
				started: false,
				shouldConnect: false,
				connected: false,
				canConnect: false,
			})),
			...(discovery.error === undefined ? {} : { error: discovery.error }),
		};
	}

	/**
	 * 显式连接：继承会话要求工作区已启动；显式方案会话会同时打开「启动+连接」。
	 */
	async connect(agent: Agent, names: readonly string[]): Promise<ProjectMcpView> {
		await this.pending.get(agent)?.catch(() => {});
		const found = this.discoveryOf(agent);
		const discovery = found.discovery;
		if (discovery === undefined) throw new Error(found.error ?? "未找到项目 .mcp.json");
		const state = this.scopeState(agent, discovery);
		const view = this.view(agent);
		if (!view.enabled) throw new Error("项目 MCP 发现开关未打开");
		const items = new Map(view.items.map((item) => [item.name, item]));
		for (const name of names) {
			const item = items.get(name);
			if (item === undefined) throw new Error(`项目里没有 server：${name}`);
			if (item.status === "unsupported") throw new Error(`项目 MCP ${name} 不支持当前 transport`);
			if (item.status === "conflict") throw new Error(item.reason ?? `项目 MCP ${name} 与宿主 server 冲突`);
			if (state.mode === "inherited" && !item.started) {
				throw new Error(`项目 MCP ${name} 未在工作区启动，当前会话不能连接`);
			}
		}
		const next = state.mode === "plan"
			? {
				root: discovery.root,
				fileHash: discovery.hash,
				started: [...new Set([...state.started, ...names])],
				connected: [...new Set([...state.shouldConnect, ...names])],
			}
			: {
				root: discovery.root,
				fileHash: discovery.hash,
				started: [] as string[],
				connected: [...new Set([...state.shouldConnect, ...names])],
			};
		this.deps.saveSessionState(agent, next);
		for (const name of names) {
			const item = discovery.items.find((candidate) => candidate.name === name);
			if (item !== undefined && !this.mountedOf(agent).has(name)) await this.mount(agent, item);
		}
		return this.view(agent);
	}

	/** 断开当前会话的 server；继承会话写本会话覆盖，显式方案会话同时关闭启动。 */
	async disconnect(agent: Agent, names: readonly string[]): Promise<ProjectMcpView> {
		await this.pending.get(agent)?.catch(() => {});
		const found = this.discoveryOf(agent);
		const discovery = found.discovery;
		if (discovery === undefined) return this.view(agent);
		const state = this.scopeState(agent, discovery);
		const drop = new Set(names);
		const next = {
			root: discovery.root,
			fileHash: discovery.hash,
			started: state.mode === "plan" ? [...state.started].filter((name) => !drop.has(name)) : [],
			connected: [...state.shouldConnect].filter((name) => !drop.has(name)),
		};
		this.deps.saveSessionState(agent, next);
		await this.unmount(agent, names);
		return this.view(agent);
	}

	/** 当前会话已挂载的项目 server 名。 */
	mountedNames(agent: Agent): string[] {
		return [...(this.mounted.get(agent)?.keys() ?? [])];
	}

	/**
	 * 该名字是不是当前会话已挂载的项目 server。
	 *
	 * 只看已挂载项：声明但未挂载（未连接、冲突、不支持）的名字没有工具，不能把同名
	 * 宿主 server 误判成项目 server。
	 */
	isProjectServer(agent: Agent, name: string): boolean {
		return this.mounted.get(agent)?.has(name) ?? false;
	}

	/**
	 * 按当前层配置同步会话：未冻结会话跟随工作区/会话状态连接或断开。
	 *
	 * 继承会话在工作区「启动+连接」后连上；只启动未连接时保持待命。
	 */
	sync(agent: Agent): void {
		if (this.isFrozen(agent)) return;
		this.runTask(agent, async () => {
			const view = this.view(agent);
			const desired = new Set(
				view.items
					.filter((item) => item.shouldConnect && item.canConnect && item.status !== "unsupported" && item.status !== "conflict")
					.map((item) => item.name),
			);
			const mounted = this.mountedNames(agent);
			await this.unmount(agent, mounted.filter((name) => !desired.has(name)));
			for (const item of view.items) {
				if (!desired.has(item.name) || mounted.includes(item.name)) continue;
				// 失败项不自动重试，避免每次配置刷新都反复执行坏命令；用户点连接时再试。
				if (this.failures.get(agent)?.has(item.name) === true) continue;
				await this.mount(agent, this.discoveryItem(item.name, view));
			}
		});
	}

	/** 冻结会话接管时按冻结时保存的状态恢复连接，不跟随上层后续变化。 */
	restore(agent: Agent): void {
		this.runTask(agent, async () => {
			// 旧版本冻结会话没有 projectMcp 状态；不能按工作区默认值在冻结后新建连接。
			const sessionLayer = this.readLayer("session", String(agent.id));
			if (sessionLayer?.frozenAt !== undefined && sessionLayer.overrides.projectMcp === undefined) return;
			const found = this.discoveryOf(agent);
			const discovery = found.discovery;
			if (discovery === undefined) return;
			const state = this.scopeState(agent, discovery);
			const desired = state.mode === "plan"
				? new Set([...state.started].filter((name) => state.shouldConnect.has(name)))
				: new Set([...state.shouldConnect].filter((name) => state.started.has(name)));
			for (const item of discovery.items) {
				if (!desired.has(item.name) || item.config === undefined) continue;
				if (this.existingServerNames(agent).has(item.name)) continue;
				if (!this.mountedOf(agent).has(item.name)) await this.mount(agent, item);
			}
		});
	}

	/**
	 * 冻结前把当前解析出的状态写回会话层，确保重启后恢复同一批连接。
	 */
	freezeState(agent: Agent): ProjectMcpLayerState | undefined {
		const found = this.discoveryOf(agent);
		const discovery = found.discovery;
		if (discovery === undefined) return undefined;
		const state = this.scopeState(agent, discovery);
		const connected = [...state.shouldConnect].filter((name) => state.started.has(name));
		return {
			root: discovery.root,
			fileHash: discovery.hash,
			started: state.mode === "plan" ? [...state.started] : [],
			connected,
		};
	}

	/**
	 * 子代理接管时继承父会话已挂载的项目 MCP。
	 *
	 * 父 Agent 运行时挂载的 mcp-client 工具不会沿 scope 链被子 Agent 看到；
	 * 这里把父已挂载的配置在子 Agent ctx 上重放。只复制已连接的项目 server。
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

	/** 等待进行中的连接/断开（首轮调用），超时后放行。 */
	async awaitPending(agent: Agent, timeoutMs = PROJECT_MCP_AWAIT_MS): Promise<void> {
		const task = this.pending.get(agent);
		if (task === undefined) return;
		let timer: ReturnType<typeof setTimeout> | undefined;
		try {
			await Promise.race([
				task.catch((error: unknown) => {
					this.deps.logger.warn(`[prompt-scope] 项目 MCP 同步失败：${errorMessage(error)}`);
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

	/** 后台执行一次同步任务；同一 Agent 同时只保留一个。 */
	private runTask(agent: Agent, run: () => Promise<void>): void {
		if (this.pending.has(agent)) return;
		const task = run()
			.catch((error: unknown) => {
				this.deps.logger.warn(`[prompt-scope] 项目 MCP 同步失败：${errorMessage(error)}`);
			})
			.finally(() => {
				this.pending.delete(agent);
			});
		this.pending.set(agent, task);
	}

	/** 挂载一个 server；失败记录原因。 */
	private async mount(agent: Agent, item: ProjectMcpItem | undefined): Promise<boolean> {
		if (item?.config === undefined) return false;
		const failures = this.failuresOf(agent);
		failures.delete(item.name);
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

	/** 断开并回收若干 server。 */
	private async unmount(agent: Agent, names: readonly string[]): Promise<void> {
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
	}

	/** 从视图里找回 discovery item（sync 用）。 */
	private discoveryItem(name: string, view: ProjectMcpView): ProjectMcpItem | undefined {
		const found = this.discoveryAt(view.cwd);
		return found.discovery?.items.find((item) => item.name === name);
	}

	/** 读取并计算当前作用域状态；`modeOverride` 让面板按尚未保存的方案预览。 */
	private scopeState(agent: Agent, discovery: ProjectMcpDiscovery, modeOverride?: ProjectMcpMode): ScopeState {
		const sessionLayer = this.readLayer("session", String(agent.id));
		const cwd = this.deps.cwdOf(agent);
		const workspaceLayer = this.readLayer("workspace", workspaceKey(cwd));
		const sessionState = sessionLayer?.overrides.projectMcp;
		const workspaceState = workspaceLayer?.overrides.projectMcp;
		const sessionFresh = freshState(sessionState, discovery);
		const workspaceFresh = freshState(workspaceState, discovery);
		const mode: ProjectMcpMode = modeOverride
			?? (sessionLayer?.planId !== null && sessionLayer?.planId !== undefined ? "plan" : "inherited");
		const sessionStarted = new Set<string>(sessionFresh ? sessionState!.started : []);
		const sessionConnected = new Set<string>(sessionFresh ? sessionState!.connected : []);
		const workspaceStarted = new Set<string>(workspaceFresh ? workspaceState!.started : []);
		const workspaceConnected = new Set<string>(workspaceFresh ? workspaceState!.connected : []);
		// 显式方案里「启动并连接」是一个开关：已连接的必然算已启动。保存时会做同样的
		// 归一化（见 SessionRuntime.preserveProjectMcp），预览必须一致，否则切方案时
		// 预览显示未启动、保存后却已启动。
		const started = mode === "plan"
			? new Set([...sessionStarted, ...sessionConnected])
			: workspaceStarted;
		const desired = mode === "plan"
			? sessionConnected
			: (sessionFresh ? sessionConnected : workspaceConnected);
		const shouldConnect = new Set([...desired].filter((name) => started.has(name)));
		const stale = mode === "plan"
			? sessionState !== undefined && !sessionFresh
			: (workspaceState !== undefined && !workspaceFresh) || (sessionState !== undefined && !sessionFresh);
		return {
			mode,
			...(sessionLayer === undefined ? {} : { sessionLayer }),
			...(sessionState === undefined ? {} : { sessionState }),
			...(workspaceState === undefined ? {} : { workspaceState }),
			workspaceFresh,
			sessionFresh,
			stale,
			started,
			shouldConnect,
		};
	}

	/** 会话是否显式选了能力方案（planId 非 null）。 */
	private explicitPlan(agent: Agent): boolean {
		const layer = this.readLayer("session", String(agent.id));
		return layer !== undefined && layer.planId !== null;
	}

	/** 会话是否已冻结。 */
	private isFrozen(agent: Agent): boolean {
		return this.readLayer("session", String(agent.id))?.frozenAt !== undefined;
	}

	/** 读取并解析项目文件；不抛错。 */
	private discoveryOf(agent: Agent): DiscoveryResult {
		return this.discoveryAt(this.deps.cwdOf(agent));
	}

	/** 按 cwd 读取并解析项目文件；不抛错。 */
	private discoveryAt(cwd: string): DiscoveryResult {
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

	/** 读取一层；失败按不存在处理。 */
	private readLayer(scope: "workspace" | "session", key: string): LayerRecord | undefined {
		try {
			return this.deps.store.getLayer(scope, key) ?? undefined;
		}
		catch (error) {
			this.deps.logger.warn(`[prompt-scope] 读取 ${scope} 层失败（${key}）：${errorMessage(error)}`);
			return undefined;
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

/** 状态存在且绑定的是当前这份文件。 */
function freshState(state: ProjectMcpLayerState | undefined, discovery: ProjectMcpDiscovery): boolean {
	return state !== undefined && state.root === discovery.root && state.fileHash === discovery.hash;
}

/** 错误转文本。 */
function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}
