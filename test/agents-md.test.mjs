/**
 * AGENTS.md 会话级减法测试：`stripInstructionSections` 的段切分。
 *
 * 宿主把多个指令文件拼进**单个 text block**，段间以 `Instructions from: <displayPath>` 开头
 * （见 dsh-agent-instructions 的 `render.ts#sectionText`）。删除某一份只能按这个前缀切。
 *
 * 运行：node --test test/agents-md.test.mjs（或 pnpm test）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { stripInstructionSections } from "../src/runtime/session-runtime.ts";

const HEAD = "Instructions from: ";

/** 拼一个多文件的指令文本块。 */
function block(files) {
	return files.map(([path, body]) => `${HEAD}${path}\n\n${body}`).join("\n\n");
}

test("移除中间一份，保留其余顺序", () => {
	const text = block([
		["~/.dsh/AGENTS.md", "全局规则"],
		["AGENTS.md", "项目规则"],
		["src/AGENTS.md", "子目录规则"],
	]);
	const out = stripInstructionSections(text, new Set(["AGENTS.md"]));
	assert.ok(!out.includes("Instructions from: AGENTS.md"), "被禁用的段应消失");
	assert.ok(out.includes("全局规则"), "前一段应保留");
	assert.ok(out.includes("子目录规则"), "后一段应保留");
	assert.equal(out.includes("项目规则"), false, "被禁用段正文应消失");
});

test("移除首段与末段", () => {
	const text = block([
		["a.md", "AAA"],
		["b.md", "BBB"],
		["c.md", "CCC"],
	]);
	assert.equal(stripInstructionSections(text, new Set(["a.md"])).includes("AAA"), false);
	assert.ok(stripInstructionSections(text, new Set(["a.md"])).includes("BBB"));
	assert.equal(stripInstructionSections(text, new Set(["c.md"])).includes("CCC"), false);
	assert.ok(stripInstructionSections(text, new Set(["c.md"])).includes("BBB"));
});

test("全部移除后只剩空内容", () => {
	const text = block([["a.md", "AAA"], ["b.md", "BBB"]]);
	const out = stripInstructionSections(text, new Set(["a.md", "b.md"]));
	assert.equal(out.trim(), "");
});

test("无命中时原样返回（引用相等）", () => {
	const text = block([["a.md", "AAA"]]);
	assert.equal(stripInstructionSections(text, new Set(["nope.md"])), text);
	assert.equal(stripInstructionSections(text, new Set()), text);
});

test("保持段内多行正文与空行", () => {
	const text = block([["a.md", "# 标题\n\n第一行\n第二行"], ["b.md", "BBB"]]);
	const out = stripInstructionSections(text, new Set(["b.md"]));
	assert.ok(out.includes("# 标题"));
	assert.ok(out.includes("第一行\n第二行"), "段内换行应保持不变");
});

test("只切命中的那份，不同名的相似路径不受影响", () => {
	const text = block([
		["AGENTS.md", "根"],
		["src/AGENTS.md", "子"],
	]);
	const out = stripInstructionSections(text, new Set(["src/AGENTS.md"]));
	assert.ok(out.includes("根"), "根 AGENTS.md 应保留");
	assert.equal(out.includes("子"), false, "src/AGENTS.md 应移除");
});
