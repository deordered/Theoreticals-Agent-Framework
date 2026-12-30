import assert from "node:assert/strict";
import { chmodSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { type LabCase, loadCases } from "../src/case.ts";
import { repeatRuns, startResults } from "../src/repeat.ts";
import type { ResultRecord } from "../src/results.ts";
import { copySuite } from "../src/suite-copy.ts";
import { createCases, createPlugin } from "./temporary-cases.ts";
import { PROJECTS_DIRECTORY, temporaryDirectory } from "./temporary-project.ts";

const suite = { runs: 1, model: "claude-test-1", claudeCodeVersion: "2.1.358", without: [] };

test("a case's fingerprint covers its own project, and not the others", (context) => {
  const directory = temporaryDirectory(context);
  const folders = { directory, source: directory, projectsDirectory: PROJECTS_DIRECTORY };
  const shared = {
    ...folders,
    prompt: "Do it",
    answers: [],
    followUps: [],
    whenAsked: null,
    maxTurns: 5,
    checks: [],
  };
  const cases: LabCase[] = [
    { ...shared, name: "in-shop", project: "ts-shop" },
    { ...shared, name: "in-ledger", project: "py-ledger" },
  ];
  const prints = new Map(Object.entries(startResults({ ...suite, arms: [], cases }).cases));
  assert.notEqual(prints.get("in-shop"), prints.get("in-ledger"));
});

const programs = [
  { owner: "plugin", file: "plugins/example/0/tool", prints: "arms" },
  { owner: "case", file: "cases/0/check.sh", prints: "cases" },
  { owner: "project", file: "projects/ts-shop/count-tests.sh", prints: "cases" },
] as const;

for (const { owner, file, prints } of programs) {
  test(`a ${owner}'s fingerprint changes when one of its files becomes executable`, (context) => {
    const cases = createCases(context, { "case-a": {} });
    const plugin = createPlugin(context);
    writeFileSync(join(plugin, "tool"), "true");
    const folder = temporaryDirectory(context);
    const arms = [{ name: "example", pluginDirectories: [plugin] }];
    const copy = { ...suite, ...copySuite(folder, cases, loadCases(cases), arms) };
    const before = startResults(copy)[prints];
    chmodSync(join(folder, file), 0o755);
    assert.notDeepEqual(startResults(copy)[prints], before);
  });
}

/** Results of one run of plain Claude and one of a plugin, which has changed since. */
function repeatWithChangedPlugin(context: TestContext, outcome: "not-valid" | "arm-failed") {
  const plugin = createPlugin(context);
  const arms = [
    { name: "plain", pluginDirectories: [] },
    { name: "example", pluginDirectories: [plugin] },
  ];
  const before = startResults({ ...suite, arms, cases: [] });
  const record = { caseName: "case-a", run: 1, isReplaced: false };
  const records = [
    { ...record, arm: "plain", outcome: "scored" },
    { ...record, arm: "example", outcome },
  ] as ResultRecord[];
  writeFileSync(join(plugin, "note.md"), "changed");
  const after = repeatRuns({ ...before, records }, { ...suite, arms, cases: [] }, undefined);
  return { ...after, now: startResults({ ...suite, arms, cases: [] }) };
}

test("accepts a changed plugin whose runs have no score yet", (context) => {
  const { arms, now } = repeatWithChangedPlugin(context, "not-valid");
  assert.deepEqual(arms, now.arms);
});

test("keeps the runs of plain Claude when the plugin had to change", (context) => {
  const { records } = repeatWithChangedPlugin(context, "not-valid");
  assert.deepEqual(
    records.map(({ isReplaced }) => isReplaced),
    [false, true],
  );
});

test("refuses a changed plugin with a run that was out of time", (context) => {
  assert.throws(() => repeatWithChangedPlugin(context, "arm-failed"), /example changed after/);
});
