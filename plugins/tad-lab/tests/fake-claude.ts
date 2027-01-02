import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { temporaryDirectory } from "./temporary-project.ts";

export type Call = {
  args: string[];
  input: string;
  cwd: string;
  environment: Record<string, string>;
};

export type FakeOptions = { setup?: object; version?: string; waiting?: string };

const LIMIT = "You've hit your limit";
/** What a fake Claude does at a usage limit, after the event that says so. */
export const failAtLimit = (event: string) => `say(${event});
  say({ type: "result", subtype: "success", is_error: true, result: "${LIMIT}", total_cost_usd: 0 });`;
export const replyAtLimit = failAtLimit(
  `{ type: "assistant", error: "rate_limit", message: { content: [] } }`,
);

/**
 * A stand-in for the `claude` program. `script` is JavaScript that can use `args`, `input` (all of
 * stdin), `isJudge`, `say(event)` and `finish(reply, costUsd)`. Every call is recorded first. A
 * run of a case starts with the set-up Claude Code reports, which `setup` can change: a null there
 * leaves the field out. In a conversation `input` is the first message, and `nextMessage()` waits
 * for another one or returns null. After it, `messageUuid` is that message's own. With a clock from
 * `controlClock`, `work(seconds)` takes that long, and after `hang(seconds)` nothing more happens.
 * `waiting` is JavaScript for the judge that is asked whether a reply waits for the user; those
 * calls are recorded apart.
 */
export function fakeClaude(
  context: TestContext,
  script: string,
  options: FakeOptions = {},
): { command: string; calls: () => Call[]; waitingCalls: () => Call[] } {
  const { setup = {}, version = "2.1.358", waiting = 'finish("no")' } = options;
  const directory = temporaryDirectory(context);
  const command = join(directory, "claude");
  const log = join(directory, "calls.jsonl");
  const waitingLog = join(directory, "waiting-calls.jsonl");
  const source = `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
if (args[0] === "--version") {
  console.log("${version} (Claude Code)");
  process.exit();
}
let messageUuid;
const nextMessage = () => {
  const bytes = [];
  const byte = Buffer.alloc(1);
  while (fs.readSync(0, byte) === 1 && byte[0] !== 10) bytes.push(byte[0]);
  if (bytes.length === 0) return null;
  const { message, uuid } = JSON.parse(Buffer.from(bytes));
  messageUuid = uuid;
  return message.content;
};
const input = args.includes("--input-format") ? nextMessage() : fs.readFileSync(0, "utf8");
const isJudge = args.includes("--system-prompt");
const isWaitingQuestion = isJudge && input.includes("still wait for the user's answer");
const model = args[args.indexOf("--model") + 1];
const call = { args, input, cwd: process.cwd(), environment: process.env };
const log = isWaitingQuestion ? ${JSON.stringify(waitingLog)} : ${JSON.stringify(log)};
fs.appendFileSync(log, JSON.stringify(call) + "\\n");
const say = (event) => console.log(JSON.stringify(event));
// Lab takes no notice of this event.
const tellClock = (time) => say({ type: "command_lifecycle", state: "lab-clock", ...time });
const work = (seconds) => {
  const done = ${JSON.stringify(directory)} + "/worked-" + Math.random();
  tellClock({ seconds, done });
  while (!fs.existsSync(done)) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
};
const hang = (seconds) => {
  tellClock({ seconds });
  setInterval(() => {}, 1000);
};
const finish = (result, total_cost_usd = 0) =>
  say({ type: "result", subtype: "success", is_error: false, result, total_cost_usd,
    modelUsage: { [model]: {} }, permission_denials: [] });
if (args.includes("--mcp-config")) {
  const own = args.filter((_, index) => args[index - 1] === "--plugin-dir");
  const plugins = [{ path: "builtin" }, ...own.map((path) => ({ name: "own", path }))];
  const config = JSON.parse(fs.readFileSync(args[args.indexOf("--mcp-config") + 1], "utf8"));
  const mcp_servers = Object.keys(config.mcpServers).map((name) => ({ name, status: "connected" }));
  const tools = args[args.indexOf("--tools") + 1].replace("Agent", "Task").split(",");
  say({ type: "system", subtype: "init", tools, plugins, mcp_servers, sandbox_enabled: true,
    claude_code_version: "${version}",
    ...${JSON.stringify(setup).replaceAll("null", "undefined")} });
}
if (isWaitingQuestion) {
  ${waiting}
} else {
  ${script}
}
`;
  writeFileSync(command, source, { mode: 0o755 });
  const read = (file: string) =>
    existsSync(file)
      ? readFileSync(file, "utf8")
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line))
      : [];
  return { command, calls: () => read(log), waitingCalls: () => read(waitingLog) };
}
