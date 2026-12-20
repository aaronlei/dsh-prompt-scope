/**
 * 列表分页纯逻辑：页码序列与边界收敛。
 *
 * 「作用域」与「Skills 市场」两个列表共用，保证页码省略规则、最大/最小页处理
 * 与每页条数选项完全一致；UI 在 `components/Pager.tsx`。
 *
 * @module dsh-prompt-scope/client/pager
 */

/** 分页控件提供的每页条数选项。 */
export const PAGER_PAGE_SIZES = [10, 20, 50] as const;

/** 把页码收敛到 1..totalPages 的整数。 */
export function clampPage(page: number, totalPages: number): number {
	const safeTotal = Math.max(1, Math.trunc(totalPages));
	const value = Number.isFinite(page) ? Math.trunc(page) : 1;
	return Math.min(Math.max(value, 1), safeTotal);
}

/** 分页页码序列：首页、末页、当前页附近，省略处用 … 表示。 */
export function buildPages(current: number, total: number): (number | "…")[] {
	const keep = new Set<number>([1, 2, 3, 4, 5, total - 1, total, current - 2, current - 1, current, current + 1, current + 2]);
	const pages = [...keep].filter((page) => page >= 1 && page <= total).sort((left, right) => left - right);
	const result: (number | "…")[] = [];
	let previous = 0;
	for (const page of pages) {
		if (previous !== 0 && page - previous > 1) result.push("…");
		result.push(page);
		previous = page;
	}
	return result;
}
