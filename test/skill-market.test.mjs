/**
 * Skills 市场测试：来源规范化、目录发现、安装/卸载与技能发现接入。
 *
 * 远端来源用注入的 fetch 替身模拟 GitHub API 与 skills.sh API，不访问真实网络。
 *
 * 运行：node --test test/skill-market.test.mjs（或 pnpm test）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	SKILL_MARKET_LIMITS,
	SkillMarketSourceError,
	defaultSkillMarkets,
	mergeDefaultSkillMarkets,
	normalizeSkillMarketSource,
	normalizeSkillMarketSources,
	skillMarketId,
} from "../src/skill-market-source.ts";
import { SkillMarketError, SkillMarketService } from "../src/runtime/skill-market.ts";
import { discoverOpenAiSkills, resetSkillCache, resolveSkillRoots } from "../src/runtime/openai-skills.ts";

/** 临时目录 + 清理。 */
function tempDir() {
	const dir = mkdtempSync(join(tmpdir(), "pscope-market-"));
	return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

/** 写一个目录形态技能。 */
function writeSkill(root, dirName, name, description, body = "# body") {
	mkdirSync(join(root, dirName), { recursive: true });
	writeFileSync(join(root, dirName, "SKILL.md"), `---\nname: ${name}\ndescription: ${description}\n---\n${body}\n`, "utf8");
}

/** JSON 响应。 */
function jsonResponse(value, status = 200) {
	return new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
}

/** 文本响应。 */
function textResponse(value, status = 200) {
	return new Response(value, { status, headers: { "content-type": "text/plain" } });
}

/** 断言抛出某个错误码。 */
function throwsCode(fn, code, pattern) {
	assert.throws(fn, (error) => {
		if (code instanceof RegExp) return code.test(String(error?.code ?? error?.message ?? ""));
		assert.equal(error?.code, code, error?.message);
		if (pattern !== undefined) assert.match(error.message, pattern);
		return true;
	});
}

// ---------------------------------------------------------------- 来源规范化

test("normalizeSkillMarketSource: 本地来源规范化为绝对路径并按身份生成稳定 id", () => {
	const { dir, cleanup } = tempDir();
	try {
		const lib = join(dir, "skills-lib");
		mkdirSync(lib);
		const first = normalizeSkillMarketSource({ kind: "local", location: lib });
		assert.equal(first.location, lib);
		assert.equal(first.name, "skills-lib");
		assert.match(first.id, /^market-[0-9a-f]{12}$/u);
		assert.equal(skillMarketId(first), first.id, "id 应由来源身份计算");
		// 改名不改变 id；同一身份重复规范化得到同一 id。
		const renamed = normalizeSkillMarketSource({ kind: "local", location: lib, name: "我的技能库" });
		assert.equal(renamed.id, first.id);
		assert.equal(renamed.name, "我的技能库");
		throwsCode(() => normalizeSkillMarketSource({ kind: "local", location: "relative/path" }), "bad-request",
			/绝对路径/);
		// 保存校验不强制目录存在；目录错误留到目录查询时给出可读提示。
		const missing = normalizeSkillMarketSource({ kind: "local", location: join(dir, "missing") });
		assert.equal(missing.location, join(dir, "missing"));
	}
	finally { cleanup(); }
});

test("normalizeSkillMarketSource: GitHub 仓库支持简写与 /tree/<ref>/<path>", () => {
	const shorthand = normalizeSkillMarketSource({ kind: "github", location: "acme/skills" });
	assert.deepEqual(shorthand, {
		id: shorthand.id,
		kind: "github",
		name: "skills",
		location: "acme/skills",
	});
	const fromUrl = normalizeSkillMarketSource({ kind: "github", location: "https://github.com/acme/skills/tree/v2/skills/demo" });
	assert.equal(fromUrl.location, "acme/skills");
	assert.equal(fromUrl.ref, "v2");
	assert.equal(fromUrl.path, "skills/demo");
	const explicit = normalizeSkillMarketSource({
		kind: "github",
		location: "https://github.com/acme/skills",
		ref: "main",
		path: "./skills//",
	});
	assert.equal(explicit.ref, "main");
	assert.equal(explicit.path, "skills");
	for (const bad of [
		{ kind: "github", location: "https://gitlab.com/acme/skills" },
		{ kind: "github", location: "git@github.com:acme/skills.git" },
		{ kind: "github", location: "acme/skills", ref: "../main" },
		{ kind: "github", location: "acme/skills", path: "../evil" },
		{ kind: "github", location: "acme/skills", path: "/abs" },
	]) {
		throwsCode(() => normalizeSkillMarketSource(bad), "bad-request");
	}
});

test("normalizeSkillMarketSource: skills-sh 市场地址规范化并拒绝凭据/片段/查询", () => {
	const source = normalizeSkillMarketSource({ kind: "skills-sh", location: "https://skills.sh/" });
	assert.equal(source.location, "https://skills.sh");
	assert.equal(source.name, "skills.sh");
	const nested = normalizeSkillMarketSource({ kind: "skills-sh", location: "https://market.example/dsh/skills/" });
	assert.equal(nested.location, "https://market.example/dsh/skills");
	for (const bad of [
		{ kind: "skills-sh", location: "ftp://market.example" },
		{ kind: "skills-sh", location: "https://user:pass@market.example" },
		{ kind: "skills-sh", location: "https://market.example/#frag" },
		{ kind: "skills-sh", location: "https://market.example/?a=1" },
		{ kind: "skills-sh", location: "not a url" },
	]) {
		throwsCode(() => normalizeSkillMarketSource(bad), "bad-request");
	}
});

test("normalizeSkillMarketSources: 去重、上限与未知字段拒绝", () => {
	const one = normalizeSkillMarketSources([
		{ kind: "skills-sh", location: "https://skills.sh" },
		{ kind: "skills-sh", location: "https://skills.sh/" },
		{ kind: "github", location: "acme/skills" },
	]);
	assert.equal(one.length, 2, "同一来源重复添加应去重");
	throwsCode(() => normalizeSkillMarketSources([{ kind: "skills-sh", location: "https://skills.sh", extra: 1 }]), "bad-request",
		/未知字段/);
	throwsCode(() => normalizeSkillMarketSources("not-array"), "bad-request");
	const tooMany = Array.from({ length: SKILL_MARKET_LIMITS.sources + 1 }, (_, index) => ({
		kind: "github",
		location: `acme/skills-${String(index)}`,
	}));
	throwsCode(() => normalizeSkillMarketSources(tooMany), "bad-request", /最多/);
});

test("normalizeSkillMarketSource: 内置远程市场规范为固定地址并带默认名", () => {
	const skillsmp = normalizeSkillMarketSource({ kind: "skills-sh", location: "https://skillsmp.com/skills" });
	assert.equal(skillsmp.location, "https://skillsmp.com");
	assert.equal(skillsmp.name, "SkillsMP");
	const tessl = normalizeSkillMarketSource({ kind: "skills-sh", location: "https://tessl.io/registry" });
	assert.equal(tessl.location, "https://tessl.io");
	assert.equal(tessl.name, "Tessl Registry");
	const tesslApi = normalizeSkillMarketSource({ kind: "skills-sh", location: "https://api.tessl.io" });
	assert.equal(tesslApi.location, "https://tessl.io");
	const sh = normalizeSkillMarketSource({ kind: "skills-sh", location: "https://skills.sh/" });
	assert.equal(sh.location, "https://skills.sh");
	assert.equal(sh.name, "skills.sh");
	const mirror = normalizeSkillMarketSource({ kind: "skills-sh", location: "https://mirror.example.com/market/" });
	assert.equal(mirror.location, "https://mirror.example.com/market");
	assert.equal(mirror.name, "mirror.example.com");

	const defaults = defaultSkillMarkets();
	assert.deepEqual(defaults.map((source) => [source.kind, source.location, source.name]), [
		["skills-sh", "https://skills.sh", "skills.sh"],
		["skills-sh", "https://skillsmp.com", "SkillsMP"],
		["skills-sh", "https://tessl.io", "Tessl Registry"],
	]);
	assert.equal(new Set(defaults.map((source) => source.id)).size, 3);

	const merged = mergeDefaultSkillMarkets([
		defaults[0],
		normalizeSkillMarketSource({ kind: "github", location: "acme/skills" }),
	]);
	assert.deepEqual(merged.map((source) => source.name), ["skills.sh", "skills", "SkillsMP", "Tessl Registry"]);
	assert.deepEqual(mergeDefaultSkillMarkets(merged).map((source) => source.id), merged.map((source) => source.id));
	// 用户保存的平台别名地址算作同一平台，不再重复补默认项。
	const alias = normalizeSkillMarketSource({ kind: "skills-sh", location: "https://tessl.io/registry" });
	assert.deepEqual(mergeDefaultSkillMarkets([alias]).map((source) => source.location), [
		"https://tessl.io",
		"https://skills.sh",
		"https://skillsmp.com",
	]);
});

// ---------------------------------------------------------------- 本地技能库

test("SkillMarketService: 本地库递归发现、顶层平铺与关键字过滤", async () => {
	const { dir, cleanup } = tempDir();
	try {
		const lib = join(dir, "lib");
		writeSkill(lib, "skills/alpha", "alpha-skill", "Alpha description");
		writeSkill(lib, "beta", "beta-skill", "Beta description");
		writeFileSync(join(lib, "flat.md"), "---\nname: flat-skill\ndescription: Flat skill\n---\nbody\n", "utf8");
		mkdirSync(join(lib, "empty-dir"), { recursive: true });
		const dataDir = join(dir, "data");
		mkdirSync(dataDir);
		const service = new SkillMarketService({ dataDir, maxBackups: 5 });
		const source = normalizeSkillMarketSource({ kind: "local", location: lib });
		const catalog = await service.catalog(source);
		assert.deepEqual(catalog.items.map((item) => [item.id, item.name]).sort(), [
			["beta", "beta-skill"],
			["flat.md", "flat-skill"],
			["skills/alpha", "alpha-skill"],
		]);
		assert.ok(catalog.items.every((item) => item.installed === false));
		const filtered = await service.catalog(source, { query: "alpha" });
		assert.deepEqual(filtered.items.map((item) => item.name), ["alpha-skill"]);
	}
	finally { cleanup(); }
});

test("SkillMarketService: 本地安装复制资源、冲突需确认、可卸载", async () => {
	const { dir, cleanup } = tempDir();
	try {
		const lib = join(dir, "lib");
		writeSkill(lib, "alpha", "alpha-skill", "Alpha description");
		writeFileSync(join(lib, "alpha", "ref.md"), "reference\n", "utf8");
		mkdirSync(join(dataDirOf(dir), "skills"), { recursive: true });
		const dataDir = dataDirOf(dir);
		const service = new SkillMarketService({ dataDir, maxBackups: 5 });
		const source = normalizeSkillMarketSource({ kind: "local", location: lib });
		const installed = await service.install(source, "alpha");
		assert.equal(installed.name, "alpha-skill");
		assert.equal(installed.sourceName, source.name);
		assert.ok(existsSync(join(dataDir, "skills", "alpha-skill", "SKILL.md")));
		assert.equal(readFileSync(join(dataDir, "skills", "alpha-skill", "ref.md"), "utf8"), "reference\n");
		assert.deepEqual(service.listInstalled().map((item) => item.name), ["alpha-skill"]);
		const marked = await service.catalog(source);
		assert.equal(marked.items[0].installed, true);
		assert.equal(marked.items[0].installedSourceId, source.id);

		await assert.rejects(
			() => service.install(source, "alpha"),
			(error) => error instanceof SkillMarketError && error.code === "conflict" && /同名技能已安装/.test(error.message),
		);
		await service.install(source, "alpha", { overwrite: true });

		// 安装记录只保留一条，并记录来源。
		const records = JSON.parse(readFileSync(join(dataDir, "skill-installs.json"), "utf8"));
		assert.equal(records.items.length, 1);
		assert.equal(records.items[0].name, "alpha-skill");
		assert.equal(records.items[0].skillId, "alpha");

		await service.uninstall("alpha-skill");
		assert.equal(existsSync(join(dataDir, "skills", "alpha-skill")), false);
		assert.deepEqual(service.listInstalled(), []);
		await assert.rejects(() => service.uninstall("alpha-skill"), (error) => error instanceof SkillMarketError && error.code === "not-found");
	}
	finally { cleanup(); }
});

test("SkillMarketService: 本地技能预览返回 SKILL.md 与文件清单，且不写入安装目录", async () => {
	const { dir, cleanup } = tempDir();
	try {
		const lib = join(dir, "lib");
		writeSkill(lib, "alpha", "alpha-skill", "Alpha description", "# Alpha body");
		writeFileSync(join(lib, "alpha", "ref.md"), "reference\n", "utf8");
		const dataDir = dataDirOf(dir);
		const service = new SkillMarketService({ dataDir, maxBackups: 5 });
		const source = normalizeSkillMarketSource({ kind: "local", location: lib });
		const detail = await service.detail(source, "alpha");
		assert.match(detail.skillMd, /name: alpha-skill/);
		assert.match(detail.skillMd, /# Alpha body/);
		assert.deepEqual(detail.files, ["SKILL.md", "ref.md"]);
		assert.equal(existsSync(join(dataDir, "skills")), false, "预览不应写入安装目录");
		await assert.rejects(() => service.detail(source, "../outside"), (error) => error instanceof SkillMarketError && error.code === "bad-request");
		await assert.rejects(() => service.detail(source, "missing"), (error) => error instanceof SkillMarketError && error.code === "not-found");
	}
	finally { cleanup(); }
});

test("SkillMarketService: 本地安装拒绝路径穿越与非法技能名", async () => {
	const { dir, cleanup } = tempDir();
	try {
		const lib = join(dir, "lib");
		writeSkill(lib, "alpha", "alpha-skill", "Alpha");
		writeFileSync(join(lib, "plain.txt"), "x", "utf8");
		const dataDir = dataDirOf(dir);
		const service = new SkillMarketService({ dataDir, maxBackups: 5 });
		const source = normalizeSkillMarketSource({ kind: "local", location: lib });
		await assert.rejects(() => service.install(source, "../outside"), (error) => error instanceof SkillMarketError && error.code === "bad-request");
		await assert.rejects(() => service.install(source, "plain.txt"), (error) => error instanceof SkillMarketError && error.code === "bad-request");
		await assert.rejects(() => service.uninstall("../alpha-skill"), (error) => error instanceof SkillMarketError && error.code === "bad-request");
	}
	finally { cleanup(); }
});

test("SkillMarketService: 本地扫描跳过符号链接，避免越出库目录", async () => {
	const { dir, cleanup } = tempDir();
	try {
		const lib = join(dir, "lib");
		mkdirSync(lib, { recursive: true });
		const outside = join(dir, "outside");
		writeSkill(outside, "evil", "evil-skill", "Evil");
		symlinkSync(join(outside, "evil"), join(lib, "evil"));
		const dataDir = dataDirOf(dir);
		const service = new SkillMarketService({ dataDir, maxBackups: 5 });
		const source = normalizeSkillMarketSource({ kind: "local", location: lib });
		const catalog = await service.catalog(source);
		assert.deepEqual(catalog.items, [], "符号链接目录不应出现在目录中");
	}
	finally { cleanup(); }
});

// ---------------------------------------------------------------- GitHub 库

test("SkillMarketService: GitHub 仓库按树发现技能并读取 frontmatter，安装目录文件", async () => {
	const { dir, cleanup } = tempDir();
	const calls = [];
	const tree = {
		sha: "tree-sha",
		tree: [
			{ path: "skills/foo/SKILL.md", type: "blob" },
			{ path: "skills/foo/ref.md", type: "blob" },
			{ path: "skills/bar/SKILL.md", type: "blob" },
			{ path: "README.md", type: "blob" },
		],
	};
	const fetchImpl = async (url) => {
		calls.push(String(url));
		const text = String(url);
		if (text.includes("/git/trees/HEAD")) return jsonResponse(tree);
		if (text.endsWith("/skills/foo/SKILL.md")) return textResponse("---\nname: foo-skill\ndescription: Foo desc\n---\nbody");
		if (text.endsWith("/skills/bar/SKILL.md")) return textResponse("---\nname: bar-skill\ndescription: Bar desc\n---\nbody");
		if (text.endsWith("/skills/foo/ref.md")) return textResponse("foo reference");
		return textResponse("not found", 404);
	};
	try {
		const dataDir = dataDirOf(dir);
		const service = new SkillMarketService({ dataDir, maxBackups: 5, fetchImpl });
		const source = normalizeSkillMarketSource({ kind: "github", location: "https://github.com/acme/skills" });
		const catalog = await service.catalog(source);
		assert.deepEqual(catalog.items.map((item) => [item.id, item.name, item.origin]).sort(), [
			["skills/bar", "bar-skill", "acme/skills"],
			["skills/foo", "foo-skill", "acme/skills"],
		]);
		const cachedCalls = calls.length;
		await service.catalog(source);
		assert.equal(calls.length, cachedCalls, "缓存期内应复用仓库树与元数据");
		await service.catalog(source, { refresh: true });
		assert.ok(calls.length > cachedCalls, "refresh 应绕过缓存");

		const installed = await service.install(source, "skills/foo");
		assert.equal(installed.name, "foo-skill");
		assert.equal(readFileSync(join(dataDir, "skills", "foo-skill", "ref.md"), "utf8"), "foo reference");
		const detail = await service.detail(source, "skills/foo");
		assert.match(detail.skillMd, /name: foo-skill/);
		assert.deepEqual(detail.files, ["SKILL.md", "ref.md"]);
		await assert.rejects(() => service.detail(source, "skills/missing"), (error) => error instanceof SkillMarketError && error.code === "not-found");
		await assert.rejects(() => service.install(source, "skills/missing"), (error) => error instanceof SkillMarketError && error.code === "not-found");
	}
	finally { cleanup(); }
});

test("SkillMarketService: GitHub 子目录限定与过大的仓库树给出可读错误", async () => {
	const { dir, cleanup } = tempDir();
	const fetchImpl = async (url) => {
		const text = String(url);
		if (text.includes("truncated")) return jsonResponse({ sha: "x", tree: [], truncated: true });
		if (text.includes("/git/trees/HEAD")) {
			return jsonResponse({
				sha: "x",
				tree: [
					{ path: "packages/a/SKILL.md", type: "blob" },
					{ path: "packages/b/SKILL.md", type: "blob" },
				],
			});
		}
		if (text.endsWith("/packages/a/SKILL.md")) return textResponse("---\nname: a\ndescription: A\n---\nbody");
		if (text.endsWith("/packages/b/SKILL.md")) return textResponse("---\nname: b\ndescription: B\n---\nbody");
		return textResponse("not found", 404);
	};
	try {
		const dataDir = dataDirOf(dir);
		const service = new SkillMarketService({ dataDir, maxBackups: 5, fetchImpl });
		const scoped = normalizeSkillMarketSource({ kind: "github", location: "acme/skills", path: "packages/a" });
		const catalog = await service.catalog(scoped);
		assert.deepEqual(catalog.items.map((item) => item.name), ["a"]);
		const truncated = normalizeSkillMarketSource({ kind: "github", location: "acme/truncated" });
		await assert.rejects(() => service.catalog(truncated), (error) => error instanceof SkillMarketError
			&& error.code === "market-unavailable"
			&& /截断/.test(error.message));
	}
	finally { cleanup(); }
});

// ---------------------------------------------------------------- skills.sh 市场

test("SkillMarketService: skills.sh 榜单、搜索与下载安装", async () => {
	const { dir, cleanup } = tempDir();
	const calls = [];
	const fetchImpl = async (url) => {
		calls.push(String(url));
		const text = String(url);
		if (text.endsWith("/api/skills/all-time/0")) {
			return jsonResponse({
				skills: [{ source: "acme/skills", skillId: "foo", name: "foo", installs: 42 }],
				total: 1,
				hasMore: false,
				page: 0,
			});
		}
		if (text.includes("/api/search?q=foo")) {
			return jsonResponse({
				skills: [{ id: "acme/skills/foo", source: "acme/skills", skillId: "foo", name: "foo", installs: 42 }],
			});
		}
		if (text.endsWith("/api/download/acme/skills/foo")) {
			return jsonResponse({
				hash: "hash-1",
				files: [
					{ path: "SKILL.md", contents: "---\nname: foo-skill\ndescription: Foo desc\n---\nbody" },
					{ path: "scripts/run.sh", contents: "echo hi\n" },
				],
			});
		}
		return textResponse("not found", 404);
	};
	try {
		const dataDir = dataDirOf(dir);
		const service = new SkillMarketService({ dataDir, maxBackups: 5, fetchImpl });
		const source = normalizeSkillMarketSource({ kind: "skills-sh", location: "https://skills.sh" });
		const leaderboard = await service.catalog(source);
		assert.equal(leaderboard.items[0].id, "acme/skills/foo");
		assert.equal(leaderboard.items[0].origin, "acme/skills");
		assert.equal(leaderboard.items[0].installs, 42);
		assert.equal(leaderboard.hasMore, false);
		const search = await service.catalog(source, { query: "foo" });
		assert.deepEqual(search.items.map((item) => item.id), ["acme/skills/foo"]);
		await assert.rejects(() => service.catalog(source, { query: "f" }), (error) => error instanceof SkillMarketError && error.code === "bad-request");

		const installed = await service.install(source, "acme/skills/foo");
		assert.equal(installed.name, "foo-skill");
		assert.equal(readFileSync(join(dataDir, "skills", "foo-skill", "scripts", "run.sh"), "utf8"), "echo hi\n");
		const detail = await service.detail(source, "acme/skills/foo");
		assert.match(detail.skillMd, /name: foo-skill/);
		assert.deepEqual(detail.files, ["SKILL.md", "scripts/run.sh"]);
		const records = JSON.parse(readFileSync(join(dataDir, "skill-installs.json"), "utf8"));
		assert.equal(records.items[0].contentHash, "hash-1");
		// 同名技能已安装，再查目录会标记 installed。
		const again = await service.catalog(source);
		assert.equal(again.items[0].installed, true);
	}
	finally { cleanup(); }
});

test("SkillMarketService: skills.sh 下载拒绝非法路径，站外来源给出不支持提示", async () => {
	const { dir, cleanup } = tempDir();
	const fetchImpl = async (url) => {
		const text = String(url);
		if (text.endsWith("/api/download/acme/skills/evil")) {
			return jsonResponse({ files: [{ path: "../evil.md", contents: "x" }] });
		}
		return jsonResponse({ files: [{ path: "SKILL.md", contents: "---\nname: ok\ndescription: OK\n---\nbody" }] });
	};
	try {
		const service = new SkillMarketService({ dataDir: dataDirOf(dir), maxBackups: 5, fetchImpl });
		const source = normalizeSkillMarketSource({ kind: "skills-sh", location: "https://skills.sh" });
		await assert.rejects(() => service.install(source, "acme/skills/evil"), (error) => error instanceof SkillMarketError
			&& error.code === "bad-request"
			&& /文件路径非法/.test(error.message));
		await assert.rejects(() => service.install(source, "surge.example/foo"), (error) => error instanceof SkillMarketError
			&& error.code === "market-unavailable"
			&& /不是 GitHub 仓库来源/.test(error.message));
	}
	finally { cleanup(); }
});

test("SkillMarketService: SkillsMP 搜索、预览与安装复用 GitHub 技能目录", async () => {
	const { dir, cleanup } = tempDir();
	const calls = [];
	const fetchImpl = async (url) => {
		const text = String(url);
		calls.push(text);
		if (text.startsWith("https://skillsmp.com/api/v1/skills/search")) {
			return jsonResponse({
				success: true,
				data: {
					skills: [
						{
							id: "acme-skills-foo",
							name: "foo",
							author: "acme",
							description: "Foo desc",
							githubUrl: "https://github.com/acme/skills/tree/main/skills/foo",
							skillUrl: "https://skillsmp.com/creators/acme/skills/foo",
							stars: 7,
							updatedAt: 1,
						},
						{ id: "bad", name: "bad", description: "bad", githubUrl: "https://example.com/not-github" },
					],
					pagination: { page: 1, limit: 10, total: 2, totalPages: 1, hasNext: false },
				},
			});
		}
		if (text.includes("/contents/skills/foo?ref=main")) {
			return jsonResponse([
				{ type: "file", name: "SKILL.md", path: "skills/foo/SKILL.md" },
				{ type: "file", name: "ref.md", path: "skills/foo/ref.md" },
			]);
		}
		if (text.endsWith("/skills/foo/SKILL.md")) return textResponse("---\nname: foo-skill\ndescription: Foo desc\n---\nbody");
		if (text.endsWith("/skills/foo/ref.md")) return textResponse("foo reference");
		return textResponse("not found", 404);
	};
	try {
		const dataDir = dataDirOf(dir);
		const service = new SkillMarketService({ dataDir, maxBackups: 5, fetchImpl });
		const source = normalizeSkillMarketSource({ kind: "skills-sh", location: "https://skillsmp.com" });
		const catalog = await service.catalog(source, { query: "foo" });
		assert.match(calls[0], /skillsmp\.com\/api\/v1\/skills\/search\?q=foo/);
		assert.deepEqual(catalog.items.map((item) => [item.name, item.id, item.origin, item.path]), [
			["foo", "https://github.com/acme/skills/tree/main/skills/foo", "acme/skills", "skills/foo"],
		]);
		assert.equal(catalog.total, 2);
		await assert.rejects(() => service.catalog(source), (error) => error instanceof SkillMarketError && error.code === "bad-request");

		const id = catalog.items[0].id;
		const detail = await service.detail(source, id);
		assert.match(detail.skillMd, /name: foo-skill/);
		assert.deepEqual(detail.files, ["SKILL.md", "ref.md"]);
		const installed = await service.install(source, id);
		assert.equal(installed.name, "foo-skill");
		assert.equal(readFileSync(join(dataDir, "skills", "foo-skill", "ref.md"), "utf8"), "foo reference");
	}
	finally { cleanup(); }
});

test("SkillMarketService: Tessl Registry 搜索映射 GitHub 来源并可预览安装", async () => {
	const { dir, cleanup } = tempDir();
	const calls = [];
	const fetchImpl = async (url) => {
		const text = String(url);
		calls.push(text);
		if (text.startsWith("https://api.tessl.io/experimental/search")) {
			return jsonResponse({
				meta: { pagination: { total: 2, pages: 1, number: 1, size: 10 } },
				data: [
					{
						id: "skill-1",
						type: "skill",
						attributes: {
							name: "bar",
							description: "Bar skill",
							sourceUrl: "https://github.com/acme/libs",
							path: "packages/bar/SKILL.md",
							isPrivate: false,
						},
					},
					{
						id: "skill-2",
						type: "skill",
						attributes: {
							name: "secret",
							description: "Secret",
							sourceUrl: "https://github.com/acme/libs",
							path: "SKILL.md",
							isPrivate: true,
						},
					},
				],
			});
		}
		if (text.includes("/contents/packages/bar?ref=HEAD")) {
			return jsonResponse([
				{ type: "file", name: "SKILL.md", path: "packages/bar/SKILL.md" },
				{ type: "file", name: "template.txt", path: "packages/bar/template.txt" },
			]);
		}
		if (text.endsWith("/packages/bar/SKILL.md")) return textResponse("---\nname: bar-skill\ndescription: Bar desc\n---\nbody");
		if (text.endsWith("/packages/bar/template.txt")) return textResponse("template");
		return textResponse("not found", 404);
	};
	try {
		const dataDir = dataDirOf(dir);
		const service = new SkillMarketService({ dataDir, maxBackups: 5, fetchImpl });
		const source = normalizeSkillMarketSource({ kind: "skills-sh", location: "https://tessl.io/registry" });
		const catalog = await service.catalog(source);
		assert.match(calls[0], /api\.tessl\.io\/experimental\/search\?filter%5Btype%5D%5Beq%5D=skill/);
		assert.deepEqual(catalog.items.map((item) => [item.name, item.id, item.origin, item.path]), [
			["bar", "https://github.com/acme/libs/tree/HEAD/packages/bar", "acme/libs", "packages/bar"],
		]);
		assert.equal(catalog.total, 2);

		const id = catalog.items[0].id;
		const detail = await service.detail(source, id);
		assert.match(detail.skillMd, /name: bar-skill/);
		assert.deepEqual(detail.files, ["SKILL.md", "template.txt"]);
		const installed = await service.install(source, id);
		assert.equal(installed.name, "bar-skill");
		assert.equal(readFileSync(join(dataDir, "skills", "bar-skill", "template.txt"), "utf8"), "template");
	}
	finally { cleanup(); }
});

test("SkillMarketService: 目录分页按 page/pageSize 切片，skills.sh 榜单跨远端页取数", async () => {
	const { dir, cleanup } = tempDir();
	const calls = [];
	const fetchImpl = async (url) => {
		calls.push(String(url));
		const text = String(url);
		const match = /\/api\/skills\/all-time\/(\d+)$/u.exec(text);
		if (match !== null) {
			const remotePage = Number(match[1]);
			const total = 450;
			const start = remotePage * 200;
			const skills = Array.from({ length: Math.max(0, Math.min(200, total - start)) }, (_, index) => {
				const rank = start + index;
				return {
					source: "acme/skills",
					skillId: `skill-${String(rank)}`,
					name: `skill-${String(rank)}`,
					installs: total - rank,
				};
			});
			return jsonResponse({ skills, total, hasMore: start + skills.length < total, page: remotePage });
		}
		return textResponse("not found", 404);
	};
	try {
		const dataDir = dataDirOf(dir);
		const service = new SkillMarketService({ dataDir, maxBackups: 5, fetchImpl });
		const sh = normalizeSkillMarketSource({ kind: "skills-sh", location: "https://skills.sh" });
		const page = await service.catalog(sh, { page: 21, pageSize: 10 });
		assert.equal(page.total, 450);
		assert.equal(page.page, 21);
		assert.equal(page.pageSize, 10);
		assert.equal(page.hasMore, true);
		assert.deepEqual(page.items.map((item) => item.name), Array.from({ length: 10 }, (_, index) => `skill-${String(200 + index)}`));
		assert.ok(calls.some((url) => url.endsWith("/api/skills/all-time/1")), "第 21 页应读取远端第 1 页（0 起）");
		// 缓存命中：再次请求同一页不增加远端请求。
		const before = calls.length;
		await service.catalog(sh, { page: 21, pageSize: 10 });
		assert.equal(calls.length, before, "榜单远端页应命中缓存");

		// 本地库分页同样按 page/pageSize 切页，total 为过滤后的完整条数。
		const lib = join(dir, "lib");
		for (let index = 0; index < 12; index += 1) {
			writeSkill(lib, `skill-${String(index)}`, `skill-${String(index)}`, `Skill ${String(index)}`);
		}
		const local = normalizeSkillMarketSource({ kind: "local", location: lib });
		const secondPage = await service.catalog(local, { page: 2, pageSize: 10 });
		assert.equal(secondPage.total, 12);
		assert.equal(secondPage.items.length, 2);
		assert.equal(secondPage.hasMore, false);
		const firstPage = await service.catalog(local, { page: 1, pageSize: 10 });
		assert.equal(firstPage.items.length, 10);
		assert.equal(firstPage.hasMore, true);
		await assert.rejects(() => service.catalog(local, { page: 0 }), (error) => error instanceof SkillMarketError && error.code === "bad-request");
		await assert.rejects(() => service.catalog(local, { pageSize: 201 }), (error) => error instanceof SkillMarketError && error.code === "bad-request");
	}
	finally { cleanup(); }
});

// ---------------------------------------------------------------- 与技能发现接入

test("openai-skills: 已安装技能目录按 skill-market 来源被发现", () => {
	const { dir, cleanup } = tempDir();
	try {
		resetSkillCache();
		const work = join(dir, "work");
		mkdirSync(join(work, ".git"), { recursive: true });
		const installedRoot = join(dir, "data", "skills");
		writeSkill(installedRoot, "alpha-skill", "alpha-skill", "Alpha from market");
		const roots = resolveSkillRoots({ cwd: work, extraRoots: [], installedRoot });
		assert.deepEqual(roots.map((root) => [root.source, root.rank]), [
			["openai-project", 150],
			["skill-market", 450],
		]);
		const skills = discoverOpenAiSkills({ cwd: work, extraRoots: [], installedRoot });
		assert.deepEqual(skills.map((skill) => [skill.name, skill.source, skill.rank]), [
			["alpha-skill", "skill-market", 450],
		]);
	}
	finally {
		resetSkillCache();
		cleanup();
	}
});

test("settings: skillMarkets 保存、读取与旧文件缺省", async () => {
	const { PromptScopeStore } = await import("../src/store/store.ts");
	const { dir, cleanup } = tempDir();
	const config = {
		storageDir: "",
		promptMode: "append",
		exposeTools: false,
		maxBackups: 5,
		locked: false,
		ignoreAgentsMd: true,
		sessionCacheMax: 200,
		disabledSkillSources: [],
		disabledInstructionSources: [],
		pendingSelectionTtlMs: 120_000,
		extraSkillRoots: [],
		extraAgentsRoots: [],
	};
	try {
		const store = new PromptScopeStore(dir, config);
		const saved = store.saveSkillSettings({
			skillMarkets: [
				{ kind: "skills-sh", location: "https://skills.sh" },
				{ kind: "github", location: "acme/skills" },
			],
		});
		assert.equal(saved.skillMarkets.length, 2);
		assert.match(saved.skillMarkets[0].id, /^market-[0-9a-f]{12}$/u);
		assert.equal(saved.skillMarkets[1].location, "acme/skills");
		const loaded = store.getSkillSettings();
		assert.deepEqual(loaded.skillMarkets, saved.skillMarkets);
		// 部分更新不清空市场来源。
		store.saveSkillSettings({ skillRoots: [] });
		assert.deepEqual(store.getSkillSettings().skillMarkets, saved.skillMarkets);
		assert.throws(
			() => store.saveSkillSettings({ skillMarkets: [{ kind: "bad", location: "x" }] }),
			(error) => error?.code === "bad-request",
		);

		// 旧 settings.json 没有 skillMarkets 字段时按空列表读取。
		const oldDir = join(dir, "old");
		mkdirSync(oldDir, { recursive: true });
		const oldStore = new PromptScopeStore(oldDir, config);
		writeFileSync(join(oldDir, "settings.json"), JSON.stringify({
			skillRoots: [],
			disabledSkillSources: [],
			updatedAt: "2026-01-01T00:00:00.000Z",
		}), "utf8");
		assert.deepEqual(oldStore.getSkillSettings().skillMarkets, []);
	}
	finally { cleanup(); }
});

/** 临时目录下的数据目录（不存在时创建）。 */
function dataDirOf(dir) {
	const dataDir = join(dir, "data");
	mkdirSync(dataDir, { recursive: true });
	return dataDir;
}
