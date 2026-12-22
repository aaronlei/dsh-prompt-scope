/**
 * server 级勾选卡片：MCP server 与插件工具来源共用同一套版式。
 *
 * MCP server 是「一张卡 = 一个 server = 组头勾选 + 工具勾选网格」。插件工具在会话
 * 面板里是一批伪 server `plugin:<组名>`，照搬会让同一个插件的每个小组各占一张卡；
 * 这里按「插件工具」页的来源归属再归一层：一个插件一张卡，卡内每个工具小组沿用
 * 该页 GroupRow 的版式（组勾选 + 组名 + 「N个」浮层入口），一行放得下就并排、
 * 放不下才换行；工具清单在 `Disclosure` 浮层里，不向下撑开卡片。
 *
 * @module dsh-prompt-scope/client/components/ServerCards
 */
import type { ReactNode } from "react";
import { pluginGroupOf, pluginHeadState, sourceBadge, sourceTitle, type PluginSourceGroup } from "../plugin-groups.ts";
import type { McpServerInfo, McpToolInfo, PluginToolInfo, PluginToolSourceInfo, Translate } from "../types.ts";
import { Badge, Checkbox, ConfirmDialog, Disclosure } from "./shared.tsx";

/** 待确认的 DSH 内建停用：插件级（`group` 缺省）或组级。 */
export interface DshDisablePending {
	/** 插件包名。 */
	name: string;
	/** 停用的工具小组；缺省表示整个插件。 */
	group?: string;
	/** 受影响的工具数。 */
	count: number;
	/** 确认后真正执行的停用动作。 */
	apply: () => void;
}

/**
 * 停用 DSH 内建插件工具的确认弹窗（会话面板与能力方案共用）。
 *
 * 与「插件工具」页的排除确认同一套提示：DSH 自带工具被停用后对应功能会直接不可用，
 * 插件级与组级都必须先说明后果。
 */
export function DshDisableConfirm(props: {
	t: Translate;
	pending: DshDisablePending | undefined;
	onCancel: () => void;
	onConfirm: () => void;
}): ReactNode {
	const { t, pending } = props;
	return (
		<ConfirmDialog
			open={pending !== undefined}
			title={t("pluginTools.dshDisableTitle")}
			message={pending === undefined
				? ""
				: pending.group === undefined
					? t("pluginTools.dshDisableMessage", { name: pending.name, count: pending.count })
					: t("pluginTools.dshDisableGroupMessage", { name: pending.name, group: pending.group, count: pending.count })}
			confirmLabel={t("pluginTools.dshDisableConfirm")}
			cancelLabel={t("cancel")}
			danger
			onCancel={props.onCancel}
			onConfirm={props.onConfirm}
		/>
	);
}

/** 工具清单（浮层内容）：名称 + 说明。「插件工具」页与会话面板共用，只读。 */
export function PluginToolList(props: { tools: readonly PluginToolInfo[]; t: Translate }): ReactNode {
	const { tools, t } = props;
	if (tools.length === 0) return <div className="dps-hint">{t("pluginTools.noTools")}</div>;
	return (
		<div className="dps-popoverStack">
			{tools.map((tool) => (
				<div key={tool.name} className="dps-popoverStack">
					<span className="dps-tag dps-tagAccent dps-mono">{tool.name}</span>
					{tool.description === "" ? null : <span className="dps-faint dps-skillPath">{tool.description}</span>}
				</div>
			))}
		</div>
	);
}

/** 组头勾选 + 工具勾选网格（MCP server 卡用）。 */
function ToolBlock(props: {
	t: Translate;
	server: McpServerInfo;
	checked: boolean;
	checkedTool: (tool: McpToolInfo) => boolean;
	onToggle: (checked: boolean) => void;
	onToggleTool: (tool: McpToolInfo, checked: boolean) => void;
	/** 组头与工具是否整体禁用（配置锁定）。 */
	disabled?: boolean;
	/** `all` 模式下未勾选表示明确排除：server 名用灰色删除线标示。 */
	excluded?: boolean;
	/** 组头名字右侧的徽章。 */
	badge?: ReactNode;
}): ReactNode {
	const { t, server } = props;
	return (
		<>
			<Checkbox
				checked={props.checked}
				disabled={props.disabled === true}
				label={(
					<span className="dps-checkInline">
						<span
							className={props.excluded === true ? "dps-label dps-mono dps-excluded" : "dps-label dps-mono"}
							title={server.name}
						>
							{server.name}
						</span>
						{props.badge}
					</span>
				)}
				onChange={props.onToggle}
			/>
			{server.tools.length === 0 ? <div className="dps-faint">{t("plan.noTools")}</div> : (
				<div className="dps-checkGrid">
					{server.tools.map((tool) => (
						<Checkbox
							key={tool.name}
							checked={props.checkedTool(tool)}
							// server 取消勾选后其下工具不再可单独调整。
							disabled={props.disabled === true || !props.checked}
							label={<span className="dps-mono">{tool.name}</span>}
							onChange={(checked) => props.onToggleTool(tool, checked)}
						/>
					))}
				</div>
			)}
		</>
	);
}

/** 一张 MCP server 卡（真实 server 用）。 */
export function McpServerCard(props: {
	t: Translate;
	server: McpServerInfo;
	checked: boolean;
	checkedTool: (tool: McpToolInfo) => boolean;
	onToggle: (checked: boolean) => void;
	onToggleTool: (tool: McpToolInfo, checked: boolean) => void;
	/** `all` 模式下未勾选表示明确排除：停用的 server 名用灰色删除线标示。 */
	excludeMode?: boolean;
	disabled?: boolean;
}): ReactNode {
	const { t, server } = props;
	return (
		<div className="dps-card">
			<div className="dps-cardBody dps-stack">
				<ToolBlock
					t={t}
					server={server}
					checked={props.checked}
					checkedTool={props.checkedTool}
					disabled={props.disabled}
					excluded={props.excludeMode === true && !props.checked}
					badge={server.kind === "plugin" ? <Badge tone="brand">{t("mcp.pluginTools")}</Badge> : null}
					onToggle={props.onToggle}
					onToggleTool={props.onToggleTool}
				/>
			</div>
		</div>
	);
}

/**
 * 一个工具小组：与「插件工具」页的 GroupRow 同一套版式——组勾选 + 组名 + 「N个」浮层入口。
 *
 * 插件工具**按组启停**：勾选只到组这一层，工具清单在 `Disclosure` 浮层里只读展示
 * （技能来源页、插件工具页同一做法），不向下撑开卡片，一行能并排多个小组。
 */
function PluginGroupBlock(props: {
	t: Translate;
	server: McpServerInfo;
	tools: readonly PluginToolInfo[];
	checked: boolean;
	onToggle: (checked: boolean) => void;
	/** `all` 模式下未勾选表示明确排除：停用的小组名用灰色删除线标示。 */
	excludeMode?: boolean;
	disabled?: boolean;
	/** 当前视图不提供该小组（会话所选预设没带）：置灰只读，并标出原因。 */
	missing?: boolean;
}): ReactNode {
	const { t, server } = props;
	const locked = props.disabled === true || props.missing === true;
	const excluded = props.excludeMode === true && !props.checked && props.missing !== true;
	return (
		<div className="dps-toolGroup">
			<div className="dps-toolGroupHead">
				<Checkbox
					checked={props.missing === true ? false : props.checked}
					disabled={locked}
					label={(
						<span className="dps-checkInline">
							<span
								className={excluded ? "dps-mono dps-toolGroupName dps-excluded" : "dps-mono dps-toolGroupName"}
								title={pluginGroupOf(server)}
							>
								{pluginGroupOf(server)}
							</span>
							{props.missing === true ? <Badge title={t("session.pluginMissingHint")}>{t("session.pluginMissing")}</Badge> : null}
						</span>
					)}
					onChange={props.onToggle}
				/>
				<Disclosure
					badge
					label={t("pluginTools.toolCount", { count: props.tools.length })}
					title={t("pluginTools.toolsTitle", { count: props.tools.length })}
				>
					<PluginToolList tools={props.tools} t={t} />
				</Disclosure>
			</div>
		</div>
	);
}

/** 插件级组头：三态复选框（未全选 → 补齐全选，已全选 → 全部取消）+ 包名 + 来源徽章 + 计数。 */
function PluginSourceHead(props: {
	t: Translate;
	source: PluginToolSourceInfo;
	group: PluginSourceGroup;
	checkedOf: (server: McpServerInfo) => boolean;
	onToggle: (checked: boolean) => void;
	disabled?: boolean;
	/** 会话面板：当前会话不提供的小组不参与统计（勾了也不生效）。 */
	dimMissing?: boolean;
}): ReactNode {
	const { t, source, group } = props;
	const total = group.groups.length;
	const state = pluginHeadState(group, props.checkedOf, { dimMissing: props.dimMissing });
	const toolCount = group.groups.reduce((sum, entry) => sum + entry.server.tools.length, 0);
	const badge = sourceBadge(source, t);
	const title = sourceTitle(source);
	return (
		<Checkbox
			checked={state.checked}
			indeterminate={state.indeterminate}
			disabled={props.disabled === true || state.disabled}
			title={t("session.pluginToggle", { name: title })}
			label={(
				<span className="dps-checkInline">
					<span className="dps-label dps-mono" title={title}>{title}</span>
					<Badge tone={badge.tone}>{badge.label}</Badge>
					<Badge>{t("pluginTools.groupCount", { count: total })}</Badge>
					<Badge>{t("pluginTools.toolCount", { count: toolCount })}</Badge>
				</span>
			)}
			onChange={props.onToggle}
		/>
	);
}

/**
 * 一个插件来源一张卡。
 *
 * 归属表可用时卡头是插件级三态复选框；未归属的小组（来源表不可用或查不到）没有卡头，
 * 卡内同样是一行紧凑的折叠小组，版式与 MCP server 卡一致。
 */
function PluginSourceCard(props: {
	t: Translate;
	group: PluginSourceGroup;
	checkedOf: (server: McpServerInfo) => boolean;
	onToggleServer: (server: McpServerInfo, checked: boolean) => void;
	onToggleSource: (group: PluginSourceGroup, checked: boolean) => void;
	/** `all` 模式下未勾选表示明确排除：给停用的小组标出「已排除」。 */
	excludeMode?: boolean;
	disabled?: boolean;
	dimMissing?: boolean;
}): ReactNode {
	const { t, group } = props;
	const source = group.source;
	return (
		<div className="dps-card">
			<div className="dps-cardBody dps-stack">
				{source === undefined ? null : (
					<PluginSourceHead
						t={t}
						source={source}
						group={group}
						checkedOf={props.checkedOf}
						disabled={props.disabled}
						dimMissing={props.dimMissing}
						onToggle={(checked) => props.onToggleSource(group, checked)}
					/>
				)}
				<div className="dps-toolGroups">
					{group.groups.map((entry) => (
						<PluginGroupBlock
							key={entry.server.name}
							t={t}
							server={entry.server}
							tools={entry.tools}
							checked={props.checkedOf(entry.server)}
							onToggle={(checked) => props.onToggleServer(entry.server, checked)}
							excludeMode={props.excludeMode}
							disabled={props.disabled}
							missing={props.dimMissing === true && !entry.inView}
						/>
					))}
				</div>
			</div>
		</div>
	);
}

/** 插件工具卡列表：按插件来源分组，组内小组按组启停、工具清单只读。 */
export function PluginSourceCards(props: {
	t: Translate;
	groups: readonly PluginSourceGroup[];
	checkedOf: (server: McpServerInfo) => boolean;
	onToggleServer: (server: McpServerInfo, checked: boolean) => void;
	onToggleSource: (group: PluginSourceGroup, checked: boolean) => void;
	/** `all` 模式下未勾选表示明确排除：给停用的小组标出「已排除」。 */
	excludeMode?: boolean;
	disabled?: boolean;
	/** 把当前视图不提供的小组置灰只读（会话面板用；配置页按全集勾选，不置灰）。 */
	dimMissing?: boolean;
}): ReactNode {
	return (
		<>
			{props.groups.map((group) => (
				<PluginSourceCard
					key={group.key}
					t={props.t}
					group={group}
					checkedOf={props.checkedOf}
					onToggleServer={props.onToggleServer}
					onToggleSource={props.onToggleSource}
					excludeMode={props.excludeMode}
					disabled={props.disabled}
					dimMissing={props.dimMissing}
				/>
			))}
		</>
	);
}
