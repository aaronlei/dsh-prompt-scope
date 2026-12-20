/**
 * dsh-prompt-scope — Client 入口。
 *
 * 注册五处 UI：
 *   1. `sidebar.panellist`（id `dsh-prompt-scope`）：主界面左侧栏入口，order 50 排在 MCP连接器之后；
 *   2. `main`（key `dsh-prompt-scope`）：点击左侧栏入口后在主内容区展示完整管理界面
 *      （内容 / 分发 / 维护分组下的人设档案、能力方案、作用域、指令来源、技能来源、MCP、回收站）；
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
import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from "react";
import { CONVERSATION_ORDER, ID, NS, SIDEBAR_ORDER } from "./consts.ts";
import { en, zh } from "./locale.ts";
import { injectStyles } from "./styles.ts";
import { overview } from "./api.ts";
import type { OverviewInfo, PluginContext, SessionsService, SlotProps, WorkspacesService } from "./types.ts";
import { PlanEditor } from "./components/PlanEditor.tsx";
import { PromptLibrary } from "./components/PromptLibrary.tsx";
import { ScopeManager } from "./components/ScopeManager.tsx";
import { AgentsSources } from "./components/AgentsSources.tsx";
import { McpSources } from "./components/McpSources.tsx";
import { PluginTools } from "./components/PluginTools.tsx";
import { SkillSources } from "./components/SkillSources.tsx";
import { SkillsMarket } from "./components/SkillsMarket.tsx";
import { TrashView } from "./components/TrashView.tsx";
import { SessionOverlay, SessionTrigger } from "./components/SessionPanel.tsx";
import {
	Badge,
	Button,
	ErrorNotice,
	Icon,
	IconButton,
	Toast,
	copyText,
	failureText,
	useAsync,
	useToast,
} from "./components/shared.tsx";
import type { IconName } from "./components/shared.tsx";

/** 服务依赖：槽位、locale、会话列表、工作区列表与导航。 */
const inject = ["slots", "locale", "sessions", "workspaces", "uiWorkspace"];

/** 管理界面页签。 */
type ManagementTab = "prompts" | "plans" | "scopes" | "agents" | "sources" | "market" | "mcp" | "tools" | "trash";

/** 单个页签的展示信息。 */
interface TabEntry {
	id: ManagementTab;
	labelKey: string;
	introKey: string;
	icon: IconName;
}

/**
 * 侧栏导航分组：内容（可复用的提示词与能力方案）、分发（作用域与各类来源）、
 * 维护（回收站）。分组让 7 个页签从一条平铺的横条变成有语义的三段。
 */
const NAV_GROUPS: readonly { labelKey: string; tabs: readonly TabEntry[] }[] = [
	{
		labelKey: "nav.group.content",
		tabs: [
			{ id: "prompts", labelKey: "tab.prompts", introKey: "tab.intro.prompts", icon: "prompt" },
			{ id: "plans", labelKey: "tab.plans", introKey: "tab.intro.plans", icon: "plan" },
		],
	},
	{
		labelKey: "nav.group.distribute",
		tabs: [
			{ id: "scopes", labelKey: "tab.scopes", introKey: "tab.intro.scopes", icon: "scope" },
			{ id: "agents", labelKey: "tab.agents", introKey: "agents.hint", icon: "instruction" },
			{ id: "sources", labelKey: "tab.sources", introKey: "sources.hint", icon: "skill" },
			{ id: "market", labelKey: "tab.market", introKey: "market.hint", icon: "skill" },
			{ id: "mcp", labelKey: "tab.mcp", introKey: "mcp.hint", icon: "mcp" },
			{ id: "tools", labelKey: "tab.tools", introKey: "pluginTools.intro", icon: "sparkle" },
		],
	},
	{
		labelKey: "nav.group.maintain",
		tabs: [
			{ id: "trash", labelKey: "tab.trash", introKey: "tab.intro.trash", icon: "archive" },
		],
	},
];

/** 扁平化后的页签清单：查找当前页与键盘导航都用它。 */
const TABS: readonly TabEntry[] = NAV_GROUPS.flatMap((group) => group.tabs);

/** 侧栏只展示路径末两段，完整路径放在 title 与复制按钮里。 */
function shortenDir(path: string): string {
	const parts = path.split(/[\\/]/).filter((part) => part !== "");
	if (parts.length <= 2) return path;
	return `…/${parts.slice(-2).join("/")}`;
}

/**
 * 插件 artwork：与包根 `icon.svg` 完全同几何，DSH 插件列表、插件详情页和本管理页
 * 品牌区展示同一个图形。管理页此前用的星形与「技能来源」页签图标重复。
 *
 * 几何改动必须同步 `icon.svg`；两处都不是主题色图标，固定色板在深浅主题下均可读。
 * 语义：三条滑杆 = 会话级可调的三类输入（系统提示词 / 技能 / MCP），滑块位置 = 该会话的
 * 开关与取舍，青色滑块 = 本会话单独指定的那一项。
 */
function PluginMark(props: { size?: number }): ReactNode {
	const size = props.size ?? 32;
	return (
		<svg width={size} height={size} viewBox="0 0 36 36" fill="none" aria-hidden="true">
			<defs>
				<linearGradient id="dps-plugin-mark" x1="8" y1="8" x2="28" y2="28" gradientUnits="userSpaceOnUse">
					<stop stopColor="#8FB0FF" />
					<stop offset="1" stopColor="#5D7BF5" />
				</linearGradient>
			</defs>
			<g stroke="url(#dps-plugin-mark)" strokeWidth="2.2" strokeLinecap="round">
				<path d="M8 10H18.4" />
				<path d="M23.6 10H28" />
				<path d="M8 18H11.4" />
				<path d="M16.6 18H28" />
				<path d="M8 26H19.4" />
				<path d="M24.6 26H28" />
			</g>
			<circle cx="21" cy="10" r="2.6" stroke="#4463E8" strokeWidth="2.2" />
			<circle cx="14" cy="18" r="2.6" stroke="#2BC9B1" strokeWidth="2.2" />
			<circle cx="22" cy="26" r="2.6" stroke="#4463E8" strokeWidth="2.2" />
		</svg>
	);
}

/** 列表里的一句话简介。 */
function Summary(props: SlotProps): string {
	return props.t("description");
}

/**
 * 左侧栏入口图标：宿主负责按钮、标签与选中态，这里只提供行内图标。
 * 图形与插件 artwork 同构（三条滑杆），此处是 16×16 单色线条版：按 16px 网格单独绘制，
 * 线宽 1.5，不缩放彩色版（缩放会让线宽变糊）。
 */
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
			<g stroke="currentColor" strokeWidth="1.3" strokeLinecap="round">
				<path d="M2.5 4H8" />
				<path d="M7.5 8H13.5" />
				<path d="M2.5 12H8.5" />
				<circle cx="9.5" cy="4" r="1.5" />
				<circle cx="6" cy="8" r="1.5" />
				<circle cx="10" cy="12" r="1.5" />
			</g>
		</svg>
	);
}

/** 侧栏底部的规模指标：点击「待清理」跳回作用域页。 */
function SidebarMetrics(props: {
	t: SlotProps["t"];
	data: OverviewInfo | undefined;
	onOpenScopes: () => void;
}): ReactNode {
	const { t, data } = props;
	const reconcileOk = data?.reconcile === "ok";
	const orphanCount = reconcileOk ? (data?.orphaned?.length ?? 0) : 0;
	return (
		<div className="dps-metricGrid">
			<div className="dps-metricMini" title={t("settings.layersHint")}>
				<span className="dps-metricMiniValue">{data?.layers.length ?? "—"}</span>
				<span className="dps-metricMiniLabel">{t("tab.metricLayers")}</span>
			</div>
			<div className="dps-metricMini" title={t("settings.boundHint")}>
				<span className="dps-metricMiniValue">{data?.bound ?? "—"}</span>
				<span className="dps-metricMiniLabel">{t("tab.metricManaged")}</span>
			</div>
			{reconcileOk && orphanCount > 0 ? (
				<button
					type="button"
					className="dps-metricMini dps-metricMiniWarn"
					title={t("overview.orphanHint")}
					onClick={props.onOpenScopes}
				>
					<span className="dps-metricMiniValue">{orphanCount}</span>
					<span className="dps-metricMiniLabel">{t("tab.metricOrphans")}</span>
				</button>
			) : (
				<div className="dps-metricMini">
					<span className="dps-metricMiniValue">{data === undefined || !reconcileOk ? "—" : 0}</span>
					<span className="dps-metricMiniLabel">{t("tab.metricOrphans")}</span>
				</div>
			)}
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
	const [toast, showToast] = useToast();
	const mainRef = useRef<HTMLElement | null>(null);
	const tabRefs = useRef(new Map<ManagementTab, HTMLButtonElement | null>());
	const overviewState = useAsync(async (): Promise<OverviewInfo> => {
		const result = await overview();
		if (!result.ok) throw new Error(failureText(result, t));
		return result;
	}, [t, revision]);
	const activeTab = TABS.find((entry) => entry.id === tab) ?? TABS[0];
	const data = overviewState.data;
	const orphanCount = data?.reconcile === "ok" ? (data.orphaned?.length ?? 0) : 0;
	const dataDir = data?.dataDir ?? t("unknown");
	const shortDataDir = shortenDir(dataDir);
	const isLocked = data?.locked === true;

	// 切页签回到顶部：长列表切走后不应该停在上一个页签的滚动位置。
	useEffect(() => {
		mainRef.current?.scrollTo({ top: 0 });
	}, [tab]);

	/** 侧栏是 tablist：方向键 / Home / End 在页签之间移动焦点。 */
	const moveTabFocus = (event: ReactKeyboardEvent, index: number): void => {
		const keys = ["ArrowDown", "ArrowRight", "ArrowUp", "ArrowLeft", "Home", "End"];
		if (!keys.includes(event.key)) return;
		event.preventDefault();
		const last = TABS.length - 1;
		const next = event.key === "Home" ? 0
			: event.key === "End" ? last
				: event.key === "ArrowDown" || event.key === "ArrowRight"
					? (index + 1) % TABS.length
					: (index - 1 + TABS.length) % TABS.length;
		const target = TABS[next];
		setTab(target.id);
		tabRefs.current.get(target.id)?.focus();
	};

	/** 复制数据目录路径：侧栏只显示省略后的路径，复制用完整值。 */
	const copyDataDir = (): void => {
		copyText(dataDir).then(
			() => showToast(t("copied")),
			() => showToast(t("copyFailed")),
		);
	};

	return (
		<div className="dps-root dps-management">
			<aside className="dps-sidebar">
				<div className="dps-brand">
					<span className="dps-brandMark"><PluginMark /></span>
					<div className="dps-brandText">
						<h1 className="dps-brandTitle">{t("title")}</h1>
						<p className="dps-brandSub">{t("description")}</p>
					</div>
				</div>

				<nav className="dps-nav" aria-label={t("title")}>
					{NAV_GROUPS.map((group) => (
						<div className="dps-navGroup" key={group.labelKey}>
							<div className="dps-navGroupTitle">{t(group.labelKey)}</div>
							{group.tabs.map((entry) => {
								const index = TABS.indexOf(entry);
								const active = tab === entry.id;
								const badge = entry.id === "scopes" && orphanCount > 0 ? orphanCount : undefined;
								return (
									<button
										key={entry.id}
										ref={(node) => {
											tabRefs.current.set(entry.id, node);
										}}
										type="button"
										aria-current={active ? "page" : undefined}
										className={active ? "dps-navItem dps-navItemActive" : "dps-navItem"}
										onClick={() => setTab(entry.id)}
										onKeyDown={(event) => moveTabFocus(event, index)}
									>
										<span className="dps-navIcon"><Icon name={entry.icon} size={15} /></span>
										<span className="dps-navLabel">{t(entry.labelKey)}</span>
										{badge === undefined ? null : (
											<span
												className="dps-navBadge dps-navBadgeWarn"
												title={t("overview.orphan", { count: badge })}
											>
												{badge}
											</span>
										)}
									</button>
								);
							})}
						</div>
					))}
				</nav>

				<div className="dps-sidebarFoot">
					<SidebarMetrics t={t} data={data} onOpenScopes={() => setTab("scopes")} />
					<div className="dps-dataDir" title={dataDir}>
						<Icon name="folder" size={13} />
						<span className="dps-dataDirValue">{shortDataDir}</span>
						<IconButton icon="copy" label={t("copy")} size={12} onClick={copyDataDir} />
					</div>
				</div>
			</aside>

			<main className="dps-main" ref={mainRef}>
				<header className="dps-pageHead">
					<div className="dps-pageHeadMain">
						<h2 className="dps-pageTitle">{t(activeTab.labelKey)}</h2>
						<p className="dps-pageDesc">{t(activeTab.introKey)}</p>
					</div>
					<div className="dps-pageMeta">
						<Badge
							tone={isLocked ? "warn" : "ok"}
							title={isLocked ? t("settings.locked") : t("settings.writable")}
						>
							<span className="dps-dot" aria-hidden="true" />
							{isLocked ? t("settings.locked") : t("settings.writable")}
						</Badge>
						<Button
							size="small"
							disabled={overviewState.loading}
							onClick={() => setRevision((value) => value + 1)}
						>
							<Icon name="refresh" size={13} />
							{t("refresh")}
						</Button>
					</div>
				</header>

				{overviewState.error === undefined ? null : (
					<div className="dps-pageContent" style={{ marginBottom: 12 }}>
						<ErrorNotice message={overviewState.error} />
					</div>
				)}

				<div className="dps-pageContent">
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
					{tab === "market" ? <SkillsMarket t={t} /> : null}
					{tab === "mcp" ? <McpSources t={t} /> : null}
					{tab === "tools" ? <PluginTools t={t} /> : null}
					{tab === "trash" ? <TrashView t={t} /> : null}
				</div>
			</main>
			<Toast message={toast} />
		</div>
	);
}

/** 插件卡片页：只保留列表摘要，设置入口统一在左侧栏。 */
function CardPage(props: SlotProps): ReactNode {
	return (
		<div className="dps-root dps-settings">
			<div className="dps-card dps-cardAccent">
				<div className="dps-cardBody dps-stack">
					<div className="dps-brand">
						<span className="dps-brandMark"><Icon name="skill" size={17} /></span>
						<div className="dps-brandText">
							<h3 className="dps-cardTitle">{props.t("title")}</h3>
							<p className="dps-cardSub">{props.t("description")}</p>
						</div>
					</div>
					<p className="dps-hint" style={{ margin: 0 }}>{props.t("settings.sidebarHint")}</p>
				</div>
			</div>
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
