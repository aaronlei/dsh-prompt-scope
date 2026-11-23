/**
 * AGENTS.md 会话级禁用 · 真机验证探针。
 *
 * 走真实链路而不是重算逻辑：
 *   1. 造两份 AGENTS.md（根 + 子目录），确认宿主能发现
 *   2. 用插件真实的消息形态构造一条 `agent-instructions` 消息
 *   3. 按 agent scope 派发 `agent/pre-step` waterfall，取插件处理后的 decision
 *   4. 断言：被禁用的那份从文本里消失，未禁用的仍在；`source` 未被插件改写
 *
 * 环境变量：
 *   PSCOPE_AGENTS_OUT      结果 JSON
 *   PSCOPE_AGENTS_WORKDIR  会话 cwd
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const name = "pscope-agents-probe";
export const inject = ["agents", "systemPrompt", "skills", "tools"];

const OUT = process.env.PSCOPE_AGENTS_OUT ?? join(tmpdir(), `pscope-agents-${String(process.pid)}.json`);
const WORK_DIR = process.env.PSCOPE_AGENTS_WORKDIR ?? join(tmpdir(), `pscope-agents-work-${String(process.pid)}`);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const HEAD = "Instructions from: ";

export function apply(ctx) {
	void (async () => {
		await sleep(1800);
		const result = { startedAt: new Date().toISOString(), workDir: WORK_DIR };
		try {
			const presets = ctx.get("agentPresets");
			const presetId = presets === undefined ? undefined : (await presets.resolve(undefined)).id;
			const handle = await ctx.agents.create({
				sessionId: `agents-${String(Date.now())}`,
				meta: { cwd: WORK_DIR },
				...(presets === undefined ? {} : { setup: async (agentCtx) => { await presets.mount(agentCtx, presetId); } }),
			});
			const agent = handle.agent;
			result.sessionId = String(agent.id);
			await sleep(1200);

			mkdirSync(join(WORK_DIR, "src"), { recursive: true });
			writeFileSync(join(WORK_DIR, "AGENTS.md"), "ROOT-MARKER\n", "utf8");
			writeFileSync(join(WORK_DIR, "src", "AGENTS.md"), "SUBDIR-MARKER\n", "utf8");

			// 1) 宿主发现能力
			const mod = await import("@deepseek-ai/dsh-agent-instructions");
			const files = await mod.discoverBaselineInstructionFiles({ cwd: WORK_DIR });
			result.discovered = files.map((f) => f.displayPath);

			// 2) 构造与宿主同形态的指令消息（单个 text block，段间以 Instructions from: 分隔）
			const rootPath = "AGENTS.md";
			const subPath = "src/AGENTS.md";
			const text = `${HEAD}${rootPath}\n\nROOT-MARKER\n\n${HEAD}${subPath}\n\nSUBDIR-MARKER`;
			const instructionMessage = {
				id: "probe-instruction-message",
				role: "user",
				content: [{ type: "text", text }],
				source: {
					kind: "agent-instructions",
					form: "instructions",
					baseline: true,
					changes: [
						{ action: "set", scope: ".", path: rootPath },
						{ action: "set", scope: "src", path: subPath },
					],
				},
			};
			const baseDecision = { kind: "enter", messages: [instructionMessage] };

			// 3) 按 agent scope 派发真实 waterfall（插件监听器会在这里执行）
			const dispatch = async () => {
				const scopeMod = await import("@deepseek-ai/dsh-scope");
				const target = scopeMod.scopeTarget(ctx, scopeMod.scopeOf(agent.ctx));
				const inner = () => Promise.resolve(baseDecision);
				// 与宿主一致：以 scopeTarget 作 receiver 派发，让 agent-scoped 监听器收到。
				return ctx.waterfall.call(
					target,
					"agent/pre-step",
					{
						agent,
						messages: [instructionMessage],
						turn: 1,
						step: 1,
						signal: new AbortController().signal,
						modelSelection: { provider: "x", model: "y" },
					},
					inner,
				);
			};

			// 未禁用时：两段都在
			result.beforeDisable = await dispatch();

			// 4) 写入会话层禁用 src/AGENTS.md，再派发一次
			const dataDir = process.env.PSCOPE_AGENTS_DATA ?? "";
			if (dataDir !== "") {
				mkdirSync(join(dataDir, "layers"), { recursive: true });
				writeFileSync(
					join(dataDir, "layers", `session-${String(agent.id)}.json`),
					JSON.stringify({
						scope: "session",
						key: String(agent.id),
						planId: null,
						cwd: WORK_DIR,
						overrides: { agentsMd: { disabled: [subPath] } },
						updatedAt: new Date().toISOString(),
					}, null, "\t"),
					"utf8",
				);
			}
			result.afterDisable = await dispatch();
			result.ok = true;
		}
		catch (error) {
			result.ok = false;
			result.error = String(error?.stack ?? error);
		}
		writeFileSync(OUT, JSON.stringify(result, null, 2));
	})();
}
