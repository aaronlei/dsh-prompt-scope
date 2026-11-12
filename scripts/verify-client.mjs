/**
 * lib/client.js 产物契约校验（stub 环境，无需真实 dsh web）。
 *
 * 覆盖：
 *   1. bundle 以 `window.__ModuleLoader__.load` 交接，id 等于包名；
 *   2. 导出 `apply` 与 `inject`；
 *   3. `apply` 注册 locale 字典与 `plugins.bundle.config` 槽位，key 等于包名；
 *   4. summary 视图返回文案，page 视图返回可渲染节点。
 *
 * 运行：pnpm run test:client（先 tsdown 构建）。
 */
import { readFileSync } from "node:fs";

// --- fake react / jsx-runtime -------------------------------------------------
const fakeReact = {
	useState: (init) => [typeof init === "function" ? init() : init, () => {}],
	useEffect: () => {},
	useCallback: (fn) => fn,
	useMemo: (fn) => fn(),
	useRef: (init) => ({ current: init }),
};
const fakeJsx = (type, props, key) => ({ $$type: "jsx", type, props, key });
const fakeJsxs = fakeJsx;

globalThis.window = {};
globalThis.document = {
	createElement: () => ({ dataset: {}, textContent: "" }),
	head: { appendChild: () => {} },
	querySelector: () => null,
};

// --- load the bundle ----------------------------------------------------------
const packageJson = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const source = readFileSync(new URL("../lib/client.js", import.meta.url), "utf8");
let captured = null;
globalThis.window.__ModuleLoader__ = {
	load({ id, factory }) {
		const require = (spec) => {
			if (spec === "react") return fakeReact;
			if (spec === "react/jsx-runtime") return { jsx: fakeJsx, jsxs: fakeJsxs };
			throw new Error(`unexpected require: ${spec}`);
		};
		captured = { id, exports: factory(require) };
	},
};
new Function(source)();

// --- assertions ---------------------------------------------------------------
const { id, exports } = captured;
console.log(`module id: ${id}`);
if (id !== packageJson.name) throw new Error(`loader id ${id} !== package name ${packageJson.name}`);
if (typeof exports.apply !== "function") throw new Error("apply export missing");
if (!Array.isArray(exports.inject)) throw new Error("inject export missing");

const effects = [];
let dictionaries = null;
let registered = null;
const ctx = {
	effect(fn, label) {
		effects.push(label);
		fn();
	},
	locale: {
		register(ns, dicts) {
			dictionaries = { ns, dicts };
		},
	},
	slots: {
		inject(name, fn) {
			if (name !== "plugins.bundle.config") throw new Error(`inject waits on wrong slot: ${name}`);
			fn();
		},
		register(options, component) {
			registered = { options, component };
		},
	},
};
exports.apply(ctx);

if (registered === null) throw new Error("plugins.bundle.config entry was not registered");
if (registered.options.name !== "plugins.bundle.config") throw new Error(`wrong slot: ${registered.options.name}`);
if (registered.options.key !== packageJson.name) throw new Error(`wrong slot key: ${registered.options.key}`);
if (dictionaries === null || dictionaries.ns !== "dshPromptScope") throw new Error("locale namespace not registered");
for (const language of ["zh", "en"]) {
	if (dictionaries.dicts[language] === undefined) throw new Error(`missing locale: ${language}`);
}

const t = (key) => dictionaries.dicts.zh[key] ?? dictionaries.dicts.en[key] ?? key;
const summary = registered.component({ t, view: "summary" });
if (typeof summary !== "string" || summary.length === 0) throw new Error("summary view must return text");
const page = registered.component({ t, view: "page" });
if (page.$$type !== "jsx") throw new Error("page view must return a renderable node");

console.log(`effects: ${effects.join(" | ")}`);
console.log("summary:", summary);
console.log("ALL CHECKS PASSED");
