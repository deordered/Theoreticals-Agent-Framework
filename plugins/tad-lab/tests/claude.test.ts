import assert from "node:assert/strict";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { runClaude, type StreamEvent } from "../src/claude.ts";
import { type Call, fakeClaude } from "./fake-claude.ts";
import { controlClock } from "./lab-clock.ts";
import { setVariables, temporaryDirectory } from "./temporary-project.ts";

const args = ["--model", "claude-test-1"];

async function runFake(context: TestContext, script: string, options = {}) {
  const { command, calls } = fakeClaude(context, script);
  const outcome = await runClaude({
    command,
    args,
    cwd: temporaryDirectory(context),
    timeoutMs: 20_000,
    estimateUsd: 0.7,
    ...options,
  });
  return { outcome, call: calls()[0] as Call };
}

test("returns the events, the cost and the models that ran", async (context) => {
  const { outcome } = await runFake(context, 'say({ type: "system" }); finish("Done.", 0.25);');
  assert.deepEqual(
    outcome.events.map(({ type }) => type),
    ["system", "result"],
  );
  assert.equal(outcome.costUsd, 0.25);
  assert.deepEqual(outcome.models, ["claude-test-1"]);
  assert.equal(outcome.error, null);
});

test("closes the input, after what it was given", async (context) => {
  const { call } = await runFake(context, 'finish("")', { input: "a question" });
  assert.equal(call.input, "a question");
});

const failures = [
  {
    title: "a crash, with what it printed",
    script: 'console.error("out of memory"); process.exit(3);',
    error: /exit code 3.*out of memory/s,
  },
  {
    title: "an end without a result",
    script: 'say({ type: "system" });',
    error: /without a result/,
  },
  {
    title: "a rate limit",
    script:
      'say({ type: "result", subtype: "success", is_error: true, result: "You have hit your limit", total_cost_usd: 0.1 }); process.exit(1);',
    error: /You have hit your limit/,
  },
  {
    title: "running out of turns",
    script: 'say({ type: "result", subtype: "error_max_turns", is_error: true });',
    error: /error_max_turns/,
  },
  {
    title: "a crash after the result",
    script: 'finish("Done."); process.exitCode = 9;',
    error: /exit code 9/,
  },
  {
    title: "output that can't be read",
    script: 'console.log("{"); finish("Done.");',
    error: /can't be read/,
  },
  {
    title: "a line that isn't an event",
    script: 'console.log("null"); finish("Done.");',
    error: /can't be read/,
  },
  {
    title: "Claude Code's own reasons",
    script:
      'say({ type: "result", subtype: "error_during_execution", is_error: true, errors: ["socat is missing"], total_cost_usd: 0 });',
    error: /socat is missing/,
  },
  {
    title: "a result that doesn't say what it cost",
    script: 'say({ type: "result", subtype: "success", result: "Done." });',
    error: /cost isn't known.*\$0\.70/,
  },
];

for (const { title, script, error } of failures) {
  test(`reports ${title}`, async (context) => {
    const { outcome } = await runFake(context, script);
    assert.match(outcome.error ?? "none", error);
  });
}

test("keeps the cost of a run that failed", async (context) => {
  const script =
    'say({ type: "result", subtype: "error_max_turns", is_error: true, total_cost_usd: 0.4 });';
  const { outcome } = await runFake(context, script);
  assert.equal(outcome.costUsd, 0.4);
});

test("counts the estimate for a run that ended without saying its cost", async (context) => {
  const { outcome } = await runFake(context, "process.exit(1)");
  assert.equal(outcome.costUsd, 0.7);
});

const OUT_OF_TURNS =
  'say({ type: "result", subtype: "error_max_turns", is_error: true, total_cost_usd: 0 });';
const limits = [
  { title: "running out of turns", script: OUT_OF_TURNS, ranOut: true },
  { title: "running out of time", script: "hang(5);", ranOut: true },
  {
    title: "running out of time while Claude Code waits for the service",
    script: 'say({ type: "system", subtype: "api_retry" }); hang(5);',
    ranOut: false,
  },
  { title: "a crash", script: "process.exit(1)", ranOut: false },
];

for (const { title, script, ranOut } of limits) {
  test(`${title} ${ranOut ? "is" : "isn't"} the run's own doing`, async (context) => {
    controlClock(context);
    const { outcome } = await runFake(context, script, { timeoutMs: 5000 });
    assert.equal(outcome.ranOut, ranOut);
  });
}

test("keeps a good result when Claude Code doesn't end by itself", async (context) => {
  controlClock(context);
  const script = 'finish("Done.", 0.1); hang(5);';
  const { outcome } = await runFake(context, script, { timeoutMs: 5000 });
  assert.equal(outcome.error, null);
});

test("doesn't wait for a program that left the group and holds the output open", async (context) => {
  const script = `
    require("node:child_process").spawn("sleep", ["60"], { detached: true, stdio: "inherit" }).unref();
    finish("Done.");`;
  const start = Date.now();
  const { outcome } = await runFake(context, script);
  assert.equal(outcome.error, null);
  // Without waiting for its time to run out, which is at 20 seconds.
  assert.ok(Date.now() - start < 15_000);
});

/** Says these messages one after the other, and nothing after the last one. */
function sayInTurn(...messages: string[]) {
  return async () => {
    const text = messages.shift();
    return text === undefined ? null : { type: "lab-reply" as const, text };
  };
}

test("goes on in the same session with what the reply says", async (context) => {
  const script = `finish("Red or blue?", 0.1);
    finish("I took " + nextMessage(), 0.3);
    if (nextMessage() === null) say({ type: "system", subtype: "input closed" });`;
  const { outcome, call } = await runFake(context, script, {
    input: "Pick a colour",
    reply: sayInTurn("Red"),
  });
  assert.equal(call.input, "Pick a colour");
  assert.deepEqual(
    outcome.events.map(({ type, text, result, subtype }) => text ?? result ?? `${type} ${subtype}`),
    ["Red or blue?", "Red", "I took Red", "system input closed"],
  );
  assert.equal(outcome.costUsd, 0.3);
  assert.equal(outcome.error, null);
});

const starts = (type: string, id: string, depth = 1) =>
  `say({ type: "system", subtype: "task_started", task_id: "${id}", task_type: "${type}",
    spawn_depth: ${depth} });`;
const reports = (id: string) =>
  `say({ type: "system", subtype: "task_notification", task_id: "${id}", status: "completed" });`;

const REVIEW = starts("local_agent", "review");
const waits = [
  {
    title: "waits for the result that follows an agent's report",
    script: `${REVIEW} finish("Tested."); ${reports("review")} finish("Reviewed.");`,
    heard: [["Tested.", "Reviewed."]],
  },
  {
    title: "waits for the last of two agents",
    script: `${REVIEW} ${starts("local_agent", "search")} finish("Tested.");
      ${reports("search")} finish("Found."); ${reports("review")} finish("Reviewed.");`,
    heard: [["Tested.", "Found.", "Reviewed."]],
  },
  {
    title: "doesn't wait for an agent that has reported before the result",
    script: `${REVIEW} ${reports("review")} finish("Reviewed.");`,
    heard: [["Reviewed."]],
  },
  {
    title: "doesn't wait for a command left in the background",
    script: `${starts("local_bash", "server")} finish("Started.");`,
    heard: [["Started."]],
  },
  {
    title: "doesn't wait for an agent that reports to another agent",
    script: `${starts("local_agent", "helper", 2)} finish("Done.");`,
    heard: [["Done."]],
  },
];

for (const { title, script, heard } of waits) {
  test(`${title} before it says something`, async (context) => {
    const results: unknown[] = [];
    const reply = async (events: StreamEvent[]) => {
      results.push(events.filter(({ type }) => type === "result").map(({ result }) => result));
      return null;
    };
    const { outcome } = await runFake(context, script, { reply });
    assert.equal(outcome.error, null);
    assert.deepEqual(results, heard);
  });
}

/** What Claude says by itself, once something in the background has ended. */
const FOLLOW_UP = `say({ type: "result", subtype: "success", result: "The server stopped.",
  origin: { kind: "task-notification" }, total_cost_usd: 0 });`;

test("doesn't take a turn about background work for the answer to a message", async (context) => {
  const script = `finish("Red or blue?"); nextMessage(); ${FOLLOW_UP} finish("I took red.");`;
  const says = sayInTurn("Red");
  const results: unknown[] = [];
  const reply = async (events: StreamEvent[]) => {
    results.push(events.findLast(({ type }) => type === "result")?.result);
    return says();
  };
  const { outcome } = await runFake(context, script, { reply });
  assert.equal(outcome.error, null);
  assert.deepEqual(results, ["Red or blue?", "I took red."]);
});

test("takes a turn about background work for the answer when it answers the message too", async (context) => {
  const script = `finish("Red or blue?"); nextMessage();
    say({ type: "result", subtype: "success", result: "I took red.", total_cost_usd: 0,
      origin: { kind: "task-notification" }, user_message_uuids: [messageUuid] });
    hang(5);`;
  controlClock(context);
  const says = sayInTurn("Red");
  const replies: unknown[] = [];
  const reply = async (events: StreamEvent[]) => {
    replies.push(events.at(-1)?.result);
    return says();
  };
  const { outcome } = await runFake(context, script, { reply, timeoutMs: 5000 });
  assert.equal(outcome.error, null);
  assert.deepEqual(replies, ["Red or blue?", "I took red."]);
});

test("knows the cost of a run that ends while a message waits", async (context) => {
  const script = `finish("Well?", 0.2); nextMessage();
    say({ type: "command_lifecycle", state: "queued" }); process.exit(1);`;
  const { outcome } = await runFake(context, script, { reply: sayInTurn("Go") });
  assert.equal(outcome.costUsd, 0.2);
});

/** Claude Code waits for a command in the background, and may say that it was interrupted. */
const SAYS_WHEN_STOPPED = `process.on("SIGINT", () => {
    say({ type: "result", subtype: "error_during_execution", is_error: true });
    process.exit(1);
  });`;

test("a good run stays good when Claude Code is interrupted after it", async (context) => {
  controlClock(context);
  const script = `${SAYS_WHEN_STOPPED} finish("Done.", 0.1); hang(4);`;
  const { outcome } = await runFake(context, script, { reply: sayInTurn(), timeoutMs: 4000 });
  assert.equal(outcome.error, null);
  assert.equal(outcome.costUsd, 0.1);
  assert.deepEqual(outcome.models, ["claude-test-1"]);
});

test("a finished run doesn't stay open for a command in the background", async (context) => {
  controlClock(context);
  // Only the time for what's left over passes. Its own time of 20 seconds would never run out.
  const options = { reply: sayInTurn(), leftoverMs: 1000 };
  const script = `${SAYS_WHEN_STOPPED} finish("Done."); hang(1);`;
  const { outcome } = await runFake(context, script, options);
  assert.equal(outcome.events.at(-1)?.subtype, "error_during_execution");
});

test("a finished run may still do what it left in the background", async (context) => {
  const script = `finish("The tests still run."); setTimeout(() => finish("Committed."), 6500);`;
  const { outcome } = await runFake(context, script, { reply: sayInTurn() });
  assert.equal(outcome.events.at(-1)?.result, "Committed.");
});

test("an agent that never reports ends the run at the time limit", async (context) => {
  controlClock(context);
  const script = `${REVIEW} finish("Tested.", 0.2); hang(5);`;
  const { outcome } = await runFake(context, script, { reply: sayInTurn("Go"), timeoutMs: 5000 });
  assert.match(outcome.error ?? "none", /took longer than/);
  assert.equal(outcome.ranOut, true);
  assert.equal(outcome.costUsd.toFixed(2), "0.90");
});

test("a failed result ends the run, also while an agent works", async (context) => {
  const script = `${REVIEW} say({ type: "result", subtype: "error_max_turns", is_error: true });
    if (nextMessage() === null) say({ type: "system", subtype: "input closed" });`;
  const { outcome } = await runFake(context, script, { reply: sayInTurn("Go") });
  assert.match(outcome.error ?? "none", /error_max_turns/);
  assert.equal(outcome.events.at(-1)?.subtype, "input closed");
});

test("a reply that can't be decided is an error", async (context) => {
  const reply = async () => {
    throw new Error("the judge gave no answer");
  };
  const { outcome } = await runFake(context, 'finish("Well?"); nextMessage();', { reply });
  assert.equal(outcome.error, "the judge gave no answer");
  assert.equal(outcome.ranOut, false);
});

const respond = (...ids: string[]) =>
  ids.map((id) => `say({ type: "assistant", message: { id: "${id}", content: [] } });`).join("");

const turns = [
  {
    title: "too many turns over all messages",
    script: `${respond("1", "2")} finish("Well?"); nextMessage(); ${respond("3", "4")} finish("Done.");`,
    error: /more than 3 turns/,
  },
  {
    title: "no turns left for another message",
    script: `${respond("1", "2", "3")} finish("Well?"); if (nextMessage()) process.exit(1);`,
    error: /more than 3 turns/,
  },
  {
    title: "no turns left, and still ends with a result",
    script: `${respond("1", "2", "3")} finish("Well?"); nextMessage(); finish("Bye.");`,
    error: /more than 3 turns/,
  },
];

for (const { title, script, error } of turns) {
  test(`a run has ${title}`, async (context) => {
    const { outcome } = await runFake(context, script, { reply: sayInTurn("Go"), maxTurns: 3 });
    assert.match(outcome.error ?? "none", error);
    assert.equal(outcome.ranOut, true);
    assert.equal(outcome.costUsd, 0);
  });
}

const notTurns = [
  {
    title: "a crash at the last turn",
    script: `${respond("1", "2", "3")} process.exit(1);`,
    last: undefined,
  },
  {
    title: "a line that can't be read",
    // Lab has to close the input. Otherwise only the time limit would end it.
    script: `console.log("{");
      if (nextMessage() === null) say({ type: "system", subtype: "input closed" });`,
    last: "input closed",
  },
];

for (const { title, script, last } of notTurns) {
  test(`${title} ends a conversation as an error that isn't the run's own doing`, async (context) => {
    const { outcome } = await runFake(context, script, { reply: sayInTurn("Go"), maxTurns: 3 });
    assert.equal(outcome.events.at(-1)?.subtype, last);
    assert.notEqual(outcome.error, null);
    assert.doesNotMatch(outcome.error ?? "", /turns|took longer/);
    assert.equal(outcome.ranOut, false);
  });
}

test("leaves the turns of a single message to Claude Code", async (context) => {
  const script = `${respond("1", "2")} finish("Done.");`;
  const { outcome } = await runFake(context, script, { reply: sayInTurn(), maxTurns: 1 });
  assert.equal(outcome.error, null);
});

test("several events of one answer, and a subagent's, are one turn", async (context) => {
  const subagent =
    'say({ type: "assistant", parent_tool_use_id: "9", message: { id: "2", content: [] } });';
  const script = `${respond("1", "1", "1")} ${subagent} finish("Well?"); nextMessage(); finish("Done.");`;
  const { outcome } = await runFake(context, script, { reply: sayInTurn("Go"), maxTurns: 2 });
  assert.equal(outcome.error, null);
});

test("running out of time after an earlier good reply is the run's own doing", async (context) => {
  controlClock(context);
  const script = 'finish("Well?", 0.2); nextMessage(); hang(5);';
  const { outcome } = await runFake(context, script, { reply: sayInTurn("Go"), timeoutMs: 5000 });
  assert.match(outcome.error ?? "none", /took longer than/);
  assert.equal(outcome.ranOut, true);
});

test("an outage during a later message isn't the run's own doing", async (context) => {
  const script = `finish("Well?", 0.2); nextMessage();
    process.on("SIGINT", () => {
      say({ type: "command_lifecycle", state: "cancelled" });
      process.exit(1);
    });
    say({ type: "system", subtype: "api_retry" }); hang(4);`;
  controlClock(context);
  const { outcome } = await runFake(context, script, { reply: sayInTurn("Go"), timeoutMs: 4000 });
  assert.match(outcome.error ?? "none", /took longer than/);
  assert.equal(outcome.ranOut, false);
});

test("an end without a result after an earlier one is an error, with the cost so far", async (context) => {
  const script = `finish("Well?", 0.2); nextMessage(); ${respond("1")}`;
  const { outcome } = await runFake(context, script, { reply: sayInTurn("Go") });
  assert.match(outcome.error ?? "none", /without a result.*cost isn't known/);
  assert.equal(outcome.costUsd.toFixed(2), "0.90");
});

test("reports a program that isn't there", async (context) => {
  const outcome = await runClaude({
    command: "/nowhere/claude",
    args,
    cwd: temporaryDirectory(context),
    timeoutMs: 1000,
    estimateUsd: 0.7,
  });
  assert.match(outcome.error ?? "none", /\/nowhere\/claude/);
});

test("stops a run that takes too long, with everything it started", async (context) => {
  const file = join(temporaryDirectory(context), "still-running");
  const script = `
    require("node:child_process").spawn("sh", ["-c", "while :; do touch ${file}; sleep 0.1; done"],
      { stdio: "ignore" });
    const timer = setInterval(() => {
      if (!fs.existsSync("${file}")) return;
      clearInterval(timer);
      hang(5);
    }, 20);`;
  controlClock(context);
  const { outcome } = await runFake(context, script, { timeoutMs: 5000 });
  assert.match(outcome.error ?? "none", /took longer than/);
  rmSync(file);
  await wait(1000);
  assert.ok(!existsSync(file));
});

test("stops what a finished run left running", async (context) => {
  const file = join(temporaryDirectory(context), "still-running");
  const script = `
    require("node:child_process").spawn("sh", ["-c", "sleep 1; touch ${file}"], { stdio: "ignore" }).unref();
    finish("Done.");`;
  const { outcome } = await runFake(context, script);
  assert.equal(outcome.error, null);
  await wait(1500);
  assert.ok(!existsSync(file));
});

test("stops a program that left both the run's process group and its folder", async (context) => {
  const file = join(temporaryDirectory(context), "still-running");
  const script = `
    require("node:child_process").spawn("sh", ["-c", "sleep 1; touch ${file}"], {
      cwd: "/", detached: true, stdio: "ignore",
    }).unref();
    finish("Done.");`;
  const { outcome } = await runFake(context, script);
  assert.equal(outcome.error, null);
  await wait(1500);
  assert.ok(!existsSync(file));
});

test("passes on the sign-in, but not the session Lab was started from", async (context) => {
  setVariables(context, {
    CLAUDECODE: "1",
    CLAUDE_CODE_SESSION_ID: "outer",
    CLAUDE_EFFORT: "max",
    CLAUDE_CONFIG_DIR: "/invented/account",
    CLAUDE_CODE_USE_BEDROCK: "0",
  });
  const { call } = await runFake(context, 'finish("")', { variables: { EXTRA: "1" } });
  const { CLAUDECODE, CLAUDE_CODE_SESSION_ID, CLAUDE_EFFORT } = call.environment;
  assert.deepEqual([CLAUDECODE, CLAUDE_CODE_SESSION_ID, CLAUDE_EFFORT], Array(3).fill(undefined));
  const { CLAUDE_CONFIG_DIR, CLAUDE_CODE_USE_BEDROCK, EXTRA } = call.environment;
  assert.deepEqual(
    [CLAUDE_CONFIG_DIR, CLAUDE_CODE_USE_BEDROCK, EXTRA],
    ["/invented/account", "0", "1"],
  );
});

test("leaves out git's settings from the session Lab was started from", async (context) => {
  setVariables(context, {
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: "hook.other.command",
    GIT_CONFIG_VALUE_0: "exit 1",
    GIT_PAGER: "cat",
  });
  const { call } = await runFake(context, 'finish("")');
  const names = Object.keys(call.environment).filter((name) => name.startsWith("GIT_"));
  assert.deepEqual(names, ["GIT_PAGER"]);
});
