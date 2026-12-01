/**
 * 指令预览：会话里实际下发的 `AGENTS.md` / `CLAUDE.md` 消息。
 *
 * 与「预览提示词」分开是刻意的：DSH 的系统提示词是 system 消息，指令文件是
 * `agent-instructions` 的 durable user 消息（`<system-reminder>` 帧），在会话记录里是
 * 两条不同的对象。混在一张表里会让「这段内容到底在 system 还是 user」看不出来。
 *
 * @module dsh-prompt-scope/client/components/InstructionPreview
 */
import { useCallback } from "react";
import type { ReactNode } from "react";
import { previewInstructions } from "../api.ts";
import type { InstructionPreviewResult, Translate } from "../types.ts";
import { Button, Loading, Modal, copyText, failureText, useAsync, useToast } from "./shared.tsx";

/** 指令分段动作的中文/英文标签。 */
function actionLabel(t: Translate, action: "set" | "replace" | "remove"): string {
	switch (action) {
		case "set":
			return t("instructions.action.set");
		case "replace":
			return t("instructions.action.replace");
		case "remove":
			return t("instructions.action.remove");
	}
}

/** 指令预览弹窗。 */
export function InstructionPreview(props: {
	t: Translate;
	open: boolean;
	onClose: () => void;
	sessionId: string;
}): ReactNode {
	const { t, open, onClose, sessionId } = props;
	const [toast, showToast] = useToast();
	const load = useCallback(async (): Promise<InstructionPreviewResult | undefined> => {
		if (!open) return undefined;
		const result = await previewInstructions(sessionId);
		if (!result.ok) throw new Error(failureText(result, t));
		return result;
	}, [open, sessionId, t]);
	const state = useAsync(load, [load]);

	const copyAll = (): void => {
		const data = state.data;
		if (data === undefined) return;
		const text = data.messages.map((message) => message.text).join("\n\n");
		copyText(text).then(
			() => showToast(t("copied")),
			() => showToast(t("copyFailed")),
		);
	};

	return (
		<Modal
			open={open}
			title={t("instructions.title")}
			onClose={onClose}
			footer={(
				<>
					<Button onClick={state.reload} disabled={state.loading}>{t("preview.refresh")}</Button>
					<Button variant="primary" onClick={copyAll} disabled={state.data === undefined || state.data.messages.length === 0}>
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
						{state.data.messages.length === 0 ? (
							<div className="dps-empty">{t("instructions.empty")}</div>
						) : (
							<>
								<div className="dps-previewMeta">
									<span>{t("instructions.summary", {
										messages: state.data.messages.length,
										files: state.data.files.length,
									})}</span>
									<span>{t("preview.totalTokens", { tokens: state.data.tokens })}</span>
									<span>{t("preview.totalChars", { chars: state.data.chars })}</span>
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
									<h4 className="dps-subTitle">{t("instructions.messages")}</h4>
									<div className="dps-sectionList">
										{state.data.messages.map((message, index) => (
											<details
												key={`instruction-message:${String(index)}`}
												className="dps-sectionRow"
												open={index === state.data!.messages.length - 1}
											>
												<summary className="dps-sectionHead">
													<span className="dps-sectionName">
														{t("instructions.message", { index: index + 1 })}
													</span>
													<span className="dps-sectionMeta">
														<span>{message.sections.map((section) => `${actionLabel(t, section.action)} ${section.displayPath}`).join(" · ")}</span>
														<span>{t("preview.chars")}: {String(message.chars)}</span>
													</span>
												</summary>
												<pre className="dps-sectionText">{message.text}</pre>
											</details>
										))}
									</div>
								</div>
							</>
						)}
					</div>
				)}
				{toast === undefined ? null : <div className="dps-toast">{toast}</div>}
			</div>
		</Modal>
	);
}
