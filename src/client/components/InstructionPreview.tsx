/**
 * 指令预览：按当前配置推算会话会收到哪些 `AGENTS.md` / `CLAUDE.md` 消息。
 *
 * 与「预览提示词」同一口径——**保存前就能看**，不等会话先发一次请求：
 * 宿主读取的文件（用户级 + 项目链）与本插件追加目录合成为 `<system-reminder>` 帧，
 * 面板里未保存的勾选改动也参与推算。
 *
 * 与提示词预览分开是刻意的：DSH 的系统提示词是 system 消息，指令文件是
 * `agent-instructions` 的 durable user 消息，在会话记录里是两个不同的对象。
 *
 * @module dsh-prompt-scope/client/components/InstructionPreview
 */
import { useCallback, useState } from "react";
import type { ReactNode } from "react";
import { previewInstructions } from "../api.ts";
import type { InstructionPreviewResult, Translate } from "../types.ts";
import { Button, ExpandButton, Loading, Modal, Toast, copyText, failureText, useAsync, useToast } from "./shared.tsx";

/** 消息归属的标签文案。 */
function labelOf(t: Translate, label: "host" | "plugin"): string {
	return label === "host" ? t("instructions.labelHost") : t("instructions.labelPlugin");
}

/** 指令预览弹窗。 */
export function InstructionPreview(props: {
	t: Translate;
	open: boolean;
	onClose: () => void;
	/** 会话预览；与 `cwd` 二选一。 */
	sessionId?: string;
	/** 层预演：按该目录解析（缺省由 Host 用中性根）。 */
	cwd?: string;
	/** 面板草稿里的禁用名单：未保存的勾选也要反映到预览里。 */
	disabled?: readonly string[];
}): ReactNode {
	const { t, open, onClose, sessionId, cwd, disabled } = props;
	const [toast, showToast] = useToast();
	// 数组每次渲染都是新引用，依赖里用序列化后的值，避免无效重载。
	const disabledKey = (disabled ?? []).join("\u0000");
	const load = useCallback(async (): Promise<InstructionPreviewResult | undefined> => {
		if (!open) return undefined;
		const result = await previewInstructions(sessionId, disabled, cwd);
		if (!result.ok) throw new Error(failureText(result, t));
		return result;
	}, [open, sessionId, cwd, disabled, disabledKey, t]);
	const state = useAsync(load, [load]);
	// 每条消息的展开状态：没记录过的按「第一条展开、其余收起」处理，避免一次刷满屏。
	const [expanded, setExpanded] = useState<Record<string, boolean>>({});
	const keyOf = (index: number): string => `instruction-message:${String(index)}`;
	const isOpen = (index: number): boolean => expanded[keyOf(index)] ?? index === 0;
	const toggleOne = (index: number): void => {
		const key = keyOf(index);
		const current = isOpen(index);
		setExpanded((prev) => ({ ...prev, [key]: !current }));
	};
	const messages = state.data?.messages ?? [];
	const allOpen = messages.length > 0 && messages.every((_, index) => isOpen(index));
	const toggleAll = (): void => {
		const next: Record<string, boolean> = {};
		messages.forEach((_, index) => { next[keyOf(index)] = !allOpen; });
		setExpanded(next);
	};

	const copyAll = (): void => {
		if (messages.length === 0) return;
		copyText(messages.map((message) => message.text).join("\n\n")).then(
			() => showToast(t("copied")),
			() => showToast(t("copyFailed")),
		);
	};

	return (
		<Modal
			open={open}
			title={t("instructions.title")}
			onClose={onClose}
			className="dps-modalPreview"
			footer={(
				<>
					<Button onClick={state.reload} disabled={state.loading}>{t("preview.refresh")}</Button>
					<Button variant="primary" onClick={copyAll} disabled={messages.length === 0}>
						{t("preview.copyRendered")}
					</Button>
					<Button onClick={onClose}>{t("close")}</Button>
				</>
			)}
		>
			<div className="dps-root">
				{state.loading ? <Loading t={t} /> : null}
				{state.error === undefined ? null : <div className="dps-error" role="alert">{state.error}</div>}
				{state.data === undefined ? null : (
					<div className="dps-stack">
						<div className="dps-hint">{t("instructions.hint")}</div>
						{state.data.files.length === 0 ? (
							<div className="dps-empty">{t("instructions.empty")}</div>
						) : (
							<>
								<div className="dps-previewMeta">
									<span className="dps-previewStat">{t("instructions.summary", {
										messages: messages.length,
										files: state.data.files.length,
									})}</span>
									<span className="dps-previewStat">{t("preview.totalTokens", { tokens: state.data.tokens })}</span>
									<span className="dps-previewStat">{t("preview.totalChars", { chars: state.data.chars })}</span>
								</div>

								<div>
									<h4 className="dps-subTitle">{t("instructions.files")}</h4>
									<div className="dps-tableWrap">
										<table className="dps-table">
											<thead>
												<tr>
													<th>{t("instructions.file")}</th>
													<th>{t("preview.chars")}</th>
													<th>{t("preview.tokens")}</th>
												</tr>
											</thead>
											<tbody>
												{state.data.files.map((file) => (
													<tr key={file.displayPath}>
														<td><span className="dps-mono">{file.displayPath}</span></td>
														<td className="dps-mono">{String(file.chars)}</td>
														<td className="dps-mono">{String(file.tokens)}</td>
													</tr>
												))}
											</tbody>
										</table>
									</div>
								</div>

								<div>
									<div className="dps-subTitleRow">
										<h4 className="dps-subTitle">{t("instructions.messages")}</h4>
										{messages.length === 0 ? null : (
											<ExpandButton t={t} all open={allOpen} onToggle={toggleAll} />
										)}
									</div>
									<div className="dps-sectionList">
										{messages.map((message, index) => (
											<div key={keyOf(index)} className="dps-sectionRow">
												<div className="dps-sectionHead">
													<span className="dps-sectionName">
														{labelOf(t, message.label)}
													</span>
													<span className="dps-sectionMeta">
														<span>{t("instructions.messageFiles", { count: message.sections.length })}</span>
														<span>{t("preview.chars")}: {String(message.chars)}</span>
													</span>
													<ExpandButton
														t={t}
														size="tiny"
														open={isOpen(index)}
														onToggle={() => toggleOne(index)}
														title={t("instructions.toggleHint", { label: labelOf(t, message.label) })}
													/>
												</div>
												{isOpen(index) ? <pre className="dps-sectionText">{message.text}</pre> : null}
											</div>
										))}
									</div>
								</div>
							</>
						)}
					</div>
				)}
				<Toast message={toast} />
			</div>
		</Modal>
	);
}
