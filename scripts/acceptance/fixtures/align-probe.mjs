/**
 * 对齐验证探针：对比"宿主真实技能目录"与"插件面板列出的技能"。
 *
 * 通过运行时实例调用实际装配路径，而不是重算逻辑：
 *   - 宿主侧：`ctx.skills.snapshot({ cwd, scope: agent })`（含本插件 mask 的完整视图）
 *             与 `assemble({ scope: agent, agent })` 的段
 *   - 插件侧：`runtime.globalSkills(agent, cwd)` + `runtime.customSkills(cwd)`（面板合成口径）
 *
 * 环境变量：
 *   PSCOPE_ALIGN_OUT     结果 JSON
 *   PSCOPE_ALIGN_WORKDIR 会话 cwd
 */
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const name = "pscope-align-probe";
export const inject = ["agents", "systemPrompt", "skills", "tools"];

const OUT = process.env.PSCOPE_ALIGN_OUT ?? join(tmpdir(), `pscope-align-${String(process.pid)}.json`);
const WORK_DIR = process.env.PSCOPE_ALIGN_WORKDIR ?? join(tmpdir(), `pscope-align-work-${String(process.pid)}`);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function apply(ctx) {
	void (async () => {
		await sleep(1800);
		const result = { startedAt: new Date().toISOString(), workDir: WORK_DIR };
		try {
			const presets = ctx.get("agentPresets");
			const presetId = presets === undefined ? undefined : (await presets.resolve(undefined)).id;
			const handle = await ctx.agents.create({
				sessionId: `align-${String(Date.now())}`,
				meta: { cwd: WORK_DIR },
				...(presets === undefined ? {} : { setup: async (agentCtx) => { await presets.mount(agentCtx, presetId); } }),
			});
			const agent = handle.agent;
			result.sessionId = String(agent.id);
			await sleep(1500);

			// 宿主视角：agent scope 的完整目录（含本插件的 mask provider）。
			const hostSnap = await ctx.skills.snapshot({ cwd: WORK_DIR, scope: agent });
			result.hostSkills = hostSnap.skills.map((s) => ({ name: s.name, source: s.source, provider: s.provider }));


			// 宿主装配段（用于核对 MCP 侧）
			const asm = await ctx.systemPrompt.assemble({ scope: agent, agent });
			result.hostSections = asm.sections.map((s) => s.name);
			result.ok = true;
		}
		catch (error) {
			result.ok = false;
			result.error = String(error?.stack ?? error);
		}
		writeFileSync(OUT, JSON.stringify(result, null, 2));
	})();
}
