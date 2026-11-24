/**
 * MCP 页签：只读展示宿主已接入的 MCP server 与工具。
 *
 * 连接与授权由 DSH / dsh-mcp-connector 管理；是否在本会话启用某个 server 或工具，在会话面板里勾选。
 *
 * @module dsh-prompt-scope/client/components/McpSources
 */
import { useCallback } from "react";
import type { ReactNode } from "react";
import { catalog } from "../api.ts";
import type { McpCatalogInfo, Translate } from "../types.ts";
import { Button, EmptyState, ErrorNotice, Loading, failureText, useAsync } from "./shared.tsx";

/** MCP 页签。 */
export function McpSources(props: { t: Translate }): ReactNode {
	const { t } = props;

	const load = useCallback(async (): Promise<McpCatalogInfo> => {
		const result = await catalog.mcp();
		if (!result.ok) throw new Error(failureText(result, t));
		return { servers: result.servers };
	}, [t]);
	const state = useAsync(load, [load]);

	return (
		<div className="dps-panelSection">
			{state.loading && state.data === undefined ? <Loading t={t} /> : null}
			{state.error === undefined ? null : (
				<>
					<ErrorNotice message={t("loadFailed", { error: state.error })} />
					<Button onClick={state.reload}>{t("retry")}</Button>
				</>
			)}
			{state.data === undefined ? null : (
				<>
					<div className="dps-notice">{t("mcp.hint")}</div>
					<div className="dps-panelSection">
						<h3 className="dps-panelSectionTitle">{t("mcp.hostServers")}</h3>
						<div className="dps-hint">{t("mcp.hostServersHint")}</div>
						{state.data.servers.length === 0 ? (
							<EmptyState title={t("plan.mcpEmpty")} />
						) : (
							<div className="dps-stack">
								{state.data.servers.map((server) => (
									<div key={server.name} className="dps-card">
										<div className="dps-cardBody dps-stack">
											<div className="dps-rowWrap">
												<span className="dps-mono">{server.name}</span>
												<span className="dps-faint">
													{t("mcp.toolCount", { count: server.tools.length })}
												</span>
											</div>
											{server.tools.length === 0 ? null : (
												<div className="dps-faint dps-mono">
													{server.tools.map((tool) => tool.publicName).join(" · ")}
												</div>
											)}
										</div>
									</div>
								))}
							</div>
						)}
					</div>
				</>
			)}
		</div>
	);
}
