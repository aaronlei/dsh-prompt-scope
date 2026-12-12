/**
 * 技能来源管理（管理界面「技能来源」页签）。
 *
 * 全局设置，不是会话级开关：控制本插件补充发现的技能扫描根与按来源排除。
 * 官方 Agent 预设内 `skill-filesystem` 的扫描根不在本页控制范围，页面顶部明确提示；
 * 指令文件目录（`AGENTS.md`）是另一件事，独立在「指令来源」页签。
 *
 * @module dsh-prompt-scope/client/components/SkillSources
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { catalog, settings as settingsApi } from "../api.ts";
import { UNKNOWN_SOURCE_RANK } from "../skill-groups.ts";
import type { SkillRootInfo, SkillSettingsValues, SkillSourcesInfo, SkillSummary, Translate } from "../types.ts";
import { PathListSection } from "./PathList.tsx";
import {
	Badge,
	Button,
	Checkbox,
	Disclosure,
	ErrorNotice,
	Icon,
	Loading,
	TabPage,
	Toast,
	callApi,
	failureText,
	isAbsolutePath,
	useAsync,
	useLocked,
	useToast,
} from "./shared.tsx";

/** 设置页加载结果：settings.get + 当前目录实际发现的技能（按来源分组用）。 */
interface SourcesData extends SkillSourcesInfo {
	catalogSkills: SkillSummary[];
}

/** 本页草稿：只有技能根与排除来源；指令文件目录归「指令来源」页签。 */
type SkillSourcesDraft = Pick<SkillSettingsValues, "skillRoots" | "disabledSkillSources">;

/** 由 Host 返回推导草稿（用户设置部分）。 */
function draftOf(data: SourcesData): SkillSourcesDraft {
	return {
		skillRoots: [...(data.settings?.skillRoots ?? [])],
		disabledSkillSources: [...data.effective.disabledSkillSources],
	};
}

/**
 * 渲染一行来源说明：符号写法 + 真实目录 + 存在性 + 含义。
 *
 * 「DSH 提供的来源」与「排除来源」共用同一个渲染，避免两处字段各写一遍后走样。
 */
function SourceRow(props: {
	root: SkillRootInfo;
	/** 当前从该来源发现的技能；空数组表示这个来源暂时没有技能。 */
	skills: readonly SkillSummary[];
	t: Translate;
	extra?: ReactNode;
	trailing?: ReactNode;
}): ReactNode {
	const { root, skills, t, extra, trailing } = props;
	// 当前有技能来自该来源时高亮整张卡片：这是「这个分组真的在提供技能」的直接信号。
	const classes = skills.length > 0 ? "dps-card dps-sourceCardActive" : "dps-card";
	const inUse = skills.length > 0;
	return (
		<div className={classes}>
			<div className="dps-cardBody dps-stack">
				<div className="dps-rowWrap">
					<Badge tone="brand">
						{root.rank === UNKNOWN_SOURCE_RANK
							? t("sources.rankUnknown")
							: t("sources.rank", { rank: root.rank })}
					</Badge>
					<span className="dps-mono dps-listName">{root.source}</span>
					<Badge tone={inUse ? "ok" : "default"}>{inUse ? t("sources.inUse") : t("sources.notInUse")}</Badge>
					<span className="dps-grow" />
					{/* 与「指令来源」页一致：存在性徽标放在行尾归属与排除勾选之前。 */}
					<Badge tone={root.exists === true ? "ok" : "warn"}>
						{root.exists === true ? t("sources.exists") : t("sources.missing")}
					</Badge>
					{trailing}
					{extra}
				</div>
				<div className="dps-rowWrap">
					<span className="dps-mono dps-faint">{root.path}</span>
					<Icon name="chevron" size={11} className="dps-chevronForward" />
					{root.resolvedPath === undefined ? (
						skills.length > 0 ? (
							<span className="dps-faint">{t("sources.noSingleDir", { count: skills.length })}</span>
						) : (
							<span className="dps-faint">
								{t("sources.unresolved")}：{root.unresolved ?? t("sources.unresolvedUnknown")}
							</span>
						)
					) : (
						<span className="dps-mono">{root.resolvedPath}</span>
					)}
				</div>
				<div className="dps-hint">{root.note}</div>
				<Disclosure
					label={t("sources.skillsTitle", { count: skills.length })}
					title={t("sources.skillsTitle", { count: skills.length })}
				>
					{skills.length === 0 ? (
						<div className="dps-hint">{t("sources.skillsEmpty")}</div>
					) : (
						<div className="dps-popoverStack">
							{skills.map((skill) => (
								<div key={skill.name} className="dps-popoverStack">
									<span className="dps-tag dps-tagAccent dps-mono">{skill.name}</span>
									{typeof skill.path === "string" && skill.path !== "" ? (
										<span className="dps-faint dps-mono dps-skillPath">{skill.path}</span>
									) : null}
								</div>
							))}
						</div>
					)}
				</Disclosure>
			</div>
		</div>
	);
}

/** 由 DSH 提供的来源（含运行时注册）；`openai-*` 是本插件补充发现的。 */
const DSH_SOURCES = new Set([
	"project-dsh",
	"project-agents",
	"custom",
	"user-dsh",
	"user-agents",
	"bundled",
	"runtime",
]);

/** 技能来源页签。 */
export function SkillSources(props: { t: Translate }): ReactNode {
	const { t } = props;
	const locked = useLocked();
	const [draft, setDraft] = useState<SkillSourcesDraft | undefined>(undefined);
	const [newSkillRoot, setNewSkillRoot] = useState("");
	const [saving, setSaving] = useState(false);
	const [actionError, setActionError] = useState<string | undefined>(undefined);
	const [toast, showToast] = useToast();

	const load = useCallback(async (): Promise<SourcesData> => {
		const [settingsResult, catalogResult] = await Promise.all([settingsApi.skills(), catalog.skills()]);
		if (!settingsResult.ok) throw new Error(failureText(settingsResult, t));
		return { ...settingsResult, catalogSkills: catalogResult.ok ? catalogResult.items : [] };
	}, [t]);
	const state = useAsync(load, [load]);

	// 数据刷新后重建草稿；保存前用户编辑不会触发 reload。
	useEffect(() => {
		if (state.data === undefined) return;
		setDraft(draftOf(state.data));
	}, [state.data]);

	/** 当前目录发现的技能按来源分组；来源页据此展示每个来源的真实技能清单。 */
	const skillsBySource = useMemo(() => {
		const grouped = new Map<string, SkillSummary[]>();
		for (const skill of state.data?.catalogSkills ?? []) {
			const key = typeof skill.source === "string" ? skill.source : "";
			const bucket = grouped.get(key);
			if (bucket === undefined) grouped.set(key, [skill]);
			else bucket.push(skill);
		}
		for (const items of grouped.values()) items.sort((left, right) => left.name.localeCompare(right.name));
		return grouped;
	}, [state.data?.catalogSkills]);

	// 按 rank 升序展示：与 DSH 的优先级一致（数值小的先匹配）。
	// 运行期才发现、表里没有的来源排在最后，按名字排，便于发现未覆盖的来源。
	const sourceOptions = useMemo(() => {
		const labels = new Set<string>([
			...(state.data?.knownSources ?? []),
			...[...skillsBySource.keys()].filter((source) => source !== ""),
			...(draft?.disabledSkillSources ?? []),
		]);
		const rankOf = (source: string): number => state.data?.sourceRoots[source]?.rank ?? UNKNOWN_SOURCE_RANK;
		return [...labels].sort((left, right) => rankOf(left) - rankOf(right) || left.localeCompare(right));
	}, [state.data, draft?.disabledSkillSources, skillsBySource]);

	/** 追加一个自定义技能根；校验失败时不改动草稿。 */
	const addSkillRoot = (raw: string): void => {
		if (draft === undefined) return;
		const value = raw.trim();
		if (value === "" || !isAbsolutePath(value)) {
			setActionError(t("path.invalid"));
			return;
		}
		if (draft.skillRoots.includes(value)) {
			setActionError(t("path.duplicate"));
			return;
		}
		setDraft({ ...draft, skillRoots: [...draft.skillRoots, value] });
		setNewSkillRoot("");
		setActionError(undefined);
	};

	/** 移除第 index 个自定义技能根。 */
	const removeSkillRoot = (index: number): void => {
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
		// 只提交本页字段：指令文件目录归「指令来源」页签，不被本页清空。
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
		<TabPage>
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
					<div className="dps-panelSection">
						<h3 className="dps-panelSectionTitle">
							<span>
								<span className="dps-sectionIcon"><Icon name="skill" size={15} /></span>
								{t("sources.all")}
							</span>
							<span className="dps-sectionCount">
								{t("sources.summary", {
									skills: state.data.catalogSkills.length,
									sources: [...skillsBySource.keys()].filter((source) => source !== "").length,
								})}
							</span>
						</h3>
						<Disclosure label={t("rules.title")} title={t("rules.title")} icon="info">
							<div className="dps-hint">{t("sources.allHint")}</div>
						</Disclosure>
						<div className="dps-stack">
							{sourceOptions.map((source) => {
								const info = state.data?.sourceRoots[source] ?? {
									path: t("sources.pathUnknown"),
									source,
									rank: UNKNOWN_SOURCE_RANK,
									note: t("sources.noNote"),
									unresolved: t("sources.unresolvedUnknown"),
								};
								const skills = skillsBySource.get(source) ?? [];
								const ownedByDsh = DSH_SOURCES.has(source);
								return (
									<SourceRow
										key={source}
										root={info}
										skills={skills}
										t={t}
										extra={(
											<Checkbox
												checked={draft.disabledSkillSources.includes(source)}
												disabled={locked}
												label={t("sources.exclude")}
												onChange={(checked) => toggleSource(source, checked)}
											/>
										)}
										trailing={(
											<Badge>
												{ownedByDsh ? t("sources.fromDsh") : t("sources.fromPlugin")}
											</Badge>
										)}
									/>
								);
							})}
						</div>
						<div className="dps-hint">{t("sources.projectHint")}</div>
					</div>

					<PathListSection
						t={t}
						locked={locked}
						spec={{
							title: t("sources.custom"),
							hint: t("sources.customHint"),
							placeholder: t("sources.rootPlaceholder"),
							empty: t("sources.emptyRoots"),
							deployment: state.data.deployment.extraSkillRoots,
						}}
						values={draft.skillRoots}
						onAdd={addSkillRoot}
						onRemove={removeSkillRoot}
						input={{ value: newSkillRoot, onChange: setNewSkillRoot }}
					/>

					<div className="dps-rowWrap" style={{ justifyContent: "flex-end" }}>
						<Button variant="primary" disabled={locked || saving} onClick={() => void save()}>
							<Icon name="check" size={14} />
							{saving ? t("saving") : t("save")}
						</Button>
					</div>
					<Toast message={toast} />
				</>
			)}
		</TabPage>
	);
}
