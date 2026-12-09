/**
 * MCP 页签：只读展示宿主已接入的 MCP server 与工具。
 *
 * 连接与授权由宿主的 MCP 接入方管理；是否在本会话启用某个 server 或工具，
 * 在会话面板里勾选。插件自有工具（非 `mcp__` 命名）单独在「插件工具」页签管理，
 * 这里只保留 `kind !== "plugin"` 的条目。
 *
 * @module dsh-prompt-scope/client/components/McpSources
 */
import { useCallback } from "react";
import type { ReactNode } from "react";
import { catalog, settings as settingsApi } from "../api.ts";
import type { McpCatalogInfo, ProjectMcpSettingsInfo, Translate } from "../types.ts";
import {
	Badge,
	Button,
	Checkbox,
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

/** MCP 页加载结果：server 目录 + 项目发现设置。 */
interface McpPageData extends McpCatalogInfo {
	projectMcp?: ProjectMcpSettingsInfo;
	projectMcpError?: string;
}

/** MCP 页签。 */
export function McpSources(props: { t: Translate }): ReactNode {
	const { t } = props;
	const locked = useLocked();
	const [toast, showToast] = useToast();

	const load = useCallback(async (): Promise<McpPageData> => {
		const [result, settingsResult] = await Promise.all([catalog.mcp(), settingsApi.skills()]);
		if (!result.ok) throw new Error(failureText(result, t));
		// 插件工具在独立页签管理，不混进 MCP 列表。
		return {
			servers: result.servers.filter((server) => server.kind !== "plugin"),
			...(settingsResult.ok
				? { projectMcp: settingsResult.settings?.projectMcp ?? { enabled: false, trusted: [] } }
				: { projectMcpError: failureText(settingsResult, t) }),
		};
	}, [t]);
	const state = useAsync(load, [load]);

	/** 保存项目发现设置（部分更新；store 会保留未提交的字段）。 */
	const saveProjectMcp = async (next: Partial<ProjectMcpSettingsInfo>): Promise<void> => {
		const current = state.data?.projectMcp ?? { enabled: false, trusted: [] };
		const result = await callApi(
			settingsApi.save({
				projectMcp: {
					enabled: next.enabled ?? current.enabled,
					trusted: next.trusted ?? current.trusted,
				},
			}),
			(failure) => showToast(failureText(failure, t)),
		);
		if (result === undefined) return;
		state.reload();
		showToast(t("mcp.projectDiscoverySaved"));
	};

	/** 撤销一个项目的信任记录。 */
	const revoke = (root: string): void => {
		const trusted = (state.data?.projectMcp?.trusted ?? []).filter((entry) => entry.root !== root);
		void saveProjectMcp({ trusted });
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
			{state.data === undefined ? null : (
				<>
					<div className="dps-panelSection">
						<h3 className="dps-panelSectionTitle">
							<span>
								<span className="dps-sectionIcon"><Icon name="folder" size={15} /></span>
								{t("mcp.projectDiscovery")}
							</span>
						</h3>
						<div className="dps-hint">{t("mcp.projectDiscoveryHint")}</div>
						{state.data.projectMcpError === undefined ? null : <ErrorNotice message={state.data.projectMcpError} />}
						{state.data.projectMcp === undefined ? null : (
							<>
								<Checkbox
									checked={state.data.projectMcp.enabled}
									disabled={locked}
									label={t("mcp.projectDiscoveryEnabled")}
									onChange={(checked) => void saveProjectMcp({ enabled: checked })}
								/>
								<div className="dps-hint">{t("mcp.projectDiscoveryTrustHint")}</div>
								{state.data.projectMcp.trusted.length === 0 ? (
									<div className="dps-hint">{t("mcp.projectDiscoveryNoTrust")}</div>
								) : (
									<div className="dps-list">
										{state.data.projectMcp.trusted.map((entry) => (
											<div key={`${entry.root}:${entry.fileHash}`} className="dps-listItem dps-listItemStack">
												<div className="dps-listHeader">
													<span className="dps-listName dps-mono" title={entry.root}>{entry.root}</span>
													<Badge tone="default">
														{t("mcp.projectDiscoveryServers", { count: entry.servers.length })}
													</Badge>
													<span className="dps-grow" />
													<Button size="small" disabled={locked} onClick={() => revoke(entry.root)}>
														{t("mcp.projectDiscoveryRevoke")}
													</Button>
												</div>
												<div className="dps-hint dps-mono">{entry.servers.join(", ")}</div>
											</div>
										))}
									</div>
								)}
							</>
						)}
					</div>
					<div className="dps-panelSection">
						<h3 className="dps-panelSectionTitle">
							<span>
								<span className="dps-sectionIcon"><Icon name="mcp" size={15} /></span>
								{t("mcp.hostServers")}
							</span>
							<span className="dps-sectionCount">
								{t("mcp.toolCount", {
									count: state.data.servers.reduce((total, server) => total + server.tools.length, 0),
								})}
							</span>
						</h3>
						<div className="dps-hint">{t("mcp.hostServersHint")}</div>
						{state.data.servers.length === 0 ? (
							<EmptyState icon="mcp" title={t("plan.mcpEmpty")} />
						) : (
							<div className="dps-list">
								{state.data.servers.map((server) => (
									<div key={server.name} className="dps-listItem dps-listItemStack dps-kindMcp">
										<div className="dps-listHeader">
											<span className="dps-listName dps-mono">{server.name}</span>
											<Badge tone={server.tools.length > 0 ? "ok" : "default"}>
												{t("mcp.toolCount", { count: server.tools.length })}
											</Badge>
										</div>
										{server.tools.length === 0 ? null : (
											<div className="dps-tags">
												{server.tools.map((tool) => (
													<span key={tool.name} className="dps-tag dps-mono" title={tool.name}>
														{tool.publicName ?? tool.name}
													</span>
												))}
											</div>
										)}
									</div>
								))}
							</div>
						)}
					</div>
				</>
			)}
			<Toast message={toast} />
		</TabPage>
	);
}
