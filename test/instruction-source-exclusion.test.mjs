/**
 * 指令来源排除：路径来源判定与按来源裁剪宿主指令段。
 *
 * 基线清单（宿主发现 + 本插件追加目录）里的路径直接查表；会话内动态补读的
 * 子目录文件不在清单里，按 `session-nested` 兜底。排除只做减法：宿主仍读取文件，
 * 本插件在 `agent/pre-step` 注入前把对应段从消息里切掉。
 *
 * 运行：node --test test/instruction-source-exclusion.test.mjs（或 pnpm test）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
	SESSION_NESTED_INSTRUCTION_SOURCE,
	instructionSourceOf,
	isInstructionExcludedBySource,
} from "../src/runtime/instruction-injection.ts";
import { stripInstructionSections } from "../src/runtime/session-runtime.ts";

const HEAD = "Instructions from: ";

/** 宿主基线清单：displayPath → 来源标签。 */
const SOURCE_BY_PATH = new Map([
	["~/.dsh/AGENTS.md", "user-dsh"],
	["~/.agents/AGENTS.md", "user-agents"],
	["AGENTS.md", "project"],
	["src/AGENTS.md", "project"],
]);

/** 拼一条与宿主同形态的多段指令消息。 */
function block(files) {
	return files.map(([path, body]) => `${HEAD}${path}\n\n${body}`).join("\n\n");
}

// 按当前排除名单裁掉消息里的对应段；等价于 pre-step 的判定 + 裁剪组合。
function filterBySource(text, disabledSources) {
	const disabled = new Set(disabledSources);
	const targets = new Set();
	for (const line of text.split("\n")) {
		if (!line.startsWith(HEAD)) continue;
		const path = line.slice(HEAD.length).trim();
		if (isInstructionExcludedBySource(SOURCE_BY_PATH, disabled, path)) targets.add(path);
	}
	return stripInstructionSections(text, targets);
}

test("instructionSourceOf: 基线清单内的路径按表返回来源", () => {
	assert.equal(instructionSourceOf(SOURCE_BY_PATH, "~/.dsh/AGENTS.md"), "user-dsh");
	assert.equal(instructionSourceOf(SOURCE_BY_PATH, "~/.agents/AGENTS.md"), "user-agents");
	assert.equal(instructionSourceOf(SOURCE_BY_PATH, "src/AGENTS.md"), "project");
});

test("instructionSourceOf: 动态补读的子目录路径按 session-nested 兜底", () => {
	assert.equal(SESSION_NESTED_INSTRUCTION_SOURCE, "session-nested");
	assert.equal(instructionSourceOf(SOURCE_BY_PATH, "src/components/AGENTS.md"), "session-nested");
});

test("isInstructionExcludedBySource: 空排除名单不动任何路径", () => {
	assert.equal(isInstructionExcludedBySource(SOURCE_BY_PATH, new Set(), "~/.dsh/AGENTS.md"), false);
	assert.equal(isInstructionExcludedBySource(SOURCE_BY_PATH, new Set(), "src/components/AGENTS.md"), false);
});

test("排除 user-dsh：只裁用户级段，项目段与其它用户级段保留", () => {
	const text = block([
		["~/.dsh/AGENTS.md", "全局规则"],
		["~/.agents/AGENTS.md", "跨工具规则"],
		["AGENTS.md", "项目规则"],
	]);
	const out = filterBySource(text, ["user-dsh"]);
	assert.equal(out.includes("全局规则"), false);
	assert.ok(out.includes("跨工具规则"));
	assert.ok(out.includes("项目规则"));
});

test("排除 project：项目链的每一段都被裁掉", () => {
	const text = block([
		["~/.dsh/AGENTS.md", "全局规则"],
		["AGENTS.md", "仓库规则"],
		["src/AGENTS.md", "子目录规则"],
	]);
	const out = filterBySource(text, ["project"]);
	assert.ok(out.includes("全局规则"));
	assert.equal(out.includes("仓库规则"), false);
	assert.equal(out.includes("子目录规则"), false);
});

test("排除 session-nested：只裁不在基线清单里的动态补读段", () => {
	const text = block([
		["AGENTS.md", "项目规则"],
		["src/components/AGENTS.md", "子目录规则"],
	]);
	const out = filterBySource(text, ["session-nested"]);
	assert.ok(out.includes("项目规则"));
	assert.equal(out.includes("子目录规则"), false);
});

test("多个来源一起排除：命中任一项即裁掉", () => {
	const text = block([
		["~/.dsh/AGENTS.md", "全局规则"],
		["AGENTS.md", "项目规则"],
		["src/components/AGENTS.md", "动态规则"],
	]);
	const out = filterBySource(text, ["user-dsh", "session-nested"]);
	assert.equal(out.includes("全局规则"), false);
	assert.ok(out.includes("项目规则"));
	assert.equal(out.includes("动态规则"), false);
});

test("全部来源被排除：文本裁空且不改动未命中消息", () => {
	const text = block([
		["~/.dsh/AGENTS.md", "全局规则"],
		["AGENTS.md", "项目规则"],
	]);
	assert.equal(filterBySource(text, ["user-dsh", "user-agents", "project"]).trim(), "");

	const untouched = filterBySource(text, ["plugin-extra"]);
	assert.equal(untouched, text, "未命中时应原样返回同一文本");
});
