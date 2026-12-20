/**
 * 共享分页纯逻辑测试：页码省略规则与越界收敛（作用域列表与 Skills 市场共用）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { PAGER_PAGE_SIZES, buildPages, clampPage } from "../src/client/pager.ts";

test("buildPages: 保留首页/末页与当前页附近，省略处用 … 连接", () => {
	assert.deepEqual(buildPages(1, 1), [1]);
	assert.deepEqual(buildPages(1, 5), [1, 2, 3, 4, 5]);
	assert.deepEqual(buildPages(10, 17), [1, 2, 3, 4, 5, "…", 8, 9, 10, 11, 12, "…", 16, 17]);
	assert.deepEqual(buildPages(3, 17), [1, 2, 3, 4, 5, "…", 16, 17]);
	// 末页附近不重复、不越界。
	assert.deepEqual(buildPages(17, 17), [1, 2, 3, 4, 5, "…", 15, 16, 17]);
});

test("clampPage: 收敛到 1..totalPages 的整数", () => {
	assert.equal(clampPage(0, 5), 1);
	assert.equal(clampPage(-3, 5), 1);
	assert.equal(clampPage(99, 5), 5);
	assert.equal(clampPage(2.9, 5), 2);
	assert.equal(clampPage(Number.NaN, 5), 1);
	assert.equal(clampPage(1, 0), 1);
});

test("PAGER_PAGE_SIZES: 沿用作用域列表的 10/20/50", () => {
	assert.deepEqual([...PAGER_PAGE_SIZES], [10, 20, 50]);
});
