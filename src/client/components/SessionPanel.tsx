/**
 * 会话面板：`conversation.input.left` 的入口按钮 + `shell.overlay` 的右侧抽屉本体。
 *
 * 抽屉挂在 root 作用域的 frame-wide floating layer，`position: fixed` 相对视口，
 * 不受 composer 祖先 containing block 与滚动容器的裁剪。
 *
 * 面板数据来自 Host：`session.state` 给出三层作用域与合并结果，`catalog.skills` /
 * `catalog.mcp` 给出当前会话可选的技能与 MCP，`session.pending` 给出尚未消费的
 * 会话前选择。保存走 `session.set`，恢复默认走 `session.reset`；改动从下一轮请求生效。
 *
 * @module dsh-prompt-scope/client/components/SessionPanel
 */
import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { catalog, plans, prompts, sessions } from "../api.ts";
import type { McpMountInfo, McpServerInfo, Translate } from "../types.ts";
import { draftOf, overridesOf, sessionLayerOf, type PanelData, type PanelDraft } from "../session-draft.ts";
import { useActivePanel, usePanelOpen } from "../panel-state.ts";
import { Preview } from "./Preview.tsx";
import {
	Button,
	Checkbox,
	ConfirmDialog,
	EmptyState,
	ErrorNotice,
	Field,
	Loading,
	Select,
	TextArea,
	TextInput,
	callApi,
	failureText,
	formatTime,
	useAsync,
	useLocked,
	useToast,
} from "./shared.tsx";

/** 输入框左侧的入口按钮。 */
/**
 * 把追加配置里的 server 转成可勾选条目。
 *
 * 它们在定义上还没有工具（要挂载后才有），但必须出现在勾选列表里，
 * 否则用户无法"启用一个追加的 server"。
 */
function extraAsServers(extra: readonly McpMountInfo[]): McpServerInfo[] {
	return extra.map((mount) => ({ name: mount.name, enabled: false, tools: [] }));
}

export function SessionTrigger(props: { t: Translate; sessionId?: string }): ReactNode {
	const { t, sessionId } = props;
	const [open, setOpen] = usePanelOpen(sessionId);
	if (sessionId === undefined) return null;
	return (
		<button
			type="button"
			className="dps-trigger"
			title={t("session.tooltip")}
			aria-label={t("session.openPanel")}
			aria-haspopup="dialog"
			aria-expanded={open}
			onClick={() => setOpen(!open)}
		>
			<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
				<rect x="2.5" y="3" width="11" height="10" rx="1.5" stroke="currentColor" strokeWidth="1.2" />
				<path d="M4.8 6.2h6.4M4.8 8.6h6.4M4.8 11h3.6" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
			</svg>
			<span className="dps-triggerLabel">{t("session.openPanel")}</span>
			{open ? <span className="dps-triggerDot" aria-hidden="true" /> : null}
		</button>
	);
}

/** 会话抽屉本体（注册在 `shell.overlay`）；未打开时渲染 `null`。 */
export function SessionOverlay(props: { t: Translate }): ReactNode {
	const { t } = props;
	const { sessionId, close } = useActivePanel();
	if (sessionId === undefined) return null;
	return <SessionPanelBody t={t} sessionId={sessionId} onClose={close} />;
}

/** 浮层内容（打开时挂载，关闭即卸载以刷新数据）。 */
function SessionPanelBody(props: { t: Translate; sessionId: string; onClose: () => void }): ReactNode {
	const { t, sessionId, onClose } = props;
	const locked = useLocked();
	const [draft, setDraft] = useState<PanelDraft | undefined>(undefined);
	const [saving, setSaving] = useState(false);
	const [preparing, setPreparing] = useState(false);
	const [actionError, setActionError] = useState<string | undefined>(undefined);
	const [confirmReset, setConfirmReset] = useState(false);
	const [resetBusy, setResetBusy] = useState(false);
	const [previewOpen, setPreviewOpen] = useState(false);
	const [toast, showToast] = useToast();

	const load = useCallback(async (): Promise<PanelData> => {
		const [stateResult, planResult, promptResult, skillResult, mcpResult, pendingResult, agentResult, instructionsResult] = await Promise.all([
			sessions.state(sessionId),
			plans.list(),
			prompts.list(),
			catalog.skills(sessionId),
			catalog.mcp(sessionId),
			sessions.pending(),
			sessions.agents(),
			catalog.instructionFiles(sessionId),
		]);
		if (!stateResult.ok) throw new Error(failureText(stateResult, t));
		if (!planResult.ok) throw new Error(failureText(planResult, t));
		return {
			state: stateResult,
			plans: planResult.items,
			prompts: promptResult.ok ? promptResult.items : [],
			skills: skillResult.ok ? skillResult.items : [],
			// 追加配置里的 server 与宿主的 server 一起参与勾选：勾了才在本次会话挂载。
			servers: mcpResult.ok
				? [...mcpResult.servers, ...extraAsServers(mcpResult.extra)]
				: [],
			mcpMounts: mcpResult.ok ? mcpResult.extra : [],
			mcpFileErrors: mcpResult.ok ? mcpResult.fileErrors : {},
			pending: pendingResult.ok ? pendingResult.items : [],
			agents: agentResult.ok ? agentResult.items : [],
			instructionFiles: instructionsResult.ok ? instructionsResult.items : [],
			...(skillResult.ok ? {} : { skillsError: failureText(skillResult, t) }),
			...(mcpResult.ok ? {} : { mcpError: failureText(mcpResult, t) }),
			...(pendingResult.ok ? {} : { pendingError: failureText(pendingResult, t) }),
		};
	}, [sessionId, t]);
	const state = useAsync(load, [load]);

	// 数据刷新后重置草稿；用户编辑期间不会触发 reload，故不会丢失输入。
	useEffect(() => {
		if (state.data === undefined) return;
		setDraft((previous) => draftOf(state.data as PanelData, previous?.prepareCwd ?? ""));
	}, [state.data]);

	// Esc 关闭面板。
	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent): void => {
			if (event.key === "Escape") onClose();
		};
		document.addEventListener("keydown", onKeyDown);
		return () => document.removeEventListener("keydown", onKeyDown);
	}, [onClose]);

	const data = state.data;
	const active = data?.state.active !== false && data?.state.effective !== undefined;
	const sessionLayer = data === undefined ? null : sessionLayerOf(data.state);
	const profileName = data?.state.effective?.promptId === undefined || data.state.effective.promptId === null
		? t("plan.promptNone")
		: data.prompts.find((prompt) => prompt.id === data.state.effective?.promptId)?.name ?? data.state.effective.promptId;
	const sourcePlanName = sessionLayer?.planId === null || sessionLayer?.planId === undefined
		? t("session.planDefault")
		: data?.plans.find((plan) => plan.id === sessionLayer.planId)?.name ?? sessionLayer.planId;

	/** 保存会话覆盖项。 */
	const saveDraft = async (): Promise<void> => {
		if (draft === null || draft === undefined || data === undefined) return;
		setSaving(true);
		setActionError(undefined);
		const overrides = overridesOf(data, draft);
		// 未绑定能力方案时省略 planId：Host 把缺省值视为 null（不绑定）。
		const result = await callApi(
			sessions.set({
				sessionId,
				...(draft.planId === "" ? {} : { planId: draft.planId }),
				...(overrides === undefined ? {} : { overrides }),
			}),
			(failure) => setActionError(failureText(failure, t)),
		);
		setSaving(false);
		if (result === undefined) return;
		state.reload();
		showToast(t("session.applied"));
	};

	/** 恢复默认：清除本会话覆盖并回到上层继承。 */
	const resetSession = async (): Promise<void> => {
		setResetBusy(true);
		const result = await callApi(sessions.reset(sessionId), (failure) => setActionError(failureText(failure, t)));
		setResetBusy(false);
		setConfirmReset(false);
		if (result === undefined) return;
		state.reload();
		showToast(t("session.resetDone"));
	};

	/** 会话前选择：为某个 cwd 预置能力方案，Host 在该目录新会话创建时消费一次。 */
	const prepareSelection = async (): Promise<void> => {
		if (draft === undefined) return;
		const cwd = draft.prepareCwd.trim();
		if (cwd === "") {
			setActionError(t("scope.keyRequired"));
			return;
		}
		setPreparing(true);
		setActionError(undefined);
		// 不绑定能力方案时省略 planId：Host 只接受字符串或省略。
		const result = await callApi(
			sessions.prepare({
				cwd,
				...(draft.planId === "" ? {} : { planId: draft.planId }),
			}),
			(failure) => setActionError(failureText(failure, t)),
		);
		setPreparing(false);
		if (result === undefined) return;
		showToast(t("session.prepareDone", { token: result.item.token }));
		state.reload();
	};

	const layers = data?.state.layers;

	return (
		<div
			className="dps-drawerBackdrop"
			role="presentation"
			onMouseDown={(event) => {
				if (event.target === event.currentTarget) onClose();
			}}
		>
			<aside className="dps-drawer dps-root" role="dialog" aria-modal="true" aria-label={t("session.panelTitle")}>
				<div className="dps-drawerHead">
					<h2 className="dps-drawerTitle">{t("session.panelTitle")}</h2>
					<button type="button" className="dps-closeIcon" aria-label={t("close")} onClick={onClose}>×</button>
				</div>

				<div className="dps-drawerBody">
					{state.loading ? <Loading t={t} /> : null}
					{state.error === undefined ? null : (
						<>
							<ErrorNotice message={t("session.loadFailed", { error: state.error })} />
							<Button onClick={state.reload}>{t("retry")}</Button>
						</>
					)}
					{actionError === undefined ? null : <ErrorNotice message={actionError} />}
					{locked ? <div className="dps-notice dps-noticeWarn">{t("session.locked")}</div> : null}

					{draft === undefined || data === undefined ? null : (
						<>
							<div className="dps-notice">
								<div><strong>{t("session.effective")}</strong></div>
								<div>{t("session.profile")}: {profileName}</div>
								<div>{t("session.promptMode")}: {data.state.effective?.promptMode === "replace" ? t("prompt.mode.replace") : t("prompt.mode.append")}</div>
								<div>{t("session.sourcePlan")}: {sourcePlanName}</div>
								<div className="dps-faint">{t("session.nextTurn")}</div>
							</div>

							{active ? null : (
								<div className="dps-notice dps-noticeWarn">
									<div>{t("session.notActive")}</div>
									{sessionLayer === null ? <div>{t("session.noLayer")}：{t("session.noLayerHint")}</div> : null}
								</div>
							)}

							<div className="dps-panelSection">
								<h3 className="dps-panelSectionTitle">{t("session.plan")}</h3>
								<Select
									value={draft.planId}
									onChange={(planId) => setDraft({ ...draft, planId })}
								>
									<option value="">{t("session.planDefault")}</option>
									{data.plans.map((plan) => (
										<option key={plan.id} value={plan.id}>{plan.name}</option>
									))}
								</Select>
								{sessionLayer === null ? <div className="dps-hint">{t("session.noLayerHint")}</div> : null}
							</div>

							<div className="dps-panelSection">
								<h3 className="dps-panelSectionTitle">{t("session.promptAppend")}</h3>
								<TextArea
									value={draft.promptAppend}
									onChange={(promptAppend) => setDraft({
										...draft,
										promptAppend,
										dirty: { ...draft.dirty, promptAppend: true },
									})}
									rows={3}
								/>
								<div className="dps-hint">{t("session.promptAppendHint")}</div>
							</div>

							{active ? (
								<>
									<div className="dps-panelSection">
										<h3 className="dps-panelSectionTitle">{t("session.skills")}</h3>
										<div className="dps-hint">{t("session.skillsHint")}</div>
										{data.skillsError === undefined ? null : <ErrorNotice message={data.skillsError} />}
										{data.skills.length === 0 ? <EmptyState title={t("empty")} /> : (
											<div className="dps-checkGrid">
												{data.skills.map((skill) => (
													<Checkbox
														key={skill.name}
														checked={draft.skillEnabled[skill.name] !== false}
														label={(
															<span>
																<span className="dps-mono">{skill.name}</span>
																{skill.source === undefined ? null : <span className="dps-faint"> · {skill.source}</span>}
															</span>
														)}
														onChange={(checked) => setDraft({
															...draft,
															skillEnabled: { ...draft.skillEnabled, [skill.name]: checked },
															dirty: { ...draft.dirty, skills: true },
														})}
													/>
												))}
											</div>
										)}
									</div>

									<div className="dps-panelSection">
										<h3 className="dps-panelSectionTitle">{t("session.agentsMd")}</h3>
										<div className="dps-hint">{t("session.agentsMdHint")}</div>
										{data.instructionFiles.length === 0 ? <EmptyState title={t("empty")} /> : (
											<div className="dps-checkGrid">
												{data.instructionFiles.map((file) => (
													<Checkbox
														key={file.displayPath}
														checked={draft.instructionEnabled[file.displayPath] !== false}
														label={<span className="dps-mono">{file.displayPath}</span>}
														onChange={(checked) => setDraft({
															...draft,
															instructionEnabled: { ...draft.instructionEnabled, [file.displayPath]: checked },
															dirty: { ...draft.dirty, agentsMd: true },
														})}
													/>
												))}
											</div>
										)}
									</div>

									<div className="dps-panelSection">
										<h3 className="dps-panelSectionTitle">{t("session.mcp")}</h3>
										<div className="dps-hint">{t("session.mcpHint")}</div>
										{data.mcpError === undefined ? null : <ErrorNotice message={data.mcpError} />}
										{data.servers.length === 0 ? <EmptyState title={t("session.mcpEmpty")} /> : (
											<div className="dps-stack">
												{data.servers.map((server) => {
													const serverChecked = draft.serverEnabled[server.name] !== false;
													return (
														<div key={server.name} className="dps-card">
															<div className="dps-cardBody dps-stack">
																<Checkbox
																	checked={serverChecked}
																	label={<span className="dps-label dps-mono">{server.name}</span>}
																	onChange={(checked) => setDraft({
																		...draft,
																		serverEnabled: { ...draft.serverEnabled, [server.name]: checked },
																		dirty: { ...draft.dirty, mcp: true },
																	})}
																/>
																{server.tools.length === 0 ? <div className="dps-faint">{t("plan.noTools")}</div> : (
																	<div className="dps-checkGrid">
																		{server.tools.map((tool) => (
																			<Checkbox
																				key={tool.name}
																				checked={draft.toolEnabled[server.name]?.[tool.name] !== false}
																				disabled={!serverChecked}
																				label={<span className="dps-mono">{tool.name}</span>}
																				onChange={(checked) => setDraft({
																					...draft,
																					toolEnabled: {
																						...draft.toolEnabled,
																						[server.name]: { ...(draft.toolEnabled[server.name] ?? {}), [tool.name]: checked },
																					},
																					dirty: { ...draft.dirty, mcp: true },
																				})}
																			/>
																		))}
																	</div>
																)}
															</div>
														</div>
													);
												})}
											</div>
										)}
									</div>

									{Object.keys(data.mcpFileErrors).length === 0 && data.mcpMounts.length === 0 ? null : (
										<div className="dps-panelSection">
											<h3 className="dps-panelSectionTitle">{t("sources.mcpStatus")}</h3>
											<div className="dps-hint">{t("sources.mcpStatusHint")}</div>
											{Object.entries(data.mcpFileErrors).map(([file, reason]) => (
												<ErrorNotice key={file} message={`${file}：${reason}`} />
											))}
											{data.mcpMounts.length === 0 ? null : (
												<div className="dps-stack">
													{data.mcpMounts.map((mount) => (
														<div key={mount.mountName} className="dps-card">
															<div className="dps-cardBody dps-stack">
																<div className="dps-rowWrap">
																	<span className="dps-mono">{mount.name}</span>
																	<span className="dps-faint">· {mount.mountName}</span>
																	<span className="dps-faint">
																		{mount.mounted ? t("sources.mounted") : t("sources.mountFailed")}
																	</span>
																</div>
																<div className="dps-faint dps-mono">{mount.file}</div>
																{mount.error === undefined ? null : (
																	<div className="dps-faint">{mount.error}</div>
																)}
															</div>
														</div>
													))}
												</div>
											)}
										</div>
									)}
								</>
							) : (
								<div className="dps-panelSection">
									<h3 className="dps-panelSectionTitle">{t("session.prepareTitle")}</h3>
									<div className="dps-hint">{t("session.prepareHint")}</div>
									{data.pendingError === undefined ? null : <div className="dps-faint">{data.pendingError}</div>}
									<div className="dps-faint">
										{data.pending.length === 0 ? t("session.pendingEmpty") : t("session.pending", { count: data.pending.length })}
									</div>
									<Field label={t("session.prepareCwd")}>
										<TextInput
											value={draft.prepareCwd}
											onChange={(prepareCwd) => setDraft({ ...draft, prepareCwd })}
											placeholder="/path/to/workspace"
										/>
									</Field>
									<div className="dps-rowWrap">
										{data.agents.filter((agent) => agent.cwd !== undefined).slice(0, 6).map((agent) => (
											<Button key={agent.sessionId} size="small" onClick={() => setDraft({ ...draft, prepareCwd: agent.cwd ?? "" })}>
												{agent.cwd}
											</Button>
										))}
									</div>
									<div className="dps-rowWrap">
										<Button variant="primary" disabled={preparing || locked} onClick={() => void prepareSelection()}>
											{preparing ? t("saving") : t("session.prepareSubmit")}
										</Button>
									</div>
								</div>
							)}

							<details className="dps-details">
								<summary className="dps-summary">{t("session.layersTitle")}</summary>
								<div className="dps-detailsBody dps-tableWrap">
									<table className="dps-table">
										<thead>
											<tr>
												<th>{t("scope.scope")}</th>
												<th>{t("scope.key")}</th>
												<th>{t("scope.plan")}</th>
												<th>{t("updatedAt")}</th>
											</tr>
										</thead>
										<tbody>
											{([
												["session", layers?.session],
												["workspace", layers?.workspace],
												["global", layers?.global],
											] as const).map(([name, layer]) => (
												<tr key={name}>
													<td>{name === "session" ? t("session.layerSession") : name === "workspace" ? t("session.layerWorkspace") : t("session.layerGlobal")}</td>
													<td className="dps-mono">{layer?.key ?? "—"}</td>
													<td>{layer === undefined || layer.planId === null ? "—" : data.plans.find((plan) => plan.id === layer.planId)?.name ?? layer.planId}</td>
													<td>{layer === undefined ? "—" : formatTime(layer.updatedAt, t)}</td>
												</tr>
											))}
										</tbody>
									</table>
								</div>
							</details>
						</>
					)}
				</div>

				<div className="dps-drawerFooter">
					<div className="dps-saveBar">
						<span className="dps-saveHint">{t("session.nextTurn")}</span>
						<Button onClick={() => setPreviewOpen(true)} disabled={!active}>{t("session.preview")}</Button>
						<Button variant="danger" disabled={locked || resetBusy} onClick={() => setConfirmReset(true)}>
							{t("session.reset")}
						</Button>
						<Button
							variant="primary"
							disabled={saving || locked || draft === undefined}
							onClick={() => void saveDraft()}
						>
							{saving ? t("saving") : t("session.apply")}
						</Button>
					</div>
				</div>

				<Preview t={t} open={previewOpen} onClose={() => setPreviewOpen(false)} sessionId={sessionId} />

				<ConfirmDialog
					open={confirmReset}
					title={t("session.reset")}
					message={t("session.resetConfirm")}
					confirmLabel={t("session.reset")}
					cancelLabel={t("cancel")}
					danger
					busy={resetBusy}
					onCancel={() => setConfirmReset(false)}
					onConfirm={() => void resetSession()}
				/>
				{toast === undefined ? null : <div className="dps-toast">{toast}</div>}
			</aside>
		</div>
	);
}
