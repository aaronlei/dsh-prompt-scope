/**
 * 安装信息：从包 manifest（`package.json`）派生安装命令与版本要求。
 *
 * 安装事实的单一来源是 manifest：`engines.dsh` 声明兼容的 DSH 版本范围（宿主据此校验
 * 安装与激活），包名是安装命令的目标。README 的安装章节照此书写，改包名或版本后用
 * `pnpm run install-info` 核对；`test/manifest.test.mjs` 会校验 README 未与 manifest 漂移。
 *
 * 用法：
 *   node scripts/install-info.mjs   # 打印安装信息
 *
 * @module dsh-prompt-scope/scripts/install-info
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const DEFAULT_PROFILE = "web";

/**
 * 从 manifest 派生安装信息。
 *
 * @param {object} manifest - `package.json` 内容。
 * @param {string} profile - 安装目标 profile。
 * @returns {{packageName: string, version: string, dshRange: string, nodeRange: string, patch: string, profile: string, command: string}} 安装信息。
 */
export function installInfo(manifest, profile = DEFAULT_PROFILE) {
	const packageName = typeof manifest?.name === "string" ? manifest.name.trim() : "";
	if (packageName === "") throw new Error("package.json 缺少 name");
	const version = typeof manifest?.version === "string" ? manifest.version.trim() : "";
	if (version === "") throw new Error("package.json 缺少 version");
	const dshRange = typeof manifest?.engines?.dsh === "string" ? manifest.engines.dsh.trim() : "";
	if (dshRange === "") throw new Error("package.json 缺少 engines.dsh：必须声明兼容的 DSH 版本范围");
	const nodeRange = typeof manifest?.engines?.node === "string" ? manifest.engines.node.trim() : "";
	const patch = typeof manifest?.dsh?.bundle?.patch === "string" ? manifest.dsh.bundle.patch : "";
	return {
		packageName,
		version,
		dshRange,
		nodeRange,
		patch,
		profile,
		command: `dsh plugin --profile ${profile} add ${packageName}`,
	};
}

/** 直接运行时打印安装信息；被 import 时只导出函数。 */
if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
	const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
	const info = installInfo(manifest);
	process.stdout.write([
		`安装命令：${info.command}`,
		`DSH 版本要求：${info.dshRange}`,
		`Node 版本要求：${info.nodeRange === "" ? "（未声明）" : info.nodeRange}`,
		`bundle patch：${info.patch === "" ? "（未声明）" : info.patch}`,
		`当前版本：${info.version}`,
		"",
	].join("\n"));
}
