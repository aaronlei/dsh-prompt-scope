/**
 * 验收探针：在真实宿主进程内创建 Agent，验证 dsh-prompt-scope 的 scoped 运行时。
 *
 * 仅用于 scripts/acceptance 的真机验收，不属于发布包。路径全部由环境变量注入，
 * 不写开发机固定路径：
 *   - PSCOPE_PROBE_OUT       结果 JSON 路径（必填）
 *   - PSCOPE_PROBE_DATA_DIR  插件数据目录（必填，等于本次运行的临时 storageDir）
 *   - PSCOPE_PROBE_WORKDIR   探针会话 cwd（可选）
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

export const name = "pscope-probe";
export const inject = ["agents", "systemPrompt", "skills", "tools"];

const OUT = process.env.PSCOPE_PROBE_OUT ?? join(tmpdir(), `pscope-probe-${String(process.pid)}.json`);
const DATA_DIR = process.env.PSCOPE_PROBE_DATA_DIR ?? join(process.env.DSH_HOME ?? "", "prompt-scope");
const WORK_DIR = process.env.PSCOPE_PROBE_WORKDIR ?? join(tmpdir(), `pscope-probe-work-${String(process.pid)}`);

function sleep(ms) {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

function safe(label, fn) {
	try {
		return { ok: true, value: fn() };
	}
	catch (error) {
		return { ok: false, error: `${label}: ${String(error?.stack ?? error)}` };
	}
}

async function safeAsync(label, fn) {
	try {
		return { ok: true, value: await fn() };
	}
	catch (error) {
		return { ok: false, error: `${label}: ${String(error?.stack ?? error)}` };
	}
}

export function apply(ctx) {
	void (async () => {
		// 等 prompt-scope 完成 apply（同一 loader 树按顺序执行，仍留出余量）。
		await sleep(1500);
		const result = { startedAt: new Date().toISOString(), out: OUT, workDir: WORK_DIR, dataDir: DATA_DIR };
		let handleA;
		let handleB;
		try {
			const dataDir = DATA_DIR;

			// 1) 创建两个会话（不调用模型）。
			const workDir = WORK_DIR;
			mkdirSync(workDir, { recursive: true });
			const stamp = String(Date.now());
			handleA = await ctx.agents.create({ sessionId: `probe-a-${stamp}`, meta: { cwd: workDir } });
			handleB = await ctx.agents.create({ sessionId: `probe-b-${stamp}`, meta: { cwd: workDir } });
			const agentA = handleA.agent;
			const agentB = handleB.agent;
			result.sessionA = String(agentA.id);
			result.sessionB = String(agentB.id);

			// 2) 等 agent/created 监听器完成绑定。
			await sleep(300);

			const base = await ctx.systemPrompt.assemble({ scope: agentA, agent: agentA });
			result.baseSections = base.sections.map((s) => ({ name: s.name, chars: s.text.length }));
			result.baseHasProfileSection = base.sections.some((s) => s.name === "prompt-scope:profile");

			// 3) 技能全集与 mask 验证。
			const cwd = workDir;
			const skills = await ctx.skills.snapshot({ cwd });
			result.skillNames = skills.skills.map((s) => s.name).slice(0, 40);
			const victim = skills.skills.find((s) => s.name !== "")?.name;
			result.victim = victim;
			// 自定义来源技能（OpenAI 标准目录补充）只在 scope 视图出现。
			const scopedBefore = await ctx.skills.snapshot({ cwd, scope: agentA });
			const customVictim = scopedBefore.skills.find((s) => String(s.source).startsWith("openai-"))?.name;
			result.customVictim = customVictim;
			const allCwdSkills = scopedBefore.skills.map((s) => s.name).slice(0, 40);
			result.scopedSkillNames = allCwdSkills;

			// 4) 写入提示词档案 + 会话层（直接按插件数据格式写文件），验证真实装配。
			mkdirSync(join(dataDir, "prompts"), { recursive: true });
			mkdirSync(join(dataDir, "layers"), { recursive: true });
			const now = new Date().toISOString();
			const promptId = "probe-prompt";
			writeFileSync(join(dataDir, "prompts", `${promptId}.json`), JSON.stringify({
				id: promptId,
				name: "探针提示词",
				description: "probe",
				body: "你是探针会话。cwd={{cwd}} model={{model}} unknown={{nope}}",
				mode: "append",
				tags: [],
				createdAt: now,
				updatedAt: now,
			}, null, "\t"));
			const layerA = {
				scope: "session",
				key: String(agentA.id),
				planId: null,
				cwd,
				overrides: {
					promptId,
					promptAppend: "补充要求：回答要简短。",
					...(() => {
						const disabled = [victim, customVictim].filter((name) => name !== undefined);
						return disabled.length === 0 ? {} : { skills: { disabled } };
					})(),
				},
				updatedAt: now,
			};
			writeFileSync(join(dataDir, "layers", `session-${String(agentA.id)}.json`), JSON.stringify(layerA, null, "\t"));

			const patchedA = await ctx.systemPrompt.assemble({ scope: agentA, agent: agentA });
			const profileSection = patchedA.sections.find((s) => s.name === "prompt-scope:profile");
			result.profileSectionText = profileSection?.text ?? null;
			result.renderedTail = patchedA.sections.slice(-2).map((s) => ({ name: s.name, text: s.text.slice(0, 200) }));

			// 4.5) MCP 过滤验证（伪 MCP 插件全局注册 mcp:fake / mcp:other 段与工具）。
			const writeLayerA = (overrides) => {
				writeFileSync(
					join(dataDir, "layers", `session-${String(agentA.id)}.json`),
					JSON.stringify({ ...layerA, overrides }, null, "\t"),
				);
				// 模拟工具表变化，让运行时重算 agent scope 的 restrict。
				ctx.emit("tools/change");
			};
			// 诊断：tools 目录的全局视图、以及传 Agent 对象当 scope 时的视图差异。
			const toolNames = (definitions) => definitions.map((item) => item.name).filter((name) => name.startsWith("mcp__")).sort();
			result.toolDefinitions = {
				global: toolNames(ctx.tools.definitions()),
				agentObject: (() => {
					try {
						return toolNames(ctx.tools.definitions(agentA));
					}
					catch (error) {
						return String(error?.message ?? error);
					}
				})(),
			};
			const mcpView = async () => {
				const assembly = await ctx.systemPrompt.assemble({ scope: agentA, agent: agentA });
				return {
					// 被禁用的 MCP 段按设计「置空保留段名」（用于向 DSH 发出撤回写入），
					// 因此这里只统计仍有正文的 mcp 段，等价于模型实际可见的 instructions。
					sections: assembly.sections
						.filter((section) => section.name.startsWith("mcp:") && section.text.trim() !== "")
						.map((section) => section.name),
					tools: assembly.tools.map((tool) => tool.name).filter((name) => name.startsWith("mcp__")).sort(),
				};
			};
			result.mcpDefault = await mcpView();
			writeLayerA({ ...layerA.overrides, mcp: { servers: ["fake"], disabledTools: { fake: ["alpha"] } } });
			result.mcpServerFiltered = await mcpView();
			writeLayerA({ ...layerA.overrides, mcp: { servers: ["__none__"] } });
			result.mcpAllOff = await mcpView();
			writeLayerA({ ...layerA.overrides, mcp: { servers: [], knownTools: { fake: [], other: [] } } });
			result.mcpKnownEmpty = await mcpView();
			writeLayerA(layerA.overrides);

			// 5) 会话 B 不受影响。
			const patchedB = await ctx.systemPrompt.assemble({ scope: agentB, agent: agentB });
			result.sessionBProfileText = patchedB.sections.find((s) => s.name === "prompt-scope:profile")?.text ?? null;

			// 5.5) 子 agent 会话继承父会话层：新建一个 origin=subagent 的真实子 Agent。
			//      DSH 的 spawn/fork 子会话是新 Session，本插件按会话 id 读 session 层；
			//      若未复制父层，子会话的提示词、技能开关与 MCP 名单都会丢失。
			const childHandle = await ctx.agents.create({
				sessionId: `probe-child-${stamp}`,
				meta: {
					cwd: workDir,
					parentSession: String(agentA.id),
					origin: "subagent",
					delegationDepth: 1,
				},
			});
			const child = childHandle.agent;
			result.childSession = String(child.id);
			result.childHeader = {
				origin: child.session.header.origin,
				parentSession: String(child.session.header.parentSession ?? ""),
			};
			result.childHandle = true;
			await sleep(300);
			const patchedChild = await ctx.systemPrompt.assemble({ scope: child, agent: child });
			result.childProfileText = patchedChild.sections.find((s) => s.name === "prompt-scope:profile")?.text ?? null;
			if (victim !== undefined) {
				const snapChild = await ctx.skills.snapshot({ cwd, scope: child });
				result.childVictim = snapChild.skills.find((s) => s.name === victim)?.invocation ?? null;
			}
			// 子会话应当有一份自己的 session 层（复制自父层），而不是持续读父层文件。
			try {
				result.childLayer = JSON.parse(
					readFileSync(join(dataDir, "layers", `session-${String(child.id)}.json`), "utf8"),
				);
			}
			catch {
				result.childLayer = null;
			}

			// 6) 技能 mask：A 的目录里被禁技能 modelInvocable=false，B 仍为 true。
			if (victim !== undefined) {
				const snapA = await ctx.skills.snapshot({ cwd, scope: agentA });
				const snapB = await ctx.skills.snapshot({ cwd, scope: agentB });
				result.victimA = snapA.skills.find((s) => s.name === victim)?.invocation ?? null;
				result.victimB = snapB.skills.find((s) => s.name === victim)?.invocation ?? null;
				result.catalogSizeA = snapA.skills.length;
				result.catalogSizeB = snapB.skills.length;
			}
			if (customVictim !== undefined) {
				const snapA = await ctx.skills.snapshot({ cwd, scope: agentA });
				const snapB = await ctx.skills.snapshot({ cwd, scope: agentB });
				result.customVictimA = snapA.skills.find((s) => s.name === customVictim)?.invocation ?? null;
				result.customVictimB = snapB.skills.find((s) => s.name === customVictim)?.invocation ?? null;
			}

			// 7) 通过插件 HTTP 路由的 session.state / catalog / preview 也应在同一进程可见。
			result.agentsList = ctx.agents.list().map((agent) => String(agent.id));
			result.endedAt = new Date().toISOString();
		}
		catch (error) {
			result.fatal = String(error?.stack ?? error);
		}
		finally {
			try {
				mkdirSync(dirname(OUT), { recursive: true });
				writeFileSync(OUT, `${JSON.stringify(result, null, 2)}\n`);
				ctx.logger.info(`[pscope-probe] wrote ${OUT}`);
			}
			catch {
				/* 探针失败不影响宿主。 */
			}
			// 保留 agent，供外部 API 继续验证；进程退出时宿主统一回收。
			void handleA;
			void handleB;
		}
	})();
}
