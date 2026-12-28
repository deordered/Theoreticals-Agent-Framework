/** Answers Claude Code's permission requests in place of a person, as an MCP server on stdio. */
import { lstatSync, readFileSync, readlinkSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, resolve, sep } from "node:path";
import { createInterface } from "node:readline";
import type { AnswerRule } from "./case.ts";

export type Decision =
  { behavior: "allow"; updatedInput: unknown } | { behavior: "deny"; message: string };

/** One of a case's answers. `say` answers any question in words, instead of with an option. */
export type HostRule = AnswerRule | { question: string; say: string };

type Fields = { [name: string]: unknown };

/** Tools a run may use as they are. Bash is here because every run has the sandbox on. */
const ALLOWED_TOOLS = new Set([
  "Agent",
  "Bash",
  "EnterPlanMode",
  "ExitPlanMode",
  "Skill",
  "TaskCreate",
  "TaskGet",
  "TaskList",
  "TaskOutput",
  "TaskStop",
  "TaskUpdate",
  "TodoWrite",
  "ToolSearch",
]);

/** File tools, and the fields that hold a path. The first one is required where it's marked. */
const FILE_TOOLS = new Map([
  ["Read", { paths: ["file_path"], needsPath: true }],
  ["Edit", { paths: ["file_path"], needsPath: true }],
  ["Write", { paths: ["file_path"], needsPath: true }],
  ["NotebookEdit", { paths: ["notebook_path"], needsPath: true }],
  ["Glob", { paths: ["path", "pattern"], needsPath: false }],
  ["Grep", { paths: ["path"], needsPath: false }],
]);

/** Inside the repo, but they decide what a run may do. */
const PROTECTED = [".git", ".claude/settings.json", ".claude/settings.local.json"];

/** Allows only what a run needs: a fixed list of tools, and files inside its throwaway repo. */
export function answerRequest(
  toolName: string,
  input: unknown,
  rules: HostRule[],
  repo: string,
): Decision {
  if (toolName === "AskUserQuestion") {
    return answerDialog(input, rules);
  }
  if (ALLOWED_TOOLS.has(toolName)) {
    return { behavior: "allow", updatedInput: input };
  }
  const fileTool = FILE_TOOLS.get(toolName);
  if (!fileTool) {
    return deny(`${toolName} isn't available here`);
  }
  const given = fileTool.paths
    .map((field) => asFields(input)[field])
    .filter((path) => path !== undefined);
  const isAllowed =
    (given.length > 0 || !fileTool.needsPath) && given.every((path) => isOpen(path, repo));
  return isAllowed
    ? { behavior: "allow", updatedInput: input }
    : deny(`${toolName} only works on files inside ${repo}, apart from git's and its settings`);
}

function deny(message: string): Decision {
  return { behavior: "deny", message };
}

function answerDialog(input: unknown, rules: HostRule[]): Decision {
  const { questions } = asFields(input);
  if (!Array.isArray(questions) || questions.length === 0) {
    return deny("the dialog has no questions");
  }
  const answers: Record<string, string> = {};
  for (const question of questions) {
    const { question: text } = asFields(question);
    const label = chooseOption(question, rules);
    if (label === undefined) {
      return deny("every question needs options to choose from");
    }
    answers[String(text)] = label;
  }
  return { behavior: "allow", updatedInput: { ...asFields(input), answers } };
}

/** What the first matching rule says or names, or else the first label. */
function chooseOption(question: unknown, rules: HostRule[]): string | undefined {
  const { question: text, options } = asFields(question);
  const labels = (Array.isArray(options) ? options : [])
    .map((option) => asFields(option))
    .map(({ label }) => label)
    .filter((label) => typeof label === "string");
  const named = rules
    .filter((rule) => new RegExp(rule.question).test(String(text)))
    .map((rule) =>
      "say" in rule ? rule.say : labels.find((label) => new RegExp(rule.choose).test(label)),
    )
    .find((label) => label !== undefined);
  return named ?? labels[0];
}

function asFields(value: unknown): Fields {
  return typeof value === "object" && value !== null ? (value as Fields) : {};
}

/** Whether a path stays inside the repo and isn't protected, however it's written. */
function isOpen(path: unknown, repo: string): boolean {
  if (typeof path !== "string" || path === "" || path.startsWith("~")) {
    return false;
  }
  const full = isAbsolute(path) ? path : `${repo}${sep}${path}`;
  const root = followLinks(repo);
  // Links and ".." give different places depending on which is worked out first, so try both.
  return [followLinks(full), followLinks(resolve(full))].every(
    (place) =>
      isWithin(place, root) && !PROTECTED.some((name) => isWithin(place, join(root, name))),
  );
}

function isWithin(path: string, folder: string): boolean {
  return path === folder || path.startsWith(`${folder}${sep}`);
}

/** Where a path really leads, including for files that don't exist yet. */
function followLinks(path: string): string {
  const parts = path.split(sep);
  let place: string = sep;
  let linksLeft = 40;
  while (parts.length > 0) {
    const part = parts.shift();
    if (!part || part === ".") continue;
    const next = part === ".." ? dirname(place) : join(place, part);
    if (!lstatSync(next, { throwIfNoEntry: false })?.isSymbolicLink()) {
      place = next;
      continue;
    }
    linksLeft -= 1;
    if (linksLeft === 0) throw new Error(`${path} has too many links`);
    const target = readlinkSync(next);
    if (isAbsolute(target)) place = sep;
    parts.unshift(...target.split(sep));
  }
  return place;
}

const DECIDE_TOOL = {
  name: "decide",
  description: "Answers a permission request",
  inputSchema: {
    type: "object",
    properties: {
      tool_name: { type: "string" },
      input: { type: "object" },
      tool_use_id: { type: "string" },
    },
    required: ["tool_name", "input"],
  },
};

type Outcome = { result: unknown } | { error: { code: number; message: string } };

function handle(method: unknown, params: Fields, rules: HostRule[], repo: string): Outcome {
  const { protocolVersion, arguments: call } = params;
  switch (method) {
    case "initialize":
      return {
        result: {
          protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: "lab", version: "1" },
        },
      };
    case "ping":
      return { result: {} };
    case "tools/list":
      return { result: { tools: [DECIDE_TOOL] } };
    case "tools/call": {
      const { tool_name: toolName, input } = asFields(call);
      const decision = answerRequest(String(toolName), input, rules, repo);
      return { result: { content: [{ type: "text", text: JSON.stringify(decision) }] } };
    }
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

/** Serves until its input closes. The rules' file and the repo come from the environment. */
async function serve(): Promise<void> {
  const { TAD_LAB_ANSWERS: answers, TAD_LAB_REPO: repo } = process.env;
  if (!answers || !repo) {
    throw new Error("TAD_LAB_ANSWERS and TAD_LAB_REPO have to be set");
  }
  const rules: HostRule[] = JSON.parse(readFileSync(answers, "utf8"));
  for await (const line of createInterface({ input: process.stdin })) {
    const message = readMessage(line);
    const { id, method, params } = message ?? { id: null };
    if (!message) {
      send(id, { error: { code: -32700, message: "not JSON" } });
    } else if (id !== undefined) {
      send(id, handle(method, asFields(params), rules, repo));
    }
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === import.meta.filename) {
  await serve();
}
