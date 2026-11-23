/**
 * 技能来源管理（插件卡片页的「技能来源」页签）。
 *
 * 全局设置，不是会话级开关：控制本插件补充发现的扫描根（OpenAI 标准目录总开关、
 * 用户追加根）与按来源排除。官方 Agent 预设内 `skill-filesystem` 的扫描根不在本页
 * 控制范围，页面顶部明确提示。
 *
 * @module dsh-prompt-scope/client/components/SkillSources
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { catalog, settings as settingsApi } from "../api.ts";
import type { SkillRootInfo, SkillSettingsValues, SkillSourcesInfo, Translate } from "../types.ts";
import {
	Button,
	Checkbox,
	EmptyState,
	ErrorNotice,
	Loading,
	TextInput,
	callApi,
	failureText,
	useAsync,
	useLocked,
	useToast,
} from "./shared.tsx";

/** 设置页加载结果：settings.get + 当前目录实际来源。 */
interface SourcesData extends SkillSourcesInfo {
	catalogSources: string[];
}

/** 由 Host 返回推导草稿（用户设置部分）。 */
function draftOf(data: SourcesData): SkillSettingsValues {
	return {
		skillRoots: [...(data.settings?.skillRoots ?? [])],
		disabledSkillSources: [...data.effective.disabledSkillSources],
	};
}

/** 判断明显的绝对路径（前端预检；最终以 Host 校验为准）。 */
function isAbsolutePath(value: string): boolean {
	return value.startsWith("/") || /^[A-Za-z]:[\\/]/u.test(value) || value.startsWith("\\\\");
}

/**
 * 渲染一行来源说明：符号写法 + 真实目录 + 存在性 + 含义。
 *
 * 「DSH 提供的来源」与「排除来源」共用同一个渲染，避免两处字段各写一遍后走样。
 */
function SourceRow(props: { root: SkillRootInfo; t: Translate; extra?: ReactNode }): ReactNode {
	const { root, t, extra } = props;
	return (
		<div className="dps-card">
			<div className="dps-cardBody dps-stack">
				<div className="dps-rowWrap">
					<span className="dps-mono">{root.path}</span>
					<span className="dps-faint">· {root.source}</span>
					{extra}
				</div>
				{root.resolvedPath === undefined ? (
					<div className="dps-faint">
						{t("sources.unresolved")}：{root.unresolved ?? t("sources.unresolvedUnknown")}
					</div>
				) : (
					<div className="dps-rowWrap">
						<span className="dps-faint">{t("sources.realPath")}</span>
						<span className="dps-mono">{root.resolvedPath}</span>
						<span className="dps-faint">
							{root.exists === true ? t("sources.exists") : t("sources.missing")}
						</span>
					</div>
				)}
				<div className="dps-faint">{root.note}</div>
			</div>
		</div>
	);
}

/** 技能来源页签。 */
export function SkillSources(props: { t: Translate }): ReactNode {
	const { t } = props;
	const locked = useLocked();
	const [draft, setDraft] = useState<SkillSettingsValues | undefined>(undefined);
	const [newRoot, setNewRoot] = useState("");
	const [saving, setSaving] = useState(false);
	const [actionError, setActionError] = useState<string | undefined>(undefined);
	const [toast, showToast] = useToast();

	const load = useCallback(async (): Promise<SourcesData> => {
		const [settingsResult, catalogResult] = await Promise.all([settingsApi.skills(), catalog.skills()]);
		if (!settingsResult.ok) throw new Error(failureText(settingsResult, t));
		const catalogSources = catalogResult.ok
			? catalogResult.items
				.map((item) => item.source)
				.filter((source): source is string => typeof source === "string" && source !== "")
			: [];
		return { ...settingsResult, catalogSources };
	}, [t]);
	const state = useAsync(load, [load]);

	// 数据刷新后重建草稿；保存前用户编辑不会触发 reload。
	useEffect(() => {
		if (state.data === undefined) return;
		setDraft(draftOf(state.data));
	}, [state.data]);

	const sourceOptions = useMemo(() => {
		const labels = new Set<string>([
			...(state.data?.knownSources ?? []),
			...(state.data?.catalogSources ?? []),
			...(draft?.disabledSkillSources ?? []),
		]);
		return [...labels].sort();
	}, [state.data, draft?.disabledSkillSources]);

	const addRoot = (): void => {
		if (draft === undefined) return;
		const root = newRoot.trim();
		if (root === "" || !isAbsolutePath(root)) {
			setActionError(t("sources.invalidRoot"));
			return;
		}
		if (draft.skillRoots.some((existing) => existing === root)) {
			setActionError(t("sources.duplicateRoot"));
			return;
		}
		setDraft({ ...draft, skillRoots: [...draft.skillRoots, root] });
		setNewRoot("");
		setActionError(undefined);
	};

	const removeRoot = (index: number): void => {
		if (draft === undefined) return;
		setDraft({ ...draft, skillRoots: draft.skillRoots.filter((_, current) => current !== index) });
	};

	const toggleSource = (source: string, checked: boolean): void => {
		if (draft === undefined) return;
		const next = checked
			? [...new Set([...draft.disabledSkillSources, source])]
			: draft.disabledSkillSources.filter((item) => item !== source);
		setDraft({ ...draft, disabledSkillSources: next });
	};

	const save = async (): Promise<void> => {
		if (draft === undefined) return;
		setSaving(true);
		setActionError(undefined);
		const result = await callApi(
			settingsApi.save({
				skillRoots: draft.skillRoots,
				disabledSkillSources: draft.disabledSkillSources,
			}),
			(failure) => setActionError(failureText(failure, t)),
		);
		setSaving(false);
		if (result === undefined) return;
		state.reload();
		showToast(t("sources.saved"));
	};

	return (
		<div className="dps-panelSection">
			{state.loading && state.data === undefined ? <Loading t={t} /> : null}
			{state.error === undefined ? null : (
				<>
					<ErrorNotice message={t("loadFailed", { error: state.error })} />
					<Button onClick={state.reload}>{t("retry")}</Button>
				</>
			)}
			{actionError === undefined ? null : <ErrorNotice message={actionError} />}
			{locked ? <div className="dps-notice dps-noticeWarn">{t("session.locked")}</div> : null}

			{state.data === undefined || draft === undefined ? null : (
				<>
					<div className="dps-notice">{t("sources.hint")}</div>

					<div className="dps-panelSection">
						<h3 className="dps-panelSectionTitle">{t("sources.builtin")}</h3>
						<div className="dps-hint">{t("sources.builtinHint")}</div>
						<div className="dps-stack">
							{state.data.hostRoots.map((root) => (
								<SourceRow key={`${root.source}:${root.path}`} root={root} t={t} />
							))}
						</div>
						<div className="dps-hint">{t("sources.projectHint")}</div>
					</div>

					{state.data.deployment.extraSkillRoots.length === 0 ? null : (
						<div className="dps-panelSection">
							<h3 className="dps-panelSectionTitle">{t("sources.deployment")}</h3>
							<div className="dps-stack">
								{state.data.deployment.extraSkillRoots.map((root) => (
									<div key={root} className="dps-card">
										<div className="dps-cardBody dps-mono">{root}</div>
									</div>
								))}
							</div>
							<div className="dps-hint">{t("sources.deploymentHint")}</div>
						</div>
					)}

					<div className="dps-panelSection">
						<h3 className="dps-panelSectionTitle">{t("sources.custom")}</h3>
						<div className="dps-hint">{t("sources.customHint")}</div>
						{draft.skillRoots.length === 0 ? (
							<EmptyState title={t("sources.emptyRoots")} />
						) : (
							<div className="dps-stack">
								{draft.skillRoots.map((root, index) => (
									<div key={`${root}:${String(index)}`} className="dps-card">
										<div className="dps-cardBody dps-rowWrap">
											<span className="dps-mono">{root}</span>
											<Button size="small" variant="danger" disabled={locked} onClick={() => removeRoot(index)}>
												{t("sources.remove")}
											</Button>
										</div>
									</div>
								))}
							</div>
						)}
						<div className="dps-rowWrap">
							<TextInput
								value={newRoot}
								onChange={setNewRoot}
								placeholder={t("sources.rootPlaceholder")}
								disabled={locked}
							/>
							<Button disabled={locked} onClick={addRoot}>{t("sources.addRoot")}</Button>
						</div>
					</div>

					<div className="dps-panelSection">
						<h3 className="dps-panelSectionTitle">{t("sources.excluded")}</h3>
						<div className="dps-hint">{t("sources.excludedHint")}</div>
						{sourceOptions.length === 0 ? <EmptyState title={t("sources.noSources")} /> : (
							<div className="dps-stack">
								{sourceOptions.map((source) => {
									const info = state.data?.sourceRoots[source] ?? {
										path: t("sources.pathUnknown"),
										source,
										note: t("sources.noNote"),
										unresolved: t("sources.unresolvedUnknown"),
									};
									const inUse = (state.data?.catalogSources ?? []).includes(source);
									return (
										<SourceRow
											key={source}
											root={info}
											t={t}
											extra={(
												<>
													<span className="dps-faint">
														{inUse ? t("sources.inUse") : t("sources.notInUse")}
													</span>
													<Checkbox
														checked={draft.disabledSkillSources.includes(source)}
														disabled={locked}
														label={t("sources.exclude")}
														onChange={(checked) => toggleSource(source, checked)}
													/>
												</>
											)}
										/>
									);
								})}
							</div>
						)}
					</div>

					<div className="dps-rowWrap">
						<Button variant="primary" disabled={locked || saving} onClick={() => void save()}>
							{saving ? t("saving") : t("save")}
						</Button>
					</div>
					{toast === undefined ? null : <div className="dps-toast">{toast}</div>}
				</>
			)}
		</div>
	);
}
