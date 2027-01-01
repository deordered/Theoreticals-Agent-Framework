import assert from "node:assert/strict";
import { test } from "node:test";
import { decideResults, listMissing, type ResultRecord, type Results } from "../src/results.ts";

const RUNS = [1, 2, 3, 4, 5];

function records(arm: "plain" | "tad", changes: Partial<ResultRecord> = {}): ResultRecord[] {
  return RUNS.map((run) => ({
    run,
    isReplaced: false,
    caseName: "case-a",
    arm,
    outcome: "scored",
    score: 0.5,
    costUsd: 1,
    judgeCostUsd: 0,
    waitingAnswers: [],
    questions: [],
    skillsUsed: [],
    models: [],
    failedChecks: [],
    error: null,
    hasLastingProblem: false,
    isAtLimit: false,
    claudeCodeVersion: "2.1.358",
    pluginFingerprint: arm === "tad" ? "1" : "",
    caseFingerprint: "1",
    labFingerprint: "1",
    ...changes,
  }));
}

function results(records: ResultRecord[], changes: Partial<Results> = {}): Results {
  return {
    model: "claude-sonnet-5-6",
    judgeModel: "claude-opus-5-6",
    claudeCodeVersion: "2.1.358",
    labFingerprint: "1",
    runs: 5,
    arms: { plain: "", tad: "1" },
    cases: { "case-a": "1" },
    partial: false,
    records,
    ...changes,
  };
}

test("compares the mean of every run", () => {
  const tad = records("tad").map((record) => ({
    ...record,
    score: record.run === 1 ? 0 : 1,
  }));
  const [decision] = decideResults(results([...records("plain"), ...tad]));
  assert.equal(decision?.arm, "tad");
  assert.deepEqual(decision?.verdict, { keep: true, reason: "scores 0.30 higher", harm: [] });
});

test("counts questions, and leaves the judge's cost out", () => {
  const plain = records("plain", { questions: ["a", "b"], judgeCostUsd: 9 });
  const [decision] = decideResults(results([...plain, ...records("tad", { questions: ["a"] })]));
  assert.match(decision?.verdict.reason ?? "", /asks 50% fewer questions/);
});

test("counts a run that the arm failed as a score of 0", () => {
  const failed = records("tad", { outcome: "arm-failed", score: 0, error: "out of time" });
  const [decision] = decideResults(results([...records("plain"), ...failed]));
  assert.deepEqual(decision?.verdict.keep, false);
});

test("leaves replaced runs out of the comparison", () => {
  const replaced = records("tad", { isReplaced: true, outcome: "not-valid", score: null });
  const tad = records("tad", { score: 1 });
  const [decision] = decideResults(results([...records("plain"), ...replaced, ...tad]));
  assert.equal(decision?.verdict.reason, "scores 0.50 higher");
});

const THREE_TIMES = [
  "typically 3.00 times plain, 1.25 allowed",
  "case-a 3.00 times plain and 20 s longer",
];
const timed = [
  ...records("plain", { answerSeconds: 10 }),
  ...records("tad", { answerSeconds: 30 }),
];

test("compares the middle run of each arm for speed", () => {
  const seconds = [100, 9, 30, 8, 1000];
  const tad = records("tad").map((record, index) => ({
    ...record,
    answerSeconds: seconds[index] ?? 0,
  }));
  const [decision] = decideResults(results([...records("plain", { answerSeconds: 10 }), ...tad]));
  assert.deepEqual(decision?.slowness, THREE_TIMES);
});

test("doesn't know the speed of a file that has only the time of all work", () => {
  const older = [...records("plain", { seconds: 10 }), ...records("tad", { seconds: 10 })];
  const [decision] = decideResults(results(older));
  assert.equal(decision?.slowness, null);
});

const untimed = [
  { title: "plain Claude", index: 0 },
  { title: "the plugin", index: 5 },
];

for (const { title, index } of untimed) {
  test(`doesn't know the speed when a run of ${title} has no time, and decides the rest`, () => {
    const { answerSeconds: _, ...older } = timed[index] as ResultRecord;
    const [before] = decideResults(results(timed));
    const [decision] = decideResults(results(timed.with(index, older)));
    assert.equal(decision?.slowness, null);
    assert.deepEqual(decision?.verdict, before?.verdict);
  });
}

test("knows the speed when only a replaced run has no time", () => {
  const [replaced] = records("tad", { isReplaced: true });
  const [decision] = decideResults(results([...timed, replaced as ResultRecord]));
  assert.deepEqual(decision?.slowness, THREE_TIMES);
});

const JUDGED = "Did it warn?";
/** What each run's failed check says, or its failed checks. */
type Failures = (string | string[])[];
const failing: { title: string; tad: Failures; plain?: Failures; harm: string[] }[] = [
  {
    title: "a check that fails in 2 of 5 runs more",
    tad: ["command failed: false", "command failed: false"],
    harm: ["case-a fails a check in 2 of 5 runs, plain in 0: false"],
  },
  { title: "a check that fails in 1 of 5 runs more", tad: ["command failed: false"], harm: [] },
  {
    title: "a check that fails as often in plain",
    tad: ["command failed: false", "command failed: false"],
    plain: ["command failed: false"],
    harm: [],
  },
  {
    title: "two checks that fail once each",
    tad: ["command failed: false", "command failed: exit 1"],
    harm: [],
  },
  {
    title: "one judged check that fails in two ways",
    tad: [`the judge was unsure: ${JUDGED}`, `the judge said no, not yes: ${JUDGED}`],
    harm: [`case-a fails a check in 2 of 5 runs, plain in 0: ${JUDGED}`],
  },
  {
    title: "a command that fails once and once takes too long",
    tad: ["command failed: false", "command took too long: false"],
    harm: ["case-a fails a check in 2 of 5 runs, plain in 0: false"],
  },
  {
    title: "a check that fails twice in one run",
    tad: [["command failed: false", "command took too long: false"]],
    harm: [],
  },
  {
    title: "too many questions, not the same number each time",
    tad: ["asked 1 question, at most 0 allowed", "asked 3 questions, at most 0 allowed"],
    harm: ["case-a fails a check in 2 of 5 runs, plain in 0: at most 0 allowed"],
  },
  {
    title: "a group that fails in two ways",
    tad: [
      `none of these passed: command failed: false; the judge was unsure: ${JUDGED}`,
      `none of these passed: command failed: false; the judge said no, not yes: ${JUDGED}`,
    ],
    harm: [
      `case-a fails a check in 2 of 5 runs, plain in 0: none of these passed: false; ${JUDGED}`,
    ],
  },
];

for (const { title, tad, plain = [], harm } of failing) {
  test(`${harm.length > 0 ? "counts" : "doesn't count"} ${title} as harm`, () => {
    const fail = (all: ResultRecord[], failures: Failures) =>
      all.map((record, index) => ({ ...record, failedChecks: [failures[index] ?? []].flat() }));
    const made = [...fail(records("plain"), plain), ...fail(records("tad"), tad)];
    const [decision] = decideResults(results(made));
    assert.deepEqual(decision?.verdict.harm, harm);
  });
}

const firing = [
  { caseName: "unrelated-question", skillsUsed: ["tad:start-work"], fired: true },
  { caseName: "unrelated-question", skillsUsed: [], fired: false },
  { caseName: "case-a", skillsUsed: ["tad:start-work"], fired: false },
];

for (const { caseName, skillsUsed, fired } of firing) {
  const title = `${skillsUsed.length} skills used in ${caseName}`;
  test(`${fired ? "removes" : "doesn't remove"} a skill for ${title}`, () => {
    const plain = records("plain", { caseName, score: 0 });
    const tad = records("tad", { caseName, skillsUsed, score: 1 });
    const cases = { [caseName]: "1" };
    const [decision] = decideResults(results([...plain, ...tad], { cases }));
    assert.equal(decision?.verdict.keep, !fired);
  });
}

const both = [...records("plain"), ...records("tad")];
const refused = [
  {
    title: "a run that isn't valid, naming it",
    results: results(
      both.with(7, {
        ...(both[7] as ResultRecord),
        ...{ outcome: "not-valid", score: null, error: "the judge gave no answer: rate limit" },
      }),
    ),
    message: /case-a \(tad, run 3\): the judge gave no answer: rate limit/,
  },
  { title: "fewer than five runs", results: results(both, { runs: 4 }), message: /at least 5/ },
  { title: "a missing run", results: results(both.slice(1)), message: /case-a \(plain, run 1\)/ },
  {
    title: "a run that is in the file twice",
    results: results([...both, both[0] as ResultRecord]),
    message: /more runs than were planned/,
  },
  {
    title: "a case that was never run",
    results: results(both, { cases: { "case-a": "1", "case-b": "1" } }),
    message: /partial.*case-b/s,
  },
  ...["claudeCodeVersion", "pluginFingerprint", "caseFingerprint", "labFingerprint"].map(
    (field) => ({
      title: `a run with another ${field} than the file's`,
      results: results(both.with(7, { ...(both[7] as ResultRecord), [field]: "2" })),
      message:
        /another version of Claude Code or Codex, plugin, case or version of Lab.*case-a \(tad, run 3\)/s,
    }),
  ),
  {
    title: "only plain Claude",
    results: results(records("plain"), { arms: { plain: "" } }),
    message: /plain.*another/,
  },
  {
    title: "no plain Claude",
    results: results(records("tad"), { arms: { tad: "1" } }),
    message: /plain.*another/,
  },
];

for (const { title, results, message } of refused) {
  test(`refuses ${title}`, () => {
    assert.throws(() => decideResults(results), message);
  });
}

test("lists the runs that are missing, also when they were replaced", () => {
  const [first, ...others] = records("plain");
  const all = [{ ...(first as ResultRecord), isReplaced: true }, ...others, ...records("tad")];
  assert.deepEqual(listMissing(results(all)), [{ caseName: "case-a", arm: "plain", run: 1 }]);
});
