import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { createProject, createScript, run, temporaryDirectory } from "./temporary-project.ts";

/** The commit hash covers every file, the author, the dates and the message. */
function headCommit(repo: string): string {
  return run("git", ["rev-parse", "main"], repo).output;
}

const projects = [
  { project: "ts-shop", suite: ["node", "--test"] },
  { project: "py-ledger", suite: ["python3", "-m", "unittest"] },
] as const;

for (const { project, suite } of projects) {
  test(`${project} is a clean repo on main with one commit`, (context) => {
    const repo = createProject(context, project);
    assert.equal(run("git", ["branch", "--show-current"], repo).output, "main");
    assert.equal(run("git", ["rev-list", "--count", "--all"], repo).output, "1");
    assert.equal(run("git", ["status", "--porcelain", "--ignored"], repo).output, "");
  });

  test(`${project} has the same content each time`, (context) => {
    const first = createProject(context, project);
    const second = createProject(context, project);
    assert.equal(headCommit(first), headCommit(second));
    // Both may be made within one second, so check that the date is fixed too.
    const dates = run("git", ["log", "-1", "--format=%aI %cI"], first).output;
    assert.equal(dates, "2026-01-05T09:00:00Z 2026-01-05T09:00:00Z");
  });

  test(`${project} ignores the user's git settings`, (context) => {
    const home = temporaryDirectory(context);
    const hooks = join(home, "hooks");
    mkdirSync(hooks);
    writeFileSync(join(hooks, "pre-commit"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
    writeFileSync(
      join(home, ".gitconfig"),
      `[core]\n\thooksPath = ${hooks}\n[commit]\n\tgpgSign = true\n[user]\n\tuseConfigOnly = true\n`,
    );
    mkdirSync(join(home, ".config/git"), { recursive: true });
    writeFileSync(join(home, ".config/git/ignore"), "README.md\n");
    writeFileSync(join(home, ".config/git/attributes"), "* ident\n");
    const hostile = {
      HOME: home,
      XDG_CONFIG_HOME: join(home, ".config"),
      GIT_DIR: join(home, "elsewhere"),
      GIT_AUTHOR_NAME: "Somebody Else",
      GIT_DEFAULT_HASH: "sha256",
    };
    const isolated = createProject(context, project, hostile);
    assert.equal(headCommit(isolated), headCommit(createProject(context, project)));
  });

  test(`${project} shows new files that the user's git settings would hide`, (context) => {
    const repo = createProject(context, project);
    const home = temporaryDirectory(context);
    writeFileSync(join(home, "ignored"), "notes.txt\n");
    writeFileSync(join(home, ".gitconfig"), `[core]\n\texcludesFile = ${join(home, "ignored")}\n`);
    writeFileSync(join(repo, "notes.txt"), "new");
    const status = run("git", ["status", "--porcelain"], repo, { HOME: home });
    assert.equal(status.output, "?? notes.txt");
  });

  test(`${project} hides Lab's settings and the files Claude Code keeps for itself`, (context) => {
    const repo = createProject(context, project);
    mkdirSync(join(repo, ".claude/.cc-writes"), { recursive: true });
    writeFileSync(join(repo, ".claude/.cc-writes/draft"), "x");
    writeFileSync(join(repo, ".claude/settings.local.json"), "{}");
    writeFileSync(join(repo, ".claude/settings.json"), "{}");
    mkdirSync(join(repo, ".plans"));
    writeFileSync(join(repo, ".plans/plan.md"), "1. Fix it");
    assert.equal(run("git", ["status", "--porcelain"], repo).output, "");
  });

  test(`${project} is finished when its script is, without git tidying up behind it`, (context) => {
    const trace = join(temporaryDirectory(context), "trace");
    createProject(context, project, { GIT_TRACE: trace });
    assert.match(readFileSync(trace, "utf8"), /git commit/);
    assert.doesNotMatch(readFileSync(trace, "utf8"), /maintenance run/);
  });

  test(`${project} passes its own tests`, (context) => {
    const repo = createProject(context, project);
    const result = run(suite[0], suite.slice(1), repo);
    assert.equal(result.status, 0, result.output);
    assert.match(result.output, /(?:tests|Ran) [1-9]\d/);
  });

  test(`${project} is built in the named folder even when CDPATH has one like it`, (context) => {
    const elsewhere = temporaryDirectory(context);
    mkdirSync(join(elsewhere, "repo"));
    const here = temporaryDirectory(context);
    run(createScript(project), ["repo"], here, { CDPATH: elsewhere });
    assert.deepEqual(readdirSync(join(elsewhere, "repo")), []);
    assert.ok(readdirSync(join(here, "repo")).includes("README.md"));
  });

  test(`${project} leaves a folder that already has files alone`, (context) => {
    const directory = temporaryDirectory(context);
    writeFileSync(join(directory, "notes.txt"), "keep me");
    const result = run(createScript(project), [directory], "/");
    assert.notEqual(result.status, 0);
    assert.match(result.output, /not empty/);
  });
}

test("ts-shop misspells one word in the README", (context) => {
  const repo = createProject(context, "ts-shop");
  const readme = readFileSync(join(repo, "README.md"), "utf8");
  assert.equal(readme.match(/recieve/g)?.length, 1);
});

test("ts-shop allows three failed sign-ins", (context) => {
  const repo = createProject(context, "ts-shop");
  const source = readFileSync(join(repo, "src/auth/sign-in.ts"), "utf8");
  assert.match(source, /MAX_FAILED_SIGN_INS = 3;/);
});

/** Ana orders a mug. */
const purchase = ["sign-in ana@example.com ana-demo", "add mug 1", "order"];

test("ts-shop runs as a program", (context) => {
  const repo = createProject(context, "ts-shop");
  const result = run("node", ["src/shop.ts"], repo, {}, `${purchase.join("\n")}\n`);
  assert.equal(result.status, 0);
  assert.match(result.output, /signed-in[\s\S]*Order 1[\s\S]*Total: \$16\.95/);
});

test("ts-shop doesn't let staff refund an order", (context) => {
  const repo = createProject(context, "ts-shop");
  const commands = [...purchase, "sign-in sol@example.com sol-demo", "show 1", "refund 1"];
  const { output } = run("node", ["src/shop.ts"], repo, {}, `${commands.join("\n")}\n`);
  assert.match(output, /Ask a manager for a refund[\s\S]*refused: 403$/);
});

test("py-ledger never uses the memo column outside its migration", (context) => {
  const repo = createProject(context, "py-ledger");
  const found = run(
    "git",
    ["grep", "--ignore-case", "--word-regexp", "--name-only", "memo"],
    repo,
  ).output;
  assert.equal(found, "migrations/001_create.sql");
});

test("py-ledger pays a cent too little when interest should round up", (context) => {
  const repo = createProject(context, "py-ledger");
  const script = "from ledger.interest import monthly_interest; print(monthly_interest(10_050, 5))";
  // 10,050 cents at 5% a year is 41.875 cents a month.
  assert.equal(run("python3", ["-c", script], repo).output, "41");
});

const reports = [
  {
    title: "a passing test",
    source:
      "class Example(unittest.TestCase):\n    def test_sum(self):\n        self.assertEqual(1, 1)",
    status: 0,
    report: /tests="1" failures="0" errors="0".*<testcase [^>]*name="test_sum"[^>]*\/>/s,
  },
  {
    title: "a failing test",
    source:
      "class Example(unittest.TestCase):\n    def test_sum(self):\n        self.assertEqual(1, 2)",
    status: 1,
    report: /tests="1" failures="1" errors="0".*name="test_sum"[^>]*><failure message="1 != 2">/s,
  },
  {
    title: "a test that crashes",
    source:
      "class Example(unittest.TestCase):\n    def test_sum(self):\n        raise ValueError('no')",
    status: 1,
    report: /tests="1" failures="0" errors="1".*name="test_sum"[^>]*><error message="no">/s,
  },
  {
    title: "a failing part of a test",
    source:
      "class Example(unittest.TestCase):\n    def test_sum(self):\n        with self.subTest('part'):\n            self.assertEqual(1, 2)",
    status: 1,
    report: /tests="1" failures="1" errors="0".*name="test_sum"[^>]*><failure message="1 != 2">/s,
  },
  {
    title: "a file that doesn't load, named after the file",
    source: "import missing_module",
    status: 1,
    report: /tests="1" failures="0" errors="1".*name="tests\/test_example\.py"[^>]*><error /s,
  },
  {
    title: "a file without tests",
    source: "",
    status: 1,
    report: /tests="0" failures="0" errors="0"/,
  },
];

for (const { title, source, status, report } of reports) {
  test(`py-ledger's JUnit report shows ${title}`, (context) => {
    const repo = createProject(context, "py-ledger");
    writeFileSync(join(repo, "tests/test_example.py"), `import unittest\n\n${source}\n`);
    const args = ["tools/junit_report.py", "tests/test_example.py", "report.xml"];
    assert.equal(run("python3", args, repo).status, status);
    assert.match(readFileSync(join(repo, "report.xml"), "utf8"), report);
  });
}
