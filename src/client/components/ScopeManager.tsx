/**
 * 作用域管理（设置页「作用域」页签）。
 *
 * 三层作用域 global / workspace / session，优先级 session > workspace > global
 * （requirements FR-4）。页面展示 Host 的 `overview` 结果，编辑与清除分别走
 * `layer.set` / `layer.clear`；workspace 层的 key 按设计用 `sha1(cwd)` 前 16 位，
 * 浏览器可用 WebCrypto 时本地推导，不可用时允许手填。
 *
 * @module dsh-prompt-scope/client/components/ScopeManager
 */
import { useCallback, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { layers, overview, plans } from "../api.ts";
import type { AgentSession, Overrides, Plan, ScopeKind, ScopeLayer, Translate } from "../types.ts";
import {
	Button,
	ConfirmDialog,
	EmptyState,
	ErrorNotice,
	Field,
	Loading,
	Select,
	TextArea,
	TextInput,
	callApi,
	failureText,
	formatTime,
	useAsync,
	useLocked,
	useToast,
} from "./shared.tsx";

/** 作用域下拉的显示顺序：由具体到通用。 */
const SCOPE_ORDER: ScopeKind[] = ["session", "workspace", "global"];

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

/** 解析覆盖项 JSON；非对象返回 `undefined`。 */
function parseOverrides(text: string): Overrides | undefined {
	const trimmed = text.trim();
	if (trimmed === "") return {};
	const parsed: unknown = JSON.parse(trimmed);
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
export function ScopeManager(props: { t: Translate }): ReactNode {
	const { t } = props;
	const locked = useLocked();
	const [draft, setDraft] = useState<LayerDraft | null>(null);
	const [saving, setSaving] = useState(false);
	const [actionError, setActionError] = useState<string | undefined>(undefined);
	const [confirm, setConfirm] = useState<{ scope: ScopeKind; key: string } | undefined>(undefined);
	const [busy, setBusy] = useState(false);
	const [toast, showToast] = useToast();

	const load = useCallback(async (): Promise<{ layers: ScopeLayer[]; agents: AgentSession[]; plans: Plan[] }> => {
		const [overviewResult, planResult] = await Promise.all([overview(), plans.list()]);
		if (!overviewResult.ok) throw new Error(failureText(overviewResult, t));
		if (!planResult.ok) throw new Error(failureText(planResult, t));
		const sorted = [...overviewResult.layers].sort((left, right) => {
			const byScope = SCOPE_ORDER.indexOf(left.scope) - SCOPE_ORDER.indexOf(right.scope);
			return byScope !== 0 ? byScope : right.updatedAt.localeCompare(left.updatedAt);
		});
		return { layers: sorted, agents: overviewResult.agents, plans: planResult.items };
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

	/** 修改草稿字段。 */
	const patchDraft = (patch: Partial<LayerDraft>): void => {
		setDraft((current) => (current === null ? current : { ...current, ...patch }));
	};

	/** 选择作用域时重置 key 的默认值。 */
	const changeScope = (scope: ScopeKind): void => {
		if (draft === null) return;
		setDraft({ ...draft, scope, key: scope === "global" ? "global" : "", cwd: "" });
	};

	/** 保存草稿：workspace 层可只给 cwd，由 Host 推导 key；手填 key 时由 Host 校验一致性。 */
	const saveDraft = async (): Promise<void> => {
		if (draft === null) return;
		setActionError(undefined);
		let overrides: Overrides;
		try {
			const parsed = parseOverrides(draft.overridesText);
			if (parsed === undefined) throw new Error(t("error.badRequest"));
			overrides = parsed;
		}
		catch (error) {
			patchDraft({ overridesError: t("scope.invalidJson", { error: error instanceof Error ? error.message : String(error) }) });
			return;
		}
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

	const layerItems = data?.layers ?? [];

	return (
		<div className="dps-root dps-stack">
			<div className="dps-rowWrap">
				<span className="dps-muted dps-grow">{t("scope.priority")}</span>
				<Button
					variant="primary"
					disabled={locked}
					title={locked ? t("session.locked") : undefined}
					onClick={() => {
						setActionError(undefined);
						setDraft(emptyDraft("global"));
					}}
				>
					{t("scope.newLayer")}
				</Button>
			</div>

			{locked ? <div className="dps-notice dps-noticeWarn">{t("session.locked")}</div> : null}
			{actionError === undefined ? null : <ErrorNotice message={actionError} />}
			{state.error === undefined ? null : (
				<>
					<ErrorNotice message={t("scope.loadFailed", { error: state.error })} />
					<Button onClick={state.reload}>{t("retry")}</Button>
				</>
			)}

			{draft === null ? null : (
				<div className="dps-card">
					<div className="dps-cardHead">
						<h3 className="dps-cardTitle">{t("scope.editLayer")}</h3>
						<div className="dps-cardActions">
							<Button onClick={() => setDraft(null)} disabled={saving}>{t("cancel")}</Button>
							<Button variant="primary" onClick={() => void saveDraft()} disabled={saving || locked}>
								{saving ? t("saving") : t("save")}
							</Button>
						</div>
					</div>
					<div className="dps-cardBody dps-stack">
						<div className="dps-fieldRow">
							<Field label={t("scope.scope")}>
								<Select value={draft.scope} onChange={(next) => changeScope(next as ScopeKind)}>
									{SCOPE_ORDER.map((scope) => (
										<option key={scope} value={scope}>{t(SCOPE_LABEL_KEY[scope])}</option>
									))}
								</Select>
							</Field>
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
						) : (
							<>
								<Field label={t("scope.knownSessions")}>
									<div className="dps-rowWrap">
										{(data?.agents ?? []).length === 0 ? <span className="dps-muted">{t("empty")}</span> : null}
										{(data?.agents ?? []).map((agent) => (
											<Button
												key={agent.sessionId}
												size="small"
												onClick={() => patchDraft({ key: agent.sessionId })}
												title={agent.title ?? agent.sessionId}
											>
												{agent.title ?? agent.sessionId}
											</Button>
										))}
									</div>
								</Field>
								<Field label={t("scope.key")} hint={t("scope.sessionKeyHint")}>
									<TextInput value={draft.key} onChange={(key) => patchDraft({ key })} />
								</Field>
							</>
						)}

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
			{!state.loading && layerItems.length === 0 ? (
				<EmptyState title={t("scope.empty")} hint={t("scope.emptyHint")} />
			) : null}
			{layerItems.length === 0 ? null : (
				<div className="dps-tableWrap">
					<table className="dps-table">
						<thead>
							<tr>
								<th>{t("scope.scope")}</th>
								<th>{t("scope.key")}</th>
								<th>{t("scope.plan")}</th>
								<th>{t("updatedAt")}</th>
								<th>{t("actions")}</th>
							</tr>
						</thead>
						<tbody>
							{layerItems.map((layer) => (
								<tr key={`${layer.scope}-${layer.key}`}>
									<td>{t(SCOPE_LABEL_KEY[layer.scope])}</td>
									<td>
										<span className="dps-mono">{layer.key}</span>
										{layer.cwd === undefined ? null : <div className="dps-faint">{layer.cwd}</div>}
									</td>
									<td>{layer.planId === null ? t("scope.planNone") : planNames.get(layer.planId) ?? layer.planId}</td>
									<td>{formatTime(layer.updatedAt, t)}</td>
									<td>
										<div className="dps-rowWrap">
											<Button
												size="small"
												onClick={() => {
													setActionError(undefined);
													setDraft(draftOfLayer(layer));
												}}
											>
												{t("edit")}
											</Button>
											<Button
												size="small"
												variant="danger"
												disabled={locked}
												onClick={() => setConfirm({ scope: layer.scope, key: layer.key })}
											>
												{t("scope.clear")}
											</Button>
										</div>
									</td>
								</tr>
							))}
						</tbody>
					</table>
				</div>
			)}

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
			{toast === undefined ? null : <div className="dps-toast">{toast}</div>}
		</div>
	);
}
