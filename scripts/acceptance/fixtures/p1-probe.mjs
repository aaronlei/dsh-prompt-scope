/**
 * P-1 验证探针：确认插件的 scope 与宿主 agent scope 的关系，以及能否读到预设层技能。
 *
 * 验证项：
 *   - scopeOf(agentCtx) 是否等于 agent（插件 createScope(ctx, agent) 的 key）
 *   - scopeParentOf(agent) 是否非空（预设层）
 *   - snapshot({ cwd }) 是否只含 global 层（复现当前插件的读取范围）
 *   - snapshot({ cwd, scope: scopeParentOf(agent) }) 是否含预设层技能（dsh-doc）
 *   - snapshot({ cwd, scope: agent }) 是否含本插件 provider（递归风险验证）
 *
 * 环境变量：
 *   PSCOPE_P1_OUT  结果 JSON 路径
 *   PSCOPE_P1_WORKDIR 会话 cwd
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const name = "pscope-p1-probe";
export const inject = ["agents", "systemPrompt", "skills", "tools"];

const OUT = process.env.PSCOPE_P1_OUT ?? join(tmpdir(), `pscope-p1-${String(process.pid)}.json`);
const WORK_DIR = process.env.PSCOPE_P1_WORKDIR ?? join(tmpdir(), `pscope-p1-work-${String(process.pid)}`);

function sleep(ms) {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

export function apply(ctx) {
	void (async () => {
		await sleep(1800);
		const result = { startedAt: new Date().toISOString(), workDir: WORK_DIR };
		try {
			mkdirSync(WORK_DIR, { recursive: true });
			const stamp = String(Date.now());
			// 必须复现真实会话的预设挂载：api-session-controller 在 agents.create 的
			// setup 回调里调 presets.mount(agentCtx)。不传 setup 就没有预设层。
			const presets = ctx.get("agentPresets");
			result.presetsServiceAvailable = presets !== undefined;
			let resolvedPresetId;
			if (presets !== undefined) {
				try {
					resolvedPresetId = (await presets.resolve(undefined)).id;
					result.resolvedPresetId = resolvedPresetId;
				}
				catch (error) {
					result.presetResolveError = String(error?.stack ?? error);
				}
			}

			const handle = await ctx.agents.create({
				sessionId: `p1-${stamp}`,
				meta: { cwd: WORK_DIR },
				...(presets === undefined || resolvedPresetId === undefined
					? {}
					: { setup: async (agentCtx) => { await presets.mount(agentCtx, resolvedPresetId); } }),
			});
			const agent = handle.agent;
			result.sessionId = String(agent.id);
			await sleep(1500);

			// 动态取 dsh-scope 的 API（避免在探针里写死 import 路径失败）
			const scopeMod = await import("@deepseek-ai/dsh-scope");
			const scopeOf = scopeMod.scopeOf;
			const scopeParentOf = scopeMod.scopeParentOf;
			const scopeChainOf = scopeMod.scopeChainOf;

			const agentKey = scopeOf(agent.ctx);
			result.agentKeyIsAgent = agentKey === agent;
			result.agentKeyType = Object.prototype.toString.call(agentKey);

			const parentKey = scopeParentOf(agentKey);
			result.parentExists = parentKey !== undefined;
			result.parentIsAgent = parentKey === agent;
			result.chainLength = scopeChainOf(agentKey).length;
			result.chainHasPluginScope = scopeChainOf(agentKey).some((k) => k !== agentKey);

			const summarize = (snap) => ({
				names: snap.skills.map((s) => s.name).sort(),
				byName: Object.fromEntries(snap.skills.map((s) => [s.name, { source: s.source, provider: s.provider }])),
				complete: snap.complete,
			});

			// A) 当前插件的读法：不传 scope
			const noScope = await ctx.skills.snapshot({ cwd: WORK_DIR });
			result.noScope = summarize(noScope);

			// B) 传父 scope（期望：预设层可见，不出现 prompt-scope:skills）
			if (parentKey !== undefined) {
				try {
					const parentScoped = await ctx.skills.snapshot({ cwd: WORK_DIR, scope: parentKey });
					result.parentScope = summarize(parentScoped);
					result.parentHasPluginProvider = parentScoped.skills.some((s) => s.provider === "prompt-scope:skills");
				}
				catch (error) {
					result.parentScopeError = String(error?.stack ?? error);
				}
			}

			// C) 传 agent scope 本身（期望：含 prompt-scope:skills —— 递归风险的证据）
			try {
				const agentScoped = await ctx.skills.snapshot({ cwd: WORK_DIR, scope: agent });
				result.agentScope = summarize(agentScoped);
				result.agentHasPluginProvider = agentScoped.skills.some((s) => s.provider === "prompt-scope:skills");
			}
			catch (error) {
				result.agentScopeError = String(error?.stack ?? error);
			}

			// D) tools / assemble 传 agent scope 是否递归
			try {
				const defs = ctx.tools.definitions(agent);
				result.toolsWithAgentScope = { count: defs.length, hasMcp: defs.some((d) => d.name.startsWith("mcp__")) };
			}
			catch (error) {
				result.toolsWithAgentScopeError = String(error?.stack ?? error);
			}

			// F) 各来源根可见性：父 scope 能否覆盖 user-agents / user-dsh / AGENTS.md
			if (parentKey !== undefined) {
				try {
					const snap = await ctx.skills.snapshot({ cwd: WORK_DIR, scope: parentKey });
					result.rootsVisibility = Object.fromEntries(
						snap.skills.map((s) => [s.name, { source: s.source, provider: s.provider }]),
					);
					result.seesFixtureUserAgents = snap.skills.some((s) => s.name === "fixture-user-agents");
					result.seesFixtureUserDsh = snap.skills.some((s) => s.name === "fixture-user-dsh");
				}
				catch (error) {
					result.rootsVisibilityError = String(error?.stack ?? error);
				}
			}
			// AGENTS.md：用宿主公开的发现接口看能否列出（含临时 DSH_HOME/AGENTS.md）
			try {
				// 探针文件位于仓库目录，裸包名解析不到 dsh 安装树下的包：走 resolved 路径。
				const { createRequire } = await import("node:module");
				const req = createRequire(import.meta.url);
				let mod;
				try {
					mod = await import("@deepseek-ai/dsh-agent-instructions");
				}
				catch {
					const resolved = req.resolve("@deepseek-ai/dsh-agent-instructions/package.json", {
						paths: [process.env.DSH_INSTALL_DIR ?? ""],
					});
					const { pathToFileURL } = await import("node:url");
					const { dirname, join } = await import("node:path");
					mod = await import(pathToFileURL(join(dirname(resolved), "lib", "index.js")).href);
				}
				const files = await mod.discoverBaselineInstructionFiles({ cwd: WORK_DIR });
				result.instructionFiles = files.map((f) => f.displayPath);
				result.seesFixtureAgentsMd = files.some((f) => String(f.displayPath).includes("AGENTS.md"));
			}
			catch (error) {
				result.instructionFilesError = String(error?.stack ?? error);
			}

			// E) P-3：minimal 预设的空基线（验证"读不到也一致"）
			if (presets !== undefined) {
				try {
					const available = (await presets.list?.()) ?? undefined;
					result.availablePresets = Array.isArray(available) ? available.map((p) => p.id ?? p) : undefined;
				}
				catch (error) {
					result.presetListError = String(error?.stack ?? error);
				}
				try {
					const minimalId = "minimal";
					const minHandle = await ctx.agents.create({
						sessionId: `p1-min-${stamp}`,
						meta: { cwd: WORK_DIR },
						setup: async (agentCtx) => { await presets.mount(agentCtx, minimalId); },
					});
					const minAgent = minHandle.agent;
					await sleep(1200);
					const minScope = scopeOf(minAgent.ctx);
					const minParent = scopeParentOf(minScope);
					const minSnap = await ctx.skills.snapshot({ cwd: WORK_DIR, scope: minParent });
					const minAsm = await ctx.systemPrompt.assemble({ scope: minAgent, agent: minAgent });
					result.minimal = {
						parentExists: minParent !== undefined,
						skillNames: minSnap.skills.map((s) => s.name).sort(),
						sectionNames: minAsm.sections.map((s) => s.name),
					};
				}
				catch (error) {
					result.minimalError = String(error?.stack ?? error);
				}
			}
			try {
				const asm = await ctx.systemPrompt.assemble({ scope: agent, agent });
				result.assembleWithAgentScope = {
					sections: asm.sections.map((s) => s.name),
					hasMcpSection: asm.sections.some((s) => s.name.startsWith("mcp:")),
				};
			}
			catch (error) {
				result.assembleWithAgentScopeError = String(error?.stack ?? error);
			}
			try {
				const globalAsm = await ctx.systemPrompt.assemble();
				result.assembleGlobalOnly = { sections: globalAsm.sections.map((s) => s.name) };
			}
			catch (error) {
				result.assembleGlobalOnlyError = String(error?.stack ?? error);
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
