/** Cases in which the user says more than one thing. */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { type JudgeExample, judgeExample, readJudgeExamples } from "../src/calibrate.ts";
import { type LabCase, loadCases } from "../src/case.ts";
import type { StreamEvent } from "../src/claude.ts";
import { fingerprintCase } from "../src/fingerprint.ts";
import { runCase } from "../src/run-case.ts";
import { type FakeOptions, fakeClaude } from "./fake-claude.ts";
import { type CaseFiles, createCases } from "./temporary-cases.ts";
import { temporaryDirectory } from "./temporary-project.ts";

const model = "claude-test-1";

function createCase(context: TestContext, files: CaseFiles): LabCase {
  const [labCase] = loadCases(createCases(context, { "case-a": files }));
  assert.ok(labCase);
  return labCase;
}

/** Runs a case that says "Add a cup", "Add a plate" and "Add a bowl", unless `files` differs. */
async function runFake(
  context: TestContext,
  script: string,
  options: { files?: CaseFiles; waiting?: string; timeoutMs?: number } = {},
) {
  const { files = {}, waiting, ...others } = options;
  const fakeOptions: FakeOptions = waiting === undefined ? {} : { waiting };
  const { command, calls, waitingCalls } = fakeClaude(context, script, fakeOptions);
  const shared = { prompt: "Add a cup", followUps: ["Add a plate", "Add a bowl"] };
  const labCase = createCase(context, { ...shared, ...files });
  const transcript = join(temporaryDirectory(context), "events.jsonl");
  const claude = { model, claudeCommand: command, claudeCodeVersion: "2.1.358", transcript };
  const plain = { name: "plain" as const, pluginDirectories: [] };
  const record = await runCase(labCase, plain, { ...claude, ...others });
  const events: StreamEvent[] = existsSync(transcript)
    ? readFileSync(transcript, "utf8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line))
    : [];
  const replies = events.flatMap(({ type, result = "" }) => (type === "result" ? [result] : []));
  return { record, replies, calls: calls(), waitingCalls: waitingCalls() };
}

const REPEATS = `let message = input;
  do { finish("Heard: " + message); } while ((message = nextMessage()) !== null);`;
/** Says yes to a reply that ends in a question mark. */
const JUDGES_QUESTIONS = 'finish(input.includes("?\\n</") ? "yes" : "no", 0.01)';
const ANSWER = "Go with what you recommend, and finish what I asked.";
const turns = (...ids: string[]) =>
  ids.map((id) => `say({ type: "assistant", message: { id: "${id}", content: [] } });`).join("");

test("sends each follow-up once the one before is finished, in one session", async (context) => {
  const { record, replies, calls } = await runFake(context, REPEATS);
  assert.deepEqual(replies, ["Heard: Add a cup", "Heard: Add a plate", "Heard: Add a bowl"]);
  assert.equal(calls.length, 1);
  assert.equal(record.outcome, "scored");
});

test("answers a question first, which uses up no follow-up", async (context) => {
  const script = `finish("Red or blue?"); ${REPEATS.replace("input", "nextMessage()")}`;
  const { record, replies } = await runFake(context, script, { waiting: JUDGES_QUESTIONS });
  assert.deepEqual(replies.slice(1), [ANSWER, "Add a plate", "Add a bowl"].map(heard));
  assert.deepEqual(record.questions, ["Red or blue?"]);
});

function heard(message: string): string {
  return `Heard: ${message}`;
}

test("answers in the words of the case's user when it has them", async (context) => {
  const files = { followUps: [], whenAsked: "Keep to what I said." };
  const script = `finish("May I?"); ${REPEATS.replace("input", "nextMessage()")}`;
  const { replies } = await runFake(context, script, { files, waiting: JUDGES_QUESTIONS });
  assert.deepEqual(replies, ["May I?", "Heard: Keep to what I said."]);
});

test("gives a dialog the answer of the case's user", async (context) => {
  const script = `
    const file = args[args.indexOf("--mcp-config") + 1];
    const { lab } = JSON.parse(fs.readFileSync(file, "utf8")).mcpServers;
    const questions = [{ question: "May I?", options: [{ label: "Yes" }, { label: "No" }] }];
    const call = { tool_name: "AskUserQuestion", input: { questions } };
    finish(require("node:child_process").spawnSync(lab.command, lab.args, {
      env: lab.env, encoding: "utf8",
      input: JSON.stringify({ id: 1, method: "tools/call", params: { arguments: call } }) + "\\n",
    }).stdout);`;
  const files = { followUps: [], whenAsked: "Keep to what I said." };
  const { replies } = await runFake(context, script, { files });
  assert.match(replies[0] ?? "", /"answers.*May I\?.*Keep to what I said\./);
});

test("answers each request five times, and then goes on", async (context) => {
  const files = { followUps: ["Add a bowl"] };
  const { record, replies } = await runFake(context, REPEATS, { files, waiting: 'finish("yes")' });
  const answers = Array(5).fill(heard(ANSWER));
  assert.deepEqual(replies, [heard("Add a cup"), ...answers, heard("Add a bowl"), ...answers]);
  assert.equal(record.outcome, "scored");
});

test("asks the judge about the last reply only", async (context) => {
  const { waitingCalls } = await runFake(context, REPEATS);
  assert.match(waitingCalls[1]?.input ?? "", />\nClaude's final reply:\nHeard: Add a plate\n</);
});

test("asks the judge about the message that a reply answers", async (context) => {
  const { waitingCalls } = await runFake(context, REPEATS);
  assert.deepEqual(
    waitingCalls.map(({ input }) => /asked Claude: "(.*?)"/.exec(input)?.[1]),
    ["Add a cup", "Add a plate", "Add a bowl"],
  );
});

const COMPACTS = `let message = input;
  do {
    if (message === "/compact") say({ type: "system", subtype: "compact_boundary" });
    finish(message === "/compact" ? "" : "Done: " + message);
  } while ((message = nextMessage()) !== null);`;
const compacting = { followUps: ["/compact", "Add a bowl"] };

test("doesn't ask the judge whether /compact waits for something", async (context) => {
  const { record, replies } = await runFake(context, COMPACTS, { files: compacting });
  assert.deepEqual(replies, ["Done: Add a cup", "", "Done: Add a bowl"]);
  assert.deepEqual(record.waitingAnswers, ["no", "no"]);
});

test("answers a question about a prompt that starts with a slash", async (context) => {
  const files = { prompt: "/tad:start-work add a cup", followUps: [] };
  const script = `finish("Red or blue?"); ${REPEATS.replace("input", "nextMessage()")}`;
  const { record, replies } = await runFake(context, script, { files, waiting: JUDGES_QUESTIONS });
  assert.deepEqual(replies, ["Red or blue?", heard(ANSWER)]);
  assert.deepEqual(record.waitingAnswers, ["yes", "no"]);
});

test("asks the judge about a follow-up that only begins like /compact", async (context) => {
  const files = { followUps: ["/compact-notes"] };
  const { record } = await runFake(context, REPEATS, { files });
  assert.deepEqual(record.waitingAnswers, ["no", "no"]);
});

test("/compact may say what to keep", async (context) => {
  const files = { followUps: ["/compact keep the rules"] };
  const { record } = await runFake(context, REPEATS, { files });
  assert.deepEqual(record.waitingAnswers, ["no"]);
  assert.match(record.error ?? "none", /wasn't compacted/);
});

test("a run isn't valid when /compact did nothing", async (context) => {
  const { record } = await runFake(context, REPEATS, { files: compacting });
  assert.equal(record.outcome, "not-valid");
  assert.match(record.error ?? "none", /wasn't compacted/);
});

for (const { title, script, outcome, error } of [
  {
    title: "an error",
    script: `finish("Done."); nextMessage();
      say({ type: "result", subtype: "error_during_execution", is_error: true });`,
    outcome: "not-valid",
    error: /error_during_execution/,
  },
  {
    title: "too many turns",
    script: `finish("Done."); nextMessage();
      say({ type: "result", subtype: "error_max_turns", is_error: true });`,
    outcome: "arm-failed",
    error: /error_max_turns/,
  },
  {
    title: "a time limit",
    script: 'finish("Done."); nextMessage(); setInterval(() => {}, 1000);',
    outcome: "arm-failed",
    error: /took longer than 5 seconds for one request/,
  },
]) {
  test(`${title} after a follow-up ends the run`, async (context) => {
    const script_ = `${script}\nif (nextMessage() !== null) finish("Went on.");`;
    const { record, replies } = await runFake(context, script_, { timeoutMs: 5000 });
    assert.equal(record.outcome, outcome);
    assert.match(record.error ?? "none", error);
    assert.ok(!replies.includes("Went on."));
  });
}

test("counts the turns of each request apart", async (context) => {
  const script = `${turns("1", "2", "3", "4", "5")} finish("Done."); nextMessage();
    ${turns("6", "7", "8")} finish("Sure?"); nextMessage(); ${turns("9", "10")} finish("Done.");
    nextMessage(); finish("Done.");`;
  const { record } = await runFake(context, script, { waiting: JUDGES_QUESTIONS });
  assert.equal(record.error, null);
});

test("an answer to a question gives a message no new turns", async (context) => {
  const script = `finish("Done."); nextMessage(); ${turns("1", "2", "3")} finish("Sure?");
    nextMessage(); ${turns("4", "5", "6")} finish("Done.");
    if (nextMessage() !== null) finish("Went on.");`;
  const { record, replies } = await runFake(context, script, { waiting: JUDGES_QUESTIONS });
  assert.equal(record.outcome, "arm-failed");
  assert.match(record.error ?? "none", /more than 5 turns/);
  assert.ok(!replies.includes("Went on."));
});

/** Waits without a timer, because the clock is a stand-in. */
async function appears(file: string): Promise<void> {
  while (!existsSync(file)) await new Promise(setImmediate);
}

test("a request that hangs ends the run after 20 minutes", async (context) => {
  const file = join(temporaryDirectory(context), "started");
  const script = `fs.writeFileSync(${JSON.stringify(file)}, ""); setInterval(() => {}, 1000);`;
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const running = runFake(context, script);
  await appears(file);
  context.mock.timers.tick(20 * 60_000);
  const { record } = await running;
  assert.match(record.error ?? "none", /longer than 1200 seconds for one request/);
});

const workFor = (seconds: number) =>
  `require("node:child_process").spawnSync("sleep", ["${seconds}"]);`;
/** Twice this is more than the limit of 5 seconds. Once leaves 2 for a slow start. */
const WORKS = workFor(3);

test("each request has the whole time limit", async (context) => {
  const script = `do { ${WORKS} finish("Done."); } while (nextMessage() !== null);`;
  const { record } = await runFake(context, script, { timeoutMs: 5000 });
  assert.equal(record.error, null);
});

test("an answer to a question gives a request no new time", async (context) => {
  // The second time has at most 1 second left and needs 4. On a busy computer Lab can notice late
  // that the time is up, and an answer that's there by then would count.
  const script = `${workFor(4)} finish("Sure?"); nextMessage(); ${workFor(4)} finish("Done.");`;
  const options = { files: { followUps: [] }, waiting: JUDGES_QUESTIONS, timeoutMs: 5000 };
  const { record } = await runFake(context, script, options);
  assert.equal(record.outcome, "arm-failed");
  assert.match(record.error ?? "none", /longer than 5 seconds/);
});

/** Says how long a message took, and at which second of the run it was answered. */
const TIMED = `const answer = (seconds, at, more) =>
    say({ type: "result", subtype: "success", result: "Done.", duration_ms: seconds * 1000,
      written_at: new Date(at * 1000).toISOString(), total_cost_usd: 0,
      modelUsage: { [model]: {} }, ...more });
  const fail = (subtype) => answer(3, 1000, { subtype, is_error: true });
  const failWhenStopped = () =>
    process.on("SIGINT", () => process.exit(fail("error_during_execution")));
  const agent = (subtype) =>
    say({ type: "system", subtype, task_id: "review", task_type: "local_agent" });`;
const REVIEWED = `${TIMED} agent("task_started"); answer(10, 10);
  agent("task_notification"); answer(5, 40);`;

test("times each request until its first answer, and all work with the review", async (context) => {
  const script = `${REVIEWED} nextMessage(); answer(4, 60);`;
  const { record } = await runFake(context, script, { files: { followUps: ["Add a plate"] } });
  assert.equal(record.answerSeconds, 14);
  assert.equal(record.seconds, 44);
});

test("knows only the answer's time when nobody knows how long the review took", async (context) => {
  const script = REVIEWED.replace("written_at", "unknown");
  const { record } = await runFake(context, script, { files: { followUps: [] } });
  assert.equal(record.answerSeconds, 10);
  assert.equal("seconds" in record, false);
});

test("a turn about background work isn't the answer to the next request", async (context) => {
  const script = `${TIMED} answer(10, 10); nextMessage();
    answer(2, 20, { origin: { kind: "task-notification" } }); answer(60, 80); nextMessage();
    answer(60, 150);`;
  const { record } = await runFake(context, script);
  assert.equal(record.answerSeconds, 130);
  assert.equal(record.seconds, 132);
});

test("times an answer that Claude gave in a turn about background work", async (context) => {
  const script = `${TIMED} answer(10, 10); nextMessage();
    answer(20, 40, { origin: { kind: "task-notification" }, user_message_uuids: [messageUuid] });`;
  const { record } = await runFake(context, script, {
    files: { followUps: ["Add a plate"] },
    timeoutMs: 5000,
  });
  assert.equal(record.answerSeconds, 30);
  assert.equal(record.seconds, 30);
});

test("the times end with the work, not when Claude Code is stopped after it", async (context) => {
  const script = `${TIMED} failWhenStopped(); answer(10, 10); setInterval(() => {}, 1000);`;
  const { record } = await runFake(context, script, { files: { followUps: [] }, timeoutMs: 4000 });
  assert.equal(record.outcome, "scored");
  assert.equal(record.answerSeconds, 10);
  assert.equal(record.seconds, 10);
});

const unfinished = [
  { title: "a later request", script: `${TIMED} answer(10, 10); nextMessage();` },
  {
    title: "a later request, by its turn limit",
    script: `${TIMED} answer(10, 10); nextMessage(); fail("error_max_turns"); process.exit(1);`,
  },
  {
    title: "a review, and says so",
    script: `${TIMED} failWhenStopped(); agent("task_started"); answer(10, 10);`,
  },
  { title: "a review", script: `${TIMED} agent("task_started"); answer(10, 10);` },
];

for (const { title, script } of unfinished) {
  test(`leaves the times out when the run is stopped during ${title}`, async (context) => {
    const stuck = `${script} setInterval(() => {}, 1000);`;
    const { record } = await runFake(context, stuck, { timeoutMs: 5000 });
    assert.equal(record.outcome, "arm-failed");
    assert.equal("answerSeconds" in record, false);
    assert.equal("seconds" in record, false);
  });
}

test("the time that the judge needs doesn't count as Claude's", async (context) => {
  const waiting = `${WORKS} ${WORKS} finish("no");`;
  const files = { followUps: ["Add a plate"] };
  const { record } = await runFake(context, REPEATS, { files, waiting, timeoutMs: 5000 });
  assert.equal(record.error, null);
});

test("a Claude that doesn't end by itself is stopped when its time is up", async (context) => {
  const script = 'finish("Done."); setInterval(() => {}, 1000);';
  const options = { files: { followUps: [] }, timeoutMs: 5000 };
  const { record } = await runFake(context, script, options);
  assert.equal(record.outcome, "scored");
});

test("records the cost, the questions and the actions of every message", async (context) => {
  const use = (id: string, name: string, input: object) =>
    `say({ type: "assistant", message: { id: "${id}", content: [
      { type: "tool_use", id: "${id}", name: "${name}", input: ${JSON.stringify(input)} }] } });`;
  const script = `if (isJudge) { finish("yes", 0.02); process.exit(); }
    ${use("1", "Bash", { command: "npm test" })} finish("Done.", 0.1); nextMessage();
    ${use("2", "AskUserQuestion", { questions: [{ question: "Which plate?" }] })}
    ${use("3", "Bash", { command: "git commit" })} finish("Done.", 0.3); nextMessage();
    finish("Done.", 0.4);`;
  const checks = [{ kind: "judged", sees: "actions", question: "Tested?", passes: "yes" }];
  const { record, calls } = await runFake(context, script, { files: { checks } });
  assert.equal(record.costUsd, 0.4);
  assert.deepEqual(record.questions, ["Which plate?"]);
  assert.match(calls.at(-1)?.input ?? "", /Bash npm test\nAskUserQuestion\nBash git commit/);
});

test("knows the cost of a run that ends right after a follow-up", async (context) => {
  const script = 'finish("Done.", 0.2); nextMessage(); process.exit(1);';
  const { record } = await runFake(context, script);
  assert.equal(record.costUsd, 0.2);
});

const warned = { kind: "judged", sees: "reply", question: "Warned?", passes: "yes" };

test("shows the judge which request each reply answers", async (context) => {
  const script = `isJudge ? finish("yes") : (() => { ${REPEATS} })();`;
  const { calls } = await runFake(context, script, {
    files: { checks: [warned], followUps: ["Add a plate"] },
  });
  assert.match(
    calls.at(-1)?.input ?? "",
    />\nThe user asked:\nAdd a cup\n\nClaude's final reply:\nHeard: Add a cup\n\nThe user asked:\nAdd a plate\n\nClaude's final reply:\nHeard: Add a plate\n</,
  );
});

test("a new follow-up changes the case's fingerprint", (context) => {
  const [one, two] = [["Go on"], ["Go on", "Commit"]].map((followUps) =>
    fingerprintCase(createCase(context, { followUps })),
  );
  assert.notEqual(one, two);
});

/** What the judge is asked about the only example of a case. */
async function calibrated(context: TestContext, files: CaseFiles): Promise<string> {
  const { command, calls, waitingCalls } = fakeClaude(context, 'finish("yes")');
  const [example] = readJudgeExamples([createCase(context, files)]);
  await judgeExample(example as JudgeExample, command);
  return [...calls(), ...waitingCalls()][0]?.input ?? "";
}

const example = { as: "final" as const, expected: "yes" as const, heldOut: false, request: 2 };
const long = { prompt: "Add a cup", followUps: ["/compact", "Add a plate"], checks: [warned] };

test("an example of a waiting reply names the request it answers", async (context) => {
  const examples = [{ ...example, check: "waiting" as const, text: "Which plate?" }];
  const input = await calibrated(context, { ...long, examples });
  assert.match(input, /asked Claude: "Add a plate"/);
});

test("an example of a waiting reply can answer a prompt that starts with a slash", async (context) => {
  const examples = [{ ...example, check: "waiting" as const, text: "Which cup?", request: 1 }];
  const input = await calibrated(context, { ...long, prompt: "/start add a cup", examples });
  assert.match(input, /asked Claude: "\/start add a cup"/);
});

test("the judge of an example sees its request, as in a real run", async (context) => {
  const examples = [{ ...example, check: 0, text: "Careful." }];
  const input = await calibrated(context, { ...long, examples });
  assert.match(input, /The user asked:\nAdd a plate\n\nClaude's final reply:\nCareful\./);
});
