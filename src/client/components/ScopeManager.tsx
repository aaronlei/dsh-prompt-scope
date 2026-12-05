/**
 * 作用域管理（管理界面「作用域」页签）。
 *
 * 三层作用域 global / workspace / session，优先级 session > workspace > global
 * （requirements FR-4）。页面展示 Host 的 `overview` 结果，编辑与清除分别走
 * `layer.set` / `layer.clear`；workspace 层的 key 按设计用 `sha1(cwd)` 前 16 位，
 * 浏览器可用 WebCrypto 时本地推导，不可用时允许手填。
 *
 * @module dsh-prompt-scope/client/components/ScopeManager
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { layers, overview, plans, sessions as sessionOps } from "../api.ts";
import type {
	AgentSession,
	Overrides,
	Plan,
	ScopeKind,
	ScopeLayer,
	SessionsService,
	SessionListState,
	Translate,
	WorkspacesService,
	WorkspaceListState,
} from "../types.ts";
import {
	Button,
	ConfirmDialog,
	EmptyState,
	ErrorNotice,
	Field,
	Icon,
	IconButton,
	Loading,
	Modal,
	Select,
	TabPage,
	TextArea,
	TextInput,
	Toast,
	callApi,
	failureText,
	formatTime,
	useAsync,
	useLocked,
	useToast,
} from "./shared.tsx";

/** 作用域下拉与列表分组的顺序：由具体到通用。 */
const SCOPE_ORDER: ScopeKind[] = ["session", "workspace", "global"];

/**
 * 判定为「接管失败」所需的持续时长。
 *
 * 瞬时未接管是正常时序：宿主先写注册表、再串行派发 `agent/created`，
 * 排在前面的监听器可能 await 落盘，窗口可达数百毫秒。持续超过该阈值仍未被接管，
 * 才说明装配失败或补绑空转，值得在界面上告警。
 */
const TAKEOVER_FAILURE_MS = 3000;

/**
 * 跟踪「运行中但未接管」持续超阈值的会话。
 *
 * 正常窗口只有几百毫秒，因此短时间内出现不算故障、不打扰用户；
 * 只有跨过一次刷新仍然未接管，才判定为异常。
 *
 * @param activeIds - 宿主注册表里的存活会话。
 * @param boundIds - 已被本插件接管的会话。
 * @returns 确认接管失败的会话 id。
 */
function useStaleLiveOnly(activeIds: ReadonlySet<string>, boundIds: ReadonlySet<string>): ReadonlySet<string> {
	const sinceRef = useRef(new Map<string, number>());
	const [stale, setStale] = useState<ReadonlySet<string>>(() => new Set());
	// 用内容签名比较而不是对象引用：父组件每次渲染都可能传入新 Set，
	// 以引用做依赖会让定时器被反复清掉重建，阈值永远跨不过去、告警永远不出现。
	const signature = useMemo(
		() => `${[...activeIds].sort().join(",")}|${[...boundIds].sort().join(",")}`,
		[activeIds, boundIds],
	);

	useEffect(() => {
		const since = sinceRef.current;
		const now = Date.now();
		for (const id of activeIds) {
			if (boundIds.has(id)) {
				since.delete(id);
				continue;
			}
			if (!since.has(id)) since.set(id, now);
		}
		// 会话已结束或已被接管：清理记录，避免陈旧条目影响下次判定。
		for (const id of [...since.keys()]) {
			if (!activeIds.has(id) || boundIds.has(id)) since.delete(id);
		}
		const deadline = Date.now() - TAKEOVER_FAILURE_MS;
		const settle = (): void => {
			const next = new Set<string>();
			for (const [id, at] of since) {
				if (at <= deadline) next.add(id);
			}
			setStale(next);
		};
		// 已跨过阈值的条目直接确认，不必再等一个计时周期。
		settle();
		if (since.size === 0) return undefined;
		const timer = setTimeout(settle, TAKEOVER_FAILURE_MS);
		return () => clearTimeout(timer);
		// 依赖内容签名而非 Set 引用，签名不变时定时器不会被无谓重置。
	}, [signature]);

	return stale;
}

/** 分组说明文案。 */
const GROUP_HINT_KEY: Record<ScopeKind, string> = {
	session: "scope.group.sessionHint",
	workspace: "scope.group.workspaceHint",
	global: "scope.group.globalHint",
};

/** 分页页码序列：首页、末页、当前页附近，省略处用 … 表示。 */
function buildPages(current: number, total: number): (number | "…")[] {
	const keep = new Set<number>([1, 2, 3, 4, 5, total - 1, total, current - 2, current - 1, current, current + 1, current + 2]);
	const pages = [...keep].filter((page) => page >= 1 && page <= total).sort((left, right) => left - right);
	const result: (number | "…")[] = [];
	let previous = 0;
	for (const page of pages) {
		if (previous !== 0 && page - previous > 1) result.push("…");
		result.push(page);
		previous = page;
	}
	return result;
}

/** 空列表常量：服务缺失时保持稳定引用。 */
const EMPTY_SESSION_LIST: SessionListState = { ids: [], byId: {} };
const EMPTY_WORKSPACE_LIST: WorkspaceListState = { items: [] };
const EMPTY_AGENTS: AgentSession[] = [];
const EMPTY_LAYERS: ScopeLayer[] = [];

/** 读取会话列表快照并在宿主列表变化时刷新。 */
function useSessionList(sessions: SessionsService | undefined): SessionListState {
	const [version, setVersion] = useState(0);
	useEffect(() => {
		if (sessions === undefined) return;
		return sessions.list.subscribe(() => setVersion((value) => value + 1));
	}, [sessions]);
	void version;
	return sessions?.list.getSnapshot() ?? EMPTY_SESSION_LIST;
}

/** 读取工作区列表快照并在宿主列表变化时刷新。 */
function useWorkspaceList(workspaces: WorkspacesService | undefined): WorkspaceListState {
	const [version, setVersion] = useState(0);
	useEffect(() => {
		if (workspaces === undefined) return;
		return workspaces.list.subscribe(() => setVersion((value) => value + 1));
	}, [workspaces]);
	void version;
	return workspaces?.list.getSnapshot() ?? EMPTY_WORKSPACE_LIST;
}

/** 去掉目录尾部斜杠，便于把作用域 cwd 与工作区 path 对齐。 */
function normalizeDirectory(path: string | undefined): string | undefined {
	if (path === undefined) return undefined;
	const trimmed = path.replace(/\/+$/, "");
	return trimmed === "" ? "/" : trimmed;
}

/** 可打开目标的标题按钮。 */
function ScopeTitleButton(props: { title: string; hint: string; onClick: () => void }): ReactNode {
	return (
		<button type="button" className="dps-scopeTitleLink" title={props.hint} onClick={props.onClick}>
			<span className="dps-scopeRowTitle">{props.title}</span>
			<Icon name="external" size={11} />
		</button>
	);
}

/**
 * 全局层的创建入口：全局层只有一个，缺省时在页面中间放一个醒目的「+」。
 *
 * 不复用「新增作用域层」表单：那份表单还允许再选一个作用域，而全局层没有「选哪一份」的余地。
 */
function GlobalCreateCard(props: { t: Translate; disabled: boolean; onClick: () => void }): ReactNode {
	return (
		<button
			type="button"
			className="dps-globalCreate"
			disabled={props.disabled}
			title={props.disabled ? props.t("session.locked") : undefined}
			onClick={props.onClick}
		>
			<span className="dps-globalCreatePlus" aria-hidden="true">
				<Icon name="plus" size={22} />
			</span>
			<span className="dps-globalCreateTitle">{props.t("scope.globalCreate")}</span>
			<span className="dps-globalCreateHint">{props.t("scope.globalCreateHint")}</span>
		</button>
	);
}

/**
 * 会话页签的一行：已有配置层，或运行中但尚未保存配置的会话。
 *
 * 接管只在内存建通道、不落盘，因此「已接管」的会话可以没有任何层文件；
 * 列表必须把这类会话也显示出来，否则概览的接管数与列表条数对不上。
 */
type ScopeRow =
	| { kind: "layer"; layer: ScopeLayer }
	| { kind: "live"; agent: AgentSession };

/** 编辑中的作用域层草稿。 */
interface LayerDraft {
	scope: ScopeKind;
	key: string;
	cwd: string;
	/** 空串表示不绑定能力方案（提交为 null）。 */
	planId: string;
	promptAppend: string;
	/** 除 promptAppend 外的覆盖项 JSON。 */
	overridesText: string;
	overridesError?: string;
}

/** 作用域中文名对应的 locale key。 */
const SCOPE_LABEL_KEY: Record<ScopeKind, string> = {
	session: "scope.session",
	workspace: "scope.workspace",
	global: "scope.global",
};

/** 会话 id 的短展示形式：去掉 `session-` 前缀，保留前 8 位。 */
function shortSessionId(key: string): string {
	const core = key.startsWith("session-") ? key.slice("session-".length) : key;
	return core.length > 12 ? `${core.slice(0, 8)}…` : core;
}

/** 解析覆盖项 JSON；非对象返回 `undefined`。 */
function parseOverrides(text: string): Overrides | undefined {
	const trimmed = text.trim();
	if (trimmed === "") return {};
	let parsed: unknown;
	try {
		parsed = JSON.parse(trimmed);
	}
	catch {
		return undefined;
	}
	if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return undefined;
	return parsed as Overrides;
}

/** 把已存在的层转成草稿。 */
function draftOfLayer(layer: ScopeLayer): LayerDraft {
	const overrides = layer.overrides ?? {};
	const promptAppend = typeof overrides.promptAppend === "string" ? overrides.promptAppend : "";
	const rest: Overrides = { ...overrides };
	delete rest.promptAppend;
	return {
		scope: layer.scope,
		key: layer.key,
		cwd: layer.cwd ?? "",
		planId: layer.planId ?? "",
		promptAppend,
		overridesText: JSON.stringify(rest, null, 2),
	};
}

/** 新建草稿。 */
function emptyDraft(scope: ScopeKind): LayerDraft {
	return {
		scope,
		key: scope === "global" ? "global" : "",
		cwd: "",
		planId: "",
		promptAppend: "",
		overridesText: "",
	};
}

/** 作用域页签。 */
export function ScopeManager(props: {
	t: Translate;
	sessions?: SessionsService;
	workspaces?: WorkspacesService;
	openSession?: (sessionId: string) => void;
	openWorkspace?: (workspaceId: string) => Promise<void>;
}): ReactNode {
	const { t, sessions, workspaces, openSession, openWorkspace } = props;
	const locked = useLocked();
	const [draft, setDraft] = useState<LayerDraft | null>(null);
	const [saving, setSaving] = useState(false);
	const [actionError, setActionError] = useState<string | undefined>(undefined);
	const [confirm, setConfirm] = useState<{ scope: ScopeKind; key: string } | undefined>(undefined);
	/** 已删除会话的清理确认；存待清理的会话 id，单条与批量共用。 */
	const [orphanConfirm, setOrphanConfirm] = useState<{ ids: string[] } | undefined>(undefined);
	/** 已删除会话清单弹窗：列表与批量操作都放在弹窗里，展开时不推挤主列表。 */
	const [orphanOpen, setOrphanOpen] = useState(false);
	const [busy, setBusy] = useState(false);
	const [toast, showToast] = useToast();
	const [scopeTab, setScopeTab] = useState<ScopeKind>("session");
	const [page, setPage] = useState(1);
	const [pageSize, setPageSize] = useState(10);
	const [jump, setJump] = useState("1");

	const load = useCallback(async (): Promise<{ layers: ScopeLayer[]; agents: AgentSession[]; plans: Plan[]; reconcile?: "ok" | "unknown" }> => {
		const [overviewResult, planResult] = await Promise.all([overview(), plans.list()]);
		if (!overviewResult.ok) throw new Error(failureText(overviewResult, t));
		if (!planResult.ok) throw new Error(failureText(planResult, t));
		const sorted = [...overviewResult.layers].sort((left, right) => {
			const byScope = SCOPE_ORDER.indexOf(left.scope) - SCOPE_ORDER.indexOf(right.scope);
			return byScope !== 0 ? byScope : right.updatedAt.localeCompare(left.updatedAt);
		});
		return {
			layers: sorted,
			agents: overviewResult.agents,
			plans: planResult.items,
			...(overviewResult.reconcile !== undefined ? { reconcile: overviewResult.reconcile } : {}),
		};
	}, [t]);
	const state = useAsync(load, [load]);

	const data = state.data;
	const planNames = useMemo(() => {
		const names = new Map<string, string>();
		for (const plan of data?.plans ?? []) names.set(plan.id, plan.name);
		return names;
	}, [data?.plans]);
	const knownCwds = useMemo(() => {
		const cwds = new Set<string>();
		for (const agent of data?.agents ?? []) if (agent.cwd !== undefined) cwds.add(agent.cwd);
		for (const layer of data?.layers ?? []) if (layer.cwd !== undefined) cwds.add(layer.cwd);
		return [...cwds];
	}, [data?.agents, data?.layers]);
	const sessionList = useSessionList(sessions);
	const sessionTitles = useMemo(() => {
		const titles = new Map<string, string>();
		for (const id of sessionList.ids) {
			const row = sessionList.byId[id];
			if (row !== undefined) titles.set(id, row.displayTitle ?? row.title ?? id);
		}
		return titles;
	}, [sessionList]);
	const agents = data?.agents ?? EMPTY_AGENTS;
	// 两个维度分开看：存活来自宿主注册表，接管状态来自插件自己。
	const activeSessionIds = useMemo(
		() => new Set(agents.map((agent) => agent.sessionId)),
		[agents],
	);
	const boundSessionIds = useMemo(
		() => new Set(agents.filter((agent) => agent.bound === true).map((agent) => agent.sessionId)),
		[agents],
	);
	const liveOnlySessionIds = useStaleLiveOnly(activeSessionIds, boundSessionIds);
	const titleOfSession = useCallback(
		(id: string): string => sessionTitles.get(id) ?? id,
		[sessionTitles],
	);
	const workspaceList = useWorkspaceList(workspaces);
	const workspaceByPath = useMemo(() => {
		const rows = new Map<string, { workspaceId: string; title?: string }>();
		for (const row of workspaceList.items) {
			const path = normalizeDirectory(row.path);
			if (path === undefined) continue;
			rows.set(path, { workspaceId: row.workspaceId, title: row.title });
		}
		return rows;
	}, [workspaceList]);
	const openWorkspaceFor = (workspaceId: string): void => {
		if (openWorkspace === undefined) return;
		void openWorkspace(workspaceId).catch((error: unknown) => {
			const message = error instanceof Error ? error.message : String(error);
			showToast(t("scope.openWorkspaceFailed", { error: message }));
		});
	};
	// 会话层「能力方案」列为空不一定是「没配置」：建档时会把当时生效的合并结果
	// 物化成快照，`planId` 只是溯源。下面两张表用来把「继承自哪一层」标出来。
	const workspaceLayerByPath = useMemo(() => {
		const rows = new Map<string, ScopeLayer>();
		for (const layer of data?.layers ?? []) {
			if (layer.scope !== "workspace") continue;
			const path = normalizeDirectory(layer.cwd);
			if (path !== undefined) rows.set(path, layer);
		}
		return rows;
	}, [data?.layers]);
	const globalLayer = useMemo(
		() => (data?.layers ?? []).find((layer) => layer.scope === "global"),
		[data?.layers],
	);
	/** 会话层已物化快照且未显式绑定方案时，说明它继承的是哪一层。 */
	const inheritedPlanLabel = useCallback((session: ScopeLayer): string | undefined => {
		if (session.planId !== null || session.snapshot === undefined) return undefined;
		const path = normalizeDirectory(session.cwd);
		const workspacePlanId = path === undefined ? null : workspaceLayerByPath.get(path)?.planId ?? null;
		if (workspacePlanId !== null) {
			return t("scope.planInherited", {
				scope: t(SCOPE_LABEL_KEY.workspace),
				plan: planNames.get(workspacePlanId) ?? workspacePlanId,
			});
		}
		if (globalLayer?.planId !== null && globalLayer?.planId !== undefined) {
			return t("scope.planInherited", {
				scope: t(SCOPE_LABEL_KEY.global),
				plan: planNames.get(globalLayer.planId) ?? globalLayer.planId,
			});
		}
		return t("scope.planSnapshotNone");
	}, [globalLayer, planNames, t, workspaceLayerByPath]);

	/** 修改草稿字段。 */
	const patchDraft = (patch: Partial<LayerDraft>): void => {
		setDraft((current) => (current === null ? current : { ...current, ...patch }));
	};

	/** 打开全局层的创建草稿：全局层只有一个，入口是空状态里的「+」。 */
	const createGlobal = (): void => {
		setActionError(undefined);
		setDraft(emptyDraft("global"));
	};

	/** 保存草稿：workspace 层可只给 cwd，由 Host 推导 key；手填 key 时由 Host 校验一致性。 */
	const saveDraft = async (): Promise<void> => {
		if (draft === null) return;
		setActionError(undefined);
		const parsed = parseOverrides(draft.overridesText);
		if (parsed === undefined) {
			patchDraft({ overridesError: t("scope.invalidJson", { error: t("error.badRequest") }) });
			return;
		}
		const overrides = parsed;
		const append = draft.promptAppend.trim();
		if (append === "") delete overrides.promptAppend;
		else overrides.promptAppend = draft.promptAppend;

		const cwd = draft.cwd.trim();
		const key = draft.scope === "global" ? "global" : draft.key.trim();
		// workspace 层给 cwd 即可，key 由 Host 按 sha1(cwd) 推导；手填 key 时 Host 会校验一致性。
		const hostDerivesKey = draft.scope === "workspace" && cwd !== "" && key === "";
		if (key === "" && !hostDerivesKey) {
			setActionError(t("scope.keyRequired"));
			return;
		}
		const payload = {
			scope: draft.scope,
			...(key === "" ? {} : { key }),
			planId: draft.planId === "" ? null : draft.planId,
			...(Object.keys(overrides).length === 0 ? {} : { overrides }),
			...(draft.scope === "workspace" && cwd !== "" ? { cwd } : {}),
		};
		setSaving(true);
		const result = await callApi(layers.set(payload), (failure) => setActionError(failureText(failure, t)));
		setSaving(false);
		if (result === undefined) return;
		setDraft(null);
		state.reload();
		showToast(t("scope.saved"));
	};

	/** 清除作用域层。 */
	const clearLayer = async (scope: ScopeKind, key: string): Promise<void> => {
		setBusy(true);
		const result = await callApi(layers.clear(scope, key), (failure) => setActionError(failureText(failure, t)));
		setBusy(false);
		setConfirm(undefined);
		if (result === undefined) return;
		state.reload();
		showToast(t("scope.clearDone"));
	};

	/** 清理被 Host 跳过时按原因给出可操作的提示。 */
	const orphanSkipText = (reason: string | undefined): string =>
		reason === "running" ? t("scope.orphanSkipRunning")
			: reason === "exists" ? t("scope.orphanSkipExists")
				: reason === "missing" ? t("scope.orphanSkipMissing")
					: t("scope.orphanNothing");

	/**
	 * 清理已删除会话留下的会话层。
	 *
	 * Host 会重新对账并拒绝仍在的会话；客户端只负责收集用户勾选/点击的 id。
	 */
	const pruneOrphans = async (ids: string[]): Promise<void> => {
		setBusy(true);
		setActionError(undefined);
		const result = await callApi(sessionOps.prune(ids), (failure) => setActionError(failureText(failure, t)));
		setBusy(false);
		setOrphanConfirm(undefined);
		if (result === undefined) return;
		state.reload();
		if (result.cleaned.length === 0) {
			showToast(orphanSkipText(result.skipped?.[0]?.reason));
			return;
		}
		showToast(result.skipped === undefined || result.skipped.length === 0
			? t("scope.orphanCleared", { count: result.cleaned.length })
			: t("scope.orphanClearedPartial", { count: result.cleaned.length, skipped: result.skipped.length }));
	};

	const layerItems = data?.layers ?? EMPTY_LAYERS;
	// 列表按更新时间倒序：后端的 key 字典序对用户没有意义（会话 key 是随机 UUID，
	// 与使用顺序无关），用户想找的是"最近动过的那个"。
	// Host 仍按作用域 + key 返回，排序放在这里，避免影响其他消费方。
	const updatedDesc = (left: ScopeLayer, right: ScopeLayer): number =>
		right.updatedAt.localeCompare(left.updatedAt) || right.key.localeCompare(left.key);
	// 会话层里找不到对应会话的那些单独归组：它们既打不开也不能在会话面板里清理，
	// 混进主列表只会让「会话」页签看起来有一堆点不开的条目。
	const orphanRows = useMemo<ScopeLayer[]>(
		() => layerItems
			.filter((layer) => layer.scope === "session" && layer.orphaned === true && !activeSessionIds.has(layer.key))
			.sort(updatedDesc),
		[layerItems, activeSessionIds],
	);
	const orphanIds = useMemo(() => new Set(orphanRows.map((layer) => layer.key)), [orphanRows]);
	// 除孤儿外的层：主列表、建档失败兜底与计数都只认这部分。
	const knownLayerItems = useMemo(
		() => layerItems.filter((layer) => !(layer.scope === "session" && orphanIds.has(layer.key))),
		[layerItems, orphanIds],
	);
	// 接管即建档，正常情况下每个已接管会话都有层文件，这里不会有补行。
	// 保留这段兜底是为了覆盖建档失败的会话（例如磁盘只读）：它们已被接管却不该
	// 从列表中消失，否则用户既看不到状态也无从排查。
	const liveRows = useMemo<ScopeRow[]>(() => {
		const configured = new Set(knownLayerItems.filter((layer) => layer.scope === "session").map((layer) => layer.key));
		return agents
			.filter((agent) => agent.bound === true && !configured.has(agent.sessionId))
			.map((agent) => ({ kind: "live", agent }));
	}, [agents, knownLayerItems]);
	const activeCounts: Record<ScopeKind, number> = { session: 0, workspace: 0, global: 0 };
	for (const layer of knownLayerItems) activeCounts[layer.scope] += 1;
	activeCounts.session += liveRows.length;
	// 页签总数含孤儿：即使没有正常会话，用户也要能看到「已删除的会话」分组。
	// 界面上把正常计数与孤儿数分开显示（`+N`），避免把已删除会话当成在用会话。
	const counts: Record<ScopeKind, number> = { ...activeCounts, session: activeCounts.session + orphanRows.length };
	const activeScope = scopeTab;
	// filter 已返回新数组，可安全原地排序；liveRows 置顶是因为它代表"建档失败"的异常行，
	// 这类行没有 updatedAt，混进时间序里反而会被埋没。
	const activeRows: ScopeRow[] = activeScope === "session"
		? [
			...liveRows,
			...knownLayerItems
				.filter((layer) => layer.scope === "session")
				.sort(updatedDesc)
				.map((layer): ScopeRow => ({ kind: "layer", layer })),
		]
		: knownLayerItems
			.filter((layer) => layer.scope === activeScope)
			.sort(updatedDesc)
			.map((layer): ScopeRow => ({ kind: "layer", layer }));
	const totalRows = layerItems.length + liveRows.length;
	const totalPages = Math.max(1, Math.ceil(activeRows.length / pageSize));
	const currentPage = Math.min(page, totalPages);
	const pageRows = activeRows.slice((currentPage - 1) * pageSize, currentPage * pageSize);
	const pages = useMemo(() => buildPages(currentPage, totalPages), [currentPage, totalPages]);

	const initialScopeReady = useRef(false);
	useEffect(() => {
		if (initialScopeReady.current || totalRows === 0) return;
		initialScopeReady.current = true;
		if (counts[scopeTab] !== 0) return;
		const first = SCOPE_ORDER.find((scope) => counts[scope] > 0);
		if (first !== undefined) setScopeTab(first);
	}, [counts, scopeTab, totalRows]);
	useEffect(() => { setPage(1); }, [activeScope, pageSize]);
	useEffect(() => { setJump(String(currentPage)); }, [currentPage]);

	const goToPage = useCallback((target: number): void => {
		const next = Math.min(Math.max(Math.trunc(target), 1), totalPages);
		setPage(next);
		setJump(String(next));
	}, [totalPages]);
	const commitJump = useCallback((): void => {
		const parsed = Number(jump);
		if (jump.trim() === "" || !Number.isFinite(parsed)) setJump(String(currentPage));
		else goToPage(parsed);
	}, [jump, currentPage, goToPage]);

	return (
		<TabPage>
			{locked ? <div className="dps-notice dps-noticeWarn">{t("session.locked")}</div> : null}
			{actionError === undefined ? null : <ErrorNotice message={actionError} />}
			{state.error === undefined ? null : (
				<>
					<ErrorNotice message={t("scope.loadFailed", { error: state.error })} />
					<Button onClick={state.reload}>{t("retry")}</Button>
				</>
			)}

			{draft === null ? null : (
				<div className="dps-card dps-cardAccent">
					<div className="dps-cardHead">
						<div className="dps-cardTitleWrap">
							<h3 className="dps-cardTitle">
								{draft.scope === "global" && globalLayer === undefined
									? t("scope.globalCreate")
									: t("scope.editLayer")}
							</h3>
							<p className="dps-cardSub">{t(SCOPE_LABEL_KEY[draft.scope])}</p>
						</div>
						<div className="dps-cardActions">
							{/* 作用域由入口决定（工作区页签建工作区层，全局「+」建全局层），
							    表单里不再允许切换，免得「编辑全局」变成「新建工作区」。 */}
							<Button onClick={() => setDraft(null)} disabled={saving}>{t("cancel")}</Button>
							<Button variant="primary" onClick={() => void saveDraft()} disabled={saving || locked}>
								{saving ? t("saving") : t("save")}
							</Button>
						</div>
					</div>
					<div className="dps-cardBody dps-stack">
						<div className="dps-fieldRow">
							<Field label={t("scope.plan")}>
								<Select value={draft.planId} onChange={(planId) => patchDraft({ planId })}>
									<option value="">{t("scope.planNone")}</option>
									{(data?.plans ?? []).map((plan) => (
										<option key={plan.id} value={plan.id}>{plan.name}</option>
									))}
								</Select>
							</Field>
						</div>

						{draft.scope === "global" ? (
							<div className="dps-hint">{t("scope.globalKeyHint")}</div>
						) : draft.scope === "workspace" ? (
							<>
								<Field label={t("scope.knownCwd")}>
									<div className="dps-rowWrap">
										{knownCwds.length === 0 ? <span className="dps-muted">{t("empty")}</span> : null}
										{knownCwds.map((cwd) => (
											<Button key={cwd} size="small" onClick={() => patchDraft({ cwd, key: "" })}>
												{cwd}
											</Button>
										))}
									</div>
								</Field>
								<Field label="cwd" hint={t("scope.workspaceKeyHint")}>
									<TextInput value={draft.cwd} onChange={(cwd) => patchDraft({ cwd })} placeholder="/path/to/workspace" />
								</Field>
								<Field label={t("scope.key")}>
									<TextInput value={draft.key} onChange={(key) => patchDraft({ key })} placeholder="sha1(cwd) 前 16 位" />
								</Field>
							</>
						) : null}

						<Field label={t("scope.promptAppend")}>
							<TextArea
								value={draft.promptAppend}
								onChange={(promptAppend) => patchDraft({ promptAppend })}
								rows={3}
							/>
						</Field>
						<Field
							label={t("scope.overrides")}
							hint={draft.overridesError ?? t("scope.overridesHint")}
						>
							<TextArea
								value={draft.overridesText}
								onChange={(overridesText) => patchDraft({ overridesText, overridesError: undefined })}
								rows={8}
								placeholder={'{\n  "promptId": null,\n  "skills": { "disabled": ["x"] }\n}'}
							/>
						</Field>
					</div>
				</div>
			)}

			{state.loading ? <Loading t={t} /> : null}
			{/* 一条层都没有时页面只剩全局层这一件事：直接在中间给「+」，
			    免得停留在没有任何新增入口的会话空状态上。 */}
			{!state.loading && totalRows === 0 && draft === null ? (
				<GlobalCreateCard t={t} disabled={locked} onClick={createGlobal} />
			) : null}
			{totalRows === 0 ? null : (
				<>
					<div className="dps-scopeTabs" role="tablist" aria-label={t("scope.scope")}>
						{SCOPE_ORDER.map((scope) => (
							<button
								key={scope}
								type="button"
								role="tab"
								aria-selected={activeScope === scope}
								className={activeScope === scope ? "dps-scopeTab dps-scopeTabActive" : "dps-scopeTab"}
								onClick={() => {
									setScopeTab(scope);
									// 切页签时丢弃编辑草稿：会话页签没有行内编辑入口，
									// 留着上一个页签的草稿会让编辑面板看起来是在改会话层。
									setDraft(null);
								}}
							>
								{t(SCOPE_LABEL_KEY[scope])}
								<span className="dps-scopeTabCount">{activeCounts[scope]}</span>
								{scope === "session" && orphanRows.length > 0 ? (
									<span
										className="dps-scopeTabCount dps-scopeTabCountOrphan"
										title={t("scope.orphanTabHint", { count: orphanRows.length })}
									>
										+{orphanRows.length}
									</span>
								) : null}
							</button>
						))}
					</div>
					{/* 分组标题 + 一句话说明：与「技能来源」「MCP」页签的分区头保持同一套版式。
					    合并优先级已写在页签介绍里，这里不再重复。 */}
					<div className="dps-panelSection">
						<h3 className="dps-panelSectionTitle">
							<span>
								<span className="dps-sectionIcon"><Icon name="scope" size={15} /></span>
								{t("scope.itemTitle", { scope: t(SCOPE_LABEL_KEY[activeScope]) })}
							</span>
							{/* 会话层不能手工新建：它由插件在接管会话时自动建档，
							    用户只能在对应会话的「提示词与能力」浮层里配置。
							    全局层只有一个，缺省时用页面中间的「+」创建，这里不给入口。 */}
							{activeScope === "workspace" ? (
								<Button
									variant="primary"
									size="small"
									disabled={locked}
									title={locked ? t("session.locked") : undefined}
									onClick={() => {
										setActionError(undefined);
										setDraft(emptyDraft("workspace"));
									}}
								>
									{t("scope.newLayer")}
								</Button>
							) : null}
						</h3>
						<div className="dps-hint">{t(GROUP_HINT_KEY[activeScope])}</div>
						{activeScope === "session" && data?.reconcile === "unknown" ? (
							<p className="dps-hint">{t("scope.orphanUnknown")}</p>
						) : null}
						{activeRows.length === 0 ? (
							activeScope === "global"
								? (draft === null ? <GlobalCreateCard t={t} disabled={locked} onClick={createGlobal} /> : null)
								: activeScope === "session" && orphanRows.length > 0
									? <div className="dps-hint">{t("scope.orphanOnly")}</div>
									: <EmptyState title={t("scope.empty")} hint={t("scope.emptyHint")} />
						) : (
							<>
								<div className="dps-scopeRows">
									{pageRows.map((row) => {
										const layer = row.kind === "layer" ? row.layer : undefined;
										const live = row.kind === "live" ? row.agent : undefined;
										const scope: ScopeKind = row.kind === "layer" ? row.layer.scope : "session";
										const key = row.kind === "layer" ? row.layer.key : row.agent.sessionId;
										const rowCwd = layer?.cwd ?? live?.cwd;
										const workspace = scope === "workspace"
											? workspaceByPath.get(normalizeDirectory(layer?.cwd ?? key) ?? "")
											: undefined;
										const title = scope === "session"
											? titleOfSession(key)
											: scope === "workspace"
												? workspace?.title ?? layer?.cwd ?? key
												: t("scope.globalDefault");
										const inheritedPlan = scope === "session" && layer !== undefined ? inheritedPlanLabel(layer) : undefined;
										const planLabel = inheritedPlan ?? (layer === undefined || layer.planId === null
											? t("scope.planNone")
											: planNames.get(layer.planId) ?? layer.planId);
										const bound = scope === "session" && boundSessionIds.has(key);
										// 只有持续未接管才告警：瞬时窗口是宿主串行派发的正常时序。
										const liveOnly = scope === "session" && !bound && liveOnlySessionIds.has(key);
										return (
											<article
												className={layer === undefined ? "dps-scopeRow dps-scopeRowLive" : "dps-scopeRow"}
												key={`${scope}-${key}`}
												title={key}
											>
												<div className="dps-scopeRowLine">
													<div className="dps-scopeRowTitleLine">
														{scope === "session" && openSession !== undefined ? (
															<ScopeTitleButton
																title={title}
																hint={t("scope.openSession")}
																onClick={() => openSession(key)}
															/>
														) : scope === "workspace" && workspace !== undefined && openWorkspace !== undefined ? (
															<ScopeTitleButton
																title={title}
																hint={t("scope.openWorkspace")}
																onClick={() => openWorkspaceFor(workspace.workspaceId)}
															/>
														) : (
															<span className="dps-scopeRowTitle">{title}</span>
														)}
														{bound ? <span className="dps-scopeBadge dps-scopeBadgeLive">{t("scope.running")}</span> : null}
														{liveOnly ? (
															<span className="dps-scopeBadge dps-scopeBadgeWarn" title={t("scope.liveOnlyHint")}>
																{t("scope.liveOnly")}
															</span>
														) : null}
														{layer === undefined ? (
															<span className="dps-scopeBadge" title={t("scope.notSavedHint")}>{t("scope.notSaved")}</span>
														) : null}
													</div>
													<div className="dps-scopeRowActions">
														{/* 会话层不提供行内编辑：唯一入口是打开该会话，在「提示词与能力」浮层里改。
														    在这里改会话配置既别扭（要先新建会话再跑回来），
														    也无法在改之前看到该会话的真实装配效果。 */}
														{scope === "session" ? null : (
															<Button
																size="tiny"
																onClick={() => {
																	setActionError(undefined);
																	setDraft(draftOfLayer(layer!));
																}}
															>
																<Icon name="edit" size={12} />
																{t("edit")}
															</Button>
														)}
														{/* 会话层不提供行内清除：恢复默认走会话面板，避免绕过冻结保护。 */}
														{layer === undefined || scope === "session" ? null : (
															<IconButton
																icon="trash"
																label={t("scope.clear")}
																danger
																disabled={locked}
																onClick={() => setConfirm({ scope: layer.scope, key: layer.key })}
															/>
														)}
													</div>
												</div>
												<div className="dps-scopeRowMeta">
													{rowCwd === undefined || scope === "workspace" ? null : (
														<span>
															<Icon name="folder" size={11} />
															{rowCwd}
														</span>
													)}
													<span className={layer === undefined || (layer.planId === null && inheritedPlan === undefined) ? "dps-scopePlan dps-scopePlanNone" : "dps-scopePlan"}>
														{planLabel}
													</span>
													<span className="dps-scopeTime" title={scope === "session" ? t("scope.configUpdatedAtHint") : undefined}>
														{layer === undefined
															? t("scope.notSaved")
															: scope === "session"
																? t("scope.configUpdatedAt", { time: formatTime(layer.updatedAt, t) })
																: formatTime(layer.updatedAt, t)}
													</span>
												</div>
											</article>
										);
									})}
								</div>
								{/* 全局层只有一行，分页控件只会制造噪音；其它页签单页时也不必显示。 */}
								{totalPages > 1 ? (
									<div className="dps-scopePager">
										<button
											type="button"
											className="dps-scopePagerBtn"
											disabled={currentPage <= 1}
											aria-label={t("scope.prevPage")}
											title={t("scope.prevPage")}
											onClick={() => goToPage(currentPage - 1)}
										>
											‹
										</button>
										{pages.map((item, index) => typeof item === "number" ? (
											<button
												key={item}
												type="button"
												className={item === currentPage ? "dps-scopePagerBtn dps-scopePagerBtnOn" : "dps-scopePagerBtn"}
												aria-current={item === currentPage ? "page" : undefined}
												onClick={() => goToPage(item)}
											>
												{item}
											</button>
										) : (
											<span key={`gap-${index}`} className="dps-scopePagerGap">…</span>
										))}
										<button
											type="button"
											className="dps-scopePagerBtn"
											disabled={currentPage >= totalPages}
											aria-label={t("scope.nextPage")}
											title={t("scope.nextPage")}
											onClick={() => goToPage(currentPage + 1)}
										>
											›
										</button>
										<span className="dps-scopePagerSize">
											<select
												className="dps-select dps-scopePageSize"
												aria-label={t("scope.rowsPerPage")}
												value={pageSize}
												onChange={(event) => setPageSize(Number(event.target.value))}
											>
												<option value={10}>10</option>
												<option value={20}>20</option>
												<option value={50}>50</option>
											</select>
											{t("scope.rowsPerPage")}
										</span>
										<span className="dps-scopePagerJump">
											{t("scope.jumpTo")}
											<input
												className="dps-input dps-scopeJumpInput"
												type="number"
												min={1}
												max={totalPages}
												value={jump}
												aria-label={t("scope.jumpTo")}
												onChange={(event) => setJump(event.target.value)}
												onBlur={commitJump}
												onKeyDown={(event) => {
													if (event.key === "Enter") commitJump();
												}}
											/>
											{t("scope.page")}
										</span>
									</div>
								) : null}
							</>
						)}
						{activeScope === "session" && orphanRows.length > 0 ? (
							<div className="dps-orphanToolbar">
								<Button size="small" onClick={() => setOrphanOpen(true)}>
									<Icon name="archive" size={13} />
									{t("scope.orphanGroup", { count: orphanRows.length })}
								</Button>
								<span className="dps-hint">{t("scope.orphanHint")}</span>
							</div>
						) : null}
					</div>
				</>
			)}

			<Modal
				open={orphanOpen}
				title={t("scope.orphanGroup", { count: orphanRows.length })}
				subtitle={t("scope.orphanHint")}
				onClose={() => setOrphanOpen(false)}
				footer={(
					<>
						<Button onClick={() => setOrphanOpen(false)}>{t("close")}</Button>
						<Button
							variant="danger"
							disabled={locked || orphanRows.length === 0}
							onClick={() => setOrphanConfirm({ ids: orphanRows.map((layer) => layer.key) })}
						>
							{t("scope.orphanClearAll")}
						</Button>
					</>
				)}
			>
				<div className="dps-stack">
					{orphanRows.length === 0 ? (
						<EmptyState title={t("scope.orphanOnly")} />
					) : (
						<div className="dps-scopeRows">
							{orphanRows.map((layer) => {
								const inherited = inheritedPlanLabel(layer);
								const planLabel = inherited ?? (layer.planId === null
									? t("scope.planNone")
									: planNames.get(layer.planId) ?? layer.planId);
								return (
									<article
										className="dps-scopeRow dps-scopeRowOrphan"
										key={`orphan-${layer.key}`}
										title={layer.key}
									>
										<div className="dps-scopeRowLine">
											<div className="dps-scopeRowTitleLine">
												<span className="dps-scopeRowTitle">
													{t("scope.orphanTitle", { id: shortSessionId(layer.key) })}
												</span>
												<span className="dps-scopeBadge dps-scopeBadgeWarn">{t("scope.orphanBadge")}</span>
											</div>
											<div className="dps-scopeRowActions">
												<IconButton
													icon="trash"
													label={t("scope.orphanClear")}
													danger
													disabled={locked}
													onClick={() => setOrphanConfirm({ ids: [layer.key] })}
												/>
											</div>
										</div>
										<div className="dps-scopeRowMeta">
											{layer.cwd === undefined ? null : (
												<span>
													<Icon name="folder" size={11} />
													{layer.cwd}
												</span>
											)}
											<span className={inherited === undefined && layer.planId === null ? "dps-scopePlan dps-scopePlanNone" : "dps-scopePlan"}>
												{planLabel}
											</span>
											<span className="dps-scopeTime" title={t("scope.configUpdatedAtHint")}>
												{t("scope.configUpdatedAt", { time: formatTime(layer.updatedAt, t) })}
											</span>
										</div>
									</article>
								);
							})}
						</div>
					)}
				</div>
			</Modal>

			<ConfirmDialog
				open={confirm !== undefined}
				title={t("scope.clear")}
				message={confirm === undefined
					? ""
					: t("scope.clearConfirm", { scope: t(SCOPE_LABEL_KEY[confirm.scope]), key: confirm.key })}
				confirmLabel={t("scope.clear")}
				cancelLabel={t("cancel")}
				danger
				busy={busy}
				onCancel={() => setConfirm(undefined)}
				onConfirm={() => {
					if (confirm !== undefined) void clearLayer(confirm.scope, confirm.key);
				}}
			/>
			<ConfirmDialog
				open={orphanConfirm !== undefined}
				title={t("scope.orphanClear")}
				message={orphanConfirm === undefined
					? ""
					: orphanConfirm.ids.length === 1
						? t("scope.orphanConfirm", { id: orphanConfirm.ids[0] })
						: t("scope.orphanConfirmAll", { count: orphanConfirm.ids.length })}
				confirmLabel={t("scope.orphanClear")}
				cancelLabel={t("cancel")}
				danger
				busy={busy}
				onCancel={() => setOrphanConfirm(undefined)}
				onConfirm={() => {
					if (orphanConfirm !== undefined) void pruneOrphans(orphanConfirm.ids);
				}}
			/>
			<Toast message={toast} />
		</TabPage>
	);
}
