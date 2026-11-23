/**
 * tsdown 配置：双产物。
 *
 * 1. **Host**（`src/index.ts` → `lib/index.js`）：Cordis 插件本体，ESM，跑在 Node。
 *    `@deepseek-ai/*` 依赖（cordis / schemastery）与 `node:*` 内建模块保持 external，
 *    由宿主部署提供，不能打进产物。
 * 2. **Client**（`src/client/index.tsx` → `lib/client.js`）：浏览器侧 bundle。宿主消费
 *    的是已构建文件，由 shell 的 `window.__ModuleLoader__` 实例化工厂。banner/footer
 *    把 CommonJS 输出包成该 loader 交接形状；React 保持 external（baseline 模块表提供）。
 *
 * 跑 `pnpm run build`（一次）或 `pnpm run watch`（改动重建）；
 * `pnpm run test:client` 随后验证客户端产物契约。
 */
import { defineConfig } from "tsdown";
import { readFileSync } from "node:fs";

/** 发布包名，用于 client loader 交接；必须与 `__ModuleLoader__.load` 的 id 一致。 */
const manifest = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { name: string };

export default defineConfig([
	// Host: Cordis plugin, ESM for Node.
	{
		entry: ["src/index.ts"],
		outDir: "lib",
		format: "esm",
		platform: "node",
		target: "node20",
		dts: false,
		clean: false,
		sourcemap: false,
		// 宿主提供的 @deepseek-ai/* 服务包必须保持 external：由安装它的 profile/宿主解析。
		deps: {
			neverBundle: [/^@deepseek-ai\//],
		},
		outputOptions: {
			entryFileNames: "index.js"
		}
	},
	// Client: browser bundle wrapped in the loader handoff.
	{
		entry: ["src/client/index.tsx"],
		outDir: "lib",
		format: "cjs",
		platform: "browser",
		target: "es2022",
		deps: {
			neverBundle: ["react", "react/jsx-runtime"]
		},
		dts: false,
		clean: false,
		sourcemap: true,
		outputOptions: {
			entryFileNames: "client.js",
			strict: false,
			banner: [
				"window.__ModuleLoader__.load({",
				`\tid: ${JSON.stringify(manifest.name)},`,
				"\tfactory: (require) => {",
				"\t\tvar module = { exports: {} };",
				"\t\tvar exports = module.exports;"
			].join("\n"),
			footer: [
				"\t\treturn module.exports;",
				"\t}",
				"});"
			].join("\n")
		}
	}
]);
