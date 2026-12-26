/**
 * 会话面板：`conversation.input.left` 的入口按钮 + `shell.overlay` 的右侧抽屉本体。
 *
 * 抽屉挂在 root 作用域的 frame-wide floating layer，`position: fixed` 相对视口，
 * 不受 composer 祖先 containing block 与滚动容器的裁剪。
 *
 * 面板数据来自 Host：`session.state` 给出三层作用域与合并结果，`catalog.skills` /
 * `catalog.mcp` 给出当前会话可选的技能与 MCP，`session.pending` 给出尚未消费的
 * 会话前选择。保存走 `session.set`，恢复默认走 `session.reset`；
 * 改动在会话发出第一条消息时定型，之后配置锁定。
 *
 * @module dsh-prompt-scope/client/components/SessionPanel
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { catalog, plans, projectMcp as projectMcpApi, prompts, sessions } from "../api.ts";
import { modeLabelKey } from "../modes.ts";
import type { McpServerInfo, McpToolInfo, ProjectMcpDiscovery, Translate } from "../types.ts";
import { draftOf, inheritedPlanOf, inheritedPromptOf, isDraftDirty, isProjectMcpDirty, overridesOf, previewDraft, sessionLayerOf, withProjectMcp, type PanelData, type PanelDraft } from "../session-draft.ts";
import {
	groupInstructionFiles,
	selectableInstructionFiles,
	toggleInstructionGroup,
	toggleLinkedInstruction,
	visibleInstructionFiles,
	type InstructionGroup,
} from "../instruction-groups.ts";
import { groupSkills, type SkillGroup } from "../skill-groups.ts";
import { groupPluginServers, pluginGroupOf, pluginTotals, sourceTitle, type PluginSourceGroup } from "../plugin-groups.ts";
import { useActivePanel, usePanelOpen } from "../panel-state.ts";
import { InstructionPreview } from "./InstructionPreview.tsx";
import { Preview } from "./Preview.tsx";
import { McpServerCard, PluginSourceCards, DshDisableConfirm, type DshDisablePending } from "./ServerCards.tsx";
import { SkillGroups } from "./SkillGroups.tsx";
import {
	Badge,
	Button,
	Checkbox,
	ConfirmDialog,
	Disclosure,
	EmptyState,
	ErrorNotice,
	Field,
	Icon,
	IconButton,
	Loading,
	Select,
	TextArea,
	TextInput,
	Toast,
	callApi,
	failureText,
	formatTime,
	useAsync,
	useLocked,
	useToast,
} from "./shared.tsx";

/** 输入框左侧的入口按钮。 */
export function SessionTrigger(props: { t: Translate; sessionId?: string }): ReactNode {
	const { t, sessionId } = props;
	const [open, setOpen] = usePanelOpen(sessionId);
	if (sessionId === undefined) return null;
	return (
		<button
			type="button"
			className="dps-trigger"
			title={t("session.tooltip")}
			aria-label={t("session.openPanel")}
			aria-haspopup="dialog"
			aria-expanded={open}
			onClick={() => setOpen(!open)}
		>
			<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
				<rect x="2.5" y="3" width="11" height="10" rx="1.5" stroke="currentColor" strokeWidth="1.2" />
				<path d="M4.8 6.2h6.4M4.8 8.6h6.4M4.8 11h3.6" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
			</svg>
			<span className="dps-triggerLabel">{t("session.openPanel")}</span>
			{open ? <span className="dps-triggerDot" aria-hidden="true" /> : null}
		</button>
	);
}

/** 会话抽屉本体（注册在 `shell.overlay`）；未打开时渲染 `null`。 */
export function SessionOverlay(props: { t: Translate }): ReactNode {
	const { t } = props;
	const { sessionId, close } = useActivePanel();
	if (sessionId === undefined) return null;
	return <SessionPanelBody t={t} sessionId={sessionId} onClose={close} />;
}

/** 组全选/取消：把组内技能的会话勾选态统一设为 `checked`。 */
function toggleSkillGroup(current: Record<string, boolean>, group: SkillGroup, checked: boolean): Record<string, boolean> {
	const next = { ...current };
	for (const skill of group.skills) next[skill.name] = checked;
	return next;
}

/** 勾选/取消一个真实 MCP server：连带把其下工具统一设为同一状态（勾 server 即全选工具）。 */
function toggleServer(current: PanelDraft, server: McpServerInfo, checked: boolean): PanelDraft {
	return {
		...current,
		serverEnabled: { ...current.serverEnabled, [server.name]: checked },
		toolEnabled: {
			...current.toolEnabled,
			[server.name]: Object.fromEntries(server.tools.map((tool) => [tool.name, checked])),
		},
		dirty: { ...current.dirty, mcp: true },
	};
}

/** 勾选/取消单个工具。 */
function toggleTool(current: PanelDraft, server: McpServerInfo, tool: McpToolInfo, checked: boolean): PanelDraft {
	return {
		...current,
		toolEnabled: {
			...current.toolEnabled,
			[server.name]: { ...(current.toolEnabled[server.name] ?? {}), [tool.name]: checked },
		},
		dirty: { ...current.dirty, mcp: true },
	};
}

/** 勾选/取消一个插件工具组（按组名，不碰真实 MCP 选择）。 */
function togglePluginGroup(current: PanelDraft, server: McpServerInfo, checked: boolean): PanelDraft {
	const group = pluginGroupOf(server);
	return {
		...current,
		pluginEnabled: { ...current.pluginEnabled, [group]: checked },
		dirty: { ...current.dirty, pluginTools: true },
	};
}

/**
 * 一组指令文件：与技能分组同一套版式——组头是「读取序号 + 来源 + 数量」的三态复选框。
 *
 * 内容重复的文件（软链到同一份，或相同副本）标出「与哪份相同、只下发一次」并禁用勾选：
 * 勾它不会改变下发内容，留着可点反而误导。
 */
function InstructionFileGroup(props: {
	t: Translate;
	group: InstructionGroup;
	locked: boolean;
	checkedOf: (displayPath: string) => boolean;
	onToggle: (displayPath: string, checked: boolean) => void;
	onToggleGroup: (group: InstructionGroup, checked: boolean) => void;
}): ReactNode {
	const { t, group, locked } = props;
	// 来源被全局排除的文件由全局设置决定，不参与本会话的组统计与整组勾选。
	const selectable = selectableInstructionFiles(group.files);
	const total = selectable.length;
	const checked = selectable.filter((file) => props.checkedOf(file.displayPath)).length;
	const label = group.source ?? t("agents.groupUnknown");
	return (
		<div className="dps-skillGroup">
			<div className="dps-skillGroupHead">
				<Checkbox
					checked={total > 0 && checked === total}
					indeterminate={checked > 0 && checked < total}
					disabled={locked || total === 0}
					title={t("session.agentsMdGroupToggle", { label })}
					label={(
						<span className="dps-skillGroupTitle">
							{group.step === undefined
								? null
								: <Badge tone="brand">{t("agents.step", { step: group.step })}</Badge>}
							<span className="dps-mono">{label}</span>
							<Badge>{t("skills.groupCount", { count: group.files.length })}</Badge>
						</span>
					)}
					onChange={(next) => props.onToggleGroup({ ...group, files: selectable }, next)}
				/>
			</div>
			<div className="dps-skillGroupBody">
				{group.files.map((file) => {
					const sourceExcluded = file.sourceExcluded === true;
					// 组内路径 = 自己 + 首领 + 其它成员（去重）；只取 leader/mergedWith 会漏掉自己。
					const mergedPaths = file.mergeLeader === undefined
						? []
						: [file.displayPath, file.mergeLeader, ...(file.mergedWith ?? [])]
							.filter((path, index, all) => all.indexOf(path) === index);
					return (
						<div key={file.displayPath} className="dps-rowWrap">
							<Checkbox
								checked={sourceExcluded ? false : props.checkedOf(file.displayPath)}
								disabled={locked || sourceExcluded}
								label={<span className="dps-mono">{file.displayPath}</span>}
								onChange={(next) => props.onToggle(file.displayPath, next)}
							/>
							{mergedPaths.length === 0 ? null : (
								<Disclosure
									label={t("session.agentsMdMerged", { count: mergedPaths.length })}
									title={t("session.agentsMdMerged", { count: mergedPaths.length })}
								>
									<div className="dps-hint">{t("session.agentsMdMergedHint")}</div>
									<div className="dps-mono">
										{t("session.agentsMdMergedLeader", { path: file.mergeLeader ?? "" })}
									</div>
									{mergedPaths
										.filter((path) => path !== file.mergeLeader)
										.map((path) => (
											<div key={path} className="dps-faint">
												{t("session.agentsMdMergedSkipped", { path })}
											</div>
									))}
								</Disclosure>
							)}
							{sourceExcluded ? <Badge tone="warn">{t("agents.excludedBadge")}</Badge> : null}
						</div>
					);
				})}
			</div>
		</div>
	);
}

/** 浮层内容（打开时挂载，关闭即卸载以刷新数据）。 */
function SessionPanelBody(props: { t: Translate; sessionId: string; onClose: () => void }): ReactNode {
	const { t, sessionId, onClose } = props;
	const locked = useLocked();
	const [draft, setDraft] = useState<PanelDraft | undefined>(undefined);
	const [saving, setSaving] = useState(false);
	const [preparing, setPreparing] = useState(false);
	const [actionError, setActionError] = useState<string | undefined>(undefined);
	const [confirmReset, setConfirmReset] = useState(false);
	const [resetBusy, setResetBusy] = useState(false);
	const [previewOpen, setPreviewOpen] = useState(false);
	const [instructionPreviewOpen, setInstructionPreviewOpen] = useState(false);
	const [confirmClose, setConfirmClose] = useState(false);
	const [toast, showToast] = useToast();

	const load = useCallback(async (): Promise<PanelData> => {
		const [stateResult, planResult, promptResult, skillResult, mcpResult, pendingResult, agentResult, instructionsResult, pluginResult, projectMcpResult] = await Promise.all([
			sessions.state(sessionId),
			plans.list(),
			prompts.list(),
			catalog.skills(sessionId),
			catalog.mcp(sessionId),
			sessions.pending(),
			sessions.agents(),
			catalog.instructionFiles(sessionId),
			catalog.pluginTools(),
			projectMcpApi.discovery(sessionId),
		]);
		if (!stateResult.ok) throw new Error(failureText(stateResult, t));
		if (!planResult.ok) throw new Error(failureText(planResult, t));
		return {
			state: stateResult,
			plans: planResult.items,
			prompts: promptResult.ok ? promptResult.items : [],
			skills: skillResult.ok ? skillResult.items : [],
			sources: skillResult.ok ? (skillResult.sources ?? []) : [],
			servers: mcpResult.ok ? mcpResult.servers : [],
			mcpPtc: mcpResult.ok && mcpResult.ptc === true,
			pending: pendingResult.ok ? pendingResult.items : [],
			agents: agentResult.ok ? agentResult.items : [],
			instructionFiles: instructionsResult.ok ? instructionsResult.items : [],
			// 归属表是全集（全局 + 所有预设 + 存活 Agent）：面板据此归并成卡，并标出当前预设没带的小组。
			// 取不到时退回一组一卡，不影响勾选。
			pluginSources: pluginResult.ok ? pluginResult.items : [],
			...(projectMcpResult.ok ? { projectMcp: projectMcpResult.discovery } : { projectMcpError: failureText(projectMcpResult, t) }),
			...(skillResult.ok ? {} : { skillsError: failureText(skillResult, t) }),
			...(mcpResult.ok ? {} : { mcpError: failureText(mcpResult, t) }),
			...(pendingResult.ok ? {} : { pendingError: failureText(pendingResult, t) }),
		};
	}, [sessionId, t]);
	const state = useAsync(load, [load]);

	/**
	 * 「刷新项目状态」只重读项目 `.mcp.json` 的发现结果，不该把用户已经选好的方案
	 * 重置回已保存值（否则下拉看起来自己跳回「继承工作区」）。
	 */
	const keepPlanOnReloadRef = useRef(false);

	// 数据刷新后重置草稿；用户编辑期间不会触发 reload，故不会丢失输入。
	useEffect(() => {
		if (state.data === undefined) return;
		const keepPlan = keepPlanOnReloadRef.current;
		keepPlanOnReloadRef.current = false;
		setDraft((previous) => {
			const next = draftOf(state.data as PanelData, previous?.prepareCwd ?? "");
			return keepPlan && previous !== undefined ? { ...next, planId: previous.planId } : next;
		});
	}, [state.data]);

	const data = state.data;
	// active=宿主有存活 Agent（可读配置、可列目录）；bound=本插件已接管（覆盖生效、可预览真实装配）。
	const active = data?.state.active !== false && data?.state.effective !== undefined;
	const bound = active && data?.state.bound !== false;
	/**
	 * frozen=本会话已开始对话，配置已定型、此后只读。
	 *
	 * 与 active/bound 都不同维度：会话结束、插件重启后仍保持冻结。
	 * 冻结后唯一可用的操作是预览，保存与恢复默认都必须禁用。
	 */
	const frozen = data?.state.frozen === true;
	const sessionLayer = data === undefined ? null : sessionLayerOf(data.state);
	/** 会话未显式绑定方案时实际继承的来源（工作区优先于全局），用于下拉标识与只读判定。 */
	const inheritedPlan = data === undefined ? undefined : inheritedPlanOf(data);
	const inheritedPlanName = inheritedPlan === undefined
		? undefined
		: data?.plans.find((plan) => plan.id === inheritedPlan.planId)?.name ?? inheritedPlan.planId;
	const inheritedSourceName = inheritedPlan === undefined || inheritedPlanName === undefined
		? undefined
		: t("session.planInheritedName", {
			scope: inheritedPlan.scope === "workspace" ? t("scope.workspace") : t("scope.global"),
			plan: inheritedPlanName,
		});
	/** 会话未独立指定人设档案时实际继承的来源（工作区优先于全局）。 */
	const inheritedPrompt = data === undefined ? undefined : inheritedPromptOf(data);
	const inheritedPromptName = inheritedPrompt === undefined
		? undefined
		: data?.prompts.find((prompt) => prompt.id === inheritedPrompt.promptId)?.name ?? inheritedPrompt.promptId;
	const inheritedPromptSourceName = inheritedPrompt === undefined || inheritedPromptName === undefined
		? undefined
		: t("session.profileInheritedName", {
			scope: inheritedPrompt.scope === "workspace" ? t("scope.workspace") : t("scope.global"),
			name: inheritedPromptName,
		});
	const profileName = data?.state.effective?.promptId === undefined || data.state.effective.promptId === null
		? t("scope.promptNone")
		: data.prompts.find((prompt) => prompt.id === data.state.effective?.promptId)?.name ?? data.state.effective.promptId;
	const sourcePlanName = sessionLayer !== null && sessionLayer.planId !== null
		? data?.plans.find((plan) => plan.id === sessionLayer.planId)?.name ?? sessionLayer.planId
		: inheritedSourceName ?? t("session.planDefault");
	/** 已保存的能力方案：与草稿里的选择不同时说明当前是「切换预览」状态。 */
	const savedPlanId = sessionLayer?.planId ?? "";
	/** 方案已切换但还没点「保存并应用」（含切回继承）。 */
	const planSwitching = draft !== undefined && draft.planId !== savedPlanId;
	/** 人设档案独立于能力方案：继承方案时改了人设档案也要允许保存。 */
	const promptSwitching = draft !== undefined && draft.promptId !== (sessionLayer?.promptId ?? "");

	/**
	 * 尚未保存的方案对应的项目视图（只读，不写层）。
	 *
	 * Host 的发现结果按「已保存的 planId」算模式；方案还在草稿里时，视图要按草稿重算，
	 * 否则切回继承后仍显示显式方案留下的「已启动 / 已连接」。到货后同时用它重建开关
	 * 草稿：切换方案即丢弃未保存的开关改动。
	 */
	const [projectMcpPreview, setProjectMcpPreview] = useState<{ planId: string; discovery: ProjectMcpDiscovery } | undefined>(undefined);
	useEffect(() => {
		if (draft === undefined || data === undefined) return;
		const planId = draft.planId;
		setProjectMcpPreview(undefined);
		if (planId === savedPlanId) return;
		let alive = true;
		void projectMcpApi.discovery(sessionId, planId === "" ? null : planId).then((result) => {
			if (!alive || !result.ok) return;
			setProjectMcpPreview({ planId, discovery: result.discovery });
			setDraft((current) => current === undefined || current.planId !== planId ? current : withProjectMcp(current, result.discovery));
		});
		return () => {
			alive = false;
		};
	}, [draft?.planId, savedPlanId, sessionId, data]);
	/** 渲染用视图：方案切换中就展示「保存后」的状态。 */
	const projectMcpView = planSwitching
		? (projectMcpPreview?.planId === draft?.planId ? projectMcpPreview.discovery : undefined)
		: data?.projectMcp;
	/**
	 * 继承自工作区/全局方案时，下方配置只读：要调整必须先选择会话域的能力方案。
	 *
	 * 只有「确实有方案可继承」才锁；工作区与全局都没配方案时，默认就是空配置，
	 * 允许直接在本会话调整。
	 */
	const inheritedLocked = draft !== undefined && draft.planId === "" && inheritedPlan !== undefined;
	const inheritedLockedHint = inheritedLocked
		? t("session.inheritedLockedHint", { source: inheritedSourceName ?? "" })
		: undefined;
	const configLocked = frozen || inheritedLocked;
	// 技能按来源分组：组头可一键全选/取消，会话面板不展示组说明。
	const skillGroups = groupSkills(data?.skills ?? [], data?.sources ?? [], t);
	/** `only` 模式下当前勾选的技能数：用于提示「空名单=全部停用」。 */
	const skillCheckedCount = data?.skills.filter((skill) => draft?.skillEnabled[skill.name] !== false).length ?? 0;
	// 真实 MCP server 与插件伪 server 分开渲染：后者按「插件工具」页的来源归属成卡。
	const mcpServers = useMemo(
		() => (data?.servers ?? []).filter((server) => server.kind !== "plugin"),
		[data?.servers],
	);
	const pluginGroups = useMemo(
		() => groupPluginServers(data?.servers ?? [], data?.pluginSources ?? [], { hideExcluded: true }),
		[data?.servers, data?.pluginSources],
	);
	const pluginTotal = useMemo(() => pluginTotals(pluginGroups), [pluginGroups]);
	/** 伪 server → 所属插件来源：判断停用的是不是 DSH 内建插件。 */
	const pluginSourceOf = useMemo(() => {
		const map = new Map<string, PluginSourceGroup>();
		for (const group of pluginGroups) {
			for (const entry of group.groups) map.set(entry.server.name, group);
		}
		return map;
	}, [pluginGroups]);
	/**
	 * 项目 MCP 的模式跟着「面板里选中的方案」走，而不是已保存的方案。
	 *
	 * 继承工作区：工作区层管启动、本会话只管连接；
	 * 显式选方案（未保存也算）：会话自己管启动+连接，不再受工作区是否启动约束。
	 */
	const projectMcpMode: "inherited" | "plan" = draft === undefined || draft.planId === "" ? "inherited" : "plan";
	/** 待确认的 DSH 内建停用：插件级或组级，确认后才写草稿。 */
	const [pendingDisable, setPendingDisable] = useState<DshDisablePending | undefined>(undefined);
	/** 待确认的「仅启用勾选」切换：MCP / 技能 / 插件工具组共用。 */
	const [pendingModeOnly, setPendingModeOnly] = useState<
		{ item: string; empty: boolean; apply: () => void } | undefined
	>(undefined);
	/** 项目 MCP 连接操作进行中（防止重复点击）。 */
	const [projectMcpBusy, setProjectMcpBusy] = useState(false);
	/**
	 * 勾选/取消项目 MCP 开关：只改草稿。
	 *
	 * 启动/连接状态是会话层配置，与方案、技能勾选一样要点「保存到本会话」才写入；
	 * 保存前不写层、不启动项目命令。
	 */
	const toggleProjectMcp = (name: string, checked: boolean): void => {
		setDraft((current) => current === undefined ? current : {
			...current,
			projectMcp: { ...current.projectMcp, switches: { ...current.projectMcp.switches, [name]: checked } },
			dirty: { ...current.dirty, projectMcp: true },
		});
	};
	/** 重试连接失败的 server：只按已保存状态重新对账，不改配置。 */
	const retryProjectMcp = async (name: string): Promise<void> => {
		setProjectMcpBusy(true);
		setActionError(undefined);
		const result = await callApi(
			projectMcpApi.retry(sessionId, [name]),
			(failure) => setActionError(failureText(failure, t)),
		);
		setProjectMcpBusy(false);
		if (result === undefined) return;
		// 重试后要重读项目视图；保留用户已选好、还没保存的方案。
		keepPlanOnReloadRef.current = true;
		state.reload();
	};
	/** 勾选/取消一个插件工具小组；停用 DSH 内建的小组先确认。 */
	const requestPluginGroupToggle = (server: McpServerInfo, checked: boolean): void => {
		if (draft === undefined) return;
		const source = pluginSourceOf.get(server.name)?.source;
		if (!checked && source !== undefined && source.plugin?.origin === "dsh") {
			setPendingDisable({
				name: sourceTitle(source),
				group: pluginGroupOf(server),
				count: server.tools.length,
				apply: () => setDraft(togglePluginGroup(draft, server, false)),
			});
			return;
		}
		setDraft(togglePluginGroup(draft, server, checked));
	};
	/** 勾选/取消整个插件；停用 DSH 内建插件先确认。 */
	const requestPluginSourceToggle = (group: PluginSourceGroup, checked: boolean): void => {
		if (draft === undefined) return;
		const apply = (): void => setDraft(
			// 当前预设没带的小组不写进草稿：它们不在会话目录里，勾了也不生效。
			group.groups
				.filter((entry) => entry.inView)
				.reduce((next, entry) => togglePluginGroup(next, entry.server, checked), draft),
		);
		if (!checked && group.source !== undefined && group.source.plugin?.origin === "dsh") {
			setPendingDisable({
				name: sourceTitle(group.source),
				count: group.groups.reduce((sum, entry) => sum + entry.server.tools.length, 0),
				apply,
			});
			return;
		}
		apply();
	};
	// 指令文件按读取序号分组（1 用户级 $DSH_HOME、2 $DSH_AGENTS_HOME、3 项目链、5 本插件追加），
	// 与「指令来源」页同一套序号；不是技能 rank，也不是系统提示词的顺序值。
	// 合并组只显示实际下发的那一份（首领；组内其它路径收在「合并 N 份」里并标明不单独下发），
	// 否则同一份内容会在「读取顺序 1」「读取顺序 2」各出现一行，反让人以为是两份指令。
	const instructionGroups = useMemo(
		() => groupInstructionFiles(visibleInstructionFiles(data?.instructionFiles ?? [])),
		[data?.instructionFiles],
	);
	// 指令预览要按草稿推算：未保存的勾选改动也要体现。
	const instructionDisabled = useMemo(
		() => (data?.instructionFiles ?? [])
			.filter((file) => draft?.instructionEnabled[file.displayPath] === false)
			.map((file) => file.displayPath),
		[data?.instructionFiles, draft?.instructionEnabled],
	);

	/** 保存会话覆盖项。 */
	const saveDraft = async (): Promise<void> => {
		if (draft === null || draft === undefined || data === undefined) return;
		setSaving(true);
		setActionError(undefined);
		const overrides = overridesOf(data, draft);
		// 未绑定能力方案时省略 planId：Host 把缺省值视为 null（不绑定）。
		const result = await callApi(
			sessions.set({
				sessionId,
				...(draft.planId === "" ? {} : { planId: draft.planId }),
				...(draft.promptId === "" ? {} : { promptId: draft.promptId }),
				...(overrides === undefined ? {} : { overrides }),
			}),
			(failure) => setActionError(failureText(failure, t)),
		);
		setSaving(false);
		if (result === undefined) return;
		// 不用旧 data 重建草稿：旧数据的会话层还是保存前的方案，重建会让方案下拉
		// 退回「继承工作区」、项目 MCP 也回到旧模式，看起来像切换没保存成功。
		// 草稿由 reload 后的新数据经 useEffect 统一重建（dirty 标记同时复位）。
		state.reload();
		showToast(t("session.applied"));
	};

	/** 恢复默认：清除本会话配置，回到工作区/全局预设或初始状态。 */
	const resetSession = async (): Promise<void> => {
		setResetBusy(true);
		const result = await callApi(sessions.reset(sessionId), (failure) => setActionError(failureText(failure, t)));
		setResetBusy(false);
		setConfirmReset(false);
		if (result === undefined) return;
		// 清除的是 session 层；上层配置不受影响，据此告诉用户实际回到了哪一层。
		const layers = data?.state.layers;
		const target = layers?.workspace !== undefined
			? "session.resetToWorkspace"
			: layers?.global !== undefined
				? "session.resetToGlobal"
				: "session.resetToInitial";
		// reload 后 useEffect 会用新数据重建草稿，未保存改动随之丢弃。
		state.reload();
		showToast(t(target));
	};

	/** 会话前选择：为某个 cwd 预置能力方案，Host 在该目录新会话创建时消费一次。 */
	const prepareSelection = async (): Promise<void> => {
		if (draft === undefined) return;
		const cwd = draft.prepareCwd.trim();
		if (cwd === "") {
			setActionError(t("scope.keyRequired"));
			return;
		}
		setPreparing(true);
		setActionError(undefined);
		// 不绑定能力方案时省略 planId：Host 只接受字符串或省略。
		const result = await callApi(
			sessions.prepare({
				cwd,
				...(draft.planId === "" ? {} : { planId: draft.planId }),
				...(draft.promptId === "" ? {} : { promptId: draft.promptId }),
			}),
			(failure) => setActionError(failureText(failure, t)),
		);
		setPreparing(false);
		if (result === undefined) return;
		showToast(t("session.prepareDone", { token: result.item.token }));
		state.reload();
	};

	const layers = data?.state.layers;
	const dirty = isDraftDirty(draft, data);
	/** 项目 MCP 开关有未保存改动：继承态下也要能保存（只写本会话的连接覆盖）。 */
	const projectMcpDirty = isProjectMcpDirty(draft);
	/** 草稿里打开的项目 MCP：预览时临时连接，让它们的 MCP 段出现在结果里。 */
	const draftProjectMcp = useMemo(
		() => (draft === undefined || draft.projectMcp.file === undefined
			// 没有项目文件（或目标方案的基线还没到）时不冒充草稿：按真实装配预览。
			? undefined
			: Object.entries(draft.projectMcp.switches).filter(([, on]) => on).map(([name]) => name)),
		[draft?.projectMcp],
	);

	// Esc 关闭面板（有未保存改动时先确认）。
	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent): void => {
			if (event.key !== "Escape") return;
			if (previewOpen || confirmReset || confirmClose) return; // 弹层自己处理 Esc。
			if (dirty) setConfirmClose(true);
			else onClose();
		};
		document.addEventListener("keydown", onKeyDown);
		return () => document.removeEventListener("keydown", onKeyDown);
	}, [onClose, dirty, previewOpen, confirmReset, confirmClose]);

	/** 统一关闭入口：有未保存改动时先确认，取消则不关闭。 */
	const requestClose = (): void => {
		if (dirty) setConfirmClose(true);
		else onClose();
	};

	return (
		<div
			className="dps-drawerBackdrop"
			role="presentation"
			onMouseDown={(event) => {
				if (event.target === event.currentTarget) requestClose();
			}}
		>
			<aside className="dps-drawer dps-root" role="dialog" aria-modal="true" aria-label={t("session.panelTitle")}>
				<div className="dps-drawerHead">
					<div className="dps-drawerTitleWrap">
						<span className="dps-drawerTitleMark"><Icon name="scope" size={16} /></span>
						<div>
							<h2 className="dps-drawerTitle">{t("session.panelTitle")}</h2>
							<p className="dps-drawerSub">{t("session.tooltip")}</p>
						</div>
					</div>
					<IconButton icon="close" label={t("close")} onClick={requestClose} />
				</div>

				<div className="dps-drawerBody">
					{state.loading ? <Loading t={t} /> : null}
					{state.error === undefined ? null : (
						<>
							<ErrorNotice message={t("session.loadFailed", { error: state.error })} />
							<Button onClick={state.reload}>{t("retry")}</Button>
						</>
					)}
					{actionError === undefined ? null : <ErrorNotice message={actionError} />}
					{locked ? <div className="dps-notice dps-noticeWarn">{t("session.locked")}</div> : null}

					{draft === undefined || data === undefined ? null : (
						<>
							<div className="dps-summaryCard">
								<div className="dps-summaryGrid">
									<div className="dps-summaryItem">
										<span className="dps-summaryLabel">{t("session.profile")}</span>
										<span className="dps-summaryValue">{profileName}</span>
									</div>
									<div className="dps-summaryItem">
										<span className="dps-summaryLabel">{t("session.promptMode")}</span>
										<span className="dps-summaryValue">{t(modeLabelKey(data.state.effective?.promptMode))}</span>
									</div>
									<div className="dps-summaryItem">
										<span className="dps-summaryLabel">{t("session.sourcePlan")}</span>
										<span className="dps-summaryValue">{sourcePlanName}</span>
									</div>
									<div className="dps-summaryItem">
										<span className="dps-summaryLabel">{t("session.effective")}</span>
										<span className="dps-summaryValue">
											<Badge tone={frozen ? "warn" : dirty ? "brand" : "ok"}>
												{frozen
													? t("session.frozenShort")
													: dirty ? t("session.dirtyShort") : t("session.nextTurnShort")}
											</Badge>
										</span>
									</div>
								</div>
								<div className="dps-summaryHint">
									{frozen
										? t("session.frozenEffective")
										: dirty ? t("session.dirtyHint") : t("session.nextTurn")}
								</div>
							</div>

							{active ? null : (
								<div className="dps-notice dps-noticeWarn">
									<div>{t("session.notActive")}</div>
									{sessionLayer === null ? <div>{t("session.noLayer")}：{t("session.noLayerHint")}</div> : null}
								</div>
							)}
							{active && !bound ? <div className="dps-notice dps-noticeWarn">{t("session.notBound")}</div> : null}
							{frozen ? <div className="dps-notice">{t("session.frozen")}</div> : null}

							<div className="dps-panelSection">
								<h3 className="dps-panelSectionTitle">
									<span><span className="dps-sectionIcon"><Icon name="prompt" size={14} /></span>{t("session.profile")}</span>
								</h3>
								<Select
									value={draft.promptId}
									disabled={frozen}
									title={frozen ? t("session.frozenHint") : undefined}
									onChange={(promptId) => setDraft({ ...draft, promptId })}
								>
									<option value="">{inheritedPromptSourceName ?? t("session.promptProfileDefault")}</option>
									{data.prompts.map((prompt) => (
										<option key={prompt.id} value={prompt.id}>{prompt.name}</option>
									))}
								</Select>
								<div className="dps-hint">{t("session.promptProfileHint")}</div>
							</div>

							<div className="dps-panelSection">
								<h3 className="dps-panelSectionTitle">
									<span><span className="dps-sectionIcon"><Icon name="plan" size={14} /></span>{t("session.plan")}</span>
								</h3>
								<Select
									value={draft.planId}
									disabled={frozen}
									title={frozen ? t("session.frozenHint") : undefined}
									onChange={(planId) => {
										// 统一按「目标方案」重算：切回「继承」时要展示工作区/全局方案，
										// 而且不能读已保存的会话层 planId —— 那会把下拉又拉回原来的方案，
										// 导致已经绑定过方案的会话切不回继承（同时丢弃未保存改动）。
										const next = previewDraft(data, draft, planId);
										// 切回已保存的方案：项目 MCP 直接按已保存视图重建，不必再等一次预览。
										setDraft(planId === savedPlanId ? withProjectMcp(next, data.projectMcp) : next);
									}}
								>
									<option value="">{inheritedSourceName ?? t("session.planDefault")}</option>
									{data.plans.map((plan) => (
										<option key={plan.id} value={plan.id}>{plan.name}</option>
									))}
								</Select>
								{draft.planId === savedPlanId ? null : (
									<div className="dps-hint">
										{t("session.planPreviewHint")}
									</div>
								)}
								{sessionLayer === null ? <div className="dps-hint">{t("session.noLayerHint")}</div> : null}
								{inheritedLockedHint === undefined
									? null
									: <div className="dps-hint">{inheritedLockedHint}</div>}
							</div>

							<div className="dps-panelSection">
								<h3 className="dps-panelSectionTitle">
									<span><span className="dps-sectionIcon"><Icon name="prompt" size={14} /></span>{t("session.promptAppend")}</span>
								</h3>
								<TextArea
									value={draft.promptAppend}
									disabled={configLocked}
									onChange={(promptAppend) => setDraft({
										...draft,
										promptAppend,
										dirty: { ...draft.dirty, promptAppend: true },
									})}
									rows={3}
								/>
								<div className="dps-hint">{t("session.promptAppendHint")}</div>
							</div>

							{active ? (
								<>
									<div className="dps-panelSection">
										<h3 className="dps-panelSectionTitle">
											<span><span className="dps-sectionIcon"><Icon name="skill" size={14} /></span>{t("session.skills")}</span>
										</h3>
										<div className="dps-hint">{t("session.skillsHint")}</div>
										{data.skillsError === undefined ? null : <ErrorNotice message={data.skillsError} />}
										<Field label={t("session.skillMode")} hint={t("session.skillModeHint")}>
											<Select
												value={draft.skillMode}
												disabled={configLocked}
												onChange={(next) => {
													if (next !== "only") {
														setDraft({ ...draft, skillMode: "all", dirty: { ...draft.dirty, skills: true } });
														return;
													}
													setPendingModeOnly({
														item: t("session.skills"),
														empty: data.skills.length > 0 && skillCheckedCount === 0,
														apply: () => setDraft((current) => current === undefined ? current : {
															...current,
															skillMode: "only",
															dirty: { ...current.dirty, skills: true },
														}),
													});
												}}
											>
												<option value="all">{t("session.skillModeAll")}</option>
												<option value="only">{t("session.skillModeOnly")}</option>
											</Select>
										</Field>
										{draft.skillMode === "only" && skillCheckedCount === 0 ? (
											<div className="dps-notice dps-noticeWarn">{t("session.skillModeEmptyHint")}</div>
										) : null}
										<SkillGroups
											t={t}
											disabled={configLocked}
											excludeMode={draft.skillMode === "all"}
											groups={skillGroups}
											checkedOf={(name) => draft.skillEnabled[name] !== false}
											onToggle={(name, checked) => setDraft({
												...draft,
												skillEnabled: { ...draft.skillEnabled, [name]: checked },
												dirty: { ...draft.dirty, skills: true },
											})}
											onToggleGroup={(group, checked) => setDraft({
												...draft,
												skillEnabled: toggleSkillGroup(draft.skillEnabled, group, checked),
												dirty: { ...draft.dirty, skills: true },
											})}
											empty={<EmptyState title={t("empty")} />}
										/>
									</div>

									<div className="dps-panelSection">
										<h3 className="dps-panelSectionTitle">
											<span><span className="dps-sectionIcon"><Icon name="instruction" size={14} /></span>{t("session.agentsMd")}</span>
										</h3>
										<div className="dps-hint">{t("session.agentsMdHint")}</div>
										{data.instructionFiles.length === 0 ? <EmptyState title={t("empty")} /> : (
											<div className="dps-skillGroups">
												{instructionGroups.map((group) => (
													<InstructionFileGroup
														key={group.key}
														t={t}
														group={group}
														locked={configLocked}
														checkedOf={(displayPath) => draft.instructionEnabled[displayPath] !== false}
														onToggle={(displayPath, checked) => setDraft({
															...draft,
															// 同一份内容（软链/完全一样的副本）只下发一份，勾选联动。
															instructionEnabled: toggleLinkedInstruction(
																draft.instructionEnabled,
																data.instructionFiles,
																displayPath,
																checked,
															),
															dirty: { ...draft.dirty, agentsMd: true },
														})}
														onToggleGroup={(target, checked) => setDraft({
															...draft,
															instructionEnabled: toggleInstructionGroup(draft.instructionEnabled, target, checked),
															dirty: { ...draft.dirty, agentsMd: true },
														})}
													/>
												))}
											</div>
										)}
									</div>

									<div className="dps-panelSection">
										<h3 className="dps-panelSectionTitle">
											<span><span className="dps-sectionIcon"><Icon name="mcp" size={14} /></span>{t("session.mcp")}</span>
										</h3>
										<div className="dps-rowWrap">
											<h4 className="dps-subTitle">{t("session.projectMcp")}</h4>
											<span className="dps-grow" />
											<Button
												size="small"
												variant="ghost"
												disabled={projectMcpBusy}
												onClick={() => {
													// 只刷新项目发现结果：保留用户已选好、还没保存的方案。
													keepPlanOnReloadRef.current = true;
													state.reload();
												}}
											>
												{t("session.projectMcpRefresh")}
											</Button>
										</div>
										<div className="dps-hint">{t("session.projectMcpHint")}</div>
										{frozen ? <div className="dps-hint">{t("session.projectMcpFrozenHint")}</div> : null}
										{data.projectMcpError === undefined ? null : <ErrorNotice message={data.projectMcpError} />}
										{projectMcpView === undefined ? null : projectMcpView.enabled !== true ? (
											<div className="dps-hint">{t("session.projectMcpDisabled")}</div>
										) : projectMcpView.error !== undefined ? (
											<ErrorNotice message={projectMcpView.error} />
										) : projectMcpView.file === undefined ? (
											<div className="dps-hint">{t("session.projectMcpNoFile", { cwd: projectMcpView.cwd })}</div>
										) : (
											<>
												<div className="dps-hint">
													{projectMcpMode === "inherited"
														? t("session.projectMcpInherited")
														: t("session.projectMcpPlan")}
												</div>
												{projectMcpView!.stale ? <div className="dps-hint dps-warnText">{t("session.projectMcpStale")}</div> : null}
												<div className="dps-hint dps-mono" title={projectMcpView.file}>
													{t("session.projectMcpFile", { file: projectMcpView.file })}
												</div>
												{projectMcpView.items.length === 0 ? (
													<EmptyState title={t("session.projectMcpEmpty")} />
												) : (
													<div className="dps-stack">
														{projectMcpView.items.map((item) => (
															<div key={item.name} className="dps-listItem dps-listItemStack">
																<div className="dps-listHeader">
																	<span className="dps-listName dps-mono">{item.name}</span>
																	<Badge tone={item.status === "connected" ? "ok" : item.status === "failed" ? "warn" : "default"}>
																		{t(`session.projectMcpStatus.${item.status}`)}
																	</Badge>
																	<Badge tone="default">{item.transport === "stdio" ? "stdio" : "HTTP"}</Badge>
																	{projectMcpMode === "inherited" ? (
																		<Badge tone={item.started ? "brand" : "default"}>
																			{item.started ? t("session.projectMcpStarted") : t("session.projectMcpNotStarted")}
																		</Badge>
																	) : null}
																	<span className="dps-grow" />
																	{projectMcpMode === "inherited" ? (
																		item.started ? (
																			<Checkbox
																				checked={draft.projectMcp.switches[item.name] === true}
																				disabled={locked || frozen || !item.canConnect}
																				title={frozen ? t("session.frozenHint") : t("session.projectMcpConnectHint")}
																				label={t("session.projectMcpConnect")}
																				onChange={(checked) => toggleProjectMcp(item.name, checked)}
																			/>
																		) : null
																	) : (
																		<Checkbox
																			checked={draft.projectMcp.switches[item.name] === true}
																			// 显式方案由会话自己管启动：不再要求工作区已启动（item.canConnect 会把它算成 false）。
																			disabled={locked || frozen || item.status === "unsupported" || item.status === "conflict"}
																			title={frozen ? t("session.frozenHint") : t("session.projectMcpMergedHint")}
																			label={t("session.projectMcpMerged")}
																			onChange={(checked) => toggleProjectMcp(item.name, checked)}
																		/>
																	)}
																	{item.status === "failed" && (projectMcpMode === "plan" || item.canConnect) ? (
																		<Button
																			size="small"
																			variant="ghost"
																			disabled={locked || frozen || projectMcpBusy || dirty}
																			title={dirty ? t("session.projectMcpRetryDirty") : undefined}
																			onClick={() => void retryProjectMcp(item.name)}
																		>
																			{t("session.projectMcpRetry")}
																		</Button>
																	) : null}
																</div>
																<div className="dps-hint dps-mono" title={item.target}>{item.target}</div>
																{item.reason === undefined ? null : <div className="dps-hint">{item.reason}</div>}
																{draft.projectMcp.switches[item.name] === draft.projectMcp.saved[item.name] ? null : (
																	<div className="dps-hint dps-warnText">
																		{t(draft.projectMcp.switches[item.name] === true
																			? "session.projectMcpPendingOn"
																			: "session.projectMcpPendingOff")}
																	</div>
																)}
																{projectMcpMode === "inherited" && !item.started ? (
																	<div className="dps-hint">{t("session.projectMcpNotStartedHint")}</div>
																) : null}
																{item.toolCount === undefined ? null : (
																	<div className="dps-hint">
																		{t("session.projectMcpToolCount", { count: item.toolCount })}
																	</div>
																)}
															</div>
														))}
													</div>
												)}
											</>
										)}
										<div className="dps-hint">{t("session.mcpHint")}</div>
										{data.mcpPtc === true ? <div className="dps-hint">{t("session.ptcHint")}</div> : null}
										{data.mcpError === undefined ? null : <ErrorNotice message={data.mcpError} />}
										<Field label={t("session.mcpMode")} hint={t("session.mcpModeHint")}>
											<Select
												value={draft.mcpMode}
												disabled={configLocked}
												onChange={(next) => {
													if (next !== "only") {
														setDraft({ ...draft, mcpMode: "all", dirty: { ...draft.dirty, mcp: true } });
														return;
													}
													setPendingModeOnly({
														item: t("session.mcp"),
														empty: mcpServers.length > 0
															&& mcpServers.every((server) => draft.serverEnabled[server.name] === false),
														apply: () => setDraft((current) => current === undefined ? current : {
															...current,
															mcpMode: "only",
															dirty: { ...current.dirty, mcp: true },
														}),
													});
												}}
											>
												<option value="all">{t("session.mcpModeAll")}</option>
												<option value="only">{t("session.mcpModeOnly")}</option>
											</Select>
										</Field>
										{mcpServers.length === 0
											// 下面还有插件工具分区时用一行说明占位，避免大块空状态把分区撑开。
											? (pluginGroups.length === 0 ? <EmptyState title={t("session.mcpEmpty")} /> : <div className="dps-hint">{t("session.mcpEmpty")}</div>)
											: (
												<div className="dps-stack">
													{mcpServers.map((server) => (
														<McpServerCard
															key={server.name}
															t={t}
															server={server}
															checked={draft.serverEnabled[server.name] !== false}
															excludeMode={draft.mcpMode === "all"}
															checkedTool={(tool) => draft.toolEnabled[server.name]?.[tool.name] !== false}
															disabled={configLocked}
															onToggle={(checked) => setDraft(toggleServer(draft, server, checked))}
															onToggleTool={(tool, checked) => setDraft(toggleTool(draft, server, tool, checked))}
														/>
													))}
												</div>
											)}
									</div>

									{/* 插件自有工具不是 MCP server：单独成区，带自己的标题与图标。 */}
									{pluginGroups.length === 0 ? null : (
										<div className="dps-panelSection">
											<h3 className="dps-panelSectionTitle">
												<span><span className="dps-sectionIcon"><Icon name="sparkle" size={14} /></span>{t("tab.tools")}</span>
												<span className="dps-sectionCount">
													{t("pluginTools.summary", {
														plugins: pluginTotal.plugins,
														groups: pluginTotal.groupCount,
														tools: pluginTotal.toolCount,
													})}
													{pluginTotal.unattributed === 0
														? null
														: ` · ${t("pluginTools.summaryUnattributed", { count: pluginTotal.unattributed })}`}
												</span>
											</h3>
											<div className="dps-hint">{t("session.pluginToolsHint")}</div>
											{data.mcpPtc === true ? <div className="dps-hint">{t("session.ptcHint")}</div> : null}
											<Field label={t("session.pluginToolsMode")} hint={t("session.pluginToolsModeHint")}>
												<Select
													value={draft.pluginMode}
													disabled={configLocked}
													onChange={(next) => {
														if (next !== "only") {
															setDraft({ ...draft, pluginMode: "all", dirty: { ...draft.dirty, pluginTools: true } });
															return;
														}
														const pluginServers = data.servers.filter((server) => server.kind === "plugin");
														setPendingModeOnly({
															item: t("tab.tools"),
															empty: pluginServers.length > 0
																&& pluginServers.every((server) => draft.pluginEnabled[pluginGroupOf(server)] === false),
															apply: () => setDraft((current) => current === undefined ? current : {
																...current,
																pluginMode: "only",
																dirty: { ...current.dirty, pluginTools: true },
															}),
														});
													}}
												>
													<option value="all">{t("session.pluginToolsModeAll")}</option>
													<option value="only">{t("session.pluginToolsModeOnly")}</option>
												</Select>
											</Field>
											<div className="dps-stack">
												<PluginSourceCards
													t={t}
													groups={pluginGroups}
													dimMissing
													excludeMode={draft.pluginMode === "all"}
													disabled={configLocked}
													checkedOf={(server) => draft.pluginEnabled[pluginGroupOf(server)] !== false}
													onToggleServer={requestPluginGroupToggle}
													onToggleSource={requestPluginSourceToggle}
												/>
											</div>
										</div>
									)}
								</>
							) : (
								<div className="dps-panelSection">
									<h3 className="dps-panelSectionTitle">
										<span><span className="dps-sectionIcon"><Icon name="scope" size={14} /></span>{t("session.prepareTitle")}</span>
									</h3>
									<div className="dps-hint">{t("session.prepareHint")}</div>
									{data.pendingError === undefined ? null : <div className="dps-faint">{data.pendingError}</div>}
									<div className="dps-faint">
										{data.pending.length === 0 ? t("session.pendingEmpty") : t("session.pending", { count: data.pending.length })}
									</div>
									<Field label={t("session.prepareCwd")}>
										<TextInput
											value={draft.prepareCwd}
											onChange={(prepareCwd) => setDraft({ ...draft, prepareCwd })}
											placeholder="/path/to/workspace"
										/>
									</Field>
									<div className="dps-rowWrap">
										{data.agents.filter((agent) => agent.cwd !== undefined).slice(0, 6).map((agent) => (
											<Button key={agent.sessionId} size="small" onClick={() => setDraft({ ...draft, prepareCwd: agent.cwd ?? "" })}>
												{agent.cwd}
											</Button>
										))}
									</div>
									<div className="dps-rowWrap">
										<Button variant="primary" disabled={preparing || locked} onClick={() => void prepareSelection()}>
											{preparing ? t("saving") : t("session.prepareSubmit")}
										</Button>
									</div>
								</div>
							)}

							<Disclosure
								label={t("session.layersTitle")}
								title={t("session.layersTitle")}
								wide
							>
								<div className="dps-tableWrap">
									<table className="dps-table">
										<thead>
											<tr>
												<th>{t("scope.scope")}</th>
												<th>{t("scope.key")}</th>
												<th>{t("scope.plan")}</th>
												<th>{t("updatedAt")}</th>
											</tr>
										</thead>
										<tbody>
											{([
												["session", layers?.session],
												["workspace", layers?.workspace],
												["global", layers?.global],
											] as const).map(([name, layer]) => (
												<tr key={name}>
													<td>{name === "session" ? t("session.layerSession") : name === "workspace" ? t("session.layerWorkspace") : t("session.layerGlobal")}</td>
													<td className="dps-mono">{layer?.key ?? "—"}</td>
													<td>{layer === undefined || layer.planId === null ? "—" : data.plans.find((plan) => plan.id === layer.planId)?.name ?? layer.planId}</td>
													<td>{layer === undefined ? "—" : formatTime(layer.updatedAt, t)}</td>
												</tr>
											))}
										</tbody>
									</table>
								</div>
							</Disclosure>
						</>
					)}
				</div>

				<div className="dps-drawerFooter">
					<div className="dps-saveBar">
						<Button onClick={() => setPreviewOpen(true)} disabled={!bound}>{t("session.preview")}</Button>
						<Button onClick={() => setInstructionPreviewOpen(true)} disabled={!active}>{t("session.instructionPreview")}</Button>
						<Button
							variant="danger"
							disabled={locked || frozen || resetBusy || (sessionLayer === null && !dirty)}
							title={frozen ? t("session.frozenHint") : sessionLayer === null && !dirty ? t("session.resetDisabledHint") : undefined}
							onClick={() => setConfirmReset(true)}
						>
							{t("session.reset")}
						</Button>
						<Button
							variant="primary"
							// 继承态下字段只读，但「切回继承」本身是可保存的方案切换（此时必 dirty）：
							// 只在「继承态、没在切换方案、没改人设档案、也没改项目 MCP 开关」时禁用。
							disabled={saving || locked || frozen || draft === undefined || (inheritedLocked && !planSwitching && !promptSwitching && !projectMcpDirty)}
							title={frozen ? t("session.frozenHint") : inheritedLocked && !planSwitching && !promptSwitching && !projectMcpDirty ? inheritedLockedHint : undefined}
							onClick={() => void saveDraft()}
						>
							{saving ? t("saving") : t("session.apply")}
						</Button>
						{dirty ? (
							<span className="dps-saveDirty" role="status" title={t("session.dirtyHint")}>
								{t("session.dirtyShort")}
							</span>
						) : null}
					</div>
					<div className="dps-saveHint">{frozen ? t("session.frozenEffective") : dirty ? t("session.dirtyHint") : t("session.nextTurn")}</div>
				</div>

				<Preview
					t={t}
					open={previewOpen}
					onClose={() => setPreviewOpen(false)}
					sessionId={sessionId}
					// 没有未保存改动时按真实装配预览（不传草稿）：冻结会话的配置只能读快照，
					// 传空草稿会把「继承自工作区/全局层」的方案算成空配置。
					planId={dirty ? draft?.planId : undefined}
					draftPromptId={dirty && draft !== undefined ? (draft.promptId === "" ? null : draft.promptId) : undefined}
					overrides={dirty && data !== undefined && draft !== undefined ? overridesOf(data, draft) as Record<string, unknown> : undefined}
					projectMcp={dirty ? draftProjectMcp : undefined}
				/>

				<InstructionPreview
					t={t}
					open={instructionPreviewOpen}
					onClose={() => setInstructionPreviewOpen(false)}
					sessionId={sessionId}
					disabled={instructionDisabled}
				/>

				<ConfirmDialog
					open={confirmReset}
					title={t("session.reset")}
					message={dirty ? t("session.resetConfirmDirty") : t("session.resetConfirm")}
					confirmLabel={t("session.reset")}
					cancelLabel={t("cancel")}
					danger
					busy={resetBusy}
					onCancel={() => setConfirmReset(false)}
					onConfirm={() => void resetSession()}
				/>
				<ConfirmDialog
					open={confirmClose}
					title={t("session.closeTitle")}
					message={t("session.closeConfirm")}
					confirmLabel={t("session.closeDiscard")}
					cancelLabel={t("cancel")}
					danger
					onCancel={() => setConfirmClose(false)}
					onConfirm={() => {
						setConfirmClose(false);
						onClose();
					}}
				/>
				<ConfirmDialog
					open={pendingModeOnly !== undefined}
					title={t("modeOnly.title")}
					message={pendingModeOnly === undefined
						? ""
						: t(pendingModeOnly.empty ? "modeOnly.empty" : "modeOnly.generic", { item: pendingModeOnly.item })}
					confirmLabel={t("modeOnly.apply")}
					cancelLabel={t("cancel")}
					onCancel={() => setPendingModeOnly(undefined)}
					onConfirm={() => {
						const pending = pendingModeOnly;
						setPendingModeOnly(undefined);
						pending?.apply();
					}}
				/>
				<DshDisableConfirm
					t={t}
					pending={pendingDisable}
					onCancel={() => setPendingDisable(undefined)}
					onConfirm={() => {
						const pending = pendingDisable;
						setPendingDisable(undefined);
						pending?.apply();
					}}
				/>
				<Toast message={toast} />
			</aside>
		</div>
	);
}
