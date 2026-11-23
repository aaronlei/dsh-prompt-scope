/**
 * MCP 方案 B 验证探针：在 agent scope 挂载真实 @deepseek-ai/dsh-mcp-client，
 * 验证 ① 能连上 ② 工具注册在该 agent 可见 ③ 另一个会话看不到（按会话隔离）。
 *
 * 环境变量：
 *   PSCOPE_MCP_OUT      结果 JSON
 *   PSCOPE_MCP_WORKDIR  会话 cwd
 *   PSCOPE_MCP_SERVER   真实 MCP server 脚本路径
 */
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const name = "pscope-mcp-scope-probe";
export const inject = ["agents", "systemPrompt", "skills", "tools"];

const OUT = process.env.PSCOPE_MCP_OUT ?? join(tmpdir(), `pscope-mcp-${String(process.pid)}.json`);
const WORK_DIR = process.env.PSCOPE_MCP_WORKDIR ?? join(tmpdir(), `pscope-mcp-work-${String(process.pid)}`);
const SERVER_PATH = process.env.PSCOPE_MCP_SERVER ?? "";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function loadMcpClient() {
	const { createRequire } = await import("node:module");
	const { pathToFileURL } = await import("node:url");
	const { dirname, join: pjoin } = await import("node:path");
	try {
		return await import("@deepseek-ai/dsh-mcp-client");
	}
	catch {
		const req = createRequire(import.meta.url);
		const pkg = req.resolve("@deepseek-ai/dsh-mcp-client/package.json", { paths: [process.env.DSH_INSTALL_DIR ?? ""] });
		return await import(pathToFileURL(pjoin(dirname(pkg), "lib", "index.js")).href);
	}
}

export function apply(ctx) {
	void (async () => {
		await sleep(1800);
		const result = { startedAt: new Date().toISOString(), serverPath: SERVER_PATH };
		try {
			const presets = ctx.get("agentPresets");
			const presetId = presets === undefined ? undefined : (await presets.resolve(undefined)).id;
			const setup = presets === undefined
				? undefined
				: async (agentCtx) => { await presets.mount(agentCtx, presetId); };

			const stamp = String(Date.now());
			// 会话 A：挂真实 MCP client
			const handleA = await ctx.agents.create({
				sessionId: `mcp-a-${stamp}`,
				meta: { cwd: WORK_DIR },
				...(setup === undefined ? {} : { setup }),
			});
			const agentA = handleA.agent;
			// 会话 B：不挂
			const handleB = await ctx.agents.create({
				sessionId: `mcp-b-${stamp}`,
				meta: { cwd: WORK_DIR },
				...(setup === undefined ? {} : { setup }),
			});
			const agentB = handleB.agent;
			result.agentA = String(agentA.id);
			result.agentB = String(agentB.id);
			await sleep(800);

			const mcp = await loadMcpClient();
			result.mcpClientLoaded = true;

			// 在 A 的 agent scope 里挂 mcp-client（用 A 的真实 ctx，带 scope tag）
			const scopeMod = await import("@deepseek-ai/dsh-scope");
			const keyA = scopeMod.scopeOf(agentA.ctx);
			result.aKeyIsAgent = keyA === agentA;
			try {
				// agentA.ctx 已带 agent scope tag：在此 ctx 上 plugin 即注册到该 agent 层
				await agentA.ctx.plugin(mcp, {
					transport: "stdio",
					serverName: "fixmcp",
					command: process.execPath,
					args: [SERVER_PATH],
					env: {},
					cwd: WORK_DIR,
					toolLoading: "eager",
					failOnStartupError: false,
				});
				await sleep(4000);
				result.mounted = true;
			}
			catch (error) {
				result.mountError = String(error?.stack ?? error);
			}

			const listTools = (agent) => ctx.tools.definitions(agent).map((d) => d.name).filter((n) => n.startsWith("mcp__"));
			result.toolsSeenByA = listTools(agentA);
			result.toolsSeenByB = listTools(agentB);
			result.globalTools = ctx.tools.definitions().map((d) => d.name).filter((n) => n.startsWith("mcp__"));

			// 段可见性
			try {
				const asmA = await ctx.systemPrompt.assemble({ scope: agentA, agent: agentA });
				const asmB = await ctx.systemPrompt.assemble({ scope: agentB, agent: agentB });
				result.sectionsA = asmA.sections.filter((s) => s.name.startsWith("mcp:")).map((s) => s.name);
				result.sectionsB = asmB.sections.filter((s) => s.name.startsWith("mcp:")).map((s) => s.name);
				result.instructionsTextA = asmA.sections.find((s) => s.name === "mcp:fixmcp")?.text?.slice(0, 120) ?? null;
			}
			catch (error) {
				result.assembleError = String(error?.stack ?? error);
			}

			// 实际调用工具
			try {
				const def = ctx.tools.get("mcp__fixmcp__echo", agentA);
				result.toolResolvableForA = def !== undefined;
			}
			catch (error) {
				result.toolResolveError = String(error?.stack ?? error);
			}
			try {
				result.toolResolvableForB = ctx.tools.get("mcp__fixmcp__echo", agentB) !== undefined;
			}
			catch (error) {
				result.toolResolveErrorB = String(error?.stack ?? error);
			}

			result.ok = true;
		}
		catch (error) {
			result.ok = false;
			result.error = String(error?.stack ?? error);
		}
		writeFileSync(OUT, JSON.stringify(result, null, 2));
	})();
}
