import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { hasPassed, runChecks } from "../src/checks.ts";
import { readCodeVersion } from "../src/code-version.ts";
import { loadSettings } from "../src/settings.ts";
import { AS_NODE_22, PROGRAM, startTad, tad } from "./run-tad.ts";
import {
  createRepo,
  ENVIRONMENT,
  git,
  run,
  settingsFile,
  temporaryFolder,
  writeFiles,
} from "./temporary-repo.ts";

function createShop(context: TestContext, ...checks: string[]): string {
  return createRepo(context, { "shop.ts": "open\n", ...settingsFile({ checks }) });
}

function isPassed(repo: string): boolean {
  const settings = loadSettings(repo);
  assert.ok(settings);
  return hasPassed(repo, settings);
}

test("a pass exits 0 and counts", (context) => {
  const repo = createShop(context, "true");
  const { status, output } = tad(repo, "check");
  assert.equal(status, 0, output);
  assert.equal(isPassed(repo), true);
});

test("without a run, nothing has passed", (context) => {
  assert.equal(isPassed(createShop(context, "true")), false);
});

test("the checks run in order in the top folder, wherever you start", (context) => {
  const repo = createShop(context, "pwd > dist.log", "echo second >> dist.log");
  writeFiles(repo, { ".gitignore": "*.log\n", "src/cart.ts": "" });
  tad(join(repo, "src"), "check");
  assert.equal(readFileSync(join(repo, "dist.log"), "utf8"), `${repo}\nsecond\n`);
});

test("the first check that fails is named with its exit code, and exits 1", (context) => {
  const { status, output } = tad(createShop(context, "true", "exit 7"), "check");
  assert.equal(status, 1);
  assert.match(output, /Failed with exit code 7.*: exit 7$/m);
});

test("no check runs after one that fails", (context) => {
  const repo = createShop(context, "false", "touch reached");
  tad(repo, "check");
  assert.equal(existsSync(join(repo, "reached")), false);
});

test("a failure takes away an older pass on the same files", (context) => {
  const repo = createShop(context, 'test ! -e "$(git rev-parse --git-dir)/broken"');
  tad(repo, "check");
  writeFileSync(join(repo, ".git/broken"), "");
  tad(repo, "check");
  assert.equal(isPassed(repo), false);
});

test("a check that is stopped has failed, and the signal is named", (context) => {
  const { status, output } = tad(createShop(context, "kill -TERM $$"), "check");
  assert.equal(status, 1);
  assert.match(output, /Stopped by SIGTERM/);
});

test("everything a failing check printed is shown, in order", (context) => {
  const check = "echo one; echo two >&2; echo three; exit 1";
  assert.match(tad(createShop(context, check), "check").output, /^one\ntwo\nthree$/m);
});

test("what a passing check printed isn't shown", (context) => {
  assert.doesNotMatch(tad(createShop(context, "echo $((40 + 2))"), "check").output, /42/);
});

test("long output keeps its start and its end", (context) => {
  const check = "echo first; seq 1 20000; echo last; exit 1";
  const { output } = tad(createShop(context, check), "check");
  assert.match(output, /^first$.*characters left out.*^last$/ms);
  assert.ok(output.length < 12_000, `${output.length} characters`);
});

test("colours are left out of what a check printed", (context) => {
  const { output } = tad(createShop(context, "printf '\\033[31mred\\033[0m\\n'; exit 1"), "check");
  assert.match(output, /^red$/m);
});

test("a check that asks a question gets no answer instead of waiting", (context) => {
  assert.equal(tad(createShop(context, "read answer"), "check").status, 1);
});

test("files that changed meanwhile are named, with what to do", (context) => {
  const { status, output } = tad(createShop(context, "echo tidy > shop.ts"), "check");
  assert.equal(status, 1);
  assert.match(output, /shop\.ts.*run `tad check` again/s);
});

test("a pass isn't recorded when files changed meanwhile", (context) => {
  const repo = createShop(context, "echo tidy > shop.ts");
  tad(repo, "check");
  assert.equal(isPassed(repo), false);
});

test("a pass is recorded once the files stay as they are", (context) => {
  const repo = createShop(context, "echo tidy > shop.ts");
  tad(repo, "check");
  tad(repo, "check");
  assert.equal(isPassed(repo), true);
});

test("a pass doesn't count after an edit", (context) => {
  const repo = createShop(context, "true");
  tad(repo, "check");
  writeFiles(repo, { "shop.ts": "closed\n" });
  assert.equal(isPassed(repo), false);
});

test("a pass doesn't count for other checks, even when git ignores the settings", (context) => {
  const repo = createRepo(context, { ".gitignore": ".claude/\n" });
  writeFiles(repo, settingsFile({ checks: ["true"] }));
  tad(repo, "check");
  writeFiles(repo, settingsFile({ checks: ["true", "npm test"] }));
  assert.equal(isPassed(repo), false);
});

test("a pass in one worktree doesn't count in another", (context) => {
  const repo = createShop(context, "true");
  const worktree = join(temporaryFolder(context), "other");
  git(repo, "worktree", "add", "--quiet", worktree);
  tad(worktree, "check");
  assert.deepEqual([isPassed(worktree), isPassed(repo)], [true, false]);
});

const hasBwrap = spawnSync("bwrap", ["--version"]).error === undefined;

test("a pass inside Claude Code's sandbox counts outside it", { skip: !hasBwrap }, (context) => {
  const repo = createShop(context, "true");
  // The sandbox puts a device over the files it protects, and they needn't be there otherwise.
  const masks = [".bashrc", ".vscode", ".claude/agents", ".claude/loop.md"];
  const covers = masks.flatMap((name) => ["--dev-bind", "/dev/null", join(repo, name)]);
  const { status, output } = run(
    "bwrap",
    ["--dev-bind", "/", "/", ...covers, PROGRAM, "check"],
    repo,
  );
  assert.equal(status, 0, output);
  git(repo, "clean", "--force", "--quiet");
  assert.equal(isPassed(repo), true);
});

test("the record is the only thing it leaves in the repo, inside git's folder", (context) => {
  const repo = createShop(context, "true");
  const before = readdirSync(join(repo, ".git"));
  tad(repo, "check");
  const added = readdirSync(join(repo, ".git")).filter((name) => !before.includes(name));
  assert.deepEqual(added, ["tad-passed"]);
  assert.equal(git(repo, "status", "--porcelain"), "");
});

/** A check that says it has started, and then waits until it may go on. */
const WAITS = 'touch "$SIGNALS/started"; until test -e "$SIGNALS/go"; do sleep 0.05; done';

test("a run doesn't pass files that another agent broke halfway", async (context) => {
  const repo = createShop(context, WAITS);
  const signals = temporaryFolder(context);
  const slow = startTad(repo, { ...ENVIRONMENT, SIGNALS: signals });
  await slow.untilExists(join(signals, "started"));
  writeFiles(repo, { "shop.ts": "broken\n" });
  writeFileSync(join(signals, "go"), "");
  const [status] = await once(slow.child, "close");
  assert.deepEqual([status, isPassed(repo)], [1, false]);
});

test("a pass that can't be recorded is no pass, and says so", (context) => {
  const repo = createShop(context, "true");
  mkdirSync(join(repo, ".git/tad-passed"));
  const { status, errorOutput } = tad(repo, "check");
  assert.equal(status, 1);
  assert.match(errorOutput, /passed, but .*can't be recorded/);
});

test("a failure is reported, also when the record of an earlier pass can't go", (context) => {
  const repo = createShop(context, "false");
  mkdirSync(join(repo, ".git/tad-passed"));
  const { status, output } = tad(repo, "check");
  assert.equal(status, 1);
  assert.match(output, /earlier pass can't be removed/);
  assert.match(output, /Failed with exit code 1/);
  assert.match(output, /Nothing can be committed yet/);
});

test("runChecks says which check failed", (context) => {
  const repo = createShop(context, "false");
  const settings = { checks: [{ run: "false" }], documents: [], allowDefaultBranch: false };
  assert.deepEqual(
    runChecks(repo, settings, () => {}),
    { passed: false, failedCheck: "false", changedFiles: [] },
  );
});

test("runChecks says which files changed", (context) => {
  const checks = ["echo tidy > shop.ts; touch new.ts; rm .claude/tad.json"];
  const repo = createShop(context, ...checks);
  const settings = {
    checks: checks.map((run) => ({ run })),
    documents: [],
    allowDefaultBranch: false,
  };
  assert.deepEqual(
    runChecks(repo, settings, () => {}),
    { passed: false, failedCheck: null, changedFiles: [".claude/tad.json", "new.ts", "shop.ts"] },
  );
});

test("a repo without settings is told how to make them, after your yes", (context) => {
  const { status, errorOutput } = tad(createRepo(context), "check");
  assert.equal(status, 1);
  assert.match(errorOutput, /no \.claude\/tad\.json.*Ask the user first.*"checks"/s);
});

test('after "never" in this repo, tad check asks for no settings, in a worktree too', (context) => {
  const repo = createRepo(context);
  const worktree = join(temporaryFolder(context), "other");
  git(repo, "worktree", "add", "--quiet", "-b", "other", worktree);
  writeFiles(repo, { ".git/tad-never": "" });
  for (const folder of [repo, worktree]) {
    const { status, errorOutput } = tad(folder, "check");
    assert.equal(status, 1);
    assert.match(
      errorOutput,
      /never wants one there\.\nDon't offer it\. Run the repo's own checks/,
    );
  }
  const inCodex = tad(repo, "check", { ...ENVIRONMENT, TAD_APP: "codex" });
  assert.match(inCodex.errorOutput, /Ask the user first/);
});

test("a mistake in the settings is named by field", (context) => {
  const repo = createRepo(context, settingsFile({ checks: [] }));
  const { status, errorOutput } = tad(repo, "check");
  assert.equal(status, 1);
  assert.match(errorOutput, /^tad check: \.claude\/tad\.json: checks must be/);
});

test("a folder that isn't a repo is refused", (context) => {
  const { status, errorOutput } = tad(temporaryFolder(context), "check");
  assert.equal(status, 1);
  assert.match(errorOutput, /isn't in a git repo/);
});

test("an older Node is refused with the version it needs", (context) => {
  const repo = createShop(context, "true");
  const { status, errorOutput } = tad(repo, "check", { ...ENVIRONMENT, NODE_OPTIONS: AS_NODE_22 });
  assert.equal(status, 1);
  assert.equal(errorOutput, "tad needs Node 24 or later. This is Node 22.1.0.\n");
});

test("anything but check shows how to use it", (context) => {
  const { status, errorOutput } = tad(temporaryFolder(context), "chekc");
  assert.equal(status, 1);
  assert.match(errorOutput, /Usage: tad check/);
});

test("an earlier pass is gone when the files changed during a run", (context) => {
  const repo = createShop(context, 'test -e "$(git rev-parse --git-dir)/calm" || date > shop.ts');
  writeFileSync(join(repo, ".git/calm"), "");
  tad(repo, "check");
  rmSync(join(repo, ".git/calm"));
  tad(repo, "check");
  writeFiles(repo, { "shop.ts": "open\n" });
  assert.equal(isPassed(repo), false);
});

test("checks that are only commands are recorded as 0.2.2 did, so an update keeps their pass", (context) => {
  const repo = createRepo(context, { "shop.ts": "open\n", ...settingsFile({ checks: ["true"] }) });
  const settings = loadSettings(repo);
  assert.ok(settings);
  runChecks(repo, settings, () => {});
  const pass = JSON.stringify([readCodeVersion(repo), ["true"]]);
  assert.equal(
    readFileSync(join(repo, ".git/tad-passed"), "utf8"),
    createHash("sha256").update(pass).digest("hex"),
  );
});
