#!/usr/bin/env node
/**
 * 真实装配级验收：在隔离 profile 里注入两个夹具（伪 MCP + 探针），
 * 让宿主真实创建两个 Agent，断言 `docs/requirements.md` 第 7 节
 * 第 3/4/5/6 条的装配结果（提示词注入、技能过滤、MCP 过滤、多会话隔离）。
 *
 * 与 run.mjs 的区别：run.mjs 覆盖安装/路由/CRUD/门禁等 API 层验收；
 * 本脚本覆盖「模型实际收到的装配结果」。
 *
 * 用法：
 *   pnpm run build
 *   node scripts/acceptance/assembly-check.mjs [--fresh] [--keep-artifacts]
 *
 * 约束：独立 profile（默认 pscope-qa）、OS 分配端口、临时数据目录，
 * 不触碰用户的 3080 实例与真实数据。
 *
 * @module dsh-prompt-scope/acceptance/assembly-check
 */
import { cpSync, existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
	DEFAULT_PROFILE,
	PROJECT_ROOT,
	addPlugin,
	buildChildEnv,
	createArtifactsDir,
	ensureProfile,
	exchangeLaunchToken,
	postOp,
	startWeb,
	writeStorageOverlay,
} from "./harness.mjs";

/** 夹具目录。 */
const FIXTURES = join(PROJECT_ROOT, "scripts", "acceptance", "fixtures");

/** 断言记录。 */
const results = [];

/** 记录一条断言；失败抛错终止（后续断言依赖前置状态）。 */
function check(id, condition, detail) {
	const ok = Boolean(condition);
	results.push({ id, ok, detail });
	console.log(`${ok ? "PASS" : "FAIL"}  ${id}${detail === undefined ? "" : ` — ${detail}`}`);
	if (!ok) throw new Error(`断言失败：${id}${detail === undefined ? "" : `（${detail}）`}`);
}

/** 轮询等待文件出现并解析。 */
async function waitJson(file, timeoutMs) {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		if (existsSync(file)) {
			try {
				return JSON.parse(await readFile(file, "utf8"));
			}
			catch {
				// 正在写入，稍后重试。
			}
		}
		await new Promise((resolve) => setTimeout(resolve, 250));
	}
	throw new Error(`等待夹具结果超时：${file}`);
}

const sorted = (values) => [...(values ?? [])].sort();

async function main() {
	const fresh = process.argv.includes("--fresh");
	const profile = DEFAULT_PROFILE;
	await ensureProfile({ profile, fresh });
	// 必须等待安装完成：否则 startWeb 可能在 profile 加上 bundle 之前读清单，插件不在组合树里。
	const added = await addPlugin(profile);
	if (added.code !== 0) throw new Error(`dsh plugin add 失败：${added.stderr}`);

	const artifacts = await createArtifactsDir();
	const storageDir = join(artifacts, "data");
	const workDir = join(artifacts, "work");
	const agentsHome = join(artifacts, "agents-home");
	const probeOut = join(artifacts, "probe-result.json");
	await mkdir(workDir, { recursive: true });
	await mkdir(agentsHome, { recursive: true });

	// 同步重定向会话根目录：探针创建的是真实 Agent，不覆盖会写进用户的 $DSH_HOME/sessions。
	const sessionsDir = join(artifacts, "sessions");
	const storageOverlay = await writeStorageOverlay(artifacts, storageDir, { sessionsDir });
	// 夹具必须复制到项目包目录之外：client-modules 会把同目录下的 Host 插件行
	// 解析到项目 package.json，导致「多个来源解析到同一个包」而拒绝启动。
	const fixtureDir = join(artifacts, "fixtures");
	cpSync(FIXTURES, fixtureDir, { recursive: true });
	const fixtureOverlay = join(artifacts, "overlay-fixtures.yml");
	await writeFile(fixtureOverlay, [
		"- insert:",
		"    - id: pscope-fake-mcp",
		`      name: '${pathToFileURL(join(fixtureDir, "fake-mcp.mjs")).href}'`,
		"    - id: pscope-probe",
		`      name: '${pathToFileURL(join(fixtureDir, "probe.mjs")).href}'`,
		"",
	].join("\n"), "utf8");

	const env = buildChildEnv({
		agentsHome,
		extra: {
			PSCOPE_PROBE_OUT: probeOut,
			PSCOPE_PROBE_DATA_DIR: storageDir,
			PSCOPE_PROBE_WORKDIR: workDir,
		},
	});
	const instance = await startWeb({
		profile,
		patchFiles: [storageOverlay, fixtureOverlay],
		port: 0,
		env,
		agentsHome,
	});
	try {
		const probe = await waitJson(probeOut, 45_000);
		const exchange = await exchangeLaunchToken(instance.url.href);
		const origin = instance.url.origin;
		const call = async (op, args) => postOp(origin, exchange.cookie, op, args);

		// --- 夹具（真实装配）断言 ---------------------------------------------------
		check("probe: 无致命错误", probe.fatal === undefined, probe.fatal);
		// 三段定制位按需注册：会话尚未配置提示词时不会有 profile 段，
		// 写入提示词层并触发 tools/change 重新同步后才出现在宿主装配里。
		check(
			"probe: 配置提示词后宿主装配里出现 prompt-scope:profile 段",
			(probe.patchedSections ?? []).some((section) => section.name === "prompt-scope:profile"),
			JSON.stringify(probe.patchedSections),
		);
		check(
			"probe: 未配置提示词时不注册 prompt-scope:profile 段",
			probe.baseHasProfileSection === false,
			JSON.stringify(probe.baseSections),
		);
		check(
			"probe: 会话 A 的提示词段按会话注入（含变量渲染与追加文本）",
			typeof probe.profileSectionText === "string"
			&& probe.profileSectionText.includes("补充要求")
			&& probe.profileSectionText.includes("cwd=")
			&& probe.profileSectionText.includes("{{nope}}"),
			JSON.stringify(probe.profileSectionText),
		);
		// 会话 B 没有配置提示词 → 宿主装配里不应注册该段；探针以 null 表示「段不存在」。
		check("probe: 会话 B 无注入（多会话隔离）", probe.sessionBProfileText === null, JSON.stringify(probe.sessionBProfileText));
		check(
			"probe: 技能 mask 只作用于被禁会话",
			probe.victimA?.modelInvocable === false
			&& probe.victimA?.userInvocable === false
			&& probe.victimB?.modelInvocable === true,
			JSON.stringify({ a: probe.victimA, b: probe.victimB }),
		);
		check(
			"probe: MCP 默认全部启用（段 + 工具）",
			JSON.stringify(sorted(probe.mcpDefault?.sections)) === JSON.stringify(["mcp:fake", "mcp:other"])
			&& JSON.stringify(sorted(probe.mcpDefault?.tools)) === JSON.stringify(["mcp__fake__alpha", "mcp__fake__beta", "mcp__other__gamma"]),
			JSON.stringify(probe.mcpDefault),
		);
		check(
			"probe: MCP server 白名单 + 工具级禁用生效",
			JSON.stringify(probe.mcpServerFiltered?.sections) === JSON.stringify(["mcp:fake"])
			&& JSON.stringify(probe.mcpServerFiltered?.tools) === JSON.stringify(["mcp__fake__beta"]),
			JSON.stringify(probe.mcpServerFiltered),
		);
		check(
			"probe: 关闭全部 MCP server 后段与工具都消失",
			(probe.mcpAllOff?.sections ?? []).length === 0 && (probe.mcpAllOff?.tools ?? []).length === 0,
			JSON.stringify(probe.mcpAllOff),
		);
		check(
			"probe: knownTools 空 = server 新工具默认隐藏（段仍在）",
			(probe.mcpKnownEmpty?.sections ?? []).length === 2 && (probe.mcpKnownEmpty?.tools ?? []).length === 0,
			JSON.stringify(probe.mcpKnownEmpty),
		);

		// --- OpenAI 标准技能目录（存在则验证会话级 mask） ---------------------------
		if (probe.customVictim !== undefined) {
			check(
				"probe: OpenAI 目录技能按会话隔离（A 禁用后模型不可见，B 仍可见）",
				probe.customVictimA?.modelInvocable === false && probe.customVictimB?.modelInvocable === true,
				JSON.stringify({ victim: probe.customVictim, a: probe.customVictimA, b: probe.customVictimB }),
			);
		}
		else {
			check("probe: OpenAI 目录技能（本机无可用技能，跳过）", true);
		}

		// --- HTTP 层对真实会话的断言 ------------------------------------------------
		const ping = await call("ping");
		check("ping: 数据目录隔离", ping.json?.ok === true && ping.json.dataDir === storageDir, JSON.stringify(ping.json?.dataDir));
		const agents = ping.json?.agents ?? [];
		check("ping: 两个真实 Agent 可见", agents.length >= 2, JSON.stringify(agents));
		const sessionA = agents.find((id) => id.startsWith("probe-a-")) ?? agents[0];
		const sessionB = agents.find((id) => id.startsWith("probe-b-")) ?? agents[1];

		const stateA = await call("session.state", { sessionId: sessionA });
		check(
			"session.state: 会话 A 生效配置来自会话层",
			stateA.json?.active === true
			&& stateA.json?.effective?.promptId === "probe-prompt"
			&& stateA.json?.cwd === workDir,
			JSON.stringify({ active: stateA.json?.active, promptId: stateA.json?.effective?.promptId, cwd: stateA.json?.cwd }),
		);

		const catalogA = await call("catalog.skills", { sessionId: sessionA });
		const officeA = (catalogA.json?.items ?? []).find((item) => item.name === "office");
		const catalogB = await call("catalog.skills", { sessionId: sessionB });
		const officeB = (catalogB.json?.items ?? []).find((item) => item.name === "office");
		check(
			"catalog.skills: A 禁用技能 enabled=false，B 仍启用",
			officeA?.enabled === false && officeB?.enabled === true,
			JSON.stringify({ a: officeA?.enabled, b: officeB?.enabled }),
		);

		const preview = await call("preview.prompt", { sessionId: sessionA });
		const profileSection = (preview.json?.sections ?? []).find((section) => section.name === "prompt-scope:profile");
		check(
			"preview.prompt: 返回真实装配段（本插件段可编辑）",
			preview.json?.mode === "session"
			&& profileSection !== undefined
			&& profileSection.readonly === false
			&& typeof profileSection.tokens === "number",
			JSON.stringify({ mode: preview.json?.mode, section: profileSection?.name, readonly: profileSection?.readonly }),
		);
		check(
			"preview.prompt: 渲染全文包含本会话提示词",
			typeof preview.json?.rendered === "string" && preview.json.rendered.includes("补充要求"),
		);

		const mcpCatalog = await call("catalog.mcp", { sessionId: sessionA });
		const servers = Object.fromEntries((mcpCatalog.json?.servers ?? []).map((server) => [server.name, server]));
		check(
			"catalog.mcp: 列出两个 server 及其工具",
			servers.fake !== undefined
			&& servers.other !== undefined
			&& (servers.fake.tools ?? []).length === 2
			&& (servers.fake.tools ?? []).every((tool) => tool.enabled === true),
			JSON.stringify(mcpCatalog.json?.servers?.map?.((server) => ({ name: server.name, tools: server.tools?.length }))),
		);
	}
	finally {
		const stopped = await instance.stop();
		console.log(`\n实例已停止：code=${String(stopped.code)} signal=${String(stopped.signal)}`);
		console.log(`artifacts: ${artifacts}`);
	}

	const failed = results.filter((result) => !result.ok);
	console.log(`\n汇总：PASS ${results.length - failed.length} / FAIL ${failed.length}`);
	if (failed.length > 0) {
		console.log(`日志保留在：${artifacts}`);
		process.exitCode = 1;
	}
	else if (!process.argv.includes("--keep-artifacts")) {
		await rm(artifacts, { recursive: true, force: true });
		console.log("artifacts 已清理（--keep-artifacts 可保留）。");
	}
	else {
		console.log(`artifacts 保留在：${artifacts}`);
	}
}

await main();
