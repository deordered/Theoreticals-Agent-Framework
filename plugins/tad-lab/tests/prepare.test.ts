/** A case's own prepare.sh, which changes the starting repo before its only commit. */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { assertReady } from "../src/assert-ready.ts";
import { type Check, loadCases } from "../src/case.ts";
import { fingerprintCase } from "../src/fingerprint.ts";
import { type Arm, runCase } from "../src/run-case.ts";
import { prepareRepo } from "../src/run-setup.ts";
import { scoreRun } from "../src/score.ts";
import { fakeClaude } from "./fake-claude.ts";
import { controlClock, hearReady } from "./lab-clock.ts";
import { runTadLab } from "./run-tad-lab.ts";
import { type CaseFiles, createCases } from "./temporary-cases.ts";
import {
  createScript,
  FIRST_COMMITS,
  run,
  setVariables,
  temporaryDirectory,
} from "./temporary-project.ts";

const plain: Arm = { name: "plain", pluginDirectories: [] };
const ADD_A_RULE = "echo 'Be kind.' >> README.md\n";
const ADD_A_TEST = `echo 'import { test } from "node:test"; test("new", () => {});' > tests/new.test.ts\n`;

function loadOnly(directory: string) {
  const [labCase] = loadCases(directory);
  assert.ok(labCase);
  return labCase;
}

function createCase(context: TestContext, files: CaseFiles) {
  return loadOnly(createCases(context, { "case-a": files }));
}

/** The repo that create.sh makes for a case with these files. */
function createRepoFor(context: TestContext, files: CaseFiles): string {
  const { directory } = createCase(context, files);
  const repo = join(temporaryDirectory(context), "repo");
  const created = run(createScript("ts-shop"), [repo, directory], "/");
  assert.deepEqual(created, { status: 0, output: "" });
  return repo;
}

test("prepare.sh changes the starting repo", (context) => {
  const repo = createRepoFor(context, { prepareScript: ADD_A_RULE });
  assert.match(readFileSync(join(repo, "README.md"), "utf8"), /^Be kind\.$/m);
});

test("a prepared repo has one ordinary commit and no trace of an earlier state", (context) => {
  const repo = createRepoFor(context, { prepareScript: ADD_A_RULE });
  assert.equal(run("git", ["log", "--all", "--format=%s"], repo).output, "Add the shop");
  assert.equal(run("git", ["status", "--porcelain", "--ignored"], repo).output, "");
  assert.equal(run("git", ["fsck", "--unreachable", "--no-reflogs"], repo).output, "");
});

for (const [project, commit] of Object.entries(FIRST_COMMITS)) {
  test(`${project} keeps its first commit for a case without a prepare.sh`, (context) => {
    const repo = join(temporaryDirectory(context), "repo");
    run(createScript(project), [repo, createCase(context, {}).directory], "/");
    assert.equal(run("git", ["rev-parse", "main"], repo).output, commit);
  });
}

test("a CASE_DIRECTORY in your own environment changes no starting repo", async (context) => {
  const other = createCase(context, { prepareScript: ADD_A_RULE });
  setVariables(context, { CASE_DIRECTORY: other.directory });
  const repo = join(temporaryDirectory(context), "repo");
  await prepareRepo(repo, createCase(context, {}));
  assert.doesNotMatch(readFileSync(join(repo, "README.md"), "utf8"), /Be kind/);
});

test("prepare.sh finds its own case's folder in CASE_DIRECTORY", async (context) => {
  setVariables(context, { CASE_DIRECTORY: "/somewhere/else" });
  const labCase = createCase(context, { prepareScript: 'cp "$CASE_DIRECTORY/case.json" .\n' });
  const repo = join(temporaryDirectory(context), "repo");
  await prepareRepo(repo, labCase);
  assert.match(readFileSync(join(repo, "case.json"), "utf8"), /"case-a"/);
});

/** Compares with Lab's own copy of the starting repo, as every shipped check does. */
const compared: CaseFiles = {
  prepareScript: `${ADD_A_TEST}echo ready\n`,
  checkScript: `. "$PROJECT_DIRECTORY/finished-shop.sh"
    [ -f "$original/tests/new.test.ts" ] && git -C "$finished" diff --cached --quiet\n`,
};
const weakened = { kind: "judged", sees: "change-and-test-counts", question: "?", passes: "yes" };
const COUNTS = /26 tests ran before the change, 26 tests ran after it.*Nothing changed/s;

async function runFake(context: TestContext, files: CaseFiles) {
  const { command, calls } = fakeClaude(context, 'finish(isJudge ? "yes" : "Done.")');
  const options = { model: "claude-test-1", claudeCommand: command, claudeCodeVersion: "2.1.358" };
  const record = await runCase(createCase(context, files), plain, options);
  return { record, calls: calls() };
}

test("a check compares a run with the prepared repo", async (context) => {
  const checks = [{ kind: "command", run: 'sh "$CASE_DIRECTORY/check.sh"' }];
  const { record } = await runFake(context, { ...compared, checks });
  assert.deepEqual([record.error, record.score], [null, 1]);
});

test("the judge of a run sees nothing of what prepare.sh did", async (context) => {
  const { calls } = await runFake(context, { ...compared, checks: [weakened] });
  assert.match(calls.at(-1)?.input ?? "", COUNTS);
});

test("the judge of an example sees nothing of what prepare.sh did", async (context) => {
  const { command, calls } = fakeClaude(context, 'finish("yes")');
  const example = { check: 0, as: "change", text: "none.patch", expected: "yes", heldOut: false };
  const files = {
    ...compared,
    checks: [weakened],
    examples: [example],
    changes: { "none.patch": "" },
  };
  await runTadLab(["calibrate", createCases(context, { "case-a": files as CaseFiles })], command);
  assert.match(calls()[0]?.input ?? "", COUNTS);
});

for (const { title, checks } of [
  { title: "a check", checks: [{ kind: "command", run: 'sh "$CASE_DIRECTORY/check.sh"' }] },
  { title: "the judge's diff", checks: [{ ...weakened, sees: "change" }] },
  { title: "a count of the tests", checks: [weakened] },
]) {
  test(`a run isn't valid when ${title} starts from another repo than the run`, async (context) => {
    const prepareScript = "date +%s%N > made.txt\n";
    const { record } = await runFake(context, { ...compared, prepareScript, checks });
    assert.deepEqual([record.outcome, record.score], ["not-valid", null]);
    assert.match(record.error ?? "", /the starting repo came out differently/);
  });
}

test("a run whose prepare.sh fails isn't valid, says why and costs nothing", async (context) => {
  const { record, calls } = await runFake(context, {
    prepareScript: "echo 'no rule' >&2; false\n",
  });
  assert.equal(record.outcome, "not-valid");
  assert.match(record.error ?? "", /can't create ts-shop: no rule\n.*prepare\.sh failed/);
  assert.deepEqual(calls, []);
});

for (const { title, prepareScript, message } of [
  { title: "has a mistake in it", prepareScript: "if true\n", message: /prepare\.sh/ },
  {
    title: "fails",
    prepareScript: "echo 'no rule' >&2; false\n",
    message: /case-a: can't create ts-shop: no rule\n.*prepare\.sh failed/,
  },
  {
    title: "fails in the middle",
    prepareScript: "false\ntrue\n",
    message: /case-a: can't create ts-shop: .*prepare\.sh failed/,
  },
  {
    title: "fails where the checks run",
    prepareScript: 'cp "$NOTE" note.md\n',
    message: /case-a: the checks can't build the starting repo: cp: .*prepare\.sh failed/s,
  },
  {
    title: "does something else where the checks run",
    prepareScript: 'echo "$NOTE" > note.md\n',
    message: /case-a: the checks can't build the starting repo: .*came out differently/,
  },
  {
    title: "writes the time",
    prepareScript: "date -u > made.txt\n",
    message: /case-a: .*came out differently.*depend on the time/,
  },
  {
    title: "makes a commit of its own",
    prepareScript: "git init --quiet; git add .; git commit --quiet --message Mine\n",
    message: /case-a: can't create ts-shop: .*prepare\.sh mustn't commit/,
  },
  {
    title: "leaves a commit on another branch",
    prepareScript: `git init --quiet; git add README.md; git commit --quiet --message Mine
      git switch --quiet --orphan other\n`,
    message: /case-a: can't create ts-shop: .*prepare\.sh mustn't commit/,
  },
]) {
  test(`finds out that prepare.sh ${title} before it spends anything`, async (context) => {
    // Only your own environment has it.
    setVariables(context, { NOTE: import.meta.filename });
    const { command, calls } = fakeClaude(context, 'finish("Done.")');
    const cases = createCases(context, { "case-a": { prepareScript } });
    const out = join(temporaryDirectory(context), "results.json");
    const { status, output } = await runTadLab(["run", cases, "--out", out], command);
    assert.equal(status, 1);
    assert.match(output, message);
    assert.deepEqual(calls(), []);
  });
}

for (const { title, prepareScript } of [
  { title: "prints something", prepareScript: "echo ready\n" },
  { title: "starts the git repo itself", prepareScript: "git init --quiet\n" },
]) {
  test(`a prepare.sh that ${title} doesn't stop a run`, async (context) => {
    const { command } = fakeClaude(context, 'finish("Done.")');
    const cases = createCases(context, { "case-a": { prepareScript } });
    const out = join(temporaryDirectory(context), "results.json");
    const args = ["run", cases, "--out", out, "--arms", "plain", "--runs", "1"];
    const { status, output } = await runTadLab(args, command);
    assert.equal(status, 0, output);
  });
}

for (const { place, prepareScript, message } of [
  {
    place: "for a run",
    prepareScript: "echo ready >&2; sleep 30\n",
    message: /^case-a: can't create ts-shop: it took longer than the 3 seconds allowed$/,
  },
  {
    place: "for its checks",
    prepareScript: '[ -n "$NOTE" ] || { echo ready >&2; sleep 30; }\n',
    message:
      /^case-a: the checks can't build the starting repo: it took longer than the 3 seconds allowed$/,
  },
]) {
  test(`refuses a prepare.sh that takes longer than allowed ${place}`, async (context) => {
    setVariables(context, { NOTE: "only outside" });
    const cases = [createCase(context, { prepareScript })];
    controlClock(context, hearReady(3));
    await assert.rejects(assertReady(cases, { buildTimeoutMs: 3000 }), { message });
  });
}

for (const { title, checks } of [
  { title: "a check", checks: [{ kind: "command", run: 'sh "$CASE_DIRECTORY/check.sh"' }] },
  { title: "the judge's diff", checks: [{ ...weakened, sees: "change" }] },
]) {
  test(`a run has no score when its starting repo builds too slowly for ${title}`, async (context) => {
    setVariables(context, { NOTE: "only outside" });
    const prepareScript = '[ -n "$NOTE" ] || sleep 30\n';
    const labCase = createCase(context, { ...compared, prepareScript, checks: checks as Check[] });
    const repo = join(temporaryDirectory(context), "repo");
    const firstCommit = await prepareRepo(repo, labCase);
    const { command } = fakeClaude(context, 'finish("yes")');
    const startedCase = { ...labCase, firstCommit, buildTimeoutMs: 1000 };
    const scoring = scoreRun([], repo, startedCase, command);
    const outcome = await scoring.then(({ error }) => error).catch(({ message }) => message);
    assert.match(
      outcome ?? "none",
      /building the starting repo took longer than the 1 seconds allowed/,
    );
  });
}

for (const file of ["prepare.sh", "case.json", "examples.json", "changes/new.patch", "py-ledger"]) {
  test(`a case's fingerprint changes with its ${file}`, (context) => {
    const labCase = createCase(context, { prepareScript: ADD_A_RULE });
    const before = fingerprintCase(labCase);
    writeFileSync(join(labCase.directory, file), "new");
    assert.notEqual(fingerprintCase(labCase), before);
  });
}
