/**
 * 作用域层结构化编辑（工作区层 / 全局层）。
 *
 * 每个块（指令 / 技能 / MCP）都用同一套结构：
 *   - 标题右侧是固定的「跟随上层 | 本层覆盖」分段控件，文字不随状态变化，切换时不左右跳动；
 *   - 跟随态不是只剩一行摘要：仍展示继承后的完整内容，只是只读；
 *   - 覆盖态在同一位置变为可编辑，保存时整对象写入该层。
 *
 * 没有裸 JSON 覆盖项与「临时追加文本」——后者只属于会话层。工作区层按 cwd 解析项目级来源
 * （技能 / 指令 / 项目 `.mcp.json`），并提供只含本插件段的提示词与指令预览。
 *
 * @module dsh-prompt-scope/client/components/LayerEditor
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { catalog, previewPrompt } from "../api.ts";
import {
	disabledInstructionPaths,
	groupInstructionFiles,
	selectableInstructionFiles,
	toggleInstructionGroup,
	toggleLinkedInstruction,
} from "../instruction-groups.ts";
import { isServerOn, isSkillOn, isToolOn, normalizePath } from "../layer-selection.ts";
import { groupSkills } from "../skill-groups.ts";
import type {
	AgentsFileInfo,
	McpServerInfo,
	Overrides,
	Plan,
	PromptProfile,
	ProjectMcpDiscovery,
	ScopeLayer,
	SelectionMode,
	SkillRootInfo,
	SkillSummary,
	Translate,
} from "../types.ts";
import { InstructionPreview } from "./InstructionPreview.tsx";
import { Preview } from "./Preview.tsx";
import { McpServerCard } from "./ServerCards.tsx";
import { SkillGroups } from "./SkillGroups.tsx";
import {
	Badge,
	Button,
	Checkbox,
	ErrorNotice,
	Field,
	Loading,
	Select,
	TextInput,
	Toast,
	failureText,
	useAsync,
	useToast,
} from "./shared.tsx";

/** 作用域层编辑草稿（只用于 global / workspace 两层）。 */
export interface LayerDraft {
	scope: "global" | "workspace";
	key: string;
	cwd: string;
	/** 空串 = 不绑定、跟随上层。 */
	planId: string;
	/** 空串 = 不指定人设档案、跟随上层（全局层即不追加）。 */
	promptId: string;
	/** 已保存的覆盖项；用于初始化「跟随 / 覆盖」状态。 */
	overrides: Overrides;
}

/** 三块覆盖开关。 */
interface BlockState {
	agents: boolean;
	skills: boolean;
	mcp: boolean;
}

/**
 * 分段切换：跟随上层 / 本层覆盖。
 *
 * 是同一轨道里的两个 segment，而不是两个独立按钮：
 *   - 文字与宽度固定（没有「恢复跟随」这类会变宽的动作文案），切换时不左右跳动；
 *   - 当前态用主色玻璃填充，非当前态是安静的文字，一眼能看出当前处于哪一种；
 *   - 点击当前态是空操作——重复点「本层覆盖」不应把未保存的编辑重置回继承值。
 */
function OverrideSegments(props: {
	t: Translate;
	active: boolean;
	followLabel: string;
	onChange(next: boolean): void;
}): ReactNode {
	const { t, active } = props;
	const options: readonly { override: boolean; label: string; hint: string }[] = [
		{ override: false, label: props.followLabel, hint: t("scope.followHint") },
		{ override: true, label: t("scope.blockOverride"), hint: t("scope.overrideHint") },
	];
	return (
		<div className="dps-seg dps-segCompact" role="group" aria-label={t("scope.overrideGroup")}>
			{options.map((option) => {
				const on = active === option.override;
				return (
					<button
						key={option.override ? "override" : "follow"}
						type="button"
						title={option.hint}
						className={on ? "dps-segBtn dps-segBtnOn" : "dps-segBtn"}
						aria-pressed={on}
						onClick={() => {
							if (!on) props.onChange(option.override);
						}}
					>
						{option.label}
					</button>
				);
			})}
		</div>
	);
}

/** 作用域层编辑面板。 */
export function LayerEditor(props: {
	t: Translate;
	draft: LayerDraft;
	plans: readonly Plan[];
	prompts: readonly PromptProfile[];
	/** 用于影响范围提示：该 cwd 下的会话层。 */
	sessionLayers: readonly ScopeLayer[];
	/** 已知工作区目录（新建时点选）。 */
	knownCwds: readonly string[];
	locked: boolean;
	onPatch(patch: Partial<LayerDraft>): void;
	/** 当前「跟随 / 覆盖」状态对应的覆盖项；每次编辑后上报给父组件。 */
	onOverridesChange(overrides: Overrides): void;
}): ReactNode {
	const { t, draft, plans, prompts, sessionLayers, knownCwds, locked, onPatch, onOverridesChange } = props;
	const workspace = draft.scope === "workspace";
	const cwd = workspace && draft.cwd.trim() !== "" ? draft.cwd.trim() : undefined;

	/** 目录数据：技能、MCP 与指令文件都按该 cwd 解析（全局层用中性视图）。 */
	const data = useAsync(async () => {
		if (workspace && cwd === undefined) {
			return {
				skills: [] as SkillSummary[],
				sources: [] as SkillRootInfo[],
				servers: [] as McpServerInfo[],
				agents: [] as AgentsFileInfo[],
				project: undefined as ProjectMcpDiscovery | undefined,
				skillsError: undefined as string | undefined,
				mcpError: undefined as string | undefined,
				agentsError: undefined as string | undefined,
			};
		}
		const [skillResult, mcpResult, agentResult] = await Promise.all([
			catalog.skills(undefined, cwd),
			catalog.mcp(undefined, cwd),
			catalog.instructionFiles(undefined, cwd),
		]);
		return {
			skills: skillResult.ok ? skillResult.items : [],
			sources: skillResult.ok ? (skillResult.sources ?? []) : [],
			servers: mcpResult.ok ? mcpResult.servers : [],
			project: mcpResult.ok ? mcpResult.project : undefined,
			agents: agentResult.ok ? agentResult.items : [],
			skillsError: skillResult.ok ? undefined : failureText(skillResult, t),
			mcpError: mcpResult.ok ? undefined : failureText(mcpResult, t),
			agentsError: agentResult.ok ? undefined : failureText(agentResult, t),
		};
	}, [t, workspace, cwd]);

	/** 该层（含上层）保存后的合并结果：跟随态的展示与「本层覆盖」初值都来自它。 */
	const merged = useAsync(async () => {
		const key = draft.scope === "global" ? "global" : draft.key.trim();
		if (workspace && key === "" && cwd === undefined) return undefined;
		const result = await previewPrompt({
			scope: draft.scope,
			...(key === "" ? {} : { key }),
			...(cwd === undefined ? {} : { cwd }),
		});
		if (!result.ok) throw new Error(failureText(result, t));
		return result;
	}, [t, draft.scope, draft.key, cwd, workspace]);

	const effective = merged.data?.effective;
	const skillGroups = useMemo(
		() => groupSkills(data.data?.skills ?? [], data.data?.sources ?? [], t),
		[data.data, t],
	);
	const instructionGroups = useMemo(
		() => groupInstructionFiles(data.data?.agents ?? []),
		[data.data?.agents],
	);
	const mcpServers = useMemo(
		() => (data.data?.servers ?? []).filter((server) => server.kind !== "plugin"),
		[data.data?.servers],
	);
	const project = data.data?.project;
	/** 宿主已注册的 server 名：项目 `.mcp.json` 里的同名项运行时会跳过连接。 */
	const registeredNames = useMemo(
		() => new Set(mcpServers.map((server) => server.name)),
		[mcpServers],
	);
	/** 项目 `.mcp.json` 里可勾选的项：不支持的 transport 与同名冲突项不写名单。 */
	const projectSelectable = useMemo(
		() => (project?.items ?? []).filter((item) => item.status !== "unsupported" && !registeredNames.has(item.name)),
		[project, registeredNames],
	);
	const planNames = useMemo(() => {
		const names = new Map<string, string>();
		for (const plan of plans) names.set(plan.id, plan.name);
		return names;
	}, [plans]);

	/** 覆盖开关：以已保存的层字段为准（有该字段=本层覆盖）。 */
	const [block, setBlock] = useState<BlockState>(() => ({
		agents: draft.overrides.agentsMd !== undefined,
		skills: draft.overrides.skills !== undefined,
		mcp: draft.overrides.mcp !== undefined,
	}));
	const [skillMode, setSkillMode] = useState<SelectionMode>("all");
	const [skillChecks, setSkillChecks] = useState<Record<string, boolean>>({});
	const [mcpMode, setMcpMode] = useState<SelectionMode>("all");
	const [serverChecks, setServerChecks] = useState<Record<string, boolean>>({});
	const [toolChecks, setToolChecks] = useState<Record<string, Record<string, boolean>>>({});
	const [agentsEnabled, setAgentsEnabled] = useState<Record<string, boolean>>({});
	const [previewOpen, setPreviewOpen] = useState(false);
	const [instructionPreviewOpen, setInstructionPreviewOpen] = useState(false);
	const [toast] = useToast();
	/** 项目 MCP：工作区层的启动与默认连接，保存在本层 overrides.projectMcp 里。 */
	const [projectStarted, setProjectStarted] = useState<Record<string, boolean>>({});
	const [projectConnected, setProjectConnected] = useState<Record<string, boolean>>({});
	const [projectNeedsRestart, setProjectNeedsRestart] = useState(false);
	const savedProject = draft.overrides.projectMcp;
	const savedProjectRef = useRef(savedProject);
	savedProjectRef.current = savedProject;
	const projectKey = project?.file === undefined ? "" : `${project.file}\u0000${project.fileHash ?? ""}`;
	const initializedProjectRef = useRef("");

	/** 只在项目文件变化时从已保存状态初始化一次，避免父组件回传草稿时覆盖用户编辑。 */
	useEffect(() => {
		if (projectKey === "" || initializedProjectRef.current === projectKey) return;
		initializedProjectRef.current = projectKey;
		const state = savedProjectRef.current;
		const fresh = state !== undefined && state.root === project?.root && state.fileHash === project?.fileHash;
		setProjectNeedsRestart(state !== undefined && !fresh);
		const started: Record<string, boolean> = {};
		const connected: Record<string, boolean> = {};
		for (const item of project?.items ?? []) {
			const on = fresh && state !== undefined && state.started.includes(item.name);
			started[item.name] = on;
			connected[item.name] = on && state !== undefined && state.connected.includes(item.name);
		}
		setProjectStarted(started);
		setProjectConnected(connected);
	}, [projectKey, project?.fileHash, project?.items, project?.root]);

	/**
	 * 把某一块的编辑态同步为当前合并结果。
	 *
	 * 用于两个时机：目录/合并结果首次到达，以及用户从「跟随」切到「本层覆盖」——
	 * 后者保证编辑起点就是用户刚才看到的只读内容，不会出现「一切换值就变」。
	 */
	const syncBlock = useCallback((key: keyof BlockState): void => {
		if (key === "skills") {
			const table: Record<string, boolean> = {};
			for (const skill of data.data?.skills ?? []) {
				table[skill.name] = effective === undefined ? true : isSkillOn(effective.skills, skill.name);
			}
			setSkillChecks(table);
			setSkillMode(effective?.skills.mode ?? "all");
			return;
		}
		if (key === "mcp") {
			const servers = (data.data?.servers ?? []).filter((server) => server.kind !== "plugin");
			const serverTable: Record<string, boolean> = {};
			const toolTable: Record<string, Record<string, boolean>> = {};
			for (const server of servers) {
				serverTable[server.name] = effective === undefined ? true : isServerOn(effective.mcp, server.name);
				const tools: Record<string, boolean> = {};
				for (const tool of server.tools) {
					tools[tool.name] = effective === undefined ? true : isToolOn(effective.mcp, server.name, tool.name);
				}
				toolTable[server.name] = tools;
			}
			setServerChecks(serverTable);
			setToolChecks(toolTable);
			setMcpMode(effective?.mcp.mode ?? "all");
			return;
		}
		const table: Record<string, boolean> = {};
		for (const file of data.data?.agents ?? []) {
			table[file.displayPath] = !(effective?.agentsMd.disabled.includes(file.displayPath) ?? false);
		}
		setAgentsEnabled(table);
	}, [data.data, effective]);

	// 目录或合并结果更新后重建编辑态；用户编辑期间两者不变，不会被覆盖。
	useEffect(() => {
		syncBlock("agents");
		syncBlock("skills");
		syncBlock("mcp");
	}, [syncBlock]);

	/** 工作区层的「未冻结会话将受影响」提示（只是提示，不是写入校验）。 */
	const affected = useMemo(() => {
		const path = normalizePath(draft.cwd);
		if (!workspace || path === "") return { open: 0, frozen: 0 };
		const rows = sessionLayers.filter((layer) => layer.scope === "session" && normalizePath(layer.cwd) === path);
		return {
			open: rows.filter((layer) => layer.frozenAt === undefined).length,
			frozen: rows.filter((layer) => layer.frozenAt !== undefined).length,
		};
	}, [sessionLayers, draft.cwd, workspace]);

	/** 当前勾选/覆盖状态对应的保存结果。 */
	// 已保存覆盖项走 ref：buildOverrides 的产出会上报给父组件回写草稿，
	// 若把 draft.overrides 放进依赖，回写会让本回调重建、useMemo 重算出新对象，
	// 再触发上报，形成「上报→回写→再上报」的无限渲染循环（预览弹窗因此永远加载中）。
	const savedOverridesRef = useRef(draft.overrides);
	savedOverridesRef.current = draft.overrides;
	const buildOverrides = useCallback((): Overrides => {
		// 目录/项目数据还没到：此时各块编辑态都是空的，按它重建会得到「全部清空」的覆盖，
		// 上报给父组件就把草稿里已保存的配置抹掉了。原样带回，等数据到达后再算。
		if (workspace && data.data === undefined) return savedOverridesRef.current;
		const next: Overrides = {};
		const skills = data.data?.skills ?? [];
		if (block.skills) {
			next.skills = skillMode === "all"
				? {
					mode: "all",
					enabled: [],
					disabled: skills.filter((skill) => skillChecks[skill.name] !== true).map((skill) => skill.name),
				}
				: {
					mode: "only",
					enabled: skills.filter((skill) => skillChecks[skill.name] === true).map((skill) => skill.name),
					disabled: [],
				};
		}
		if (block.mcp) {
			const disabledTools: Record<string, string[]> = {};
			for (const server of mcpServers) {
				const off = server.tools
					.filter((tool) => serverChecks[server.name] === false || toolChecks[server.name]?.[tool.name] === false)
					.map((tool) => tool.name);
				if (off.length > 0) disabledTools[server.name] = off;
			}
			const names = mcpServers.map((server) => server.name);
			next.mcp = mcpMode === "all"
				? {
					mode: "all",
					servers: [],
					disabled: names.filter((name) => serverChecks[name] === false),
					disabledTools,
				}
				: {
					mode: "only",
					servers: names.filter((name) => serverChecks[name] !== false),
					disabled: [],
					disabledTools,
				};
		}
		// 项目编辑态只在 `project` 首次到达时初始化（见上面的 effect）；初始化完成前
		// `projectStarted` 还是空表，按它生成会把已保存的启动名单写成空。
		const projectReady = projectKey !== "" && initializedProjectRef.current === projectKey;
		if (workspace && projectReady && project?.root !== undefined && project.fileHash !== undefined) {
			const started = projectSelectable.filter((item) => projectStarted[item.name] === true).map((item) => item.name);
			next.projectMcp = {
				root: project.root,
				fileHash: project.fileHash,
				started,
				connected: started.filter((name) => projectConnected[name] === true),
			};
		}
		else if (workspace && savedOverridesRef.current.projectMcp !== undefined) {
			next.projectMcp = savedOverridesRef.current.projectMcp;
		}
		if (block.agents) {
			next.agentsMd = {
				// 全局来源排除优先于层覆盖：不把被排除来源的路径写进本层。
				disabled: disabledInstructionPaths(data.data?.agents ?? [], agentsEnabled),
			};
		}
		return next;
	}, [block, data.data, skillMode, skillChecks, mcpMode, serverChecks, toolChecks, agentsEnabled, mcpServers, projectSelectable, workspace, project, projectKey, projectStarted, projectConnected]);

	// 覆盖项对象按编辑态缓存：预览弹窗与上报都复用它，避免每次父渲染都触发重新请求。
	const draftOverrides = useMemo(() => buildOverrides(), [buildOverrides]);
	// 用 ref 保存最新回调：父组件重渲染换引用时不触发 effect，只在编辑态变化时上报。
	const reportRef = useRef(onOverridesChange);
	reportRef.current = onOverridesChange;
	useEffect(() => {
		// 目录数据未到：编辑态还是空的，上报等于把已保存配置清掉。
		if (workspace && data.data === undefined) return;
		reportRef.current(draftOverrides);
	}, [draftOverrides, data.data, workspace]);

	/** 切换一块的「跟随 / 覆盖」；切到覆盖前先用当前生效值填充编辑态。 */
	const changeOverride = (key: keyof BlockState, next: boolean): void => {
		if (next) syncBlock(key);
		setBlock((current) => ({ ...current, [key]: next }));
	};

	/** 当前显示值：覆盖态读本地编辑态，跟随态直接读合并结果（只读展示）。 */
	/** 当前展示的模式：覆盖态看本层选择，跟随态看合并结果。 */
	const shownSkillMode: SelectionMode = block.skills ? skillMode : (effective?.skills.mode ?? "all");
	const shownMcpMode: SelectionMode = block.mcp ? mcpMode : (effective?.mcp.mode ?? "all");
	const skillOn = (name: string): boolean => (block.skills
		? skillChecks[name] === true
		: (effective === undefined ? true : isSkillOn(effective.skills, name)));
	const serverOn = (name: string): boolean => (block.mcp
		? serverChecks[name] !== false
		: (effective === undefined ? true : isServerOn(effective.mcp, name)));
	const toolOn = (server: string, tool: string): boolean => (block.mcp
		? serverChecks[server] !== false && toolChecks[server]?.[tool] !== false
		: (effective === undefined ? true : isToolOn(effective.mcp, server, tool)));
	/** 来源被全局排除的文件：本层勾选无效，也不写进覆盖。 */
	const sourceExcludedPaths = useMemo(
		() => new Set((data.data?.agents ?? []).filter((file) => file.sourceExcluded === true).map((file) => file.displayPath)),
		[data.data?.agents],
	);
	const agentOn = (displayPath: string): boolean => (block.agents
		? !sourceExcludedPaths.has(displayPath) && agentsEnabled[displayPath] !== false
		: !sourceExcludedPaths.has(displayPath) && !(effective?.agentsMd.disabled.includes(displayPath) ?? false));

	/** 跟随时说明内容来自哪里（能力方案 / 工作区层 / 全局层 / 默认）。 */
	// 跟随态说明「块跟随的到底是谁」：能力方案优先；工作区层再退到全局层；
	// 全局层自身没有上层，不显示自指的「全局层」。
	const inheritSource = effective === undefined
		? t("empty")
		: effective.sources.planId !== null
			? t("scope.sourcePlan", { plan: planNames.get(effective.sources.planId) ?? effective.sources.planId })
			: workspace && effective.sources.globalLayer ? t("scope.sourceGlobal")
				: t("scope.sourceDefault");
	const followLabel = workspace ? t("scope.blockFollow") : t("scope.blockFollowGlobal");

	/** 应用 cwd：工作区层换目录后由 Host 重新推导 key。 */
	const applyCwd = (value: string): void => onPatch({ cwd: value, ...(workspace ? { key: "" } : {}) });

	/** 一块的公共头部：标题 + 固定分段控件，紧挨着。 */
	const blockHead = (label: string, key: keyof BlockState): ReactNode => (
		<>
			<div className="dps-blockHead">
				<h4 className="dps-subTitle">{label}</h4>
				<OverrideSegments
					t={t}
					active={block[key]}
					followLabel={followLabel}
					onChange={(next) => changeOverride(key, next)}
				/>
			</div>
			<div className="dps-hint">
				{block[key] ? t("scope.overrideHint") : `${t("scope.followHint")} ${t("scope.followCurrent", { source: inheritSource })}`}
			</div>
		</>
	);

	return (
		<div className="dps-stack">
			<Field label={t("scope.plan")}>
				<Select value={draft.planId} onChange={(planId) => onPatch({ planId })}>
					<option value="">{workspace ? t("scope.planFollow") : t("scope.planNone")}</option>
					{plans.map((plan) => (
						<option key={plan.id} value={plan.id}>{plan.name}</option>
					))}
				</Select>
			</Field>
			<Field
				label={t("scope.prompt")}
				hint={workspace ? t("scope.promptHint") : t("scope.promptGlobalHint")}
			>
				<Select value={draft.promptId} onChange={(promptId) => onPatch({ promptId })}>
					<option value="">{workspace ? t("scope.promptFollow") : t("scope.promptNone")}</option>
					{prompts.map((prompt) => (
						<option key={prompt.id} value={prompt.id}>{prompt.name}</option>
					))}
				</Select>
			</Field>

			{workspace ? (
				<>
					<Field label={t("scope.knownCwd")}>
						<div className="dps-rowWrap">
							{knownCwds.length === 0 ? <span className="dps-muted">{t("empty")}</span> : null}
							{knownCwds.map((value) => (
								<Button key={value} size="small" onClick={() => applyCwd(value)}>{value}</Button>
							))}
						</div>
					</Field>
					<Field label="cwd" hint={t("scope.workspaceKeyHint")}>
						<TextInput
							value={draft.cwd}
							onChange={applyCwd}
							placeholder="/path/to/workspace"
						/>
					</Field>
					{cwd === undefined ? (
						<div className="dps-hint">{t("scope.cwdRequired")}</div>
					) : (
						<div className="dps-hint">
							{t("scope.affected", { open: affected.open, frozen: affected.frozen })}
						</div>
					)}
				</>
			) : null}

			{data.loading || merged.loading ? <Loading t={t} /> : null}
			{data.error === undefined ? null : <ErrorNotice message={data.error} />}
			{merged.error === undefined ? null : <ErrorNotice message={merged.error} />}

			{/* 指令：跟随态也展示完整清单（只读），用户能看到继承后的具体文件。 */}
			<section className="dps-subsection">
				{blockHead(t("scope.sectionAgents"), "agents")}
				{instructionGroups.length === 0 ? <div className="dps-muted">{t("empty")}</div> : (
					<div className="dps-skillGroups">
						{instructionGroups.map((group) => {
							// 来源被全局排除的文件不参与本层的组统计与整组勾选。
							const selectable = selectableInstructionFiles(group.files);
							const enabledCount = selectable.filter((file) => agentOn(file.displayPath)).length;
							return (
								<div key={group.key} className="dps-skillGroup">
									<div className="dps-skillGroupHead">
										<Checkbox
											checked={selectable.length > 0 && enabledCount === selectable.length}
											indeterminate={enabledCount > 0 && enabledCount < selectable.length}
											disabled={!block.agents || selectable.length === 0}
											label={(
												<span className="dps-skillGroupTitle">
													{group.step === undefined ? null : <Badge tone="brand">{t("agents.step", { step: group.step })}</Badge>}
													<span className="dps-mono">{group.source ?? t("agents.groupUnknown")}</span>
												</span>
											)}
											onChange={(checked) => setAgentsEnabled((current) => toggleInstructionGroup(
												current,
												{ ...group, files: selectable },
												checked,
											))}
										/>
									</div>
									<div className="dps-skillGroupBody">
										{group.files.map((file) => {
											const sourceExcluded = file.sourceExcluded === true;
											return (
												<div key={file.displayPath} className="dps-rowWrap">
													<Checkbox
														checked={sourceExcluded ? false : agentOn(file.displayPath)}
														disabled={!block.agents || sourceExcluded}
														label={<span className="dps-mono">{file.displayPath}</span>}
														onChange={(checked) => setAgentsEnabled((current) => toggleLinkedInstruction(current, data.data?.agents ?? [], file.displayPath, checked))}
													/>
													{file.mergeLeader === undefined ? null : (
														<span className="dps-faint">{t("session.agentsMdMerged", { count: (file.mergedWith?.length ?? 0) + 1 })}</span>
													)}
													{sourceExcluded ? <Badge tone="warn">{t("agents.excludedBadge")}</Badge> : null}
												</div>
											);
										})}
									</div>
								</div>
							);
						})}
					</div>
				)}
			</section>

			{/* 技能 */}
			<section className="dps-subsection">
				{blockHead(t("scope.sectionSkills"), "skills")}
				<Field label={t("scope.skillMode")}>
					<Select
						value={shownSkillMode}
						disabled={!block.skills}
						onChange={(mode) => setSkillMode(mode === "only" ? "only" : "all")}
					>
						<option value="all">{t("scope.modeAll")}</option>
						<option value="only">{t("scope.modeOnly")}</option>
					</Select>
				</Field>
				<SkillGroups
					t={t}
					groups={skillGroups}
					checkedOf={skillOn}
					onToggle={(name, checked) => setSkillChecks((current) => ({ ...current, [name]: checked }))}
					onToggleGroup={(group, checked) => {
						const next = { ...skillChecks };
						for (const skill of group.skills) next[skill.name] = checked;
						setSkillChecks(next);
					}}
					disabled={!block.skills}
					excludeMode={shownSkillMode === "all"}
					showHints
					empty={<div className="dps-muted">{t("empty")}</div>}
				/>
			</section>

			{/* MCP */}
			<section className="dps-subsection">
				{blockHead(t("scope.sectionMcp"), "mcp")}
				<Field label={t("scope.mcpMode")}>
					<Select
						value={shownMcpMode}
						disabled={!block.mcp}
						onChange={(mode) => setMcpMode(mode === "only" ? "only" : "all")}
					>
						<option value="all">{t("scope.modeAll")}</option>
						<option value="only">{t("scope.modeOnly")}</option>
					</Select>
				</Field>
				{mcpServers.length === 0 ? <div className="dps-muted">{t("plan.mcpEmpty")}</div> : null}
				<div className="dps-stack">
					{mcpServers.map((server) => (
						<McpServerCard
							key={server.name}
							t={t}
							server={server}
							checked={serverOn(server.name)}
							excludeMode={shownMcpMode === "all"}
							checkedTool={(tool) => toolOn(server.name, tool.name)}
							disabled={!block.mcp}
							onToggle={(checked) => setServerChecks((current) => ({ ...current, [server.name]: checked }))}
							onToggleTool={(tool, checked) => setToolChecks((current) => ({
								...current,
								[server.name]: { ...current[server.name], [tool.name]: checked },
							}))}
						/>
					))}
				</div>
				{/* 项目 `.mcp.json`：工作区层只配「启动」和「继承会话默认连接」，真实连接在会话面板。 */}
				{workspace && project !== undefined ? (
					<Field label={t("scope.projectMcp")}>
						<div className="dps-hint">{t("scope.projectMcpHint")}</div>
						{projectNeedsRestart ? <div className="dps-hint dps-warnText">{t("scope.projectMcpStale")}</div> : null}
						{project.file === undefined ? (
							<div className="dps-muted">{t("scope.projectMcpEmpty")}</div>
						) : (
							<div className="dps-stack">
								<div className="dps-mono dps-faint" title={project.file}>{project.file}</div>
								{project.items.length === 0 ? <div className="dps-muted">{t("scope.projectMcpEmpty")}</div> : null}
								{project.items.map((item) => {
									const registered = registeredNames.has(item.name);
									const selectable = !registered && item.status !== "unsupported";
									const started = projectStarted[item.name] === true;
									const configStatus = registered
										? { tone: "warn" as const, label: t("session.projectMcpStatus.conflict") }
										: item.status === "unsupported"
											? { tone: "warn" as const, label: t("session.projectMcpStatus.unsupported") }
											: undefined;
									return (
										<div key={item.name} className="dps-rowWrap">
											{selectable ? (
												<>
													<Checkbox
														checked={started}
														disabled={locked}
														title={t("scope.projectMcpStartHint")}
														label={(
															<span>
																<span className="dps-faint">{t("scope.projectMcpStart")}</span>{" "}
																<span className="dps-mono">{item.name}</span>
															</span>
														)}
														onChange={(checked) => {
															setProjectStarted((current) => ({ ...current, [item.name]: checked }));
															if (checked) setProjectNeedsRestart(false);
															if (!checked) {
																setProjectConnected((current) => ({ ...current, [item.name]: false }));
															}
														}}
													/>
													<Checkbox
														checked={started && projectConnected[item.name] === true}
														disabled={locked || !started}
														title={t("scope.projectMcpConnectHint")}
														label={t("scope.projectMcpConnect")}
														onChange={(checked) => setProjectConnected((current) => ({ ...current, [item.name]: checked }))}
													/>
												</>
											) : (
												<span className="dps-mono">{item.name}</span>
											)}
											<Badge>{item.transport}</Badge>
											<span className="dps-faint" title={item.target}>{item.target}</span>
											{configStatus === undefined ? null : (
												<Badge tone={configStatus.tone} title={t("scope.projectMcpConnectionHint")}>{configStatus.label}</Badge>
											)}
											{registered ? <span className="dps-faint">{t("scope.projectMcpConflictHint")}</span> : null}
											{item.status === "unsupported" ? <span className="dps-faint">{t("scope.projectMcpUnsupportedHint")}</span> : null}
										</div>
									);
								})}
							</div>
						)}
						{project.enabled ? null : <div className="dps-hint">{t("scope.projectMcpDisabled")}</div>}
					</Field>
				) : null}
			</section>

			<div className="dps-rowWrap">
				<Button
					onClick={() => setPreviewOpen(true)}
					disabled={workspace && cwd === undefined}
				>
					{t("session.preview")}
				</Button>
				<Button
					onClick={() => setInstructionPreviewOpen(true)}
					disabled={workspace && cwd === undefined}
				>
					{t("session.instructionPreview")}
				</Button>
				{workspace && cwd === undefined ? <span className="dps-faint">{t("scope.cwdRequired")}</span> : null}
			</div>

			<InstructionPreview
				t={t}
				open={instructionPreviewOpen}
				onClose={() => setInstructionPreviewOpen(false)}
				{...(workspace && cwd !== undefined ? { cwd } : {})}
				disabled={block.agents
					? disabledInstructionPaths(data.data?.agents ?? [], agentsEnabled)
					: (effective?.agentsMd.disabled ?? [])}
			/>

			<Preview
				t={t}
				open={previewOpen}
				onClose={() => setPreviewOpen(false)}
				subject={workspace ? draft.cwd : t("scope.global")}
				scope={draft.scope}
				{...(draft.scope === "global" ? { layerKey: "global" } : { layerKey: draft.key.trim() })}
				{...(cwd === undefined ? {} : { cwd })}
				draftPromptId={draft.promptId === "" ? null : draft.promptId}
				overrides={draftOverrides as unknown as Record<string, unknown>}
			/>
			<Toast message={toast} />
		</div>
	);
}
