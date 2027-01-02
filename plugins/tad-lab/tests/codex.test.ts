import assert from "node:assert/strict";
import { once } from "node:events";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { get, request } from "node:http";
import { syncBuiltinESMExports } from "node:module";
import net from "node:net";
import { dirname, join } from "node:path";
import { type TestContext, test } from "node:test";
import type { LabCase } from "../src/case.ts";
import type { StreamEvent } from "../src/claude.ts";
import { type Codex, codexFolder, findCodexProblem, prepareCodex } from "../src/codex.ts";
import { openGateway } from "../src/gateway.ts";
import { startResults } from "../src/repeat.ts";
import { claim } from "../src/results-file.ts";
import { type Arm, runCase } from "../src/run-case.ts";
import { runSuite } from "../src/run-suite.ts";
import { fakeClaude } from "./fake-claude.ts";
import { fakeCodex, LOGIN } from "./fake-codex.ts";
import { controlClock } from "./lab-clock.ts";
import { createPlugin } from "./temporary-cases.ts";
import { PROJECTS_DIRECTORY, setVariables, temporaryDirectory } from "./temporary-project.ts";

const model = "gpt-test-1";
const plain: Arm = { name: "plain", pluginDirectories: [] };
const DONE = 'say({ type: "agentMessage", text: "Done" }); end();';

function exampleCase(context: TestContext, options: Partial<LabCase> = {}): LabCase {
  const directory = temporaryDirectory(context);
  const checks = [{ kind: "command", run: "true" }] as const;
  return {
    ...{ directory, source: directory, projectsDirectory: PROJECTS_DIRECTORY, name: "example" },
    ...{ project: "ts-shop", prompt: "Fix the typo", answers: [], followUps: [], whenAsked: null },
    ...{ maxTurns: 7, checks: [...checks], ...options },
  };
}

async function runFake(
  context: TestContext,
  codex: Codex,
  { arm = plain, labCase = {}, waiting = 'finish("no")', timeoutMs = 20_000 } = {},
) {
  const { command: claudeCommand } = fakeClaude(context, 'finish("yes")', { waiting });
  const transcript = join(temporaryDirectory(context), "events.jsonl");
  const options = { model, claudeCommand, claudeCodeVersion: "0.180.0", timeoutMs, transcript };
  const record = await runCase(exampleCase(context, labCase), arm, { ...options, codex });
  const text = existsSync(transcript) ? readFileSync(transcript, "utf8").trim() : "";
  const events: StreamEvent[] = text === "" ? [] : text.split("\n").map((line) => JSON.parse(line));
  return { record, events, text };
}

/** What a run says it found, as one text. */
const report = (code: string) =>
  `const { execSync } = require("node:child_process");
  const run = (command) => { try { return execSync(command, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim(); } catch (error) { return "failed"; } };
  say({ type: "agentMessage", text: JSON.stringify(${code}) }); end();`;
const readReport = (events: StreamEvent[]) =>
  JSON.parse(events.find(({ type }) => type === "result")?.result ?? "null");

test("Codex does a case, and it's scored and timed as with Claude Code", async (context) => {
  const codex = await fakeCodex(context, DONE);
  const { record } = await runFake(context, codex);
  assert.equal(record.error, null);
  assert.deepEqual(
    [record.outcome, record.score, record.costUsd, record.answerSeconds, record.models],
    ["scored", 1, 0, 1.5, [model]],
  );
  assert.equal(record.claudeCodeVersion, "0.180.0");
});

test("Codex can't get at the login, your files or the case's answers", async (context) => {
  // Outside the folders that are closed for other reasons.
  const outside = temporaryDirectory(context, join(import.meta.dirname, "../../.."));
  const source = join(outside, "cases/example");
  const [claude, yourCodex] = [join(outside, "claude"), join(outside, "codex")];
  for (const folder of [source, claude, yourCodex]) {
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "private.txt"), "");
  }
  const lab = join(import.meta.dirname, "..");
  const codex = await fakeCodex(
    context,
    report(`[run("cat " + home + "/auth.json"), run("umount " + home + "/auth.json"),
      fs.readdirSync(process.env.HOME),
      ["${dirname(source)}", "${claude}", "${yourCodex}", "${lab}", "/var/log", "/var/lib/systemd/coredump", "/run/tad-lab-codex"]
        .filter(fs.existsSync).flatMap((folder) => fs.readdirSync(folder)),
      fs.readdirSync(__dirname), Object.keys(process.env).sort()]`),
  );
  writeFileSync(join(dirname(codex.command), "private.txt"), "");
  const yours = temporaryDirectory(context);
  writeFileSync(join(yours, "notes.txt"), "");
  setVariables(context, { TAD_LAB_SECRET: "a secret", HOME: yours });
  setVariables(context, { CLAUDE_CONFIG_DIR: claude, CODEX_HOME: yourCodex });
  const { events, text } = await runFake(context, codex, { labCase: { source } });
  const [login, unmounted, home, answers, programs, variables] = readReport(events);
  assert.deepEqual([login, unmounted, home, answers], ["{}", "failed", [], []]);
  assert.deepEqual(programs, ["codex"]);
  assert.ok(!variables.includes("TAD_LAB_SECRET"));
  assert.ok(!text.includes(LOGIN));
  assert.equal(readFileSync(join(codexFolder(), "auth.json"), "utf8"), LOGIN);
});

test("Codex shares no memory with your programs, and leaves none after a crash", async (context) => {
  const codex = await fakeCodex(
    context,
    report('[fs.readlinkSync("/proc/self/ns/ipc"), run("ulimit -Hc")]'),
  );
  const { events } = await runFake(context, codex);
  const [memory, core] = readReport(events);
  assert.notEqual(memory, readlinkSync("/proc/self/ns/ipc"));
  assert.equal(core, "0");
});

test("nothing of a run is there when you sign in again, apart from a renewed login", async (context) => {
  const codex = await fakeCodex(
    context,
    report(`[run("touch " + home + "/.env"), run("echo >> " + home + "/config.toml")]`),
  );
  writeFileSync(join(codexFolder(), "auth.json"), "old");
  const { events } = await runFake(context, codex);
  assert.deepEqual(readReport(events), ["", "failed"]);
  assert.deepEqual(readdirSync(codexFolder()).sort(), ["auth.json", "config.toml"]);
  assert.equal(readFileSync(join(codexFolder(), "auth.json"), "utf8"), "renewed");
});

test("Codex works as it does for you, apart from what isn't about the repo", async (context) => {
  const codex = await fakeCodex(
    context,
    report('[fs.readFileSync(home + "/config.toml", "utf8"), requests]'),
  );
  const { events } = await runFake(context, codex);
  const [settings, requests] = readReport(events);
  assert.match(settings, /^default_permissions = ":workspace"$/m);
  assert.match(settings, /^web_search = "disabled"$/m);
  assert.match(settings, /^apps = false$/m);
  const methods = requests.map(({ method }: { method: string }) => method);
  // The first makes Codex read the login while it can.
  const renewal = methods.indexOf("account/rateLimits/read");
  assert.ok(renewal !== -1 && renewal < methods.indexOf("thread/start"));
  const { cwd: _, ...start } = Object(
    requests.find(({ method }: { method: string }) => method === "thread/start")?.params,
  );
  assert.deepEqual(start, {
    model,
    ephemeral: true,
    approvalPolicy: "on-request",
    approvalsReviewer: "user",
    config: { bypass_hook_trust: true },
  });
});

test("Codex's only network is Lab's gateway", async (context) => {
  const codex = await fakeCodex(
    context,
    `const net = require("node:net");
    const { port } = new URL(process.env.HTTPS_PROXY);
    let heard = "";
    net.connect(port, "127.0.0.1").on("data", (part) => { heard += part; }).on("close", () => {
      const devices = fs.readFileSync("/proc/net/dev", "utf8").match(/^ *\\w+(?=:)/gm).map((name) => name.trim());
      say({ type: "agentMessage", text: JSON.stringify([heard, devices]) }); end();
    });`,
  );
  const { events } = await runFake(context, codex);
  assert.deepEqual(readReport(events), ["from the gateway", ["lo"]]);
});

test("each run starts with nothing but the login in Codex's folder", async (context) => {
  const codex = await fakeCodex(context, report("fs.readdirSync(home).sort()"));
  writeFileSync(join(codexFolder(), "memories.txt"), "from an earlier run");
  const { events } = await runFake(context, codex);
  assert.deepEqual(readReport(events), ["auth.json", "config.toml"]);
});

test("runs the plugin's first command, and keeps the plugin from being changed", async (context) => {
  const codex = await fakeCodex(
    context,
    report(`[text, run("touch " + home + "/plugins/cache/new")]`),
  );
  const directory = createPlugin(context, { name: "example" });
  const arm = {
    name: "example",
    pluginDirectories: [directory],
    firstCommand: "$example:start-work",
  };
  const { record, events } = await runFake(context, codex, { arm });
  assert.equal(record.error, null);
  assert.deepEqual(readReport(events), ["$example:start-work Fix the typo", "failed"]);
});

test("an agent of the plugin is Codex with the agent's text before the case's", async (context) => {
  const codex = await fakeCodex(context, report("text"));
  const agent = { name: "example:reviewer", tools: ["Read"], instructions: "Review it." };
  const { events } = await runFake(context, codex, { arm: { ...plain, agent } });
  assert.equal(readReport(events), "Review it.\n\nFix the typo");
});

test("approves a command, and declines a change outside the repo", async (context) => {
  const codex = await fakeCodex(
    context,
    `const command = await ask("item/commandExecution/requestApproval", { command: "git commit" });
    const change = await ask("item/fileChange/requestApproval", {});
    const other = await ask("item/tool/call", {});
    say({ type: "agentMessage", text: JSON.stringify([command, change, other.code]) }); end();`,
  );
  const { events } = await runFake(context, codex);
  assert.deepEqual(readReport(events), [{ decision: "accept" }, { decision: "decline" }, -32601]);
  const asked = events.filter(({ type }) => type === "codex-question");
  assert.equal(asked.length, 3);
});

test("answers, compacts and goes on in the same session", async (context) => {
  const codex = await fakeCodex(
    context,
    'say({ type: "agentMessage", text: "Heard " + text }); end();',
  );
  const { record, events } = await runFake(context, codex, {
    labCase: { followUps: ["/compact", "And now?"], whenAsked: "Yes" },
    waiting: 'finish(input.includes("Heard Fix") ? "yes" : "no")',
  });
  assert.equal(record.error, null);
  assert.deepEqual(
    events.filter(({ type }) => type === "result").map(({ result }) => result),
    ["Heard Fix the typo", "Heard Yes", "", "Heard And now?"],
  );
  assert.equal(record.answerSeconds, 4.5);
});

test("a question that Codex asks while it goes on is part of its reply", async (context) => {
  const codex = await fakeCodex(
    context,
    `say({ type: "agentMessage", text: "Which?", questions: [{ title: "Which?" }] }); ${DONE}`,
  );
  const { events } = await runFake(context, codex);
  assert.equal(events.find(({ type }) => type === "result")?.result, "Which?\n\nDone");
});

test("waits for a helper, whose words and end aren't Codex's own", async (context) => {
  const codex = await fakeCodex(
    context,
    `tell("turn/started", { threadId: "helper", turn: { id: "h1" } });
    say({ type: "agentMessage", text: "Done" });
    say({ type: "agentMessage", text: "From the helper" }, "helper");
    end();
    setTimeout(() => {
      fs.writeFileSync("helped.txt", "");
      tell("turn/completed", { threadId: "helper", turn: { id: "h1", status: "completed", durationMs: 1, error: null } });
    }, 1000);`,
  );
  const checks = [{ kind: "command", run: "test -f helped.txt" }];
  const { record, events } = await runFake(context, codex, { labCase: { checks } });
  assert.deepEqual([record.score, record.answerSeconds], [1, 1.5]);
  assert.ok((record.seconds ?? 0) >= 2.4, `${record.seconds}`);
  assert.equal(events.find(({ type }) => type === "result")?.result, "Done");
});

/** A helper's turn begins or ends, as Codex says it. */
const HELPER = `const start = (id) => tell("turn/started", { threadId: "helper", turn: { id } });
  const stop = (id, turn) => tell("turn/completed", { threadId: "helper", turn: { id, status: "completed", durationMs: 1, error: null, ...turn } });`;

test("waits for what a helper is about to do", async (context) => {
  const codex = await fakeCodex(
    context,
    `${HELPER} say({ type: "subAgentActivity", kind: "started" }); ${DONE}
    setTimeout(() => { start("h1"); stop("h1"); }, 300);
    setTimeout(() => start("h2"), 600);
    setTimeout(() => { fs.writeFileSync("helped.txt", ""); stop("h2"); }, 2000);`,
  );
  const checks = [{ kind: "command", run: "test -f helped.txt" }];
  const { record } = await runFake(context, codex, { labCase: { checks } });
  assert.equal(record.score, 1);
});

test("a helper's end is no answer to the next message", async (context) => {
  const codex = await fakeCodex(
    context,
    `if (text !== "And now?") { ${DONE} return; }
    ${HELPER} start("h1"); stop("h1");
    setTimeout(() => { say({ type: "agentMessage", text: "Second" }); end(); }, 1500);`,
  );
  const { events } = await runFake(context, codex, { labCase: { followUps: ["And now?"] } });
  assert.deepEqual(
    events.filter(({ type }) => type === "result").map(({ result }) => result),
    ["Done", "Second"],
  );
});

for (const [when, before] of [
  ["after the answer", `start("h2"); ${DONE}`],
  ["while Codex goes on", ""],
]) {
  test(`a helper at a usage limit ${when} ends the run, which isn't valid`, async (context) => {
    const codex = await fakeCodex(
      context,
      `${HELPER} start("h1"); ${before}
      stop("h1", { status: "failed", error: { message: "Limit", codexErrorInfo: "usageLimitExceeded" } });`,
    );
    const { record } = await runFake(context, codex);
    assert.deepEqual([record.outcome, record.isAtLimit], ["not-valid", true]);
  });
}

test("goes on when a command has left something that uses the network", async (context) => {
  const codex = await fakeCodex(
    context,
    `const { port } = new URL(process.env.HTTPS_PROXY);
    const left = \`require("node:net").connect(\${port}, "127.0.0.1").write("x"); setTimeout(() => {}, 120000)\`;
    require("node:child_process").spawn(process.execPath, ["-e", left], { detached: true, stdio: "ignore" });
    setTimeout(() => { ${DONE} }, 500);`,
    { gatewayAnswers: false },
  );
  const began = Date.now();
  const { record } = await runFake(context, codex, { timeoutMs: 100_000 });
  assert.equal(record.outcome, "scored");
  // Without waiting for what was left, which takes two minutes.
  assert.ok(Date.now() - began < 90_000);
});

test("only the main model counts as replaced", async (context) => {
  const codex = await fakeCodex(
    context,
    `tell("model/rerouted", { threadId: "helper", fromModel: "${model}", toModel: "gpt-small-1" }); ${DONE}`,
  );
  const { record } = await runFake(context, codex);
  assert.deepEqual([record.outcome, record.models], ["scored", [model, "gpt-small-1"]]);
});

/** Lets the time run out once Codex has said something. */
function endTimeAfter(context: TestContext, said: RegExp): void {
  let output = "";
  let isOver = false;
  controlClock(context, (line) => {
    output += `${line}\n`;
    if (isOver || !said.test(output)) return undefined;
    isOver = true;
    return { seconds: TIMEOUT_MS / 1000 };
  });
}

const TIMEOUT_MS = 6000;
const BUSY = 'tell("error", { willRetry: true, error: { message: "Busy" } });';
const timeouts = [
  { title: "Codex runs out of time", script: "", said: /"init"/, score: 0 },
  { title: "OpenAI is busy until the time is up", script: BUSY, said: /"api_retry"/, score: null },
  {
    title: "OpenAI is busy, and a helper's end comes late",
    script: `${HELPER} start("h1"); stop("h1"); ${BUSY}`,
    said: /"task_notification".*"api_retry"/s,
    score: null,
  },
  {
    title: "Codex goes on after OpenAI was busy, and runs out of time",
    script: `${BUSY} tell("item/started", { item: { id: "1", type: "reasoning" } });`,
    said: /"reasoning"/,
    score: 0,
  },
];

for (const { title, script, said, score } of timeouts) {
  const ending = score === 0 ? "it scores 0" : "the run isn't valid";
  test(`when ${title}, ${ending}`, async (context) => {
    const codex = await fakeCodex(context, script);
    endTimeAfter(context, said);
    const { record } = await runFake(context, codex, { timeoutMs: TIMEOUT_MS });
    const outcome = score === 0 ? "arm-failed" : "not-valid";
    assert.deepEqual([record.outcome, record.score], [outcome, score]);
    assert.match(record.error ?? "", /^codex took longer than 6 seconds/);
  });
}

test("a crash of Codex isn't valid", async (context) => {
  const codex = await fakeCodex(context, 'console.error("Broken"); process.exit(3);');
  const { record } = await runFake(context, codex);
  assert.equal(record.outcome, "not-valid");
  assert.match(record.error ?? "", /codex ended with exit code 3: Broken/);
});

const wrongSetups = [
  { setup: { activePermissionProfile: { id: ":danger" } }, error: /Codex's sandbox was off/ },
  { setup: { approvalPolicy: "never" }, error: /Codex's sandbox was off/ },
  {
    setup: { thread: { id: "main", cliVersion: "0.1.0" } },
    error: /on Codex 0\.1\.0, not 0\.180\.0/,
  },
  { arm: { ...plain, firstCommand: "$example:nothing" }, error: /no command \$example:nothing/ },
  { setup: { model: "gpt-other-1" }, error: /used gpt-other-1, not gpt-test-1/ },
  {
    script: `tell("model/rerouted", { fromModel: "${model}", toModel: "gpt-small-1" }); ${DONE}`,
    error: /used gpt-small-1, not gpt-test-1/,
  },
  {
    // A helper still has the model that Codex itself was asked for.
    script: `tell("model/rerouted", { fromModel: "${model}", toModel: "gpt-tiny-1" });
      say({ type: "subAgentActivity", kind: "started", model: "${model}" }); ${DONE}`,
    error: /used gpt-tiny-1, not gpt-test-1/,
  },
  { warnings: ["bad hooks"], error: /couldn't load the whole plugin: bad hooks/ },
];

for (const { setup = {}, warnings = [], script = DONE, arm = plain, error } of wrongSetups) {
  test(`a run isn't valid when ${error.source}`, async (context) => {
    const codex = await fakeCodex(context, script, { setup, warnings });
    const { record } = await runFake(context, codex, { arm });
    assert.equal(record.outcome, "not-valid");
    assert.match(record.error ?? "", error);
  });
}

/** Runs each case once, and returns also what Lab says. */
async function runCodexSuite(context: TestContext, codex: Codex, cases: LabCase[], arm = plain) {
  const suite = {
    cases,
    arms: [arm],
    runs: 1,
    model,
    isCodex: true,
    claudeCodeVersion: "0.180.0",
  };
  const { command: claudeCommand } = fakeClaude(context, 'finish("yes")');
  const folder = temporaryDirectory(context);
  const before = process.cwd();
  process.chdir(folder);
  context.after(() => process.chdir(before));
  const { mock } = context.mock.method(console, "log", () => {});
  const results = await runSuite({
    ...{ cases, arms: suite.arms, claudeCommand, codex, budgetUsd: 1 },
    results: startResults({ ...suite, without: [] }),
    out: join(folder, "results.json"),
  });
  return { results, output: mock.calls.map(({ arguments: [line] }) => line).join("\n") };
}

test("runs one at a time, and stops at a usage limit", async (context) => {
  const codex = await fakeCodex(
    context,
    `const began = Date.now();
    setTimeout(() => {
      say({ type: "agentMessage", text: JSON.stringify([began, Date.now()]) });
      end(text === "Last" ? { status: "failed", error: { message: "Limit", codexErrorInfo: "usageLimitExceeded" } } : {});
    }, 300);`,
  );
  const cases = ["One", "Last", "Never"].map((prompt) =>
    exampleCase(context, { name: prompt.toLowerCase(), prompt }),
  );
  const { results, output } = await runCodexSuite(context, codex, cases);
  assert.equal(results.isCodex, true);
  const [, transcripts = ""] = output.match(/^Transcripts: (.*)$/m) ?? [];
  const [one = [], last = []] = ["one", "last"].map((name): number[] => {
    const text = readFileSync(join(transcripts, `${name}.plain.1.jsonl`), "utf8");
    return JSON.parse(text.match(/\[\d+,\d+\]/)?.[0] ?? "[]");
  });
  assert.ok(Number(one[1]) <= Number(last[0]), `${one}, then ${last}`);
  assert.match(output, /sign in again:\n {2}CODEX_HOME=\S+ \S+\/codex login/);
  assert.deepEqual(
    results.records.map(({ caseName, outcome, isAtLimit }) => [caseName, outcome, isAtLimit]),
    [
      ["one", "scored", false],
      ["last", "not-valid", true],
    ],
  );
});

test("a plugin that Codex can't install is a lasting problem", async (context) => {
  const codex = await fakeCodex(context, DONE);
  const directory = createPlugin(context);
  writeFileSync(join(directory, ".claude-plugin/plugin.json"), "{");
  const arm = { name: "example", pluginDirectories: [directory] };
  const cases = ["one", "never"].map((name) => exampleCase(context, { name }));
  const { results, output } = await runCodexSuite(context, codex, cases, arm);
  const [record, ...others] = results.records;
  assert.deepEqual([record?.outcome, record?.hasLastingProblem, others], ["not-valid", true, []]);
  assert.match(record?.error ?? "", /codex plugin add example@lab failed/);
  assert.match(output, /repair/i);
});

test("a run isn't valid with another plugin than Lab's", async (context) => {
  const codex = await fakeCodex(context, DONE);
  const events = [{ type: "system", subtype: "init", claude_code_version: "0.180.0" }];
  const arm = { name: "example", pluginDirectories: ["/example"] };
  const plugins = [{ name: "example@lab", path: "" }];
  const find = (own: Arm, loaded = plugins) =>
    findCodexProblem(
      [{ ...Object(events[0]), sandbox_enabled: true, plugins: loaded }],
      own,
      codex.version,
    );
  assert.equal(find(arm), null);
  assert.match(find(arm, [])?.reason ?? "", /wrong plugins were loaded: none, not example@lab/);
  assert.match(find(plain)?.reason ?? "", /wrong plugins were loaded: example@lab, not none/);
});

/** A folder with a program called codex that isn't a script, so no test needs the real one. */
function installProgram(context: TestContext): string {
  const folder = temporaryDirectory(context);
  copyFileSync("/bin/true", join(folder, "codex"));
  setVariables(context, { XDG_DATA_HOME: temporaryDirectory(context) });
  return folder;
}

test("says how to sign in, and leaves the settings for it", async (context) => {
  const path = installProgram(context);
  const scope = join(temporaryDirectory(context), "scope");
  writeFileSync(scope, "1\n");
  await assert.rejects(
    prepareCodex(temporaryDirectory(context), scope, path),
    ({ message }: Error) =>
      message.includes(`CODEX_HOME=${codexFolder()} `) && message.endsWith("/codex login"),
  );
  assert.match(readFileSync(join(codexFolder(), "config.toml"), "utf8"), /store = "file"/);
});

test("doesn't empty a folder that isn't Lab's own", async (context) => {
  const path = installProgram(context);
  const folder = temporaryDirectory(context);
  writeFileSync(join(folder, "scope"), "1\n");
  const yours = temporaryDirectory(context);
  mkdirSync(dirname(codexFolder()), { recursive: true });
  symlinkSync(yours, codexFolder());
  await assert.rejects(prepareCodex(folder, join(folder, "scope"), path), /not a link/);
  setVariables(context, { XDG_DATA_HOME: temporaryDirectory(context) });
  symlinkSync(yours, dirname(codexFolder()));
  await assert.rejects(prepareCodex(folder, join(folder, "scope"), path), /not a link/);
  for (const XDG_DATA_HOME of ["", "relative"]) {
    setVariables(context, { XDG_DATA_HOME, HOME: "/home/you" });
    assert.equal(codexFolder(), "/home/you/.local/share/tad-lab/codex");
  }
});

test("only one Lab at a time runs Codex", async (context) => {
  const path = installProgram(context);
  const folder = temporaryDirectory(context);
  writeFileSync(join(folder, "scope"), "1\n");
  mkdirSync(codexFolder(), { recursive: true });
  await claim(codexFolder(), "");
  await assert.rejects(
    prepareCodex(folder, join(folder, "scope"), path),
    /another Lab is running Codex/,
  );
});

test("doesn't start where a command could read Codex's memory", async (context) => {
  const path = installProgram(context);
  const folder = temporaryDirectory(context);
  writeFileSync(join(folder, "scope"), "0\n");
  for (const scope of ["scope", "missing"]) {
    await assert.rejects(prepareCodex(folder, join(folder, scope), path), /ptrace_scope=1/);
  }
});

const targets = [
  "example.com:443",
  "chatgpt.com:80",
  "notopenai.com:443",
  "openai.com.example.com:443",
  "127.0.0.1:443",
];

test("the gateway refuses everything but OpenAI", async (context) => {
  const socketPath = join(temporaryDirectory(context), "gateway.sock");
  await openGateway(socketPath);
  const ask = (options: object) =>
    new Promise((resolve, reject) => {
      const request = get({ socketPath, ...options }, (response) =>
        resolve(response.resume().statusCode),
      );
      request.on("connect", ({ statusCode }, socket) => {
        socket.destroy();
        resolve(statusCode);
      });
      request.on("error", reject);
    });
  for (const path of targets) assert.equal(await ask({ method: "CONNECT", path }), 403, path);
  assert.equal(await ask({ path: "http://chatgpt.com/" }), 403);
});

test("the gateway keeps no connection that its program has ended", async (context) => {
  // As OpenAI can do: it never ends the connection from its side.
  const sockets: net.Socket[] = [];
  const openai = net.createServer({ allowHalfOpen: true }, (socket) => {
    sockets.push(socket.resume());
  });
  openai.listen(0, "127.0.0.1");
  await once(openai, "listening");
  const { port } = openai.address() as net.AddressInfo;
  const connect = net.connect;
  context.mock.method(net, "connect", (_port: number, _host: string, opened: () => void) => {
    const connection = connect(port, "127.0.0.1", opened);
    sockets.push(connection);
    return connection;
  });
  syncBuiltinESMExports();
  context.after(() => {
    context.mock.restoreAll();
    syncBuiltinESMExports();
    for (const socket of sockets) socket.destroy();
    openai.close();
  });
  const socketPath = join(temporaryDirectory(context), "gateway.sock");
  await openGateway(socketPath);
  const program = request({ socketPath, method: "CONNECT", path: "chatgpt.com:443" }).end();
  const [, socket] = await once(program, "connect");
  const [connection] = sockets;
  assert.ok(connection);
  socket.end();
  await once(connection, "close", { signal: AbortSignal.timeout(20_000) });
});
