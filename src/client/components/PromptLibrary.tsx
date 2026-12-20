/**
 * 人设档案（管理页「人设档案」页面）。
 *
 * 覆盖需求 FR-3 / FR-8：列表、搜索、新建、编辑、复制、软删除（回收站）、恢复、
 * 导入/导出 JSON、按档案预览最终提示词。所有数据来自 Host op，本地只保存表单草稿。
 *
 * @module dsh-prompt-scope/client/components/PromptLibrary
 */
import { useCallback, useMemo, useRef, useState } from "react";
import type { ChangeEvent, ReactNode } from "react";
import { prompts } from "../api.ts";
import { clonePlacement, defaultPlacement, placementFromLegacy, placementOf, placementSummary } from "../modes.ts";
import type { PromptPatch, PromptPlacement, PromptProfile, Translate } from "../types.ts";
import {
	Button,
	CountChip,
	ConfirmDialog,
	EmptyState,
	ErrorNotice,
	Field,
	Icon,
	IconButton,
	Loading,
	Modal,
	SearchField,
	TabPage,
	Toast,
	Toolbar,
	TextArea,
	TextInput,
	callApi,
	downloadJson,
	failureText,
	formatTime,
	matchesKeyword,
	parseTags,
	readJsonFile,
	tagsToText,
	useAsync,
	useLocked,
	useToast,
} from "./shared.tsx";
import { Preview } from "./Preview.tsx";
import { PlacementEditor } from "./PlacementEditor.tsx";

/** 编辑中的提示词草稿。`id` 缺省表示新建。 */
interface PromptDraft {
	id?: string;
	name: string;
	description: string;
	placement: PromptPlacement;
	tagsText: string;
}

/** 导出用的可移植提示词结构：去掉 id/时间戳/软删除标记。 */
function serializePrompt(prompt: PromptProfile): Record<string, unknown> {
	return {
		name: prompt.name,
		description: prompt.description,
		placement: placementOf(prompt),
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
function importedPromptInput(value: unknown): { name: string; description: string; placement: PromptPlacement; tags: string[] } | undefined {
	if (value === null || typeof value !== "object") return undefined;
	const record = value as Record<string, unknown>;
	if (typeof record.name !== "string" || record.name.trim() === "") return undefined;
	const tags = Array.isArray(record.tags) ? record.tags.filter((tag): tag is string => typeof tag === "string") : [];
	// 新格式带 placement：原样采用（字段由 Host 再校验）；旧格式按 mode+body 派生。
	const placement = record.placement !== undefined
		? clonePlacement(record.placement as PromptPlacement)
		: placementFromLegacy(record.mode as PromptProfile["mode"], typeof record.body === "string" ? record.body : "");
	return {
		name: record.name.trim(),
		description: typeof record.description === "string" ? record.description : "",
		placement,
		tags,
	};
}

/** 人设档案页面。 */
export function PromptLibrary(props: { t: Translate }): ReactNode {
	const { t } = props;
	const [draft, setDraft] = useState<PromptDraft | null>(null);
	const [saving, setSaving] = useState(false);
	const [actionError, setActionError] = useState<string | undefined>(undefined);
	const [search, setSearch] = useState("");
	const [confirm, setConfirm] = useState<{ kind: "prompt"; id: string; name: string } | undefined>(undefined);
	const [busy, setBusy] = useState(false);
	const [preview, setPreview] = useState<{ id: string; name: string } | undefined>(undefined);
	const [toast, showToast] = useToast();
	const locked = useLocked();
	const fileInput = useRef<HTMLInputElement | null>(null);

	/** 关闭编辑弹层；保存中不允许关闭。 */
	const closeDraft = (): void => {
		if (saving) return;
		setDraft(null);
	};

	/** 打开新建草稿：工具栏与空状态共用一个入口。 */
	const startCreate = (): void => {
		setActionError(undefined);
		setDraft({ name: "", description: "", placement: defaultPlacement(), tagsText: "" });
	};

	const load = useCallback(async (): Promise<{ prompts: PromptProfile[] }> => {
		const list = await prompts.list(true);
		if (!list.ok) throw new Error(failureText(list, t));
		return { prompts: list.items };
	}, [t]);
	const state = useAsync(load, [load]);

	const items = state.data?.prompts ?? [];
	const active = useMemo(() => items.filter((prompt) => prompt.deletedAt === undefined), [items]);
	const filtered = useMemo(
		() => active.filter((prompt) => matchesKeyword(search, prompt.name, prompt.description, ...prompt.tags)),
		[active, search],
	);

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
		const common = { name, description: draft.description, placement: draft.placement, tags };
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
			placement: draft.placement,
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

	return (
		<TabPage>
			<Toolbar>
				<SearchField
					value={search}
					onChange={setSearch}
					placeholder={t("search.placeholder")}
					clearLabel={t("search.clear")}
				/>
				<CountChip>{t("prompt.count", { count: search === "" ? active.length : filtered.length })}</CountChip>
				<span className="dps-grow" />
				<Button
					variant="primary"
					disabled={locked}
					title={locked ? t("session.locked") : undefined}
					onClick={startCreate}
				>
					<Icon name="plus" size={14} />
					{t("prompt.new")}
				</Button>
				<Button
					onClick={() => fileInput.current?.click()}
					disabled={locked}
					title={locked ? t("session.locked") : t("prompt.importHint")}
				>
					<Icon name="import" size={14} />
					{t("prompt.import")}
				</Button>
				<Button variant="ghost" onClick={exportAll} disabled={active.length === 0}>
					<Icon name="export" size={14} />
					{t("prompt.exportAll")}
				</Button>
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
			</Toolbar>

			{locked ? <div className="dps-notice dps-noticeWarn">{t("session.locked")}</div> : null}
			{actionError === undefined ? null : <ErrorNotice message={actionError} />}
			{state.error === undefined ? null : (
				<>
					<ErrorNotice message={t("prompt.loadFailed", { error: state.error })} />
					<Button onClick={state.reload}>{t("retry")}</Button>
				</>
			)}

			{state.loading ? <Loading t={t} /> : null}
			{!state.loading && filtered.length === 0 ? (
				<EmptyState
					icon="prompt"
					title={search === "" ? t("prompt.empty") : t("search.empty", { keyword: search })}
					hint={search === "" ? t("prompt.emptyHint") : undefined}
				>
					{search === "" ? (
						<Button variant="primary" disabled={locked} onClick={startCreate}>
							<Icon name="plus" size={14} />
							{t("prompt.new")}
						</Button>
					) : null}
				</EmptyState>
			) : null}
			<ul className="dps-list">
				{filtered.map((prompt) => (
					<li key={prompt.id} className="dps-listItem dps-kindPrompt" title={prompt.id}>
						<div className="dps-listMain">
							<div className="dps-listHeader">
								<span className="dps-listName">{prompt.name}</span>
								{prompt.tags.length === 0 ? null : (
									<span className="dps-tags">
										{prompt.tags.map((tag) => <span key={tag} className="dps-tag">{tag}</span>)}
									</span>
								)}
							</div>
							{prompt.description === "" ? null : <span className="dps-listDesc">{prompt.description}</span>}
							<span className="dps-listMeta">
								<span>{placementSummary(prompt, t)}</span>
								<span>{t("updatedAt")} {formatTime(prompt.updatedAt, t)}</span>
							</span>
						</div>
						<div className="dps-listActions">
							<Button size="small" onClick={() => {
								setActionError(undefined);
								setDraft({
									id: prompt.id,
									name: prompt.name,
									description: prompt.description,
									placement: clonePlacement(placementOf(prompt)),
									tagsText: tagsToText(prompt.tags),
								});
							}}
							>
								<Icon name="edit" size={13} />
								{t("edit")}
							</Button>
							<IconButton
								icon="preview"
								label={t("prompt.preview")}
								onClick={() => setPreview({ id: prompt.id, name: prompt.name })}
							/>
							<IconButton
								icon="copy"
								label={t("duplicate")}
								disabled={locked}
								onClick={() => void duplicatePrompt(prompt.id)}
							/>
							<IconButton icon="export" label={t("prompt.export")} onClick={() => exportOne(prompt)} />
							<IconButton
								icon="trash"
								label={t("delete")}
								danger
								disabled={locked}
								onClick={() => setConfirm({ kind: "prompt", id: prompt.id, name: prompt.name })}
							/>
						</div>
					</li>
				))}
			</ul>

			<Modal
				open={draft !== null}
				title={draft === null ? "" : draft.id === undefined ? t("prompt.createTitle") : t("prompt.editTitle")}
				subtitle={t("placement.sectionHint")}
				className="dps-modalWide"
				onClose={closeDraft}
				footer={(
					<>
						<Button
							variant="ghost"
							onClick={exportSelected}
							disabled={draft === null || draft.name.trim() === ""}
						>
							<Icon name="export" size={14} />
							{t("prompt.export")}
						</Button>
						<span className="dps-grow" />
						<Button onClick={closeDraft} disabled={saving}>{t("cancel")}</Button>
						<Button variant="primary" onClick={() => void saveDraft()} disabled={saving || locked}>
							{saving ? t("saving") : t("save")}
						</Button>
					</>
				)}
			>
				{draft === null ? null : (
					<div className="dps-stack">
						{actionError === undefined ? null : <ErrorNotice message={actionError} />}
						<Field label={t("prompt.name")}>
							<TextInput
								value={draft.name}
								onChange={(name) => setDraft({ ...draft, name })}
								placeholder={t("prompt.name")}
							/>
						</Field>
						<Field label={t("prompt.description")}>
							<TextArea
								value={draft.description}
								onChange={(description) => setDraft({ ...draft, description })}
								placeholder={t("descriptionLabel")}
								rows={2}
							/>
						</Field>
						<Field label={t("prompt.tags")}>
							<TextInput value={draft.tagsText} onChange={(tagsText) => setDraft({ ...draft, tagsText })} />
						</Field>
						<Field label={t("placement.title")} hint={t("placement.sectionHint")}>
							<PlacementEditor
								placement={draft.placement}
								onChange={(placement) => setDraft({ ...draft, placement })}
								t={t}
								disabled={locked}
							/>
						</Field>
					</div>
				)}
			</Modal>

			<ConfirmDialog
				open={confirm !== undefined}
				title={t("confirmDelete")}
				message={confirm === undefined ? "" : t("prompt.deleteConfirm", { name: confirm.name })}
				confirmLabel={t("delete")}
				cancelLabel={t("cancel")}
				danger
				busy={busy}
				onCancel={() => setConfirm(undefined)}
				onConfirm={() => {
					if (confirm !== undefined) void deletePrompt(confirm.id);
				}}
			/>

			<Preview
				t={t}
				open={preview !== undefined}
				onClose={() => setPreview(undefined)}
				promptId={preview?.id}
				subject={preview?.name}
			/>
			<Toast message={toast} />
		</TabPage>
	);
}
