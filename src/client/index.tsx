/**
 * dsh-prompt-scope — Client 入口。
 *
 * 注册五处 UI：
 *   1. `sidebar.panellist`（id `dsh-prompt-scope`）：主界面左侧栏入口，order 50 排在 MCP连接器之后；
 *   2. `main`（key `dsh-prompt-scope`）：点击左侧栏入口后在主内容区展示完整管理界面
 *      （概览 + 提示词库 / 能力方案 / 作用域 / 指令来源 / 技能来源 / MCP / 回收站 页签）；
 *   3. `plugins.bundle.config`（key `dsh-prompt-scope`）：插件卡片列表摘要；卡片页只提示从左侧栏进入；
 *   4. `conversation.input.left`（id `dsh-prompt-scope`）：输入框工具条按钮，打开会话抽屉；
 *   5. `shell.overlay`（id `dsh-prompt-scope`）：会话抽屉本体（挂在 frame-wide floating layer，
 *      不受 composer 祖先 containing block 影响）。当前会话的能力方案、提示词、技能、MCP、预览与恢复默认。
 *
 * 所有数据经 Host 的 `POST /api/prompt-scope` 获取，Client 不读文件系统。
 * 副作用（locale、样式注入、槽位注册）全部发生在 `apply()` 内并由 `ctx.effect` 回收；
 * 模块体只有类型与函数声明，符合 lazy-CJS 的加载时机约束。
 *
 * @module dsh-prompt-scope/client
 */
import { useState } from "react";
import type { ReactNode } from "react";
import { CONVERSATION_ORDER, ID, NS, SIDEBAR_ORDER } from "./consts.ts";
import { en, zh } from "./locale.ts";
import { injectStyles } from "./styles.ts";
import { overview } from "./api.ts";
import { modeLabelKey } from "./modes.ts";
import type { OverviewInfo, PluginContext, SessionsService, SlotProps, WorkspacesService } from "./types.ts";
import { PlanEditor } from "./components/PlanEditor.tsx";
import { PromptLibrary } from "./components/PromptLibrary.tsx";
import { ScopeManager } from "./components/ScopeManager.tsx";
import { AgentsSources } from "./components/AgentsSources.tsx";
import { McpSources } from "./components/McpSources.tsx";
import { SkillSources } from "./components/SkillSources.tsx";
import { TrashView } from "./components/TrashView.tsx";
import { SessionOverlay, SessionTrigger } from "./components/SessionPanel.tsx";
import { Button, ErrorNotice, failureText, useAsync } from "./components/shared.tsx";

/** 服务依赖：槽位、locale、会话列表、工作区列表与导航。 */
const inject = ["slots", "locale", "sessions", "workspaces", "uiWorkspace"];

/** 管理界面页签。 */
type ManagementTab = "prompts" | "plans" | "scopes" | "agents" | "sources" | "mcp" | "trash";

/** 页签清单（顺序即展示顺序）；「指令来源」是往提示词里注入的指令文件，排在「技能来源」之前。 */
const TABS: readonly { id: ManagementTab; labelKey: string; introKey: string }[] = [
	{ id: "prompts", labelKey: "tab.prompts", introKey: "tab.intro.prompts" },
	{ id: "plans", labelKey: "tab.plans", introKey: "tab.intro.plans" },
	{ id: "scopes", labelKey: "tab.scopes", introKey: "tab.intro.scopes" },
	{ id: "agents", labelKey: "tab.agents", introKey: "agents.hint" },
	{ id: "sources", labelKey: "tab.sources", introKey: "sources.hint" },
	{ id: "mcp", labelKey: "tab.mcp", introKey: "mcp.hint" },
	{ id: "trash", labelKey: "tab.trash", introKey: "tab.intro.trash" },
];

/** 列表里的一句话简介。 */
function Summary(props: SlotProps): string {
	return props.t("description");
}

/** 左侧栏入口图标：宿主负责按钮、标签与选中态，这里只提供行内图标。 */
function PanelIcon(props: SlotProps): ReactNode {
	const size = props.size ?? 16;
	return (
		<svg
			width={size}
			height={size}
			viewBox="0 0 16 16"
			fill="none"
			aria-hidden="true"
			style={{ opacity: props.active === true ? 1 : 0.85 }}
		>
			<path d="M2.5 4h11M2.5 8h11M2.5 12h11" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
			<circle cx="6" cy="4" r="1.6" stroke="currentColor" strokeWidth="1.2" />
			<circle cx="11" cy="8" r="1.6" stroke="currentColor" strokeWidth="1.2" />
			<circle cx="7.5" cy="12" r="1.6" stroke="currentColor" strokeWidth="1.2" />
		</svg>
	);
}

/** 概览条：数据目录、提示词模式、只读状态与规模（来自 `overview`）。 */
function OverviewBar(props: {
	t: SlotProps["t"];
	data: OverviewInfo;
	onRefresh?: () => void;
	busy?: boolean;
	onOpenScopes?: () => void;
}): ReactNode {
	const { t, data } = props;
	// 只在对账成功时展示：`unknown` 表示这次读不到会话清单，不能用它提示数量。
	const orphanCount = data.reconcile === "ok" ? (data.orphaned?.length ?? 0) : 0;
	return (
		<div className="dps-overview">
			<div className="dps-overviewStats">
				<span className={data.locked === true ? "dps-badge dps-badgeOff" : "dps-badge dps-badgeOn"}>
					<span className="dps-dot" aria-hidden="true" />
					{data.locked === true ? t("settings.locked") : t("settings.writable")}
				</span>
				<span className="dps-muted" title={t("settings.layersHint")}>{t("card.layers", { count: data.layers.length })}</span>
				{data.bound === undefined ? null : (
					<span className="dps-muted" title={t("settings.boundHint")}>
						{t("settings.bound", { count: data.bound })}
					</span>
				)}
				{orphanCount === 0 ? null : (
					<Button
						size="small"
						variant="danger"
						title={t("overview.orphanHint")}
						onClick={props.onOpenScopes}
					>
						{t("overview.orphan", { count: orphanCount })}
					</Button>
				)}
				{props.onRefresh === undefined ? null : (
					<Button size="small" disabled={props.busy === true} onClick={props.onRefresh}>
						{t("refresh")}
					</Button>
				)}
			</div>
			<div className="dps-overviewMeta">
				<span className="dps-statusItem">
					{t("settings.dataDir")}:
					<span className="dps-statusValue">{data.dataDir ?? t("unknown")}</span>
				</span>
				<span className="dps-statusItem">
					{t("prompt.mode")}:
					<span>{t(modeLabelKey(data.promptMode))}</span>
				</span>
			</div>
		</div>
	);
}

/** 完整管理界面：概览 + 七页签（主侧栏入口对应的 main 面板）。 */
function ManagementView(props: {
	t: SlotProps["t"];
	sessions?: SessionsService;
	workspaces?: WorkspacesService;
	openSession?: (sessionId: string) => void;
	openWorkspace?: (workspaceId: string) => Promise<void>;
}): ReactNode {
	const { t, sessions, workspaces, openSession, openWorkspace } = props;
	const [tab, setTab] = useState<ManagementTab>("prompts");
	const [revision, setRevision] = useState(0);
	const overviewState = useAsync(async (): Promise<OverviewInfo> => {
		const result = await overview();
		if (!result.ok) throw new Error(failureText(result, t));
		return result;
	}, [t, revision]);
	const activeTab = TABS.find((entry) => entry.id === tab) ?? TABS[0];

	return (
		<div className="dps-root dps-settings dps-management">
			{overviewState.loading ? null : overviewState.error === undefined ? (
				overviewState.data === undefined ? null : (
					<OverviewBar
						t={t}
						data={overviewState.data}
						busy={overviewState.loading}
						onRefresh={() => setRevision((value) => value + 1)}
						onOpenScopes={() => setTab("scopes")}
					/>
				)
			) : (
				<ErrorNotice message={overviewState.error} />
			)}

			<div className="dps-tabs" role="tablist">
				{TABS.map((entry) => (
					<button
						key={entry.id}
						type="button"
						role="tab"
						aria-selected={tab === entry.id}
						className={tab === entry.id ? "dps-tab dps-tabActive" : "dps-tab"}
						onClick={() => setTab(entry.id)}
					>
						{t(entry.labelKey)}
					</button>
				))}
			</div>

			<div className="dps-notice dps-tabIntro" role="note">{t(activeTab.introKey)}</div>

			{tab === "prompts" ? <PromptLibrary t={t} /> : null}
			{tab === "plans" ? <PlanEditor t={t} /> : null}
			{tab === "scopes" ? (
				<ScopeManager
					t={t}
					sessions={sessions}
					workspaces={workspaces}
					openSession={openSession}
					openWorkspace={openWorkspace}
				/>
			) : null}
			{tab === "agents" ? <AgentsSources t={t} /> : null}
			{tab === "sources" ? <SkillSources t={t} /> : null}
			{tab === "mcp" ? <McpSources t={t} /> : null}
			{tab === "trash" ? <TrashView t={t} /> : null}
		</div>
	);
}

/** 插件卡片页：只保留列表摘要，设置入口统一在左侧栏。 */
function CardPage(props: SlotProps): ReactNode {
	return (
		<div className="dps-root dps-settings">
			<p className="dps-empty">{props.t("settings.sidebarHint")}</p>
		</div>
	);
}

/** 注册槽位（locale 绑定 + 五处槽位）。 */
function registerSlots(ctx: PluginContext): void {
	const t = ctx.locale.bind(NS);
	const sessions = ctx.sessions;
	const workspaces = ctx.workspaces;
	const navigation = ctx.uiWorkspace;
	const openSession = navigation === undefined ? undefined : (sessionId: string) => navigation.openSession(sessionId);
	const openWorkspace = navigation === undefined ? undefined : (workspaceId: string) => navigation.openWorkspace(workspaceId);
	ctx.effect(() => ctx.slots.inject("sidebar.panellist", () => ctx.slots.register(
		{ name: "sidebar.panellist", id: ID, order: SIDEBAR_ORDER, locale: NS, label: () => t("title") },
		PanelIcon,
	)), `${ID}: sidebar.panellist`);
	ctx.effect(() => ctx.slots.inject("main", () => ctx.slots.register(
		{ name: "main", key: ID, locale: NS },
		(props) => (
			<ManagementView
				t={props.t}
				sessions={sessions}
				workspaces={workspaces}
				openSession={openSession}
				openWorkspace={openWorkspace}
			/>
		),
	)), `${ID}: main`);
	ctx.effect(() => ctx.slots.inject("plugins.bundle.config", () => ctx.slots.register(
		{ name: "plugins.bundle.config", key: ID, locale: NS },
		(props) => (props.view === "summary" ? Summary(props) : <CardPage {...props} />),
	)), `${ID}: plugins.bundle.config`);
	ctx.effect(() => ctx.slots.inject("conversation.input.left", () => ctx.slots.register(
		{ name: "conversation.input.left", id: ID, order: CONVERSATION_ORDER, locale: NS },
		SessionTrigger,
	)), `${ID}: conversation.input.left`);
	ctx.effect(() => ctx.slots.inject("shell.overlay", () => ctx.slots.register(
		{ name: "shell.overlay", id: ID, order: CONVERSATION_ORDER, locale: NS },
		SessionOverlay,
	)), `${ID}: shell.overlay`);
}

/** 插件入口：注册文案、样式与全部槽位。 */
function apply(ctx: PluginContext): void {
	ctx.effect(() => ctx.locale.register(NS, { zh, en }), `${ID}: dictionaries`);
	ctx.effect(() => injectStyles(), `${ID}: styles`);
	registerSlots(ctx);
}

export { ID, apply, inject };
