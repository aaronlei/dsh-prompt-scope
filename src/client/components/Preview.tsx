/**
 * 保存前提示词预览。
 *
 * 数据来自 Host 按当前草稿的装配结果（`preview.prompt`），UI 不做本地推断：按装配顺序展示
 * 段落名、order、来源、字数与 token 估算，并给出渲染全文与一键复制。既可用于会话面板
 * （`sessionId` + 草稿 planId/overrides），也可用于人设档案（`promptId` / `append`）。
 *
 * @module dsh-prompt-scope/client/components/Preview
 */
import { useCallback, useState } from "react";
import type { ReactNode } from "react";
import { previewPrompt } from "../api.ts";
import type { PreviewResult, Translate } from "../types.ts";
import { Button, ExpandButton, Loading, Modal, Toast, copyText, failureText, useAsync, useToast } from "./shared.tsx";

/** 预览弹窗 props。 */
export interface PreviewProps {
	/** 取文案。 */
	t: Translate;
	/** 弹窗开关。 */
	open: boolean;
	/** 关闭回调。 */
	onClose: () => void;
	/** 按会话预览（与 `promptId` 二选一）。 */
	sessionId?: string;
	/** 按人设档案预览。 */
	promptId?: string;
	/** 额外追加的预览文本。 */
	append?: string;
	/** 标题里的对象名，便于区分。 */
	subject?: string;
	/** 未保存的能力方案：保存后才会生效。 */
	planId?: string;
	/** 未保存的人设档案：保存后才会生效；null 表示跟随上层（会话层不指定）。 */
	draftPromptId?: string | null;
	/** 未保存的会话覆盖项。 */
	overrides?: Record<string, unknown>;
	/** 草稿里打开的项目 MCP server：预览时临时连接，使其 MCP 段出现在结果里。 */
	projectMcp?: readonly string[];
	/** 层预演：作用域（global / workspace），与 sessionId / promptId 三选一。 */
	scope?: "global" | "workspace";
	/** 层预演：作用域层 key；workspace 可省略、由 cwd 推导。 */
	layerKey?: string;
	/** 层预演：解析项目级来源的 cwd。 */
	cwd?: string;
}

/** 单段落来源徽标：本插件注入的段落标注可编辑来源。 */
function sourceLabel(t: Translate, source: string, readOnly: boolean | undefined): string {
	return readOnly === true ? source : `${source} · ${t("preview.pluginSection")}`;
}

/** 段落表：名称/顺序/来源/字数/token。 */
function SectionTable(props: { t: Translate; sections: PreviewResult["sections"] }): ReactNode {
	const { t, sections } = props;
	if (sections.length === 0) return <div className="dps-muted">{t("preview.emptySections")}</div>;
	return (
		<div className="dps-tableWrap">
			<table className="dps-table">
				<thead>
					<tr>
						<th title={t("preview.orderHint")}>{t("preview.order")}</th>
						<th>{t("preview.section")}</th>
						<th>{t("preview.source")}</th>
						<th>{t("preview.chars")}</th>
						<th>{t("preview.tokens")}</th>
					</tr>
				</thead>
				<tbody>
					{sections.map((section, index) => (
						<tr key={`${index}-${section.name}`}>
							<td className="dps-mono">{section.order === undefined ? "—" : String(section.order)}</td>
							<td>
								<span className="dps-sectionName">{section.name}</span>
								{section.chars === 0 ? (
									<span className="dps-faint" title={t("preview.emptyNowHint")}> · {t("preview.emptyNow")}</span>
								) : null}
								{section.enabled === false ? <span className="dps-faint"> · {t("preview.disabled")}</span> : null}
							</td>
							<td title={section.source.startsWith("plugin:") ? t("preview.pluginSourceHint") : undefined}>
								{sourceLabel(t, section.source, section.readonly)}
							</td>
							<td className="dps-mono">{String(section.chars)}</td>
							<td className="dps-mono">{String(section.tokens)}</td>
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}

/** 段落文本明细（Host 返回 text 时才展示，最多逐段显示）。 */
function SectionTexts(props: { t: Translate; sections: PreviewResult["sections"] }): ReactNode {
	const withText = props.sections.filter((section) => section.text !== undefined);
	if (withText.length === 0) return null;
	return (
		<div className="dps-sectionList">
			{withText.map((section, index) => (
				<div
					key={`${index}-${section.name}`}
					className={section.enabled === false ? "dps-sectionRow dps-sectionRowOff" : "dps-sectionRow"}
				>
					<div className="dps-sectionHead">
						<span className="dps-sectionName">{section.name}</span>
						<span className="dps-sectionMeta">
							<span>#{section.order === undefined ? "—" : String(section.order)}</span>
							<span>{section.source}</span>
							<span>{props.t("preview.chars")}: {String(section.chars)}</span>
						</span>
					</div>
					{section.text === ""
						? <div className="dps-muted">{props.t("preview.emptyNow")}</div>
						: <pre className="dps-sectionText">{section.text}</pre>}
				</div>
			))}
		</div>
	);
}

/** 预览弹窗。 */
export function Preview(props: PreviewProps): ReactNode {
	const { t, open, onClose, sessionId, promptId, append, planId, draftPromptId, overrides, projectMcp, scope, layerKey, cwd } = props;
	const [toast, showToast] = useToast();
	const load = useCallback(async (): Promise<PreviewResult | undefined> => {
		if (!open) return undefined;
		const result = await previewPrompt({
			...(sessionId === undefined ? {} : { sessionId }),
			...(promptId === undefined ? {} : { promptId }),
			...(append === undefined ? {} : { append }),
			...(planId === undefined ? {} : { planId }),
			...(draftPromptId === undefined ? {} : { draftPromptId }),
			...(overrides === undefined ? {} : { overrides }),
			...(projectMcp === undefined ? {} : { projectMcp }),
			...(scope === undefined ? {} : { scope }),
			...(layerKey === undefined ? {} : { key: layerKey }),
			...(cwd === undefined ? {} : { cwd }),
		});
		if (!result.ok) throw new Error(failureText(result, t));
		return result;
	}, [open, sessionId, promptId, append, planId, draftPromptId, overrides, projectMcp, scope, layerKey, cwd, t]);
	const state = useAsync(load, [load]);
	// 段落清单动辄几十行，默认收起，让「渲染全文」直接露出来；逐段文本同理。
	const [sectionsOpen, setSectionsOpen] = useState(false);
	const [textsOpen, setTextsOpen] = useState(false);
	const title = props.subject === undefined ? t("preview.title") : `${t("preview.title")} — ${props.subject}`;

	const copyRendered = (): void => {
		const rendered = state.data?.rendered;
		if (rendered === undefined) return;
		copyText(rendered).then(
			() => showToast(t("copied")),
			() => showToast(t("copyFailed")),
		);
	};

	return (
		<Modal
			open={open}
			title={title}
			onClose={onClose}
			className="dps-modalPreview"
			footer={(
				<>
					<Button onClick={state.reload} disabled={state.loading}>{t("preview.refresh")}</Button>
					<Button variant="primary" onClick={copyRendered} disabled={state.data === undefined}>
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
						{state.data.note === undefined ? null : <div className="dps-hint">{state.data.note}</div>}
						{state.data.mode === "session" ? <div className="dps-hint">{t("preview.sessionDynamicHint")}</div> : null}
						{state.data.unsaved === true ? <div className="dps-hint">{t("preview.unsavedLayer")}</div> : null}
						<div className="dps-previewMeta">
							<span className="dps-previewStat">{t("preview.summary", { count: state.data.sections.length, tokens: state.data.tokens })}</span>
							<span className="dps-previewStat">{t("preview.totalTokens", { tokens: state.data.tokens })}</span>
							<span className="dps-previewStat">{t("preview.totalChars", { chars: state.data.chars ?? state.data.totalChars ?? 0 })}</span>
						</div>
						<div>
							<div className="dps-subTitleRow">
								<h4 className="dps-subTitle">{t("preview.sectionList")}</h4>
								{state.data.sections.length === 0 ? null : (
									<ExpandButton t={t} open={sectionsOpen} onToggle={() => setSectionsOpen(!sectionsOpen)} />
								)}
							</div>
							{state.data.sections.length === 0 || sectionsOpen
								? <SectionTable t={t} sections={state.data.sections} />
								: null}
						</div>
						<div>
							<h4 className="dps-subTitle">{t("preview.rendered")}</h4>
							<pre className="dps-code">{state.data.rendered === "" ? t("preview.noText") : state.data.rendered}</pre>
						</div>
						{state.data.sections.some((section) => section.text !== undefined) ? (
							<div>
								<div className="dps-subTitleRow">
									<h4 className="dps-subTitle">{t("preview.section")}</h4>
									<ExpandButton t={t} open={textsOpen} onToggle={() => setTextsOpen(!textsOpen)} />
								</div>
								{textsOpen ? <SectionTexts t={t} sections={state.data.sections} /> : null}
							</div>
						) : null}
					</div>
				)}
				<Toast message={toast} />
			</div>
		</Modal>
	);
}
