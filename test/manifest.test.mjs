/**
 * 包契约测试：不启动宿主，只校验发布物与源码的硬性约束。
 *
 * 运行：pnpm test（node --test）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const packageJson = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const patch = readFileSync(join(root, "cordis.patch.yml"), "utf8");
const name = packageJson.name;

test("manifest: 包名、导出与 dsh 声明完整", () => {
	assert.equal(name, "dsh-prompt-scope");
	assert.equal(packageJson.type, "module");
	assert.equal(packageJson.exports["."], "./lib/index.js");
	assert.equal(packageJson.exports["./client"], "./lib/client.js");
	assert.equal(packageJson.dsh.bundle.patch, "./cordis.patch.yml");
	assert.equal(packageJson.dsh.client.platform, "web");
	assert.ok(Array.isArray(packageJson.dsh.client.inject));
});

test("patch: 只插入自己，不覆盖任何他人行", () => {
	const lines = patch.split("\n");
	const insertIndex = lines.findIndex((line) => line.trim() === "- insert:");
	assert.notEqual(insertIndex, -1, "缺少 insert 块");
	assert.ok(patch.includes(`name: '${name}'`), "insert 行必须使用包名");
	// 顶层 `- id:` 表示按 id 覆盖已有行，会篡改其他插件或宿主配置。
	for (const line of lines) {
		assert.ok(!/^- id:/.test(line), `不允许顶层覆盖行：${line}`);
	}
	assert.equal((patch.match(/^\s+- id:/gm) ?? []).length, 1, "insert 块内只允许一个 id");
});

test("patch: 不含绝对路径", () => {
	assert.ok(!/\/(?:root|home|Users)\//.test(patch), "patch 中不允许绝对路径");
});

test("src: 不含开发机绝对路径", () => {
	const files = [];
	const walk = (dir) => {
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			const full = join(dir, entry.name);
			if (entry.isDirectory()) walk(full);
			else if (/\.(?:ts|tsx)$/.test(entry.name)) files.push(full);
		}
	};
	walk(join(root, "src"));
	for (const file of files) {
		const text = readFileSync(file, "utf8");
		assert.ok(!/\/(?:root|home|Users)\//.test(text), `${file} 含绝对路径`);
		assert.ok(!/complete:\s*true/.test(text), `${file} 不应默认使用 complete: true`);
	}
});
