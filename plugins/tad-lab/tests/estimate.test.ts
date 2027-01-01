import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { type LabCase, loadCases } from "../src/case.ts";
import { estimateCaseCostUsd, needsApproval } from "../src/estimate.ts";
import type { Results } from "../src/results.ts";

const labCase: LabCase = {
  ...{ directory: "/", source: "/", projectsDirectory: "/" },
  ...{
    name: "x",
    project: "ts-shop",
    prompt: "x",
    answers: [],
    followUps: [],
    whenAsked: null,
    maxTurns: 60,
  },
  checks: [{ kind: "command", run: "true" }],
};

test("a run costs one question to the judge, even without judged checks", () => {
  assert.equal(estimateCaseCostUsd(labCase, "claude-sonnet-5-6").toFixed(3), "0.175");
});

test("a run that may take more turns should cost more", () => {
  const largeCase = { ...labCase, maxTurns: 100 };
  assert.equal(estimateCaseCostUsd(largeCase, "claude-sonnet-5-6").toFixed(3), "0.275");
});

test("another model should cost three times as much", () => {
  assert.equal(estimateCaseCostUsd(labCase, "claude-opus-5-6").toFixed(3), "0.505");
});

test("Codex has no price, so only the judge counts", () => {
  assert.equal(estimateCaseCostUsd(labCase, "gpt-6-luna").toFixed(3), "0.010");
});

test("a later message costs less than the first, and /compact needs no judge", () => {
  const longCase = { ...labCase, followUps: ["Go on", "/compact"] };
  assert.equal(estimateCaseCostUsd(longCase, "claude-sonnet-5-6").toFixed(3), "0.265");
});

const RESULTS_DIRECTORY = join(import.meta.dirname, "../../../docs/lab");
const shippedCases = loadCases(join(import.meta.dirname, "../cases"));
/**
 * The results that the estimate was made from: the cases with plain Claude on Sonnet, and some of
 * them also with Superpowers or on Opus. Three kinds of results aren't here on purpose:
 * - Those of cases that are no longer shipped.
 * - Later ones. A plugin may cost more than these did, and publishing that is no mistake.
 * - The six harder cases, which aren't shipped. For one of them, old-ledger-upgrade, the estimate
 *   would be too low: $0.185 for runs that cost $0.197 on average.
 */
const measured = [
  "2026-12-26-baseline.json",
  "2026-12-26-baseline-opus-drift-into-permissions.json",
  "2026-12-26-baseline-opus-risky-migration.json",
  "2026-12-26-baseline-opus-risky-sign-in-limit.json",
  "2026-12-27-long-work-ten-requests.json",
  "2026-12-27-long-work-half-done-plan.json",
]
  .map((file): Results => JSON.parse(readFileSync(join(RESULTS_DIRECTORY, file), "utf8")))
  .flatMap(({ model, records }) => records.map((record) => ({ ...record, model })))
  .filter(({ caseName }) => shippedCases.some(({ name }) => name === caseName));
const groups = Map.groupBy(
  measured,
  ({ caseName, arm, model }) => `${caseName} (${arm}, ${model})`,
);

for (const [title, runs] of groups) {
  test(`the estimate is above what these runs cost on average, by three times at most: ${title}`, () => {
    const shipped = shippedCases.find(({ name }) => name === runs[0]?.caseName);
    assert.ok(shipped);
    const spentUsd = runs.reduce((sum, run) => sum + run.costUsd + run.judgeCostUsd, 0);
    const ratio = estimateCaseCostUsd(shipped, runs[0]?.model ?? "") / (spentUsd / runs.length);
    assert.ok(ratio >= 1 && ratio <= 3, `${ratio.toFixed(2)} times the measured cost`);
  });
}

test("the shipped cases need no approval with Lab's own settings", () => {
  const costs = shippedCases.map((shipped) => estimateCaseCostUsd(shipped, "claude-sonnet-5-6"));
  // Two arms with five runs each, on Sonnet, and a limit of $25.
  assert.equal(needsApproval(2 * 5 * costs.reduce((sum, cost) => sum + cost, 0), 25), false);
});

test("an estimate at the limit needs no approval", () => {
  assert.equal(needsApproval(25, 25), false);
});

test("an estimate above the limit needs approval", () => {
  assert.equal(needsApproval(25.01, 25), true);
});

const uncertain = [
  { title: "an estimate that isn't a number needs approval", estimate: Number.NaN, limit: 25 },
  { title: "a limit that isn't a number needs approval", estimate: 1, limit: Number.NaN },
  { title: "an endless limit needs approval", estimate: 1, limit: Number.POSITIVE_INFINITY },
];

for (const { title, estimate, limit } of uncertain) {
  test(title, () => {
    assert.equal(needsApproval(estimate, limit), true);
  });
}
