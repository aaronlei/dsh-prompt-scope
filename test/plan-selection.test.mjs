/**
 * 能力方案编辑器的技能名单纯选择测试。
 *
 * 覆盖：
 *   - 打开已有方案时 `all` 模式按 `disabled` 显示勾选态，`only` 模式按 `enabled` + `disabled`；
 *   - 旧数据没有 `mode` 时按「`enabled` 非空 = 白名单」兜底；
 *   - 保存时 `all` 把未勾选项写入 `disabled`，`only` 写 `enabled`；
 *   - 目录外既有停用项保留，目录为空时原样保留原名单。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { cloneSkills, skillDraftOf, skillSelectionOf } from "../src/client/plan-selection.ts";

/** 技能摘要：判定只需要名称。 */
function skills(...names) {
	return names.map((name) => ({ name }));
}

/** 仅含技能名单的方案形状。 */
function plan(selection, hasMode = true) {
	const { mode, ...rest } = selection;
	return { skills: hasMode ? { mode, ...rest } : rest };
}

test("skillDraftOf: all 模式按 disabled 显示，未排除的技能默认勾选", () => {
	const draft = skillDraftOf(
		plan({ mode: "all", enabled: [], disabled: ["alpha"] }),
		skills("alpha", "beta"),
	);
	assert.equal(draft.skillMode, "all");
	assert.equal(draft.skillPicked.alpha, false, "disabled 中的技能未勾选");
	assert.equal(draft.skillPicked.beta, true, "其余技能默认勾选（未被排除）");
});

test("skillDraftOf: only 模式按 enabled 白名单勾选，disabled 仍优先", () => {
	const draft = skillDraftOf(
		plan({ mode: "only", enabled: ["alpha", "beta", "gamma"], disabled: ["gamma"] }),
		skills("alpha", "beta", "gamma", "delta"),
	);
	assert.equal(draft.skillMode, "only");
	assert.equal(draft.skillPicked.alpha, true);
	assert.equal(draft.skillPicked.beta, true);
	assert.equal(draft.skillPicked.gamma, false, "disabled 优先于 enabled");
	assert.equal(draft.skillPicked.delta, false, "不在白名单内的技能未勾选");
});

test("skillDraftOf: 旧数据缺 mode 时按 enabled 是否非空兜底", () => {
	const legacyOnly = skillDraftOf(
		plan({ enabled: ["alpha"], disabled: [] }, false),
		skills("alpha", "beta"),
	);
	assert.equal(legacyOnly.skillMode, "only");
	assert.equal(legacyOnly.skillPicked.alpha, true);
	assert.equal(legacyOnly.skillPicked.beta, false);

	const legacyAll = skillDraftOf(plan({ enabled: [], disabled: [] }, false), skills("alpha"));
	assert.equal(legacyAll.skillMode, "all");
	assert.equal(legacyAll.skillPicked.alpha, true);
});

test("skillSelectionOf: all 模式把未勾选项写入 disabled，enabled 恒为空", () => {
	const result = skillSelectionOf({
		skillMode: "all",
		skillPicked: { alpha: false, beta: true },
		rawSkills: { mode: "all", enabled: [], disabled: [] },
	}, skills("alpha", "beta"));
	assert.deepEqual(result, { mode: "all", enabled: [], disabled: ["alpha"] });
});

test("skillSelectionOf: all 模式重新勾选会移除既有排除，目录外停用项保留", () => {
	const result = skillSelectionOf({
		skillMode: "all",
		skillPicked: { alpha: true, beta: false },
		rawSkills: { mode: "all", enabled: [], disabled: ["alpha", "legacy"] },
	}, skills("alpha", "beta"));
	assert.deepEqual(result, { mode: "all", enabled: [], disabled: ["legacy", "beta"] });
});

test("skillSelectionOf: only 模式写 enabled，目录内 disabled 由白名单表达，目录外保留", () => {
	const result = skillSelectionOf({
		skillMode: "only",
		skillPicked: { alpha: true, beta: false },
		rawSkills: { mode: "only", enabled: ["beta"], disabled: ["alpha", "legacy"] },
	}, skills("alpha", "beta"));
	assert.deepEqual(result, { mode: "only", enabled: ["alpha"], disabled: ["legacy"] });
});

test("skillSelectionOf: 技能目录为空时原样保留原名单", () => {
	const raw = { mode: "only", enabled: ["alpha"], disabled: ["legacy"] };
	const result = skillSelectionOf({
		skillMode: "all",
		skillPicked: { alpha: false },
		rawSkills: raw,
	}, []);
	assert.deepEqual(result, raw, "目录不可用时不得把已有名单清空");
});

test("cloneSkills: 返回独立副本", () => {
	const source = { mode: "all", enabled: ["a"], disabled: ["b"] };
	const copy = cloneSkills(source);
	assert.deepEqual(copy, source);
	copy.enabled.push("c");
	copy.disabled.push("d");
	assert.deepEqual(source, { mode: "all", enabled: ["a"], disabled: ["b"] });
});
