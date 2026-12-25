/**
 * 技能来源说明测试：每个来源标签都要能说明自己对应哪个目录。
 *
 * 运行：node --test test/host-roots.test.mjs（或 pnpm test）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { hostSkillRoots, skillSourceList, skillSourceLabels, skillSourceRoots } from "../src/runtime/host-roots.ts";
import { en, zh } from "../src/client/locale.ts";

/** 断言一条文案引用在中英字典里都存在且占位符齐全。 */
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

/** 断言一行来源说明字段完整：要么有真实目录，要么说明为什么没有。 */
function assertRootShape(root, label) {
	assert.ok(assertLocalizedText(root.path, `${label}.path`).trim() !== "", `${label}.path 不能为空`);
	assert.equal(root.source, label, `${label}.source 应等于标签名`);
	assert.equal(typeof root.rank, "number", `${label}.rank 必须是数字`);
	assert.ok(assertLocalizedText(root.note, `${label}.note`).trim() !== "", `${label} 缺少说明`);
	const hasReal = typeof root.resolvedPath === "string" && root.resolvedPath.startsWith("/");
	let hasReason = false;
	if (root.unresolved !== undefined) {
		hasReason = assertLocalizedText(root.unresolved, `${label}.unresolved`).trim() !== "";
	}
	assert.ok(hasReal || hasReason, `${label} 既没有真实目录也没有说明原因`);
	if (hasReal) assert.equal(typeof root.exists, "boolean", `${label} 的真实目录要标注是否存在`);
}

test("skillSourceRoots: 面板列出的每个来源标签都有目录说明", () => {
	const table = skillSourceRoots();
	for (const label of skillSourceLabels()) {
		const root = table[label];
		assert.ok(root !== undefined, `来源标签 ${label} 缺少目录说明`);
		assertRootShape(root, label);
	}
});

test("skillSourceList: 返回按 rank 升序的来源数组（技能分组的排序依据）", () => {
	const list = skillSourceList();
	assert.deepEqual(list.map((root) => root.source), skillSourceLabels());
	for (let index = 1; index < list.length; index += 1) {
		assert.ok(list[index - 1].rank <= list[index].rank, "来源列表必须按 rank 升序");
	}
});

test("skillSourceRoots: 覆盖 DSH 侧与插件侧的全部来源", () => {
	const table = skillSourceRoots();
	const expected = [
		"project-dsh",
		"project-agents",
		"custom",
		"user-dsh",
		"user-agents",
		"bundled",
		"openai-project",
		"openai-custom",
		"skill-market",
		"runtime",
	];
	for (const source of expected) {
		assert.ok(table[source] !== undefined, `缺少 ${source} 的目录说明`);
		assertRootShape(table[source], source);
	}
});

test("skillSourceRoots: 项目级来源给出候选写法并说明随会话解析", () => {
	const table = skillSourceRoots();
	for (const source of ["project-dsh", "project-agents", "openai-project"]) {
		const root = table[source];
		assert.ok(assertLocalizedText(root.path, `${source}.path`).includes("/"), `${source} 的候选写法应含路径分隔符`);
		assert.equal(root.resolvedPath, undefined, `${source} 不应给出固定的绝对路径`);
		assert.match(assertLocalizedText(root.unresolved, `${source}.unresolved`), /cwd/, `${source} 应说明随会话 cwd 解析`);
	}
});

test("skillSourceRoots: bundled 说明插件包内置技能，不谎称只有一个目录", () => {
	const root = skillSourceRoots().bundled;
	assert.match(assertLocalizedText(root.note, "bundled.note"), /插件包/, "bundled 应说明内置技能来自插件包");
	assert.match(assertLocalizedText(root.path, "bundled.path"), /DSH_BUNDLED_SKILL_DIR/, "bundled 仍应保留环境变量写法");
});

test("skillSourceRoots: runtime 明确说明没有磁盘目录", () => {
	const root = skillSourceRoots().runtime;
	assert.equal(root.resolvedPath, undefined, "runtime 不应有真实目录");
	assert.match(assertLocalizedText(root.unresolved, "runtime.unresolved"), /目录/, "runtime 应说明没有对应目录");
});

test("hostSkillRoots: 只含 DSH 提供的来源，按 rank 升序", () => {
	const roots = hostSkillRoots();
	assert.deepEqual(
		roots.map((root) => root.source),
		["project-dsh", "project-agents", "runtime", "custom", "user-dsh", "user-agents", "bundled"],
		"应含 DSH 的六个文件系统根与 runtime，按 rank 升序",
	);
	for (const root of roots) assertRootShape(root, root.source);
	// openai-* 是本插件补充的，不属于 DSH 提供的来源。
	assert.ok(!roots.some((root) => root.source.startsWith("openai-")), "不应包含本插件补充的来源");
});

test("skillSourceRoots: rank 取值与 DSH 源码一致", () => {
	const table = skillSourceRoots();
	// 取自 dsh-skill-filesystem 与 dsh-skill 的常量。
	assert.equal(table["project-dsh"].rank, 100);
	assert.equal(table["project-agents"].rank, 200);
	assert.equal(table["custom"].rank, 300);
	assert.equal(table["user-dsh"].rank, 400);
	assert.equal(table["user-agents"].rank, 500);
	assert.equal(table["bundled"].rank, 600);
	// DSH 的 RUNTIME_RANK。
	assert.equal(table.runtime.rank, 250);
	// 本插件 Skills 市场安装目录：在自定义根之后、用户级来源之前。
	assert.equal(table["skill-market"].rank, 450);
	assert.match(table["skill-market"].resolvedPath, /prompt-scope\/skills$/u);
});

test("skillSourceRoots: 整张表按 rank 升序返回", () => {
	const ranks = skillSourceLabels().map((label) => skillSourceRoots()[label].rank);
	const sorted = [...ranks].sort((left, right) => left - right);
	assert.deepEqual(ranks, sorted, "knownSources 必须按 rank 升序");
});

test("hostSkillRoots: $DSH_HOME 与 $DSH_AGENTS_HOME 影响解析出的真实目录", () => {
	const originalDsh = process.env.DSH_HOME;
	const originalAgents = process.env.DSH_AGENTS_HOME;
	try {
		process.env.DSH_HOME = "/tmp/pscope-home-probe";
		process.env.DSH_AGENTS_HOME = "/tmp/pscope-agents-probe";
		const table = skillSourceRoots();
		assert.equal(table["user-dsh"].resolvedPath, "/tmp/pscope-home-probe/skills", "$DSH_HOME 应改变 user-dsh");
		assert.equal(table["user-agents"].resolvedPath, "/tmp/pscope-agents-probe/skills", "$DSH_AGENTS_HOME 应改变 user-agents");
	}
	finally {
		if (originalDsh === undefined) delete process.env.DSH_HOME;
		else process.env.DSH_HOME = originalDsh;
		if (originalAgents === undefined) delete process.env.DSH_AGENTS_HOME;
		else process.env.DSH_AGENTS_HOME = originalAgents;
	}
});

test("skillSourceRoots: 不依赖 $DSH_INSTALL_DIR 也能解析出 custom", () => {
	// 回归：此前把 process.cwd() 当兜底基准，真实 web 实例里 cwd 是用户目录，
	// 导致 custom 恒显示「无法定位」。现在应能通过入口文件/PATH 自行解析。
	const original = process.env.DSH_INSTALL_DIR;
	try {
		delete process.env.DSH_INSTALL_DIR;
		const root = skillSourceRoots().custom;
		assert.ok(root !== undefined, "custom 这一行应始终存在");
		assertRootShape(root, "custom");
		assert.equal(
			typeof root.resolvedPath,
			"string",
			`无 $DSH_INSTALL_DIR 时应仍能解析出 custom，实际：${JSON.stringify(root.unresolved)}`,
		);
	}
	finally {
		if (original !== undefined) process.env.DSH_INSTALL_DIR = original;
	}
});

test("skillSourceRoots: 找不到预设包时给出原因而不是抛错", () => {
	const original = process.env.DSH_INSTALL_DIR;
	try {
		process.env.DSH_INSTALL_DIR = "/nonexistent-install-dir";
		const root = skillSourceRoots().custom;
		assert.ok(root !== undefined, "custom 这一行应始终存在");
		assertRootShape(root, "custom");
	}
	finally {
		if (original === undefined) delete process.env.DSH_INSTALL_DIR;
		else process.env.DSH_INSTALL_DIR = original;
	}
});

test("skillSourceRoots: 全部来源文案都有中英双语，英文不含中文", () => {
	for (const root of skillSourceList()) {
		for (const value of [root.path, root.note, root.unresolved]) {
			if (value === undefined) continue;
			assert.equal(typeof value, "object", `${root.source} 应下发文案引用`);
			assertLocalizedText(value, root.source);
			assert.doesNotMatch(en[value.key], /[\u4e00-\u9fff]/, `英文文案 ${value.key} 不应含中文`);
		}
	}
});
