import assert from "node:assert/strict";
import { test } from "node:test";
import { type CaseScore, decideVerdict } from "../src/verdict.ts";

function caseScore(score: number, costUsd = 1, questions = 0, name = "only-case"): CaseScore {
  return { name, score, costUsd, questions, runs: 5, failures: new Map() };
}

type Row = {
  title: string;
  plain: CaseScore[];
  skill: CaseScore[];
  firedOnUnrelated?: boolean;
  keep: boolean;
  reason: RegExp;
};

const rows: Row[] = [
  {
    title: "keeps a skill that scores 0.15 higher",
    plain: [caseScore(0.5)],
    skill: [caseScore(0.65)],
    keep: true,
    reason: /scores 0\.15 higher/,
  },
  {
    title: "keeps a 0.15 gain that floating point stores as slightly less",
    plain: [caseScore(0.8)],
    skill: [caseScore(0.95)],
    keep: true,
    reason: /scores 0\.15 higher/,
  },
  {
    title: "removes a skill that scores 0.14 higher at the same cost",
    plain: [caseScore(0.5)],
    skill: [caseScore(0.64)],
    keep: false,
    reason: /0\.14/,
  },
  {
    title: "keeps a skill that nearly matches and costs 20% less",
    plain: [caseScore(0.8, 1)],
    skill: [caseScore(0.78, 0.8)],
    keep: true,
    reason: /costs 20% less/,
  },
  {
    title: "keeps a cheaper skill that scores exactly 0.05 lower",
    plain: [caseScore(0.8, 1)],
    skill: [caseScore(0.75, 0.5)],
    keep: true,
    reason: /costs 50% less/,
  },
  {
    title: "removes a cheaper skill that scores more than 0.05 lower",
    plain: [caseScore(0.8, 1)],
    skill: [caseScore(0.74, 0.5)],
    keep: false,
    reason: /0\.06/,
  },
  {
    title: "removes a matching skill that costs only 19% less",
    plain: [caseScore(0.8, 1)],
    skill: [caseScore(0.8, 0.81)],
    keep: false,
    reason: /20%/,
  },
  {
    title: "keeps a matching skill that asks 20% fewer questions",
    plain: [caseScore(0.8, 1, 5)],
    skill: [caseScore(0.8, 1, 4)],
    keep: true,
    reason: /asks 20% fewer questions/,
  },
  {
    title: "removes a skill that makes one case clearly worse",
    plain: [caseScore(0.2, 1, 0, "case-a"), caseScore(0.9, 1, 0, "case-b")],
    skill: [caseScore(0.9, 1, 0, "case-a"), caseScore(0.7, 1, 0, "case-b")],
    keep: false,
    reason: /case-b/,
  },
  {
    title: "names the worse case when the average matches and nothing is saved",
    plain: [caseScore(0.5, 1, 0, "case-a"), caseScore(0.9, 1, 0, "case-b")],
    skill: [caseScore(0.7, 1, 0, "case-a"), caseScore(0.7, 1, 0, "case-b")],
    keep: false,
    reason: /case-b/,
  },
  {
    title: "allows a case to drop by exactly 0.1, whatever order the cases are in",
    plain: [caseScore(0.2, 1, 0, "case-a"), caseScore(0.8, 1, 0, "case-b")],
    skill: [caseScore(0.7, 1, 0, "case-b"), caseScore(0.9, 1, 0, "case-a")],
    keep: true,
    reason: /scores 0\.30 higher/,
  },
  {
    title: "removes a cheaper skill that makes one case clearly worse",
    plain: [caseScore(0.5, 1, 0, "case-a"), caseScore(0.9, 1, 0, "case-b")],
    skill: [caseScore(0.9, 0.5, 0, "case-a"), caseScore(0.5, 0.5, 0, "case-b")],
    keep: false,
    reason: /case-b/,
  },
  {
    title: "removes a skill with fewer questions that makes one case clearly worse",
    plain: [caseScore(0.5, 1, 5, "case-a"), caseScore(0.9, 1, 5, "case-b")],
    skill: [caseScore(0.9, 1, 1, "case-a"), caseScore(0.5, 1, 1, "case-b")],
    keep: false,
    reason: /case-b/,
  },
  {
    title: "keeps a skill that scores 0.10 higher and costs 30% less",
    plain: [caseScore(0.5, 1)],
    skill: [caseScore(0.6, 0.7)],
    keep: true,
    reason: /costs 30% less/,
  },
  {
    title: "keeps a skill that scores 0.10 higher and asks 40% fewer questions",
    plain: [caseScore(0.5, 1, 5)],
    skill: [caseScore(0.6, 1, 3)],
    keep: true,
    reason: /asks 40% fewer questions/,
  },
  {
    title: "keeps a skill that scores exactly 0.05 lower and asks 20% fewer questions",
    plain: [caseScore(0.8, 1, 5)],
    skill: [caseScore(0.75, 1, 4)],
    keep: true,
    reason: /asks 20% fewer questions/,
  },
  {
    title: "removes a better skill that fired on an unrelated request",
    plain: [caseScore(0.5)],
    skill: [caseScore(1)],
    firedOnUnrelated: true,
    keep: false,
    reason: /unrelated/,
  },
  {
    title: "removes a skill that changes nothing when plain Claude asks no questions",
    plain: [caseScore(0.8, 1, 0)],
    skill: [caseScore(0.8, 1, 0)],
    keep: false,
    reason: /20%/,
  },
];

for (const row of rows) {
  test(row.title, () => {
    const verdict = decideVerdict(row.plain, row.skill, row.firedOnUnrelated ?? false);
    assert.equal(verdict.keep, row.keep);
    assert.match(verdict.reason, row.reason);
  });
}

test("names the cases that only one side has", () => {
  const plain = [caseScore(0.5, 1, 0, "shared"), caseScore(0.5, 1, 0, "plain-only")];
  const skill = [caseScore(0.5, 1, 0, "shared"), caseScore(0.5, 1, 0, "skill-only")];
  assert.throws(() => decideVerdict(plain, skill, false), /plain-only, skill-only/);
});

test("refuses to judge a skill without any cases", () => {
  assert.throws(() => decideVerdict([], [], false), /no cases/);
});

test("shows three decimals for a worse case, so the drop doesn't read as the 0.1 allowed", () => {
  const verdict = decideVerdict([caseScore(0.9)], [caseScore(0.796)], false);
  assert.match(verdict.reason, /only-case \(0\.900 to 0\.796\)/);
});

const repeated = [caseScore(0.5, 1, 0, "case-a"), caseScore(0.9, 1, 0, "case-a")];
const single = [caseScore(0.5, 1, 0, "case-a")];

test("refuses a case name used twice for plain Claude", () => {
  assert.throws(() => decideVerdict(repeated, single, false), /more than once: case-a/);
});

test("refuses a case name used twice for the skill", () => {
  assert.throws(() => decideVerdict(single, repeated, false), /more than once: case-a/);
});

const unusable = [
  { field: "score", score: caseScore(Number.NaN) },
  { field: "costUsd", score: caseScore(0.5, Number.POSITIVE_INFINITY) },
  { field: "questions", score: caseScore(0.5, 1, Number.NaN) },
];

for (const { field, score } of unusable) {
  test(`refuses a ${field} that isn't a finite number`, () => {
    assert.throws(
      () => decideVerdict([caseScore(0.5)], [score], false),
      new RegExp(`only-case.*${field}`),
    );
  });
}

test("refuses a number that isn't finite in plain Claude's scores too", () => {
  assert.throws(() => decideVerdict([caseScore(Number.NaN)], [caseScore(0.5)], false), /only-case/);
});

const harms = [
  { title: "a case that is 0.1 lower", plain: [1, 1], skill: [0.9, 1], harm: [] },
  {
    title: "a case that is more than 0.1 lower",
    plain: [1, 1, 1],
    skill: [0.89, 1, 1],
    harm: ["scores lower on case-0 (1.000 to 0.890)"],
  },
  { title: "an average that is 0.05 lower", plain: [1, 1], skill: [0.95, 0.95], harm: [] },
  {
    title: "an average that is more than 0.05 lower",
    plain: [1, 1],
    skill: [0.94, 0.94],
    harm: ["scores 0.060 lower on average"],
  },
  { title: "a higher score at a higher cost", plain: [0.5], skill: [0.6], harm: [] },
];

for (const { title, plain, skill, harm } of harms) {
  test(`${harm.length > 0 ? "calls" : "doesn't call"} ${title} harm`, () => {
    const score = (scores: number[]) =>
      scores.map((value, index) => caseScore(value, 1, 0, `case-${index}`));
    assert.deepEqual(decideVerdict(score(plain), score(skill), false).harm, harm);
  });
}
