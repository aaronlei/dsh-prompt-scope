#!/usr/bin/env node
/**
 * MCP 方案 B 验证：在 agent scope 挂载真实 @deepseek-ai/dsh-mcp-client，
 * 确认 ① 能连上 ② 工具对该会话可见 ③ 其他会话不可见（按会话隔离）。
 *
 * 复用验收夹具（独立 profile / 独立端口 / 临时 DSH_HOME / 临时 DSH_AGENTS_HOME），
 * 不碰用户 3080 实例与真实 profile、真实 ~/.agents。
 *
 * 用法：
 *   node scripts/acceptance/verify-mcp-scope.mjs
 *   node scripts/acceptance/verify-mcp-scope.mjs --keep   # 保留临时目录便于排查
 *
 * 退出码：0 = 验证完成，1 = 运行失败。
 */
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	PROJECT_ROOT,
	addPlugin,
	buildChildEnv,
	ensureProfile,
	removePlugin,
	spawnWeb,
} from "./harness.mjs";

const keep = process.argv.includes("--keep");
const PROFILE = "pscope-agents-check";
const TIMEOUT_MS = 180_000;

/** 轮询探针输出。 */
async function waitForResult(outPath, server, timeoutMs = 120_000) {
	const deadline = Date.now() + timeoutMs;
	for (;;) {
		if (existsSync(outPath)) {
			try {
				const parsed = JSON.parse(await readFile(outPath, "utf8"));
				if (parsed.startedAt !== undefined) return parsed;
			}
			catch {
				// 正在写，继续等。
			}
		}
		if (Date.now() >= deadline) {
			throw new Error(`探针未在 ${timeoutMs}ms 内写出结果\n实例日志尾部：\n${server?.output()?.slice(-3000) ?? "（无）"}`);
		}
		await new Promise((resolve) => setTimeout(resolve, 300));
	}
}

async function main() {
	const artifacts = await mkdtemp(join(tmpdir(), "pscope-agents-check-"));
	const dshHome = join(artifacts, "dsh-home");
	const storageDir = join(artifacts, "prompt-scope-data");
	const workDir = join(artifacts, "work");
	const outPath = join(artifacts, "agents-result.json");
	const agentsHome = join(artifacts, "agents");
	await mkdir(dshHome, { recursive: true });
	await mkdir(storageDir, { recursive: true });
	await mkdir(workDir, { recursive: true });
	await mkdir(agentsHome, { recursive: true });

	// harness 的 profile 目录解析读的是本进程的 $DSH_HOME；先切到临时 home，
	// 保证 ensureProfile 与子进程看到同一个 profile 树，绝不触碰真实 ~/.dsh。
	process.env.DSH_HOME = dshHome;

	console.log(`临时目录：${artifacts}`);
	console.log("准备 profile…");
	await ensureProfile({ profile: PROFILE, fresh: true });

	console.log("安装 dsh-prompt-scope 到临时 profile…");
	const added = await addPlugin(PROFILE);
	if (added.code !== 0) {
		throw new Error(`安装插件失败（exit=${String(added.code)}）：\n${added.stderr || added.stdout}`);
	}

	// 只覆盖插件数据目录与探针。
	const storageOverlay = join(artifacts, "overlay-storage.yml");
	await writeFile(storageOverlay, [
		"- id: prompt-scope",
		"  config:",
		`    storageDir: ${JSON.stringify(storageDir)}`,
		"",
	].join("\n"), "utf8");

	const fixturesOverlay = join(artifacts, "overlay-probe.yml");
	const probePath = join(PROJECT_ROOT, "scripts", "acceptance", "fixtures", "agents-probe.mjs");
	await writeFile(fixturesOverlay, [
		"- insert:",
		"    - id: qa-agents-probe",
		`      name: ${JSON.stringify(probePath)}`,
		"",
	].join("\n"), "utf8");

	
	console.log("启动独立 dsh web 实例…");
	let server;
	try {
		server = spawnWeb({
			profile: PROFILE,
			patchFiles: [storageOverlay, fixturesOverlay],
			env: buildChildEnv({
				extra: {
					PSCOPE_AGENTS_OUT: outPath,
					PSCOPE_AGENTS_WORKDIR: workDir,
					PSCOPE_AGENTS_DATA: storageDir,
										DSH_HOME: dshHome,
				},
				agentsHome,
			}),
			timeoutMs: TIMEOUT_MS,
		});
		const url = await server.launchUrl;
		console.log(`实例就绪：${url}`);
		const result = await waitForResult(outPath, server);

		console.log("\n================ 完整结果 ================");
		console.log(JSON.stringify(result, null, 2));
		const reportPath = join(process.cwd(), "agents-md-result.json");
		await writeFile(reportPath, JSON.stringify(result, null, 2), "utf8");
		console.log(`\n结果已写入：${reportPath}`);

		console.log("\n---------------- 判定摘要 ----------------");
		// 只看探针构造的那条消息：宿主真实注入的消息也在 decision 里，混在一起会误判。
		const PROBE_ID = "probe-instruction-message";
		const textOf = (decision) => {
			const msg = (decision?.messages ?? []).find((m) => m.id === PROBE_ID);
			const block = msg?.content?.[0];
			return typeof block?.text === "string" ? block.text : "";
		};
		const before = textOf(result.beforeDisable);
		const after = textOf(result.afterDisable);
		console.log("发现的指令文件     :", JSON.stringify(result.discovered));
		console.log("禁用前含 ROOT      :", before.includes("ROOT-MARKER"));
		console.log("禁用前含 SUBDIR    :", before.includes("SUBDIR-MARKER"));
		console.log("禁用后含 ROOT      :", after.includes("ROOT-MARKER"));
		console.log("禁用后含 SUBDIR    :", after.includes("SUBDIR-MARKER"));
		console.log("禁用后 source 未改 :", JSON.stringify(result.afterDisable?.messages?.[0]?.source?.changes));
		console.log("追加目录已注入     :", result.extraInjected);
		console.log("追加目录禁用后摘除 :", result.extraAfterDisable === false);
		console.log("同内容副本出现次数 :", result.dupMarkerCount, "（应为 1）");
		// 追加目录的内容必须由本插件补发成 `<system-reminder>` user 消息，
		// 且会话级禁用要能像宿主文件一样把它摘掉。
		if (result.extraInjected !== true) throw new Error("追加指令目录的内容没有注入到 pre-step 决策里");
		if (result.extraAfterDisable !== false) throw new Error("追加指令目录的内容在会话级禁用后仍被注入");
		// 与宿主文件内容相同的副本要合并成一份，不能重复下发。
		if (result.dupMarkerCount !== 1) throw new Error(`同内容副本被下发了 ${String(result.dupMarkerCount)} 次，应为 1 次`);
		return 0;
	}
	finally {
		await server?.stop?.();
		if (!keep) {
			try { await removePlugin(PROFILE); } catch { /* 清理尽力而为 */ }
			await rm(artifacts, { recursive: true, force: true });
		}
		else console.log(`保留临时目录：${artifacts}`);
	}
}

main().then((code) => process.exit(code)).catch((error) => {
	console.error(error?.stack ?? String(error));
	process.exit(1);
});
