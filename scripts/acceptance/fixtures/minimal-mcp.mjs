#!/usr/bin/env node
/**
 * 最小 stdio MCP server（验收夹具）。
 *
 * 只实现 initialize / ping / tools/list / tools/call，用于验证项目 `.mcp.json`
 * 发现后通过 mcp-client 挂载的工具真的进入会话。不连接任何外部服务。
 *
 * 环境变量：
 *   MINIMAL_MCP_PREFIX —— 工具名前缀，默认 `project_mcp`。
 */
import { createInterface } from "node:readline";

const prefix = process.env.MINIMAL_MCP_PREFIX ?? "project_mcp";

const tools = [
	{
		name: `${prefix}_echo`,
		description: "Echo the given text back to the caller.",
		inputSchema: {
			type: "object",
			properties: { text: { type: "string", description: "Text to echo" } },
			required: ["text"],
			additionalProperties: false,
		},
	},
];

const input = createInterface({ input: process.stdin, crlfDelay: Infinity });

/** 写一条 JSON-RPC 响应。 */
function send(message) {
	process.stdout.write(`${JSON.stringify(message)}\n`);
}

input.on("line", (line) => {
	if (line.trim() === "") return;
	let request;
	try {
		request = JSON.parse(line);
	}
	catch {
		return;
	}
	// 通知（initialized 等）没有 id，直接忽略。
	if (request === null || typeof request !== "object" || request.id === undefined) return;
	const { id, method, params } = request;
	try {
		switch (method) {
			case "initialize":
				send({
					jsonrpc: "2.0",
					id,
					result: {
						protocolVersion: params?.protocolVersion ?? "2024-11-05",
						capabilities: { tools: {} },
						serverInfo: { name: "minimal-project-mcp", version: "0.0.1" },
						// 供「预览提示词」验收：连上后 mcp:minimal 段应有非空正文。
						instructions: "Minimal project MCP instructions for acceptance.",
					},
				});
				break;
			case "ping":
				send({ jsonrpc: "2.0", id, result: {} });
				break;
			case "tools/list":
				send({ jsonrpc: "2.0", id, result: { tools } });
				break;
			case "tools/call": {
				const name = params?.name;
				const args = params?.arguments ?? {};
				if (name === `${prefix}_echo`) {
					send({
						jsonrpc: "2.0",
						id,
						result: { content: [{ type: "text", text: String(args.text ?? "") }] },
					});
				}
				else {
					send({ jsonrpc: "2.0", id, error: { code: -32602, message: `unknown tool: ${String(name)}` } });
				}
				break;
			}
			default:
				send({ jsonrpc: "2.0", id, error: { code: -32601, message: `method not found: ${String(method)}` } });
		}
	}
	catch (error) {
		send({ jsonrpc: "2.0", id, error: { code: -32603, message: String(error) } });
	}
});
