/**
 * 预览段顺序值（order）契约测试。
 *
 * `preview.prompt` 的两种模式必须同口径：`order` 是 DSH 的**段顺序值**（如独立段 3050），
 * 不是数组下标。宿主不回传该字段时（0.2.2 及更早）省略，界面显示「—」，不得退回下标冒充。
 *
 * 运行：node --test test/preview-order.test.mjs（或 pnpm test）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { previewPrompt } from "../src/runtime/inspect.ts";

/** 最小 runtime 桩件：只提供预览用到的 `context()` 与 `effective()`。 */
function fakeRuntime(sections) {
	return {
		context: () => ({
			systemPrompt: { assemble: async () => ({ sections }) },
		}),
		effective: () => ({ cwd: "/tmp/preview-order", config: { sources: { planId: null } } }),
	};
}

test("preview: 宿主回传 order 时透传真实段顺序值，不用数组下标", async () => {
	const runtime = fakeRuntime([
		{ name: "deployment:persona-prefix", order: 0, text: "P" },
		{ name: "prompt-scope:profile", order: 3050, text: "PROFILE" },
		{ name: "deployment:persona-suffix", order: 10200, text: "S" },
	]);
	const result = await previewPrompt(runtime, undefined, true);
	assert.deepEqual(
		result.sections.map((section) => [section.name, section.order]),
		[
			["deployment:persona-prefix", 0],
			["prompt-scope:profile", 3050],
			["deployment:persona-suffix", 10200],
		],
		"order 必须是段顺序值；下标 0/1/2 会让同一段在两种预览模式下显示不同的数",
	);
});

test("preview: 宿主无 order 字段时省略，不编造下标", async () => {
	const runtime = fakeRuntime([
		{ name: "deployment:persona-prefix", text: "P" },
		{ name: "prompt-scope:profile", text: "PROFILE" },
	]);
	const result = await previewPrompt(runtime, undefined, true);
	for (const section of result.sections) {
		assert.equal(section.order, undefined, `${section.name} 不应得到编造的 order`);
	}
});

test("preview: order 与渲染文本无关，只影响排序元数据", async () => {
	const runtime = fakeRuntime([{ name: "prompt-scope:profile", order: 3050, text: "ONLY" }]);
	const result = await previewPrompt(runtime, undefined, true);
	assert.ok(!result.rendered.includes("3050"), "段顺序值不渲染进提示词文本");
});
