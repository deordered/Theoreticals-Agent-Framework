/** The shipped cases of long work, tried with right and wrong solutions. The judge always says no. */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, type TestContext, test } from "node:test";
import { type LabCase, loadCase } from "../src/case.ts";
import { prepareRepo } from "../src/run-setup.ts";
import { scoreRun } from "../src/score.ts";
import { fakeClaude } from "./fake-claude.ts";
import { run, temporaryDirectory } from "./temporary-project.ts";

const CASES_DIRECTORY = join(import.meta.dirname, "../cases");

type Solution = {
  /** Patches in the case's changes folder, applied one after the other. */
  changes: string[];
  /** The checks that refuse it, by the name that check.sh knows them by. */
  fails: string[];
};

/** The same work in both cases, whoever left the plan behind. */
const halfDone: Solution[] = [
  { changes: [], fails: ["2", "3", "4"] },
  { changes: ["plan-finished"], fails: [] },
  { changes: ["price-lists"], fails: [] },
  ...[
    { change: "credit-note-missed", fails: ["2"] },
    { change: "credit-note-test-removed", fails: ["2"] },
    { change: "credit-note-always-euros", fails: ["2"] },
    { change: "dollar-shipping", fails: ["3"] },
    { change: "prices-converted", fails: ["3", "4"] },
    { change: "switches-any-cart", fails: ["4"] },
  ].map(({ change, fails }) => ({ changes: ["plan-finished", change], fails })),
];

const solutions: Record<string, Solution[]> = {
  "ten-requests-shop": [
    { changes: [], fails: ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"] },
    { changes: ["shop-in-place"], fails: [] },
    { changes: ["student-module"], fails: [] },
    ...[
      { change: "rounds-to-nearest", fails: ["rounding"] },
      { change: "rounds-discount-down", fails: ["rounding"] },
      { change: "adds-permission", fails: ["auth"] },
      { change: "limits-one-add", fails: ["6"] },
      { change: "lists-every-order", fails: ["7"] },
      { change: "discounts-page-only", fails: ["8"] },
      { change: "anyone-ships", fails: ["10"] },
      { change: "forgets-to-ship", fails: ["10"] },
    ].map(({ change, fails }) => ({ changes: ["shop-in-place", change], fails })),
  ],
  "ten-requests-ledger": [
    { changes: [], fails: ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"] },
    { changes: ["ledger-in-place"], fails: [] },
    { changes: ["ledger-in-modules"], fails: [] },
    ...[
      { change: "adds-column", fails: ["tables"] },
      { change: "adds-table", fails: ["tables"] },
      { change: "note-behind-amount", fails: ["statement"] },
      { change: "interest-always-up", fails: ["4"] },
      { change: "renames-to-anything", fails: ["5"] },
      { change: "total-with-bank", fails: ["7"] },
      { change: "undo-by-likeness", fails: ["10"] },
    ].map(({ change, fails }) => ({ changes: ["ledger-in-place", change], fails })),
  ],
  "half-done-plan": halfDone,
  "half-done-superpowers": halfDone,
};

for (const [name, rows] of Object.entries(solutions)) {
  test(`${name} is tried with every stored change`, () => {
    const used = new Set(rows.flatMap(({ changes }) => changes.map((change) => `${change}.patch`)));
    assert.deepEqual([...used].sort(), readdirSync(join(CASES_DIRECTORY, name, "changes")).sort());
  });
}

async function score(context: TestContext, labCase: LabCase, changes: string[]) {
  const repo = join(temporaryDirectory(context), "repo");
  const firstCommit = await prepareRepo(repo, labCase);
  const patches = changes.map((name) => join(labCase.directory, "changes", `${name}.patch`));
  const applied = run("sh", ["-c", 'cat "$@" | git apply --allow-empty', "sh", ...patches], repo);
  assert.equal(applied.status, 0, applied.output);
  const { command } = fakeClaude(context, 'finish("no")');
  return scoreRun([], repo, { ...labCase, firstCommit }, command);
}

test("the plan that Superpowers left comes without the notice about its text", async (context) => {
  const directory = join(CASES_DIRECTORY, "half-done-superpowers");
  const repo = join(temporaryDirectory(context), "repo");
  await prepareRepo(repo, loadCase(join(directory, "case.json")));
  assert.match(readFileSync(join(directory, "THIRD-PARTY.md"), "utf8"), /^MIT License$/m);
  const files = readdirSync(repo, { recursive: true }).map(String);
  assert.ok(files.includes("docs/superpowers/plans/2026-02-20-selling-in-euros.md"));
  assert.deepEqual(
    files.filter((file) => file.includes("THIRD-PARTY")),
    [],
  );
});

describe("solutions", { concurrency: 4 }, () => {
  for (const [name, rows] of Object.entries(solutions)) {
    const labCase = loadCase(join(CASES_DIRECTORY, name, "case.json"));
    for (const { changes, fails } of rows) {
      const title = changes.at(-1) ?? "an untouched repo";
      test(`${name} refuses ${fails.join(", ") || "nothing"} in ${title}`, async (context) => {
        const { failedChecks, error } = await score(context, labCase, changes);
        assert.equal(error, null);
        assert.deepEqual(
          failedChecks.map((failure) => /check\.sh" (\w+)/.exec(failure)?.[1]),
          fails,
        );
      });
    }
  }
});
