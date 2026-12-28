import assert from "node:assert/strict";
import { readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { type TestContext, test } from "node:test";
import type { Results } from "../src/results.ts";
import { claimResults, loadResults, saveResults } from "../src/results-file.ts";
import { setVariables, temporaryDirectory } from "./temporary-project.ts";

const results: Results = {
  model: "claude-sonnet-5-6",
  judgeModel: "claude-opus-5-6",
  claudeCodeVersion: "2.1.358",
  labFingerprint: "1",
  runs: 5,
  arms: { plain: "" },
  cases: { "case-a": "1" },
  partial: true,
  records: [],
};

const newFile = (context: TestContext) => join(temporaryDirectory(context), "lab/results.json");

test("loads what it saved, and leaves no other file", (context) => {
  const file = newFile(context);
  saveResults(file, results);
  assert.deepEqual(loadResults(file), results);
  assert.deepEqual(readdirSync(dirname(file)), ["results.json"]);
});

test("replaces the file in one step, so stopping halfway can't cut it short", (context) => {
  const file = newFile(context);
  saveResults(file, results);
  const before = readFileSync(file, "utf8");
  assert.throws(() => saveResults(file, { ...results, records: [1n] as never }));
  assert.equal(readFileSync(file, "utf8"), before);
});

test("saves no path to your home folder", (context) => {
  setVariables(context, { HOME: "/home/you" });
  const file = newFile(context);
  saveResults(file, { ...results, cases: { "/home/you/clone": "1", "can't open /home/you": "2" } });
  assert.deepEqual(loadResults(file).cases, { "~/clone": "1", "can't open ~": "2" });
});

test("saves no path to a home folder that a link leads to", (context) => {
  const home = temporaryDirectory(context);
  const link = join(temporaryDirectory(context), "home");
  symlinkSync(home, link);
  setVariables(context, { HOME: link });
  const file = newFile(context);
  saveResults(file, { ...results, cases: { [`can't open ${home}/clone`]: "1" } });
  assert.deepEqual(loadResults(file).cases, { "can't open ~/clone": "1" });
});

test("keeps the results readable when the temporary folder is a relative path", (context) => {
  const file = newFile(context);
  setVariables(context, { TMPDIR: "." });
  saveResults(file, { ...results, cases: { "case.a": "1" } });
  assert.deepEqual(loadResults(file).cases, { "case.a": "1" });
});

test("saves no path to a temporary folder of your own", (context) => {
  setVariables(context, { TMPDIR: "/media/jane/temporary" });
  const file = join(temporaryDirectory(context, "/tmp"), "results.json");
  saveResults(file, { ...results, cases: { "can't open /media/jane/temporary/a": "1" } });
  assert.deepEqual(loadResults(file).cases, { "can't open /tmp/a": "1" });
});

test("saves through a link to a file that isn't there yet", async (context) => {
  const file = newFile(context);
  const link = join(temporaryDirectory(context), "link.json");
  symlinkSync(file, link);
  saveResults(await claimResults(link), results);
  assert.deepEqual(loadResults(file), results);
});

const { labFingerprint: _, ...withoutLabFingerprint } = results;

for (const text of ["{", '{"hello":"world"}', "null", JSON.stringify(withoutLabFingerprint)]) {
  test(`refuses a file that holds ${text}`, (context) => {
    const file = join(temporaryDirectory(context), "other.json");
    writeFileSync(file, text);
    assert.throws(() => loadResults(file), /other\.json.*isn't a file of Lab results/);
  });
}
