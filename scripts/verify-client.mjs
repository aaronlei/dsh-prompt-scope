/**
 * lib/client.js 产物契约校验（stub 环境，无需真实 dsh web / 完整 React 运行时）。
 *
 * 覆盖：
 *   1. bundle 以 `window.__ModuleLoader__.load` 交接，id 等于包名，只 require baseline；
 *   2. 导出 `apply` / `inject`，模块体无副作用（加载时不注入样式、不注册槽位）；
 *   3. `apply` 注册 locale 字典与五处槽位（sidebar.panellist、main、plugins.bundle.config、
 *      conversation.input.left、shell.overlay），注册键与包名一致；
 *   4. zh/en 字典 key 集合完全一致；
 *   5. summary / 插件卡片页 / 主侧栏图标 / 主面板 / 输入框按钮返回可渲染节点；
 *   6. `src/client/**` 不含开发机绝对路径、不 import 非 baseline 的客户端模块。
 *
 * 运行：pnpm run test:client（先 tsdown 构建）。
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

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

/** loader 加载前不应发生的 DOM 副作用计数。 */
let styleAppended = 0;
globalThis.window = {};
globalThis.document = {
	createElement: () => ({ dataset: {}, textContent: "", parentNode: null }),
	head: { appendChild: () => { styleAppended += 1; } },
	querySelector: () => null,
};

// --- load the bundle ----------------------------------------------------------
const root = new URL("..", import.meta.url).pathname;
const packageJson = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const source = readFileSync(join(root, "lib", "client.js"), "utf8");
let captured = null;
const requiredModules = new Set();
globalThis.window.__ModuleLoader__ = {
	load({ id, factory }) {
		const require = (spec) => {
			requiredModules.add(spec);
			if (spec === "react") return fakeReact;
			if (spec === "react/jsx-runtime") return { jsx: fakeJsx, jsxs: fakeJsxs };
			throw new Error(`unexpected require: ${spec}`);
		};
		captured = { id, exports: factory(require) };
	},
};
new Function(source)();

if (captured === null) throw new Error("bundle did not call window.__ModuleLoader__.load");
if (styleAppended !== 0) throw new Error("模块体存在样式注入副作用（应在 apply() 内注入）");

// --- assertions ---------------------------------------------------------------
const { id, exports } = captured;
const name = packageJson.name;
console.log(`module id: ${id}`);
if (id !== name) throw new Error(`loader id ${id} !== package name ${name}`);
if (typeof exports.apply !== "function") throw new Error("apply export missing");
if (!Array.isArray(exports.inject)) throw new Error("inject export missing");
for (const service of ["slots", "locale", "sessions", "workspaces", "uiWorkspace"]) {
	if (!exports.inject.includes(service)) throw new Error(`inject missing service: ${service}`);
}
const baseline = new Set(["react", "react/jsx-runtime"]);
for (const spec of requiredModules) {
	if (!baseline.has(spec)) throw new Error(`bundle requires non-baseline module: ${spec}`);
}

const effects = [];
const disposers = [];
const dictionaries = {};
const waiting = [];
const registrations = [];
const ctx = {
	effect(fn, label) {
		effects.push(label);
		const dispose = fn();
		if (typeof dispose === "function") disposers.push(dispose);
	},
	locale: {
		register(ns, dicts) {
			dictionaries[ns] = dicts;
		},
		bind(ns) {
			return (key, params) => {
				const template = dictionaries[ns]?.zh?.[key] ?? key;
				if (params === undefined) return template;
				return String(template).replace(/\{(\w+)\}/g, (match, field) => (field in params ? String(params[field]) : match));
			};
		},
	},
	slots: {
		inject(slotName, fn) {
			if (!waiting.includes(slotName)) waiting.push(slotName);
			fn();
		},
		register(options, component) {
			registrations.push({ options, component });
			return () => {};
		},
	},
	sessions: {
		list: {
			getSnapshot: () => ({ ids: [], byId: {} }),
			subscribe: () => () => {},
		},
	},
	workspaces: {
		list: {
			getSnapshot: () => ({ items: [] }),
			subscribe: () => () => {},
		},
	},
	uiWorkspace: {
		openSession: () => {},
		openWorkspace: async () => {},
	},
};
exports.apply(ctx);

// locale：命名空间、双语言、key 集合一致
const namespace = "dshPromptScope";
const dicts = dictionaries[namespace];
if (dicts === undefined) throw new Error(`locale namespace not registered: ${namespace}`);
for (const language of ["zh", "en"]) {
	if (dicts[language] === undefined) throw new Error(`missing locale: ${language}`);
	for (const [key, value] of Object.entries(dicts[language])) {
		if (typeof value !== "string" || value.trim() === "") throw new Error(`locale ${language}.${key} is empty`);
	}
}
const zhKeys = Object.keys(dicts.zh).sort();
const enKeys = Object.keys(dicts.en).sort();
if (zhKeys.length === 0) throw new Error("zh dictionary is empty");
if (JSON.stringify(zhKeys) !== JSON.stringify(enKeys)) {
	const onlyZh = zhKeys.filter((key) => !enKeys.includes(key));
	const onlyEn = enKeys.filter((key) => !zhKeys.includes(key));
	throw new Error(`locale keys mismatch; zh-only=${onlyZh.join(",")} en-only=${onlyEn.join(",")}`);
}

// 槽位注册：名称、注册键、locale 命名空间
const requiredSlots = ["sidebar.panellist", "main", "conversation.input.left", "shell.overlay", "plugins.bundle.config"];
const bySlot = new Map(registrations.map((entry) => [entry.options.name, entry]));
for (const slotName of requiredSlots) {
	if (!bySlot.has(slotName)) throw new Error(`slot not registered: ${slotName}`);
}
for (const [slotName, entry] of bySlot) {
	if (entry.options.locale !== namespace) throw new Error(`slot ${slotName} locale mismatch`);
}
const idSlots = ["sidebar.panellist", "conversation.input.left", "shell.overlay"];
for (const slotName of idSlots) {
	const entry = bySlot.get(slotName);
	if (entry.options.id !== name) throw new Error(`slot ${slotName} id=${String(entry.options.id)} !== ${name}`);
}
const sidebarEntry = bySlot.get("sidebar.panellist");
if (typeof sidebarEntry.options.label !== "function") throw new Error("sidebar.panellist label must be a function");
if (sidebarEntry.options.label() !== dicts.zh.title) throw new Error("sidebar.panellist label must resolve to localized title");
if (sidebarEntry.options.order !== 50) throw new Error(`sidebar.panellist order=${String(sidebarEntry.options.order)} !== 50`);
const mainEntry = bySlot.get("main");
if (mainEntry.options.key !== name) throw new Error(`main key=${String(mainEntry.options.key)} !== ${name}`);
const cardEntry = bySlot.get("plugins.bundle.config");
if (cardEntry.options.key !== name) throw new Error(`plugins.bundle.config key=${String(cardEntry.options.key)} !== ${name}`);
for (const slotName of requiredSlots) {
	if (!waiting.includes(slotName)) throw new Error(`slots.inject not waiting on: ${slotName}`);
}

// 样式注入发生在 apply() 内
if (styleAppended !== 1) throw new Error(`expected exactly one style injection, got ${styleAppended}`);
if (effects.length === 0) throw new Error("no effects registered");

// 组件可渲染性
const t = (key, params) => {
	const template = dicts.zh[key] ?? dicts.en[key] ?? key;
	if (params === undefined) return template;
	return String(template).replace(/\{(\w+)\}/g, (match, field) => (field in params ? String(params[field]) : match));
};
const summary = cardEntry.component({ t, view: "summary" });
if (typeof summary !== "string" || summary.length === 0) throw new Error("summary view must return text");
const cardPage = cardEntry.component({ t, view: "page" });
if (cardPage.$$type !== "jsx") throw new Error("card page view must return a renderable node");
const sidebarIcon = sidebarEntry.component({ t, size: 18, active: false });
if (sidebarIcon.$$type !== "jsx") throw new Error("sidebar.panellist must return a renderable icon");
const mainPage = mainEntry.component({ t });
if (mainPage.$$type !== "jsx") throw new Error("main must return a renderable panel");
if (mainPage.props.sessions === undefined) throw new Error("main panel must receive session list service");
if (mainPage.props.workspaces === undefined) throw new Error("main panel must receive workspace list service");
if (typeof mainPage.props.openSession !== "function") throw new Error("main panel must receive openSession callback");
if (typeof mainPage.props.openWorkspace !== "function") throw new Error("main panel must receive openWorkspace callback");
const trigger = bySlot.get("conversation.input.left").component({ t, sessionId: "session-1" });
if (trigger.$$type !== "jsx") throw new Error("conversation.input.left must return a renderable node");
const overlayClosed = bySlot.get("shell.overlay").component({ t });
if (overlayClosed !== null) throw new Error("shell.overlay must render null while no session panel is open");

// 源码约束：无开发机绝对路径、不 import 非 baseline 客户端模块
const sourceFiles = [];
const walk = (dir) => {
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const full = join(dir, entry.name);
		if (entry.isDirectory()) walk(full);
		else if (/\.(?:ts|tsx)$/.test(entry.name)) sourceFiles.push(full);
	}
};
walk(join(root, "src", "client"));
for (const file of sourceFiles) {
	const text = readFileSync(file, "utf8");
	if (/\/(?:root|home|Users)\//.test(text)) throw new Error(`${file} 含开发机绝对路径`);
	if (/complete:\s*true/.test(text)) throw new Error(`${file} 不应默认使用 complete: true`);
	if (/from\s+["']react-dom/.test(text)) throw new Error(`${file} 不允许 import react-dom`);
	if (/from\s+["']@deepseek-ai\//.test(text)) throw new Error(`${file} 不允许 import @deepseek-ai/* 客户端包`);
}

console.log(`effects: ${effects.join(" | ")}`);
console.log(`slots: ${requiredSlots.join(", ")}`);
console.log(`locale keys: ${zhKeys.length}`);
console.log("summary:", summary);
console.log("ALL CHECKS PASSED");
