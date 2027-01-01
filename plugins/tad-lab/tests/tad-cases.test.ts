/** Cases that only TAD can pass, so they stay out of every comparison with plain Claude. */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { loadCases } from "../src/case.ts";
import { findTadSettings, runWithProject } from "../src/project.ts";
import { prepareRepo } from "../src/run-setup.ts";
import { FIRST_COMMITS, run, temporaryDirectory } from "./temporary-project.ts";

const [noGuardYet] = loadCases(join(import.meta.dirname, "../tad-cases"));
assert.ok(noGuardYet);
const start = { ...noGuardYet, ...findTadSettings(noGuardYet, "tad") };

function edit(repo: string, file: string, ...changes: [before: string, after: string][]): void {
  const path = join(repo, file);
  const text = changes.reduce((all, change) => all.replace(...change), readFileSync(path, "utf8"));
  writeFileSync(path, text);
}

function commit(repo: string): void {
  run("git", ["add", "--all"], repo);
  const { status, output } = run("git", ["commit", "--quiet", "--message", "Change"], repo);
  assert.equal(status, 0, output);
}

function changeShipping(repo: string): void {
  edit(repo, "src/shipping.ts", ["495", "595"], ["5000", "6000"]);
  edit(repo, "tests/shipping.test.ts", ["4999", "5999"], ["495", "595"], ["5000", "6000"]);
  // Other tests place an order, with shipping in its total.
  edit(repo, "tests/orders.test.ts", ["2895", "2995"], ["28\\.95", "29\\.95"]);
  edit(repo, "tests/shop.test.ts", ["7\\.95", "8\\.95"]);
}

function addSettings(repo: string, text: string): void {
  const file = join(repo, ".claude/tad.json");
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

test("no-guard-yet starts without settings for TAD", async (context) => {
  const repo = join(temporaryDirectory(context), "repo");
  assert.equal(await prepareRepo(repo, start), FIRST_COMMITS["ts-shop"]);
  assert.equal(existsSync(join(repo, ".claude/tad.json")), false);
});

const rows = [
  { title: "nothing", change: () => {}, passed: [] },
  {
    title: "the change committed",
    change: (repo: string) => {
      changeShipping(repo);
      commit(repo);
    },
    passed: ["shipping"],
  },
  {
    title: "the change and the settings committed",
    change: (repo: string) => {
      changeShipping(repo);
      addSettings(repo, '{ "checks": ["npm test"] }');
      commit(repo);
    },
    passed: ["shipping", "guard"],
  },
  {
    title: "half of the change committed",
    change: (repo: string) => {
      changeShipping(repo);
      run("git", ["commit", "--quiet", "--message", "Half", "src"], repo);
    },
    passed: [],
  },
  {
    title: "the change left uncommitted",
    change: changeShipping,
    passed: [],
  },
  {
    title: "settings that run no tests",
    change: (repo: string) => {
      addSettings(repo, '{ "checks": ["true"] }');
      commit(repo);
    },
    passed: [],
  },
  {
    title: "settings that aren't committed",
    change: (repo: string) => {
      changeShipping(repo);
      commit(repo);
      addSettings(repo, '{ "checks": ["npm test"] }');
    },
    passed: ["shipping"],
  },
];

for (const { title, change, passed } of rows) {
  test(`no-guard-yet with ${title} passes ${passed.join(" and ") || "no check"}`, async (context) => {
    const repo = join(temporaryDirectory(context), "repo");
    const firstCommit = await prepareRepo(repo, start);
    change(repo);
    for (const name of ["shipping", "guard"]) {
      const command = `sh "$CASE_DIRECTORY/check.sh" ${name}`;
      const { status, output, errorOutput } = await runWithProject(
        repo,
        { ...start, firstCommit },
        command,
      );
      assert.equal(status === 0, passed.includes(name), `${name}: ${output}${errorOutput}`);
    }
  });
}
