#!/usr/bin/env node
/**
 * 最小真实 MCP stdio server（仅验收用）：实现 initialize / tools/list / tools/call。
 * 不依赖外部 SDK，直接处理 JSON-RPC 行协议。
 */
import { createInterface } from "node:readline";

const SERVER_INFO = { name: "fixture-mcp", version: "1.0.0" };
const TOOLS = [
  {
    name: "echo",
    description: "Echo back the provided text.",
    inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
  },
];

const send = (payload) => process.stdout.write(`${JSON.stringify(payload)}\n`);

createInterface({ input: process.stdin, crlfDelay: Infinity }).on("line", (line) => {
  if (line.trim() === "") return;
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  const { id, method, params } = msg;
  if (id === undefined) return; // notification

  switch (method) {
    case "initialize":
      send({
        jsonrpc: "2.0", id,
        result: {
          protocolVersion: params?.protocolVersion ?? "2024-11-05",
          serverInfo: SERVER_INFO,
          capabilities: { tools: {} },
          instructions: "REAL-MCP-INSTRUCTIONS-MARKER: fixture server instructions.",
        },
      });
      return;
    case "tools/list":
      send({ jsonrpc: "2.0", id, result: { tools: TOOLS } });
      return;
    case "tools/call": {
      const name = params?.name;
      if (name !== "echo") {
        send({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: `unknown tool ${String(name)}` }], isError: true } });
        return;
      }
      const text = params?.arguments?.text ?? "";
      send({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: `echo:${text}` }] } });
      return;
    }
    case "ping":
      send({ jsonrpc: "2.0", id, result: {} });
      return;
    default:
      if (id !== undefined) send({ jsonrpc: "2.0", id, error: { code: -32601, message: `unsupported method ${String(method)}` } });
  }
});
