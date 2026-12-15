/**
 * 只读检视：技能目录、MCP 目录与最终提示词预览。
 *
 * 预览数据来自真实装配（`systemPrompt.assemble({ scope: agent, agent })`），
 * 不根据本地配置臆造；AGENTS.md 这类 durable user 消息单独从会话历史补入预览。
 *
 * @module dsh-prompt-scope/runtime/inspect
 */
import type { Agent } from "@deepseek-ai/dsh-agent";
import type { ScopeKey } from "@deepseek-ai/dsh-scope";
import { renderPrompt } from "@deepseek-ai/dsh-system-prompt";
import { pluginToolGroupOf, pluginToolServer } from "../plugin-tools.ts";
import { isPluginGroupEnabled, isSkillEnabled } from "./merge.ts";
import { MCP_RESOURCE_SECTION, filterMcpResourceSection } from "./mcp-resource-scope.ts";
import {
	PROFILE_SECTION,
	SessionRuntime,
	mcpSectionServer,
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
	if (name.startsWith("plugin:")) {
		const plugin = name.slice("plugin:".length).split(":")[0];
		return plugin === "" ? "plugin" : `plugin:${plugin}`;
	}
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

/**
 * MCP 目录：从全局工具名与全局装配的 instructions 段推断 server 与工具。
 *
 * 非 `mcp__` 的宿主工具按名字首段聚成伪 server `plugin:<组名>`：宿主不提供
 * 「工具属于哪个插件」的元数据，首段是唯一能自动推导的分组依据
 *（`mcp_connector_*` 一组、`read_file` 一组、无下划线的 `shell` 自成一组）。
 *
 * @param runtime - 会话运行时。
 * @param agent - 查看者；缺省时按“全部启用”展示。
 * @param options.includeExcluded - 是否返回已被全局排除的组（管理页需要，会话面板不需要）。
 * @returns server 列表。
 */
export async function mcpCatalog(
	runtime: SessionRuntime,
	agent: Agent | undefined,
	options: { includeExcluded?: boolean } = {},
): Promise<McpServerItem[]> {
	const ctx = runtime.context();
	const excluded = runtime.disabledPluginToolSources();
	const includeExcluded = options.includeExcluded === true;
	const servers = new Map<string, {
		toolNames: Map<string, McpToolItem>;
		hasSection: boolean;
		kind?: "plugin";
		group?: string;
	}>();
	const ensure = (server: string) => {
		let entry = servers.get(server);
		if (entry === undefined) {
			entry = { toolNames: new Map(), hasSection: false };
			servers.set(server, entry);
		}
		return entry;
	};
	/** 伪 server：由工具名首段聚合出的插件工具组（没有 instructions 段）。 */
	const ensurePlugin = (server: string, group: string) => {
		const entry = ensure(server);
		entry.kind = "plugin";
		entry.group = group;
		return entry;
	};
	// 按会话工具视图列举（父 scope ∪ agent scope，含 PTC 根的程序绑定）：预设层与祖先
	// scope 里的 MCP client、只在 agent scope 注册的工具都看得见（无 agent 时退化为全局）。
	// 被本插件 restrict 隐藏的名字仍在父视图里，所以目录不会漏掉「已禁用、可再启用」的工具。
	const toolNames = agent === undefined
		? ctx.tools.getAll().map((definition) => definition.name)
		: runtime.mcpToolDefinitions(agent).map((definition) => definition.name);
	for (const name of toolNames) {
		const parsed = SessionRuntime.parseMcpToolName(name);
		if (parsed !== undefined) {
			ensure(parsed.server).toolNames.set(parsed.raw, { name: parsed.raw, publicName: name, enabled: true });
			continue;
		}
		// 本插件自己的管理工具不参与自管：与「插件工具」页的归属表同一口径，
		// 否则面板会多出一批归属表里没有的伪 server。
		if (name.startsWith("pscope_")) continue;
		// 插件工具：按名字首段聚成伪 server。工具名保留完整写法——模型看到的就是它，
		// `disabledTools` 里记录的也是它，两边同一口径才能互相对上。
		const group = pluginToolGroupOf(name);
		if (group === undefined) continue;
		// 会话面板不展示已被全局排除的组：否则勾上也不会生效（全局排除优先）。
		if (!includeExcluded && excluded.includes(group)) continue;
		ensurePlugin(pluginToolServer(group), group).toolNames.set(name, { name, publicName: name, enabled: true });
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
		// 全局排除的组：管理页仍要列出来（否则无法取消排除），但一律显示为停用。
		const groupExcluded = entry.group !== undefined && excluded.includes(entry.group);
		const serverEnabled = groupExcluded
			? false
			: (effective === undefined
				? true
				: entry.group !== undefined
					? isPluginGroupEnabled(effective.pluginTools, entry.group)
					// 项目 server 与宿主 MCP 的启用来源不同：前者看项目级层覆盖，
					// 后者看能力方案的 mcp 名单。用带 Agent 的判定分流。
					: runtime.isServerEnabledForAgent(agent!, effective, server));
		const tools: McpToolItem[] = [...entry.toolNames.values()]
			.map((tool) => ({
				...tool,
				enabled: groupExcluded
					? false
					: (effective === undefined
						? true
						: runtime.isToolEnabledForAgent(agent!, effective, tool.publicName, excluded)),
			}))
			.sort((left, right) => left.name.localeCompare(right.name));
		items.push({
			name: server,
			enabled: serverEnabled,
			connected: entry.hasSection || tools.length > 0,
			tools,
			// 真实 server 不带这两个字段：既有输出保持不变，面板按 `kind === "plugin"` 区分。
			...(entry.kind === undefined ? {} : { kind: entry.kind }),
			...(entry.group === undefined ? {} : { group: entry.group }),
		});
	}
	return items.sort((left, right) => left.name.localeCompare(right.name));
}

/** 预览的可选覆盖：编辑人设档案时预演，不写入会话配置。 */
export interface PreviewOverride {
	/** 覆盖本插件提示词段的文本；undefined = 使用会话当前配置。 */
	profileText?: string;
}

/** 预览的段过滤：按保存后的状态藏掉某些项目 MCP 段。 */
export interface PreviewOptions {
	/** 保存后会断开、因此要从预览里排除的项目 server（`mcp:<server>` 与 `:tools` 段）。 */
	hiddenMcpServers?: readonly string[];
	/** 装配作用域：项目 MCP 的草稿预览用派生作用域（以本会话为父）才能看到临时挂载的段。 */
	assembleScope?: ScopeKey;
}

/**
 * 系统提示词预览（**只含 system 段**）。
 *
 * 指令文件（`AGENTS.md` / `CLAUDE.md`）是 durable user 消息，与 system prompt 是两个
 * 独立对象，不混进这里——由 `preview.instructions`（`SessionRuntime.previewInstructions`）单独预览。
 *
 * @param runtime - 会话运行时。
 * @param agent - 目标会话的活跃 Agent。
 * @param override - 可选的段落文本覆盖（编辑时预演）。
 * @param options - 段过滤：项目 MCP 的开关还是草稿时，排除保存后会断开的 server 段。
 * @returns 段落元数据与渲染全文。
 */
export async function previewPrompt(
	runtime: SessionRuntime,
	agent: Agent,
	override?: PreviewOverride,
	options?: PreviewOptions,
): Promise<PreviewResult> {
	const ctx = runtime.context();
	const assembly = await ctx.systemPrompt.assemble({ scope: options?.assembleScope ?? agent, agent });
	const hidden = new Set(options?.hiddenMcpServers ?? []);
	const overriddenSections = (override?.profileText === undefined
		? assembly.sections
		: assembly.sections.map((section) => section.name === PROFILE_SECTION
			? { ...section, text: override.profileText! }
			: section))
		// 项目 server 的段只有连上才会注册；草稿关掉的项要按「保存后不再存在」展示。
		.filter((section) => {
			const server = mcpSectionServer(section.name);
			return server === undefined || !hidden.has(server);
		})
		.map((section) => {
			// 共享资源段按 server 名单分发，同样要去掉保存后会断开的项目 server。
			if (section.name !== MCP_RESOURCE_SECTION || hidden.size === 0) return section;
			const text = filterMcpResourceSection(section.text, (server) => !hidden.has(server));
			return text === section.text ? section : { ...section, text };
		});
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
	let rendered: string;
	try {
		const unchanged = hidden.size === 0 && override?.profileText === undefined;
		rendered = renderPrompt(unchanged ? assembly : { ...assembly, sections: overriddenSections });
	}
	catch {
		rendered = overriddenSections.map((section) => section.text).join("\n\n");
	}
	return {
		sections,
		rendered,
		chars: rendered.length,
		tokens: estimateTokens(rendered),
	};
}
