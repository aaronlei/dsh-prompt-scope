/**
 * 指令来源表测试：DSH 默认从哪里读 AGENTS.md / CLAUDE.md。
 *
 * 期望值取自 `@deepseek-ai/dsh-agent-instructions`：
 *   config.ts 的 DEFAULT_INSTRUCTION_FILE_CANDIDATES / DEFAULT_LOCAL_INSTRUCTION_FILE_CANDIDATES、
 *   files.ts 的 discoverInstructionFiles（两条用户级根 → 仓库根到 cwd 逐层）、
 *   state.ts 的 touchedPaths 动态补读。
 *
 * 编号约束见 `docs/development-guide.md` §3.1 与 §2.4：这里是**读取序号**（1、2、3…），
 * 既不是技能来源的 `rank`（100 起），也不是 system prompt 的「顺序值」。
 *
 * 运行：node --test test/instruction-roots.test.mjs（或 pnpm test）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { instructionSourceList } from "../src/runtime/instruction-roots.ts";
import { en, zh } from "../src/client/locale.ts";

/** 临时设置环境变量并还原。 */
function withEnv(values, fn) {
	const originals = {};
	for (const [key, value] of Object.entries(values)) {
		originals[key] = process.env[key];
		process.env[key] = value;
	}
	try {
		fn();
	}
	finally {
		for (const [key, original] of Object.entries(originals)) {
			if (original === undefined) delete process.env[key];
			else process.env[key] = original;
		}
	}
}

/** 断言一条文案引用在中英字典里都存在且占位符齐全；返回中文文案。 */
function assertLocalizedText(value, label) {
	assert.ok(value !== undefined, `${label} 缺少文案`);
	if (typeof value === "string") {
		assert.ok(value.trim() !== "", `${label} 不能为空`);
		return value;
	}
	assert.equal(typeof value.key, "string", `${label}.key 必须是字符串`);
	for (const [lang, dict] of [["zh", zh], ["en", en]]) {
		const template = dict[value.key];
		assert.equal(typeof template, "string", `${label}.key=${value.key} 在 ${lang} 字典中缺失`);
		const params = value.params ?? {};
		for (const [, name] of template.matchAll(/\{(\w+)\}/g)) {
			assert.ok(name in params, `${label}.key=${value.key} 的 ${lang} 文案缺少参数 ${name}`);
		}
	}
	return zh[value.key];
}

/** 断言一行来源字段完整：要么有真实路径，要么说明为什么没有。 */
function assertSourceShape(source) {
	assert.equal(typeof source.source, "string", "source.source 必须是字符串");
	assert.ok(source.source.trim() !== "", "source.source 不能为空");
	assert.equal(typeof source.step, "number", `${source.source}.step 必须是数字`);
	assert.ok(Number.isInteger(source.step) && source.step >= 1, `${source.source}.step 必须是 1 起的整数`);
	assert.ok(assertLocalizedText(source.path, `${source.source}.path`).trim() !== "", `${source.source}.path 不能为空`);
	assert.ok(assertLocalizedText(source.note, `${source.source}.note`).trim() !== "", `${source.source} 缺少说明`);
	assert.ok(Array.isArray(source.files) && source.files.length > 0, `${source.source} 应说明读取哪些文件名`);
	assert.ok(["host", "plugin"].includes(source.owner), `${source.source}.owner 只能是 host 或 plugin`);
	const hasReal = typeof source.resolvedPath === "string" && source.resolvedPath.startsWith("/");
	let hasReason = false;
	if (source.unresolved !== undefined) {
		hasReason = assertLocalizedText(source.unresolved, `${source.source}.unresolved`).trim() !== "";
	}
	assert.ok(hasReal || hasReason, `${source.source} 既没有真实路径也没有说明原因`);
	if (hasReal) assert.equal(typeof source.exists, "boolean", `${source.source} 的真实路径要标注是否存在`);
}

test("instructionSourceList: 覆盖 DSH 读取的位置与本插件补充目录", () => {
	const sources = instructionSourceList();
	assert.deepEqual(
		sources.map((source) => source.source),
		["user-dsh", "user-agents", "project", "session-nested", "plugin-extra"],
	);
	for (const source of sources) assertSourceShape(source);
	// 只有最后一项是本插件补充的，其余都是 DSH 自己的读取路径。
	assert.deepEqual(
		sources.filter((source) => source.owner === "plugin").map((source) => source.source),
		["plugin-extra"],
	);
});

test("instructionSourceList: 读取序号是 1 起的连续整数，按顺序升序", () => {
	const steps = instructionSourceList().map((source) => source.step);
	assert.deepEqual(steps, [1, 2, 3, 4, 5], "读取序号应是 1 起的连续整数");
	assert.deepEqual(steps, [...steps].sort((left, right) => left - right), "来源表必须按读取序号升序");
});

test("instructionSourceList: 编号不复用技能 rank 或系统提示词顺序值", () => {
	// 回归：曾用 100/110/200/210/250/300，与技能 rank 的 100..600 撞值，
	// 也和「顺序值」0/3050/10200 的用词混淆。指令文件只有 1 起的读取序号。
	for (const step of instructionSourceList().map((source) => source.step)) {
		assert.ok(Number.isInteger(step) && step >= 1 && step <= 10, `读取序号必须是 1..10 的小整数，实际 ${String(step)}`);
	}
});

test("instructionSourceList: 文件名候选与宿主默认一致", () => {
	const table = Object.fromEntries(instructionSourceList().map((source) => [source.source, source]));
	assert.deepEqual(table["user-dsh"].files, ["AGENTS.md"], "用户级只认 AGENTS.md");
	assert.deepEqual(table["user-agents"].files, ["AGENTS.md"], "共享 agents 根只认 AGENTS.md");
	assert.deepEqual(
		table.project.files,
		["AGENTS.md", "CLAUDE.md", "AGENTS.local.md", "CLAUDE.local.md"],
		"项目链：基础候选在前，.local 覆盖层在后",
	);
	assert.deepEqual(
		table["session-nested"].files,
		table.project.files,
		"会话内动态补读沿用同一组候选",
	);
	assert.deepEqual(table["plugin-extra"].files, ["AGENTS.md", "CLAUDE.md"], "插件补充目录只读这两个文件");
});

test("instructionSourceList: 项目级与会话内来源不给固定绝对路径", () => {
	const table = Object.fromEntries(instructionSourceList().map((source) => [source.source, source]));
	assert.equal(table.project.resolvedPath, undefined, "project 不应给出固定绝对路径");
	assert.match(assertLocalizedText(table.project.unresolved, "project.unresolved"), /cwd/, "project 应说明随会话 cwd 解析");
	assert.equal(table["session-nested"].resolvedPath, undefined, "动态来源不应给出固定绝对路径");
	assert.match(assertLocalizedText(table["session-nested"].unresolved, "session-nested.unresolved"), /会话/, "动态来源应说明只在会话内解析");
});

test("instructionSourceList: 用户级两条根按 $DSH_HOME / $DSH_AGENTS_HOME 解析", () => {
	withEnv({ DSH_HOME: "/tmp/pscope-dsh-home", DSH_AGENTS_HOME: "/tmp/pscope-agents-home" }, () => {
		const table = Object.fromEntries(instructionSourceList().map((source) => [source.source, source]));
		assert.equal(table["user-dsh"].resolvedPath, "/tmp/pscope-dsh-home/AGENTS.md");
		assert.equal(table["user-agents"].resolvedPath, "/tmp/pscope-agents-home/AGENTS.md");
	});
});

test("instructionSourceList: 插件补充目录说明由配置与用户设置决定", () => {
	const plugin = instructionSourceList().find((source) => source.source === "plugin-extra");
	assert.ok(plugin !== undefined, "缺少 plugin-extra 一行");
	assert.match(assertLocalizedText(plugin.path, "plugin-extra.path"), /extraAgentsRoots/, "符号写法应指向 extraAgentsRoots");
	assert.match(assertLocalizedText(plugin.unresolved, "plugin-extra.unresolved"), /指令文件目录/, "应引导到下方的追加目录列表");
});

test("instructionSourceList: 全部来源文案都有中英双语，英文不含中文", () => {
	for (const source of instructionSourceList()) {
		for (const value of [source.path, source.note, source.unresolved]) {
			if (value === undefined) continue;
			assert.equal(typeof value, "object", `${source.source} 应下发文案引用`);
			assertLocalizedText(value, source.source);
			assert.doesNotMatch(en[value.key], /[\u4e00-\u9fff]/, `英文文案 ${value.key} 不应含中文`);
		}
	}
});
