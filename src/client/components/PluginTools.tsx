/**
 * 「插件工具」页签：一个插件一张卡，卡内每个工具小组一行，点开展开浮层看工具说明。
 *
 * 宿主工具注册表不记录「工具由哪个插件注册」，Host 侧先按工具名分组，再用
 * DSH 自带的 `docs/tool-catalog.md`、profile/DSH 安装包名、包内 JS 文本还原归属。
 * 匹配不到静态包的（运行时按 MCP server 动态注册）单独成一张「运行时注册」卡。
 *
 * 排除是全局设置（`disabledPluginToolSources`，存工具小组名）：
 * 勾插件级会把该插件下所有小组一起排除，勾小组只影响该组。
 * 排除 DSH 内建插件会先弹确认框说明影响；未排除的小组仍以伪 server
 * `plugin:<组名>` 出现在会话面板与能力方案中。
 *
 * @module dsh-prompt-scope/client/components/PluginTools
 */
import { useCallback, useState } from "react";
import type { ReactNode } from "react";
import { catalog, settings as settingsApi } from "../api.ts";
import type { PluginToolSourceInfo, PluginToolsInfo, PluginToolGroupInfo, Translate } from "../types.ts";
import {
	Badge,
	Button,
	Checkbox,
	ConfirmDialog,
	Disclosure,
	EmptyState,
	ErrorNotice,
	Icon,
	Loading,
	TabPage,
	Toast,
	callApi,
	failureText,
	useAsync,
	useLocked,
	useToast,
} from "./shared.tsx";

/** 来源徽章：插件 / DSH 内建（醒目警示色）/ 运行时注册。 */
function sourceBadge(item: PluginToolSourceInfo, t: Translate): { label: string; tone: "brand" | "warn" | "default" } {
	if (item.plugin === undefined) return { label: t("pluginTools.runtime"), tone: "default" };
	return item.plugin.origin === "dsh"
		? { label: t("pluginTools.fromDsh"), tone: "warn" }
		: { label: t("pluginTools.fromPlugin"), tone: "brand" };
}

/** 来源标题：插件用包名，运行时注册用小组名。 */
function sourceTitle(item: PluginToolSourceInfo): string {
	return item.plugin?.packageName ?? item.groups[0]?.group ?? item.key;
}

/** 统计工具数。 */
function toolCountOf(item: PluginToolSourceInfo): number {
	return item.groups.reduce((total, group) => total + group.tools.length, 0);
}

/** 工具清单（浮层内容）：名称 + 说明。 */
function ToolList(props: { tools: PluginToolGroupInfo["tools"]; t: Translate }): ReactNode {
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

/** 一个工具小组：一行铺开（排除勾选 + 组名 + 计数 + 展开工具浮层）。 */
function GroupRow(props: {
	item: PluginToolSourceInfo;
	group: PluginToolGroupInfo;
	t: Translate;
	locked: boolean;
	onToggle: (item: PluginToolSourceInfo, group: PluginToolGroupInfo, checked: boolean) => void;
}): ReactNode {
	const { item, group, t, locked } = props;
	return (
		<div className="dps-toolGroup">
			<div className="dps-toolGroupHead">
				<Checkbox
					checked={group.excluded}
					disabled={locked}
					title={t("pluginTools.excludeGroup")}
					label={<span className="dps-mono dps-toolGroupName">{group.group}</span>}
					onChange={(checked) => props.onToggle(item, group, checked)}
				/>
				<Disclosure
					badge
					label={t("pluginTools.toolCount", { count: group.tools.length })}
					title={t("pluginTools.toolsTitle", { count: group.tools.length })}
				>
					<ToolList tools={group.tools} t={t} />
				</Disclosure>
			</div>
		</div>
	);
}

/** 一张来源卡。 */
function SourceCard(props: {
	item: PluginToolSourceInfo;
	t: Translate;
	locked: boolean;
	onTogglePlugin: (item: PluginToolSourceInfo, checked: boolean) => void;
	onToggleGroup: (item: PluginToolSourceInfo, group: PluginToolGroupInfo, checked: boolean) => void;
}): ReactNode {
	const { item, t, locked } = props;
	const badge = sourceBadge(item, t);
	const someExcluded = item.groups.some((group) => group.excluded);
	const toolCount = toolCountOf(item);
	const plugin = item.plugin;
	return (
		<div className={item.excluded ? "dps-card" : "dps-card dps-sourceCardActive"}>
			<div className="dps-cardBody dps-stack">
				<div className="dps-rowWrap">
					<Badge tone={badge.tone}>{badge.label}</Badge>
					<span className="dps-mono dps-listName">{sourceTitle(item)}</span>
					<Badge tone={item.excluded ? "warn" : someExcluded ? "default" : "ok"}>
						{item.excluded
							? t("pluginTools.excluded")
							: someExcluded ? t("pluginTools.partiallyExcluded") : t("pluginTools.active")}
					</Badge>
					<span className="dps-grow" />
					<Checkbox
						checked={item.excluded}
						indeterminate={!item.excluded && someExcluded}
						disabled={locked}
						label={t("pluginTools.excludePlugin")}
						onChange={(checked) => props.onTogglePlugin(item, checked)}
					/>
				</div>

				{plugin === undefined ? (
					<div className="dps-hint">{t("pluginTools.runtimeHint", { group: item.groups[0]?.group ?? item.key })}</div>
				) : (
					<>
						<div className="dps-rowWrap">
							<span className="dps-mono dps-faint">{plugin.path}</span>
							{plugin.version === undefined
								? null
								: <Badge tone="default">{t("pluginTools.version", { version: plugin.version })}</Badge>}
							<Badge tone="default">{t("pluginTools.groupCount", { count: item.groups.length })}</Badge>
							<Badge tone="default">{t("pluginTools.toolCount", { count: toolCount })}</Badge>
						</div>
						<div className="dps-hint">
							{plugin.description === undefined || plugin.description === ""
								? t("pluginTools.noDescription")
								: plugin.description}
						</div>
						<div className="dps-toolGroups">
							{item.groups.map((group) => (
								<GroupRow
									key={group.group}
									item={item}
									group={group}
									t={t}
									locked={locked}
									onToggle={props.onToggleGroup}
								/>
							))}
						</div>
					</>
				)}

				{plugin === undefined ? (
					<Disclosure
						label={t("pluginTools.toolsTitle", { count: toolCount })}
						title={t("pluginTools.toolsTitle", { count: toolCount })}
					>
						<ToolList tools={item.groups.flatMap((group) => group.tools)} t={t} />
					</Disclosure>
				) : null}
			</div>
		</div>
	);
}

/** 「插件工具」页签。 */
export function PluginTools(props: { t: Translate }): ReactNode {
	const { t } = props;
	const locked = useLocked();
	const [toast, showToast] = useToast();
	/** 待确认的 DSH 内建插件排除：排除会影响 DSH 自身功能，必须先说明后果。 */
	const [pendingExclude, setPendingExclude] = useState<PluginToolSourceInfo | undefined>(undefined);

	const load = useCallback(async (): Promise<PluginToolsInfo> => {
		const result = await catalog.pluginTools();
		if (!result.ok) throw new Error(failureText(result, t));
		return result;
	}, [t]);
	const state = useAsync(load, [load]);

	/** 当前所有被排除的小组名。 */
	const excludedGroups = (): string[] => (state.data?.items ?? [])
		.flatMap((item) => item.groups.filter((group) => group.excluded).map((group) => group.group));

	/** 保存排除名单：勾选即生效。 */
	const saveExclusions = async (groups: string[]): Promise<void> => {
		const result = await callApi(
			settingsApi.save({ disabledPluginToolSources: [...new Set(groups)] }),
			(failure) => showToast(failureText(failure, t)),
		);
		if (result === undefined) return;
		state.reload();
		showToast(t("pluginTools.saved"));
	};

	const togglePlugin = (item: PluginToolSourceInfo, checked: boolean): void => {
		const next = new Set(excludedGroups());
		for (const group of item.groups) {
			if (checked) next.add(group.group);
			else next.delete(group.group);
		}
		void saveExclusions([...next]);
	};

	/** 插件级勾选：DSH 内建的排除先弹确认（会影响 DSH 自身功能）。 */
	const requestTogglePlugin = (item: PluginToolSourceInfo, checked: boolean): void => {
		if (checked && item.plugin?.origin === "dsh") {
			setPendingExclude(item);
			return;
		}
		togglePlugin(item, checked);
	};

	const toggleGroup = (_item: PluginToolSourceInfo, group: PluginToolGroupInfo, checked: boolean): void => {
		const next = new Set(excludedGroups());
		if (checked) next.add(group.group);
		else next.delete(group.group);
		void saveExclusions([...next]);
	};

	const items = state.data?.items ?? [];
	const groupCount = items.reduce((total, item) => total + item.groups.length, 0);
	const toolCount = items.reduce((total, item) => total + toolCountOf(item), 0);

	return (
		<TabPage>
			{state.loading && state.data === undefined ? <Loading t={t} /> : null}
			{state.error === undefined ? null : (
				<>
					<ErrorNotice message={t("loadFailed", { error: state.error })} />
					<Button onClick={state.reload}>{t("retry")}</Button>
				</>
			)}
			{locked ? <div className="dps-notice dps-noticeWarn">{t("pluginTools.locked")}</div> : null}

			{state.data === undefined ? null : (
				<div className="dps-panelSection">
					<h3 className="dps-panelSectionTitle">
						<span>
							<span className="dps-sectionIcon"><Icon name="sparkle" size={15} /></span>
							{t("tab.tools")}
						</span>
						<span className="dps-sectionCount">
							{t("pluginTools.summary", { sources: items.length, groups: groupCount, tools: toolCount })}
						</span>
					</h3>
					<Disclosure label={t("pluginTools.rules")} title={t("pluginTools.rules")} icon="info">
						<div className="dps-hint">{t("pluginTools.hint")}</div>
						<div className="dps-hint">{t("pluginTools.foot")}</div>
					</Disclosure>

					{items.length === 0 ? (
						<EmptyState icon="sparkle" title={t("pluginTools.empty")} />
					) : (
						<div className="dps-stack">
							{items.map((item) => (
								<SourceCard
									key={item.key}
									item={item}
									t={t}
									locked={locked}
									onTogglePlugin={requestTogglePlugin}
									onToggleGroup={toggleGroup}
								/>
							))}
						</div>
					)}
				</div>
			)}

			<ConfirmDialog
				open={pendingExclude !== undefined}
				title={t("pluginTools.dshExcludeTitle")}
				message={t("pluginTools.dshExcludeMessage", {
					name: pendingExclude?.plugin?.packageName ?? "",
					count: pendingExclude === undefined ? 0 : toolCountOf(pendingExclude),
				})}
				confirmLabel={t("pluginTools.dshExcludeConfirm")}
				cancelLabel={t("cancel")}
				danger
				onCancel={() => setPendingExclude(undefined)}
				onConfirm={() => {
					const item = pendingExclude;
					setPendingExclude(undefined);
					if (item !== undefined) togglePlugin(item, true);
				}}
			/>
			<Toast message={toast} />
		</TabPage>
	);
}
