import assert from "node:assert/strict";
import {
  chmodSync,
  cpSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { runChecks } from "../src/checks.ts";
import { loadSettings } from "../src/settings.ts";
import { PROGRAM, tad } from "./run-tad.ts";
import { createRepo, git, run, settingsFile, writeFiles } from "./temporary-repo.ts";

const SKIPPED = "Skipped: its files are the same as when it last passed";

/** A command that notes that it ran, where git sees nothing of it. */
const COUNTS = "echo run >> .git/runs";

/** Fails while git's folder holds a file called broken. */
const BREAKS = `${COUNTS}; test ! -e .git/broken`;

type Check = string | { run: string; files?: string[] };

const SHOP = { run: COUNTS, files: ["src/**"] };

function createShop(context: TestContext, ...checks: Check[]): string {
  const files = { "src/shop.ts": "open\n", "notes.txt": "", ...settingsFile({ checks }) };
  return createRepo(context, files);
}

function setChecks(repo: string, ...checks: Check[]): void {
  writeFiles(repo, settingsFile({ checks }));
}

/** Runs the checks, and returns what was printed. */
function check(repo: string, runsAll = false): string {
  const settings = loadSettings(repo);
  assert.ok(settings);
  const lines: string[] = [];
  runChecks(repo, settings, (line) => lines.push(line), runsAll);
  return lines.join("\n");
}

function countRuns(repo: string): number {
  return readFileSync(join(repo, ".git/runs"), "utf8").split("\n").length - 1;
}

test("a check with files is skipped the second time, and says why", (context) => {
  const repo = createShop(context, SHOP);
  check(repo);
  assert.equal(check(repo), `$ ${COUNTS}\n${SKIPPED}`);
  assert.equal(countRuns(repo), 1);
});

test("a check without files runs every time", (context) => {
  const repo = createShop(context, COUNTS);
  check(repo);
  check(repo);
  assert.equal(countRuns(repo), 2);
});

test("a change to a file that doesn't match leaves the check skipped", (context) => {
  const repo = createShop(context, SHOP);
  check(repo);
  writeFiles(repo, { "notes.txt": "later\n" });
  check(repo);
  assert.equal(countRuns(repo), 1);
});

for (const { change, make } of [
  { change: "a changed file", make: (repo: string) => writeFiles(repo, { "src/shop.ts": "shut" }) },
  { change: "an added file", make: (repo: string) => writeFiles(repo, { "src/cart.ts": "" }) },
  { change: "a deleted file", make: (repo: string) => rmSync(join(repo, "src/shop.ts")) },
  {
    change: "a changed command",
    make: (repo: string) => setChecks(repo, { ...SHOP, run: `${COUNTS}; true` }),
  },
  {
    change: "changed patterns",
    make: (repo: string) => setChecks(repo, { ...SHOP, files: ["src/*"] }),
  },
]) {
  test(`after ${change}, the check runs again`, (context) => {
    const repo = createShop(context, SHOP, { run: "true", files: ["notes.txt"] });
    writeFiles(repo, { "src/cart.css": "" });
    check(repo);
    make(repo);
    check(repo);
    assert.equal(countRuns(repo), 2);
  });
}

test("patterns match files as those of documents do", (context) => {
  const repo = createShop(context, { run: COUNTS, files: ["*.ts"] });
  check(repo);
  check(repo);
  // A star stops at a slash, so no file matches, and the check is never skipped.
  assert.equal(countRuns(repo), 2);
});

test("a pattern without a file means that the check is never skipped, and is named", (context) => {
  const repo = createShop(context, { run: COUNTS, files: ["src/**", "scr/**"] });
  check(repo);
  assert.match(check(repo), /No file matches scr\/\*\*, so this check is never skipped/);
  assert.equal(countRuns(repo), 2);
});

test("a check whose files are all gone runs every time", (context) => {
  const repo = createShop(context, SHOP);
  check(repo);
  git(repo, "rm", "--quiet", "-r", "src");
  check(repo);
  check(repo);
  assert.equal(countRuns(repo), 3);
});

test("a check that failed isn't skipped when its files are back as they passed", (context) => {
  const repo = createShop(context, { run: BREAKS, files: ["src/**"] });
  check(repo);
  writeFiles(repo, { "src/shop.ts": "shut\n", ".git/broken": "" });
  check(repo);
  writeFiles(repo, { "src/shop.ts": "open\n" });
  check(repo);
  assert.equal(countRuns(repo), 3);
});

test("a check that failed with all checks isn't skipped after that", (context) => {
  const repo = createShop(context, { run: BREAKS, files: ["src/**"] });
  check(repo);
  writeFiles(repo, { ".git/broken": "" });
  check(repo, true);
  check(repo);
  assert.equal(countRuns(repo), 3);
});

test("a check that was stopped isn't skipped after that", (context) => {
  const run = `${COUNTS}; test ! -e .git/broken || kill -TERM $$`;
  const repo = createShop(context, { run, files: ["src/**"] });
  check(repo);
  writeFiles(repo, { ".git/broken": "" });
  check(repo, true);
  check(repo);
  assert.equal(countRuns(repo), 3);
});

test("an early pass stays remembered when a later check fails", (context) => {
  const repo = createShop(context, SHOP, "false");
  check(repo);
  assert.match(check(repo), new RegExp(SKIPPED));
  assert.equal(countRuns(repo), 1);
});

test("with all checks asked for, none is skipped", (context) => {
  const repo = createShop(context, SHOP);
  check(repo);
  check(repo, true);
  assert.equal(countRuns(repo), 2);
});

test("`tad check --all` skips none", (context) => {
  const repo = createShop(context, SHOP);
  tad(repo, "check");
  const { status, output } = run(PROGRAM, ["check", "--all"], repo);
  assert.deepEqual([status, countRuns(repo)], [0, 2], output);
});

test("`tad check` says what it skipped, and that all passed", (context) => {
  const repo = createShop(context, SHOP);
  tad(repo, "check");
  const { status, output } = tad(repo, "check");
  assert.equal(status, 0);
  assert.match(output, /Skipped: its files.*\n\nAll checks passed/);
});

for (const content of ["broken", "null", "[1]"]) {
  test(`a record of passed checks that holds ${content} means that they run`, (context) => {
    const repo = createShop(context, SHOP);
    check(repo);
    writeFileSync(join(repo, ".git/tad-passed-checks"), content);
    check(repo);
    check(repo);
    assert.equal(countRuns(repo), 2);
  });
}

test("a record of passed checks that can't be written doesn't undo a pass", (context) => {
  const repo = createShop(context, SHOP);
  mkdirSync(join(repo, ".git/tad-passed-checks"));
  const { status, output } = tad(repo, "check");
  assert.equal(status, 0, output);
  assert.equal(tad(repo, "check").status, 0);
  assert.equal(countRuns(repo), 2);
});

test("only checks that are still in the settings are remembered", (context) => {
  const repo = createShop(context, SHOP, { run: "true", files: ["notes.txt"] });
  check(repo);
  setChecks(repo, SHOP);
  check(repo);
  const record = readFileSync(join(repo, ".git/tad-passed-checks"), "utf8");
  assert.doesNotMatch(record, /notes\.txt/);
});

test("a pass isn't remembered when the check's files changed while it ran", (context) => {
  // It writes the same the second time, so the files stay as they are from then on.
  const repo = createShop(context, {
    run: `${COUNTS}; echo tidy > src/shop.ts`,
    files: ["src/**"],
  });
  check(repo);
  check(repo);
  check(repo);
  assert.equal(countRuns(repo), 2);
});

test("a check that reads a link is never skipped, because what it leads to can change", (context) => {
  const repo = createShop(context, SHOP);
  symlinkSync("../notes.txt", join(repo, "src/notes.txt"));
  check(repo);
  assert.match(check(repo), /src\/notes\.txt is a link, so this check is never skipped/);
  assert.equal(countRuns(repo), 2);
});

test("a link inside a submodule keeps its check from being skipped too", (context) => {
  const library = createRepo(context, { "src/a.ts": "" });
  symlinkSync("../notes.txt", join(library, "src/notes.txt"));
  const repo = createShop(context, { run: COUNTS, files: ["lib"] });
  cpSync(library, join(repo, "lib"), { recursive: true, verbatimSymlinks: true });
  git(repo, "add", "lib");
  check(repo);
  assert.match(check(repo), /lib\/src\/notes\.txt is a link, so this check is never skipped/);
  assert.equal(countRuns(repo), 2);
});

test("with a pass that can't be forgotten, the check doesn't run, because its failure wouldn't count", (context) => {
  const repo = createShop(context, { run: "test ! -e .git/broken", files: ["src/**"] });
  check(repo);
  writeFiles(repo, { ".git/broken": "" });
  chmodSync(join(repo, ".git"), 0o555);
  const { status, output } = run(PROGRAM, ["check", "--all"], repo);
  // So the folder can be removed.
  chmodSync(join(repo, ".git"), 0o755);
  assert.equal(status, 1);
  assert.match(output, /^Not run, because its earlier pass can't be removed/m);
});
