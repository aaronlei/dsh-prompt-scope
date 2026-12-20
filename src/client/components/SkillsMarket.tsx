/**
 * 「Skills 市场」页签：添加多个 Skills 市场 / 技能库，浏览并安装技能。
 *
 * 来源列表保存在全局设置 `skillMarkets`（settings.get/save）；目录与安装走
 * `market.*` ops。安装后的技能落在 `<插件数据目录>/skills`，由 Host 的补充
 * 技能发现以 `skill-market` 来源扫描，继续受「技能来源」页与各会话开关控制。
 *
 * @module dsh-prompt-scope/client/components/SkillsMarket
 */
import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { market as marketApi, settings as settingsApi } from "../api.ts";
import { isDefaultMarketLocation, remoteMarketInfo } from "../../skill-market-platform.ts";
import type {
	InstalledSkillInfo,
	MarketCatalogInfo,
	MarketSkillInfo,
	SkillMarketKind,
	SkillMarketSource,
	Translate,
} from "../types.ts";
import {
	Badge,
	Button,
	ConfirmDialog,
	Disclosure,
	EmptyState,
	ErrorNotice,
	Field,
	Icon,
	Loading,
	Modal,
	SearchField,
	Select,
	TabPage,
	TextInput,
	Toast,
	callApi,
	failureText,
	useAsync,
	useLocked,
	useToast,
} from "./shared.tsx";
import { Pager } from "./Pager.tsx";
import { MarketPreview } from "./MarketPreview.tsx";

/** 来源类型展示与输入提示。 */
const KIND_META: Record<SkillMarketKind, {
	labelKey: string;
	placeholderKey: string;
	hintKey: string;
}> = {
	"skills-sh": {
		labelKey: "market.kind.skills-sh",
		placeholderKey: "market.locationPlaceholder.skills-sh",
		hintKey: "market.locationHint.skills-sh",
	},
	github: {
		labelKey: "market.kind.github",
		placeholderKey: "market.locationPlaceholder.github",
		hintKey: "market.locationHint.github",
	},
	local: {
		labelKey: "market.kind.local",
		placeholderKey: "market.locationPlaceholder.local",
		hintKey: "market.locationHint.local",
	},
};

/** 页面加载结果：来源列表 + 已安装技能。 */
interface MarketPageData {
	sources: SkillMarketSource[];
	installed: InstalledSkillInfo[];
}

/** 一个目录条目：展示元数据与安装 / 卸载入口。 */
function MarketItemRow(props: {
	item: MarketSkillInfo;
	source: SkillMarketSource;
	t: Translate;
	locked: boolean;
	busy: boolean;
	onInstall: (item: MarketSkillInfo) => void;
	onPreview: (item: MarketSkillInfo) => void;
	onUninstall: (name: string) => void;
}): ReactNode {
	const { item, source, t, locked, busy } = props;
	const installedHere = item.installed === true && item.installedSourceId === source.id;
	const installedElsewhere = item.installed === true && !installedHere;
	const installLabel = installedHere
		? t("market.reinstall")
		: installedElsewhere ? t("market.overwriteInstall") : t("market.install");
	return (
		<div className="dps-card">
			<div className="dps-cardBody dps-stack">
				<div className="dps-rowWrap">
					<span className="dps-mono dps-listName">{item.name}</span>
					{item.installed === true ? (
						<Badge tone={installedHere ? "ok" : "warn"}>
							{installedHere ? t("market.installedBadge") : t("market.installedElsewhere")}
						</Badge>
					) : null}
					{item.origin !== undefined ? <Badge>{item.origin}</Badge> : null}
					{item.version !== undefined ? <Badge>{t("market.version", { version: item.version })}</Badge> : null}
					{item.installs !== undefined ? (
						<span className="dps-faint">{t("market.installs", { count: item.installs })}</span>
					) : null}
					<span className="dps-grow" />
					<Button size="small" onClick={() => props.onPreview(item)}>
						<Icon name="preview" size={13} />
						{t("market.preview")}
					</Button>
					{item.installed === true ? (
						<Button
							size="small"
							disabled={locked || busy}
							onClick={() => props.onUninstall(item.name)}
						>
							{t("market.uninstall")}
						</Button>
					) : null}
					<Button
						size="small"
						variant={item.installed === true ? "default" : "primary"}
						disabled={locked || busy}
						onClick={() => props.onInstall(item)}
					>
						{busy ? t("market.installing") : installLabel}
					</Button>
				</div>
				{item.description === "" ? null : <div className="dps-hint">{item.description}</div>}
				{item.path !== undefined && item.path !== "." ? (
					<span className="dps-mono dps-faint">{item.path}</span>
				) : null}
			</div>
		</div>
	);
}

/** 一个来源的目录浏览区。 */
function SourceBrowser(props: {
	source: SkillMarketSource;
	t: Translate;
	locked: boolean;
	/** 外部（已安装列表 / 其他来源）发生变化后触发目录重读。 */
	externalRevision: number;
	onChanged: () => void;
	showToast: (message: string) => void;
}): ReactNode {
	const { source, t, locked, showToast } = props;
	// 远程市场的搜索门槛/留空行为随平台不同（skills.sh / SkillsMP / Tessl）。
	const remoteInfo = source.kind === "skills-sh" ? remoteMarketInfo(source.location) : undefined;
	const needsKeyword = remoteInfo !== undefined && !remoteInfo.allowEmptyQuery;
	const [queryDraft, setQueryDraft] = useState("");
	const [query, setQuery] = useState("");
	const [page, setPage] = useState(1);
	const [pageSize, setPageSize] = useState(10);
	const [refreshNonce, setRefreshNonce] = useState(0);
	const [busyId, setBusyId] = useState<string | undefined>(undefined);
	const [pendingOverwrite, setPendingOverwrite] = useState<MarketSkillInfo | undefined>(undefined);
	const [pendingUninstall, setPendingUninstall] = useState<string | undefined>(undefined);
	/** 正在预览的技能条目；undefined = 预览弹层关闭。 */
	const [previewItem, setPreviewItem] = useState<MarketSkillInfo | undefined>(undefined);

	// 切换来源时清空搜索与分页，避免把上一个来源的关键字带过去。
	useEffect(() => {
		setQueryDraft("");
		setQuery("");
		setPage(1);
	}, [source.id]);

	// 本地库 / GitHub 库直接按输入过滤（目录已缓存）；skills.sh 的搜索需要显式提交，
	// 避免每次按键都向远端发请求。
	useEffect(() => {
		if (source.kind === "skills-sh") {
			// 清空搜索框时直接回到榜单，不需要再点一次「搜索」。
			if (queryDraft.trim() === "") {
				setQuery("");
				setPage(1);
			}
			return;
		}
		setQuery(queryDraft.trim());
		setPage(1);
	}, [queryDraft, source.kind]);

	const load = useCallback(async (): Promise<MarketCatalogInfo> => {
		// 必须带关键词的平台（如 SkillsMP）在未输入关键词时先给提示，不发空搜索。
		if (needsKeyword && query === "") {
			return { source, items: [], total: 0, hasMore: false, page: 1, pageSize };
		}
		const result = await marketApi.catalog({
			sourceId: source.id,
			...(query === "" ? {} : { query }),
			page,
			pageSize,
			...(refreshNonce > 0 ? { refresh: true } : {}),
		});
		if (!result.ok) throw new Error(failureText(result, t));
		return result;
	}, [source, needsKeyword, query, page, pageSize, refreshNonce, t]);
	const state = useAsync(load, [load, props.externalRevision]);
	const waitingForQuery = needsKeyword && query === "";

	const submitSearch = (): void => {
		const value = queryDraft.trim();
		if (remoteInfo !== undefined) {
			if (value === "") {
				if (!remoteInfo.allowEmptyQuery) {
					showToast(t("market.searchRequired"));
					return;
				}
				setQuery("");
				setPage(1);
				return;
			}
			if (value.length < remoteInfo.searchMin) {
				showToast(t("market.searchMin", { count: remoteInfo.searchMin }));
				return;
			}
			setQuery(value);
			setPage(1);
			return;
		}
		if (value === "") {
			setQuery("");
			setPage(1);
			return;
		}
		setQuery(value);
		setPage(1);
	};

	const install = async (item: MarketSkillInfo, overwrite: boolean): Promise<void> => {
		setBusyId(item.id);
		const result = await callApi(
			marketApi.install({ sourceId: source.id, skillId: item.id, overwrite }),
			(failure) => {
				if (failure.code === "conflict" && !overwrite) setPendingOverwrite(item);
				else showToast(failureText(failure, t));
			},
		);
		setBusyId(undefined);
		if (result === undefined) return;
		setPendingOverwrite(undefined);
		showToast(t("market.installSuccess", { name: result.item.name }));
		props.onChanged();
	};

	const uninstall = async (name: string): Promise<void> => {
		const result = await callApi(marketApi.uninstall(name), (failure) => showToast(failureText(failure, t)));
		if (result === undefined) return;
		setPendingUninstall(undefined);
		showToast(t("market.uninstallSuccess", { name }));
		props.onChanged();
	};

	const items = state.data?.items ?? [];
	const total = state.data?.total;
	const totalPages = Math.max(1, Math.ceil((total ?? items.length) / pageSize));

	return (
		<div className="dps-panelSection">
			<h3 className="dps-panelSectionTitle">
				<span>
					<span className="dps-sectionIcon"><Icon name="skill" size={15} /></span>
					{t("market.browseTitle", { name: source.name })}
				</span>
				<span className="dps-sectionCount">{t("market.catalogCount", { count: total ?? items.length })}</span>
			</h3>
			<div className="dps-rowWrap">
				<Badge tone="brand">{t(KIND_META[source.kind].labelKey)}</Badge>
				<span className="dps-mono dps-faint">{source.location}</span>
				{source.ref === undefined ? null : <Badge>{t("market.ref", { ref: source.ref })}</Badge>}
				{source.path === undefined ? null : <Badge>{t("market.subpath", { path: source.path })}</Badge>}
				<span className="dps-grow" />
				<Button
					size="small"
					disabled={state.loading}
					onClick={() => setRefreshNonce((value) => value + 1)}
				>
					<Icon name="refresh" size={13} />
					{t("market.refresh")}
				</Button>
			</div>
			<form
				className="dps-rowWrap"
				onSubmit={(event) => {
					event.preventDefault();
					submitSearch();
				}}
			>
				<SearchField
					value={queryDraft}
					onChange={setQueryDraft}
					placeholder={t("market.searchPlaceholder")}
					label={t("market.searchPlaceholder")}
					clearLabel={t("market.searchClear")}
				/>
				{source.kind === "skills-sh" ? (
					<Button size="small" type="submit">{t("market.search")}</Button>
				) : null}
			</form>
			<div className="dps-hint">
				{remoteInfo === undefined
					? t("market.searchHint.library")
					: t(remoteInfo.platform === "skillsmp"
						? "market.searchHint.skillsmp"
						: remoteInfo.platform === "tessl"
							? "market.searchHint.tessl"
							: "market.searchHint.skills-sh")}
			</div>

			{state.loading && state.data === undefined ? <Loading t={t} /> : null}
			{state.error === undefined ? null : (
				<>
					<ErrorNotice message={t("loadFailed", { error: state.error })} />
					<Button onClick={state.reload}>{t("retry")}</Button>
				</>
			)}
			{state.data !== undefined && items.length === 0 ? (
				waitingForQuery
					? <EmptyState icon="skill" title={t("market.searchRequired")} />
					: <EmptyState icon="skill" title={t("market.catalogEmpty")} hint={t("market.catalogEmptyHint")} />
			) : null}
			{items.length === 0 ? null : (
				<div className="dps-stack">
					{items.map((item) => (
						<MarketItemRow
							key={`${item.id}\n${item.name}`}
							item={item}
							source={source}
							t={t}
							locked={locked}
							busy={busyId === item.id}
							onInstall={(current) => {
								const installedHere = current.installed === true && current.installedSourceId === source.id;
								void install(current, installedHere);
							}}
							onPreview={(current) => setPreviewItem(current)}
							onUninstall={(name) => setPendingUninstall(name)}
						/>
					))}
				</div>
			)}
			<Pager
				page={page}
				totalPages={totalPages}
				pageSize={pageSize}
				onPageChange={setPage}
				onPageSizeChange={(size) => {
					setPageSize(size);
					setPage(1);
				}}
				t={t}
			/>

			<MarketPreview
				key={previewItem?.id ?? "closed"}
				t={t}
				open={previewItem !== undefined}
				source={source}
				item={previewItem}
				onClose={() => setPreviewItem(undefined)}
			/>
			<ConfirmDialog
				open={pendingOverwrite !== undefined}
				title={t("market.overwriteTitle")}
				message={pendingOverwrite === undefined
					? ""
					: t("market.overwriteMessage", { name: pendingOverwrite.name })}
				confirmLabel={t("market.overwriteConfirm")}
				cancelLabel={t("cancel")}
				busy={busyId !== undefined}
				onCancel={() => setPendingOverwrite(undefined)}
				onConfirm={() => {
					if (pendingOverwrite !== undefined) void install(pendingOverwrite, true);
				}}
			/>
			<ConfirmDialog
				open={pendingUninstall !== undefined}
				title={t("market.uninstallTitle")}
				message={pendingUninstall === undefined
					? ""
					: t("market.uninstallMessage", { name: pendingUninstall })}
				confirmLabel={t("market.uninstall")}
				cancelLabel={t("cancel")}
				danger
				onCancel={() => setPendingUninstall(undefined)}
				onConfirm={() => {
					if (pendingUninstall !== undefined) void uninstall(pendingUninstall);
				}}
			/>
		</div>
	);
}

/** 「Skills 市场」页签。 */
export function SkillsMarket(props: { t: Translate }): ReactNode {
	const { t } = props;
	const locked = useLocked();
	const [toast, showToast] = useToast();
	const [selectedId, setSelectedId] = useState<string | undefined>(undefined);
	const [kind, setKind] = useState<SkillMarketKind>("skills-sh");
	const [nameInput, setNameInput] = useState("");
	const [locationInput, setLocationInput] = useState("");
	const [saving, setSaving] = useState(false);
	const [actionError, setActionError] = useState<string | undefined>(undefined);
	const [pendingRemove, setPendingRemove] = useState<SkillMarketSource | undefined>(undefined);
	const [pendingUninstall, setPendingUninstall] = useState<string | undefined>(undefined);
	const [externalRevision, setExternalRevision] = useState(0);
	const [editingId, setEditingId] = useState<string | undefined>(undefined);
	const [formOpen, setFormOpen] = useState(false);

	const load = useCallback(async (): Promise<MarketPageData> => {
		const [settingsResult, installedResult] = await Promise.all([settingsApi.skills(), marketApi.installed()]);
		if (!settingsResult.ok) throw new Error(failureText(settingsResult, t));
		if (!installedResult.ok) throw new Error(failureText(installedResult, t));
		return {
			sources: settingsResult.settings?.skillMarkets ?? [],
			installed: installedResult.items,
		};
	}, [t]);
	const state = useAsync(load, [load]);

	const sources = state.data?.sources ?? [];
	const installed = state.data?.installed ?? [];
	const selected = sources.find((source) => source.id === selectedId) ?? sources[0];

	const saveSources = async (next: SkillMarketSource[], successMessage: string): Promise<boolean> => {
		setSaving(true);
		setActionError(undefined);
		const result = await callApi(
			settingsApi.save({ skillMarkets: next }),
			(failure) => setActionError(failureText(failure, t)),
		);
		setSaving(false);
		if (result === undefined) return false;
		state.reload();
		setExternalRevision((value) => value + 1);
		showToast(successMessage);
		return true;
	};

	const resetSourceForm = (): void => {
		setEditingId(undefined);
		setKind("skills-sh");
		setNameInput("");
		setLocationInput("");
		setFormOpen(false);
	};

	/** 关闭来源弹层；保存中不允许关闭。 */
	const closeSourceForm = (): void => {
		if (saving) return;
		resetSourceForm();
	};

	/** 打开「添加来源」弹层：清空上次编辑残留的字段。 */
	const startCreate = (): void => {
		setActionError(undefined);
		setEditingId(undefined);
		setKind("skills-sh");
		setNameInput("");
		setLocationInput("");
		setFormOpen(true);
	};

	const startEdit = (source: SkillMarketSource): void => {
		setActionError(undefined);
		setEditingId(source.id);
		setKind(source.kind);
		setNameInput(source.name);
		setLocationInput(source.location);
		setFormOpen(true);
	};

	const submitSource = async (): Promise<void> => {
		const location = locationInput.trim();
		if (location === "") {
			setActionError(t("market.locationRequired"));
			return;
		}
		const trimmedName = nameInput.trim();
		const editing = editingId === undefined ? undefined : sources.find((source) => source.id === editingId);
		let next: SkillMarketSource[];
		if (editing === undefined) {
			next = [
				...sources,
				{
					// id 由 Host 按来源身份重新计算，占位值不会被采用。
					id: "",
					kind,
					name: trimmedName,
					location,
				},
			];
		}
		else {
			const keepIdentityExtras = editing.kind === kind && editing.location === location;
			next = sources.map((source) => source.id !== editingId ? source : {
				id: source.id,
				kind,
				name: trimmedName,
				location,
				...(keepIdentityExtras && source.ref !== undefined ? { ref: source.ref } : {}),
				...(keepIdentityExtras && source.path !== undefined ? { path: source.path } : {}),
			});
		}
		const saved = await saveSources(next, t(editing === undefined ? "market.added" : "market.updated"));
		if (!saved) return;
		const editedId = editingId;
		resetSourceForm();
		if (editedId !== undefined) setSelectedId(editedId);
	};

	const removeSource = async (source: SkillMarketSource): Promise<void> => {
		const next = sources.filter((item) => item.id !== source.id);
		const saved = await saveSources(next, t("market.removed"));
		if (!saved) return;
		setPendingRemove(undefined);
		if (selectedId === source.id) setSelectedId(undefined);
		if (editingId === source.id) resetSourceForm();
	};

	const uninstallSkill = async (name: string): Promise<void> => {
		const result = await callApi(marketApi.uninstall(name), (failure) => showToast(failureText(failure, t)));
		if (result === undefined) return;
		setPendingUninstall(undefined);
		showToast(t("market.uninstallSuccess", { name }));
		state.reload();
		setExternalRevision((value) => value + 1);
	};

	const meta = KIND_META[kind];

	return (
		<TabPage>
			{state.loading && state.data === undefined ? <Loading t={t} /> : null}
			{state.error === undefined ? null : (
				<>
					<ErrorNotice message={t("loadFailed", { error: state.error })} />
					<Button onClick={state.reload}>{t("retry")}</Button>
				</>
			)}
			{actionError === undefined ? null : <ErrorNotice message={actionError} />}
			{locked ? <div className="dps-notice dps-noticeWarn">{t("market.locked")}</div> : null}

			{state.data === undefined ? null : (
				<>
					<div className="dps-panelSection">
						<h3 className="dps-panelSectionTitle">
							<span>
								<span className="dps-sectionIcon"><Icon name="skill" size={15} /></span>
								{t("market.sources")}
							</span>
							<span className="dps-inline">
								<span className="dps-sectionCount">
									{t("market.summary", { sources: sources.length, installed: installed.length })}
								</span>
								<Button
									size="small"
									variant="primary"
									disabled={locked}
									title={locked ? t("session.locked") : undefined}
									onClick={startCreate}
								>
									<Icon name="plus" size={14} />
									{t("market.addTitle")}
								</Button>
							</span>
						</h3>
						<Disclosure label={t("market.rules")} title={t("market.rules")} icon="info">
							<div className="dps-hint">{t("market.warning")}</div>
							<div className="dps-hint">{t("market.howItWorks")}</div>
						</Disclosure>

						{sources.length === 0 ? (
							<EmptyState
								icon="skill"
								title={t("market.emptySources")}
								hint={t("market.emptySourcesHint")}
							/>
						) : (
							<div className="dps-stack">
								{sources.map((source) => {
									const active = selected?.id === source.id;
									const builtin = source.kind === "skills-sh" && isDefaultMarketLocation(source.location);
									return (
										<div key={source.id} className={active ? "dps-card dps-sourceCardActive" : "dps-card"}>
											<div className="dps-cardBody dps-stack">
												<div className="dps-rowWrap">
													<Badge tone="brand">{t(KIND_META[source.kind].labelKey)}</Badge>
													<span className="dps-listName">{source.name}</span>
													{builtin ? <Badge>{t("market.builtin")}</Badge> : null}
													<span className="dps-grow" />
													<Button
														size="small"
														variant={active ? "default" : "ghost"}
														onClick={() => setSelectedId(source.id)}
													>
														{active ? t("market.browsing") : t("market.browse")}
													</Button>
													{builtin ? null : (
														<>
															<Button
																size="small"
																disabled={locked || saving}
																onClick={() => startEdit(source)}
															>
																{t("edit")}
															</Button>
															<Button
																size="small"
																variant="danger"
																disabled={locked || saving}
																onClick={() => setPendingRemove(source)}
															>
																{t("market.remove")}
															</Button>
														</>
													)}
												</div>
												<div className="dps-rowWrap">
													<span className="dps-mono dps-faint dps-pathText" title={source.location}>
														{source.location}
													</span>
													{source.ref === undefined ? null : <Badge>{t("market.ref", { ref: source.ref })}</Badge>}
													{source.path === undefined ? null : <Badge>{t("market.subpath", { path: source.path })}</Badge>}
												</div>
											</div>
										</div>
									);
								})}
							</div>
						)}
					</div>

					{selected === undefined ? null : (
						<SourceBrowser
							key={selected.id}
							source={selected}
							t={t}
							locked={locked}
							externalRevision={externalRevision}
							onChanged={() => {
								state.reload();
								setExternalRevision((value) => value + 1);
							}}
							showToast={showToast}
						/>
					)}

					<div className="dps-panelSection">
						<h3 className="dps-panelSectionTitle">
							<span>
								<span className="dps-sectionIcon"><Icon name="archive" size={15} /></span>
								{t("market.installedTitle")}
							</span>
							<span className="dps-sectionCount">{installed.length}</span>
						</h3>
						<div className="dps-hint">{t("market.installedHint")}</div>
						{installed.length === 0 ? (
							<EmptyState icon="archive" title={t("market.installedEmpty")} />
						) : (
							<div className="dps-stack">
								{installed.map((item) => (
									<div key={item.name} className="dps-card">
										<div className="dps-cardBody dps-stack">
											<div className="dps-rowWrap">
												<span className="dps-mono dps-listName">{item.name}</span>
												{item.sourceName === undefined ? null : (
													<Badge>{t("market.installedFrom", { source: item.sourceName })}</Badge>
												)}
												<span className="dps-grow" />
												<Button
													size="small"
													disabled={locked}
													onClick={() => setPendingUninstall(item.name)}
												>
													{t("market.uninstall")}
												</Button>
											</div>
											{item.description === "" ? null : <div className="dps-hint">{item.description}</div>}
											<span className="dps-mono dps-faint dps-pathText" title={item.path}>{item.path}</span>
										</div>
									</div>
								))}
							</div>
						)}
					</div>

					<ConfirmDialog
						open={pendingRemove !== undefined}
						title={t("market.removeTitle")}
						message={pendingRemove === undefined
							? ""
							: t("market.removeMessage", { name: pendingRemove.name })}
						confirmLabel={t("market.remove")}
						cancelLabel={t("cancel")}
						danger
						onCancel={() => setPendingRemove(undefined)}
						onConfirm={() => {
							if (pendingRemove !== undefined) void removeSource(pendingRemove);
						}}
					/>
					<Modal
						open={formOpen}
						title={editingId === undefined ? t("market.addTitle") : t("market.editTitle")}
						onClose={closeSourceForm}
						footer={(
							<>
								<Button onClick={closeSourceForm} disabled={saving}>{t("cancel")}</Button>
								<Button
									variant="primary"
									disabled={locked || saving}
									onClick={() => void submitSource()}
								>
									<Icon name={editingId === undefined ? "plus" : "check"} size={14} />
									{saving
										? t("saving")
										: editingId === undefined ? t("market.add") : t("market.save")}
								</Button>
							</>
						)}
					>
						<div className="dps-stack">
							{actionError === undefined ? null : <ErrorNotice message={actionError} />}
							<div className="dps-fieldRow">
								<Field label={t("market.kind")}>
									<Select value={kind} onChange={(value) => setKind(value as SkillMarketKind)}>
										<option value="skills-sh">{t("market.kind.skills-sh")}</option>
										<option value="github">{t("market.kind.github")}</option>
										<option value="local">{t("market.kind.local")}</option>
									</Select>
								</Field>
								<Field label={t("market.name")} hint={t("market.nameHint")}>
									<TextInput
										value={nameInput}
										onChange={setNameInput}
										placeholder={t("market.namePlaceholder")}
									/>
								</Field>
							</div>
							<Field label={t("market.location")} hint={t(meta.hintKey)}>
								<TextInput
									value={locationInput}
									onChange={setLocationInput}
									placeholder={t(meta.placeholderKey)}
								/>
							</Field>
						</div>
					</Modal>
					<ConfirmDialog
						open={pendingUninstall !== undefined}
						title={t("market.uninstallTitle")}
						message={pendingUninstall === undefined
							? ""
							: t("market.uninstallMessage", { name: pendingUninstall })}
						confirmLabel={t("market.uninstall")}
						cancelLabel={t("cancel")}
						danger
						onCancel={() => setPendingUninstall(undefined)}
						onConfirm={() => {
							if (pendingUninstall !== undefined) void uninstallSkill(pendingUninstall);
						}}
					/>
					<Toast message={toast} />
				</>
			)}
		</TabPage>
	);
}
