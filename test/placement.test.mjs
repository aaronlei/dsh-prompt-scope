/**
 * 三段定制位领域模型测试：默认配置、旧 mode 映射。
 * 运行：node --test test/placement.test.mjs（或 pnpm test）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultPlacement, placementFromLegacyMode } from "../src/placement.ts";

test("placement: 默认三处都不动、独立段不填", () => {
	assert.deepEqual(defaultPlacement(), {
		prefix: { action: "keep", body: "" },
		profile: { enabled: false, body: "" },
		suffix: { action: "keep", body: "" },
	});
});

test("placement: append 正文进独立段，人设位不动", () => {
	assert.deepEqual(placementFromLegacyMode("append", "BODY"), {
		prefix: { action: "keep", body: "" },
		profile: { enabled: true, body: "BODY" },
		suffix: { action: "keep", body: "" },
	});
});

test("placement: replace-prefix/suffix/both 按位 remove，正文始终进独立段", () => {
	assert.deepEqual(placementFromLegacyMode("replace-prefix", "B").prefix, { action: "remove", body: "" });
	assert.deepEqual(placementFromLegacyMode("replace-prefix", "B").suffix, { action: "keep", body: "" });
	assert.deepEqual(placementFromLegacyMode("replace-suffix", "B").prefix, { action: "keep", body: "" });
	assert.deepEqual(placementFromLegacyMode("replace-suffix", "B").suffix, { action: "remove", body: "" });
	const both = placementFromLegacyMode("replace-both", "B");
	assert.equal(both.prefix.action, "remove");
	assert.equal(both.suffix.action, "remove");
	assert.deepEqual(both.profile, { enabled: true, body: "B" });
});

test("placement: 旧值 replace 等同 replace-both，undefined 等同 append", () => {
	assert.deepEqual(placementFromLegacyMode("replace", "B"), placementFromLegacyMode("replace-both", "B"));
	assert.deepEqual(placementFromLegacyMode(undefined, "B"), placementFromLegacyMode("append", "B"));
});
