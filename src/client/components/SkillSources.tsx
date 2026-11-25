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
import type { SkillRootInfo, SkillSettingsValues, SkillSourcesInfo, SkillSummary, Translate } from "../types.ts";
import {
	Button,
	Checkbox,
	EmptyState,
	ErrorNotice,
	Loading,
	TextInput,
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

/** 由 Host 返回推导草稿（用户设置部分）。 */
function draftOf(data: SourcesData): SkillSettingsValues {
	return {
		skillRoots: [...(data.settings?.skillRoots ?? [])],
		agentsRoots: [...(data.settings?.agentsRoots ?? [])],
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
	return (
		<div className={classes}>
			<div className="dps-cardBody dps-stack">
				<div className="dps-rowWrap">
					<span className="dps-faint">{t("sources.rank", { rank: root.rank })}</span>
					<span className="dps-mono">{root.source}</span>
					<span className="dps-mono">{root.path}</span>
					{trailing}
					{extra}
				</div>
				{root.resolvedPath === undefined ? (
					skills.length > 0 ? (
						<div className="dps-faint">{t("sources.noSingleDir", { count: skills.length })}</div>
					) : (
						<div className="dps-faint">
							{t("sources.unresolved")}：{root.unresolved ?? t("sources.unresolvedUnknown")}
						</div>
					)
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
				<details className="dps-details">
					<summary className="dps-summary">{t("sources.skillsTitle", { count: skills.length })}</summary>
					{skills.length === 0 ? (
						<div className="dps-faint">{t("sources.skillsEmpty")}</div>
					) : (
						<div className="dps-detailsBody dps-stack">
							{skills.map((skill) => (
								<div key={skill.name} className="dps-rowWrap">
									<span className="dps-mono">{skill.name}</span>
									{typeof skill.path === "string" && skill.path !== "" ? (
										<span className="dps-faint dps-mono dps-skillPath">{skill.path}</span>
									) : null}
								</div>
							))}
						</div>
					)}
				</details>
			</div>
		</div>
	);
}

/** 一个「追加路径列表」区块的字段定义。 */
interface PathListSpec {
	/** 草稿上的字段名。 */
	key: "skillRoots" | "agentsRoots";
	title: string;
	hint: string;
	placeholder: string;
	empty: string;
	/** 部署配置里的只读项。 */
	deployment: string[];
	/** 生效值（部署 + 用户）。 */
	effective: string[];
}

/**
 * 渲染一个「追加路径」区块：只读的部署项 + 可增删的用户项 + 输入框。
 *
 * 技能目录、指令目录、MCP 配置文件三处规则相同（绝对路径、保存时校验存在性），
 * 因此共用同一个组件，避免三份实现各自演化。
 */
function PathListSection(props: {
	t: Translate;
	spec: PathListSpec;
	values: string[];
	locked: boolean;
	onAdd: (value: string) => void;
	onRemove: (index: number) => void;
	input: { value: string; onChange: (value: string) => void };
	error?: string;
}): ReactNode {
	const { t, spec, values, locked, input } = props;
	return (
		<div className="dps-panelSection">
			<h3 className="dps-panelSectionTitle">{spec.title}</h3>
			<div className="dps-hint">{spec.hint}</div>
			{spec.deployment.length === 0 ? null : (
				<div className="dps-stack">
					{spec.deployment.map((path) => (
						<div key={`deploy:${path}`} className="dps-card">
							<div className="dps-cardBody dps-rowWrap">
								<span className="dps-mono">{path}</span>
								<span className="dps-faint">{t("sources.deploymentReadonly")}</span>
							</div>
						</div>
					))}
				</div>
			)}
			{values.length === 0 ? (
				<EmptyState title={spec.empty} />
			) : (
				<div className="dps-stack">
					{values.map((path, index) => (
						<div key={`${path}:${String(index)}`} className="dps-card">
							<div className="dps-cardBody dps-rowWrap">
								<span className="dps-mono">{path}</span>
								<Button size="small" variant="danger" disabled={locked} onClick={() => props.onRemove(index)}>
									{t("sources.remove")}
								</Button>
							</div>
						</div>
					))}
				</div>
			)}
			{props.error === undefined ? null : <ErrorNotice message={props.error} />}
			<div className="dps-rowWrap">
				<TextInput
					value={input.value}
					onChange={input.onChange}
					placeholder={spec.placeholder}
					disabled={locked}
				/>
				<Button disabled={locked} onClick={() => props.onAdd(input.value)}>{t("sources.addRoot")}</Button>
			</div>
		</div>
	);
}

/** 技能来源页签。 */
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
	const [draft, setDraft] = useState<SkillSettingsValues | undefined>(undefined);
	const [newSkillRoot, setNewSkillRoot] = useState("");
	const [newAgentsRoot, setNewAgentsRoot] = useState("");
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
		const rankOf = (source: string): number => state.data?.sourceRoots[source]?.rank ?? Number.MAX_SAFE_INTEGER;
		return [...labels].sort((left, right) => rankOf(left) - rankOf(right) || left.localeCompare(right));
	}, [state.data, draft?.disabledSkillSources, skillsBySource]);

	/** 向一份路径列表追加一项；校验失败时不改动草稿。 */
	const addPath = (key: "skillRoots" | "agentsRoots", raw: string, clear: () => void): void => {
		if (draft === undefined) return;
		const value = raw.trim();
		if (value === "" || !isAbsolutePath(value)) {
			setActionError(t("sources.invalidRoot"));
			return;
		}
		if (draft[key].includes(value)) {
			setActionError(t("sources.duplicateRoot"));
			return;
		}
		setDraft({ ...draft, [key]: [...draft[key], value] });
		clear();
		setActionError(undefined);
	};

	/** 从一份路径列表移除第 index 项。 */
	const removePath = (key: "skillRoots" | "agentsRoots", index: number): void => {
		if (draft === undefined) return;
		setDraft({ ...draft, [key]: draft[key].filter((_, current) => current !== index) });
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
				agentsRoots: draft.agentsRoots,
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
						<h3 className="dps-panelSectionTitle">{t("sources.all")}</h3>
						<div className="dps-hint">{t("sources.allHint")}</div>
						<div className="dps-hint">
							{t("sources.summary", {
								skills: state.data.catalogSkills.length,
								sources: [...skillsBySource.keys()].filter((source) => source !== "").length,
							})}
						</div>
						<div className="dps-stack">
							{sourceOptions.map((source) => {
								const info = state.data?.sourceRoots[source] ?? {
									path: t("sources.pathUnknown"),
									source,
									rank: Number.MAX_SAFE_INTEGER,
									note: t("sources.noNote"),
									unresolved: t("sources.unresolvedUnknown"),
								};
								const skills = skillsBySource.get(source) ?? [];
								const inUse = skills.length > 0;
								const ownedByDsh = DSH_SOURCES.has(source);
								return (
									<SourceRow
										key={source}
										root={info}
										skills={skills}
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
										trailing={(
											<span className="dps-faint">
												{ownedByDsh ? t("sources.fromDsh") : t("sources.fromPlugin")}
											</span>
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
							key: "skillRoots",
							title: t("sources.custom"),
							hint: t("sources.customHint"),
							placeholder: t("sources.rootPlaceholder"),
							empty: t("sources.emptyRoots"),
							deployment: state.data.deployment.extraSkillRoots,
							effective: state.data.effective.extraRoots,
						}}
						values={draft.skillRoots}
						onAdd={(value) => addPath("skillRoots", value, () => setNewSkillRoot(""))}
						onRemove={(index) => removePath("skillRoots", index)}
						input={{ value: newSkillRoot, onChange: setNewSkillRoot }}
					/>

					<PathListSection
						t={t}
						locked={locked}
						spec={{
							key: "agentsRoots",
							title: t("sources.agents"),
							hint: t("sources.agentsHint"),
							placeholder: t("sources.agentsPlaceholder"),
							empty: t("sources.agentsEmpty"),
							deployment: state.data.deployment.extraAgentsRoots,
							effective: state.data.effective.extraAgentsRoots,
						}}
						values={draft.agentsRoots}
						onAdd={(value) => addPath("agentsRoots", value, () => setNewAgentsRoot(""))}
						onRemove={(index) => removePath("agentsRoots", index)}
						input={{ value: newAgentsRoot, onChange: setNewAgentsRoot }}
					/>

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
