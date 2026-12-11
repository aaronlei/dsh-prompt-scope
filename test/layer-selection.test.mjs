/**
 * 作用域层编辑器的纯选择判定测试。
 *
 * 覆盖「跟随 / 本层覆盖」两种来源共用的判定：
 *   - `disabled` 恒优先（与运行时 `merge.ts` 同语义）；
 *   - `mode === "only"` 时只认名单内的项，空名单表示全部停用；
 *   - 工具判定要先过 server，再看工具级禁用；
 *   - 影响范围比较用的路径归一化只去尾部斜杠。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { isServerOn, isSkillOn, isToolOn, normalizePath } from "../src/client/layer-selection.ts";

/** 技能选择。 */
function skills(overrides = {}) {
	return { mode: "all", enabled: [], disabled: [], ...overrides };
}

/** MCP 选择。 */
function mcp(overrides = {}) {
	return { mode: "all", servers: [], disabled: [], disabledTools: {}, ...overrides };
}

test("isSkillOn: all 模式全部启用，disabled 仍优先", () => {
	assert.equal(isSkillOn(skills(), "alpha"), true, "all 模式默认启用");
	assert.equal(isSkillOn(skills({ disabled: ["alpha"] }), "alpha"), false, "disabled 优先于 all 模式");
	assert.equal(isSkillOn(skills({ disabled: ["alpha"] }), "beta"), true, "只禁用命中的技能");
});

test("isSkillOn: only 模式只启用名单内的项，空名单表示全部停用", () => {
	assert.equal(isSkillOn(skills({ mode: "only", enabled: ["alpha"] }), "alpha"), true);
	assert.equal(isSkillOn(skills({ mode: "only", enabled: ["alpha"] }), "beta"), false);
	assert.equal(isSkillOn(skills({ mode: "only", enabled: [] }), "alpha"), false, "空白名单不得回落成全部启用");
	assert.equal(
		isSkillOn(skills({ mode: "only", enabled: ["alpha"], disabled: ["alpha"] }), "alpha"),
		false,
		"同一项同时出现在两份名单时 disabled 优先",
	);
});

test("isServerOn: all / only 与 disabled 优先", () => {
	assert.equal(isServerOn(mcp(), "github"), true);
	assert.equal(isServerOn(mcp({ disabled: ["github"] }), "github"), false);
	assert.equal(isServerOn(mcp({ mode: "only", servers: ["github"] }), "github"), true);
	assert.equal(isServerOn(mcp({ mode: "only", servers: ["github"] }), "filesystem"), false);
	assert.equal(isServerOn(mcp({ mode: "only", servers: [] }), "github"), false, "空名单表示全部停用");
});

test("isToolOn: server 停用时工具一并停用，否则看工具级禁用", () => {
	const enabled = mcp();
	assert.equal(isToolOn(enabled, "github", "list"), true);
	assert.equal(isToolOn(mcp({ disabled: ["github"] }), "github", "list"), false, "server 停用后工具不可见");
	assert.equal(
		isToolOn(mcp({ mode: "only", servers: ["github"] }), "github", "list"),
		true,
		"server 在白名单内时工具默认启用",
	);
	assert.equal(
		isToolOn(mcp({ disabledTools: { github: ["list"] } }), "github", "list"),
		false,
		"工具级禁用生效",
	);
	assert.equal(
		isToolOn(mcp({ disabledTools: { github: ["list"] } }), "github", "create"),
		true,
		"未禁用的工具不受影响",
	);
});

test("normalizePath: 只去尾部斜杠，空值归一为空串", () => {
	assert.equal(normalizePath(undefined), "");
	assert.equal(normalizePath(""), "");
	assert.equal(normalizePath("/work/demo/"), "/work/demo");
	assert.equal(normalizePath("/work/demo///"), "/work/demo");
	assert.equal(normalizePath("  /work/demo/  "), "/work/demo", "先 trim 再去尾部斜杠");
	assert.equal(normalizePath("/"), "", "根目录去斜杠后为空，与其他空值一致");
});
