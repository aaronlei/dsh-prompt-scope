/**
 * Client 契约测试：不启动宿主与浏览器，只校验源码与产物契约。
 *
 * 覆盖：
 *   1. 中英文字典 key 集合完全一致且非空；
 *   2. `lib/client.js` 存在，loader id 等于包名，只 require baseline 模块；
 *   3. `src/client/index.tsx` 注册声明的槽位名与注册键；
 *   4. `src/client/**` 不含开发机绝对路径、不 import 非 baseline 客户端模块、
 *      样式注入只出现在 apply 路径中（模块体无副作用）。
 *
 * 运行：pnpm test（需要先 `pnpm run build` 产出 lib/client.js）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const packageJson = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const name = packageJson.name;
const clientSource = readFileSync(join(root, "src", "client", "index.tsx"), "utf8");
const localeSource = readFileSync(join(root, "src", "client", "locale.ts"), "utf8");
const stylesSource = readFileSync(join(root, "src", "client", "styles.ts"), "utf8");
const bundlePath = join(root, "lib", "client.js");

/** 从 locale.ts 里提取某个字典对象声明的 key 集合。 */
function localeKeys(variable) {
	const pattern = new RegExp(`export const ${variable}: Record<string, string> = \\{([\\s\\S]*?)\\n\\};`);
	const match = pattern.exec(localeSource);
	assert.notEqual(match, null, `missing locale dictionary: ${variable}`);
	const keys = new Set();
	const keyPattern = /^\s*(?:"([^"]+)"|([A-Za-z_$][\w$]*))\s*:/gm;
	for (const keyMatch of match[1].matchAll(keyPattern)) keys.add(keyMatch[1] ?? keyMatch[2]);
	return keys;
}

test("locale: 中英文字典 key 完全一致", () => {
	const zh = localeKeys("zh");
	const en = localeKeys("en");
	assert.ok(zh.size > 80, `zh 字典过小：${zh.size}`);
	assert.deepEqual([...zh].sort(), [...en].sort());
});

test("locale: 文案值非空且保留占位符", () => {
	for (const variable of ["zh", "en"]) {
		const keys = localeKeys(variable);
		for (const key of keys) assert.ok(key.length > 0);
	}
	assert.ok(localeSource.includes("{count}"), "缺少 count 占位符");
});

test("client bundle: 产物存在且 loader id 等于包名", () => {
	assert.ok(existsSync(bundlePath), "lib/client.js 不存在，请先运行 pnpm run build");
	const bundle = readFileSync(bundlePath, "utf8");
	assert.ok(bundle.includes("window.__ModuleLoader__.load("), "bundle 未使用 __ModuleLoader__.load 交接");
	const idMatch = /window\.__ModuleLoader__\.load\(\{\s*[\s\S]*?id:\s*("([^"]*)"|'([^']*)')/.exec(bundle);
	assert.notEqual(idMatch, null, "bundle 缺少 loader id");
	assert.equal(idMatch[2] ?? idMatch[3], name);
});

test("client bundle: 只 require baseline 模块", () => {
	const bundle = readFileSync(bundlePath, "utf8");
	const required = new Set([...bundle.matchAll(/require\("([^"]+)"\)/g)].map((match) => match[1]));
	for (const spec of required) {
		assert.ok(["react", "react/jsx-runtime"].includes(spec), `非 baseline 模块：${spec}`);
	}
});

test("client 注册: 三个槽位与注册键声明齐全", () => {
	assert.match(clientSource, /name:\s*"plugins\.bundle\.config",\s*key:\s*ID/, "plugins.bundle.config 注册缺失");
	assert.match(clientSource, /name:\s*"conversation\.input\.left",\s*id:\s*ID/, "conversation.input.left 注册缺失");
	assert.match(clientSource, /name:\s*"shell\.overlay",\s*id:\s*ID/, "shell.overlay 注册缺失");
	assert.match(clientSource, /locale:\s*NS/, "槽位未绑定 locale 命名空间");
	assert.doesNotMatch(clientSource, /settings\.section/, "不再注册 settings.section（管理界面放在插件卡片页）");
});

test("client 注册: 数据访问只走 postOp(/api/prompt-scope)", () => {
	const apiSource = readFileSync(join(root, "src", "client", "api.ts"), "utf8");
	assert.ok(apiSource.includes("API_URL"), "api.ts 未集中定义端点");
	assert.match(apiSource, /postOp\("prompt\.list"/);
	assert.match(apiSource, /postOp\("session\.state"/);
	assert.match(apiSource, /postOp(?:<[^>]*>)?\("preview\.prompt"/);
	for (const op of ["overview", "session.prepare", "session.pending", "catalog.skills", "catalog.mcp"]) {
		assert.ok(apiSource.includes(`"${op}"`), `缺少 op 声明：${op}`);
	}
});

test("styles: CSS 注入函数存在且模块体无副作用", () => {
	assert.match(stylesSource, /export function injectStyles\(\)/, "缺少 injectStyles 导出");
	assert.ok(stylesSource.includes("data-plugin-css"), "缺少样式标签幂等标识");
	assert.ok(stylesSource.includes("var(--dsh-color-text, #"), "颜色未提供主题变量回退");
	assert.match(clientSource, /ctx\.effect\(\(\)\s*=>\s*injectStyles\(\)/, "样式注入未放在 apply() 的 effect 内");
});

test("src/client: 无绝对路径、无越界依赖", () => {
	const files = [];
	const walk = (dir) => {
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			const full = join(dir, entry.name);
			if (entry.isDirectory()) walk(full);
			else if (/\.(?:ts|tsx)$/.test(entry.name)) files.push(full);
		}
	};
	walk(join(root, "src", "client"));
	assert.ok(files.length >= 10, `client 源码文件过少：${files.length}`);
	for (const file of files) {
		const text = readFileSync(file, "utf8");
		assert.ok(!/\/(?:root|home|Users)\//.test(text), `${file} 含开发机绝对路径`);
		assert.ok(!/complete:\s*true/.test(text), `${file} 不应默认使用 complete: true`);
		assert.ok(!/from\s+["']react-dom/.test(text), `${file} 不允许 import react-dom`);
		assert.ok(!/from\s+["']@deepseek-ai\//.test(text), `${file} 不允许 import @deepseek-ai/*`);
		const mayFetch = file.endsWith("api.ts");
		assert.ok(!/\bfetch\s*\(/.test(text) || mayFetch, `${file} 应通过 api.ts 访问 Host`);
	}
});
