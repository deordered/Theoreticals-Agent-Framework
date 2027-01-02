import assert from "node:assert/strict";
import { existsSync, mkdirSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, type TestContext, test } from "node:test";
import { decideCommit } from "../src/guard-commit.ts";
import { tad } from "./run-tad.ts";
import { createSession, type Session, startSession } from "./session.ts";
import {
  createEmptyRepo,
  createRepo,
  type Files,
  git,
  run,
  settingsFile,
  temporaryFolder,
  writeFiles,
} from "./temporary-repo.ts";

const SETTINGS = { checks: ["true"] };
/** How each note for Claude starts, and what it has to say. */
const NOTE =
  /^TAD: (.+) has no \.claude\/tad\.json, .*\/tad:start-work.*"Add and commit it \(Recommended\)", "Not now" and "Never in this repo"\..* After a yes, write it, run `tad check` and commit it\. After "Never", run `(.+)`\.\n$/;
const session = startSession({ after });

/** A repo with settings, on a branch of its own. */
function createShop(context: TestContext, settings: object = SETTINGS, files: Files = {}): string {
  const repo = createRepo(context, { "shop.ts": "open\n", ...settingsFile(settings), ...files });
  git(repo, "switch", "--quiet", "--create", "feature");
  return repo;
}

/** Every commit, also those of a detached HEAD. */
function readCommits(repo: string): string[] {
  return run("git", ["rev-list", "--all", "HEAD", "--"], repo).output.split("\n").sort();
}

/** What git printed after a command that has to commit. */
function assertCommits(repo: string, command: string, environment = {}): void {
  const before = readCommits(repo);
  const { status, errorOutput } = session.bash(repo, command, environment);
  assert.deepEqual([status, errorOutput], [0, ""]);
  assert.notDeepEqual(readCommits(repo), before);
}

/** As assertCommits, in a repo where the commit goes through with the note, which is returned. */
function assertOffers(context: TestContext, repo: string, command: string, environment = {}) {
  const before = readCommits(repo);
  const { status, errorOutput } = startIn(context, repo).bash(repo, command, environment);
  assert.equal(status, 0);
  assert.notDeepEqual(readCommits(repo), before);
  const [note, place, never] = NOTE.exec(errorOutput) ?? assert.fail(errorOutput);
  assert.ok(place && never);
  return { note, place, never };
}

/** A session that works in this folder. */
function startIn(context: TestContext, folder: string): Session {
  const session = createSession(context);
  session.start("startup", folder);
  return session;
}

/** Why a command wasn't allowed to commit. */
function readRefusal(repo: string, command: string, environment = {}): string {
  const before = readCommits(repo);
  const { status, errorOutput } = session.bash(repo, command, environment);
  assert.notEqual(status, 0);
  assert.deepEqual(readCommits(repo), before);
  return errorOutput;
}

/** Why a commit isn't allowed, for a repo in which git itself can't commit either. */
function readReason(repo: string): string {
  const decision = decideCommit(repo);
  return decision.allow ? "" : decision.reason;
}

/** An environment without Node, and with only the programs that the hooks need. */
function withoutNode(context: TestContext): NodeJS.ProcessEnv {
  const folder = temporaryFolder(context);
  for (const program of ["bash", "git", "sh"]) {
    const path = run("sh", ["-c", `command -v ${program}`], folder).output.trim();
    symlinkSync(path, join(folder, program));
  }
  return { PATH: folder };
}

test("a commit on the default branch is refused, and following the advice lands it", (context) => {
  const repo = createShop(context);
  git(repo, "switch", "--quiet", "main");
  tad(repo, "check");
  const command = "git commit --quiet --allow-empty -m x";
  assert.match(readRefusal(repo, command), /main is the default branch.*git checkout -b <name>/);
  assertCommits(repo, `git checkout --quiet -b fix && ${command}`);
});

test("the advice for the default branch also works while git am is stopped", (context) => {
  const repo = createBranches(context);
  const stop = `git switch --quiet main; git format-patch --stdout -1 feature | git am --quiet ${RESOLVE}`;
  assert.match(readRefusal(repo, `${stop} git commit -qm x`), /git checkout -b <name>/);
  tad(repo, "check");
  assertCommits(repo, "git checkout --quiet -b fix && git commit -qm x && git am --skip");
});

test("a commit on the default branch is allowed when the settings say so", (context) => {
  const repo = createShop(context, { ...SETTINGS, allowDefaultBranch: true });
  git(repo, "switch", "--quiet", "main");
  tad(repo, "check");
  assertCommits(repo, "git commit --quiet --allow-empty -m x");
});

test("a commit without a pass is refused, and following the advice lands it", (context) => {
  const repo = createShop(context);
  writeFiles(repo, { "shop.ts": "closed\n" });
  assert.match(readRefusal(repo, "git commit -qam x"), /haven't passed.*Run `tad check`/);
  tad(repo, "check");
  assertCommits(repo, "git commit -qam x");
});

test("a refusal is one line that names the repo", (context) => {
  const repo = createShop(context);
  const refusal = readRefusal(repo, "git commit --allow-empty -m x");
  assert.ok(refusal.startsWith(`TAD stopped this commit in ${repo}: `), refusal);
  assert.equal(refusal.trimEnd().split("\n").length, 1);
});

test("a commit is refused when a file changed since the pass", (context) => {
  const repo = createShop(context);
  tad(repo, "check");
  writeFiles(repo, { "shop.ts": "closed\n" });
  assert.match(readRefusal(repo, "git commit -qam x"), /`tad check`/);
});

test("a commit is refused after a check failed", (context) => {
  const repo = createShop(context, { checks: ["false"] });
  tad(repo, "check");
  assert.match(readRefusal(repo, "git commit --allow-empty -m x"), /`tad check`/);
});

test("a pass with a skipped check allows a commit, until a file changes again", (context) => {
  const checks = [{ run: "true", files: ["shop.ts"] }];
  const repo = createShop(context, { checks }, { "cart.ts": "" });
  tad(repo, "check");
  writeFiles(repo, { "cart.ts": "full\n" });
  assert.match(tad(repo, "check").output, /^Skipped: /m);
  assertCommits(repo, "git commit -qam x");
  writeFiles(repo, { "cart.ts": "empty\n" });
  assert.match(readRefusal(repo, "git commit -qam x"), /`tad check`/);
});

test("an older staged version is refused by name, and staging it again lands it", (context) => {
  const repo = createShop(context, { checks: ["sh -n shop.sh"] }, { "shop.sh": "echo open\n" });
  writeFiles(repo, { "shop.sh": "if broken (\n" });
  git(repo, "add", "--all");
  writeFiles(repo, { "shop.sh": "echo fixed\n" });
  tad(repo, "check");
  assert.match(readRefusal(repo, "git commit -qm x"), /: shop\.sh\. .*git add/);
  assertCommits(repo, "git add shop.sh && git commit -qm x");
});

test("the advice for a file that is taken out of git but still there lands the commit", (context) => {
  const repo = createShop(context);
  git(repo, "rm", "--quiet", "--cached", "shop.ts");
  tad(repo, "check");
  assert.match(readRefusal(repo, "git commit -m x"), /delete it or let git ignore it/);
  writeFiles(repo, { ".gitignore": "shop.ts\n" });
  tad(repo, "check");
  assertCommits(repo, "git add .gitignore && git commit -qm x");
});

test("a file that is taken out of git but was there during the checks is refused", (context) => {
  const repo = createShop(context);
  git(repo, "rm", "--quiet", "--cached", "shop.ts");
  tad(repo, "check");
  assert.match(readRefusal(repo, "git commit -qm x"), /: shop\.ts\. /);
});

for (const command of [
  "git add shop.ts && git commit -qm x",
  "git commit -qam x",
  "git commit -qm x shop.ts",
  "git commit -qm x --no-verify --all",
  "cd src && git commit -qam x",
  "git switch --quiet -c other && git commit -qam x",
  "git config alias.ci commit && git ci -qam x",
  "sh -c 'git commit -qam x'",
]) {
  test(`after a pass, this commits the version that passed: ${command}`, (context) => {
    const repo = createShop(context, SETTINGS, { "src/cart.ts": "" });
    writeFiles(repo, { "shop.ts": "closed\n" });
    git(repo, "add", "--all");
    writeFiles(repo, { "shop.ts": "open again\n" });
    tad(repo, "check");
    assertCommits(repo, command);
    assert.equal(git(repo, "show", "HEAD:shop.ts"), "open again");
  });
}

test("a commit of only some of the changed files is allowed after a pass", (context) => {
  const repo = createShop(context, SETTINGS, { "cart.ts": "" });
  writeFiles(repo, { "shop.ts": "closed\n", "cart.ts": "full\n" });
  tad(repo, "check");
  assertCommits(repo, "git add shop.ts && git commit -qm x");
});

test("a new ignored file that is staged can stay out of a commit after a pass", (context) => {
  const repo = createShop(context, SETTINGS, { ".gitignore": "*.log\n" });
  writeFiles(repo, { "shop.ts": "closed\n", "shop.log": "sold\n" });
  git(repo, "add", "--force", "shop.log");
  tad(repo, "check");
  assertCommits(repo, "git commit -qm x shop.ts");
});

test("an older staged version stays out of a commit of another file", (context) => {
  const repo = createShop(context, SETTINGS, { "cart.ts": "" });
  writeFiles(repo, { "shop.ts": "closed\n", "cart.ts": "full\n" });
  git(repo, "add", "shop.ts");
  writeFiles(repo, { "shop.ts": "open again\n" });
  tad(repo, "check");
  assertCommits(repo, "git commit -qm x cart.ts");
});

test("a commit of documents only needs no pass", (context) => {
  const repo = createShop(context);
  writeFiles(repo, { "README.md": "Open", "docs/plan.txt": "Later" });
  assertCommits(repo, "git add . && git commit -qm x");
});

test("documents can be committed while other files are changed", (context) => {
  const repo = createShop(context);
  writeFiles(repo, { "README.md": "Open", "shop.ts": "closed\n" });
  assertCommits(repo, "git add README.md && git commit -qm x");
});

test("a commit without files needs no pass when only documents changed", (context) => {
  const repo = createShop(context);
  writeFiles(repo, { "README.md": "Open" });
  assertCommits(repo, "git commit -qm x --allow-empty");
});

test("a document beside a changed file needs a pass", (context) => {
  const repo = createShop(context);
  writeFiles(repo, { "README.md": "Open", "shop.ts": "closed\n" });
  assert.match(readRefusal(repo, "git add . && git commit -qm x"), /`tad check`/);
});

test("documents on the default branch are refused too", (context) => {
  const repo = createShop(context);
  git(repo, "switch", "--quiet", "main");
  writeFiles(repo, { "README.md": "Open" });
  assert.match(readRefusal(repo, "git add . && git commit -qm x"), /default branch/);
});

test("a file renamed to a document needs a pass", (context) => {
  const repo = createShop(context);
  mkdirSync(join(repo, "docs"));
  renameSync(join(repo, "shop.ts"), join(repo, "docs/shop.ts"));
  assert.match(readRefusal(repo, "git add . && git commit -qm x"), /`tad check`/);
});

test("the settings say which files are documents", (context) => {
  const repo = createShop(context, { ...SETTINGS, documents: ["notes/**"] });
  writeFiles(repo, { "README.md": "Open" });
  assert.match(readRefusal(repo, "git add . && git commit -qm x"), /`tad check`/);
});

test("the first commit is allowed on any branch after a pass", (context) => {
  const repo = createEmptyRepo(context, { "shop.ts": "open\n", ...settingsFile(SETTINGS) });
  tad(repo, "check");
  assertCommits(repo, "git add . && git commit -qm x");
});

test("the first commit is refused without a pass", (context) => {
  const repo = createEmptyRepo(context, { "shop.ts": "open\n", ...settingsFile(SETTINGS) });
  assert.match(readRefusal(repo, "git add . && git commit -qm x"), /`tad check`/);
});

test("broken settings refuse a commit and name the field", (context) => {
  const repo = createShop(context, { checks: "npm test" });
  const refusal = readRefusal(repo, "git commit --allow-empty -m x");
  assert.match(refusal, /\.claude\/tad\.json: checks must be.*Repair that file/);
});

test("settings that lead nowhere refuse a commit", (context) => {
  const repo = createRepo(context);
  mkdirSync(join(repo, ".claude"));
  symlinkSync("gone.json", join(repo, ".claude/tad.json"));
  assert.match(readRefusal(repo, "git commit --allow-empty -m x"), /tad\.json.*can't be read/);
});

test("a commit is refused with git's reason when git can't read the repo", (context) => {
  const repo = createShop(context);
  writeFileSync(join(repo, ".git/index"), "broken");
  assert.match(readReason(repo), /it couldn't decide, because git .*index file/);
});

test("without Node, a commit in a repo with settings is refused with the version", (context) => {
  const repo = createShop(context);
  const environment = withoutNode(context);
  assert.match(readRefusal(repo, "git commit --allow-empty -m x", environment), /needs Node 24/);
});

test("an older Node refuses a commit with both versions", (context) => {
  const repo = createShop(context);
  const folder = temporaryFolder(context);
  writeFileSync(join(folder, "node"), "#!/bin/sh\necho v22.1.0\n", { mode: 0o755 });
  const command = `PATH="${folder}:$PATH"; git commit --allow-empty -m x`;
  const refusal = readRefusal(repo, command);
  assert.match(refusal, /needs Node 24.*v22\.1\.0.*pins/);
});

const COMMIT = "git commit --quiet --allow-empty -m x";

test("in a repo without settings, a commit needs no Node and prints a note", (context) => {
  const repo = createRepo(context);
  assert.equal(assertOffers(context, repo, COMMIT, withoutNode(context)).place, repo);
});

test("a commit in another repo than the session's prints nothing", (context) => {
  // Most likely a test or a tool made it, and then what it prints can matter.
  for (const folder of [createShop(context), createRepo(context), temporaryFolder(context)]) {
    const repo = createRepo(context);
    const { status, errorOutput } = startIn(context, folder).bash(repo, COMMIT);
    assert.deepEqual([status, errorOutput], [0, ""]);
  }
});

test('"never" is kept for the repo of the commit and its worktrees, wherever the shell is', (context) => {
  const repo = join(temporaryFolder(context), "Zoë's shop");
  renameSync(createRepo(context), repo);
  const worktree = join(temporaryFolder(context), "other");
  git(repo, "worktree", "add", "--quiet", "-b", "other", worktree);
  const session = startIn(context, repo);
  const elsewhere = createRepo(context);
  const commit = `git -C ${worktree} ${COMMIT.slice(4)}`;
  const [, place, never] = NOTE.exec(session.bash(elsewhere, commit).errorOutput) ?? [];
  assert.equal(place, worktree);
  assert.deepEqual(session.bash(elsewhere, `${never}`), { status: 0, output: "", errorOutput: "" });
  assert.equal(existsSync(join(elsewhere, ".git/tad-never")), false);
  for (const folder of [repo, worktree]) {
    assert.equal(session.bash(folder, COMMIT).errorOutput, "");
    assert.equal(git(folder, "status", "--porcelain"), "");
  }
});

test("your CDPATH doesn't lead the note elsewhere", (context) => {
  const repo = createRepo(context);
  const CDPATH = `.:${createRepo(context)}`;
  const { never } = assertOffers(context, repo, COMMIT, { CDPATH });
  const session = startIn(context, repo);
  assert.equal(session.bash(repo, never).status, 0);
  assert.equal(session.bash(repo, COMMIT, { CDPATH }).errorOutput, "");
  // Both repos have a folder .git, and CDPATH leads to the same one from each.
  assert.equal(session.bash(createRepo(context), COMMIT, { CDPATH: repo }).errorOutput, "");
});

test("a commit with another folder as its work tree gets a note without an error", (context) => {
  const repo = createRepo(context);
  const files = temporaryFolder(context);
  const command = `git --git-dir=${repo}/.git --work-tree=${files} ${COMMIT.slice(4)}`;
  assert.match(startIn(context, repo).bash(files, command).errorOutput, NOTE);
});

test("on the default branch, the note says what the guard would refuse there", (context) => {
  const onDefault = /on trunk, the default branch.*"allowDefaultBranch": true/;
  const repo = createRepo(context);
  assert.match(
    assertOffers(context, repo, COMMIT).note,
    /on main, the default branch.*"allowDefaultBranch": true/,
  );
  git(repo, "switch", "--quiet", "--create", "trunk");
  assert.doesNotMatch(assertOffers(context, repo, COMMIT).note, /default branch/);
  git(repo, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/trunk");
  assert.match(assertOffers(context, repo, COMMIT).note, onDefault);
  git(repo, "switch", "--quiet", "main");
  // In the same second, the same message would make the same commit as the one on trunk.
  assert.doesNotMatch(assertOffers(context, repo, `${COMMIT}y`).note, /default branch/);
});

test("in Codex, a commit in a repo without settings prints nothing", (context) => {
  const repo = createRepo(context);
  const { status, errorOutput } = startIn(context, repo).bash(repo, COMMIT, { TAD_APP: "codex" });
  assert.deepEqual([status, errorOutput], [0, ""]);
});

test("a repo can't switch the guard off in its own git settings", (context) => {
  const repo = createShop(context);
  git(repo, "config", "hook.tad.enabled", "false");
  assert.match(readRefusal(repo, "git commit --allow-empty -m x"), /`tad check`/);
});

test("settings below the top folder don't count", (context) => {
  const files = { "shop/.claude/tad.json": JSON.stringify(SETTINGS) };
  const repo = createRepo(context, files);
  assertOffers(context, repo, "cd shop && git commit --quiet --allow-empty -m x");
});

test("a linked worktree is judged by its own branch and its own pass", (context) => {
  const repo = createShop(context);
  tad(repo, "check");
  const worktree = join(temporaryFolder(context), "other");
  const command = `git worktree add --quiet -b other ${worktree} && cd ${worktree} && git commit -qm x --allow-empty`;
  assert.match(readRefusalInWorktree(repo, command), new RegExp(`in ${worktree}: .*tad check`));
  tad(worktree, "check");
  assertCommits(worktree, "git commit -qm x --allow-empty");
});

/** Making the worktree adds a branch, but no commit. */
function readRefusalInWorktree(repo: string, command: string): string {
  const { status, errorOutput } = session.bash(repo, command);
  assert.equal(status, 1);
  return errorOutput;
}

test("a commit into another repo than the folder's own is refused", (context) => {
  const repo = createShop(context);
  tad(repo, "check");
  const other = createRepo(context);
  const command = `git --git-dir=${other}/.git --work-tree=. commit --allow-empty -m x`;
  assert.match(readRefusal(repo, command), /git -C <folder> commit/);
});

/** On `feature`, with a conflict in price.ts on `clash` and none on `side`. */
function createBranches(context: TestContext, repo = createShop(context)): string {
  git(repo, "switch", "--quiet", "--create", "side");
  writeFiles(repo, { "side.ts": "" });
  run("sh", ["-c", "git add . && git commit -qm side"], repo);
  git(repo, "switch", "--quiet", "--create", "clash", "feature");
  run("sh", ["-c", "echo 2 > price.ts; git add . && git commit -qm two"], repo);
  git(repo, "switch", "--quiet", "feature");
  run("sh", ["-c", "echo 1 > price.ts; git add . && git commit -qm one"], repo);
  run("sh", ["-c", "echo 5 > price.ts; git add . && git commit -qm five"], repo);
  return repo;
}
const RESOLVE = "> /dev/null 2>&1; echo 3 > price.ts; git add price.ts;";

/** Commands that make commits of their own, or end what one of them began. */
const HALFWAY = [
  "git merge --quiet side -m x",
  "git pull --quiet --no-rebase --no-edit . side",
  "git cherry-pick side > /dev/null",
  "git cherry-pick -e side > /dev/null",
  "git revert --no-edit HEAD > /dev/null",
  "git revert -e HEAD > /dev/null",
  "git revert --no-edit HEAD HEAD~1 > /dev/null",
  "git rebase --quiet side",
  "GIT_SEQUENCE_EDITOR='sed -i.bak s/^pick/reword/' git rebase --quiet -i side > /dev/null 2>&1",
  `git merge clash ${RESOLVE} git merge --continue > /dev/null`,
  `git merge clash ${RESOLVE} git commit --quiet --no-edit`,
  `git cherry-pick clash ${RESOLVE} git cherry-pick --continue > /dev/null`,
  `git revert HEAD~1 ${RESOLVE} git revert --continue > /dev/null`,
  "GIT_AUTHOR_DATE=2026-01-05T09:00:00Z git revert --no-edit HEAD > /dev/null",
  "git config hook.own.event prepare-commit-msg; git config hook.own.command 'echo Edited >> \"$1\"; true'; git revert --no-edit HEAD > /dev/null",
  "git format-patch --quiet --stdout -1 side | git am --quiet",
  `git format-patch --quiet --stdout -1 clash | git am --quiet ${RESOLVE} git am --continue > /dev/null`,
  `git switch --quiet clash; git rebase --apply feature ${RESOLVE} git rebase --continue > /dev/null`,
  `git switch --quiet clash; git rebase feature ${RESOLVE} git rebase --continue > /dev/null 2>&1`,
];

for (const command of HALFWAY) {
  test(`this isn't stopped halfway: ${command}`, (context) => {
    const repo = createBranches(context);
    assertCommits(repo, command, { GIT_EDITOR: "true" });
    assert.equal(git(repo, "status", "--porcelain"), "");
  });

  test(`without settings, this prints no note: ${command}`, (context) => {
    const repo = createRepo(context);
    git(repo, "switch", "--quiet", "--create", "feature");
    assertCommits(createBranches(context, repo), command, { GIT_EDITOR: "true" });
  });
}

for (const command of [
  "git cherry-pick --no-commit side && git commit -qm x",
  "git cherry-pick --no-commit side && git commit -q --no-edit",
  "git merge --quiet --squash side > /dev/null 2>&1; git commit -qm x",
  "git cherry-pick --no-commit side; echo more > side.ts; git commit -qam side",
  `git format-patch --quiet --stdout -1 clash | git am --quiet ${RESOLVE} git commit -qm x`,
  `git switch --quiet clash; git rebase --apply feature ${RESOLVE} git commit -qm x`,
  `git switch --quiet clash; git rebase feature ${RESOLVE} git checkout -qf feature; git commit --allow-empty -qm x`,
]) {
  test(`this makes an ordinary commit, which needs a pass: ${command}`, (context) => {
    assert.match(readRefusal(createBranches(context), command), /`tad check`/);
  });
}

for (const { situation, make, allow } of [
  {
    situation: "a branch called main that a tag shares its name with",
    make: (repo: string) => git(repo, "tag", "main"),
    allow: false,
  },
  {
    situation: "main while origin's default branch is another one",
    make: (repo: string) =>
      git(repo, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/release/next"),
    allow: true,
  },
  {
    situation: "the default branch of origin",
    make: (repo: string) => {
      git(repo, "switch", "--quiet", "--create", "release/next");
      git(repo, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/release/next");
    },
    allow: false,
  },
  {
    situation: "main beside a local branch called origin/main",
    make: (repo: string) => git(repo, "branch", "origin/main"),
    allow: false,
  },
  {
    situation: "master",
    make: (repo: string) => git(repo, "switch", "--quiet", "--create", "master"),
    allow: false,
  },
  {
    situation: "a detached HEAD",
    make: (repo: string) => git(repo, "switch", "--quiet", "--detach"),
    allow: true,
  },
]) {
  test(`after a pass, ${situation}: ${allow ? "allowed" : "refused"}`, (context) => {
    const repo = createRepo(context, { "shop.ts": "", ...settingsFile(SETTINGS) });
    tad(repo, "check");
    make(repo);
    assert.equal(decideCommit(repo).allow, allow);
  });
}

test("a repo without settings is allowed", (context) => {
  assert.deepEqual(decideCommit(createRepo(context)), { allow: true });
});
