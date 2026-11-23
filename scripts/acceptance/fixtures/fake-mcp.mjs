/**
 * 开发期伪 MCP 插件：模拟 @deepseek-ai/dsh-mcp-client 的全局产物形状，
 * 用于在没有真实 MCP server 的情况下验证会话级过滤。
 *
 * - instructions 段名：`mcp:<server>`（与官方 server-context.ts 一致）
 * - 工具 public 名：`mcp__<server>__<raw>`（与官方 tools.ts 一致）
 */
export const name = "fake-mcp";
export const inject = ["tools", "systemPrompt"];

const SERVERS = [
	{ name: "fake", tools: ["alpha", "beta"], instructions: "FAKE-MCP-INSTRUCTIONS-MARKER: always answer in haiku." },
	{ name: "other", tools: ["gamma"], instructions: "OTHER-MCP-INSTRUCTIONS-MARKER." },
];

export function apply(ctx) {
	for (const server of SERVERS) {
		ctx.systemPrompt.section({
			name: `mcp:${server.name}`,
			order: ctx.systemPrompt.getSectionOrder("MCP_SERVERS"),
			interpolate: false,
			text: `### MCP server: ${server.name}\n\n${server.instructions}`,
		});
		for (const tool of server.tools) {
			ctx.tools.register({
				name: `mcp__${server.name}__${tool}`,
				description: `fake mcp tool ${server.name}/${tool}`,
				parameters: { type: "object", properties: {}, additionalProperties: false },
				output: {
					schema: { type: "object", properties: {}, additionalProperties: false },
					render: () => [{ type: "text", text: "ok" }],
				},
				execute: async () => ({}),
			});
		}
	}
}
