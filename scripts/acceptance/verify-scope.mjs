#!/usr/bin/env node
/**
 * P-1 验证：确认插件能否读到"预设层"技能，以及 tools/assemble 传 agent scope 是否递归。
 *
 * 复用验收夹具（独立 profile / 独立端口 / 临时 DSH_HOME），不碰用户 3080 实例与真实 ~/.agents。
 *
 * 用法：
 *   node scripts/acceptance/verify-scope.mjs
 *   node scripts/acceptance/verify-scope.mjs --keep   # 保留临时目录便于排查
 *
 * 退出码：0 = 验证完成（结果打印并落盘），1 = 运行失败。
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
const PROFILE = "pscope-scope-check";
const TIMEOUT_MS = 180_000;

/** 轮询探针输出。 */
async function waitForResult(outPath, server, timeoutMs = 90_000) {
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
	const artifacts = await mkdtemp(join(tmpdir(), "pscope-scope-check-"));
	const dshHome = join(artifacts, "dsh-home");
	const storageDir = join(artifacts, "prompt-scope-data");
	const workDir = join(artifacts, "work");
	const outPath = join(artifacts, "p1-result.json");
	const agentsHome = join(artifacts, "agents");
	await mkdir(dshHome, { recursive: true });
	await mkdir(storageDir, { recursive: true });
	await mkdir(workDir, { recursive: true });
	await mkdir(agentsHome, { recursive: true });

	// 预置夹具技能：验证父 scope 能否读到各来源根。
	//  - <agentsHome>/skills/<name>/SKILL.md        → 预设 provider 的 user-agents
	//  - $DSH_HOME/skills/<name>/SKILL.md           → user-dsh（跳过 .system）
	//  - $DSH_HOME/AGENTS.md                        → user-global 指令
	const writeSkill = async (root, skillName, description) => {
		const dir = join(root, skillName);
		await mkdir(dir, { recursive: true });
		await writeFile(join(dir, "SKILL.md"), [
			"---",
			`name: ${skillName}`,
			`description: ${description}`,
			"---",
			"",
			`# ${skillName}`,
			"",
			"夹具技能正文。",
			"",
		].join("\n"), "utf8");
	};
	await writeSkill(join(agentsHome, "skills"), "fixture-user-agents", "fixture user-agents root");
	await writeSkill(join(dshHome, "skills"), "fixture-user-dsh", "fixture user-dsh root");
	await writeFile(join(dshHome, "AGENTS.md"), "# fixture 全局指令\n\n来自 DSH_HOME。\n", "utf8");

	// harness 的 profile 目录解析读的是本进程的 $DSH_HOME；先切到临时 home，
	// 保证 `ensureProfile` 与子进程看到同一个 profile 树，绝不触碰真实 ~/.dsh。
	process.env.DSH_HOME = dshHome;

	console.log(`临时目录：${artifacts}`);
	console.log("准备 profile…");
	await ensureProfile({ profile: PROFILE, fresh: true });

	// 必须把本插件装进临时 profile：探针要验证的正是插件的 scope 行为。
	console.log("安装 dsh-prompt-scope 到临时 profile…");
	const added = await addPlugin(PROFILE);
	if (added.code !== 0) {
		throw new Error(`安装插件失败（exit=${String(added.code)}）：\n${added.stderr || added.stdout}`);
	}

	// 只覆盖插件数据目录与探针，不动别的东西。
	const storageOverlay = join(artifacts, "overlay-storage.yml");
	await writeFile(storageOverlay, [
		"- id: prompt-scope",
		"  config:",
		`    storageDir: ${JSON.stringify(storageDir)}`,
		"",
	].join("\n"), "utf8");

	const fixturesOverlay = join(artifacts, "overlay-probe.yml");
	const probePath = join(PROJECT_ROOT, "scripts", "acceptance", "fixtures", "p1-probe.mjs");
	await writeFile(fixturesOverlay, [
		"- insert:",
		"    - id: qa-p1-probe",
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
				// DSH_HOME 隔离到临时目录：profile 树与真实 home 完全分开。
				extra: { PSCOPE_P1_OUT: outPath, PSCOPE_P1_WORKDIR: workDir, DSH_HOME: dshHome },
				agentsHome,
			}),
			timeoutMs: TIMEOUT_MS,
		});
		const url = await server.launchUrl;
		console.log(`实例就绪：${url}`);
		const result = await waitForResult(outPath, server);

		console.log("\n================ P-1 结果 ================");
		console.log(JSON.stringify(result, null, 2));
		const reportPath = join(process.cwd(), "p1-result.json");
		await writeFile(reportPath, JSON.stringify(result, null, 2), "utf8");
		console.log(`\n结果已写入：${reportPath}`);

		// 摘要判定
		const pick = (snap) => (snap === undefined ? undefined : snap.names);
		console.log("\n---------------- 判定摘要 ----------------");
		console.log(`scopeOf(agent.ctx) === agent : ${String(result.agentKeyIsAgent)}`);
		console.log(`scopeParentOf(agent) 存在     : ${String(result.parentExists)}（链长 ${String(result.chainLength)}）`);
		console.log(`不传 scope 读到的技能         : ${JSON.stringify(pick(result.noScope))}`);
		console.log(`传父 scope 读到的技能         : ${JSON.stringify(pick(result.parentScope))}`);
		console.log(`传父 scope 含插件 provider    : ${String(result.parentHasPluginProvider)}`);
		console.log(`传 agent scope 含插件 provider: ${String(result.agentHasPluginProvider)}（true = 递归风险）`);
		return 0;
	}
	finally {
		await server?.stop?.();
		if (!keep) {
			// 卸载插件 + 删 profile，然后删除整个临时 home。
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
