/**
 * AGENTS.md 会话级禁用 · 真机验证探针。
 *
 * 走真实链路而不是重算逻辑：
 *   1. 造两份 AGENTS.md（根 + 子目录），确认宿主能发现
 *   2. 用插件真实的消息形态构造一条 `agent-instructions` 消息
 *   3. 按 agent scope 派发 `agent/pre-step` waterfall，取插件处理后的 decision
 *   4. 断言：被禁用的那份从文本里消失，未禁用的仍在；`source` 未被插件改写
 *
 * 追加指令目录（`extraAgentsRoots`）同样在这一步验证：把目录写进插件 settings.json，
 * 看本插件是否补发一条 `<system-reminder>` user 消息，以及会话级禁用能否拦住它。
 *
 * 环境变量：
 *   PSCOPE_AGENTS_OUT      结果 JSON
 *   PSCOPE_AGENTS_WORKDIR  会话 cwd
 *   PSCOPE_AGENTS_DATA     插件数据目录（写 settings.json 用）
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

			// 追加指令目录：不在宿主的任何默认根里，只有本插件的注入能让它进提示词。
			const dataDir = process.env.PSCOPE_AGENTS_DATA ?? "";
			const extraDir = join(WORK_DIR, "extra-agents");
			const extraFile = join(extraDir, "AGENTS.md");
			mkdirSync(extraDir, { recursive: true });
			writeFileSync(extraFile, "EXTRA-MARKER\n", "utf8");
			// 去重场景：追加目录里放一份与宿主用户级文件内容完全相同的副本，只应下发一次。
			const dshHome = process.env.DSH_HOME ?? "";
			const dupDir = join(WORK_DIR, "dup-agents");
			mkdirSync(dupDir, { recursive: true });
			writeFileSync(join(dupDir, "AGENTS.md"), "DUP-MARKER\n", "utf8");
			if (dshHome !== "") writeFileSync(join(dshHome, "AGENTS.md"), "DUP-MARKER\n", "utf8");
			if (dataDir !== "") {
				mkdirSync(dataDir, { recursive: true });
				writeFileSync(
					join(dataDir, "settings.json"),
					JSON.stringify({
						skillRoots: [],
						agentsRoots: [extraDir, dupDir],
						disabledSkillSources: [],
						updatedAt: new Date().toISOString(),
					}, null, "\t"),
					"utf8",
				);
			}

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

			/** 决策里所有指令消息拼起来的文本（宿主注入的 + 本插件补发的）。 */
			const instructionsText = (decision) => (decision?.messages ?? [])
				.filter((message) => message?.source?.kind === "agent-instructions")
				.map((message) => (message.content ?? []).map((block) => block?.text ?? "").join("\n"))
				.join("\n\n");

			// 未禁用时：两段都在
			result.beforeDisable = await dispatch();
			const beforeText = instructionsText(result.beforeDisable);
			result.extraInjected = beforeText.includes("EXTRA-MARKER");
			// 与宿主用户级文件内容相同的追加副本必须只出现一次（去重合并）。
			result.dupMarkerCount = (beforeText.match(/DUP-MARKER/g) ?? []).length;
			result.extraMessage = (result.beforeDisable?.messages ?? [])
				.filter((message) => message?.source?.kind === "agent-instructions")
				.map((message) => (message.content ?? []).map((block) => block?.text ?? "").join("\n"))
				.find((text) => text.includes("EXTRA-MARKER"));

			// 4) 写入会话层禁用 src/AGENTS.md 与追加目录的 AGENTS.md，再派发一次
			if (dataDir !== "") {
				mkdirSync(join(dataDir, "layers"), { recursive: true });
				writeFileSync(
					join(dataDir, "layers", `session-${String(agent.id)}.json`),
					JSON.stringify({
						scope: "session",
						key: String(agent.id),
						planId: null,
						cwd: WORK_DIR,
						overrides: { agentsMd: { disabled: [subPath, extraFile] } },
						updatedAt: new Date().toISOString(),
					}, null, "\t"),
					"utf8",
				);
			}
			result.afterDisable = await dispatch();
			result.extraAfterDisable = instructionsText(result.afterDisable).includes("EXTRA-MARKER");
			result.ok = true;
		}
		catch (error) {
			result.ok = false;
			result.error = String(error?.stack ?? error);
		}
		writeFileSync(OUT, JSON.stringify(result, null, 2));
	})();
}
