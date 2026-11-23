/**
 * dsh-prompt-scope — Client 入口。
 *
 * 注册三类 UI：
 *   1. `plugins.bundle.config`（key `dsh-prompt-scope`）：插件卡片页——直接在这里提供完整
 *      管理界面（概览 + 提示词库 / 能力方案 / 作用域三页签），不再跳转到「设置 → 某页面」；
 *   2. `conversation.input.left`（id `dsh-prompt-scope`）：输入框工具条按钮，打开会话抽屉；
 *   3. `shell.overlay`（id `dsh-prompt-scope`）：会话抽屉本体（挂在 frame-wide floating layer，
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
import { CONVERSATION_ORDER, ID, NS } from "./consts.ts";
import { en, zh } from "./locale.ts";
import { injectStyles } from "./styles.ts";
import { overview } from "./api.ts";
import type { OverviewInfo, PluginContext, SlotProps } from "./types.ts";
import { PlanEditor } from "./components/PlanEditor.tsx";
import { PromptLibrary } from "./components/PromptLibrary.tsx";
import { ScopeManager } from "./components/ScopeManager.tsx";
import { McpSources } from "./components/McpSources.tsx";
import { SkillSources } from "./components/SkillSources.tsx";
import { SessionOverlay, SessionTrigger } from "./components/SessionPanel.tsx";
import { Button, ErrorNotice, failureText, useAsync } from "./components/shared.tsx";

/** 服务依赖：槽位注册表与 locale 服务。 */
const inject = ["slots", "locale"];

/** 管理界面页签。 */
type ManagementTab = "prompts" | "plans" | "scopes" | "sources" | "mcp";

/** 页签清单（顺序即展示顺序）。 */
const TABS: readonly { id: ManagementTab; labelKey: string }[] = [
	{ id: "prompts", labelKey: "tab.prompts" },
	{ id: "plans", labelKey: "tab.plans" },
	{ id: "scopes", labelKey: "tab.scopes" },
	{ id: "sources", labelKey: "tab.sources" },
	{ id: "mcp", labelKey: "tab.mcp" },
];

/** 列表里的一句话简介。 */
function Summary(props: SlotProps): string {
	return props.t("description");
}

/** 概览条：数据目录、提示词模式、只读状态与规模（来自 `overview`）。 */
function OverviewBar(props: { t: SlotProps["t"]; data: OverviewInfo; onRefresh?: () => void; busy?: boolean }): ReactNode {
	const { t, data } = props;
	return (
		<div className="dps-overview">
			<div className="dps-overviewStats">
				<span className={data.locked === true ? "dps-badge dps-badgeOff" : "dps-badge dps-badgeOn"}>
					<span className="dps-dot" aria-hidden="true" />
					{data.locked === true ? t("settings.locked") : t("settings.writable")}
				</span>
				<span className="dps-muted">{t("card.layers", { count: data.layers.length })}</span>
				<span className="dps-muted">{t("settings.agents")}: {String(data.agents.length)}</span>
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
					<span>{data.promptMode === "replace" ? t("prompt.mode.replace") : t("prompt.mode.append")}</span>
				</span>
			</div>
		</div>
	);
}

/** 完整管理界面：概览 + 三页签（插件卡片页直接使用）。 */
function ManagementView(props: { t: SlotProps["t"] }): ReactNode {
	const { t } = props;
	const [tab, setTab] = useState<ManagementTab>("prompts");
	const [revision, setRevision] = useState(0);
	const overviewState = useAsync(async (): Promise<OverviewInfo> => {
		const result = await overview();
		if (!result.ok) throw new Error(failureText(result, t));
		return result;
	}, [t, revision]);

	return (
		<div className="dps-root dps-management">
			{overviewState.loading ? null : overviewState.error === undefined ? (
				overviewState.data === undefined ? null : (
					<OverviewBar
						t={t}
						data={overviewState.data}
						busy={overviewState.loading}
						onRefresh={() => setRevision((value) => value + 1)}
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

			{tab === "prompts" ? <PromptLibrary t={t} /> : null}
			{tab === "plans" ? <PlanEditor t={t} /> : null}
			{tab === "scopes" ? <ScopeManager t={t} /> : null}
			{tab === "sources" ? <SkillSources t={t} /> : null}
			{tab === "mcp" ? <McpSources t={t} /> : null}
		</div>
	);
}

/** 插件卡片页：直接提供完整管理界面（summary 仍是列表里的一句话简介）。 */
function CardPage(props: SlotProps): ReactNode {
	return <ManagementView t={props.t} />;
}

/** 注册槽位（locale 绑定 + 三个槽位）。 */
function registerSlots(ctx: PluginContext): void {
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
