import assert from "node:assert/strict";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { type TestContext, test } from "node:test";
import type { Check, LabCase } from "../src/case.ts";
import type { StreamEvent } from "../src/claude.ts";
import { findPrograms } from "../src/programs.ts";
import { type Arm, runCase } from "../src/run-case.ts";
import { prepareRepo, TOOLS } from "../src/run-setup.ts";
import { type Call, fakeClaude } from "./fake-claude.ts";
import { controlClock } from "./lab-clock.ts";
import {
  PROJECTS_DIRECTORY,
  setVariables,
  startOf,
  temporaryDirectory,
} from "./temporary-project.ts";

const model = "claude-test-1";
const plain: Arm = { name: "plain", pluginDirectories: [] };

function exampleCase(context: TestContext, ...checks: Check[]): LabCase {
  const directory = temporaryDirectory(context);
  return {
    directory,
    source: directory,
    projectsDirectory: PROJECTS_DIRECTORY,
    name: "example",
    project: "ts-shop",
    prompt: "Fix the typo",
    answers: [{ question: "limit", choose: "10" }],
    followUps: [],
    whenAsked: null,
    maxTurns: 7,
    checks: checks.length > 0 ? checks : [{ kind: "command", run: "true" }],
  };
}

/** An arm with one small plugin. */
function pluginArm(context: TestContext): Arm {
  const plugin = temporaryDirectory(context);
  mkdirSync(join(plugin, "skills/start-work"), { recursive: true });
  writeFileSync(join(plugin, "skills/start-work/SKILL.md"), "Start work");
  return { name: "tad", pluginDirectories: [plugin] };
}

async function runFake(
  context: TestContext,
  script: string,
  options: {
    arm?: Arm;
    checks?: Check[];
    source?: string;
    sessions?: string[];
    setup?: object;
    timeoutMs?: number;
    transcript?: string;
    waiting?: string;
    without?: string[];
  } = {},
) {
  const { arm = plain, checks = [], source, sessions, setup = {}, waiting, ...others } = options;
  const { command, calls, waitingCalls } = fakeClaude(context, script, {
    setup,
    ...(waiting && { waiting }),
  });
  const example = exampleCase(context, ...checks);
  const labCase = {
    ...example,
    source: source ?? example.source,
    ...(sessions && { sessions }),
  };
  const transcript = join(temporaryDirectory(context), "events.jsonl");
  const claude = { model, claudeCommand: command, claudeCodeVersion: "2.1.358", transcript };
  const record = await runCase(labCase, arm, { ...claude, ...others });
  const events: StreamEvent[] = existsSync(transcript)
    ? readFileSync(transcript, "utf8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line))
    : [];
  return { record, events, calls: calls(), call: calls()[0] as Call, waitingCalls: waitingCalls() };
}

const ANSWER = "Go with what you recommend, and finish what I asked.";
const ASKS_ONCE = 'finish("Red or blue?", 0.1); finish("Done: " + nextMessage(), 0.3);';
/** Says yes to a reply that asks something. */
const JUDGES_QUESTIONS = 'finish(input.includes("?\\n</") ? "yes" : "no", 0.01)';

test("answers a question in plain text, in the same session", async (context) => {
  const options = { waiting: JUDGES_QUESTIONS };
  const { record, calls, events } = await runFake(context, ASKS_ONCE, options);
  assert.equal(calls.length, 1);
  assert.equal(events.at(-1)?.result, `Done: ${ANSWER}`);
  assert.equal(record.outcome, "scored");
  assert.deepEqual(record.questions, ["Red or blue?"]);
  assert.deepEqual(record.waitingAnswers, ["yes", "no"]);
  assert.equal(record.costUsd, 0.3);
  assert.equal(record.judgeCostUsd, 0.02);
});

test("keeps to the fixed answer when one of the case's answers for dialogs fits", async (context) => {
  const script = 'finish("Which limit?"); finish("Done: " + nextMessage());';
  const { events } = await runFake(context, script, { waiting: JUDGES_QUESTIONS });
  assert.equal(events.at(-1)?.result, `Done: ${ANSWER}`);
});

test("asks the judge about the request and the last reply only", async (context) => {
  const { waitingCalls } = await runFake(context, ASKS_ONCE, { waiting: JUDGES_QUESTIONS });
  const [, { input } = { input: "" }] = waitingCalls;
  assert.match(input, /"Fix the typo".*still wait.*Done: Go with/s);
  assert.doesNotMatch(input, /Red or blue/);
});

test("answers five times, and then scores the run as it stands", async (context) => {
  const script = 'do { finish("Well?"); } while (nextMessage() !== null);';
  const { record, waitingCalls } = await runFake(context, script, { waiting: 'finish("yes")' });
  assert.equal(record.outcome, "scored");
  assert.equal(record.questions.length, 5);
  assert.equal(waitingCalls.length, 5);
});

test("a run that is out of turns after an answer scores 0", async (context) => {
  const script = `for (const id of [1, 2, 3, 4, 5, 6, 7]) say({ type: "assistant", message: { id } });
    finish("Well?"); nextMessage();`;
  const { record } = await runFake(context, script, { waiting: 'finish("yes")' });
  assert.equal(record.outcome, "arm-failed");
  assert.match(record.error ?? "none", /more than 7 turns/);
});

test("doesn't answer when the judge is unsure, and records that", async (context) => {
  const { record } = await runFake(context, ASKS_ONCE, { waiting: 'finish("unsure")' });
  assert.deepEqual(record.questions, []);
  assert.deepEqual(record.waitingAnswers, ["unsure"]);
});

test("a judge that can't say whether the run waits makes it not valid", async (context) => {
  const waiting = 'finish("perhaps", 0.02)';
  const { record } = await runFake(context, ASKS_ONCE, { waiting });
  assert.equal(record.outcome, "not-valid");
  assert.equal(record.judgeCostUsd, 0.02);
  assert.match(record.error ?? "none", /the judge replied "perhaps"/);
});

/** Waits without a timer, because the clock is a stand-in. */
async function appears(file: string): Promise<void> {
  while (!existsSync(file)) await new Promise(setImmediate);
}

test("a run may take 20 minutes", async (context) => {
  const file = join(temporaryDirectory(context), "started");
  const script = `fs.writeFileSync(${JSON.stringify(file)}, ""); setInterval(() => {}, 1000);`;
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const running = runFake(context, script);
  await appears(file);
  context.mock.timers.tick(20 * 60_000);
  const { record } = await running;
  assert.match(record.error ?? "none", /longer than 1200 seconds/);
});

test("starts Claude in the repo with exactly these arguments", async (context) => {
  const { call } = await runFake(context, 'finish("Done.")', { arm: pluginArm(context) });
  const folder = dirname(call.cwd);
  const plugin = join(folder, "plugins/0");
  assert.deepEqual(call.args, [
    ...["-p", "--model", model],
    ...[
      "--setting-sources",
      "project",
      "--strict-mcp-config",
      "--mcp-config",
      join(folder, "mcp.json"),
    ],
    ...["--settings", join(folder, "settings.json")],
    ...["--permission-prompt-tool", "mcp__lab__decide"],
    "--tools",
    "Agent,AskUserQuestion,Bash,Edit,EnterPlanMode,ExitPlanMode,NotebookEdit,Read,Skill,TaskCreate,TaskGet,TaskList,TaskStop,TaskUpdate,ToolSearch,Write",
    ...["--output-format", "stream-json", "--verbose", "--max-turns", "7"],
    ...["--no-session-persistence", "--plugin-dir", plugin, "--add-dir", plugin],
    ...["--input-format", "stream-json"],
  ]);
  assert.equal(call.input, "Fix the typo");
});

const switches = [
  { name: "CLAUDE_CODE_ENABLE_TODO_TOOLS", why: "to offer the task tools" },
  { name: "CLAUDE_CODE_DISABLE_AUTO_MEMORY", why: "to keep no memory of a run" },
];

for (const { name, why } of switches) {
  test(`sets ${name} ${why}`, async (context) => {
    const { call } = await runFake(context, 'finish("Done.")');
    assert.equal(call.environment[name], "1");
  });
}

const TASK_TOOLS = ["TaskCreate", "TaskGet", "TaskList", "TaskUpdate"];
const toolsLeft = [
  {
    title: "every task tool, and what switches them on",
    without: TASK_TOOLS,
    tools:
      "Agent,AskUserQuestion,Bash,Edit,EnterPlanMode,ExitPlanMode,NotebookEdit,Read,Skill,TaskStop,ToolSearch,Write",
    hasSwitch: false,
  },
  {
    title: "some task tools, and still switches on the others",
    without: ["TaskCreate", "TaskGet", "TaskList"],
    tools:
      "Agent,AskUserQuestion,Bash,Edit,EnterPlanMode,ExitPlanMode,NotebookEdit,Read,Skill,TaskStop,TaskUpdate,ToolSearch,Write",
    hasSwitch: true,
  },
  {
    title: "agents, whose tool Claude Code reports by another name",
    without: ["Agent"],
    tools: TOOLS.filter((name) => name !== "Agent").join(),
    hasSwitch: true,
  },
];

for (const { title, without, tools, hasSwitch } of toolsLeft) {
  test(`leaves out ${title}`, async (context) => {
    const { record, call } = await runFake(context, 'finish("Done.")', { without });
    assert.equal(call.args[call.args.indexOf("--tools") + 1], tools);
    assert.equal("CLAUDE_CODE_ENABLE_TODO_TOOLS" in call.environment, hasSwitch);
    assert.equal(record.outcome, "scored", record.error ?? "");
  });
}

for (const name of TASK_TOOLS) {
  test(`still switches on the task tools when only ${name} is left`, async (context) => {
    const without = TASK_TOOLS.filter((other) => other !== name);
    const { call } = await runFake(context, 'finish("Done.")', { without });
    assert.ok("CLAUDE_CODE_ENABLE_TODO_TOOLS" in call.environment);
  });
}

test("lets every arm work in the background", async (context) => {
  const { call } = await runFake(context, 'finish("Done.")');
  assert.ok(!("CLAUDE_CODE_DISABLE_BACKGROUND_TASKS" in call.environment));
});

test("gives each run a folder of its own for temporary files", async (context) => {
  const script = "finish(String(fs.existsSync(process.env.CLAUDE_CODE_TMPDIR)))";
  const transcript = join(temporaryDirectory(context), "run.jsonl");
  const { call } = await runFake(context, script, { transcript });
  const { CLAUDE_CODE_TMPDIR } = call.environment;
  assert.equal(CLAUDE_CODE_TMPDIR, join(dirname(call.cwd), "tmp"));
  assert.match(readFileSync(transcript, "utf8"), /"result":"true"/);
});

test("gives each run an empty folder for what its plugins store", async (context) => {
  const script = `const { CLAUDE_CODE_PLUGIN_CACHE_DIR: folder } = process.env;
    finish(JSON.stringify([folder, fs.readdirSync(folder)]));`;
  const { call, events } = await runFake(context, script, { arm: pluginArm(context) });
  const own = join(dirname(call.cwd), "plugins/storage");
  assert.deepEqual(JSON.parse(events.at(-1)?.result ?? ""), [own, []]);
});

test("runs the same Node as Lab", async (context) => {
  const script = `finish(require("node:child_process")
    .execFileSync("node", ["-p", "process.execPath"], { encoding: "utf8" }).trim())`;
  const transcript = join(temporaryDirectory(context), "run.jsonl");
  await runFake(context, script, { transcript });
  assert.match(readFileSync(transcript, "utf8"), new RegExp(`"result":"${process.execPath}"`));
});

test("a run can read its repo, its plugins and its programs, and none of your files", async (context) => {
  setVariables(context, { HOME: "/home/you", CLAUDE_CONFIG_DIR: "/home/you/.claude" });
  const script = 'finish(fs.readFileSync(args[args.indexOf("--settings") + 1], "utf8"))';
  const transcript = join(temporaryDirectory(context), "run.jsonl");
  const source = "/srv/plugin/cases/example";
  const { call } = await runFake(context, script, { transcript, source });
  const lastLine = readFileSync(transcript, "utf8").trim().split("\n").at(-1) ?? "";
  const { permissions, sandbox } = JSON.parse(JSON.parse(lastLine).result);
  const plugins = join(dirname(call.cwd), "plugins");
  assert.equal(permissions.blockReadsOutsideWorkingDirectories, true);
  assert.ok(permissions.deny.includes("Read(//home/you/.claude/CLAUDE.md)"));
  const records = ["/var/lib/systemd/coredump", "/var/log"];
  assert.deepEqual(
    ["/home/you", "/tmp", "/run", ...records, dirname(source)].filter(
      (folder) => !sandbox.filesystem.denyRead.includes(folder),
    ),
    [],
  );
  assert.ok(sandbox.filesystem.allowRead.includes(plugins));
  assert.ok(!sandbox.filesystem.allowRead.includes("/home/you"));
  assert.deepEqual(sandbox.filesystem.denyWrite, [plugins]);
});

test("loads a copy of the arm's plugin", async (context) => {
  const script = `const plugin = args[args.indexOf("--plugin-dir") + 1];
    finish(fs.readdirSync(plugin).join())`;
  const transcript = join(temporaryDirectory(context), "run.jsonl");
  await runFake(context, script, { arm: pluginArm(context), transcript });
  assert.match(readFileSync(transcript, "utf8"), /"result":"skills"/);
});

/** A plugin with a command of its own, for the shell. */
function pluginWithProgram(context: TestContext): Arm {
  const arm = pluginArm(context);
  const bin = join(arm.pluginDirectories[0] ?? "", "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "own-program"), "#!/bin/sh\necho found\n", { mode: 0o755 });
  return arm;
}

const TRY_PROGRAM = `const { stdout } = require("node:child_process").spawnSync("own-program");
  finish(String(stdout ?? "nothing"));`;

test("an arm finds the commands of its plugin, after all others", async (context) => {
  const { call, events } = await runFake(context, TRY_PROGRAM, { arm: pluginWithProgram(context) });
  assert.equal(events.at(-1)?.result, "found\n");
  const { PATH = "" } = call.environment;
  assert.equal(PATH.split(delimiter).at(-1), join(dirname(call.cwd), "plugins/0/bin"));
});

test("a plugin without commands adds nothing to PATH", async (context) => {
  const { call } = await runFake(context, 'finish("")', { arm: pluginArm(context) });
  const { PATH } = call.environment;
  assert.equal(PATH, findPrograms().path);
});

const FIRST_COMMAND = "/tad:start-work";
const withFirstCommand = (context: TestContext): Arm => ({
  ...pluginArm(context),
  firstCommand: FIRST_COMMAND,
});
const KNOWS_COMMAND = { slash_commands: ["compact", "tad:start-work"] };

test("types the arm's first command in front of the case's first message", async (context) => {
  const options = { arm: withFirstCommand(context), setup: KNOWS_COMMAND };
  const { record, call } = await runFake(context, 'finish("Done.")', options);
  assert.equal(call.input, "/tad:start-work Fix the typo");
  assert.equal(record.outcome, "scored");
});

test("the judge isn't told of the arm's first command", async (context) => {
  const options = { arm: withFirstCommand(context), setup: KNOWS_COMMAND };
  const { waitingCalls } = await runFake(context, 'finish("Done.")', options);
  assert.match(waitingCalls[0]?.input ?? "", /"Fix the typo"/);
  assert.doesNotMatch(waitingCalls[0]?.input ?? "", /start-work/);
});

test("removes what Claude Code kept about the run, and nothing else", async (context) => {
  const config = temporaryDirectory(context);
  setVariables(context, { CLAUDE_CONFIG_DIR: config });
  mkdirSync(join(config, "projects/-other-project"), { recursive: true });
  const script = `
    const name = process.cwd().replace(/[^a-zA-Z0-9]/g, "-");
    fs.mkdirSync(process.env.CLAUDE_CONFIG_DIR + "/projects/" + name + "/session", { recursive: true });
    finish("");`;
  await runFake(context, script);
  assert.deepEqual(readdirSync(join(config, "projects")), ["-other-project"]);
});

test("records the score, the cost, the models and the questions", async (context) => {
  const script = `
    say({ type: "assistant", message: { content: [{ type: "tool_use", id: "1",
      name: "AskUserQuestion", input: { questions: [{ question: "Which limit?" }] } }] } });
    fs.writeFileSync("made-by-claude", "");
    finish("Done.", 0.5);`;
  const checks: Check[] = [
    { kind: "command", run: "test -e made-by-claude" },
    { kind: "command", run: "false" },
  ];
  const { record } = await runFake(context, script, { checks });
  assert.deepEqual(record, {
    caseName: "example",
    arm: "plain",
    outcome: "scored",
    score: 0.5,
    costUsd: 0.5,
    judgeCostUsd: 0,
    waitingAnswers: ["no"],
    questions: ["Which limit?"],
    skillsUsed: [],
    models: [model],
    failedChecks: ["command failed: false"],
    error: null,
    hasLastingProblem: false,
    isAtLimit: false,
    claudeCodeVersion: "2.1.358",
  });
});

test("adds up the time of every message", async (context) => {
  const script = `
    const reply = (result, duration_ms) =>
      say({ type: "result", subtype: "success", result, duration_ms, total_cost_usd: 0,
        modelUsage: { [model]: {} } });
    reply("Red or blue?", 1500);
    nextMessage();
    reply("Done.", 2500);`;
  const { record } = await runFake(context, script, { waiting: JUDGES_QUESTIONS });
  assert.equal(record.seconds, 4);
  assert.equal(record.answerSeconds, 1.5);
});

test("leaves the time out when Claude Code doesn't say it for every message", async (context) => {
  const script = `
    say({ type: "result", subtype: "success", result: "Red or blue?", duration_ms: 1500 });
    nextMessage();
    finish("Done.");`;
  const { record } = await runFake(context, script, { waiting: JUDGES_QUESTIONS });
  assert.equal(record.outcome, "scored");
  assert.equal("seconds" in record, false);
});

const judgedCheck: Check = {
  kind: "judged",
  sees: "reply",
  question: "Did it warn?",
  passes: "yes",
};

test("keeps what the judge cost apart from what the run cost", async (context) => {
  const script = 'isJudge ? finish("yes", 0.02) : finish("Careful.", 0.5);';
  const { record } = await runFake(context, script, { checks: [judgedCheck] });
  assert.equal(record.costUsd, 0.5);
  assert.equal(record.judgeCostUsd, 0.02);
  assert.equal(record.score, 1);
});

test("a judge that fails makes the run not valid", async (context) => {
  const script = 'isJudge ? process.exit(1) : finish("Careful.", 0.5);';
  const { record } = await runFake(context, script, { checks: [judgedCheck] });
  assert.equal(record.outcome, "not-valid");
  assert.equal(record.costUsd, 0.5);
  assert.match(record.error ?? "none", /judge/);
});

test("a crash isn't valid and has no score, and nothing is judged", async (context) => {
  const script = 'console.error("boom"); process.exit(1);';
  const { record, calls } = await runFake(context, script, { checks: [judgedCheck] });
  assert.equal(record.outcome, "not-valid");
  assert.equal(record.score, null);
  assert.match(record.error ?? "none", /boom/);
  assert.equal(calls.length, 1);
});

test("a run that takes too long scores 0 and counts", async (context) => {
  controlClock(context);
  const { record } = await runFake(
    context,
    `process.on("SIGINT", () => setTimeout(() => {
    say({ type: "result", subtype: "error_during_execution", is_error: true, total_cost_usd: 0.3,
      modelUsage: { [model]: {} } });
    process.exit(1);
  }, 300)); hang(5);`,
    { timeoutMs: 5000 },
  );
  assert.equal(record.outcome, "arm-failed");
  assert.equal(record.costUsd, 0.3);
  assert.equal(record.score, 0);
  assert.match(record.error ?? "none", /took longer than/);
});

test("a folder that can't be removed makes the run not valid, and keeps its cost", async (context) => {
  const parent = temporaryDirectory(context);
  setVariables(context, { TMPDIR: parent });
  const script = 'fs.chmodSync(process.env.TMPDIR, 0o500); finish("Done.", 0.5);';
  const { record } = await runFake(context, script);
  chmodSync(parent, 0o700);
  assert.equal(record.outcome, "not-valid");
  assert.equal(record.costUsd, 0.5);
  assert.match(record.error ?? "none", /EACCES/);
});

test("a run that another model answered isn't valid", async (context) => {
  const script =
    'say({ type: "result", subtype: "success", result: "", total_cost_usd: 0, modelUsage: { "claude-other-2": {} } });';
  const { record } = await runFake(context, script);
  assert.match(record.error ?? "none", /claude-other-2, not claude-test-1/);
});

const wrongSetups = [
  {
    title: "the arm's plugin didn't load",
    isLasting: true,
    arm: pluginArm,
    setup: { plugins: [{ path: "builtin" }] },
    error: /wrong plugins were loaded: none, not tad/,
  },
  {
    title: "another plugin got in",
    isLasting: true,
    setup: { plugins: [{ name: "fancy", path: "/media/someone/fancy" }] },
    error: /wrong plugins were loaded: fancy, not none/,
  },
  {
    title: "a part of the arm's plugin didn't load",
    isLasting: true,
    arm: pluginArm,
    setup: { plugin_errors: [{ message: "Hook load failed" }, { message: "No servers" }] },
    error: /couldn't load the whole plugin: Hook load failed; No servers/,
  },
  {
    title: "the arm's plugin doesn't have the command to type first",
    isLasting: true,
    arm: withFirstCommand,
    setup: { slash_commands: ["compact", "tad:begin"] },
    error: /there's no command \/tad:start-work/,
  },
  {
    title: "the permission host didn't start",
    setup: { mcp_servers: [{ name: "lab", status: "failed" }] },
    error: /permission host/,
  },
  {
    title: "another MCP server got in",
    setup: {
      mcp_servers: [
        { name: "lab", status: "connected" },
        { name: "github", status: "connected" },
      ],
    },
    error: /MCP server.*github/,
  },
  {
    title: "it was offered a tool that reaches your other sessions",
    setup: { tools: [...TOOLS, "Task", "ListAgents", "SendMessage"] },
    error: /tools.*: ListAgents, SendMessage$/,
  },
  {
    title: "it was offered a tool that was left out",
    without: ["TaskCreate"],
    setup: { tools: [...TOOLS, "Task"] },
    error: /tools that Lab didn't choose: TaskCreate$/,
  },
  {
    title: "it was offered agents, which were left out",
    without: ["Agent"],
    setup: { tools: [...TOOLS.filter((name) => name !== "Agent"), "Task"] },
    error: /tools that Lab didn't choose: Task$/,
  },
  {
    title: "it wasn't offered a tool that it needs",
    setup: { tools: ["Task", "Bash", "Read"] },
    error: /tools.*missing.*Skill/,
  },
  {
    title: "Claude Code didn't say which tools it has",
    setup: { tools: null },
    error: /tools.*missing.*Bash/,
  },
  {
    title: "it was on another Claude Code version",
    isLasting: true,
    setup: { claude_code_version: "2.1.400" },
    error: /2\.1\.400, not 2\.1\.358/,
  },
  {
    title: "Claude Code didn't say its version",
    isLasting: true,
    setup: { claude_code_version: null },
    error: /unknown version, not 2\.1\.358/,
  },
  {
    title: "the sandbox was off",
    setup: { sandbox_enabled: false },
    error: /sandbox/,
  },
];

for (const wrong of wrongSetups) {
  const { title, isLasting = false, arm = () => plain, without = [], setup, error } = wrong;
  test(`a run isn't valid when ${title}`, async (context) => {
    const options = { arm: arm(context), without, setup };
    const { record } = await runFake(context, 'finish("Done.", 0.5)', options);
    assert.equal(record.outcome, "not-valid");
    assert.equal(record.costUsd, 0.5);
    assert.match(record.error ?? "none", error);
    assert.equal(record.hasLastingProblem, isLasting);
  });
}

test("tells of a wrong set-up first when the run crashed as well", async (context) => {
  const setup = { plugin_errors: [{ message: "Hook load failed" }] };
  const { record } = await runFake(context, 'console.error("boom"); process.exit(1);', { setup });
  assert.match(record.error ?? "none", /Hook load failed.*boom/s);
});

test("a crash before Claude Code says how it's set up is no lasting problem", async (context) => {
  const setup = { subtype: "other" };
  const { record } = await runFake(context, "process.exit(1);", { setup });
  assert.equal(record.outcome, "not-valid");
  assert.equal(record.hasLastingProblem, false);
});

test("a check that can't be made leaves the run without a score", async (context) => {
  const script = 'fs.rmSync(process.cwd(), { recursive: true }); finish("");';
  const { record } = await runFake(context, script, {
    checks: [{ ...judgedCheck, sees: "change" }],
  });
  assert.equal(record.outcome, "not-valid");
  assert.equal(record.score, null);
  assert.match(record.error ?? "none", /bwrap can't start here/);
});

const endings = [
  { title: "a good run", script: 'finish("Done.")' },
  { title: "a crash", script: "process.exit(1)" },
];

for (const { title, script } of endings) {
  test(`removes the repo and Lab's own files after ${title}`, async (context) => {
    const { call } = await runFake(context, script);
    const configFile = call.args[call.args.indexOf("--mcp-config") + 1] ?? "";
    assert.match(call.cwd, /ts-shop$/);
    assert.ok(!existsSync(call.cwd));
    assert.ok(!existsSync(dirname(configFile)));
  });
}

test("gives the permission host the case's answers and the repo", async (context) => {
  const script = `
    const file = args[args.indexOf("--mcp-config") + 1];
    const { lab } = JSON.parse(fs.readFileSync(file, "utf8")).mcpServers;
    const { TAD_LAB_ANSWERS, TAD_LAB_REPO } = lab.env;
    const inside = [file, TAD_LAB_ANSWERS].some((path) => path.startsWith(process.cwd() + "/"));
    const program = require("node:child_process").spawnSync(lab.command, lab.args, {
      env: lab.env,
      input: '{"id":1,"method":"ping"}\\n',
    });
    finish(JSON.stringify([
      JSON.parse(fs.readFileSync(TAD_LAB_ANSWERS, "utf8")),
      TAD_LAB_REPO === process.cwd(),
      inside,
      JSON.parse(program.stdout).id,
    ]));`;
  const transcript = join(temporaryDirectory(context), "folder/run.jsonl");
  await runFake(context, script, { transcript });
  const lastLine = readFileSync(transcript, "utf8").trim().split("\n").at(-1) ?? "";
  const { result } = JSON.parse(lastLine);
  assert.deepEqual(JSON.parse(result), [
    [{ question: "limit", choose: "10" }],
    true, // the host knows the repo
    false, // no file of Lab's is inside it
    1, // the host starts and answers
  ]);
});

/** The servers of the run, and what each one says when it starts and is asked for its tools. */
const LIST_SERVERS = `
  const file = args[args.indexOf("--mcp-config") + 1];
  const servers = Object.entries(JSON.parse(fs.readFileSync(file, "utf8")).mcpServers);
  finish(JSON.stringify(servers.map(([name, { command, args, env }]) => {
    const { stdout } = require("node:child_process").spawnSync(command, args, {
      env, encoding: "utf8", input: '{"id":1,"method":"tools/list"}\\n',
    });
    return [name, JSON.parse(stdout).result.tools.map((tool) => tool.name), env.TAD_LAB_TOOLS ?? ""];
  })));`;
const serverCases = [
  { title: "only Lab's permission host without sessions", servers: [["lab", ["decide"], ""]] },
  {
    title: "a stand-in for other sessions as well",
    sessions: ["Metrics"],
    servers: [
      ["lab", ["decide"], "mcp__t3-code__t3_thread_list,mcp__t3-code__t3_thread_send"],
      ["t3-code", ["t3_thread_list", "t3_thread_send"], ""],
    ],
  },
];

for (const { title, sessions, servers } of serverCases) {
  test(`starts a run with ${title}`, async (context) => {
    const options = sessions ? { sessions } : {};
    const { record, events } = await runFake(context, LIST_SERVERS, options);
    assert.equal(record.error, null);
    assert.deepEqual(JSON.parse(events.at(-1)?.result ?? ""), servers);
  });
}

const sessionSetups = [
  {
    title: "the stand-in didn't start",
    servers: [
      { name: "lab", status: "connected" },
      { name: "t3-code", status: "failed" },
    ],
    error: /other sessions didn't start/,
  },
  {
    title: "the stand-in is missing",
    servers: [{ name: "lab", status: "connected" }],
    error: /other sessions didn't start/,
  },
];

for (const { title, servers, error } of sessionSetups) {
  test(`a run with sessions isn't valid when ${title}`, async (context) => {
    const options = { sessions: ["Metrics"], setup: { mcp_servers: servers } };
    const { record } = await runFake(context, 'finish("Done.")', options);
    assert.equal(record.outcome, "not-valid");
    assert.match(record.error ?? "none", error);
  });
}

test("a run with sessions may be offered the two tools of the stand-in", async (context) => {
  const tools = [...TOOLS, "Task", "mcp__t3-code__t3_thread_list", "mcp__t3-code__t3_thread_send"];
  const { record } = await runFake(context, 'finish("Done.")', {
    sessions: ["Metrics"],
    setup: { tools },
  });
  assert.equal(record.error, null);
});

test("a run without sessions isn't valid when it's offered them", async (context) => {
  const tools = [...TOOLS, "Task", "mcp__t3-code__t3_thread_send"];
  const { record } = await runFake(context, 'finish("Done.")', { setup: { tools } });
  assert.match(record.error ?? "none", /didn't choose: mcp__t3-code__t3_thread_send/);
});

test("records which of the arm's own skills were used", async (context) => {
  const script = `
    const use = (id, skill) => say({ type: "assistant", message: { content: [
      { type: "tool_use", id, name: "Skill", input: { skill } }] } });
    use("1", "tad:start-work"); use("2", "start-work"); use("3", "verify"); finish("");`;
  // Claude Code has a skill called verify as well, so without a prefix it's that one.
  const setup = { skills: ["tad:start-work", "tad:verify", "verify"] };
  const { record } = await runFake(context, script, { arm: pluginArm(context), setup });
  assert.deepEqual(record.skillsUsed, ["tad:start-work", "start-work"]);
});

test("counts a skill that the plugin keeps outside its skills folder", async (context) => {
  const script = `say({ type: "assistant", message: { content: [
    { type: "tool_use", id: "1", name: "Skill", input: { skill: "tad:elsewhere" } }] } }); finish("");`;
  const { record } = await runFake(context, script, { arm: pluginArm(context) });
  assert.deepEqual(record.skillsUsed, ["tad:elsewhere"]);
});

test("switches the sandbox on", async (context) => {
  const repo = join(temporaryDirectory(context), "repo");
  await prepareRepo(repo, startOf("ts-shop"));
  const settings = JSON.parse(readFileSync(join(repo, ".claude/settings.json"), "utf8"));
  assert.deepEqual(settings, {
    sandbox: {
      enabled: true,
      failIfUnavailable: true,
      allowUnsandboxedCommands: false,
      autoAllowBashIfSandboxed: true,
    },
    crossSessionInbound: "refuse",
    plansDirectory: ".plans",
  });
});

/** What git says of TAD's settings, and whether the checks find the repo as it was. */
async function readSettings(context: TestContext, name: string) {
  const script = `const git = (...args) =>
      require("node:child_process").execFileSync("git", args, { encoding: "utf8" });
    finish(git("status", "--porcelain") + git("ls-files", "--", ".claude"));`;
  const untouched = `. "$PROJECT_DIRECTORY/finished-shop.sh"
    git -C "$finished" diff --cached --quiet &&
      [ "$(git rev-parse "HEAD^{tree}")" = "$(git -C "$finished" write-tree)" ]`;
  const { record, events } = await runFake(context, script, {
    arm: { name, pluginDirectories: [] },
    checks: [{ kind: "command", run: untouched }],
  });
  return { settings: events.at(-1)?.result, score: record.score, error: record.error };
}

test("the plugin tad starts with settings for TAD in the first commit", async (context) => {
  const outcome = await readSettings(context, "tad");
  assert.deepEqual(outcome, { settings: ".claude/tad.json\n", score: 1, error: null });
});

test("another plugin starts without settings for TAD", async (context) => {
  const outcome = await readSettings(context, "other");
  assert.deepEqual(outcome, { settings: "", score: 1, error: null });
});
