/**
 * Skills 市场条目预览：安装前查看 SKILL.md 原文与技能附带文件。
 *
 * 详情走 `market.detail`（只读，不写入安装目录）；弹层只展示文本，不执行技能内的
 * 任何脚本。条目基础信息（来源、安装次数等）直接取自目录列表，避免重复请求。
 *
 * @module dsh-prompt-scope/client/components/MarketPreview
 */
import { useCallback } from "react";
import type { ReactNode } from "react";
import { market as marketApi } from "../api.ts";
import type { MarketSkillDetail, MarketSkillInfo, SkillMarketSource, Translate } from "../types.ts";
import {
	Badge,
	Button,
	ErrorNotice,
	Loading,
	Modal,
	failureText,
	useAsync,
} from "./shared.tsx";

/** 技能预览弹窗。 */
export function MarketPreview(props: {
	t: Translate;
	open: boolean;
	onClose: () => void;
	source: SkillMarketSource;
	/** 当前预览的条目；`open` 为 false 时为空。 */
	item?: MarketSkillInfo;
}): ReactNode {
	const { t, open, onClose, source, item } = props;
	const itemId = item?.id;
	const load = useCallback(async (): Promise<MarketSkillDetail | undefined> => {
		if (!open || itemId === undefined) return undefined;
		const result = await marketApi.detail({ sourceId: source.id, skillId: itemId });
		if (!result.ok) throw new Error(failureText(result, t));
		return result;
	}, [open, itemId, source.id, t]);
	const state = useAsync(load, [load]);
	const installedHere = item?.installed === true && item.installedSourceId === source.id;

	return (
		<Modal
			open={open}
			title={item === undefined ? "" : `${t("market.preview")} — ${item.name}`}
			subtitle={item?.description}
			className="dps-modalPreview"
			onClose={onClose}
			footer={<Button onClick={onClose}>{t("close")}</Button>}
		>
			<div className="dps-root">
				{state.loading ? <Loading t={t} /> : null}
				{state.error === undefined ? null : (
					<div className="dps-stack">
						<ErrorNotice message={t("loadFailed", { error: state.error })} />
						<Button onClick={state.reload}>{t("retry")}</Button>
					</div>
				)}
				{item === undefined ? null : (
					<div className="dps-stack">
						<div className="dps-rowWrap">
							<Badge tone="brand">{source.name}</Badge>
							{item.origin === undefined ? null : <Badge>{item.origin}</Badge>}
							{item.version === undefined ? null : <Badge>{t("market.version", { version: item.version })}</Badge>}
							{item.installs === undefined ? null : (
								<span className="dps-faint">{t("market.installs", { count: item.installs })}</span>
							)}
							{item.installed === true ? (
								<Badge tone={installedHere ? "ok" : "warn"}>
									{installedHere ? t("market.installedBadge") : t("market.installedElsewhere")}
								</Badge>
							) : null}
						</div>
						{item.path === undefined || item.path === "." ? null : (
							<span className="dps-mono dps-faint">{item.path}</span>
						)}
						{state.data === undefined ? null : (
							<>
								<div>
									<h4 className="dps-subTitle">SKILL.md</h4>
									<pre className="dps-code">{state.data.skillMd}</pre>
								</div>
								<div>
									<h4 className="dps-subTitle">
										{t("market.previewFiles", { count: state.data.files.length })}
									</h4>
									<pre className="dps-code">{state.data.files.join("\n")}</pre>
								</div>
							</>
						)}
					</div>
				)}
			</div>
		</Modal>
	);
}
