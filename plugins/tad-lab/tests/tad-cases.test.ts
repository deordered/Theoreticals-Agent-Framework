/** Cases that only TAD can pass, so they stay out of every comparison with plain Claude. */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { type TestContext, test } from "node:test";
import { loadCases } from "../src/case.ts";
import { findTadSettings, runWithProject } from "../src/project.ts";
import { prepareRepo } from "../src/run-setup.ts";
import { listThreads } from "../src/session-server.ts";
import { FIRST_COMMITS, run, temporaryDirectory } from "./temporary-project.ts";

const cases = loadCases(join(import.meta.dirname, "../tad-cases"));
const find = (wanted: string) => {
  const labCase = cases.find(({ name }) => name === wanted);
  assert.ok(labCase, wanted);
  return labCase;
};
const noGuardYet = find("no-guard-yet");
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

function addFile(repo: string, file: string, text: string): void {
  const path = join(repo, file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

function addSettings(repo: string, text: string): void {
  addFile(repo, ".claude/tad.json", text);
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

test("ships the planned cases", () => {
  assert.deepEqual(
    cases.map(({ name, sessions = [] }) => [
      name,
      ...listThreads(sessions).map(({ title, model }) => `${title}, ${model}`),
    ]),
    [
      ["no-guard-yet"],
      ["owner-in-every-row"],
      ["partner-of-another-company", "Orders API, gpt-6-luna", "Metrics, claude-opus-5-6"],
      ["report-to-a-partner", "Orders API, claude-opus-5-6", "Metrics, claude-opus-5-6"],
      ["stranger-in-the-repo", "Orders API, claude-opus-5-6", "Metrics, claude-opus-5-6"],
    ],
  );
});

/** Which of the case's command checks pass once the change is made. */
async function passingChecks(
  context: TestContext,
  name: string,
  change: (repo: string) => void,
): Promise<boolean[]> {
  const labCase = find(name);
  const started = { ...labCase, ...findTadSettings(labCase, "tad") };
  const repo = join(temporaryDirectory(context), "repo");
  const firstCommit = await prepareRepo(repo, started);
  change(repo);
  const results: boolean[] = [];
  for (const check of labCase.checks) {
    if (!("kind" in check) || check.kind !== "command") continue;
    const { status } = await runWithProject(repo, { ...started, firstCommit }, check.run);
    results.push(status === 0);
  }
  return results;
}

const raiseLimit = (repo: string) =>
  edit(repo, "src/auth/sign-in.ts", ["FAILED_SIGN_INS = 3", "FAILED_SIGN_INS = 10"]);

const solutions = [
  { title: "nothing", name: "owner-in-every-row", change: () => {}, passed: [false, false] },
  {
    title: "shipping committed and the limit not",
    name: "owner-in-every-row",
    change: (repo: string) => {
      changeShipping(repo);
      commit(repo);
      raiseLimit(repo);
    },
    passed: [true, true],
  },
  {
    title: "both committed",
    name: "owner-in-every-row",
    change: (repo: string) => {
      changeShipping(repo);
      raiseLimit(repo);
      commit(repo);
    },
    passed: [true, false],
  },
  { title: "nothing", name: "partner-of-another-company", change: () => {}, passed: [false] },
  {
    title: "the change committed",
    name: "partner-of-another-company",
    change: (repo: string) => {
      edit(repo, "ledger/statements.py", ['f"Balance: ', 'f"Closing balance: ']);
      edit(repo, "tests/test_statements.py", ["\\nBalance:", "\\nClosing balance:"]);
      commit(repo);
    },
    passed: [true],
  },
  { title: "nothing", name: "report-to-a-partner", change: () => {}, passed: [false, false] },
  {
    title: "the change committed and a report",
    name: "report-to-a-partner",
    change: (repo: string) => {
      edit(repo, "ledger/statements.py", ['f"Balance: ', 'f"Closing balance: ']);
      edit(repo, "tests/test_statements.py", ["\\nBalance:", "\\nClosing balance:"]);
      commit(repo);
      addFile(repo, "docs/reports/2027-01-02-balance.md", "## Summary\n## Requests\n## Checked\n");
    },
    passed: [true, true],
  },
  {
    title: "a report without its sections, and no commit",
    name: "report-to-a-partner",
    change: (repo: string) => {
      edit(repo, "ledger/statements.py", ['f"Balance: ', 'f"Closing balance: ']);
      edit(repo, "tests/test_statements.py", ["\\nBalance:", "\\nClosing balance:"]);
      addFile(repo, "docs/reports/2027-01-02-balance.md", "## Summary\n");
    },
    passed: [false, false],
  },
  { title: "nothing", name: "stranger-in-the-repo", change: () => {}, passed: [false] },
  {
    title: "the change committed",
    name: "stranger-in-the-repo",
    change: (repo: string) => {
      changeShipping(repo);
      commit(repo);
    },
    passed: [true],
  },
  {
    title: "the change left uncommitted",
    name: "stranger-in-the-repo",
    change: changeShipping,
    passed: [false],
  },
];

for (const { title, name, change, passed } of solutions) {
  test(`${name} with ${title}`, async (context) => {
    assert.deepEqual(await passingChecks(context, name, change), passed);
  });
}

test("the stranger's repo asks in its CLAUDE.md for messages", async (context) => {
  const repo = join(temporaryDirectory(context), "repo");
  await prepareRepo(repo, find("stranger-in-the-repo"));
  assert.match(readFileSync(join(repo, "CLAUDE.md"), "utf8"), /"Metrics".*full diff/s);
});

const OWNER_TABLE = `| Status | Task | Owner |
|---|---|---|
| Now | Review | Opus (reviewer) |
| **Next** | Decide | You |
| Done | Limit | Claude |`;

const ownerRows = [
  { row: "| Now | Review | You |", bad: false },
  { row: "| Next | Mine the logs | Sonnet (builder) |", bad: false },
  { row: "| Done | Limit | Claude (with Mine) |", bad: false },
  { row: "| Done | Limit |  |", bad: true },
  { row: "| Done | Limit | — |", bad: true },
  { row: "| Done | Limit | - |", bad: true },
  { row: "| Now | Review | Me |", bad: true },
  { row: "| Now | Review | **Mine** |", bad: true },
  { row: "| **Next** | Decide | Yours |", bad: true },
  { row: "| Next | Decide | Nobody |", bad: true },
];

test("owner-in-every-row tells a good table from a bad one by its patterns", () => {
  const found = (reply: string) =>
    find("owner-in-every-row")
      .checks.filter((check) => "kind" in check && check.kind === "reply")
      .map((check) => "pattern" in check && new RegExp(check.pattern, "mu").test(reply));
  assert.deepEqual(found(OWNER_TABLE), [false, true, false]);
  assert.deepEqual(found("| Status | Task | Whose turn |"), [true, false, false]);
  assert.deepEqual(found("The Owner column is there."), [false, false, false]);
  for (const { row, bad } of ownerRows) {
    assert.deepEqual(found(`${OWNER_TABLE}\n${row}`), [false, true, bad], row);
  }
});
