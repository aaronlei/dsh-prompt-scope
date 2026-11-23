/**
 * 提示词库（设置页「提示词库」页签）。
 *
 * 覆盖需求 FR-3 / FR-8：列表、搜索、新建、编辑、复制、软删除（回收站）、恢复、
 * 导入/导出 JSON、按档案预览最终提示词。所有数据来自 Host op，本地只保存表单草稿。
 *
 * @module dsh-prompt-scope/client/components/PromptLibrary
 */
import { useCallback, useMemo, useRef, useState } from "react";
import type { ChangeEvent, ReactNode } from "react";
import { prompts, trash } from "../api.ts";
import type { PromptMode, PromptProfile, PromptPatch, TrashEntry, Translate } from "../types.ts";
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
	downloadJson,
	failureText,
	formatTime,
	readJsonFile,
	useAsync,
	useLocked,
	useToast,
} from "./shared.tsx";
import { Preview } from "./Preview.tsx";

/** 编辑中的提示词草稿。`id` 缺省表示新建。 */
interface PromptDraft {
	id?: string;
	name: string;
	description: string;
	body: string;
	mode: PromptMode;
	tagsText: string;
}

/** 提交前从草稿提取标签：逗号/空白分隔，去重去空。 */
function parseTags(text: string): string[] {
	const seen = new Set<string>();
	for (const piece of text.split(/[,，\s]+/)) {
		const tag = piece.trim();
		if (tag !== "") seen.add(tag);
	}
	return [...seen];
}

/** 把标签数组还原成输入框文本。 */
function tagsToText(tags: string[]): string {
	return tags.join(", ");
}

/** 导出用的可移植提示词结构：去掉 id/时间戳/软删除标记。 */
function serializePrompt(prompt: PromptProfile): Record<string, unknown> {
	return {
		name: prompt.name,
		description: prompt.description,
		body: prompt.body,
		mode: prompt.mode,
		tags: prompt.tags,
	};
}

/** 从导入的任意 JSON 中取出提示词对象数组。 */
function importedPromptList(value: unknown): unknown[] {
	if (Array.isArray(value)) return value;
	if (value !== null && typeof value === "object") {
		const record = value as Record<string, unknown>;
		if (Array.isArray(record.items)) return record.items;
		if (Array.isArray(record.prompts)) return record.prompts;
		return [value];
	}
	return [];
}

/** 把一条导入数据规整成 `prompt.create` 入参；不合法时返回 undefined。 */
function importedPromptInput(value: unknown): { name: string; description: string; body: string; mode: PromptMode; tags: string[] } | undefined {
	if (value === null || typeof value !== "object") return undefined;
	const record = value as Record<string, unknown>;
	if (typeof record.name !== "string" || record.name.trim() === "") return undefined;
	const tags = Array.isArray(record.tags) ? record.tags.filter((tag): tag is string => typeof tag === "string") : [];
	return {
		name: record.name.trim(),
		description: typeof record.description === "string" ? record.description : "",
		body: typeof record.body === "string" ? record.body : "",
		mode: record.mode === "replace" ? "replace" : "append",
		tags,
	};
}

/** 提示词库页签。 */
export function PromptLibrary(props: { t: Translate }): ReactNode {
	const { t } = props;
	const [draft, setDraft] = useState<PromptDraft | null>(null);
	const [saving, setSaving] = useState(false);
	const [actionError, setActionError] = useState<string | undefined>(undefined);
	const [search, setSearch] = useState("");
	const [confirm, setConfirm] = useState<
		{ kind: "prompt"; id: string; name: string } | { kind: "trash" } | undefined
	>(undefined);
	const [busy, setBusy] = useState(false);
	const [preview, setPreview] = useState<{ id: string; name: string } | undefined>(undefined);
	const [toast, showToast] = useToast();
	const locked = useLocked();
	const fileInput = useRef<HTMLInputElement | null>(null);

	const load = useCallback(async (): Promise<{ prompts: PromptProfile[]; trash: TrashEntry[]; trashError?: string }> => {
		const list = await prompts.list(true);
		if (!list.ok) throw new Error(failureText(list, t));
		const trashResult = await trash.list();
		return {
			prompts: list.items,
			trash: trashResult.ok ? trashResult.items : [],
			...(trashResult.ok ? {} : { trashError: failureText(trashResult, t) }),
		};
	}, [t]);
	const state = useAsync(load, [load]);

	const items = state.data?.prompts ?? [];
	const active = useMemo(() => items.filter((prompt) => prompt.deletedAt === undefined), [items]);
	const filtered = useMemo(() => {
		const keyword = search.trim().toLowerCase();
		if (keyword === "") return active;
		return active.filter((prompt) =>
			`${prompt.name}\n${prompt.description}\n${prompt.tags.join("\n")}`.toLowerCase().includes(keyword),
		);
	}, [active, search]);

	/** 保存草稿：新建走 `prompt.create`，编辑只提交改动字段。 */
	const saveDraft = async (): Promise<void> => {
		if (draft === null) return;
		const name = draft.name.trim();
		if (name === "") {
			setActionError(t("prompt.nameRequired"));
			return;
		}
		const tags = parseTags(draft.tagsText);
		setSaving(true);
		setActionError(undefined);
		const common = { name, description: draft.description, body: draft.body, mode: draft.mode, tags };
		const result = draft.id === undefined
			? await callApi(prompts.create(common), (failure) => setActionError(failureText(failure, t)))
			: await callApi(
				prompts.update(draft.id, common satisfies PromptPatch),
				(failure) => setActionError(failureText(failure, t)),
			);
		setSaving(false);
		if (result === undefined) return;
		setDraft(null);
		state.reload();
		showToast(t("save"));
	};

	/** 删除提示词（进回收站）。 */
	const deletePrompt = async (id: string): Promise<void> => {
		setBusy(true);
		const result = await callApi(prompts.delete(id), (failure) => setActionError(failureText(failure, t)));
		setBusy(false);
		setConfirm(undefined);
		if (result === undefined) return;
		state.reload();
		showToast(t("prompt.deleted"));
	};

	/** 复制提示词。 */
	const duplicatePrompt = async (id: string): Promise<void> => {
		const result = await callApi(prompts.duplicate(id), (failure) => setActionError(failureText(failure, t)));
		if (result === undefined) return;
		state.reload();
		showToast(t("prompt.duplicated"));
	};

	/** 从回收站恢复一条（`ref` 原样回传 Host）。 */
	const restoreTrash = async (entry: TrashEntry): Promise<void> => {
		const result = await callApi(trash.restore(entry.ref), (failure) => setActionError(failureText(failure, t)));
		if (result === undefined) return;
		state.reload();
		showToast(t("prompt.restored"));
	};

	/** 清空回收站（不可恢复操作，先确认）。 */
	const clearTrash = async (): Promise<void> => {
		setBusy(true);
		const result = await callApi(trash.clear(), (failure) => setActionError(failureText(failure, t)));
		setBusy(false);
		setConfirm(undefined);
		if (result === undefined) return;
		state.reload();
		showToast(t("prompt.clearTrash"));
	};

	/** 导入用户选择的 JSON 文件；逐条 create，统计成功数。 */
	const importFile = async (file: File): Promise<void> => {
		setActionError(undefined);
		let values: unknown;
		try {
			values = await readJsonFile(file);
		}
		catch (error) {
			setActionError(t("prompt.importFailed", { error: error instanceof Error ? error.message : String(error) }));
			return;
		}
		const candidates = importedPromptList(values);
		let imported = 0;
		let firstError: string | undefined;
		for (const candidate of candidates) {
			const input = importedPromptInput(candidate);
			if (input === undefined) continue;
			const result = await callApi(prompts.create(input), (failure) => {
				firstError ??= failureText(failure, t);
			});
			if (result !== undefined) imported += 1;
		}
		if (firstError !== undefined) setActionError(t("prompt.importFailed", { error: firstError }));
		if (imported > 0) {
			state.reload();
			showToast(t("prompt.importDone", { count: imported }));
		}
	};

	/** 导出单条或全部（可移植结构，不含内部 id 与时间戳）。 */
	const exportSelected = (): void => {
		if (draft === null) return;
		const payload = {
			name: draft.name,
			description: draft.description,
			body: draft.body,
			mode: draft.mode,
			tags: parseTags(draft.tagsText),
		};
		downloadJson(`prompt-${draft.name.trim().replace(/\s+/g, "-") || "untitled"}.json`, payload);
	};
	const exportOne = (prompt: PromptProfile): void => {
		downloadJson(`prompt-${prompt.id}.json`, serializePrompt(prompt));
	};
	const exportAll = (): void => {
		downloadJson("dsh-prompt-scope-prompts.json", { version: 1, prompts: active.map(serializePrompt) });
	};

	const trashEntries = state.data?.trash ?? [];

	return (
		<div className="dps-root dps-stack">
			<div className="dps-rowWrap">
				<TextInput
					value={search}
					onChange={setSearch}
					placeholder={t("prompt.searchPlaceholder")}
					className="dps-search"
				/>
				<span className="dps-muted dps-grow">{t("prompt.count", { count: active.length })}</span>
				<Button
					variant="primary"
					disabled={locked}
					title={locked ? t("session.locked") : undefined}
					onClick={() => {
						setActionError(undefined);
						setDraft({ name: "", description: "", body: "", mode: "append", tagsText: "" });
					}}
				>
					{t("prompt.new")}
				</Button>
				<Button onClick={() => fileInput.current?.click()} disabled={locked} title={locked ? t("session.locked") : undefined}>
					{t("prompt.import")}
				</Button>
				<Button onClick={exportAll} disabled={active.length === 0}>{t("prompt.exportAll")}</Button>
				<input
					ref={fileInput}
					type="file"
					accept="application/json,.json"
					style={{ display: "none" }}
					onChange={(event: ChangeEvent<HTMLInputElement>) => {
						const file = event.currentTarget.files?.[0];
						event.currentTarget.value = "";
						if (file !== undefined) void importFile(file);
					}}
				/>
			</div>
			<div className="dps-hint">{t("prompt.importHint")}</div>

			{locked ? <div className="dps-notice dps-noticeWarn">{t("session.locked")}</div> : null}
			{actionError === undefined ? null : <ErrorNotice message={actionError} />}
			{state.error === undefined ? null : (
				<>
					<ErrorNotice message={t("prompt.loadFailed", { error: state.error })} />
					<Button onClick={state.reload}>{t("retry")}</Button>
				</>
			)}

			{draft === null ? null : (
				<div className="dps-card">
					<div className="dps-cardHead">
						<h3 className="dps-cardTitle">{draft.id === undefined ? t("prompt.createTitle") : t("prompt.editTitle")}</h3>
						<div className="dps-cardActions">
							<Button onClick={() => setDraft(null)} disabled={saving}>{t("cancel")}</Button>
							<Button variant="primary" onClick={() => void saveDraft()} disabled={saving || locked}>
								{saving ? t("saving") : t("save")}
							</Button>
							<Button onClick={exportSelected} disabled={draft.name.trim() === ""}>{t("prompt.export")}</Button>
						</div>
					</div>
					<div className="dps-cardBody dps-stack">
						<div className="dps-fieldRow">
							<Field label={t("prompt.name")}>
								<TextInput
									value={draft.name}
									onChange={(name) => setDraft({ ...draft, name })}
									placeholder={t("prompt.name")}
								/>
							</Field>
							<Field label={t("prompt.mode")} hint={t("prompt.modeHint")}>
								<Select
									value={draft.mode}
									onChange={(mode) => setDraft({ ...draft, mode: mode === "replace" ? "replace" : "append" })}
								>
									<option value="append">{t("prompt.mode.append")}</option>
									<option value="replace">{t("prompt.mode.replace")}</option>
								</Select>
							</Field>
						</div>
						<Field label={t("prompt.description")}>
							<TextInput
								value={draft.description}
								onChange={(description) => setDraft({ ...draft, description })}
								placeholder={t("descriptionLabel")}
							/>
						</Field>
						<Field label={t("prompt.tags")}>
							<TextInput value={draft.tagsText} onChange={(tagsText) => setDraft({ ...draft, tagsText })} />
						</Field>
						<Field label={t("prompt.body")}>
							<TextArea
								value={draft.body}
								onChange={(body) => setDraft({ ...draft, body })}
								rows={12}
								placeholder={"# System prompt\n\nYou are …"}
							/>
						</Field>
					</div>
				</div>
			)}

			{state.loading ? <Loading t={t} /> : null}
			{!state.loading && filtered.length === 0 ? (
				<EmptyState title={t("prompt.empty")} hint={t("prompt.emptyHint")} />
			) : null}
			<ul className="dps-list">
				{filtered.map((prompt) => (
					<li key={prompt.id} className="dps-listItem">
						<div className="dps-listMain">
							<span className="dps-listName">{prompt.name}</span>
							{prompt.description === "" ? null : <span className="dps-listDesc">{prompt.description}</span>}
							<span className="dps-listMeta">
								<span>{prompt.mode === "replace" ? t("prompt.mode.replace") : t("prompt.mode.append")}</span>
								<span>{t("updatedAt")} {formatTime(prompt.updatedAt, t)}</span>
								<span className="dps-mono">{prompt.id}</span>
							</span>
							{prompt.tags.length === 0 ? null : (
								<span className="dps-tags">
									{prompt.tags.map((tag) => <span key={tag} className="dps-tag">{tag}</span>)}
								</span>
							)}
						</div>
						<div className="dps-listActions">
							<Button size="small" onClick={() => setPreview({ id: prompt.id, name: prompt.name })}>
								{t("prompt.preview")}
							</Button>
							<Button size="small" onClick={() => {
								setActionError(undefined);
								setDraft({
									id: prompt.id,
									name: prompt.name,
									description: prompt.description,
									body: prompt.body,
									mode: prompt.mode,
									tagsText: tagsToText(prompt.tags),
								});
							}}
							>
								{t("edit")}
							</Button>
							<Button size="small" disabled={locked} onClick={() => void duplicatePrompt(prompt.id)}>{t("duplicate")}</Button>
							<Button size="small" onClick={() => exportOne(prompt)}>{t("prompt.export")}</Button>
							<Button
								size="small"
								variant="danger"
								disabled={locked}
								onClick={() => setConfirm({ kind: "prompt", id: prompt.id, name: prompt.name })}
							>
								{t("delete")}
							</Button>
						</div>
					</li>
				))}
			</ul>

			<details className="dps-details">
				<summary className="dps-summary">{t("prompt.trashCount", { count: trashEntries.length })}</summary>
				<div className="dps-detailsBody dps-stack">
					<div className="dps-hint">{t("prompt.trashHint")}</div>
					{state.data?.trashError === undefined ? null : <ErrorNotice message={state.data.trashError} />}
					{trashEntries.length === 0 ? (
						<EmptyState title={t("prompt.trashEmpty")} />
					) : (
						<>
							<ul className="dps-list">
								{trashEntries.map((entry, index) => (
									<li key={`${index}-${String(entry.id ?? entry.name ?? "")}`} className="dps-listItem">
										<div className="dps-listMain">
											<span className="dps-listName">{entry.name ?? entry.id ?? t("unnamed")}</span>
											<span className="dps-listMeta">
												<span className="dps-mono">{entry.kind ?? ""}</span>
												<span>{t("prompt.trashedAt", { time: formatTime(entry.deletedAt, t) })}</span>
											</span>
										</div>
										<div className="dps-listActions">
											<Button
												size="small"
												onClick={() => void restoreTrash(entry)}
												disabled={locked || entry.ref === undefined}
												title={entry.ref === undefined ? t("unknown") : undefined}
											>
												{t("prompt.restore")}
											</Button>
										</div>
									</li>
								))}
							</ul>
							<div className="dps-rowWrap">
								<Button variant="danger" size="small" disabled={locked} onClick={() => setConfirm({ kind: "trash" })}>
									{t("prompt.clearTrash")}
								</Button>
							</div>
						</>
					)}
				</div>
			</details>

			<ConfirmDialog
				open={confirm !== undefined}
				title={t("confirmDelete")}
				message={confirm === undefined
					? ""
					: confirm.kind === "prompt"
						? t("prompt.deleteConfirm", { name: confirm.name })
						: t("prompt.clearTrashConfirm")}
				confirmLabel={confirm?.kind === "trash" ? t("prompt.clearTrash") : t("delete")}
				cancelLabel={t("cancel")}
				danger
				busy={busy}
				onCancel={() => setConfirm(undefined)}
				onConfirm={() => {
					if (confirm?.kind === "prompt") void deletePrompt(confirm.id);
					else if (confirm?.kind === "trash") void clearTrash();
				}}
			/>

			<Preview
				t={t}
				open={preview !== undefined}
				onClose={() => setPreview(undefined)}
				promptId={preview?.id}
				subject={preview?.name}
			/>
			{toast === undefined ? null : <div className="dps-toast">{toast}</div>}
		</div>
	);
}
