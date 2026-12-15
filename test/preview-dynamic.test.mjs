/**
 * 预览动态段标注契约测试。
 *
 * 插件按运行时状态提供的段（如 `plugin:ego-browser:rules` 在首次调用 ego_* 前为空串）
 * 必须保留在段落清单里，来源归属到插件而不是 host；预览不臆造内容，当前为空就如实
 * 显示 0 字，由界面标注「当前为空」并说明与配置固化后的差异。
 *
 * 运行：node --test test/preview-dynamic.test.mjs（或 pnpm test）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { previewPrompt, sectionSource } from "../src/runtime/inspect.ts";

/** 最小 runtime 桩件：只提供预览用到的 `context()`。 */
function fakeRuntime(sections) {
	return {
		context: () => ({
			systemPrompt: { assemble: async () => ({ sections }) },
		}),
	};
}

test("sectionSource: plugin:<插件>:<段> 归属到插件，不落成 host", () => {
	assert.equal(sectionSource("plugin:ego-browser:rules"), "plugin:ego-browser");
	assert.equal(sectionSource("plugin:timeline"), "plugin:timeline");
	assert.equal(sectionSource("plugin:"), "plugin");
	assert.equal(sectionSource("timeline:planning"), "host", "非 plugin: 前缀的归属规则不变");
});

test("preview: 当前为空的插件动态段保留元数据，来源为 plugin:<插件名>", async () => {
	const runtime = fakeRuntime([
		{ name: "harness:identity", order: -1000, text: "IDENTITY" },
		{ name: "plugin:ego-browser:rules", order: 60, text: "" },
	]);
	const result = await previewPrompt(runtime, undefined);
	const rules = result.sections.find((section) => section.name === "plugin:ego-browser:rules");
	assert.ok(rules !== undefined, "空文本段也必须出现在段落清单里");
	assert.equal(rules.source, "plugin:ego-browser");
	assert.equal(rules.chars, 0);
	assert.equal(rules.tokens, 0);
	assert.equal(rules.readonly, true);
	assert.ok(!result.rendered.includes("ego-browser"), "空段不臆造文本进渲染结果");

	const identity = result.sections.find((section) => section.name === "harness:identity");
	assert.equal(identity.source, "harness", "既有来源归类不受影响");
	assert.equal(sectionSource("theme:accent"), "host", "未知前缀仍归到 host");
});
