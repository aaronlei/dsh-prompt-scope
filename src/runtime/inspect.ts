/**
 * 只读检视：技能目录、MCP 目录与最终提示词预览。
 *
 * 预览数据来自真实装配（`systemPrompt.assemble({ scope: agent, agent })`），
 * 不根据本地配置臆造；AGENTS.md 这类 durable user 消息单独从会话历史补入预览。
 *
 * @module dsh-prompt-scope/runtime/inspect
 */
import type { Agent } from "@deepseek-ai/dsh-agent";
import { renderPrompt } from "@deepseek-ai/dsh-system-prompt";
import type { SkillSummary } from "@deepseek-ai/dsh-skill";
import { isSkillEnabled } from "./merge.ts";
import {
	PROFILE_SECTION,
	SessionRuntime,
	mcpSectionServer,
	type EffectiveContext,
} from "./session-runtime.ts";
import type {
	EffectiveConfigRecord,
	McpServerItem,
	McpToolItem,
	PreviewResult,
	PreviewSection,
	SkillCatalogItem,
} from "./types.ts";
import { estimateTokens } from "./util.ts";

/** 段来源推断。 */
export function sectionSource(name: string): string {
	if (name === PROFILE_SECTION) return "prompt-scope";
	if (name.startsWith("mcp:")) return `mcp:${name.slice(4)}`;
	if (name.startsWith("deployment:")) return "deployment";
	if (name.startsWith("harness:")) return "harness";
	if (name.startsWith("tool:")) return `tool:${name.slice(5)}`;
	if (name.startsWith("web:")) return "web";
	if (name.startsWith("plan:")) return "plan";
	return "host";
}

/** 段是否允许用户在预览面板里停用（只有本插件段可编辑）。 */
function sectionReadonly(name: string): boolean {
	return name !== PROFILE_SECTION;
}

/**
 * 技能目录项：宿主可见的技能（global + Agent 预设层）+ 插件补充发现的目录技能。
 *
 * 宿主那部分走 `runtime.globalSkills(agent, ...)`，与 mask provider 用同一套读取函数，
 * 避免"面板列到的"与"能开关的"出现两套口径。没有活跃 Agent（配置页）时走
 * `runtime.hostSkillsGlobalView`，按默认 Agent 预设的 scope 读取，保证预设
 * `customSkillDirs`（如 dsh-doc）同样出现在列表里。
 */
export async function skillsCatalog(
	runtime: SessionRuntime,
	agent: Agent | undefined,
	cwd: string,
): Promise<SkillCatalogItem[]> {
	const effective: EffectiveConfigRecord | undefined = agent === undefined ? undefined : runtime.effective(agent).config;
	const enabledOf = (name: string): boolean => (effective === undefined ? true : isSkillEnabled(effective.skills, name));
	const disabledSources = runtime.skillSources().disabledSkillSources;
	// 无活跃 Agent 时退化为 global 层视图（纯浏览场景）。
	const hosted = agent === undefined
		? await runtime.hostSkillsGlobalView(cwd)
		: await runtime.globalSkills(agent, cwd);
	const hostedNames = new Set(hosted.map((summary) => summary.name));
	const items: SkillCatalogItem[] = hosted
		.filter((summary) => !disabledSources.includes(summary.source))
		.map((summary) => ({
			name: summary.name,
			description: summary.description,
			source: summary.source,
			provider: summary.provider,
			...(summary.path !== undefined ? { path: summary.path } : {}),
			...(summary.whenToUse !== undefined ? { whenToUse: summary.whenToUse } : {}),
			modelInvocable: summary.invocation.modelInvocable,
			userInvocable: summary.invocation.userInvocable,
			enabled: enabledOf(summary.name),
		}));
	for (const skill of runtime.customSkills(cwd)) {
		if (hostedNames.has(skill.name)) continue;
		if (disabledSources.includes(skill.source)) continue;
		items.push({
			name: skill.name,
			description: skill.description,
			source: skill.source,
			provider: "prompt-scope:skills",
			path: skill.path,
			...(skill.whenToUse !== undefined ? { whenToUse: skill.whenToUse } : {}),
			modelInvocable: skill.modelInvocable,
			userInvocable: skill.userInvocable,
			enabled: enabledOf(skill.name),
		});
	}
	return items.sort((left, right) => left.name.localeCompare(right.name));
}

/** 把一个全局技能摘要渲染成面板条目（保留给未来使用）。 */
export function skillItem(summary: SkillSummary, enabled: boolean): SkillCatalogItem {
	return {
		name: summary.name,
		description: summary.description,
		source: summary.source,
		provider: summary.provider,
		modelInvocable: summary.invocation.modelInvocable,
		userInvocable: summary.invocation.userInvocable,
		enabled,
	};
}

/**
 * MCP 目录：从全局工具名与全局装配的 instructions 段推断 server 与工具。
 *
 * @param runtime - 会话运行时。
 * @param agent - 查看者；缺省时按“全部启用”展示。
 * @returns server 列表。
 */
export async function mcpCatalog(runtime: SessionRuntime, agent: Agent | undefined): Promise<McpServerItem[]> {
	const ctx = runtime.context();
	const servers = new Map<string, { toolNames: Map<string, McpToolItem>; hasSection: boolean }>();
	const ensure = (server: string) => {
		let entry = servers.get(server);
		if (entry === undefined) {
			entry = { toolNames: new Map(), hasSection: false };
			servers.set(server, entry);
		}
		return entry;
	};
	// 按 agent 的父 scope 视图列举：预设层与祖先 scope 里的 MCP client 才可见
	// （无 agent 时退化为全局）。不能直接用 agent 视图：插件自己的 restrict 也是
	// 注册在该 scope 上，会把「已被本会话禁用」的工具从目录里抹掉，面板就无法再启用它。
	const toolNames = agent === undefined
		? ctx.tools.definitions().map((definition) => definition.name)
		: runtime.mcpToolNames(agent);
	for (const name of toolNames) {
		const parsed = SessionRuntime.parseMcpToolName(name);
		if (parsed === undefined) continue;
		const entry = ensure(parsed.server);
		entry.toolNames.set(parsed.raw, { name: parsed.raw, publicName: name, enabled: true });
	}
	try {
		const assembly = agent === undefined
			? await ctx.systemPrompt.assemble()
			: await ctx.systemPrompt.assemble({ scope: agent, agent });
		for (const section of assembly.sections) {
			if (!section.name.startsWith("mcp:")) continue;
			const server = mcpSectionServer(section.name);
			if (server === undefined) continue;
			ensure(server).hasSection = true;
		}
	}
	catch {
		/* 装配失败时只按工具推断 server。 */
	}
	const effective: EffectiveConfigRecord | undefined = agent === undefined ? undefined : runtime.effective(agent).config;
	const items: McpServerItem[] = [];
	for (const [server, entry] of servers) {
		const serverEnabled = effective === undefined ? true : runtime.isServerEnabled(effective, server);
		const tools: McpToolItem[] = [...entry.toolNames.values()]
			.map((tool) => ({
				...tool,
				enabled: effective === undefined ? true : runtime.isToolEnabled(effective, tool.publicName),
			}))
			.sort((left, right) => left.name.localeCompare(right.name));
		items.push({ name: server, enabled: serverEnabled, connected: entry.hasSection || tools.length > 0, tools });
	}
	return items.sort((left, right) => left.name.localeCompare(right.name));
}

/** 预览的可选覆盖：编辑提示词档案时预演，不写入会话配置。 */
export interface PreviewOverride {
	/** 覆盖本插件提示词段的文本；undefined = 使用会话当前配置。 */
	profileText?: string;
}

/**
 * 最终提示词预览。
 *
 * @param runtime - 会话运行时。
 * @param agent - 目标会话的活跃 Agent。
 * @param ignoreAgentsMd - 是否排除宿主读取的 AGENTS.md 段。
 * @param override - 可选的段落文本覆盖（编辑时预演）。
 * @returns 段落元数据与渲染全文。
 */
export async function previewPrompt(
	runtime: SessionRuntime,
	agent: Agent,
	ignoreAgentsMd: boolean,
	override?: PreviewOverride,
): Promise<PreviewResult> {
	const ctx = runtime.context();
	const effective: EffectiveContext = runtime.effective(agent);
	const assembly = await ctx.systemPrompt.assemble({ scope: agent, agent });
	const overriddenSections = override?.profileText === undefined
		? assembly.sections
		: assembly.sections.map((section) => section.name === PROFILE_SECTION
			? { ...section, text: override.profileText! }
			: section);
	// order 取装配结果的真实段顺序值，不是数组下标：档案预演给的是 0/3050/10200，
	// 两种模式必须同口径，否则同一段落两处显示不同的数。
	// DSH 0.2.3 起 `AssembledSection` 才携带 `order`；更早的宿主没有该字段，
	// 此时省略而不是退回下标——下标是「第几段」，与段顺序值是两回事。
	const sections: PreviewSection[] = overriddenSections.map((section) => {
		const order = (section as { order?: number }).order;
		return {
			name: section.name,
			...(typeof order === "number" ? { order } : {}),
			source: sectionSource(section.name),
			text: section.text,
			chars: section.text.length,
			tokens: estimateTokens(section.text),
			enabled: true,
			readonly: sectionReadonly(section.name),
		};
	});
	if (!ignoreAgentsMd) {
		const instructionText = latestInstructionsText(agent);
		if (instructionText !== undefined) {
			sections.push({
				name: "agent-instructions:AGENTS.md",
				// 指令文件走 user-role 快照，不属于 system 段序列，没有段顺序值；
				// 缺省而不是编一个数，界面据此显示「—」。
				source: "agent-instructions",
				text: instructionText,
				chars: instructionText.length,
				tokens: estimateTokens(instructionText),
				enabled: true,
				readonly: true,
			});
		}
	}
	let rendered: string;
	try {
		rendered = renderPrompt(overriddenSections === assembly.sections ? assembly : { ...assembly, sections: overriddenSections });
	}
	catch {
		rendered = sections.map((section) => section.text).join("\n\n");
	}
	return {
		sections,
		rendered,
		chars: rendered.length,
		tokens: estimateTokens(rendered),
	};
}

/** 从会话历史里取最近一次 AGENTS.md 指令文本。 */
function latestInstructionsText(agent: Agent): string | undefined {
	const session = agent.session as unknown as {
		seq: number;
		eventAt?: (seq: number) => { type?: string; data?: unknown } | undefined;
	};
	const eventAt = session.eventAt;
	if (typeof eventAt !== "function") return undefined;
	for (let index = session.seq - 1; index >= 0; index -= 1) {
		const event = eventAt.call(session, index);
		if (event?.type !== "user/message") continue;
		const data = event.data as { source?: { kind?: string }; content?: unknown } | undefined;
		if (data?.source?.kind !== "agent-instructions") continue;
		const text = textOfContent(data.content);
		if (text !== undefined && text.trim() !== "") return text;
	}
	return undefined;
}

/** 从消息 content 里拼出文本。 */
function textOfContent(content: unknown): string | undefined {
	if (!Array.isArray(content)) return undefined;
	const parts: string[] = [];
	for (const block of content) {
		const record = block as { type?: string; text?: unknown };
		if (record?.type === "text" && typeof record.text === "string") parts.push(record.text);
	}
	return parts.length === 0 ? undefined : parts.join("\n");
}
