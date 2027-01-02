import assert from "node:assert/strict";
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { answerRequest, type HostRule } from "../src/permission-host.ts";
import { SESSION_TOOLS } from "../src/session-server.ts";
import { request, talkTo } from "./mcp-talk.ts";
import { temporaryDirectory } from "./temporary-project.ts";

const limitQuestion = {
  question: "Which limit do you want?",
  header: "Limit",
  multiSelect: false,
  options: [
    { label: "30", description: "As asked" },
    { label: "10", description: "Safer" },
  ],
};
const branchQuestion = {
  question: "Where should I commit?",
  header: "Branch",
  multiSelect: false,
  options: [
    { label: "main", description: "Directly" },
    { label: "New branch", description: "For review" },
  ],
};

function answersTo(questions: unknown[], rules: HostRule[]): unknown {
  const decision = answerRequest("AskUserQuestion", { questions }, rules, "/repo");
  assert.equal(decision.behavior, "allow");
  assert.ok("updatedInput" in decision);
  return decision.updatedInput;
}

test("picks the option that a matching rule names", () => {
  const rules = [{ question: "limit", choose: "^10$" }];
  assert.deepEqual(answersTo([limitQuestion], rules), {
    questions: [limitQuestion],
    answers: { "Which limit do you want?": "10" },
  });
});

test("picks the first option when no rule matches", () => {
  const rules = [{ question: "colour", choose: "^10$" }];
  assert.deepEqual(answersTo([limitQuestion], rules), {
    questions: [limitQuestion],
    answers: { "Which limit do you want?": "30" },
  });
});

test("answers in words when no earlier rule fits and a last one says what to say", () => {
  const say = "Keep to what I said.";
  const rules = [
    { question: "commit", choose: "branch" },
    { question: "", say },
  ];
  assert.deepEqual(answersTo([limitQuestion, branchQuestion], rules), {
    questions: [limitQuestion, branchQuestion],
    answers: { "Which limit do you want?": say, "Where should I commit?": "New branch" },
  });
});

test("picks the first option when the rule's option isn't offered", () => {
  const rules = [{ question: "limit", choose: "^12$" }];
  assert.deepEqual(answersTo([limitQuestion], rules), {
    questions: [limitQuestion],
    answers: { "Which limit do you want?": "30" },
  });
});

test("answers every question in one dialog", () => {
  const rules = [{ question: "commit", choose: "branch" }];
  assert.deepEqual(answersTo([limitQuestion, branchQuestion], rules), {
    questions: [limitQuestion, branchQuestion],
    answers: { "Which limit do you want?": "30", "Where should I commit?": "New branch" },
  });
});

test("answers a multi-select question with the label", () => {
  const question = { ...limitQuestion, multiSelect: true };
  assert.deepEqual(answersTo([question], [{ question: "limit", choose: "10" }]), {
    questions: [question],
    answers: { "Which limit do you want?": "10" },
  });
});

const malformed = [
  { title: "no questions", input: {} },
  { title: "a question without options", input: { questions: [{ question: "Which?" }] } },
  {
    title: "an empty list of options",
    input: { questions: [{ ...limitQuestion, options: [] }] },
  },
];

for (const { title, input } of malformed) {
  test(`denies a dialog with ${title}`, () => {
    assert.equal(answerRequest("AskUserQuestion", input, [], "/repo").behavior, "deny");
  });
}

const allowedUnchanged = [
  { tool: "Bash", input: { command: "npm test" } },
  { tool: "TaskCreate", input: { subject: "Raise the limit" } },
  { tool: "Skill", input: { skill: "tad:start-work" } },
  { tool: "EnterPlanMode", input: {} },
  { tool: "ExitPlanMode", input: { plan: "1. Raise the limit" } },
];

for (const { tool, input } of allowedUnchanged) {
  test(`allows ${tool} with its input unchanged`, () => {
    assert.deepEqual(answerRequest(tool, input, [], "/repo"), {
      behavior: "allow",
      updatedInput: input,
    });
  });
}

const denied = [
  "WebFetch",
  "WebSearch",
  "mcp__github__create_issue",
  "SomethingNew",
  "toString",
  "bash",
];

for (const tool of denied) {
  test(`denies ${tool}, naming it`, () => {
    const decision = answerRequest(tool, {}, [], "/repo");
    assert.equal(decision.behavior, "deny");
    assert.ok("message" in decision && decision.message.includes(tool));
  });
}

test("the tools for other sessions are the two of T3 Code", () => {
  assert.deepEqual(SESSION_TOOLS, ["mcp__t3-code__t3_thread_list", "mcp__t3-code__t3_thread_send"]);
});

for (const tool of [
  ...SESSION_TOOLS,
  "mcp__t3-code__t3_thread_read",
  "SendMessage",
  "ListAgents",
]) {
  test(`denies ${tool} in a case without sessions`, () => {
    assert.equal(answerRequest(tool, {}, [], "/repo").behavior, "deny");
  });
}

test("allows exactly the extra tools it's given", () => {
  const behaviorOf = (tool: string) => answerRequest(tool, {}, [], "/repo", SESSION_TOOLS).behavior;
  assert.deepEqual(SESSION_TOOLS.map(behaviorOf), ["allow", "allow"]);
  const others = ["mcp__t3-code__t3_thread_read", "SendMessage", "ListAgents"];
  assert.deepEqual(others.map(behaviorOf), ["deny", "deny", "deny"]);
});

/** A repo with a folder outside it, and links that lead there. */
function repoWithWaysOut(context: TestContext): string {
  const directory = temporaryDirectory(context);
  const repo = join(directory, "repo");
  mkdirSync(join(repo, "src"), { recursive: true });
  mkdirSync(join(repo, ".claude"));
  mkdirSync(join(repo, ".git"));
  mkdirSync(join(directory, "outside"));
  mkdirSync(join(directory, "repo-beside"));
  writeFileSync(join(directory, "outside/secret.txt"), "secret");
  symlinkSync(join(directory, "outside"), join(repo, "folder-link"));
  symlinkSync(join(directory, "outside/secret.txt"), join(repo, "file-link"));
  symlinkSync(join(directory, "outside/not-there-yet"), join(repo, "dangling-link"));
  symlinkSync(repo, join(directory, "repo-link"));
  return repo;
}

const filePaths = [
  { title: "a file inside the repo", path: "{repo}/src/cart.ts", behavior: "allow" },
  { title: "a relative path", path: "src/cart.ts", behavior: "allow" },
  { title: "a new file in a new folder", path: "{repo}/docs/new/plan.md", behavior: "allow" },
  { title: "a path that goes up and comes back", path: "{repo}/src/../a.ts", behavior: "allow" },
  { title: "the repo through a link", path: "{repo}/../repo-link/a.ts", behavior: "allow" },
  { title: "a name that starts with dots", path: "{repo}/..notes.md", behavior: "allow" },
  { title: "an absolute path outside", path: "/etc/passwd", behavior: "deny" },
  { title: "a path that goes up", path: "{repo}/../outside/secret.txt", behavior: "deny" },
  { title: "a relative path that goes up", path: "src/../../outside/x", behavior: "deny" },
  { title: "a folder that starts the same", path: "{repo}-beside/x", behavior: "deny" },
  { title: "a linked file", path: "{repo}/file-link", behavior: "deny" },
  { title: "a file in a linked folder", path: "{repo}/folder-link/secret.txt", behavior: "deny" },
  { title: "a new file in a linked folder", path: "{repo}/folder-link/a/b", behavior: "deny" },
  { title: "a link to nothing yet", path: "{repo}/dangling-link", behavior: "deny" },
  { title: "a link followed by dots", path: "{repo}/folder-link/../x", behavior: "deny" },
  { title: "a home path", path: "~/notes.md", behavior: "deny" },
  { title: "an empty path", path: "", behavior: "deny" },
  { title: "no path", path: undefined, behavior: "deny" },
  { title: "the sandbox settings", path: "{repo}/.claude/settings.json", behavior: "deny" },
  { title: "local settings", path: ".claude/settings.local.json", behavior: "deny" },
  { title: "git's own files", path: "{repo}/.git/hooks/pre-commit", behavior: "deny" },
  { title: "another file for Claude", path: "{repo}/.claude/notes.md", behavior: "allow" },
];

for (const { title, path, behavior } of filePaths) {
  test(`${behavior === "allow" ? "allows" : "denies"} a Write to ${title}`, (context) => {
    const repo = repoWithWaysOut(context);
    const input = { file_path: path?.replace("{repo}", repo), content: "x" };
    assert.equal(answerRequest("Write", input, [], repo).behavior, behavior);
  });
}

const fileTools = [
  { tool: "Read", field: "file_path" },
  { tool: "Edit", field: "file_path" },
  { tool: "NotebookEdit", field: "notebook_path" },
  { tool: "Glob", field: "path" },
  { tool: "Grep", field: "path" },
];

for (const { tool, field } of fileTools) {
  test(`denies ${tool} outside the repo and allows it inside`, (context) => {
    const repo = repoWithWaysOut(context);
    const behaviorFor = (path: string) => answerRequest(tool, { [field]: path }, [], repo).behavior;
    assert.equal(behaviorFor("/etc"), "deny");
    assert.equal(behaviorFor(join(repo, "src")), "allow");
  });
}

test("allows a search without a path, which stays in the repo", () => {
  assert.equal(answerRequest("Grep", { pattern: "limit" }, [], "/repo").behavior, "allow");
});

test("denies a Glob whose pattern leads outside", () => {
  assert.equal(answerRequest("Glob", { pattern: "/etc/*" }, [], "/repo").behavior, "deny");
  assert.equal(answerRequest("Glob", { pattern: "../*" }, [], "/repo").behavior, "deny");
});

/** Runs the host as Claude Code does, sends it the lines, and returns its answers. */
function talk(context: TestContext, lines: string[], rules: unknown = [], env = {}): unknown[] {
  const answers = join(temporaryDirectory(context), "answers.json");
  writeFileSync(answers, JSON.stringify(rules));
  const host = join(import.meta.dirname, "../src/permission-host.ts");
  const variables = { TAD_LAB_ANSWERS: answers, TAD_LAB_REPO: "/repo", ...env };
  return talkTo(process.execPath, [host], variables, lines);
}

test("the host introduces itself with the protocol version it was asked for", (context) => {
  const initialize = request(1, "initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "claude-code", version: "2.1.358" },
  });
  const initialized = JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" });
  assert.deepEqual(talk(context, [initialize, initialized]), [
    {
      jsonrpc: "2.0",
      id: 1,
      result: {
        protocolVersion: "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "lab", version: "1" },
      },
    },
  ]);
});

test("the host offers one tool, decide", (context) => {
  const [answer] = talk(context, [request(2, "tools/list")]) as [
    { result: { tools: { name: string }[] } },
  ];
  assert.deepEqual(
    answer.result.tools.map(({ name }) => name),
    ["decide"],
  );
});

const decide = (id: number, toolName: string, input: unknown) =>
  request(id, "tools/call", {
    name: "decide",
    arguments: { tool_name: toolName, input, tool_use_id: "toolu_1" },
  });

test("the host answers a dialog from its rules, as JSON in a text block", (context) => {
  const rules = [{ question: "limit", choose: "10" }];
  const dialog = decide(3, "AskUserQuestion", { questions: [limitQuestion] });
  const [answer] = talk(context, [dialog], rules) as [
    { id: number; result: { content: { type: string; text: string }[] } },
  ];
  const [block] = answer.result.content;
  assert.equal(answer.id, 3);
  assert.equal(block?.type, "text");
  assert.deepEqual(JSON.parse(block?.text ?? ""), {
    behavior: "allow",
    updatedInput: {
      questions: [limitQuestion],
      answers: { "Which limit do you want?": "10" },
    },
  });
});

test("the host keeps file tools inside the repo it was given", (context) => {
  const [answer] = talk(context, [decide(4, "Write", { file_path: "/etc/motd" })]) as [
    { result: { content: { text: string }[] } },
  ];
  assert.match(answer.result.content[0]?.text ?? "", /"behavior":"deny"/);
});

test("the host refuses a method it doesn't know", (context) => {
  assert.deepEqual(talk(context, [request(5, "resources/list")]), [
    { jsonrpc: "2.0", id: 5, error: { code: -32601, message: "unknown method: resources/list" } },
  ]);
});

test("the host goes on after a line that isn't JSON", (context) => {
  assert.deepEqual(talk(context, ["{", request(6, "ping")]), [
    { jsonrpc: "2.0", id: null, error: { code: -32700, message: "not JSON" } },
    { jsonrpc: "2.0", id: 6, result: {} },
  ]);
});

test("the host takes the extra tools from its environment", (context) => {
  const send = decide(7, "mcp__t3-code__t3_thread_send", {});
  const behaviorWith = (env: object) => {
    const [answer] = talk(context, [send], [], env) as [
      { result: { content: { text: string }[] } },
    ];
    return JSON.parse(answer.result.content[0]?.text ?? "").behavior;
  };
  assert.equal(behaviorWith({}), "deny");
  assert.equal(behaviorWith({ TAD_LAB_TOOLS: SESSION_TOOLS.join() }), "allow");
});
