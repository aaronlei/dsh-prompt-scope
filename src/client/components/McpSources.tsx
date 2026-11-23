/**
 * MCP 页签：管理全局的 MCP server 定义。
 *
 * 「全局定义 + 会话勾选启用」模型：
 *  - 本页维护有哪些 server 可用——来自追加的配置文件（`mcpFiles`），
 *    宿主的 server 由 DSH 自己装载，这里只读展示；
 *  - 真正是否在本会话生效，在会话面板里勾选，勾了才在该会话挂载。
 *
 * 因此本页不做「启用/停用」，只做定义与来源管理，避免两处开关语义打架。
 *
 * @module dsh-prompt-scope/client/components/McpSources
 */
import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { catalog, settings as settingsApi } from "../api.ts";
import type { McpCatalogInfo, SkillSourcesInfo, Translate } from "../types.ts";
import {
	Button,
	EmptyState,
	ErrorNotice,
	Loading,
	TextInput,
	callApi,
	failureText,
	useAsync,
	useLocked,
	useToast,
} from "./shared.tsx";

/** MCP 页签的数据。 */
interface McpData {
	/** 追加配置文件的解析结果与挂载状态（不带会话时 extra 为空）。 */
	catalog: McpCatalogInfo;
	settings: SkillSourcesInfo;
}

/** 判断明显的绝对路径（前端预检；最终以 Host 校验为准）。 */
function isAbsolutePath(value: string): boolean {
	return value.startsWith("/") || /^[A-Za-z]:[\\/]/u.test(value) || value.startsWith("\\\\");
}

/** MCP 页签。 */
export function McpSources(props: { t: Translate }): ReactNode {
	const { t } = props;
	const locked = useLocked();
	const [files, setFiles] = useState<string[]>([]);
	const [newFile, setNewFile] = useState("");
	const [saving, setSaving] = useState(false);
	const [actionError, setActionError] = useState<string | undefined>(undefined);
	const [toast, showToast] = useToast();

	const load = useCallback(async (): Promise<McpData> => {
		const [settingsResult, catalogResult] = await Promise.all([
			settingsApi.skills(),
			catalog.mcp(),
		]);
		if (!settingsResult.ok) throw new Error(failureText(settingsResult, t));
		return {
			settings: settingsResult,
			catalog: catalogResult.ok
				? catalogResult
				: { servers: [], extra: [], fileErrors: {} },
		};
	}, [t]);
	const state = useAsync(load, [load]);

	useEffect(() => {
		if (state.data === undefined) return;
		setFiles([...(state.data.settings.settings?.mcpFiles ?? [])]);
	}, [state.data]);

	const addFile = (): void => {
		const value = newFile.trim();
		if (value === "" || !isAbsolutePath(value)) {
			setActionError(t("sources.invalidRoot"));
			return;
		}
		if (files.includes(value)) {
			setActionError(t("sources.duplicateRoot"));
			return;
		}
		setFiles([...files, value]);
		setNewFile("");
		setActionError(undefined);
	};

	const save = async (): Promise<void> => {
		setSaving(true);
		setActionError(undefined);
		const result = await callApi(
			settingsApi.save({ mcpFiles: files, disabledSkillSources: state.data?.settings.effective.disabledSkillSources ?? [] }),
			(failure) => setActionError(failureText(failure, t)),
		);
		setSaving(false);
		if (result === undefined) return;
		state.reload();
		showToast(t("sources.saved"));
	};

	const fileErrors = state.data?.catalog.fileErrors ?? {};
	// 配置文件里定义、且能被本插件挂载的 server（extra 需要会话，这里按文件列出定义）。
	const defined = state.data?.catalog.extra ?? [];

	return (
		<div className="dps-panelSection">
			{state.loading && state.data === undefined ? <Loading t={t} /> : null}
			{state.error === undefined ? null : (
				<>
					<ErrorNotice message={t("loadFailed", { error: state.error })} />
					<Button onClick={state.reload}>{t("retry")}</Button>
				</>
			)}
			{actionError === undefined ? null : <ErrorNotice message={actionError} />}
			{locked ? <div className="dps-notice dps-noticeWarn">{t("session.locked")}</div> : null}

			{state.data === undefined ? null : (
				<>
					<div className="dps-notice">{t("mcp.hint")}</div>

					<div className="dps-panelSection">
						<h3 className="dps-panelSectionTitle">{t("mcp.hostServers")}</h3>
						<div className="dps-hint">{t("mcp.hostServersHint")}</div>
						{state.data.catalog.servers.length === 0 ? (
							<EmptyState title={t("plan.mcpEmpty")} />
						) : (
							<div className="dps-stack">
								{state.data.catalog.servers.map((server) => (
									<div key={server.name} className="dps-card">
										<div className="dps-cardBody dps-rowWrap">
											<span className="dps-mono">{server.name}</span>
											<span className="dps-faint">
												{t("mcp.toolCount", { count: server.tools.length })}
											</span>
										</div>
									</div>
								))}
							</div>
						)}
					</div>

					<div className="dps-panelSection">
						<h3 className="dps-panelSectionTitle">{t("mcp.extraFiles")}</h3>
						<div className="dps-hint">{t("mcp.extraFilesHint")}</div>
						{files.length === 0 ? (
							<EmptyState title={t("sources.mcpFilesEmpty")} />
						) : (
							<div className="dps-stack">
								{files.map((file, index) => (
									<div key={`${file}:${String(index)}`} className="dps-card">
										<div className="dps-cardBody dps-stack">
											<div className="dps-rowWrap">
												<span className="dps-mono">{file}</span>
												<Button
													size="small"
													variant="danger"
													disabled={locked}
													onClick={() => setFiles(files.filter((_, current) => current !== index))}
												>
													{t("sources.remove")}
												</Button>
											</div>
											{fileErrors[file] === undefined ? null : (
												<div className="dps-error">{fileErrors[file]}</div>
											)}
										</div>
									</div>
								))}
							</div>
						)}
						<div className="dps-rowWrap">
							<TextInput
								value={newFile}
								onChange={setNewFile}
								placeholder={t("sources.mcpFilesPlaceholder")}
								disabled={locked}
							/>
							<Button disabled={locked} onClick={addFile}>{t("sources.addRoot")}</Button>
						</div>
					</div>

					<div className="dps-panelSection">
						<h3 className="dps-panelSectionTitle">{t("mcp.defined")}</h3>
						<div className="dps-hint">{t("mcp.definedHint")}</div>
						{defined.length === 0 ? (
							<EmptyState title={t("mcp.definedEmpty")} />
						) : (
							<div className="dps-stack">
								{defined.map((server) => (
									<div key={server.mountName} className="dps-card">
										<div className="dps-cardBody dps-stack">
											<div className="dps-rowWrap">
												<span className="dps-mono">{server.name}</span>
												<span className="dps-faint">· mcp__{server.mountName}__*</span>
											</div>
											<div className="dps-faint dps-mono">{server.file}</div>
										</div>
									</div>
								))}
							</div>
						)}
					</div>

					<div className="dps-rowWrap">
						<Button variant="primary" disabled={locked || saving} onClick={() => void save()}>
							{saving ? t("saving") : t("save")}
						</Button>
					</div>
					{toast === undefined ? null : <div className="dps-toast">{toast}</div>}
				</>
			)}
		</div>
	);
}
