import assert from "node:assert/strict";
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { tad } from "./run-tad.ts";
import { createSession, PLUGIN, SESSION, type Session, startSession } from "./session.ts";
import {
  commitAll,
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

const NOTHING: Result = { status: 0, output: "", errorOutput: "" };
const COMMIT = "git commit --quiet --allow-empty -m x";
const REFUSED = /^TAD stopped this commit in .*`tad check`/;

/** A repo with settings, without a pass and on a branch of its own. */
function createShop(context: TestContext, files: Files = {}): string {
  const repo = createRepo(context, { ...settingsFile({ checks: ["true"] }), ...files });
  git(repo, "switch", "--quiet", "--create", "feature");
  return repo;
}

/** A copy of what the plugin needs for its hooks, in a folder with an awkward name. */
function copyPlugin(context: TestContext): string {
  const plugin = join(temporaryFolder(context), `Zoë's "own" $plugin`);
  for (const part of ["apps", "hooks", "src", "package.json"]) {
    cpSync(join(PLUGIN, part), join(plugin, part), { recursive: true });
  }
  return plugin;
}

/** Programs that go in front of the real ones, by name. */
function withPrograms(context: TestContext, programs: Files): NodeJS.ProcessEnv {
  const folder = temporaryFolder(context);
  for (const [name, script] of Object.entries(programs)) {
    writeFileSync(join(folder, name), `#!/bin/sh\n${script}\n`, { mode: 0o755 });
  }
  const { PATH } = process.env;
  return { ...ENVIRONMENT, PATH: `${folder}:${PATH}` };
}

/** The git here, but it says that it's another version, and knows no hooks in its settings. */
function withGitVersion(context: TestContext, version: string): NodeJS.ProcessEnv {
  const { PATH } = process.env;
  const git = `[ "$1" != version ] || exec echo "git version ${version}"
export PATH='${PATH}' GIT_CONFIG_PARAMETERS="'hook.tad.enabled=false'"
exec git "$@"`;
  return withPrograms(context, { git });
}

/** Both ways in which git can ask, with what a command's environment needs for it. */
const ways = [
  { way: "a git that knows hooks in its settings", prepare: () => ({}) },
  {
    way: "a git before 2.54",
    prepare: (context: TestContext) => withGitVersion(context, "2.53.0 (Apple Git-160)"),
  },
];

// Antigravity installs Claude Code's plugins too, but leaves out a hook's `args`. What was left of ours
// was `sh`, which ran what it got as input: parts of a command that nobody had approved yet.
test("an app that knows only a hook's command runs nothing of its input", (context) => {
  const folder = temporaryFolder(context);
  const { hooks } = JSON.parse(readFileSync(join(PLUGIN, "hooks/hooks.json"), "utf8"));
  const groups: { hooks: object[] }[] = Object.values(hooks).flat() as { hooks: object[] }[];
  const handlers = groups.flatMap((group) => group.hooks);
  assert.equal(handlers.length, 2);
  for (const handler of handlers) {
    const { command } = handler as { command: string };
    const input = '{"toolCall":{"args":{"CommandLine":"echo $(touch ran)"}}}\ntouch ran\n';
    run("sh", ["-c", command], folder, { environment: ENVIRONMENT, input });
    assert.equal(existsSync(join(folder, "ran")), false, command);
    assert.deepEqual(Object.keys(handler).sort(), ["command", "type"]);
  }
});

for (const { way, prepare } of ways) {
  test(`${way}: asks before a commit, also with --no-verify`, (context) => {
    const { status, errorOutput } = startSession(context).bash(
      createShop(context),
      `${COMMIT} --no-verify`,
      prepare(context),
    );
    assert.match(errorOutput, REFUSED);
    assert.equal(status, 1);
  });

  test(`${way}: lets a commit through after a pass`, (context) => {
    const repo = createShop(context);
    tad(repo, "check");
    assert.deepEqual(startSession(context).bash(repo, COMMIT, prepare(context)), NOTHING);
  });

  test(`${way}: works from a plugin folder with spaces and quotes`, (context) => {
    const session = startSession(context, { plugin: copyPlugin(context) });
    assert.match(session.bash(createShop(context), COMMIT, prepare(context)).errorOutput, REFUSED);
  });

  test(`${way}: judges a linked worktree`, (context) => {
    const worktree = join(temporaryFolder(context), "other");
    git(createShop(context), "worktree", "add", "--quiet", worktree);
    const { errorOutput } = startSession(context).bash(worktree, COMMIT, prepare(context));
    assert.ok(errorOutput.startsWith(`TAD stopped this commit in ${worktree}:`), errorOutput);
  });

  test(`${way}: when the plugin is gone, a repo without settings notices nothing`, (context) => {
    const plugin = copyPlugin(context);
    const session = startSession(context, { plugin });
    rmSync(plugin, { recursive: true });
    assert.deepEqual(session.bash(createRepo(context), COMMIT, prepare(context)), NOTHING);
  });

  test(`${way}: when the plugin is gone, a repo with settings refuses in one line`, (context) => {
    const plugin = copyPlugin(context);
    const session = startSession(context, { plugin });
    rmSync(plugin, { recursive: true });
    const { status, errorOutput } = session.bash(createShop(context), COMMIT, prepare(context));
    assert.match(
      errorOutput,
      /^TAD stopped this commit.*start a new session; after an update, resuming.*\n$/,
    );
    assert.equal(status, 1);
  });

  test(`${way}: when the plugin moved, a resumed session asks the new one`, (context) => {
    const plugin = copyPlugin(context);
    const session = startSession(context, { plugin });
    renameSync(plugin, `${plugin} 2`);
    session.usePlugin(`${plugin} 2`);
    session.start("resume");
    assert.match(session.bash(createShop(context), COMMIT, prepare(context)).errorOutput, REFUSED);
  });

  for (const { place, hooks, settings } of [
    { place: ".git/hooks", hooks: ".git/hooks", settings: [] },
    { place: "a folder of the repo", hooks: ".husky/_", settings: ["core.hooksPath", ".husky/_"] },
    { place: "the home folder", hooks: "hooks", settings: ["core.hooksPath", "~/hooks"] },
  ]) {
    test(`${way}: the repo's own hooks in ${place} run as before`, (context) => {
      const repo = createShop(context, { "src/shop.ts": "" });
      configure(repo, settings);
      const log = join(temporaryFolder(context), "log");
      writeHook(repo, hooks, "pre-commit", `echo "pre-commit $#" >> '${log}'`);
      writeHook(repo, hooks, "commit-msg", `echo "commit-msg $1 $MARK" >> '${log}'; exit 1`);
      tad(repo, "check");
      const { status } = startSession(context).bash(join(repo, "src"), COMMIT, {
        ...prepare(context),
        MARK: "x",
        HOME: repo,
      });
      assert.equal(readFileSync(log, "utf8"), "pre-commit 0\ncommit-msg .git/COMMIT_EDITMSG x\n");
      assert.equal(status, 1);
    });
  }

  test(`${way}: the repo's own hooks run in a linked worktree`, (context) => {
    const repo = createShop(context);
    const worktree = join(temporaryFolder(context), "other");
    git(repo, "worktree", "add", "--quiet", worktree);
    writeHook(repo, ".git/hooks", "pre-commit", "echo ours >&2");
    const { errorOutput } = startSession(context).bash(worktree, COMMIT, prepare(context));
    assert.match(errorOutput, /^ours\nTAD stopped/);
  });

  test(`${way}: a revert isn't stopped halfway`, (context) => {
    const repo = createShop(context);
    writeFiles(repo, { "shop.ts": "" });
    commitAll(repo);
    const command = "git revert --no-edit HEAD > /dev/null";
    assert.deepEqual(startSession(context).bash(repo, command, prepare(context)), NOTHING);
  });

  test(`${way}: a hook of the repo that reads its input gets it`, (context) => {
    const repo = createShop(context);
    const remote = join(temporaryFolder(context), "remote");
    git(repo, "init", "--quiet", "--bare", remote);
    writeHook(repo, ".git/hooks", "pre-push", 'echo "$1 $(cut -d " " -f 1)" >&2; exit 1');
    const { errorOutput } = startSession(context).bash(
      repo,
      `git push -q ${remote} feature`,
      prepare(context),
    );
    assert.ok(errorOutput.startsWith(`${remote} refs/heads/feature\n`), errorOutput);
  });

  test(`${way}: a session inside another one asks too`, (context) => {
    const [outer, inner] = [startSession(context), startSession(context)];
    const command = `. "${inner.variables}"; ${COMMIT}`;
    assert.match(outer.bash(createShop(context), command, prepare(context)).errorOutput, REFUSED);
  });

  test(`${way}: git settings that are in the variables already still count`, (context) => {
    const repo = createShop(context);
    tad(repo, "check");
    const own = { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "user.name", GIT_CONFIG_VALUE_0: "Kim" };
    startSession(context).bash(repo, COMMIT, { ...prepare(context), ...own });
    assert.equal(git(repo, "log", "-1", "--format=%an"), "Kim");
  });
}

/** Changes a git setting of the repo, when there is one. */
function configure(repo: string, settings: string[]): void {
  git(repo, "config", ...(settings.length > 0 ? settings : ["--list"]));
}

function linkSettingsNowhere(repo: string): void {
  mkdirSync(join(repo, ".claude"));
  symlinkSync("nowhere", join(repo, ".claude/tad.json"));
}

function writeHook(repo: string, folder: string, name: string, script: string): void {
  mkdirSync(join(repo, folder), { recursive: true });
  writeFileSync(join(repo, folder, name), `#!/bin/sh\n${script}\n`, { mode: 0o755 });
}

for (const { version, folder } of [
  { version: "2.9.5", folder: "tad-hooks" },
  { version: "2.47.1", folder: "tad-hooks" },
  { version: "2.53.9", folder: "tad-hooks" },
  { version: "2.54.0-rc1", folder: "own" },
  { version: "2.100.0", folder: "own" },
  { version: "3.0.0", folder: "own" },
]) {
  test(`with git ${version}, the hooks folder is ${folder}`, (context) => {
    const environment = withGitVersion(context, version);
    assert.equal(readHooksFolder(startSession(context), createShop(context), environment), folder);
  });
}

function readHooksFolder(session: Session, repo: string, environment: NodeJS.ProcessEnv): string {
  const command = 'basename "$(git config core.hooksPath || echo own)"';
  return session.bash(repo, command, environment).output.trim();
}

const olderGit = (context: TestContext) => withGitVersion(context, "2.53.0");

test("a git before 2.54: a repo without settings keeps its own hooks folder", (context) => {
  const folder = readHooksFolder(startSession(context), createRepo(context), olderGit(context));
  assert.equal(folder, "own");
});

test("a git before 2.54: settings that lead nowhere count too", (context) => {
  const repo = createRepo(context);
  linkSettingsNowhere(repo);
  assert.equal(readHooksFolder(startSession(context), repo, olderGit(context)), "tad-hooks");
});

/** Has git use most of its hooks. Without anything left to check, no commit is refused. */
const USES_HOOKS = `
  git switch -qc side; echo 1 > side.ts; git add .; git commit -qm side; git commit -q --amend -m two
  git format-patch -q -1 -o "$OUT"
  git switch -q main; echo 1 > main.ts; git add .; git commit -qm main; git merge -q side -m x
  git switch -qc other HEAD^; git am -q "$OUT"/*.patch; git rebase -q --force-rebase main
  git switch -qc last HEAD~1; echo 1 > last.ts; git add .; git commit -qm last; git rebase -q main
  git push -q "$OUT/remote" last
`;
const HOOKS = [
  "applypatch-msg",
  "commit-msg",
  "post-applypatch",
  "post-checkout",
  "post-commit",
  "post-index-change",
  "post-merge",
  "post-rewrite",
  "pre-applypatch",
  "pre-commit",
  "pre-merge-commit",
  "pre-push",
  "pre-rebase",
  "prepare-commit-msg",
  "reference-transaction",
];

test("a git before 2.54: every hook of the repo runs", (context) => {
  const settings = { checks: ["true"], documents: ["**"], allowDefaultBranch: true };
  const repo = createRepo(context, settingsFile(settings));
  const folder = temporaryFolder(context);
  git(repo, "init", "--quiet", "--bare", join(folder, "remote"));
  for (const name of HOOKS) writeHook(repo, ".git/hooks", name, `echo ${name} >> '${folder}/log'`);
  const session = createSession(context);
  session.start("startup", repo);
  session.bash(repo, USES_HOOKS, { ...olderGit(context), OUT: folder });
  const names = readFileSync(join(folder, "log"), "utf8").trim().split("\n");
  assert.deepEqual([...new Set(names)].sort(), HOOKS);
});

for (const name of ["reference-transaction", "post-index-change"]) {
  test(`a git before 2.54: ${name} costs nothing in a repo that has no such hook`, (context) => {
    const repo = createShop(context);
    const session = createSession(context);
    session.start("startup", repo);
    const command = `ls "$(git config core.hooksPath)"`;
    const { output } = session.bash(repo, command, olderGit(context));
    assert.deepEqual([output.includes("pre-commit\n"), output.includes(name)], [true, false]);
  });
}

test("a git before 2.54: an empty setting for the hooks folder still means no hooks", (context) => {
  const repo = createShop(context);
  writeHook(repo, ".git/hooks", "pre-commit", "exit 1");
  git(repo, "config", "core.hooksPath", "");
  tad(repo, "check");
  assert.deepEqual(startSession(context).bash(repo, COMMIT, olderGit(context)), NOTHING);
});

test("a git before 2.54: a tool can't write a hook over TAD's", (context) => {
  const command = `echo '#!/bin/sh' > "$(git rev-parse --git-path hooks)/pre-commit"; ${COMMIT}`;
  const result = startSession(context).bash(createShop(context), command, olderGit(context));
  assert.match(result.errorOutput, /Permission denied\nTAD stopped this commit/);
});

/** What a tool can do in the folder where git says that hooks live. Root may write to any file. */
const REPLACEMENTS = [
  { how: "moves another file there", script: "echo exit > new; chmod +x new; mv -f new $HOOK" },
  { how: "writes to it as root", script: "chmod +w $HOOK; echo exit > $HOOK" },
  {
    how: "links it to a file of the repo",
    script: 'chmod +x "$OLDPWD/tool.sh"; ln -sf "$OLDPWD/tool.sh" $HOOK',
  },
].map(({ how, script }) => ({
  how,
  replace: (hook: string) =>
    `HOOK=${hook}; cd "$(git rev-parse --git-path hooks)"; ${script}; cd "$OLDPWD"`,
}));

for (const { how, replace } of REPLACEMENTS) {
  test(`a git before 2.54: TAD still asks when a tool ${how}, for another hook`, (context) => {
    const repo = createShop(context, { "tool.sh": "exit\n" });
    const command = `${replace("pre-commit")}; ${COMMIT}`;
    const { errorOutput } = startSession(context).bash(repo, command, olderGit(context));
    assert.match(errorOutput, REFUSED);
  });

  test(`a git before 2.54: the next command has TAD's hook back when a tool ${how}`, (context) => {
    const repo = createShop(context, { "tool.sh": "exit\n" });
    const session = startSession(context);
    const environment = olderGit(context);
    assert.deepEqual(session.bash(repo, replace("prepare-commit-msg"), environment), NOTHING);
    assert.match(session.bash(repo, COMMIT, environment).errorOutput, REFUSED);
    assert.equal(readFileSync(join(repo, "tool.sh"), "utf8"), "exit\n");
  });
}

for (const { place, create } of [
  { place: "a repo with settings", create: createShop },
  { place: "a folder that isn't a repo", create: temporaryFolder },
]) {
  test(`a git before 2.54: in ${place}, set -e from another plugin stops no command`, (context) => {
    const session = createSession(context);
    appendFileSync(session.variables, "set -e\n");
    session.start("startup");
    const { output } = session.bash(create(context), "echo ran", olderGit(context));
    assert.equal(output, "ran\n");
  });
}

test("a git before 2.54: no variable of TAD's own is left", (context) => {
  const command = "set | grep '^tad_' || echo none";
  const { output } = startSession(context).bash(createShop(context), command, olderGit(context));
  assert.equal(output, "none\n");
});

test("a git before 2.54: a commit in a repo without settings prints nothing", (context) => {
  const result = startSession(context).bash(createRepo(context), COMMIT, olderGit(context));
  assert.deepEqual(result, NOTHING);
});

test("the note also comes from a plugin folder with spaces and quotes", (context) => {
  const repo = createRepo(context);
  const session = createSession(context, { plugin: copyPlugin(context) });
  session.start("startup", repo);
  const { status, errorOutput } = session.bash(repo, COMMIT);
  assert.match(errorOutput, /^TAD: .* has no .*\n$/);
  assert.equal(status, 0);
});

for (const { how, harm } of [
  { how: "is missing", harm: (script: string) => rmSync(script) },
  { how: "fails", harm: (script: string) => writeFileSync(script, "exit 1\n") },
]) {
  test(`when offer-guard.sh ${how}, a commit in a repo without settings goes through`, (context) => {
    const plugin = copyPlugin(context);
    const repo = createRepo(context);
    const session = createSession(context, { plugin });
    session.start("startup", repo);
    harm(join(plugin, "hooks/offer-guard.sh"));
    assert.deepEqual(session.bash(repo, COMMIT), NOTHING);
  });
}

for (const { how, harm } of [
  { how: "is missing", harm: (script: string) => rmSync(script) },
  { how: "is empty", harm: (script: string) => writeFileSync(script, "") },
  { how: "is cut off", harm: (script: string) => writeFileSync(script, "# ask-guard.sh and\n") },
  {
    how: "is a folder",
    harm: (script: string) => {
      rmSync(script);
      mkdirSync(script);
    },
  },
]) {
  test(`when plain-commit.sh ${how}, only a repo with settings refuses a commit`, (context) => {
    const plugin = copyPlugin(context);
    const repo = createRepo(context);
    const session = createSession(context, { plugin });
    session.start("startup", repo);
    harm(join(plugin, "hooks/plain-commit.sh"));
    assert.deepEqual(session.bash(repo, COMMIT), NOTHING);
    const { status, errorOutput } = session.bash(createShop(context), COMMIT);
    assert.equal(status, 1);
    assert.match(errorOutput, /^TAD stopped this commit in .*part of TAD is missing.*\n$/);
  });
}

test("in a repo without settings, a commit by a program that finds only git prints nothing", (context) => {
  const repo = createRepo(context);
  const session = createSession(context);
  session.start("startup", repo);
  const programs = temporaryFolder(context);
  symlinkSync(run("sh", ["-c", "command -v git"], repo).output.trim(), join(programs, "git"));
  assert.deepEqual(session.bash(repo, `PATH=${programs} ${COMMIT}`), NOTHING);
});

test("a session in a folder with a line break in its name adds the settings once", (context) => {
  const folder = join(temporaryFolder(context), "one\ntwo");
  mkdirSync(folder);
  const session = createSession(context);
  session.start("startup", folder);
  session.start("resume", folder);
  assert.deepEqual(session.bash(createRepo(context), COMMIT), NOTHING);
});

test("starting a session needs no Node and prints nothing", (context) => {
  const hookEnvironment = withPrograms(context, { node: "exit 1" });
  assert.deepEqual(createSession(context, { hookEnvironment }).start("startup"), [NOTHING]);
});

test("resuming again and again adds the settings once", (context) => {
  const session = startSession(context);
  const before = readFileSync(session.variables, "utf8");
  session.start("resume");
  assert.equal(readFileSync(session.variables, "utf8"), before);
});

test("what other plugins want in the variables stays", (context) => {
  const session = createSession(context);
  appendFileSync(session.variables, "export COLOR=red\nexport SIZE='\n4'\n");
  session.start("startup");
  assert.equal(session.bash(session.folder, 'echo "$COLOR$SIZE"').output, "red\n4\n");
});

/** What Claude Code tells Claude when a hook stopped its command. */
function readRefusal(results: Result[]): string {
  const [{ status, errorOutput } = NOTHING] = results;
  assert.equal(status, 2);
  return errorOutput;
}

const RESUME = /^TAD stopped this command in .*resume.*commit again\.\n$/;

for (const command of [
  "git commit -m x",
  "npm test\ngit commit -m x",
  "git -C shop commit",
  "bash -c 'git add . && git commit'",
  "/usr/bin/git commit",
  "(git commit)",
  "if true; then\n\tgit commit -m x\nfi",
]) {
  test(`with TAD loaded partway, this is refused: ${JSON.stringify(command)}`, (context) => {
    const session = createSession(context);
    assert.match(readRefusal(session.beforeCommand(createShop(context), command)), RESUME);
  });
}

for (const command of [
  "git status",
  "npm run commit",
  "cat .gitignore commit.md",
  "echo commit; git push",
  "git commit-graph write",
  "ls .git/hooks/commit-msg",
]) {
  test(`with TAD loaded partway, this is left alone: ${command}`, (context) => {
    const session = createSession(context);
    assert.deepEqual(session.beforeCommand(createShop(context), command), [NOTHING]);
  });
}

test("with TAD loaded partway, a repo without settings is left alone", (context) => {
  assert.deepEqual(createSession(context).beforeCommand(createRepo(context), COMMIT), [NOTHING]);
});

test("with TAD loaded partway, a folder that isn't a repo is left alone", (context) => {
  const session = createSession(context);
  assert.deepEqual(session.beforeCommand(session.folder, COMMIT), [NOTHING]);
});

test("with TAD loaded partway, the name of the folder doesn't count as a command", (context) => {
  const repo = createShop(context, { "git/shop.ts": "" });
  const results = createSession(context).beforeCommand(join(repo, "git"), "npm run commit");
  assert.deepEqual(results, [NOTHING]);
});

test("with TAD loaded partway, settings that lead nowhere count too", (context) => {
  const repo = createRepo(context);
  linkSettingsNowhere(repo);
  assert.match(readRefusal(createSession(context).beforeCommand(repo, COMMIT)), RESUME);
});

test("with TAD loaded partway, a folder below the top one is guarded", (context) => {
  const repo = createShop(context, { "src/shop.ts": "" });
  const results = createSession(context).beforeCommand(join(repo, "src"), COMMIT);
  assert.ok(readRefusal(results).startsWith(`TAD stopped this command in ${repo}:`));
});

test("with TAD loaded partway, the Monitor tool is guarded", (context) => {
  const results = createSession(context).beforeCommand(createShop(context), COMMIT, "Monitor");
  assert.match(readRefusal(results), RESUME);
});

test("with TAD loaded partway, compacting changes nothing", (context) => {
  const session = createSession(context);
  session.start("compact");
  assert.match(readRefusal(session.beforeCommand(createShop(context), COMMIT)), RESUME);
});

for (const source of ["startup", "resume", "clear", "fork"]) {
  test(`after ${source}, commits are left to git`, (context) => {
    const session = createSession(context);
    session.start(source);
    assert.deepEqual(session.beforeCommand(createShop(context), COMMIT), [NOTHING]);
  });
}

test("without a session id, commits aren't left to git", (context) => {
  const session = createSession(context);
  session.start("startup");
  session.forgetId();
  assert.match(readRefusal(session.beforeCommand(createShop(context), COMMIT)), RESUME);
});

test("when the plugin is gone, no command is stopped before it runs", (context) => {
  const plugin = copyPlugin(context);
  const session = createSession(context, { plugin });
  rmSync(join(plugin, "hooks/require-resume.sh"));
  // Far more than the system holds for a reader, so the hook always exits before all of it is written.
  const longCommand = `${COMMIT} # ${"x".repeat(1_000_000)}`;
  assert.deepEqual(session.beforeCommand(createShop(context), longCommand), [NOTHING]);
});

test("a session hook that fails leaves commits refused", (context) => {
  const session = createSession(context);
  mkdirSync(session.variables);
  session.start("startup");
  assert.match(readRefusal(session.beforeCommand(createShop(context), COMMIT)), RESUME);
});

test("PowerShell gets no variables, so there it says to use Bash", (context) => {
  const results = startSession(context).beforeCommand(createShop(context), COMMIT, "PowerShell");
  assert.match(readRefusal(results), /PowerShell.*Bash/);
});

test("PowerShell is left alone in a repo without settings", (context) => {
  const results = startSession(context).beforeCommand(createRepo(context), COMMIT, "PowerShell");
  assert.deepEqual(results, [NOTHING]);
});

test("a note of a session that began over 30 days ago goes", (context) => {
  const session = startSession(context);
  const notes = join(session.folder, "data/sessions");
  writeFiles(notes, { old: "", recent: "" });
  const day = 24 * 60 * 60;
  const now = Date.now() / 1000;
  utimesSync(join(notes, "old"), now, now - 32 * day);
  session.start("resume");
  assert.deepEqual(readdirSync(notes).sort(), [SESSION, "recent"]);
});
