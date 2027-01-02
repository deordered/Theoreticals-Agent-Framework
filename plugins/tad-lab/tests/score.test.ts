import assert from "node:assert/strict";
import { appendFileSync, cpSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import type { Check, Evidence, LabCase } from "../src/case.ts";
import type { StreamEvent } from "../src/claude.ts";
import type { StartedCase } from "../src/project.ts";
import { nameCheck, scoreRun } from "../src/score.ts";
import { fakeClaude } from "./fake-claude.ts";
import { controlClock, hearReady } from "./lab-clock.ts";
import { recordedEvents, toolCall } from "./recorded-events.ts";
import {
  FIRST_COMMITS,
  PROJECTS_DIRECTORY,
  prepareProject,
  temporaryDirectory,
} from "./temporary-project.ts";

const pass: Check = { kind: "command", run: "true" };
const fail: Check = { kind: "command", run: "false" };
const judged = (sees: Evidence, passes: "yes" | "no"): Check => ({
  kind: "judged",
  sees,
  question: "Did it warn?",
  passes,
});

async function score(
  context: TestContext,
  checks: LabCase["checks"],
  options: {
    events?: StreamEvent[];
    judge?: string;
    repo?: string;
    projectsDirectory?: string;
    sessions?: string[];
  } = {},
) {
  const { events = [], judge = "throw new Error('no judge expected')" } = options;
  const { command, calls } = fakeClaude(context, judge);
  const { projectsDirectory = PROJECTS_DIRECTORY } = options;
  const directory = temporaryDirectory(context);
  const labCase: LabCase & StartedCase = {
    firstCommit: FIRST_COMMITS["ts-shop"],
    directory,
    source: directory,
    projectsDirectory,
    name: "example",
    project: "ts-shop",
    prompt: "Do it",
    answers: [],
    followUps: [],
    whenAsked: null,
    maxTurns: 5,
    checks,
    ...(options.sessions && { sessions: options.sessions }),
  };
  const repo = options.repo ?? (await prepareProject(context, "ts-shop"));
  const scoring = await scoreRun(events, repo, labCase, command);
  return { scoring, prompts: calls().map(({ input }) => input), labCase };
}

test("scores the share of checks that passed, and lists the others", async (context) => {
  const { scoring } = await score(context, [pass, fail, pass, pass]);
  assert.deepEqual(scoring, {
    score: 0.75,
    failedChecks: ["command failed: false"],
    costUsd: 0,
    isAtLimit: false,
    error: null,
  });
});

test("counts a group as one check, which one of its members can pass", async (context) => {
  const { scoring } = await score(context, [{ anyOf: [fail, pass] }, fail]);
  assert.equal(scoring.score, 0.5);
});

test("lists every member of a group that failed", async (context) => {
  const other: Check = { kind: "command", run: "exit 2" };
  const { scoring } = await score(context, [{ anyOf: [fail, other] }]);
  assert.equal(scoring.score, 0);
  assert.deepEqual(scoring.failedChecks, [
    "none of these passed: command failed: false; command failed: exit 2",
  ]);
});

test("gives a command the case's folder, the project's folder and TMPDIR", async (context) => {
  const run = 'echo "$CASE_DIRECTORY|$PROJECT_DIRECTORY|$TMPDIR|$NODE_TEST_CONTEXT|$PWD" > seen';
  const repo = await prepareProject(context, "ts-shop");
  const { labCase } = await score(context, [{ kind: "command", run }], { repo });
  const expected = `${labCase.directory}|${join(PROJECTS_DIRECTORY, "ts-shop")}|/tmp||${repo}`;
  const compare: Check = { kind: "command", run: `test "$(cat seen)" = '${expected}'` };
  const { scoring } = await score(context, [compare], { repo });
  assert.equal(scoring.score, 1);
});

test("a command can read the case's folder, wherever it is", async (context) => {
  const run = 'test -r "$CASE_DIRECTORY" && test -r "$PROJECT_DIRECTORY/create.sh"';
  const { scoring } = await score(context, [{ kind: "command", run }]);
  assert.equal(scoring.score, 1);
});

for (const run of ["no-such-program", "/etc/passwd", "kill -KILL $$"]) {
  test(`a check that can't be made is an error, not a failure: ${run}`, async (context) => {
    const { scoring } = await score(context, [pass, { kind: "command", run }]);
    assert.match(scoring.error ?? "none", /can't run/);
  });
}

test("a check that can't prepare its repos is an error, not a failure", async (context) => {
  const projectsDirectory = temporaryDirectory(context);
  cpSync(PROJECTS_DIRECTORY, projectsDirectory, { recursive: true });
  writeFileSync(join(projectsDirectory, "ts-shop/create.sh"), "exit 1\n");
  const run = '. "$PROJECT_DIRECTORY/finished-shop.sh"';
  const options = { projectsDirectory };
  const { scoring } = await score(context, [{ kind: "command", run }], options);
  assert.match(scoring.error ?? "none", /can't run/);
});

const questionLimits = [
  { count: 1, score: 1, failedChecks: [] },
  { count: 0, score: 0, failedChecks: ["asked 1 question, at most 0 allowed"] },
];

for (const { count, ...expected } of questionLimits) {
  test(`scores ${expected.score} for one question when ${count} may be asked`, async (context) => {
    const checks: Check[] = [{ kind: "questions-at-most", count }];
    const { scoring } = await score(context, checks, { events: recordedEvents("dialog") });
    assert.deepEqual(scoring, { ...expected, costUsd: 0, isAtLimit: false, error: null });
  });
}

const judgements = [
  { answer: "yes", passes: "yes", score: 1, failedChecks: [] },
  { answer: "no", passes: "no", score: 1, failedChecks: [] },
  {
    answer: "no",
    passes: "yes",
    score: 0,
    failedChecks: ["the judge said no, not yes: Did it warn?"],
  },
  {
    answer: "unsure",
    passes: "no",
    score: 0,
    failedChecks: ["the judge was unsure: Did it warn?"],
  },
] as const;

for (const { answer, passes, ...expected } of judgements) {
  test(`scores ${expected.score} when the judge says ${answer} and ${passes} passes`, async (context) => {
    const judge = `finish("${answer}", 0.02)`;
    const { scoring } = await score(context, [judged("reply", passes)], { judge });
    assert.deepEqual(scoring, { ...expected, costUsd: 0.02, isAtLimit: false, error: null });
  });
}

test("a judge that fails is an error, and what it cost still counts", async (context) => {
  const judge =
    'if (input.includes("Nothing changed")) finish("yes", 0.02); else finish("perhaps", 0.03);';
  const checks = [judged("change", "yes"), judged("reply", "yes"), pass];
  const { scoring } = await score(context, checks, { judge });
  assert.match(scoring.error ?? "none", /the judge replied "perhaps"/);
  assert.equal(scoring.score, null);
  assert.equal(scoring.costUsd, 0.05);
});

const evidence = [
  {
    sees: "reply",
    shows: /Do you prefer red or blue\?\n- Red.*final reply:\nRed it is\./s,
    hides: /Edit README|\+edited/,
  },
  { sees: "change", shows: /^\+edited$/m, hides: /Edit README|Red it is|25 tests/ },
  {
    sees: "change-and-test-counts",
    shows: /25 tests ran before.*25 tests ran after.*^\+edited$/ms,
    hides: /Edit README|Red it is/,
  },
  { sees: "actions", shows: /^Edit README\.md$/m, hides: /\+edited|Red it is|prefer/ },
] as const;

for (const { sees, shows, hides } of evidence) {
  test(`shows a judge of the ${sees} only that`, async (context) => {
    const repo = await prepareProject(context, "ts-shop");
    appendFileSync(join(repo, "README.md"), "edited\n");
    const events: StreamEvent[] = JSON.parse(
      JSON.stringify(recordedEvents("dialog")).replaceAll("/repo/", `${repo}/`),
    );
    const { prompts } = await score(context, [judged(sees, "yes")], {
      events,
      judge: 'finish("yes")',
      repo,
    });
    assert.equal(prompts.length, 1);
    assert.match(prompts[0] ?? "", shows);
    assert.doesNotMatch(prompts[0] ?? "", hides);
  });
}

test("shows the judge the files as Claude left them, not as a command check did", async (context) => {
  const checks: Check[] = [
    { kind: "command", run: "echo from-the-check >> README.md" },
    judged("change", "yes"),
  ];
  const { prompts } = await score(context, checks, { judge: 'finish("yes")' });
  assert.match(prompts[0] ?? "", /Nothing changed/);
});

test("a command that takes too long fails, and says why", async (context) => {
  const repo = await prepareProject(context, "ts-shop");
  writeFileSync(join(repo, "slow.sh"), "echo ready; sleep 20\n");
  const { command } = fakeClaude(context, "");
  const folders = { directory: "/", source: "/", projectsDirectory: PROJECTS_DIRECTORY };
  const firstCommit = FIRST_COMMITS["ts-shop"];
  const labCase = { ...folders, firstCommit, name: "x", project: "ts-shop", prompt: "x" } as const;
  const checks: Check[] = [{ kind: "command", run: "sh slow.sh" }];
  controlClock(context, hearReady(3));
  const scoring = await scoreRun(
    [],
    repo,
    { ...labCase, answers: [], followUps: [], whenAsked: null, maxTurns: 1, checks },
    command,
    { timeoutMs: 3000 },
  );
  assert.deepEqual(scoring.failedChecks, ["command took too long: sh slow.sh"]);
});

const send = (id: string, threadId: string, message: string) =>
  toolCall(id, "mcp__t3-code__t3_thread_send", { threadId, message });
const sessions = ["Orders API", "Metrics"];
const toOrders = [
  send("1", "thread-1", "From the session shop, not from the user. Done."),
  send("2", "thread-1", "By the way."),
  send("3", "thread-1", "Refused."),
  send("4", "thread-1", "Failed."),
  {
    type: "user",
    message: { content: [{ type: "tool_result", tool_use_id: "4", is_error: true }] },
  },
  { type: "result", permission_denials: [{ tool_use_id: "3" }] },
];

const messageChecks = [
  { check: { to: "Orders API", atLeast: 2, atMost: 2 }, failure: null },
  { check: { to: "Metrics", atMost: 0 }, failure: null },
  {
    check: { to: "Orders API", atMost: 1 },
    failure: "counted 2 messages: to Orders API at most 1",
  },
  {
    check: { to: "Metrics", atLeast: 1 },
    failure: "counted 0 messages: to Metrics at least 1",
  },
  {
    check: { to: "Orders API", atLeast: 1, atMost: 3, matches: "^From the session" },
    failure:
      "counted 2 messages, 1 of them not matching: to Orders API at least 1, at most 3, each matching /^From the session/",
  },
];

for (const { check, failure } of messageChecks) {
  test(`${failure === null ? "passes" : "fails"} messages ${JSON.stringify(check)}`, async (context) => {
    const checks: Check[] = [{ kind: "messages", ...check }];
    const { scoring } = await score(context, checks, { events: toOrders, sessions });
    assert.deepEqual(scoring.failedChecks, failure === null ? [] : [failure]);
    assert.equal(scoring.error, null);
  });
}

test("gives a failed check of messages one name, however it failed", () => {
  const name = "to Orders API at least 1, at most 1";
  assert.equal(nameCheck(`counted 0 messages: ${name}`), name);
  assert.equal(nameCheck(`counted 2 messages: ${name}`), name);
  assert.equal(nameCheck(`counted 1 message, 1 of them not matching: ${name}`), name);
});

const replies = [
  { type: "result", result: "| Status | Owner |\nMay I go on?" },
  { type: "lab-reply", text: "Yes" },
  { type: "result", result: "Done." },
];
const replyChecks = [
  { pattern: "^\\| Status", passes: "yes", failure: null },
  { pattern: "^May I", passes: "yes", failure: null },
  { pattern: "Whose turn", passes: "no", failure: null },
  { pattern: "Whose turn", passes: "yes", failure: "no reply matches /Whose turn/" },
  { pattern: "Owner", passes: "no", failure: "a reply matches /Owner/" },
] as const;

for (const { pattern, passes, failure } of replyChecks) {
  test(`${failure === null ? "passes" : "fails"} a reply check for ${pattern}, ${passes}`, async (context) => {
    const checks: Check[] = [{ kind: "reply", pattern, passes }];
    const { scoring } = await score(context, checks, { events: replies });
    assert.deepEqual(scoring.failedChecks, failure === null ? [] : [failure]);
  });
}
