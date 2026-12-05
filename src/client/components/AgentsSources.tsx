/**
 * 指令来源（管理界面「指令来源」页签）。
 *
 * 全局设置，不是会话级开关：上半页按读取序号列出 DSH `agent-instructions` 默认
 * 从哪里发现指令文件（用户级两条根、仓库根到 cwd 的项目链与 `.local` 覆盖层、
 * 会话内动态补读），下半页管理本插件补充的指令文件目录（每个目录顶层的
 * `AGENTS.md` / `CLAUDE.md`，不递归）。
 *
 * 序号用 1、2、3…，不是技能来源的 `rank`，也不是 system prompt 的「顺序值」：
 * 宿主 `agent-instructions` 没有这两套编号。
 *
 * @module dsh-prompt-scope/client/components/AgentsSources
 */
import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { settings as settingsApi } from "../api.ts";
import type { InstructionSourceInfo, SkillSourcesInfo, Translate } from "../types.ts";
import { PathListSection } from "./PathList.tsx";
import {
	Badge,
	Button,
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

/**
 * 一行指令来源：与「技能来源」页的来源卡片同一套版式。
 *
 * 指令文件不能按来源整体排除（宿主照样会读），所以这里没有排除勾选，
 * 只如实展示位置、当前是否存在以及读取哪些候选名。
 */
function InstructionSourceRow(props: { source: InstructionSourceInfo; t: Translate }): ReactNode {
	const { source, t } = props;
	// 真实文件存在时高亮：与技能来源页「这个来源真的有内容」是同一个信号。
	const classes = source.exists === true ? "dps-card dps-sourceCardActive" : "dps-card";
	return (
		<div className={classes}>
			<div className="dps-cardBody dps-stack">
				<div className="dps-rowWrap">
					<Badge tone="brand">{t("agents.step", { step: source.step })}</Badge>
					<span className="dps-mono dps-listName">{source.source}</span>
					<span className="dps-grow" />
					<Badge tone={source.exists === true ? "ok" : "warn"}>
						{source.exists === true ? t("agents.exists") : t("agents.missing")}
					</Badge>
					<span className="dps-faint">
						{source.owner === "host" ? t("agents.fromDsh") : t("agents.fromPlugin")}
					</span>
				</div>
				<div className="dps-rowWrap">
					<span className="dps-mono dps-faint">{source.path}</span>
					<Icon name="chevron" size={11} className="dps-chevronForward" />
					{source.resolvedPath === undefined ? (
						<span className="dps-faint">
							{t("agents.unresolved")}：{source.unresolved ?? t("agents.unresolvedUnknown")}
						</span>
					) : (
						<span className="dps-mono">{source.resolvedPath}</span>
					)}
				</div>
				<div className="dps-hint">{t("agents.files", { files: source.files.join(" · ") })}</div>
				<div className="dps-hint">{source.note}</div>
			</div>
		</div>
	);
}

/** 指令来源页签。 */
export function AgentsSources(props: { t: Translate }): ReactNode {
	const { t } = props;
	const locked = useLocked();
	const [draft, setDraft] = useState<string[] | undefined>(undefined);
	const [newRoot, setNewRoot] = useState("");
	const [saving, setSaving] = useState(false);
	const [actionError, setActionError] = useState<string | undefined>(undefined);
	const [toast, showToast] = useToast();

	const load = useCallback(async (): Promise<SkillSourcesInfo> => {
		const result = await settingsApi.skills();
		if (!result.ok) throw new Error(failureText(result, t));
		return result;
	}, [t]);
	const state = useAsync(load, [load]);

	// 数据刷新后重建草稿；保存前用户编辑不会触发 reload。
	useEffect(() => {
		if (state.data === undefined) return;
		setDraft([...(state.data.settings?.agentsRoots ?? [])]);
	}, [state.data]);

	/** 追加一项；校验失败时不改动草稿。 */
	const addRoot = (raw: string): void => {
		if (draft === undefined) return;
		const value = raw.trim();
		if (value === "" || !isAbsolutePath(value)) {
			setActionError(t("path.invalid"));
			return;
		}
		if (draft.includes(value)) {
			setActionError(t("path.duplicate"));
			return;
		}
		setDraft([...draft, value]);
		setNewRoot("");
		setActionError(undefined);
	};

	/** 移除第 index 项。 */
	const removeRoot = (index: number): void => {
		if (draft === undefined) return;
		setDraft(draft.filter((_, current) => current !== index));
	};

	const save = async (): Promise<void> => {
		if (draft === undefined) return;
		setSaving(true);
		setActionError(undefined);
		// 只提交本页字段：技能根与排除来源沿用已保存的值，不被本页清空。
		const result = await callApi(
			settingsApi.save({ agentsRoots: draft }),
			(failure) => setActionError(failureText(failure, t)),
		);
		setSaving(false);
		if (result === undefined) return;
		state.reload();
		showToast(t("agents.saved"));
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
								<span className="dps-sectionIcon"><Icon name="instruction" size={15} /></span>
								{t("agents.sourcesTitle")}
							</span>
						</h3>
						<Disclosure label={t("rules.title")} title={t("rules.title")} icon="info">
							<div className="dps-hint">{t("agents.sourcesHint")}</div>
						</Disclosure>
						<div className="dps-stack">
							{(state.data.instructionSources ?? []).map((source) => (
								<InstructionSourceRow key={source.source} source={source} t={t} />
							))}
						</div>
						<div className="dps-hint">{t("agents.sessionHint")}</div>
					</div>

					<PathListSection
						t={t}
						locked={locked}
						spec={{
							title: t("agents.title"),
							hint: t("agents.titleHint"),
							placeholder: t("agents.placeholder"),
							empty: t("agents.empty"),
							deployment: state.data.deployment.extraAgentsRoots,
						}}
						values={draft}
						onAdd={addRoot}
						onRemove={removeRoot}
						input={{ value: newRoot, onChange: setNewRoot }}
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
