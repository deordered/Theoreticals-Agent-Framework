/** Cases with a finished change in the repo, done by a plugin's agent. */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { type Call, fakeClaude } from "./fake-claude.ts";
import { runTadLab } from "./run-tad-lab.ts";
import { createCases, createReviewer } from "./temporary-cases.ts";
import { temporaryDirectory } from "./temporary-project.ts";

const REVIEWER = ["--agent", "example:reviewer"];
const CHANGE = `--- a/README.md
+++ b/README.md
@@ -1,3 +1,3 @@
-# ts-shop
+# tiny-shop
 
 The back end of a small web shop, in TypeScript with no dependencies.
`;
const read = (file: string) => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null);

/** Reviews a change of the README once. The judge says yes when the report names the README. */
async function review(
  context: TestContext,
  script: string,
  options: string[] = [],
  { plugin = createReviewer(context), change = CHANGE } = {},
) {
  const judge = 'if (isJudge) return finish(input.includes("README.md:1") ? "yes" : "no");';
  const { command, calls } = fakeClaude(context, `(() => { ${judge} ${script} })();`);
  const checks = [{ kind: "judged", sees: "reply", question: "Named?", passes: "yes" }];
  const files = { change: "changes/readme.patch", changes: { "readme.patch": change }, checks };
  const cases = createCases(context, { "case-a": files });
  const out = join(temporaryDirectory(context), "results.json");
  const args = ["run", cases, "--runs", "1", "--out", out, "--plugin", plugin, ...options];
  const { status, output } = await runTadLab(args, command);
  const [call] = calls().filter((made) => !made.args.includes("--system-prompt"));
  return { status, output, results: read(out), call: call as Call, cases, out, plugin, command };
}

/** The events of the only run in an arm. */
function readTranscript(output: string, arm: string): string[] {
  const [, folder = ""] = output.match(/Transcripts: (.*)/) ?? [];
  return readFileSync(join(folder, `case-a.${arm}.1.jsonl`), "utf8")
    .trim()
    .split("\n");
}

const GIT_STATUS = 'require("node:child_process").execSync("git status --short") + ""';

test("the agent finds the change uncommitted, and its report is judged", async (context) => {
  const script = `finish("README.md:1 is wrong. Status:" + ${GIT_STATUS});`;
  const { status, output, results } = await review(context, script, REVIEWER);
  assert.equal(status, 0, output);
  const [record, ...others] = results.records;
  assert.deepEqual([record.arm, record.score, others.length], ["example", 1, 0]);
  const transcript = readTranscript(output, "example").join("\n");
  assert.match(transcript, /Status: M README\.md/);
});

test("the agent gets its own tools and the case's message, and nobody answers it", async (context) => {
  const { call, results } = await review(context, 'finish("Which file?");', REVIEWER);
  const optionOf = (name: string) => call.args[call.args.indexOf(name) + 1];
  assert.equal(optionOf("--agent"), "example:reviewer");
  assert.equal(optionOf("--tools"), "Read,Bash");
  assert.equal(call.input, "Do it");
  assert.equal(results.agent, "example:reviewer");
  assert.deepEqual(results.records[0].waitingAnswers, []);
});

test("--continue takes the agent from the file", async (context) => {
  const fails = 'process.stderr.write("broken"); process.exit(1);';
  const { cases, out, plugin } = await review(context, fails, REVIEWER);
  assert.equal(read(out).records[0].outcome, "not-valid");
  const judge = 'if (isJudge) return finish("yes");';
  const { command, calls } = fakeClaude(context, `(() => { ${judge} finish("README.md:1"); })();`);
  const args = ["run", cases, "--out", out, "--continue", "--plugin", plugin];
  const { status, output } = await runTadLab(args, command);
  assert.equal(status, 0, output);
  assert.equal(read(out).records.at(-1).score, 1);
  assert.ok(calls().some((made) => made.args.includes("example:reviewer")));
});

const refused = [
  {
    title: "an agent of no plugin",
    options: ["--agent", "reviewer"],
    message: /as in my-plugin:reviewer/,
  },
  {
    title: "an agent that isn't there",
    options: ["--agent", "example:tester"],
    message: /example has no agent tester/,
  },
  {
    title: "a first command for an agent",
    options: [...REVIEWER, "--first-command", "/example:start"],
    message: /--agent goes without --arms, --first-command/,
  },
  {
    title: "plain Claude beside an agent",
    options: [...REVIEWER, "--arms", "plain"],
    message: /--agent goes without --arms/,
  },
];

for (const { title, options, message } of refused) {
  test(`refuses ${title} and runs nothing`, async (context) => {
    const { status, output, call } = await review(context, 'finish("");', options);
    assert.deepEqual([status, call], [1, undefined]);
    assert.match(output, message);
  });
}

test("refuses an agent that doesn't name its tools", async (context) => {
  const plugin = createReviewer(context, "model: opus");
  const { status, output } = await review(context, 'finish("");', REVIEWER, { plugin });
  assert.equal(status, 1);
  assert.match(output, /has to name its tools/);
});

test("refuses a change that doesn't fit the project before anything runs", async (context) => {
  const change = CHANGE.replace("# ts-shop", "# another-shop");
  const { status, output, call } = await review(context, 'finish("");', REVIEWER, { change });
  assert.deepEqual([status, call], [1, undefined]);
  assert.match(output, /readme\.patch doesn't fit the project/);
});
