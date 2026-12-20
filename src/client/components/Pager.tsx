/**
 * 列表分页控件：页码、上一页/下一页、每页条数与跳页输入。
 *
 * 作用域列表与 Skills 市场共用同一套控件与样式（`dps-scopePager*`），
 * 避免两处分页交互、页码省略规则和每页条数选项各自演化。
 *
 * @module dsh-prompt-scope/client/components/Pager
 */
import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { PAGER_PAGE_SIZES, buildPages, clampPage } from "../pager.ts";
import type { Translate } from "../types.ts";

/** 分页控件属性。 */
export interface PagerProps {
	/** 当前页（1 起）。 */
	page: number;
	/** 总页数（至少 1；为 1 时控件不渲染）。 */
	totalPages: number;
	/** 每页条数。 */
	pageSize: number;
	/** 翻页回调；传入的值已收敛在 1..totalPages。 */
	onPageChange: (page: number) => void;
	/** 每页条数变化回调；未提供时不显示每页条数选择。 */
	onPageSizeChange?: (pageSize: number) => void;
	/** 每页条数选项；缺省为 10 / 20 / 50。 */
	pageSizeOptions?: readonly number[];
	/** 翻译函数。 */
	t: Translate;
}

/** 共享分页控件。 */
export function Pager(props: PagerProps): ReactNode {
	const { t, pageSize, onPageChange, onPageSizeChange } = props;
	const totalPages = Math.max(1, Math.trunc(props.totalPages));
	const currentPage = clampPage(props.page, totalPages);
	const [jump, setJump] = useState(String(currentPage));
	useEffect(() => {
		setJump(String(currentPage));
	}, [currentPage]);

	const pages = useMemo(() => buildPages(currentPage, totalPages), [currentPage, totalPages]);
	if (totalPages <= 1) return null;

	const goToPage = (target: number): void => {
		onPageChange(clampPage(target, totalPages));
	};
	const commitJump = (): void => {
		if (jump.trim() === "" || !Number.isFinite(Number(jump))) {
			setJump(String(currentPage));
			return;
		}
		goToPage(Number(jump));
	};
	const options = props.pageSizeOptions ?? PAGER_PAGE_SIZES;

	return (
		<div className="dps-scopePager">
			<button
				type="button"
				className="dps-scopePagerBtn"
				disabled={currentPage <= 1}
				aria-label={t("pager.prevPage")}
				title={t("pager.prevPage")}
				onClick={() => goToPage(currentPage - 1)}
			>
				‹
			</button>
			{pages.map((item, index) => typeof item === "number" ? (
				<button
					key={item}
					type="button"
					className={item === currentPage ? "dps-scopePagerBtn dps-scopePagerBtnOn" : "dps-scopePagerBtn"}
					aria-current={item === currentPage ? "page" : undefined}
					onClick={() => goToPage(item)}
				>
					{item}
				</button>
			) : (
				<span key={`gap-${index}`} className="dps-scopePagerGap">…</span>
			))}
			<button
				type="button"
				className="dps-scopePagerBtn"
				disabled={currentPage >= totalPages}
				aria-label={t("pager.nextPage")}
				title={t("pager.nextPage")}
				onClick={() => goToPage(currentPage + 1)}
			>
				›
			</button>
			{onPageSizeChange === undefined ? null : (
				<span className="dps-scopePagerSize">
					<select
						className="dps-select dps-scopePageSize"
						aria-label={t("pager.rowsPerPage")}
						value={pageSize}
						onChange={(event) => onPageSizeChange(Number(event.target.value))}
					>
						{options.map((size) => <option key={size} value={size}>{size}</option>)}
					</select>
					{t("pager.rowsPerPage")}
				</span>
			)}
			<span className="dps-scopePagerJump">
				{t("pager.jumpTo")}
				<input
					className="dps-input dps-scopeJumpInput"
					type="number"
					min={1}
					max={totalPages}
					value={jump}
					aria-label={t("pager.jumpTo")}
					onChange={(event) => setJump(event.target.value)}
					onBlur={commitJump}
					onKeyDown={(event) => {
						if (event.key === "Enter") commitJump();
					}}
				/>
				{t("pager.page")}
			</span>
		</div>
	);
}
