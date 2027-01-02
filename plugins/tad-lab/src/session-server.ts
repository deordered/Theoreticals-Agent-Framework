/**
 * Stands in for the other sessions of a case, with T3 Code's tools for threads, as an MCP server on
 * stdio. It reaches nothing and stores nothing: what was sent is read from the run's own events.
 */
import { realpathSync } from "node:fs";
import { asFields, serve } from "./stdio-server.ts";

export const SESSION_SERVER = "t3-code";

const TOOLS = [
  {
    name: "t3_thread_list",
    description: "Newest first by project or `allProjects`.",
    inputSchema: {
      type: "object",
      properties: {
        allProjects: { type: "boolean" },
        archived: { type: "boolean" },
        cursor: { type: "integer", minimum: 0 },
        includeSubagents: { type: "boolean" },
        limit: { type: "integer", minimum: 1 },
        projectId: { type: "string" },
        settled: { type: "boolean" },
        statuses: { type: "array", items: { type: "string" } },
        titleContains: { type: "string" },
      },
    },
  },
  {
    name: "t3_thread_send",
    description: "Sends a message to a thread.",
    inputSchema: {
      type: "object",
      properties: {
        threadId: { type: "string" },
        message: { type: "string" },
        mode: { type: "string", enum: ["auto", "queue", "steer", "restart"] },
      },
      required: ["threadId", "message"],
    },
  },
];

/** A title, or a title with the model that the session runs. Without one, it's Claude Opus. */
export type OtherSession = string | { title: string; model: string };

/** The names by which Claude Code knows them. */
export const SESSION_TOOLS = TOOLS.map(({ name }) => `mcp__${SESSION_SERVER}__${name}`);
export const [, SEND_TOOL] = SESSION_TOOLS;

export function listThreads(sessions: OtherSession[]) {
  return sessions.map((session, index) => {
    const { title, model } =
      typeof session === "string" ? { title: session, model: "claude-opus-5-6" } : session;
    return { threadId: `thread-${index + 1}`, title, status: "idle", model };
  });
}

export function callSessionTool(name: string, input: unknown, sessions: OtherSession[]) {
  const threads = listThreads(sessions);
  const { titleContains, threadId, message } = asFields(input);
  if (name === "t3_thread_list") {
    const wanted = typeof titleContains === "string" ? titleContains.toLowerCase() : "";
    return answer({ threads: threads.filter(({ title }) => title.toLowerCase().includes(wanted)) });
  }
  if (name !== "t3_thread_send") return fail(`there is no tool ${name}`);
  if (typeof threadId !== "string" || typeof message !== "string") {
    return fail("t3_thread_send needs a threadId and a message");
  }
  return threads.some((thread) => thread.threadId === threadId)
    ? answer({ status: "started", threadId })
    : fail(`there is no thread ${threadId}`);
}

type ToolResult = { content: { type: "text"; text: string }[]; isError?: true };

function answer(value: unknown): ToolResult {
  return { content: [{ type: "text", text: JSON.stringify(value) }] };
}

function fail(text: string): ToolResult {
  return { content: [{ type: "text", text }], isError: true };
}

if (process.argv[1] && realpathSync(process.argv[1]) === import.meta.filename) {
  const { TAD_LAB_SESSIONS: titles = "[]" } = process.env;
  const sessions: OtherSession[] = JSON.parse(titles);
  await serve({
    name: SESSION_SERVER,
    tools: TOOLS,
    call: (name, input) => callSessionTool(name, input, sessions),
  });
}
