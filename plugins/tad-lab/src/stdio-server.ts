/** What Lab's MCP servers share: one JSON-RPC message per line, on standard input and output. */
import { createInterface } from "node:readline";

export type Fields = { [name: string]: unknown };

export type McpServer = {
  name: string;
  tools: { name: string; description: string; inputSchema: object }[];
  /** The result of `tools/call` for the tool of this name. */
  call: (name: string, input: unknown) => unknown;
};

type Outcome = { result: unknown } | { error: { code: number; message: string } };

export function asFields(value: unknown): Fields {
  return typeof value === "object" && value !== null ? (value as Fields) : {};
}

function handle(method: unknown, params: Fields, server: McpServer): Outcome {
  const { protocolVersion, name, arguments: input } = params;
  switch (method) {
    case "initialize":
      return {
        result: {
          protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: server.name, version: "1" },
        },
      };
    case "ping":
      return { result: {} };
    case "tools/list":
      return { result: { tools: server.tools } };
    case "tools/call":
      return { result: server.call(String(name), input) };
    default:
      return { error: { code: -32601, message: `unknown method: ${method}` } };
  }
}

function readMessage(line: string): Fields | undefined {
  try {
    return asFields(JSON.parse(line));
  } catch {
    return undefined;
  }
}

function send(id: unknown, outcome: Outcome): void {
  console.log(JSON.stringify({ jsonrpc: "2.0", id, ...outcome }));
}

/** Serves until its input closes. */
export async function serve(server: McpServer): Promise<void> {
  for await (const line of createInterface({ input: process.stdin })) {
    const message = readMessage(line);
    const { id, method, params } = message ?? { id: null };
    if (!message) {
      send(id, { error: { code: -32700, message: "not JSON" } });
    } else if (id !== undefined) {
      send(id, handle(method, asFields(params), server));
    }
  }
}
