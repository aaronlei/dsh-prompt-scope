/**
 * 回收站（管理界面「回收站」页签）。
 *
 * 提示词、能力方案与会话层共用同一个软删除目录；这里统一列出、恢复或清空。
 * 独立成页签是因为回收站已不只服务提示词库：再折叠在提示词页签底部，
 * 管理方案或会话配置的软删除记录还要先绕到「提示词库」才能找到。
 *
 * @module dsh-prompt-scope/client/components/TrashView
 */
import { useCallback, useState } from "react";
import type { ReactNode } from "react";
import { trash } from "../api.ts";
import type { TrashEntry, Translate } from "../types.ts";
import {
	Badge,
	Button,
	CountChip,
	ConfirmDialog,
	EmptyState,
	ErrorNotice,
	Icon,
	IconButton,
	Loading,
	TabPage,
	Toast,
	Toolbar,
	callApi,
	failureText,
	formatTime,
	useAsync,
	useLocked,
	useToast,
} from "./shared.tsx";

/** 回收站条目种类的中文名；未知种类原样显示。 */
function trashKindLabel(t: Translate, kind: string | undefined): string {
	return kind === "layer" ? t("trash.kind.layer")
		: kind === "plan" ? t("trash.kind.plan")
			: kind === "prompt" ? t("trash.kind.prompt")
				: kind ?? "";
}

/** 回收站条目的展示名：会话层用短 id，避免一长串 session key 撑满列表。 */
function trashDisplayName(t: Translate, entry: TrashEntry): string {
	if (entry.kind !== "layer") return entry.name ?? entry.id ?? t("unnamed");
	const key = String(entry.id ?? entry.name ?? "");
	const core = key.startsWith("session-") ? key.slice("session-".length) : key;
	return t("trash.layerName", { id: core.length > 12 ? `${core.slice(0, 8)}…` : core });
}

/** 待确认的不可恢复操作：清空回收站，或永久删除其中一条。 */
type ConfirmTarget = { kind: "all" } | { kind: "entry"; entry: TrashEntry };

/** 回收站页签。 */
export function TrashView(props: { t: Translate }): ReactNode {
	const { t } = props;
	const locked = useLocked();
	const [busy, setBusy] = useState(false);
	/** 待确认的不可恢复操作：清空全部，或删除某一条；`undefined` 表示没有弹窗。 */
	const [confirm, setConfirm] = useState<ConfirmTarget | undefined>(undefined);
	const [actionError, setActionError] = useState<string | undefined>(undefined);
	const [toast, showToast] = useToast();

	const load = useCallback(async (): Promise<TrashEntry[]> => {
		const result = await trash.list();
		if (!result.ok) throw new Error(failureText(result, t));
		return result.items;
	}, [t]);
	const state = useAsync(load, [load]);
	const entries = state.data ?? [];

	/** 从回收站恢复一条（`ref` 原样回传 Host）。 */
	const restore = async (entry: TrashEntry): Promise<void> => {
		setActionError(undefined);
		const result = await callApi(trash.restore(entry.ref), (failure) => setActionError(failureText(failure, t)));
		if (result === undefined) return;
		state.reload();
		showToast(t("trash.restored"));
	};

	/** 永久删除一条（不可恢复操作，先确认）；其余条目保留。 */
	const removeOne = async (entry: TrashEntry): Promise<void> => {
		setBusy(true);
		setActionError(undefined);
		const result = await callApi(trash.delete(entry.ref), (failure) => setActionError(failureText(failure, t)));
		setBusy(false);
		setConfirm(undefined);
		if (result === undefined) return;
		state.reload();
		showToast(t("trash.deleteDone"));
	};

	/** 清空回收站（不可恢复操作，先确认）。 */
	const clear = async (): Promise<void> => {
		setBusy(true);
		setActionError(undefined);
		const result = await callApi(trash.clear(), (failure) => setActionError(failureText(failure, t)));
		setBusy(false);
		setConfirm(undefined);
		if (result === undefined) return;
		state.reload();
		showToast(t("trash.clear"));
	};

	return (
		<TabPage>
			<Toolbar>
				<CountChip>{t("trash.count", { count: entries.length })}</CountChip>
				<span className="dps-grow" />
				<Button
					variant="danger"
					size="small"
					disabled={locked || entries.length === 0}
					onClick={() => setConfirm({ kind: "all" })}
				>
					<Icon name="trash" size={13} />
					{t("trash.clear")}
				</Button>
			</Toolbar>
			<div className="dps-hint">{t("trash.hint")}</div>

			{locked ? <div className="dps-notice dps-noticeWarn">{t("session.locked")}</div> : null}
			{actionError === undefined ? null : <ErrorNotice message={actionError} />}
			{state.error === undefined ? null : (
				<>
					<ErrorNotice message={t("trash.loadFailed", { error: state.error })} />
					<Button onClick={state.reload}>{t("retry")}</Button>
				</>
			)}

			{state.loading ? <Loading t={t} /> : null}
			{!state.loading && entries.length === 0 ? (
				<EmptyState icon="archive" title={t("trash.empty")} hint={t("trash.emptyHint")} />
			) : null}
			{entries.length === 0 ? null : (
				<ul className="dps-list">
					{entries.map((entry, index) => (
						<li key={`${index}-${String(entry.id ?? entry.name ?? "")}`} className="dps-listItem dps-kindTrash">
							<div className="dps-listMain">
								<div className="dps-listHeader">
									<span
										className="dps-listName"
										title={entry.kind === "layer" ? String(entry.name ?? entry.id ?? "") : undefined}
									>
										{trashDisplayName(t, entry)}
									</span>
									<Badge>{trashKindLabel(t, entry.kind)}</Badge>
								</div>
								<span className="dps-listMeta">
									<span>{t("trash.trashedAt", { time: formatTime(entry.deletedAt, t) })}</span>
								</span>
							</div>
							<div className="dps-listActions">
								<Button
									size="small"
									onClick={() => void restore(entry)}
									disabled={locked || entry.ref === undefined}
									title={entry.ref === undefined ? t("unknown") : undefined}
								>
									<Icon name="restore" size={13} />
									{t("trash.restore")}
								</Button>
								<IconButton
									icon="trash"
									label={t("delete")}
									danger
									onClick={() => setConfirm({ kind: "entry", entry })}
									disabled={locked || entry.ref === undefined}
								/>
							</div>
						</li>
					))}
				</ul>
			)}

			<ConfirmDialog
				open={confirm !== undefined}
				title={t("confirmDelete")}
				message={confirm === undefined
					? ""
					: confirm.kind === "all"
						? t("trash.clearConfirm")
						: t("trash.deleteConfirm", { name: trashDisplayName(t, confirm.entry) })}
				confirmLabel={confirm?.kind === "all" ? t("trash.clear") : t("delete")}
				cancelLabel={t("cancel")}
				danger
				busy={busy}
				onCancel={() => setConfirm(undefined)}
				onConfirm={() => {
					if (confirm === undefined) return;
					if (confirm.kind === "all") void clear();
					else void removeOne(confirm.entry);
				}}
			/>
			<Toast message={toast} />
		</TabPage>
	);
}
