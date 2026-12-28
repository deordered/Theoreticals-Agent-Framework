import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { type TestContext, test } from "node:test";
import { loadCases } from "../src/case.ts";
import { copySuite } from "../src/suite-copy.ts";
import { createCases, createPlugin } from "./temporary-cases.ts";
import { temporaryDirectory } from "./temporary-project.ts";

test("copies the cases and the projects, and remembers where a case came from", (context) => {
  const cases = createCases(context, { "case-a": {} });
  const folder = temporaryDirectory(context);
  const [labCase] = copySuite(folder, cases, loadCases(cases), []).cases;
  assert.equal(labCase?.directory, join(folder, "cases/0"));
  assert.equal(labCase?.projectsDirectory, join(folder, "projects"));
  assert.equal(labCase?.source, join(cases, "case-a"));
  assert.ok(readdirSync(join(folder, "projects")).includes("ts-shop"));
});

/** What the runs of a plugin get, when its cases are in `cases`. */
function copyPlugin(context: TestContext, plugin: string, cases = "/nowhere") {
  const arm = { name: "example", pluginDirectories: [plugin] };
  const suite = copySuite(temporaryDirectory(context), cases, [], [arm]);
  return { copy: suite.arms[0]?.pluginDirectories[0] ?? "", leftOut: suite.leftOut };
}

test("copies a plugin with what its links lead to", (context) => {
  const plugin = createPlugin(context);
  const elsewhere = join(temporaryDirectory(context), "note.md");
  writeFileSync(elsewhere, "a note");
  symlinkSync(elsewhere, join(plugin, "note.md"));
  const { copy } = copyPlugin(context, plugin);
  writeFileSync(elsewhere, "changed");
  assert.equal(readFileSync(join(copy, "note.md"), "utf8"), "a note");
});

/** A plugin that keeps its cases in `skills/evals`, and has other folders with well-known names. */
function pluginWithCases(context: TestContext): string {
  const plugin = createPlugin(context);
  for (const name of ["skills/evals", "cases", "node_modules", ".git"]) {
    mkdirSync(join(plugin, name), { recursive: true });
  }
  return plugin;
}

test("leaves the cases out of a plugin, wherever they are in it", (context) => {
  const plugin = pluginWithCases(context);
  const { copy } = copyPlugin(context, plugin, join(plugin, "skills/evals"));
  assert.deepEqual(readdirSync(join(copy, "skills")), []);
});

test("leaves the cases out of a plugin that is reached through a link", (context) => {
  const plugin = pluginWithCases(context);
  const link = join(temporaryDirectory(context), "link");
  symlinkSync(plugin, link);
  const { copy } = copyPlugin(context, link, join(plugin, "skills/evals"));
  assert.deepEqual(readdirSync(join(copy, "skills")), []);
});

test("leaves out every link to the cases, and says so", (context) => {
  const cases = createCases(context, { "case-a": {} });
  const plugin = createPlugin(context);
  symlinkSync(cases, join(plugin, "cases"));
  symlinkSync(cases, join(plugin, "evals"));
  const { copy, leftOut } = copyPlugin(context, plugin, cases);
  assert.deepEqual(readdirSync(copy), [".claude-plugin"]);
  assert.deepEqual(leftOut, [{ plugin: "example", names: ["cases", "evals"] }]);
});

test("leaves out the cases that a link leads past", (context) => {
  const cases = createCases(context, { "case-a": {} });
  const plugin = createPlugin(context);
  symlinkSync(dirname(cases), join(plugin, "shared"));
  const { leftOut } = copyPlugin(context, plugin, cases);
  assert.deepEqual(leftOut, [{ plugin: "example", names: [join("shared", basename(cases))] }]);
});

test("leaves out git's own folder when it's a link, and says so", (context) => {
  const plugin = createPlugin(context);
  symlinkSync(temporaryDirectory(context), join(plugin, ".git"));
  const { copy, leftOut } = copyPlugin(context, plugin);
  assert.deepEqual(readdirSync(copy), [".claude-plugin"]);
  assert.deepEqual(leftOut, [{ plugin: "example", names: [".git"] }]);
});

test("copies a plugin that is the folder of the cases itself", (context) => {
  const plugin = createPlugin(context);
  const { copy } = copyPlugin(context, plugin, plugin);
  assert.deepEqual(readdirSync(copy), [".claude-plugin"]);
});

test("copies the rest of a plugin, apart from git's own folder", (context) => {
  const plugin = pluginWithCases(context);
  const { copy } = copyPlugin(context, plugin, join(plugin, "skills/evals"));
  const expected = [".claude-plugin", "cases", "node_modules", "skills"];
  assert.deepEqual(readdirSync(copy).sort(), expected);
});

test("says what it left out of a plugin", (context) => {
  const plugin = pluginWithCases(context);
  const { leftOut } = copyPlugin(context, plugin, join(plugin, "skills/evals"));
  assert.deepEqual(leftOut, [{ plugin: "example", names: [".git", "skills/evals"] }]);
});

test("says nothing about a plugin that is copied whole", (context) => {
  assert.deepEqual(copyPlugin(context, createPlugin(context)).leftOut, []);
});

const badLinks = [
  { title: "in a circle", target: "." },
  { title: "to itself", target: "link" },
  { title: "nowhere", target: "missing" },
];

for (const { title, target } of badLinks) {
  test(`refuses a plugin with a link that leads ${title}`, (context) => {
    const plugin = createPlugin(context);
    symlinkSync(target, join(plugin, "link"));
    assert.throws(() => copyPlugin(context, plugin), /can't copy example: .*link.* leads/);
  });
}
