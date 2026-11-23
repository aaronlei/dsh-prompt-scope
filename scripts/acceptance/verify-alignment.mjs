#!/usr/bin/env node
/**
 * 对齐验收：对比「宿主真实技能目录」与「插件面板 catalog.skills」。
 *
 * 宿主侧由进程内探针写出（`snapshot({scope:agent})`），
 * 插件侧走真实 HTTP op（`/api/prompt-scope` + 浏览器 cookie），尽量贴近前端使用路径。
 *
 * 判定：插件列出的技能集合必须 ⊇ 宿主集合，且同名项的 source 一致。
 *
 * 用法：
 *   node scripts/acceptance/verify-alignment.mjs
 *   node scripts/acceptance/verify-alignment.mjs --keep
 *
 * 退出码：0 = 对齐；1 = 不对齐或运行失败。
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
	exchangeLaunchToken,
	postOp,
	removePlugin,
	spawnWeb,
} from "./harness.mjs";

const keep = process.argv.includes("--keep");
const PROFILE = "pscope-align-check";
const TIMEOUT_MS = 180_000;

async function waitForFile(outPath, server, timeoutMs = 120_000) {
	const deadline = Date.now() + timeoutMs;
	for (;;) {
		if (existsSync(outPath)) {
			try {
				const parsed = JSON.parse(await readFile(outPath, "utf8"));
				if (parsed.startedAt !== undefined) return parsed;
			}
			catch { /* 写入中 */ }
		}
		if (Date.now() >= deadline) {
			throw new Error(`探针未写出结果\n日志尾部：\n${server?.output()?.slice(-3000) ?? "（无）"}`);
		}
		await new Promise((r) => setTimeout(r, 300));
	}
}

async function main() {
	const artifacts = await mkdtemp(join(tmpdir(), "pscope-align-check-"));
	const dshHome = join(artifacts, "dsh-home");
	const storageDir = join(artifacts, "prompt-scope-data");
	const workDir = join(artifacts, "work");
	const outPath = join(artifacts, "align-result.json");
	const agentsHome = join(artifacts, "agents");
	await mkdir(dshHome, { recursive: true });
	await mkdir(storageDir, { recursive: true });
	await mkdir(workDir, { recursive: true });
	await mkdir(join(agentsHome, "skills"), { recursive: true });

	// 夹具：一个 user-agents 技能（DSH 提供）+ 一个项目级技能（插件补充的那类）。
	const writeSkill = async (root, dir, skillName) => {
		const full = join(root, dir);
		await mkdir(full, { recursive: true });
		await writeFile(join(full, "SKILL.md"), [
			"---", `name: ${skillName}`, `description: fixture skill ${skillName}`, "---", "", `# ${skillName}`, "",
		].join("\n"), "utf8");
	};
	await writeSkill(join(agentsHome, "skills"), "fixture-user-agents", "fixture-user-agents");
	await mkdir(join(workDir, ".git"), { recursive: true });
	await writeSkill(join(workDir, ".agents", "skills"), "fixture-project", "fixture-project");

	process.env.DSH_HOME = dshHome;

	console.log(`临时目录：${artifacts}`);
	await ensureProfile({ profile: PROFILE, fresh: true });
	const added = await addPlugin(PROFILE);
	if (added.code !== 0) throw new Error(`安装插件失败：\n${added.stderr || added.stdout}`);

	const storageOverlay = join(artifacts, "overlay-storage.yml");
	await writeFile(storageOverlay, [
		"- id: prompt-scope", "  config:", `    storageDir: ${JSON.stringify(storageDir)}`, "",
	].join("\n"), "utf8");

	const fixturesOverlay = join(artifacts, "overlay-probe.yml");
	await writeFile(fixturesOverlay, [
		"- insert:",
		"    - id: qa-align-probe",
		`      name: ${JSON.stringify(join(PROJECT_ROOT, "scripts", "acceptance", "fixtures", "align-probe.mjs"))}`,
		"",
	].join("\n"), "utf8");

	let server;
	let exitCode = 0;
	try {
		server = spawnWeb({
			profile: PROFILE,
			patchFiles: [storageOverlay, fixturesOverlay],
			env: buildChildEnv({
				extra: { PSCOPE_ALIGN_OUT: outPath, PSCOPE_ALIGN_WORKDIR: workDir, DSH_HOME: dshHome },
				agentsHome,
			}),
			timeoutMs: TIMEOUT_MS,
		});
		const url = await server.launchUrl;
		console.log(`实例就绪：${url}`);
		const host = await waitForFile(outPath, server);
		if (host.ok !== true) throw new Error(`探针失败：${host.error ?? "未知"}`);

		// 插件面板：真实 HTTP op。
		const { cookie } = await exchangeLaunchToken(url);
		const panelResponse = await postOp(new URL(url).origin, cookie, "catalog.skills", { sessionId: host.sessionId });
		const panel = panelResponse.json;
		if (panel === undefined || panel.ok !== true) {
			throw new Error(`catalog.skills 失败（status ${String(panelResponse.status)}）：${panelResponse.text.slice(0, 500)}`);
		}

		const hostSkills = host.hostSkills ?? [];
		const panelSkills = panel.items ?? [];
		const panelByName = new Map(panelSkills.map((s) => [s.name, s]));

		console.log("\n宿主技能：", JSON.stringify(hostSkills.map((s) => `${s.name}(${s.source})`)));
		console.log("面板技能：", JSON.stringify(panelSkills.map((s) => `${s.name}(${s.source})`)));

		const missing = hostSkills.filter((s) => !panelByName.has(s.name));
		const sourceMismatch = hostSkills
			.filter((s) => panelByName.has(s.name))
			.filter((s) => panelByName.get(s.name).source !== s.source)
			.map((s) => `${s.name}: host=${s.source} panel=${panelByName.get(s.name).source}`);

		console.log("\n缺失（宿主有、面板没有）：", JSON.stringify(missing.map((s) => s.name)));
		console.log("来源不一致：", JSON.stringify(sourceMismatch));

		const report = { hostSkills, panelSkills, missing, sourceMismatch };
		await writeFile(join(process.cwd(), "align-result.json"), JSON.stringify(report, null, 2), "utf8");

		if (missing.length > 0 || sourceMismatch.length > 0) {
			console.log("\n❌ 未对齐");
			exitCode = 1;
		}
		else {
			console.log("\n✅ 已对齐：面板覆盖宿主全部技能，来源一致");
		}
	}
	catch (error) {
		console.error(error?.stack ?? String(error));
		exitCode = 1;
	}
	finally {
		await server?.stop?.();
		if (!keep) {
			try { await removePlugin(PROFILE); } catch { /* 尽力清理 */ }
			await rm(artifacts, { recursive: true, force: true });
		}
		else console.log(`保留临时目录：${artifacts}`);
	}
	return exitCode;
}

main().then((code) => process.exit(code)).catch((e) => { console.error(e); process.exit(1); });
