/**
 * 包契约测试：不启动宿主，只校验发布物与源码的硬性约束。
 *
 * 覆盖 `docs/requirements.md` 第 10 节与 `docs/design.md` 第 8 节的硬性底线：
 *   - package.json 的 exports / dsh / engines 声明完整，bundle patch 文件存在；
 *   - cordis.patch.yml 只 insert 本插件一行，无覆盖行、无绝对路径；
 *   - src/** 与 lib/** 不含开发机绝对路径，不默认使用 `complete: true`；
 *   - client bundle 存在，`window.__ModuleLoader__.load` 的 id 严格等于包名。
 *
 * 运行：pnpm test（node --test）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { satisfies } from "semver";
import { installInfo } from "../scripts/install-info.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const packageJson = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const patch = readFileSync(join(root, "cordis.patch.yml"), "utf8");
const name = packageJson.name;

/** 开发机绝对路径特征；发布物里出现即视为泄漏（需求书第 8 节第 1 条）。 */
const DEV_ABSOLUTE_PATH = /\/(?:root|home|Users)\//;

/** 递归收集目录下匹配扩展名的文件（相对 root 的绝对路径列表）。 */
function collectFiles(dir, extensions) {
	const files = [];
	const walk = (current) => {
		for (const entry of readdirSync(current, { withFileTypes: true })) {
			const full = join(current, entry.name);
			if (entry.isDirectory()) walk(full);
			else if (extensions.some((extension) => entry.name.endsWith(extension))) files.push(full);
		}
	};
	walk(dir);
	return files;
}

test("manifest: 包名、导出与 dsh 声明完整", () => {
	assert.equal(name, "dsh-prompt-scope");
	assert.equal(packageJson.type, "module");
	const normalize = (value) => String(value).replace(/^\.\//u, "");
	assert.equal(normalize(packageJson.main), normalize(packageJson.exports["."]), "main 必须与 exports['.'] 指向同一产物");
	assert.equal(packageJson.exports["."], "./lib/index.js");
	assert.equal(packageJson.exports["./client"], "./lib/client.js");
	assert.equal(packageJson.dsh.bundle.patch, "./cordis.patch.yml");
	assert.equal(packageJson.dsh.client.platform, "web");
	assert.ok(Array.isArray(packageJson.dsh.client.inject), "dsh.client.inject 必须是数组");
	assert.ok(packageJson.dsh.client.inject.includes("@deepseek-ai/dsh-client-locale"), "必须注入 client policy 声明的 locale 模块");
});

test("manifest: bundle patch 文件存在且随包发布", () => {
	assert.ok(existsSync(join(root, "cordis.patch.yml")), "cordis.patch.yml 必须存在");
	assert.ok(Array.isArray(packageJson.files), "package.json 必须声明 files 白名单");
	assert.ok(packageJson.files.includes("cordis.patch.yml"), "cordis.patch.yml 必须在 files 中");
	assert.ok(packageJson.files.includes("lib"), "lib/ 必须在 files 中");
});

test("manifest: engines 声明 Node 与 DSH 兼容范围", () => {
	assert.equal(typeof packageJson.engines?.node, "string", "engines.node 必须声明");
	const dshRange = packageJson.engines?.dsh;
	assert.equal(typeof dshRange, "string", "engines.dsh 必须声明（需求书 §6：升级前用 engines.dsh 检查）");
	// 宿主与 dsh-tools 同版本发布，从 peer 依赖推导，避免手写版本号随宿主升级而漂移。
	// 满足性判定与宿主 evaluatePluginCompatibility 同口径：semver.satisfies 且 prerelease 参与匹配，
	// 支持一个范围覆盖多条宿主线（如 0.2.3-alpha.3 与 0.3.0-alpha.1）。
	const hostVersion = packageJson.peerDependencies?.["@deepseek-ai/dsh-tools"];
	assert.equal(typeof hostVersion, "string", "必须声明 dsh-tools 的 peer 依赖版本");
	assert.ok(
		satisfies(hostVersion, dshRange, { includePrerelease: true }),
		`engines.dsh 应覆盖宿主 ${hostVersion}，实际：${dshRange}`,
	);
	assert.match(dshRange, />=\s*\d/u, `engines.dsh 必须有下限，实际：${dshRange}`);
	assert.match(dshRange, /<\s*\d+\.\d+/u, `engines.dsh 必须有上限，实际：${dshRange}`);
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
	// 覆盖语义还可以用 disabled / !!js 等手段出现在顶层，这里只允许 insert 一种顶层键。
	for (const line of lines) {
		const topLevelEntry = /^-\s+([A-Za-z]+):/.exec(line);
		if (topLevelEntry !== null) {
			assert.equal(topLevelEntry[1], "insert", `patch 顶层只允许 insert，发现：${line}`);
		}
	}
});

test("patch: 插入的行 id 与 name 来自本包", () => {
	const row = /-\s+id:\s*(\S+)\s*\n\s+name:\s*['"]?([^'"\n]+)['"]?/u.exec(patch);
	assert.notEqual(row, null, "insert 块必须包含 id 与 name");
	const [, rowId, rowName] = row;
	assert.equal(rowName.trim(), name, "insert 行的 name 必须等于包名");
	assert.match(rowId, /^[a-z][a-z0-9-]*$/u, `insert 行 id 必须是 kebab-case：${rowId}`);
});

test("patch: 不含绝对路径", () => {
	assert.ok(!DEV_ABSOLUTE_PATH.test(patch), "patch 中不允许绝对路径");
});

test("src/lib: 不含开发机绝对路径", () => {
	const files = [
		...collectFiles(join(root, "src"), [".ts", ".tsx"]),
		...collectFiles(join(root, "lib"), [".js", ".mjs"]),
	];
	assert.ok(files.length > 0, "src/ 下必须存在源码文件");
	for (const file of files) {
		const text = readFileSync(file, "utf8");
		assert.ok(!DEV_ABSOLUTE_PATH.test(text), `${file} 含开发机绝对路径`);
	}
});

test("src/lib: 不默认使用 complete: true", () => {
	const files = [
		...collectFiles(join(root, "src"), [".ts", ".tsx"]),
		...collectFiles(join(root, "lib"), [".js", ".mjs"]),
	];
	for (const file of files) {
		const text = readFileSync(file, "utf8");
		assert.ok(!/complete\s*:\s*true/u.test(text), `${file} 不应使用 complete: true（会吞掉宿主其他提示词段）`);
	}
});

test("manifest: 构建产物的 PLUGIN_VERSION 与 package.json 同步", () => {
	const indexPath = join(root, "lib/index.js");
	assert.ok(existsSync(indexPath), "lib/index.js 不存在：先运行 pnpm run build");
	const text = readFileSync(indexPath, "utf8");
	const match = /PLUGIN_VERSION\s*=\s*"([^"]+)"/u.exec(text);
	assert.notEqual(match, null, "lib/index.js 缺少 PLUGIN_VERSION 常量");
	assert.equal(match[1], packageJson.version, "PLUGIN_VERSION 必须与 package.json 版本同步");
});

test("README: 安装命令与版本要求与 manifest 一致", () => {
	// 安装事实的单一来源是 manifest：README 的安装命令、包名与版本要求照它书写，
	// 这里防止发布时改了版本却忘了同步文档。
	const readme = readFileSync(join(root, "README.md"), "utf8");
	const info = installInfo(packageJson);
	assert.ok(readme.includes(info.command), `README 的安装命令应包含：${info.command}`);
	assert.ok(readme.includes(`\`${info.dshRange}\``), `README 应声明 engines.dsh：${info.dshRange}`);
	if (info.nodeRange !== "") {
	assert.ok(readme.includes(`\`${info.nodeRange}\``), `README 应声明 engines.node：${info.nodeRange}`);
	}
});

test("client bundle: 存在且 loader id 等于包名", () => {
	const bundlePath = join(root, "lib/client.js");
	assert.ok(existsSync(bundlePath), "lib/client.js 不存在：先运行 pnpm run build");
	const head = readFileSync(bundlePath, "utf8").split("\n", 8).join("\n");
	assert.match(head, /^window\.__ModuleLoader__\.load\(\{/u, "client bundle 必须以 window.__ModuleLoader__.load 交接");
	const idMatch = /id:\s*(["'])([^"']+)\1/u.exec(head);
	assert.notEqual(idMatch, null, "client bundle 首部必须声明 loader id");
	assert.equal(idMatch[2], name, `loader id ${idMatch[2]} 必须等于包名 ${name}`);
	assert.match(head, /factory\s*:\s*\(/u, "client bundle 必须提供 factory");
});
