/**
 * 普通会话分叉的来源捕获。
 *
 * DSH 的普通 fork 不把来源写进 session header（`parentSession` 只留给子 agent / side /
 * rewind），但 fork 创建子 Session 时，`sessionData.create()` 会带上 `parentSource`。
 * 这里包装运行中的 `sessionData.create`，在子 Session 落库后记下「子会话 → 父会话」，
 * 供 `agent/created` 接管时复制父会话层。包装方式与 `tool-provenance.ts` 包装
 * `tools.register` 一致，只影响包装之后的创建。
 *
 * @module dsh-prompt-scope/runtime/fork-lineage
 */
import type { Context } from "@deepseek-ai/cordis";

/** Cordis 可追踪代理上指向原服务实例的符号。 */
const ORIGINAL: symbol = Symbol.for("cordis.original");

/** 未消费的 fork 来源保留时间；会话创建失败时条目靠这个过期清理。 */
const FORK_SOURCE_TTL_MS = 5 * 60_000;

/** 一次 `sessionData.create` 调用里声明的 fork 来源。 */
interface ForkCreateSource {
	childId: string;
	parentSessionId: string;
}

/**
 * 已 fork、尚未接管的子会话 → 父会话。
 *
 * DSH 普通 fork 的子会话在 `agent/created` 时没有 header 来源；本表保存
 * `sessionData.create` 传入的 `parentSource`，接管时一次性消费。
 */
export class ForkSourceTracker {
	private readonly entries = new Map<string, { parentSessionId: string; at: number }>();
	private readonly ttlMs: number;

	constructor(ttlMs: number = FORK_SOURCE_TTL_MS) {
		this.ttlMs = ttlMs;
	}

	/** 记录一个子会话的父会话。 */
	remember(childId: string, parentSessionId: string, now: number = Date.now()): void {
		this.prune(now);
		if (childId === "" || parentSessionId === "" || childId === parentSessionId) return;
		this.entries.set(childId, { parentSessionId, at: now });
	}

	/** 取出并删除一个子会话的父会话；过期条目按未记录处理。 */
	take(childId: string, now: number = Date.now()): string | undefined {
		this.prune(now);
		const entry = this.entries.get(childId);
		if (entry === undefined) return undefined;
		this.entries.delete(childId);
		return entry.parentSessionId;
	}

	/** 丢弃一个子会话的来源（header 已直接给出来源时清理捕获记录）。 */
	forget(childId: string): void {
		this.entries.delete(childId);
	}

	private prune(now: number): void {
		const deadline = now - this.ttlMs;
		for (const [childId, entry] of this.entries) {
			if (entry.at < deadline) this.entries.delete(childId);
		}
	}
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
	return value !== null && typeof value === "object" ? value as Record<string, unknown> : undefined;
}

/**
 * 从 `sessionData.create` 的参数中读取 fork 来源。
 *
 * 兼容 `create(header, options)` 与 `create(id, meta, options)` 两种重载；只有真正的
 * fork 创建会带 `options.parentSource`。
 */
function forkSourceOfCreateArgs(args: readonly unknown[]): ForkCreateSource | undefined {
	const [headerOrId, second, third] = args;
	let childId: string | undefined;
	let options: Record<string, unknown> | undefined;
	if (typeof headerOrId === "string") {
		childId = headerOrId;
		options = asRecord(third);
	}
	else {
		const header = asRecord(headerOrId);
		childId = typeof header?.id === "string" ? header.id : undefined;
		options = asRecord(second);
	}
	const parentSource = asRecord(options?.parentSource);
	const parentSessionId = parentSource?.sessionId;
	if (childId === undefined || typeof parentSessionId !== "string" || parentSessionId === "" || parentSessionId === childId) {
		return undefined;
	}
	return { childId, parentSessionId };
}

/** 取包装目标：`ctx.sessionData` 可能是 Cordis 的可追踪代理。 */
function rawServiceOf(service: unknown): Record<PropertyKey, unknown> | undefined {
	const record = asRecord(service);
	if (record === undefined) return undefined;
	const original = Reflect.get(record, ORIGINAL);
	if (original !== null && (typeof original === "object" || typeof original === "function")) {
		return original as Record<PropertyKey, unknown>;
	}
	return record;
}

/** 创建完成后的子会话 id；正常情况下与 create 参数里的 id 一致。 */
function createdSessionId(created: unknown, fallback: string): string {
	const header = asRecord(asRecord(created)?.header);
	return typeof header?.id === "string" ? header.id : fallback;
}

/**
 * 包装一个运行中的 `sessionData` 服务，记录 fork 创建来源。
 *
 * 直接修改服务实例而不是导入的类：profile 里可能解析到另一份
 * `@deepseek-ai/dsh-session-data` 副本，改原型不会影响宿主正在用的实例。
 *
 * @param service - 运行中的 `sessionData` 服务（或其 Cordis 代理）。
 * @param tracker - 来源记录表。
 * @returns 撤销包装的清理函数；服务没有可包装的 `create` 时返回空清理。
 */
export function wrapSessionDataCreate(service: unknown, tracker: ForkSourceTracker): () => void {
	const raw = rawServiceOf(service);
	if (raw === undefined) return () => {};
	const original = raw.create;
	if (typeof original !== "function") return () => {};
	const previous = Object.getOwnPropertyDescriptor(raw, "create");
	const wrapper = function (this: unknown, ...args: unknown[]): unknown {
		const fork = forkSourceOfCreateArgs(args);
		const result = Reflect.apply(original, this, args);
		if (fork === undefined) return result;
		const then = result !== null && (typeof result === "object" || typeof result === "function")
			? (result as { then?: unknown }).then
			: undefined;
		if (typeof then === "function") {
			return Promise.resolve(result).then((created) => {
				tracker.remember(createdSessionId(created, fork.childId), fork.parentSessionId);
				return created;
			});
		}
		tracker.remember(createdSessionId(result, fork.childId), fork.parentSessionId);
		return result;
	};
	Object.defineProperty(raw, "create", {
		value: wrapper,
		configurable: true,
		writable: true,
	});
	let disposed = false;
	return () => {
		if (disposed) return;
		disposed = true;
		const current = Object.getOwnPropertyDescriptor(raw, "create");
		if (current?.value !== wrapper) return;
		if (previous === undefined) Reflect.deleteProperty(raw, "create");
		else Object.defineProperty(raw, "create", previous);
	};
}

/**
 * 在 `sessionData` 服务可用时安装来源捕获，并随插件/服务生命周期回收。
 *
 * `sessionData` 不是本插件的必需依赖（非持久化组合可能没有它），因此不写进
 * `inject`，而是用 `ctx.inject` 可选监听。
 *
 * @param ctx - 插件上下文。
 * @param tracker - 来源记录表。
 */
export function installForkSourceCapture(ctx: Context, tracker: ForkSourceTracker): void {
	ctx.inject(["sessionData"], (sctx) => {
		sctx.effect(() => wrapSessionDataCreate(sctx.get("sessionData"), tracker), "prompt-scope: fork source capture");
	});
}
