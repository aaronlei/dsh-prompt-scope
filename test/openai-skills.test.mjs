/**
 * OpenAI Agent Skills 标准目录测试：frontmatter 解析、根解析（跨平台 home/codex）、发现与去重。
 *
 * 运行：node --test test/openai-skills.test.mjs（或 pnpm test）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	discoverOpenAiSkills,
	parseFrontmatter,
	projectSkillRoots,
	resetSkillCache,
	resolveSkillRoots,
	toCandidate,
} from "../src/runtime/openai-skills.ts";

/** 临时目录 + 清理。 */
function tempDir() {
	const dir = mkdtempSync(join(tmpdir(), "dsh-pscope-openai-"));
	return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

/** 写一个目录形态技能。 */
function writeSkill(root, name, frontmatter, body = "# body") {
	mkdirSync(join(root, name), { recursive: true });
	writeFileSync(join(root, name, "SKILL.md"), `---\n${frontmatter}\n---\n${body}\n`, "utf8");
}

test("frontmatter: 单行、折叠块与无 frontmatter", () => {
	const single = parseFrontmatter("---\nname: git-commit\ndescription: 提交规范\n---\n# 正文\n第二行");
	assert.equal(single.fields.get("name"), "git-commit");
	assert.equal(single.fields.get("description"), "提交规范");
	assert.equal(single.body, "# 正文\n第二行");

	const folded = parseFrontmatter("---\nname: x\ndescription: >-\n  当用户要求\n  提交代码时使用\n---\nbody");
	assert.equal(folded.fields.get("description"), "当用户要求 提交代码时使用");

	const literal = parseFrontmatter("---\ndescription: |\n  line1\n  line2\n---\nbody");
	assert.equal(literal.fields.get("description"), "line1\nline2");

	const plain = parseFrontmatter("# 没有 frontmatter");
	assert.equal(plain.fields.size, 0);
	assert.equal(plain.body, "# 没有 frontmatter");
});

test("projectSkillRoots: 向上到仓库根逐层收集 .agents/skills", () => {
	const { dir, cleanup } = tempDir();
	try {
		const repo = join(dir, "repo");
		const nested = join(repo, "packages", "app");
		mkdirSync(join(repo, ".git"), { recursive: true });
		mkdirSync(nested, { recursive: true });
		const roots = projectSkillRoots(nested);
		assert.deepEqual(roots.map((root) => root.path), [
			join(nested, ".agents", "skills"),
			join(repo, "packages", ".agents", "skills"),
			join(repo, ".agents", "skills"),
		]);
		assert.ok(roots.every((root) => root.source === "openai-project" && root.rank === 150));
	}
	finally {
		cleanup();
	}
});

test("projectSkillRoots: 无仓库根时只扫 cwd 一层", () => {
	const { dir, cleanup } = tempDir();
	try {
		const nested = join(dir, "plain", "dir");
		mkdirSync(nested, { recursive: true });
		const roots = projectSkillRoots(nested);
		assert.deepEqual(roots.map((root) => root.path), [join(nested, ".agents", "skills")]);
	}
	finally {
		cleanup();
	}
});

test("resolveSkillRoots: 默认不读 Codex 目录、不重复扫 DSH 已覆盖的根", () => {
	const originalHome = process.env.HOME;
	const originalCodex = process.env.CODEX_HOME;
	const { dir, cleanup } = tempDir();
	try {
		process.env.HOME = dir;
		process.env.CODEX_HOME = join(dir, "codex-home");
		// 造出所有"会被误读"的目录
		mkdirSync(join(dir, ".agents", "skills"), { recursive: true });
		mkdirSync(join(dir, ".codex", "skills"), { recursive: true });
		mkdirSync(join(dir, "codex-home", "skills"), { recursive: true });

		const repo = join(dir, "repo");
		mkdirSync(join(repo, ".git"), { recursive: true });
		const roots = resolveSkillRoots({ cwd: repo, extraRoots: [] });
		const paths = roots.map((root) => root.path);

		// 只有项目级逐层根；用户级与 Codex 根都不在默认集合里。
		assert.deepEqual(paths, [join(repo, ".agents", "skills")]);
		assert.ok(!paths.some((p) => p.includes(".codex")), "不应读 ~/.codex/skills");
		assert.ok(!paths.some((p) => p.includes("codex-home")), "不应读 $CODEX_HOME/skills");
		assert.ok(!paths.includes(join(dir, ".agents", "skills")), "不应重复扫 ~/.agents/skills");
		assert.ok(!paths.includes("/etc/codex/skills"), "不应读 /etc/codex/skills");
	}
	finally {
		if (originalHome === undefined) delete process.env.HOME; else process.env.HOME = originalHome;
		if (originalCodex === undefined) delete process.env.CODEX_HOME; else process.env.CODEX_HOME = originalCodex;
		cleanup();
	}
});

test("resolveSkillRoots: 自定义根追加在项目根之后并去重", () => {
	const { dir, cleanup } = tempDir();
	try {
		const repo = join(dir, "repo");
		mkdirSync(join(repo, ".git"), { recursive: true });
		const extra = join(dir, "extra-skills");
		mkdirSync(extra, { recursive: true });
		const roots = resolveSkillRoots({ cwd: repo, extraRoots: [extra, extra] });
		assert.deepEqual(roots.map((r) => [r.path, r.source]), [
			[join(repo, ".agents", "skills"), "openai-project"],
			[extra, "openai-custom"],
		]);
	}
	finally { cleanup(); }
});

test("discoverOpenAiSkills: 目录与平铺形态、非法技能跳过、frontmatter 开关", () => {
	const { dir, cleanup } = tempDir();
	try {
		resetSkillCache();
		const work = join(dir, "work");
		mkdirSync(work, { recursive: true });
		// 用自定义根表达（用户级根由 DSH 提供，插件默认不扫）。
		const userSkills = join(dir, "custom-skills");
		writeSkill(userSkills, "git-commit", "name: git-commit\ndescription: 提交规范", "# 提交正文");
		writeSkill(userSkills, "model-only-off", "name: model-only-off\ndescription: 模型不可用\ndisable-model-invocation: true");
		writeSkill(userSkills, "user-off", "name: user-off\ndescription: 用户不可调用\nuser-invocable: false");
		writeSkill(userSkills, "no-description", "name: no-description");
		writeSkill(userSkills, "Bad_Name", "name: Bad_Name\ndescription: 非法名");
		mkdirSync(join(userSkills, "not-a-skill"), { recursive: true });
		writeFileSync(join(userSkills, "flat-skill.md"), "---\nname: flat-skill\ndescription: 平铺技能\n---\nflat body\n", "utf8");

		const skills = discoverOpenAiSkills({ cwd: work, extraRoots: [userSkills] });
		const byName = new Map(skills.map((skill) => [skill.name, skill]));
		assert.deepEqual([...byName.keys()].sort(), ["flat-skill", "git-commit", "model-only-off", "user-off"]);
		assert.equal(byName.get("git-commit")?.content, "# 提交正文");
		assert.equal(byName.get("git-commit")?.source, "openai-custom");
		assert.equal(byName.get("git-commit")?.path, join(userSkills, "git-commit", "SKILL.md"));
		assert.equal(byName.get("flat-skill")?.content, "flat body");
		assert.equal(byName.get("model-only-off")?.modelInvocable, false);
		assert.equal(byName.get("model-only-off")?.userInvocable, true);
		assert.equal(byName.get("user-off")?.userInvocable, false);
	}
	finally {
		resetSkillCache();
		cleanup();
	}
});

test("discoverOpenAiSkills: 同名跨根按 rank 取项目级，缓存命中后 reset 可刷新", () => {
	const originalHome = process.env.HOME;
	const originalCodex = process.env.CODEX_HOME;
	const { dir, cleanup } = tempDir();
	try {
		process.env.HOME = dir;
		delete process.env.CODEX_HOME;
		resetSkillCache();
		const repo = join(dir, "repo");
		mkdirSync(join(repo, ".git"), { recursive: true });
		const projectSkills = join(repo, ".agents", "skills");
		const userSkills = join(dir, ".agents", "skills");
		writeSkill(projectSkills, "dup", "name: dup\ndescription: 项目版本");
		writeSkill(userSkills, "dup", "name: dup\ndescription: 用户版本");

		const first = discoverOpenAiSkills({ cwd: repo, extraRoots: [userSkills] });
		assert.equal(first.find((skill) => skill.name === "dup")?.description, "项目版本");

		// 缓存期内不重扫。
		writeSkill(projectSkills, "dup", "name: dup\ndescription: 项目版本-改");
		const cached = discoverOpenAiSkills({ cwd: repo, extraRoots: [userSkills] });
		assert.equal(cached.find((skill) => skill.name === "dup")?.description, "项目版本");

		resetSkillCache();
		const refreshed = discoverOpenAiSkills({ cwd: repo, extraRoots: [userSkills] });
		assert.equal(refreshed.find((skill) => skill.name === "dup")?.description, "项目版本-改");
	}
	finally {
		if (originalHome === undefined) delete process.env.HOME;
		else process.env.HOME = originalHome;
		if (originalCodex === undefined) delete process.env.CODEX_HOME;
		else process.env.CODEX_HOME = originalCodex;
		resetSkillCache();
		cleanup();
	}
});

test("toCandidate: 候选形状与资源基准", () => {
	const skill = {
		name: "git-commit",
		description: "提交规范",
		content: "# body",
		path: "/tmp/skills/git-commit/SKILL.md",
		directory: "/tmp/skills/git-commit",
		source: "openai-custom",
		rank: 550,
		modelInvocable: true,
		userInvocable: true,
	};
	const candidate = toCandidate(skill);
	assert.equal(candidate.name, "git-commit");
	assert.equal(candidate.source, "openai-custom");
	assert.equal(candidate.provider, "prompt-scope:skills");
	assert.equal(candidate.rank, 550);
	assert.deepEqual(candidate.invocation, { modelInvocable: true, userInvocable: true });
	assert.deepEqual(candidate.resourceBase, { kind: "directory", path: "/tmp/skills/git-commit" });
});
