/**
 * 会话存在性对账。
 *
 * 判定「孤儿会话层」需要一份「当前仍存在哪些会话」的清单。DSH 没有会话删除事件，
 * 这里按可靠度依次收集：
 *   1. 存活 Agent（`ctx.get("agents")`）——永远准确，但只覆盖正在运行的会话；
 *   2. `ctx.sessionQuery.listSessions()`——持久 + 存活会话的权威清单（Web 组合默认可用）；
 *   3. `$DSH_HOME/sessions/<工作目录编码>/<sessionId>/` 目录扫描——兜底。
 *
 * 来源 2 或 3 任一成功才认为清单可用；都拿不到时返回 `known:false`，调用方必须放弃
 * 孤儿判定——宁可漏清理，也不要把「暂时读不到」误判成「已删除」。
 *
 * @module dsh-prompt-scope/runtime/session-presence
 */
import { readdirSync, type Dirent } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import type { LayerRecord } from "./types.ts";

/** 会话清单缓存时长：概览刷新频繁，不能每次都扫盘。 */
export const SESSION_PRESENCE_TTL_MS = 10_000;

/** 对账结果。 */
export interface SessionPresence {
	/** 是否拿到了完整会话清单；false 时不能判定任何层为孤儿。 */
	known: boolean;
	/** 仍存在的会话 id（含存活 Agent 与持久会话）。 */
	ids: ReadonlySet<string>;
}

/** 只需 `get()` 的宿主上下文形状，便于测试注入桩件。 */
interface PresenceContextLike {
	get(name: string): unknown;
}

/** 对账依赖。 */
export interface SessionPresenceDeps {
	/** 宿主上下文。 */
	ctx: PresenceContextLike;
	/** DSH 用户目录（会话存档位于其下 `sessions/`）。 */
	home: string;
	/** 插件数据目录；用于确认数据与会话属于同一个 DSH_HOME。 */
	dataDir?: string;
	/** 取消信号（会话查询可被取消）。 */
	signal?: AbortSignal;
	/** 诊断日志；读取失败不抛错，只记录并继续降级。 */
	warn?: (message: string) => void;
}

/**
 * 判断插件数据目录是否位于当前 DSH_HOME 内。
 *
 * `storageDir` 可以自定义到任意绝对路径；一旦它落在 DSH_HOME 之外，就无法确认
 * 这份数据只被当前 Home 使用（用户可能在多个 Home 间共用同一个数据目录）。
 * 此时孤儿判定会误伤另一个 Home 的会话，因此调用方应降级为「无法确认」。
 *
 * @param home - 当前 `$DSH_HOME`（绝对路径）。
 * @param dataDir - 插件数据目录（绝对路径）。
 * @returns 数据目录是否位于 Home 内。
 */
export function dataDirBelongsToHome(home: string, dataDir: string): boolean {
	const rel = relative(resolve(home), resolve(dataDir));
	return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

/** 把可读错误压成日志文本。 */
function errorText(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/** 收集存活 Agent id；服务缺失或读取失败时返回空集，不阻断其他来源。 */
function liveAgentIds(ctx: PresenceContextLike, warn?: (message: string) => void): Set<string> {
	const ids = new Set<string>();
	try {
		const agents = ctx.get("agents") as { list?(): readonly unknown[] } | undefined;
		for (const agent of agents?.list?.() ?? []) {
			const id = (agent as { id?: unknown }).id;
			if (typeof id === "string" && id !== "") ids.add(id);
			else if (typeof id === "number") ids.add(String(id));
		}
	}
	catch (error) {
		warn?.(`[prompt-scope] 读取存活会话失败：${errorText(error)}`);
	}
	return ids;
}

/**
 * 扫描 DSH 会话存档目录，返回全部会话 id。
 *
 * 目录布局：`sessions/<工作目录编码>/<sessionId>/`。只认目录——会话目录里可能有
 * `session.lock` 等文件；目录名就是会话 id（普通会话 `session-<uuid>`，子 agent 为裸 uuid）。
 *
 * @param homeDir - `$DSH_HOME`。
 * @returns 会话 id 集合；存档根不可读时返回 `undefined`（未知，不能据此判孤儿）。
 */
export function collectArchiveSessionIds(homeDir: string): Set<string> | undefined {
	const root = join(homeDir, "sessions");
	let projects: string[];
	try {
		projects = readdirSync(root);
	}
	catch {
		return undefined;
	}
	const ids = new Set<string>();
	for (const project of projects) {
		let entries: Dirent[];
		try {
			entries = readdirSync(join(root, project), { withFileTypes: true });
		}
		catch {
			continue;
		}
		for (const entry of entries) {
			if (entry.isDirectory()) ids.add(entry.name);
		}
	}
	return ids;
}

/**
 * 解析当前仍存在的会话集合。
 *
 * @param deps - 宿主上下文、DSH 用户目录与日志钩子。
 * @returns `known:false` 表示无法确认，调用方不得标记孤儿。
 */
export async function resolveSessionPresence(deps: SessionPresenceDeps): Promise<SessionPresence> {
	const ids = liveAgentIds(deps.ctx, deps.warn);
	// 数据目录不在当前 Home 内时，层可能来自另一个 Home 的会话；宁可整体降级，
	// 也不要把另一个 Home 的会话层标成孤儿。
	if (deps.dataDir !== undefined && !dataDirBelongsToHome(deps.home, deps.dataDir)) {
		deps.warn?.(
			`[prompt-scope] 数据目录 ${deps.dataDir} 不在 DSH_HOME ${deps.home} 内，无法确认会话层归属；跳过孤儿判定`,
		);
		return { known: false, ids };
	}
	const query = deps.ctx.get("sessionQuery") as
		| { listSessions?(signal?: AbortSignal): Promise<readonly { header?: { id?: unknown } }[]> }
		| undefined;
	if (typeof query?.listSessions === "function") {
		try {
			const records = await query.listSessions(deps.signal);
			let complete = true;
			for (const record of records) {
				const id = record?.header?.id;
				if (typeof id === "string" && id !== "") ids.add(id);
				else complete = false;
			}
			if (complete) return { known: true, ids };
			deps.warn?.("[prompt-scope] 会话清单含无法识别的记录，回退到存档目录对账");
		}
		catch (error) {
			deps.warn?.(`[prompt-scope] 读取会话清单失败，回退到存档目录对账：${errorText(error)}`);
		}
	}
	const archived = collectArchiveSessionIds(deps.home);
	if (archived === undefined) return { known: false, ids };
	for (const id of archived) ids.add(id);
	return { known: true, ids };
}

/**
 * 给找不到对应会话的会话层打上运行时标记。
 *
 * @param layers - 存储层返回的全部作用域层（不修改原数组元素）。
 * @param presence - 对账结果；`known:false` 时原样返回。
 * @returns 标记后的层列表与孤儿 id 列表（供概览计数）。
 */
export function markOrphanSessionLayers(
	layers: readonly LayerRecord[],
	presence: SessionPresence,
): { layers: LayerRecord[]; orphaned: string[] } {
	if (!presence.known) return { layers: [...layers], orphaned: [] };
	const orphaned: string[] = [];
	const marked = layers.map((layer) => {
		if (layer.scope !== "session" || presence.ids.has(layer.key)) return layer;
		orphaned.push(layer.key);
		return { ...layer, orphaned: true };
	});
	return { layers: marked, orphaned };
}
