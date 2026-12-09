/**
 * 能力方案管理（设置页「能力方案」页签）。
 *
 * 一套能力方案 = 人设档案 + 技能名单 + MCP server/工具名单（需求 FR-4）。editor 内的
 * 技能是"默认 / 启用（白名单）/ 禁用（黑名单）"三态，MCP 是 server 勾选 + 工具勾选；
 * 保存只发 `plan.save`，不在本地拼装生效结果。
 *
 * @module dsh-prompt-scope/client/components/PlanEditor
 */
import { useCallback, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { catalog, plans, prompts } from "../api.ts";
import type {
	McpServerInfo,
	Plan,
	PlanMcp,
	PlanPluginTools,
	PlanSaveInput,
	PluginToolSourceInfo,
	PromptProfile,
	SelectionMode,
	SkillRootInfo,
	SkillSummary,
	Translate,
} from "../types.ts";
import { groupSkills, type SkillGroup } from "../skill-groups.ts";
import { groupPluginServers, pluginGroupOf, pluginTotals, sourceTitle, type PluginSourceGroup } from "../plugin-groups.ts";
import { DshDisableConfirm, McpServerCard, PluginSourceCards, type DshDisablePending } from "./ServerCards.tsx";
import { SkillGroups } from "./SkillGroups.tsx";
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
	SearchField,
	Select,
	TabPage,
	TextArea,
	TextInput,
	Toast,
	Toolbar,
	callApi,
	failureText,
	formatTime,
	isAbsolutePath,
	matchesKeyword,
	parseTags,
	tagsToText,
	useAsync,
	useLocked,
	useToast,
} from "./shared.tsx";

/**
 * 技能名单的编辑模式。
 *
 * 与 `disabled` 恒优先的运行时语义对齐：同一时刻只有一种名单生效，
 * 因此编辑器不提供"混着勾"的入口——`all` 全部启用，`only` 只启用勾选项。
 */
type SkillMode = SelectionMode;

/** 编辑中的能力方案草稿。 */
interface PlanDraft {
	id?: string;
	name: string;
	description: string;
	/** 标签输入框原文（逗号/空白分隔），提交前用 `parseTags` 拆分。 */
	tagsText: string;
	/** 空串表示不绑定提示词（提交为 null）。 */
	promptId: string;
	skillMode: SkillMode;
	/** `only` 模式下被勾选的技能名；`all` 模式忽略。 */
	skillPicked: Record<string, boolean>;
	/** 真实 MCP server 的启用模式。 */
	mcpMode: SelectionMode;
	/** 真实 MCP server 勾选态：true = 启用。 */
	serverChecks: Record<string, boolean>;
	/** 工具勾选态：false = 显式禁用（隐藏）。 */
	toolChecks: Record<string, Record<string, boolean>>;
	/** 插件工具组的启用模式。 */
	pluginMode: SelectionMode;
	/** 插件工具组勾选态：按组名，true = 启用。 */
	pluginChecks: Record<string, boolean>;
	/** 原样保留的 MCP 配置；目录不可用时保存不丢已有配置。 */
	rawMcp: PlanMcp;
	/** 原样保留的插件工具组配置；目录不可用时保存不丢已有配置。 */
	rawPluginTools: PlanPluginTools;
}

/** 能力方案加载结果。 */
interface PlanData {
	plans: Plan[];
	prompts: PromptProfile[];
	skills: SkillSummary[];
	/** 技能来源表：分组排序与组说明都取这里（旧版 Host 缺省时为空）。 */
	sources: SkillRootInfo[];
	/** Host 实际使用的技能解析根（配置页默认是中性根，不取 dsh web 的启动目录）。 */
	skillCwd?: string;
	servers: McpServerInfo[];
	/** 插件工具来源表（全集）：把伪 server 归并成「一个插件一张卡」，并补齐全局视图里没有的小组。 */
	pluginSources: PluginToolSourceInfo[];
	skillsError?: string;
	mcpError?: string;
}

/**
 * 由能力方案推导技能编辑模式与勾选态。
 *
 * 新数据以 `mode` 为准；旧数据没有 `mode`，按 `enabled` 是否非空兜底（非空=白名单）。
 * `disabled` 恒优先，因此 `only` 模式下仍把被禁项显示为未勾选。
 */
function skillDraftOf(plan: Plan | undefined, skills: SkillSummary[]): { skillMode: SkillMode; skillPicked: Record<string, boolean> } {
	const enabled = plan?.skills.enabled ?? [];
	const disabled = new Set(plan?.skills.disabled ?? []);
	// 旧版 Host 的方案没有显式 mode：按 enabled 是否非空兜底，保持旧语义。
	const skillMode: SkillMode = plan?.skills.mode ?? (enabled.length > 0 ? "only" : "all");
	const enabledSet = new Set(enabled);
	const skillPicked: Record<string, boolean> = {};
	for (const skill of skills) {
		// `all` 模式下勾选态无意义，全部按未勾选展示，避免暗示"勾了才保留"。
		skillPicked[skill.name] = skillMode === "only"
			? enabledSet.has(skill.name) && !disabled.has(skill.name)
			: false;
	}
	return { skillMode, skillPicked };
}

/** 由能力方案与 MCP 目录推导真实 server 勾选态（`disabled` 恒优先，`only` 模式看名单）。 */
function serverChecksOf(plan: Plan | undefined, servers: McpServerInfo[]): Record<string, boolean> {
	const mcp = plan?.mcp;
	const checks: Record<string, boolean> = {};
	for (const server of servers) {
		if (server.kind === "plugin") continue;
		checks[server.name] = mcp === undefined
			? true
			: !mcp.disabled.includes(server.name) && (mcp.mode === "all" || mcp.servers.includes(server.name));
	}
	return checks;
}

/** 由能力方案与 MCP 目录推导插件工具组勾选态（按组名）。 */
function pluginChecksOf(plan: Plan | undefined, servers: McpServerInfo[]): Record<string, boolean> {
	const pluginTools = plan?.pluginTools;
	const checks: Record<string, boolean> = {};
	for (const server of servers) {
		if (server.kind !== "plugin") continue;
		const group = pluginGroupOf(server);
		checks[group] = pluginTools === undefined
			? true
			: !pluginTools.disabled.includes(group) && (pluginTools.mode === "all" || pluginTools.groups.includes(group));
	}
	return checks;
}

/** 由能力方案与 MCP 目录推导工具勾选态（只处理真实 server）。 */
function toolChecksOf(plan: Plan | undefined, servers: McpServerInfo[]): Record<string, Record<string, boolean>> {
	const checks: Record<string, Record<string, boolean>> = {};
	for (const server of servers) {
		if (server.kind === "plugin") continue;
		const disabled = new Set(plan?.mcp.disabledTools[server.name] ?? []);
		const perTool: Record<string, boolean> = {};
		for (const tool of server.tools) perTool[tool.name] = !disabled.has(tool.name);
		checks[server.name] = perTool;
	}
	return checks;
}

/** 新建能力方案的空白草稿。 */
function emptyDraft(): PlanDraft {
	return {
		name: "",
		description: "",
		tagsText: "",
		promptId: "",
		skillMode: "all",
		skillPicked: {},
		mcpMode: "all",
		serverChecks: {},
		toolChecks: {},
		pluginMode: "all",
		pluginChecks: {},
		rawMcp: { mode: "all", servers: [], disabled: [], disabledTools: {} },
		rawPluginTools: { mode: "all", groups: [], disabled: [], disabledTools: {} },
	};
}

/** 打开已有能力方案的编辑草稿。 */
function draftOf(plan: Plan, skills: SkillSummary[], servers: McpServerInfo[]): PlanDraft {
	return {
		id: plan.id,
		name: plan.name,
		description: plan.description,
		tagsText: tagsToText(plan.tags ?? []),
		promptId: plan.promptId ?? "",
		...skillDraftOf(plan, skills),
		mcpMode: plan.mcp.mode,
		serverChecks: serverChecksOf(plan, servers),
		toolChecks: toolChecksOf(plan, servers),
		pluginMode: plan.pluginTools.mode,
		pluginChecks: pluginChecksOf(plan, servers),
		rawMcp: cloneMcp(plan.mcp),
		rawPluginTools: clonePluginTools(plan.pluginTools),
	};
}

/** 原样回写真实 MCP 配置：目录不可用时保留已有配置，避免误清空。 */
function cloneMcp(source: PlanMcp): PlanMcp {
	return {
		mode: source.mode,
		servers: [...source.servers],
		disabled: [...source.disabled],
		disabledTools: { ...source.disabledTools },
	};
}

/** 原样回写插件工具组配置。 */
function clonePluginTools(source: PlanPluginTools): PlanPluginTools {
	return {
		mode: source.mode,
		groups: [...source.groups],
		disabled: [...source.disabled],
		disabledTools: { ...source.disabledTools },
	};
}

/** 草稿的公共保存字段（除 MCP 名单外）：正常保存与「只更新技能名单」共用。 */
function planInputBase(draft: PlanDraft, enabled: string[], disabled: string[]): Omit<PlanSaveInput, "mcp" | "pluginTools"> {
	return {
		...(draft.id === undefined ? {} : { id: draft.id }),
		name: draft.name.trim(),
		description: draft.description,
		tags: parseTags(draft.tagsText),
		promptId: draft.promptId === "" ? null : draft.promptId,
		skills: { mode: draft.skillMode, enabled, disabled },
	};
}

/** 从草稿计算 `plan.save` 的入参。 */
function saveInputOf(draft: PlanDraft, skills: SkillSummary[], servers: McpServerInfo[]): PlanSaveInput {
	// 技能两种模式各自只写一个名单：`all` 全空（=不限），`only` 写白名单。
	const enabled = draft.skillMode === "only"
		? skills.filter((skill) => draft.skillPicked[skill.name] === true).map((skill) => skill.name)
		: [];
	const disabled: string[] = [];

	const realServers = servers.filter((server) => server.kind !== "plugin");
	const pluginServers = servers.filter((server) => server.kind === "plugin");
	const disabledTools: Record<string, string[]> = {};
	for (const server of realServers) {
		const hidden = server.tools.filter((tool) => draft.toolChecks[server.name]?.[tool.name] === false).map((tool) => tool.name);
		if (hidden.length > 0) disabledTools[server.name] = hidden;
	}
	// 目录外 server 的既有工具禁用保留，避免目录临时不可用时丢配置。
	for (const [serverName, tools] of Object.entries(draft.rawMcp.disabledTools)) {
		if (!realServers.some((server) => server.name === serverName)) disabledTools[serverName] = tools;
	}
	// 目录不可用时保留原配置，避免误清空。
	const mcp = realServers.length === 0 ? cloneMcp(draft.rawMcp) : mcpOf(draft, realServers, disabledTools);
	const pluginTools = pluginServers.length === 0 ? clonePluginTools(draft.rawPluginTools) : pluginToolsOf(draft, pluginServers);
	return { ...planInputBase(draft, enabled, disabled), mcp, pluginTools };
}

/**
 * 组装真实 MCP 选择。
 *
 * `all` 模式下列表恒为空，未勾选的 server 写入 `disabled`；
 * `only` 模式走名单，目录外已禁用的 server 保留。
 */
function mcpOf(draft: PlanDraft, servers: readonly McpServerInfo[], disabledTools: Record<string, string[]>): PlanMcp {
	if (draft.mcpMode === "only") {
		const picked = servers.filter((server) => draft.serverChecks[server.name] !== false).map((server) => server.name);
		const disabled = draft.rawMcp.disabled.filter((name) => !servers.some((server) => server.name === name));
		return { mode: "only", servers: picked, disabled, disabledTools };
	}
	const known = new Set<string>(servers.map((server) => server.name));
	for (const name of draft.rawMcp.servers) known.add(name);
	for (const name of draft.rawMcp.disabled) known.add(name);
	// 目录外既有停用项保留：目录暂时不可见时不能把它当成「已重新启用」。
	const disabled = new Set(draft.rawMcp.disabled.filter((name) => !servers.some((server) => server.name === name)));
	for (const name of known) if (draft.serverChecks[name] === false) disabled.add(name);
	return { mode: "all", servers: [], disabled: [...disabled], disabledTools };
}

/** 组装插件工具组选择。 */
function pluginToolsOf(draft: PlanDraft, servers: readonly McpServerInfo[]): PlanPluginTools {
	const groups = servers.map((server) => pluginGroupOf(server));
	if (draft.pluginMode === "only") {
		const picked = groups.filter((group) => draft.pluginChecks[group] !== false);
		const disabled = draft.rawPluginTools.disabled.filter((group) => !groups.includes(group));
		return { mode: "only", groups: picked, disabled, disabledTools: { ...draft.rawPluginTools.disabledTools } };
	}
	const known = new Set<string>(groups);
	for (const group of draft.rawPluginTools.groups) known.add(group);
	for (const group of draft.rawPluginTools.disabled) known.add(group);
	const disabled = new Set(draft.rawPluginTools.disabled.filter((group) => !groups.includes(group)));
	for (const group of known) if (draft.pluginChecks[group] === false) disabled.add(group);
	return { mode: "all", groups: [], disabled: [...disabled], disabledTools: { ...draft.rawPluginTools.disabledTools } };
}

/** 组全选/取消：把组内技能的勾选态统一设为 `checked`。 */
function pickGroup(current: Record<string, boolean>, group: SkillGroup, checked: boolean): Record<string, boolean> {
	const next = { ...current };
	for (const skill of group.skills) next[skill.name] = checked;
	return next;
}

/** 能力方案页签。 */
export function PlanEditor(props: { t: Translate }): ReactNode {
	const { t } = props;
	const locked = useLocked();
	const [draft, setDraft] = useState<PlanDraft | null>(null);
	const [search, setSearch] = useState("");
	const [skillCwdInput, setSkillCwdInput] = useState("");
	const [appliedSkillCwd, setAppliedSkillCwd] = useState("");
	const [saving, setSaving] = useState(false);
	const [actionError, setActionError] = useState<string | undefined>(undefined);
	const [confirm, setConfirm] = useState<{ id: string; name: string } | undefined>(undefined);
	const [busy, setBusy] = useState(false);
	const [toast, showToast] = useToast();

	/** 打开新建草稿：工具栏与空状态共用一个入口。 */
	const startCreate = (): void => {
		setActionError(undefined);
		setDraft(emptyDraft());
	};

	const load = useCallback(async (): Promise<PlanData> => {
		const [planResult, promptResult, skillResult, mcpResult, pluginResult] = await Promise.all([
			plans.list(),
			prompts.list(),
			catalog.skills(undefined, appliedSkillCwd === "" ? undefined : appliedSkillCwd),
			catalog.mcp(),
			catalog.pluginTools(),
		]);
		if (!planResult.ok) throw new Error(failureText(planResult, t));
		if (!promptResult.ok) throw new Error(failureText(promptResult, t));
		return {
			plans: planResult.items,
			prompts: promptResult.items,
			skills: skillResult.ok ? skillResult.items : [],
			sources: skillResult.ok ? (skillResult.sources ?? []) : [],
			...(skillResult.ok && skillResult.cwd !== undefined ? { skillCwd: skillResult.cwd } : {}),
			servers: mcpResult.ok ? mcpResult.servers : [],
			// 归属表取不到时退回一组一卡，方案仍可按伪 server 名单勾选。
			pluginSources: pluginResult.ok ? pluginResult.items : [],
			...(skillResult.ok ? {} : { skillsError: failureText(skillResult, t) }),
			...(mcpResult.ok ? {} : { mcpError: failureText(mcpResult, t) }),
		};
	}, [t, appliedSkillCwd]);
	const state = useAsync(load, [load]);

	const data = state.data;
	// 插件工具按来源归并成卡；方案不绑定会话，全集里的小组都可以勾选。
	const pluginGroups = useMemo(
		() => groupPluginServers(data?.servers ?? [], data?.pluginSources ?? []),
		[data?.servers, data?.pluginSources],
	);
	const pluginTotal = useMemo(() => pluginTotals(pluginGroups), [pluginGroups]);
	const mcpServers = useMemo(
		() => (data?.servers ?? []).filter((server) => server.kind !== "plugin"),
		[data?.servers],
	);
	/** 草稿与保存用的 server 清单：真实 MCP server + 全部插件小组（含只在预设层出现的小组）。 */
	const servers = useMemo(
		() => [...mcpServers, ...pluginGroups.flatMap((group) => group.groups.map((entry) => entry.server))],
		[mcpServers, pluginGroups],
	);
	const promptNames = useMemo(() => {
		const names = new Map<string, string>();
		for (const prompt of data?.prompts ?? []) names.set(prompt.id, prompt.name);
		return names;
	}, [data?.prompts]);
	/** 伪 server → 所属插件来源：判断停用的是不是 DSH 内建插件。 */
	const pluginSourceOf = useMemo(() => {
		const map = new Map<string, PluginSourceGroup>();
		for (const group of pluginGroups) {
			for (const entry of group.groups) map.set(entry.server.name, group);
		}
		return map;
	}, [pluginGroups]);
	/** 待确认的 DSH 内建停用：插件级或组级，确认后才写草稿。 */
	const [pendingDisable, setPendingDisable] = useState<DshDisablePending | undefined>(undefined);
	/** 待确认的「仅启用勾选」切换：技能 / MCP / 插件工具组共用。 */
	const [pendingModeOnly, setPendingModeOnly] = useState<
		{ item: string; empty: boolean; apply: () => void } | undefined
	>(undefined);
	/** 确认切换到 only 后写入草稿；取消时不调用，草稿保持原样。 */
	const applyModeOnly = (kind: "skill" | "mcp" | "plugin"): void => {
		setDraft((current) => {
			if (current === null) return current;
			if (kind === "skill") return { ...current, skillMode: "only" };
			if (kind === "mcp") return { ...current, mcpMode: "only" };
			return { ...current, pluginMode: "only" };
		});
	};
	/** 勾选/取消一个插件工具小组；停用 DSH 内建的小组先确认。 */
	const requestPluginGroupToggle = (server: McpServerInfo, checked: boolean): void => {
		if (draft === null) return;
		const group = pluginGroupOf(server);
		const apply = (): void => setDraft({
			...draft,
			pluginChecks: { ...draft.pluginChecks, [group]: checked },
		});
		const source = pluginSourceOf.get(server.name)?.source;
		if (!checked && source !== undefined && source.plugin?.origin === "dsh") {
			setPendingDisable({
				name: sourceTitle(source),
				group,
				count: server.tools.length,
				apply,
			});
			return;
		}
		apply();
	};
	/** 勾选/取消整个插件；停用 DSH 内建插件先确认。 */
	const requestPluginSourceToggle = (group: PluginSourceGroup, checked: boolean): void => {
		if (draft === null) return;
		const apply = (): void => setDraft({
			...draft,
			pluginChecks: {
				...draft.pluginChecks,
				...Object.fromEntries(group.groups.map((entry) => [pluginGroupOf(entry.server), checked])),
			},
		});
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
	// 技能按来源分组：组头可一键全选/取消，组说明来自来源表的 note。
	const skillGroups = useMemo(
		() => groupSkills(data?.skills ?? [], data?.sources ?? []),
		[data?.skills, data?.sources],
	);

	/** 应用项目级技能解析目录：留空回到全局/用户级视图；非空必须是绝对路径。 */
	const applySkillCwd = (): void => {
		const value = skillCwdInput.trim();
		setActionError(undefined);
		if (value === "") {
			setAppliedSkillCwd("");
			return;
		}
		if (!isAbsolutePath(value)) {
			setActionError(t("plan.skillCwdInvalid"));
			return;
		}
		setAppliedSkillCwd(value);
	};

	/** 保存草稿（新建或更新）。 */
	const saveDraft = async (): Promise<void> => {
		if (draft === null) return;
		if (draft.name.trim() === "") {
			setActionError(t("plan.nameRequired"));
			return;
		}
		const skills = data?.skills ?? [];
		setSaving(true);
		setActionError(undefined);
		const result = await callApi(
			plans.save(saveInputOf(draft, skills, servers)),
			(failure) => setActionError(failureText(failure, t)),
		);
		setSaving(false);
		if (result === undefined) return;
		setDraft(null);
		state.reload();
		showToast(t("save"));
	};

	/** 复制能力方案。 */
	const duplicatePlan = async (id: string): Promise<void> => {
		const result = await callApi(plans.duplicate(id), (failure) => setActionError(failureText(failure, t)));
		if (result === undefined) return;
		state.reload();
		showToast(t("plan.duplicated"));
	};

	/** 删除能力方案（进回收站）。 */
	const deletePlan = async (id: string): Promise<void> => {
		setBusy(true);
		const result = await callApi(plans.delete(id), (failure) => setActionError(failureText(failure, t)));
		setBusy(false);
		setConfirm(undefined);
		if (result === undefined) return;
		state.reload();
		showToast(t("deleted"));
	};

	const items = data?.plans ?? [];
	const filtered = useMemo(
		() => items.filter((plan) => matchesKeyword(search, plan.name, plan.description, ...(plan.tags ?? []))),
		[items, search],
	);

	return (
		<TabPage>
			<Toolbar>
				<SearchField
					value={search}
					onChange={setSearch}
					placeholder={t("search.placeholder")}
					clearLabel={t("search.clear")}
				/>
				<CountChip>{t("plan.count", { count: search === "" ? items.length : filtered.length })}</CountChip>
				<span className="dps-grow" />
				<Button
					variant="primary"
					disabled={locked}
					title={locked ? t("session.locked") : undefined}
					onClick={startCreate}
				>
					<Icon name="plus" size={14} />
					{t("plan.new")}
				</Button>
			</Toolbar>

			{locked ? <div className="dps-notice dps-noticeWarn">{t("session.locked")}</div> : null}
			{actionError === undefined ? null : <ErrorNotice message={actionError} />}
			{state.error === undefined ? null : (
				<>
					<ErrorNotice message={t("plan.loadFailed", { error: state.error })} />
					<Button onClick={state.reload}>{t("retry")}</Button>
				</>
			)}

			{draft === null ? null : (
				<div className="dps-card dps-cardAccent">
					<div className="dps-cardHead">
						<div className="dps-cardTitleWrap">
							<h3 className="dps-cardTitle">{draft.id === undefined ? t("plan.createTitle") : t("plan.editTitle")}</h3>
							<p className="dps-cardSub">{t("plan.skills")} · {t("plan.mcp")}</p>
						</div>
						<div className="dps-cardActions">
							<Button onClick={() => setDraft(null)} disabled={saving}>{t("cancel")}</Button>
							<Button variant="primary" onClick={() => void saveDraft()} disabled={saving || locked}>
								{saving ? t("saving") : t("save")}
							</Button>
						</div>
					</div>
					<div className="dps-cardBody dps-stack">
						<div className="dps-fieldRow">
							<Field label={t("plan.name")}>
								<TextInput value={draft.name} onChange={(name) => setDraft({ ...draft, name })} />
							</Field>
							<Field label={t("plan.prompt")}>
								<Select value={draft.promptId} onChange={(promptId) => setDraft({ ...draft, promptId })}>
									<option value="">{t("plan.promptNone")}</option>
									{(data?.prompts ?? []).map((prompt) => (
										<option key={prompt.id} value={prompt.id}>{prompt.name}</option>
									))}
								</Select>
							</Field>
						</div>
						<Field label={t("plan.description")}>
							<TextArea
								value={draft.description}
								onChange={(description) => setDraft({ ...draft, description })}
								rows={2}
							/>
						</Field>
						<Field label={t("plan.tags")}>
							<TextInput value={draft.tagsText} onChange={(tagsText) => setDraft({ ...draft, tagsText })} />
						</Field>

						<div className="dps-subsection">
							<h4 className="dps-subTitle">
								<span className="dps-sectionIcon"><Icon name="skill" size={14} /></span>
								{t("plan.skills")}
							</h4>
							<Field label={t("plan.skillMode")} hint={t("plan.skillModeHint")}>
								<Select
									value={draft.skillMode}
									onChange={(next) => {
										if (next !== "only") {
											setDraft({ ...draft, skillMode: "all" });
											return;
										}
										const checkedCount = (data?.skills ?? [])
											.filter((skill) => draft.skillPicked[skill.name] === true).length;
										setPendingModeOnly({
											item: t("plan.skills"),
											empty: checkedCount === 0,
											apply: () => applyModeOnly("skill"),
										});
									}}
								>
									<option value="all">{t("plan.skillModeAll")}</option>
									<option value="only">{t("plan.skillModeOnly")}</option>
								</Select>
							</Field>
							<Field label={t("plan.skillCwd")} hint={t("plan.skillCwdHint")}>
								<div className="dps-rowWrap">
									<TextInput
										className="dps-grow"
										value={skillCwdInput}
										onChange={setSkillCwdInput}
										placeholder={t("plan.skillCwdPlaceholder")}
									/>
									<Button size="small" onClick={applySkillCwd}>{t("plan.skillCwdApply")}</Button>
								</div>
							</Field>
							{data?.skillCwd === undefined ? null : (
								<div className="dps-hint">{t("plan.skillCwdCurrent", { cwd: data.skillCwd })}</div>
							)}
							{data?.skillsError === undefined ? null : <ErrorNotice message={data.skillsError} />}
							<SkillGroups
								t={t}
								groups={skillGroups}
								checkedOf={(name) => draft.skillPicked[name] === true}
								onToggle={(name, checked) => setDraft({
									...draft,
									skillPicked: { ...draft.skillPicked, [name]: checked },
								})}
								onToggleGroup={(group, checked) => setDraft({
									...draft,
									skillPicked: pickGroup(draft.skillPicked, group, checked),
								})}
								disabled={draft.skillMode !== "only"}
								showHints
								empty={<div className="dps-muted">{t("empty")}</div>}
							/>
						</div>

						<div className="dps-subsection">
							<h4 className="dps-subTitle">
								<span className="dps-sectionIcon"><Icon name="mcp" size={14} /></span>
								{t("plan.mcp")}
							</h4>
							<div className="dps-hint">{t("plan.mcpHint")}</div>
							{data?.mcpError === undefined ? null : <ErrorNotice message={data.mcpError} />}
							<Field label={t("plan.mcpMode")} hint={t("plan.mcpModeHint")}>
								<Select
									value={draft.mcpMode}
									onChange={(next) => {
										if (next !== "only") {
											setDraft({ ...draft, mcpMode: "all" });
											return;
										}
										const checkedCount = mcpServers
											.filter((server) => draft.serverChecks[server.name] !== false).length;
										setPendingModeOnly({
											item: t("plan.mcp"),
											empty: mcpServers.length > 0 && checkedCount === 0,
											apply: () => applyModeOnly("mcp"),
										});
									}}
								>
									<option value="all">{t("plan.mcpModeAll")}</option>
									<option value="only">{t("plan.mcpModeOnly")}</option>
								</Select>
							</Field>
							{mcpServers.length === 0 ? <div className="dps-muted">{t("plan.mcpEmpty")}</div> : null}
							<div className="dps-stack">
								{mcpServers.map((server) => (
									<McpServerCard
										key={server.name}
										t={t}
										server={server}
										checked={draft.serverChecks[server.name] !== false}
										checkedTool={(tool) => draft.toolChecks[server.name]?.[tool.name] !== false}
										onToggle={(checked) => setDraft({
											...draft,
											serverChecks: { ...draft.serverChecks, [server.name]: checked },
										})}
										onToggleTool={(tool, checked) => setDraft({
											...draft,
											toolChecks: {
												...draft.toolChecks,
												[server.name]: { ...(draft.toolChecks[server.name] ?? {}), [tool.name]: checked },
											},
										})}
									/>
								))}
							</div>
						</div>

						{/* 插件自有工具不是 MCP server：单独成区，按插件归并成卡。 */}
						{pluginGroups.length === 0 ? null : (
							<div className="dps-subsection">
								<h4 className="dps-subTitle">
									<span className="dps-sectionIcon"><Icon name="sparkle" size={14} /></span>
									{t("tab.tools")}
									<span className="dps-sectionCount">
										{t("pluginTools.summary", {
											plugins: pluginTotal.plugins,
											groups: pluginTotal.groupCount,
											tools: pluginTotal.toolCount,
										})}
									</span>
								</h4>
								<div className="dps-hint">{t("plan.pluginToolsHint")}</div>
								<Field label={t("plan.pluginToolsMode")} hint={t("plan.pluginToolsModeHint")}>
									<Select
										value={draft.pluginMode}
										onChange={(next) => {
											if (next !== "only") {
												setDraft({ ...draft, pluginMode: "all" });
												return;
											}
											const pluginServers = pluginGroups.flatMap((group) => group.groups.map((entry) => entry.server));
											const checkedCount = pluginServers
												.filter((server) => draft.pluginChecks[pluginGroupOf(server)] !== false).length;
											setPendingModeOnly({
												item: t("tab.tools"),
												empty: pluginServers.length > 0 && checkedCount === 0,
												apply: () => applyModeOnly("plugin"),
											});
										}}
									>
										<option value="all">{t("plan.pluginToolsModeAll")}</option>
										<option value="only">{t("plan.pluginToolsModeOnly")}</option>
									</Select>
								</Field>
								<div className="dps-stack">
									<PluginSourceCards
										t={t}
										groups={pluginGroups}
										checkedOf={(server) => draft.pluginChecks[pluginGroupOf(server)] !== false}
										onToggleServer={requestPluginGroupToggle}
										onToggleSource={requestPluginSourceToggle}
									/>
								</div>
							</div>
						)}
					</div>
				</div>
			)}

			{state.loading ? <Loading t={t} /> : null}
			{!state.loading && filtered.length === 0 ? (
				<EmptyState
					icon="plan"
					title={search === "" ? t("plan.empty") : t("search.empty", { keyword: search })}
					hint={search === "" ? t("plan.emptyHint") : undefined}
				>
					{search === "" ? (
						<Button variant="primary" disabled={locked} onClick={startCreate}>
							<Icon name="plus" size={14} />
							{t("plan.new")}
						</Button>
					) : null}
				</EmptyState>
			) : null}
			<ul className="dps-list">
				{filtered.map((plan) => {
					const tags = plan.tags ?? [];
					const promptName = plan.promptId === null ? t("plan.promptNone") : promptNames.get(plan.promptId) ?? plan.promptId;
					const planSkillMode = plan.skills.mode ?? (plan.skills.enabled.length > 0 ? "only" : "all");
					const skillCount = planSkillMode === "only"
						? t("plan.skillModeOnly") + ": " + String(plan.skills.enabled.length)
						: t("plan.skillModeAll");
					const disabledServerCount = plan.mcp.disabled.length;
					const mcpCount = plan.mcp.mode === "only"
						? t("plan.skillModeOnly") + ": " + String(plan.mcp.servers.length)
						: disabledServerCount > 0
							? t("plan.mcpDisabled", { count: disabledServerCount })
							: t("stateDefault");
					return (
						<li key={plan.id} className="dps-listItem dps-kindPlan" title={plan.id}>
							<div className="dps-listMain">
								<div className="dps-listHeader">
									<span className="dps-listName">{plan.name}</span>
									{tags.length === 0 ? null : (
										<span className="dps-tags">
											{tags.map((tag) => <span key={tag} className="dps-tag">{tag}</span>)}
										</span>
									)}
								</div>
								{plan.description === "" ? null : <span className="dps-listDesc">{plan.description}</span>}
								<span className="dps-listMeta">
									<span>{t("plan.prompt")}: {promptName}</span>
									<span>{t("plan.skills")}: {skillCount}</span>
									<span>{t("plan.mcp")}: {mcpCount}</span>
									<span>{t("updatedAt")} {formatTime(plan.updatedAt, t)}</span>
								</span>
							</div>
							<div className="dps-listActions">
								<Button
									size="small"
									onClick={() => {
										setActionError(undefined);
										setDraft(draftOf(plan, data?.skills ?? [], servers));
									}}
								>
									<Icon name="edit" size={13} />
									{t("edit")}
								</Button>
								<IconButton
									icon="copy"
									label={t("duplicate")}
									disabled={locked}
									onClick={() => void duplicatePlan(plan.id)}
								/>
								<IconButton
									icon="trash"
									label={t("delete")}
									danger
									disabled={locked}
									onClick={() => setConfirm({ id: plan.id, name: plan.name })}
								/>
							</div>
						</li>
					);
				})}
			</ul>

			<ConfirmDialog
				open={confirm !== undefined}
				title={t("confirmDelete")}
				message={confirm === undefined ? "" : t("plan.deleteConfirm", { name: confirm.name })}
				confirmLabel={t("delete")}
				cancelLabel={t("cancel")}
				danger
				busy={busy}
				onCancel={() => setConfirm(undefined)}
				onConfirm={() => {
					if (confirm !== undefined) void deletePlan(confirm.id);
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
		</TabPage>
	);
}
