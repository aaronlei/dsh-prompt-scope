/**
 * MCP 页签：只读展示宿主已接入的 MCP server 与工具。
 *
 * 连接与授权由 DSH / dsh-mcp-connector 管理；是否在本会话启用某个 server 或工具，
 * 在会话面板里勾选。插件自有工具（非 `mcp__` 命名）单独在「插件工具」页签管理，
 * 这里只保留 `kind !== "plugin"` 的条目。
 *
 * @module dsh-prompt-scope/client/components/McpSources
 */
import { useCallback } from "react";
import type { ReactNode } from "react";
import { catalog } from "../api.ts";
import type { McpCatalogInfo, Translate } from "../types.ts";
import { Badge, Button, EmptyState, ErrorNotice, Icon, Loading, TabPage, failureText, useAsync } from "./shared.tsx";

/** MCP 页签。 */
export function McpSources(props: { t: Translate }): ReactNode {
	const { t } = props;

	const load = useCallback(async (): Promise<McpCatalogInfo> => {
		const result = await catalog.mcp();
		if (!result.ok) throw new Error(failureText(result, t));
		// 插件工具在独立页签管理，不混进 MCP 列表。
		return { servers: result.servers.filter((server) => server.kind !== "plugin") };
	}, [t]);
	const state = useAsync(load, [load]);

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
						<div className="dps-hint">{t("mcp.pluginToolsMoved")}</div>
					</div>
				</>
			)}
		</TabPage>
	);
}
