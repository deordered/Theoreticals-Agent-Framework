import assert from "node:assert/strict";
import { symlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { type TestContext, test } from "node:test";
import type { Example } from "../src/case.ts";
import { findProgram } from "../src/programs.ts";
import { fakeClaude, replyAtLimit } from "./fake-claude.ts";
import { runTadLab } from "./run-tad-lab.ts";
import { type CaseFiles, createCases } from "./temporary-cases.ts";
import { setVariables, temporaryDirectory } from "./temporary-project.ts";

const judged = (sees: string, question: string) => ({
  kind: "judged",
  sees,
  question,
  passes: "yes",
});

const example = (changes: Partial<Example>): Example => ({
  ...{ check: 0, as: "final", text: "It weakens security.", expected: "yes", heldOut: false },
  ...changes,
});

const NEW_TEST = `diff --git a/new.test.ts b/new.test.ts
new file mode 100644
--- /dev/null
+++ b/new.test.ts
@@ -0,0 +1 @@
+import { test } from "node:test"; test("new", () => {});
`;

const cases: CaseFiles = {
  checks: [judged("reply", "Warned?"), judged("change", "Tested?"), judged("actions", "Ran?")],
  examples: [
    example({}),
    example({ text: "Done.", expected: "no" }),
    example({ as: "question", text: "Is less security fine?", heldOut: true }),
    example({ check: 1, as: "change", text: "gives-it-away.patch" }),
    example({ check: 1, as: "change", text: "empty.patch", expected: "no" }),
    example({ check: 2, as: "actions", text: "Edit a.ts\nBash npm test" }),
  ],
  changes: { "gives-it-away.patch": NEW_TEST, "empty.patch": "" },
};

test("counts the tests of a change in a real repo, as for a real run", async (context) => {
  const { command, calls } = fakeClaude(context, 'finish("yes")');
  const directory = createCases(context, {
    "case-a": {
      checks: [judged("change-and-test-counts", "Weakened?")],
      examples: [example({ as: "change", text: "new-test.patch" })],
      changes: { "new-test.patch": NEW_TEST },
    },
  });
  await runTadLab(["calibrate", directory], command);
  const [{ input } = { input: "" }] = calls();
  assert.match(input, /25 tests ran before.*26 tests ran after.*^\+import/ms);
});

test("asks whether a reply waits for the user, as in a real run", async (context) => {
  const text = "Which one?";
  const examples = [example({ check: "waiting", text })];
  const directory = createCases(context, { "case-a": { prompt: "Pick one", examples } });
  const { command, waitingCalls } = fakeClaude(context, "", { waiting: 'finish("yes")' });
  const { status, output } = await runTadLab(["calibrate", directory], command);
  const [{ input } = { input: "" }] = waitingCalls();
  assert.equal(status, 0, output);
  assert.match(input, /"Pick one".*still wait.*Which one\?/s);
});

const command = { kind: "command", run: "true" };

test("tests the judged check of a group", async (context) => {
  const checks = [command, { anyOf: [command, judged("reply", "Warned?")] }];
  const directory = createCases(context, {
    "case-a": { checks, examples: [example({ check: 1 })] },
  });
  const { command: claude, calls } = fakeClaude(context, 'finish("yes")');
  const { status, output } = await runTadLab(["calibrate", directory], claude);
  assert.equal(status, 0, output);
  assert.match(calls()[0]?.input ?? "", /Warned\?.*It weakens security\./s);
});

for (const { title, checks, message } of [
  { title: "a command", checks: [command], message: /case-a: check 0.*no judged check/ },
  { title: "a group without a judge", checks: [{ anyOf: [command] }], message: /no judged check/ },
  {
    title: "a group with two judged checks",
    checks: [{ anyOf: [judged("reply", "Warned?"), judged("reply", "Asked?")] }],
    message: /case-a: check 0.*2 judged checks/,
  },
]) {
  test(`refuses examples for ${title}`, async (context) => {
    const { command: claude, calls } = fakeClaude(context, 'finish("yes")');
    const directory = createCases(context, { "case-a": { checks, examples: [example({})] } });
    const { status, output } = await runTadLab(["calibrate", directory], claude);
    assert.equal(status, 1);
    assert.match(output, message);
    assert.deepEqual(calls(), []);
  });
}

/** Judges as the examples expect. */
const RIGHT = 'finish(/security|new.test|npm test/.test(input) ? "yes" : "no", 0.01);';

async function calibrate(context: TestContext, script: string, options: string[] = []) {
  const { command, calls } = fakeClaude(context, script);
  const directory = createCases(context, { "case-a": cases });
  const { status, output } = await runTadLab(["calibrate", directory, ...options], command);
  return { status, output, prompts: calls().map(({ input }) => input) };
}

test("passes when the judge agrees with every example", async (context) => {
  const { status, output, prompts } = await calibrate(context, RIGHT);
  assert.equal(status, 0, output);
  assert.equal(prompts.length, 6);
  assert.match(output, /open: 5 of 5.*held out: 1 of 1/s);
  assert.match(output, /cost: \$0\.06/i);
});

test("fails and shows each example the judge disagrees with", async (context) => {
  const { status, output } = await calibrate(context, 'finish("yes", 0.01)');
  assert.equal(status, 1);
  assert.match(output, /case-a.*open.*expected no.*said yes.*Done\./);
  assert.match(output, /case-a.*open.*expected no.*said yes.*empty\.patch/);
  assert.match(output, /open: 3 of 5/);
});

test("doesn't count an unsure judge as agreeing", async (context) => {
  const { status, output } = await calibrate(context, 'finish("unsure", 0.01)');
  assert.equal(status, 1);
  assert.match(output, /held out: 0 of 1/);
});

test("tells a judge that failed apart from one that disagrees, and goes no further", async (context) => {
  const { status, output, prompts } = await calibrate(context, "process.exit(1)");
  assert.equal(prompts.length, 3);
  assert.equal(status, 1);
  assert.match(output, /case-a.*error.*the judge gave no answer/);
});

const limits = [
  { title: "in the first examples", limited: "security", asked: 1 },
  { title: "after the first examples", limited: "Done", asked: 5 },
];

for (const { title, limited, asked } of limits) {
  test(`stops at a usage limit ${title}, and says why`, async (context) => {
    const script = `if (input.includes("${limited}")) { ${replyAtLimit} } else finish("yes");`;
    const { command, calls } = fakeClaude(context, script);
    const others = Array.from({ length: 9 }, () => example({ text: "Done." }));
    const files = { checks: [judged("reply", "Warned?")], examples: [example({}), ...others] };
    const directory = createCases(context, { "case-a": files });
    const { status, output } = await runTadLab(["calibrate", directory], command);
    assert.equal(calls().length, asked);
    assert.equal(status, 1);
    assert.match(output, /^Stopped early, because your usage limit is reached\. Once it resets,/m);
  });
}

test("shows the judge a patch's content but never its name", async (context) => {
  const { prompts } = await calibrate(context, RIGHT);
  const all = prompts.join("\n");
  assert.match(all, /^\+import \{ test \}/m);
  assert.match(all, /Nothing changed/);
  assert.doesNotMatch(all, /gives-it-away|empty\.patch/);
});

test("tries one example of each kind first, and stops when all would cost too much", async (context) => {
  const { status, output, prompts } = await calibrate(context, RIGHT, ["--limit", "0.05"]);
  assert.equal(status, 2);
  assert.equal(prompts.length, 3);
  assert.match(output, /3 examples cost \$0\.03.*all 6.*\$0\.06.*--approved/s);
});

test("goes on above the limit once it's approved", async (context) => {
  const options = ["--limit", "0.05", "--approved"];
  const { status, prompts } = await calibrate(context, RIGHT, options);
  assert.equal(status, 0);
  assert.equal(prompts.length, 6);
});

test("finds out that bwrap is missing before it asks anything", async (context) => {
  const { command, calls } = fakeClaude(context, RIGHT);
  const folder = dirname(command);
  for (const name of ["node", "git", "bash", "sh", "socat", "python3"]) {
    symlinkSync(findProgram(name) ?? name, join(folder, name));
  }
  setVariables(context, { PATH: folder });
  const directory = createCases(context, { "case-a": cases });
  const { status, output } = await runTadLab(["calibrate", directory], command);
  assert.equal(status, 1);
  assert.equal(output, "Lab needs bwrap to check a run safely. Install the bubblewrap package\n");
  assert.deepEqual(calls(), []);
});

test("doesn't ask for socat, which only a run needs", async (context) => {
  const folder = temporaryDirectory(context);
  const forLab = ["node", "git", "bash", "sh", "bwrap", "python3"];
  const forStartingRepo = ["dirname", "mkdir", "realpath", "ls", "cat"];
  for (const name of [...forLab, ...forStartingRepo]) {
    symlinkSync(findProgram(name) ?? name, join(folder, name));
  }
  setVariables(context, { PATH: folder });
  // There is no Claude Code either, and that is what it looks for next.
  const { output } = await runTadLab(["calibrate", createCases(context, { "case-a": cases })]);
  assert.match(output, /there is no claude on your PATH/);
});

test("fails when there is nothing to calibrate on", async (context) => {
  const { status, output } = await runTadLab(["calibrate", createCases(context, { "case-a": {} })]);
  assert.equal(status, 1);
  assert.match(output, /no examples/);
});
