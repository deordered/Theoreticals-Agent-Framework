import assert from "node:assert/strict";
import { mkdirSync, rmSync, symlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { type TestContext, test } from "node:test";
import { PLUGIN } from "./session.ts";
import {
  commitAll,
  createEmptyRepo,
  createRepo,
  ENVIRONMENT,
  type Files,
  git,
  type Result,
  run,
  settingsFile,
  temporaryFolder,
  writeFiles,
} from "./temporary-repo.ts";

const PLAN = "# Plan\n\n- [x] One\n- [X] Two\n- [ ] Three\n";

function look(folder: string, more: NodeJS.ProcessEnv = {}): Result {
  const environment = { ...ENVIRONMENT, ...more };
  return run("sh", [join(PLUGIN, "skills/start-work/look.sh")], folder, { environment });
}

/** So many files, with a number in each name. */
function numbered(count: number, name: (index: number) => string, content = ""): Files {
  return Object.fromEntries(Array.from({ length: count }, (_, index) => [name(index), content]));
}

/** A repo with something of everything that the script shows. */
function createBusyRepo(context: TestContext): string {
  const repo = createRepo(context, settingsFile({ checks: ["npm test"] }));
  git(repo, "branch", "euro-prices");
  git(repo, "worktree", "add", "--quiet", "--detach", join(temporaryFolder(context), "review"));
  writeFiles(repo, { "cart.ts": "full\n" });
  return repo;
}

for (const [what, line] of Object.entries({
  "the last commits": /^[0-9a-f]+ Save$/m,
  "uncommitted files": /^\?\? cart\.ts$/m,
  "the branch it's on": /^\* main$/m,
  "other branches": /euro-prices$/m,
  worktrees: /\/review +[0-9a-f]+ \(detached HEAD\)$/m,
  "the settings": /^\{"checks":\["npm test"\]\}$/m,
  files: /^\.claude\/tad\.json$/m,
})) {
  test(`shows ${what}`, (context) => {
    assert.match(look(createBusyRepo(context)).output, line);
  });
}

for (const [workflow, file] of Object.entries({
  TAD: "docs/plans/euros.md",
  Superpowers: "docs/superpowers/plans/2026-02-20-euros.md",
  "Spec Kit": "specs/001-x/tasks.md",
  OpenSpec: "openspec/changes/x/tasks.md",
})) {
  test(`counts the steps in a plan of ${workflow}`, (context) => {
    const { output } = look(createRepo(context, { [file]: PLAN }));
    assert.ok(output.includes(`\n${file}: 2 ticked, 1 open\n`), output);
  });
}

for (const [list, plan] of Object.entries({
  "below other steps": "- [ ] One\n\t- [x] Half\n  * [ ] Rest",
  "in a numbered list": "1. [ ] One\n2) [x] Two\n10. [ ] Ten",
  "in a list with plus signs": "+ [ ] One\n+ [x] Two\n+ [ ] Three",
})) {
  test(`counts steps ${list}`, (context) => {
    const repo = createRepo(context, { "docs/plans/euros.md": plan });
    assert.match(look(repo).output, /^docs\/plans\/euros\.md: 1 ticked, 2 open$/m);
  });
}

test("lists progress notes of Superpowers, which git ignores", (context) => {
  const repo = createRepo(context, {
    ".superpowers/sdd/.gitignore": "*\n",
    ".superpowers/sdd/euros/progress.md": "Task 1: complete\n",
  });
  assert.match(look(repo).output, /^\.superpowers\/sdd\/euros\/progress\.md: 0 ticked, 0 open$/m);
});

test("keeps a name with spaces and accents whole", (context) => {
  const repo = createRepo(context, { "docs/plans/prix en  été.md": PLAN });
  assert.match(look(repo).output, /^docs\/plans\/prix en {2}été\.md: 2 ticked, 1 open$/m);
});

test("counts the steps in a file whose name starts with a dash", (context) => {
  const repo = createRepo(context, { "-PLAN.md": PLAN });
  assert.match(look(repo).output, /^-PLAN\.md: 2 ticked, 1 open$/m);
});

test("leaves out a plan that was deleted", (context) => {
  const repo = createRepo(context, { "docs/plans/euros.md": PLAN, "docs/plans/pounds.md": PLAN });
  rmSync(join(repo, "docs/plans/euros.md"));
  assert.deepEqual(look(repo).output.match(/^.* ticked, .* open$/gm), [
    "docs/plans/pounds.md: 2 ticked, 1 open",
  ]);
});

test("shows the whole repo from a subfolder", (context) => {
  const repo = createRepo(context, { "docs/plans/euros.md": PLAN, "src/shop.ts": "open\n" });
  const { output } = look(join(repo, "src"));
  assert.match(output, /^docs\/plans\/euros\.md: 2 ticked, 1 open$/m);
  assert.match(output, /^src\/shop\.ts$/m);
});

for (const { part, line, most, make } of [
  {
    part: "uncommitted files",
    line: /^\?\? new-/gm,
    // One line goes to the branch.
    most: 39,
    make: (repo: string) =>
      writeFiles(
        repo,
        numbered(45, (index) => `new-${index}`),
      ),
  },
  {
    part: "branches",
    line: /^[* ] (main|topic-\d+)$/gm,
    most: 20,
    make: (repo: string) => {
      const topics = Array.from({ length: 25 }, (_, index) => `create refs/heads/topic-${index}`);
      const input = topics.map((line) => `${line} ${git(repo, "rev-parse", "main")}\n`).join("");
      run("git", ["update-ref", "--stdin"], repo, { input });
    },
  },
  {
    part: "worktrees",
    line: / [0-9a-f]+ (\[main\]|\(detached HEAD\))$/gm,
    most: 20,
    make: (repo: string, context: TestContext) => {
      const folder = temporaryFolder(context);
      for (let index = 0; index < 25; index += 1) {
        git(repo, "worktree", "add", "--quiet", "--detach", join(folder, String(index)));
      }
    },
  },
  {
    part: "plans",
    line: / ticked, \d+ open$/gm,
    most: 60,
    make: (repo: string) =>
      writeFiles(
        repo,
        numbered(66, (index) => `docs/plans/${index}.md`),
      ),
  },
  {
    part: "tracked files",
    line: /^product-/gm,
    most: 80,
    make: (repo: string) => {
      rmSync(`${repo}/shop.ts`);
      writeFiles(
        repo,
        numbered(86, (index) => `product-${index}.json`),
      );
      commitAll(repo);
    },
  },
]) {
  test(`shows at most ${most} ${part} and says how many more there are`, (context) => {
    const repo = createRepo(context);
    make(repo, context);
    const { output } = look(repo);
    assert.equal(output.match(line)?.length, most);
    assert.match(output, /^\.\.\. and 6 more$/m);
  });
}

test("shows plans with open steps first", (context) => {
  const repo = createRepo(context, {
    ...numbered(66, (index) => `docs/plans/a-${index}.md`, "- [x] Done\n"),
    "docs/plans/euros.md": PLAN,
  });
  assert.match(look(repo).output, /steps\ndocs\/plans\/euros\.md: 2 ticked, 1 open\n/);
});

test("shows the branches with the newest commits first", (context) => {
  const repo = createRepo(context);
  git(repo, "switch", "--quiet", "--create", "newest");
  const environment = { ...ENVIRONMENT, GIT_COMMITTER_DATE: "2099-01-01T00:00:00Z" };
  run("git", ["commit", "--quiet", "--allow-empty", "-m", "Later"], repo, { environment });
  git(repo, "switch", "--quiet", "main");
  assert.match(look(repo).output, /^ {2}newest\n\* main$/m);
});

test("shows no colours, whatever git's settings say", (context) => {
  const repo = createBusyRepo(context);
  git(repo, "config", "color.ui", "always");
  git(repo, "config", "color.status", "always");
  assert.ok(!look(repo).output.includes("\u001b"));
});

for (const { link, target } of [
  { link: ".claude", target: "" },
  { link: ".claude/tad.json", target: "tad.json" },
]) {
  test(`doesn't show settings when ${link} is a link`, (context) => {
    const elsewhere = temporaryFolder(context);
    writeFiles(elsewhere, { "tad.json": "secret" });
    const repo = createRepo(context);
    mkdirSync(join(repo, dirname(link)), { recursive: true });
    symlinkSync(join(elsewhere, target), join(repo, link));
    const { output } = look(repo);
    assert.doesNotMatch(output, /secret/);
    assert.match(output, /^\.claude\/tad\.json is behind a link, so it isn't shown$/m);
  });
}

test("shows at most 2000 bytes of the settings", (context) => {
  const repo = createRepo(context, { ".claude/tad.json": "x".repeat(3000) });
  assert.equal(look(repo).output.match(/^x+$/m)?.[0].length, 2000);
});

for (const [place, make] of Object.entries({
  "a folder that is no git repo": temporaryFolder,
  "an empty repo": createEmptyRepo,
  "a repo without settings": createRepo,
})) {
  test(`doesn't fail or complain in ${place}`, (context) => {
    const { status, errorOutput } = look(make(context));
    assert.deepEqual({ status, errorOutput }, { status: 0, errorOutput: "" });
  });
}

test("says so where there's no git repo", (context) => {
  assert.equal(look(temporaryFolder(context)).output, "git can't read a repo here\n");
});

test("says so where there are no settings", (context) => {
  assert.match(look(createRepo(context)).output, /^no \.claude\/tad\.json$/m);
});

test('says so where the user answered "never"', (context) => {
  const repo = createRepo(context);
  writeFiles(repo, { ".git/tad-never": "" });
  assert.match(
    look(repo).output,
    /^no \.claude\/tad\.json, and the user never wants one here: don't offer it$/m,
  );
  const inCodex = look(repo, { TAD_APP: "codex" });
  assert.match(inCodex.output, /^no \.claude\/tad\.json$/m);
});

test("shows settings that are there, whatever the answer was", (context) => {
  const repo = createBusyRepo(context);
  writeFiles(repo, { ".git/tad-never": "" });
  const { output } = look(repo);
  assert.match(output, /^\{"checks":\["npm test"\]\}$/m);
  assert.doesNotMatch(output, /never wants one/);
});
