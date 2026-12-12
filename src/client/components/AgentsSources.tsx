/**
 * 指令来源（管理界面「指令来源」页签）。
 *
 * 全局设置，不是会话级开关：上半页按读取序号列出 DSH `agent-instructions` 默认
 * 从哪里发现指令文件（用户级两条根、仓库根到 cwd 的项目链与 `.local` 覆盖层、
 * 会话内动态补读），下半页管理本插件补充的指令文件目录（每个目录顶层的
 * `AGENTS.md` / `CLAUDE.md`，不递归）。
 *
 * 与「技能来源」页一致，每个来源可整体排除：被排除来源的指令文件仍由宿主读取，
 * 但本插件在请求前把它们从注入消息里裁掉，模型看不到内容。
 *
 * 序号用 1、2、3…，不是技能来源的 `rank`，也不是 system prompt 的「顺序值」：
 * 宿主 `agent-instructions` 没有这两套编号。
 *
 * @module dsh-prompt-scope/client/components/AgentsSources
 */
import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { settings as settingsApi } from "../api.ts";
import type { InstructionSourceInfo, SkillSettingsValues, SkillSourcesInfo, Translate } from "../types.ts";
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

/** 本页草稿：追加目录与排除来源；技能根与技能排除归「技能来源」页签。 */
type AgentsSourcesDraft = Pick<SkillSettingsValues, "agentsRoots" | "disabledInstructionSources">;

/** 由 Host 返回推导草稿：排除项取生效值（用户设置覆盖部署配置）。 */
function draftOf(data: SkillSourcesInfo): AgentsSourcesDraft {
	return {
		agentsRoots: [...(data.settings?.agentsRoots ?? [])],
		disabledInstructionSources: [...(data.effective.disabledInstructionSources ?? [])],
	};
}

/**
 * 一行指令来源：与「技能来源」页的来源卡片同一套版式。
 *
 * 排除只影响本插件下发给模型的内容（宿主仍会读取这些位置），因此卡片同时展示
 * 位置、当前是否存在以及读取哪些候选名，勾选后由本插件在请求前裁掉对应段。
 */
function InstructionSourceRow(props: {
	source: InstructionSourceInfo;
	t: Translate;
	excluded: boolean;
	locked: boolean;
	onToggle: (checked: boolean) => void;
}): ReactNode {
	const { source, t, excluded, locked, onToggle } = props;
	// 真实文件存在时高亮：与技能来源页「这个来源真的有内容」是同一个信号。
	const classes = source.exists === true && !excluded ? "dps-card dps-sourceCardActive" : "dps-card";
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
					{/* 与「技能来源」页一致：排除勾选固定放在行尾。 */}
					<Checkbox
						checked={excluded}
						disabled={locked}
						label={t("agents.exclude")}
						onChange={onToggle}
					/>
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
	const [draft, setDraft] = useState<AgentsSourcesDraft | undefined>(undefined);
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
		setDraft(draftOf(state.data));
	}, [state.data]);

	/** 追加一项；校验失败时不改动草稿。 */
	const addRoot = (raw: string): void => {
		if (draft === undefined) return;
		const value = raw.trim();
		if (value === "" || !isAbsolutePath(value)) {
			setActionError(t("path.invalid"));
			return;
		}
		if (draft.agentsRoots.includes(value)) {
			setActionError(t("path.duplicate"));
			return;
		}
		setDraft({ ...draft, agentsRoots: [...draft.agentsRoots, value] });
		setNewRoot("");
		setActionError(undefined);
	};

	/** 移除第 index 项。 */
	const removeRoot = (index: number): void => {
		if (draft === undefined) return;
		setDraft({ ...draft, agentsRoots: draft.agentsRoots.filter((_, current) => current !== index) });
	};

	/** 勾选/取消排除一个来源。 */
	const toggleSource = (source: string, checked: boolean): void => {
		if (draft === undefined) return;
		const next = checked
			? [...new Set([...draft.disabledInstructionSources, source])]
			: draft.disabledInstructionSources.filter((item) => item !== source);
		setDraft({ ...draft, disabledInstructionSources: next });
	};

	const save = async (): Promise<void> => {
		if (draft === undefined) return;
		setSaving(true);
		setActionError(undefined);
		// 只提交本页字段：技能根与技能排除沿用已保存的值，不被本页清空。
		const result = await callApi(
			settingsApi.save({
				agentsRoots: draft.agentsRoots,
				disabledInstructionSources: draft.disabledInstructionSources,
			}),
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
								<InstructionSourceRow
									key={source.source}
									source={source}
									t={t}
									excluded={draft.disabledInstructionSources.includes(source.source)}
									locked={locked}
									onToggle={(checked) => toggleSource(source.source, checked)}
								/>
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
						values={draft.agentsRoots}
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
