import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
  chmodSync,
  cpSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { text } from "node:stream/consumers";
import { type TestContext, test } from "node:test";
import { OTHER_WORDS } from "./codex-words.ts";
import { PLUGIN, SESSION } from "./session.ts";
import {
  createRepo,
  ENVIRONMENT,
  git,
  type Result,
  run,
  settingsFile,
  temporaryFolder,
} from "./temporary-repo.ts";

const readJson = (file: string) => JSON.parse(readFileSync(join(PLUGIN, file), "utf8"));
const manifest = readJson(".codex-plugin/plugin.json");
const { PreToolUse, ...otherEvents } = readJson(manifest.hooks).hooks;
const [{ matcher, hooks }] = PreToolUse;

const COMMIT = "git commit --quiet --allow-empty -m x";
const REFUSED = /^TAD stopped this commit in .*`tad check`/;

/** A stand-in for a Codex session. It runs the hook, and then the command that the hook gives. */
function createCodex(context: TestContext, plugin = PLUGIN) {
  const data = join(temporaryFolder(context), "Zoë's data");
  const environment = { ...ENVIRONMENT, PLUGIN_ROOT: plugin, PLUGIN_DATA: data };
  const describe = (cwd: string, input: object, session = SESSION) =>
    JSON.stringify({ session_id: session, cwd, tool_name: "Bash", tool_input: input });
  function runHook(cwd: string, input: object, more = {}, session = SESSION, from = cwd): Result {
    return run("sh", ["-c", hooks[0].command], from, {
      environment: { ...environment, ...more },
      input: describe(cwd, input, session),
    });
  }
  /** Leaves the hook running, and gives what it prints. */
  function startHook(cwd: string, input: object): Promise<string> {
    const child = spawn("sh", ["-c", hooks[0].command], { cwd, env: environment });
    child.stdin.end(describe(cwd, input));
    return text(child.stdout);
  }
  function rewrite(cwd: string, command: string) {
    const { output } = runHook(cwd, { command });
    return JSON.parse(output).hookSpecificOutput;
  }
  return {
    data,
    list: () => readdirSync(join(data, "shell")).sort(),
    runHook,
    startHook,
    rewrite,
    bash: (cwd: string, command: string) =>
      run("bash", ["-c", rewrite(cwd, command).updatedInput.command], cwd),
  };
}

function createShop(context: TestContext): string {
  const repo = createRepo(context, settingsFile({ checks: ["true"] }));
  git(repo, "switch", "--quiet", "--create", "feature");
  return repo;
}

// Codex ignores `args` in Claude Code's hooks.json, so `sh` would run what it gets as input: the
// commands that a model wrote, outside the sandbox.
test("Codex loads hooks of its own, whose whole command is in one text", () => {
  assert.equal(manifest.hooks, "./codex/hooks.json");
  assert.deepEqual(otherEvents, {});
  assert.equal(matcher, "Bash");
  assert.deepEqual(Object.keys(hooks[0]).sort(), ["command", "timeout", "type"]);
});

test("both apps see the same version", () => {
  assert.equal(manifest.version, readJson(".claude-plugin/plugin.json").version);
});

test("in Codex, git refuses an unchecked commit and allows a checked one", (context) => {
  const codex = createCodex(context);
  const repo = createShop(context);
  const { status, errorOutput } = codex.bash(repo, COMMIT);
  assert.match(errorOutput, REFUSED);
  assert.equal(status, 1);
  assert.equal(codex.bash(repo, `tad check && ${COMMIT}`).status, 0);
});

test("in Codex, the guard holds in every shape of command", (context) => {
  const codex = createCodex(context);
  const repo = createShop(context);
  for (const command of [
    `sleep 0 & ${COMMIT}`,
    `# save it\n${COMMIT}`,
    `(${COMMIT})`,
    `true | ${COMMIT}`,
    `bash -c '${COMMIT}'`,
    `cat <<'END'\ntext\nEND\n${COMMIT}`,
  ]) {
    assert.match(codex.bash(repo, command).errorOutput, REFUSED, command);
  }
});

test("in Codex, a repo without settings notices nothing", (context) => {
  const result = createCodex(context).bash(createRepo(context), COMMIT);
  assert.deepEqual(result, { status: 0, output: "", errorOutput: "" });
});

test("the command stays as it is, after a line that stops it when the file can't be read", (context) => {
  const codex = createCodex(context);
  const { permissionDecision, updatedInput } = codex.rewrite("/", "echo hi &\n");
  assert.equal(permissionDecision, "allow");
  assert.match(updatedInput.command, /^\. '[^\n]+\.sh' \|\| exit\necho hi &\n$/);
  rmSync(codex.data, { recursive: true });
  const { status, output } = run("bash", ["-c", updatedInput.command], "/");
  assert.notEqual(status, 0);
  assert.equal(output, "");
});

test("two first commands at once both get the variables", async (context) => {
  const codex = createCodex(context);
  const repo = createShop(context);
  const results = await Promise.all(
    [1, 2, 3, 4].map(() => codex.startHook(repo, { command: COMMIT })),
  );
  const commands = results.map((text) => JSON.parse(text).hookSpecificOutput.updatedInput.command);
  assert.equal(new Set(commands).size, 1);
  assert.match(run("bash", ["-c", commands[0]], repo).errorOutput, REFUSED);
  assert.equal(codex.list().length, 2);
});

test("commands of one session share a file, and an updated plugin gets a new one", (context) => {
  const updated = join(temporaryFolder(context), "9.9.9");
  cpSync(PLUGIN, updated, { recursive: true });
  const codex = createCodex(context);
  codex.rewrite("/", "ls");
  const files = codex.list();
  codex.rewrite("/", "ls");
  assert.deepEqual(codex.list(), files);
  const { output } = codex.runHook("/", { command: "ls" }, { PLUGIN_ROOT: updated });
  assert.match(JSON.parse(output).hookSpecificOutput.updatedInput.command, /-9\.9\.9\.sh'/);
});

test("a new session removes what sessions left over 30 days ago", (context) => {
  const codex = createCodex(context);
  codex.rewrite("/", "ls");
  const old = codex.list();
  const longAgo = new Date(Date.now() - 31 * 24 * 60 * 60 * 1000);
  for (const name of old) utimesSync(join(codex.data, "shell", name), longAgo, longAgo);
  codex.runHook("/", { command: "ls" }, {}, "second");
  codex.runHook("/", { command: "ls" }, {}, "third");
  assert.deepEqual(
    new Set(codex.list().map((name) => name.split("-")[0])),
    new Set(["second", "third"]),
  );
});

function withOldNode(context: TestContext): NodeJS.ProcessEnv {
  const folder = temporaryFolder(context);
  writeFileSync(join(folder, "node"), "#!/bin/sh\necho v22.1.0\n", { mode: 0o755 });
  const { PATH } = process.env;
  return { PATH: `${folder}:${PATH}` };
}

type Prepare = (context: TestContext) => NodeJS.ProcessEnv;
/** Each way in which the hook can fail, with what it says. */
const failures: [way: string, prepare: Prepare, says: RegExp, session?: string][] = [
  ["without a folder for data", () => ({ PLUGIN_DATA: "" }), /: Codex gave no folder for data$/m],
  ["with an odd session id", () => ({}), /: Codex gave no session id$/m, "../x"],
  ["with an older Node", withOldNode, /needs Node 24 or later, and found v22/],
];

for (const [way, prepare, message, session] of failures) {
  test(`${way}, only a repo with settings stops the command`, (context) => {
    const codex = createCodex(context);
    const environment = prepare(context);
    const guarded = codex.runHook(createShop(context), { command: "ls" }, environment, session);
    assert.match(guarded.errorOutput, message);
    assert.equal(guarded.status, 2);
    const other = codex.runHook(createRepo(context), { command: "ls" }, environment, session);
    assert.deepEqual([other.status, other.output], [1, ""]);
  });
}

test("a failing hook looks at the folder that the command runs in", (context) => {
  const { runHook } = createCodex(context);
  const without = { PLUGIN_DATA: "" };
  assert.equal(runHook(createShop(context), { command: "ls" }, without, SESSION, "/").status, 2);
});

/** The rules of a skill, without its fields. */
function readRules(file: string): string {
  const [, , body = ""] = readFileSync(join(PLUGIN, file), "utf8").split(/^---\n/m);
  return body.trim();
}

const codexRules = readRules("codex/skills/start-work/SKILL.md");

test("Codex's rules are Claude Code's, word for word, but for the listed words", () => {
  let expected = readRules("skills/start-work/SKILL.md");
  for (const [claude, codex] of OTHER_WORDS) {
    assert.equal(expected.split(claude).length, 2, `once in Claude Code's rules: ${claude}`);
    expected = expected.replace(claude, () => codex);
  }
  assert.equal(codexRules, expected);
});

test("Codex's rules name none of Claude Code's tools", () => {
  assert.doesNotMatch(codexRules, /AskUserQuestion|TaskCreate|subagent_type|CLAUDE|Sonnet|Opus/);
});

test("only you can start it in Codex", () => {
  const settings = readFileSync(
    join(PLUGIN, manifest.skills, "start-work/agents/openai.yaml"),
    "utf8",
  );
  assert.equal(settings, "policy:\n  allow_implicit_invocation: false\n");
});

test("in Codex, `tad` shows where the repo stands and what a reviewer does", (context) => {
  const codex = createCodex(context);
  const repo = createRepo(context);
  const { output } = codex.bash(repo, "tad look");
  assert.match(output, /^[0-9a-f]+ Save$/m);
  assert.match(output, /before any commit\n.*waits for a review/);
  assert.match(codex.bash(repo, "tad reviewer").output, /^You review a change in this repo/);
});

test("in Codex, `tad` repeats a rule at the moment it counts", (context) => {
  const codex = createCodex(context);
  const repo = createShop(context);
  const check = () => codex.bash(repo, "tad check").output;
  assert.match(check(), /no change since the last commit/);
  assert.doesNotMatch(check(), /names every risk/);
  writeFileSync(join(repo, "shop.ts"), "closed\n");
  assert.match(codex.bash(repo, "tad reviewer").output, /After the third review, repair nothing/);
  assert.match(check(), /names every risk/);
  // You can have told git not to name new files.
  rmSync(join(repo, "shop.ts"));
  git(repo, "config", "status.showUntrackedFiles", "no");
  writeFileSync(join(repo, "refund.ts"), "refund\n");
  assert.doesNotMatch(check(), /no change since/);
  // Commits of the branch can still wait for a review.
  git(repo, "add", "refund.ts");
  git(repo, "commit", "--quiet", "--no-verify", "-m", "Refund");
  assert.match(check(), /no change since[\s\S]*names every risk/);
  assert.doesNotMatch(run(join(PLUGIN, "bin/tad"), ["check"], repo).output, /names every risk/);
});

test("in Codex, `tad` says when its sandbox can be why a check failed", (context) => {
  const codex = createCodex(context);
  const repo = createRepo(context, settingsFile({ checks: ["false"] }));
  // Codex sets this for approved commands outside its sandbox too.
  const tad = (name: string) => `CODEX_SANDBOX_NETWORK_DISABLED=1 tad ${name}`;
  assert.doesNotMatch(codex.bash(repo, tad("check")).output, /require_escalated/);
  chmodSync(join(repo, ".git"), 0o555);
  const [check, look, claude] = ["check", "look", "reviewer claude"].map((name) =>
    codex.bash(repo, tad(name)),
  );
  chmodSync(join(repo, ".git"), 0o755);
  assert.match(check?.output ?? "", /require_escalated/);
  assert.match(look?.output ?? "", /Codex's sandbox is on/);
  assert.match(claude?.errorOutput ?? "", /nothing: .*sandbox/);
});

test("in Codex, `tad look` leads back to the rules after compaction", (context) => {
  const { output } = createCodex(context).bash(createRepo(context), "tad look");
  const [, file = ""] = output.match(/as after compaction, .*: (\/.*)$/m) ?? [];
  assert.equal(
    readFileSync(file, "utf8")
      .split(/^---\n/m)[2]
      ?.trim(),
    codexRules,
  );
});

test("in Codex, `tad check` asks for the review once the last step of a plan is ticked", (context) => {
  const codex = createCodex(context);
  const settings = settingsFile({ checks: ["true"] });
  const repo = createRepo(context, { ...settings, "docs/plans/shop.md": "- [ ] 1\n- [ ] 2\n" });
  const check = (plan: string) => {
    writeFileSync(join(repo, "docs/plans/shop.md"), plan);
    return codex.bash(repo, "tad check").output;
  };
  assert.doesNotMatch(check("- [x] 1\n- [ ] 2\n"), /last step/);
  assert.match(check("- [x] 1\n- [x] 2\n"), /last step of a plan.*a review of everything/);
});

test("in Codex's sandbox, a pass that can't be recorded is still one", (context) => {
  const codex = createCodex(context);
  const repo = createShop(context);
  const git = join(repo, ".git");
  writeFileSync(join(repo, "shop.ts"), "closed\n");
  chmodSync(git, 0o555);
  const { status, output } = codex.bash(repo, "tad check");
  const outsideCodex = run(join(PLUGIN, "bin/tad"), ["check"], repo);
  chmodSync(git, 0o755);
  assert.equal(status, 0);
  assert.match(output, /Don't run it only to record this[\s\S]*names every risk/);
  assert.equal(outsideCodex.status, 1);
  const { errorOutput } = codex.bash(repo, COMMIT);
  assert.match(errorOutput, REFUSED);
  // Else a pass in the sandbox and this refusal take turns forever.
  assert.match(errorOutput, /one command, with .*`tad check && git add <files> && git commit`/);
});

test("in Codex, a new plan whose steps are all ticked is finished too", (context) => {
  const codex = createCodex(context);
  const repo = createShop(context);
  const plans = join(repo, "docs/plans");
  mkdirSync(plans, { recursive: true });
  writeFileSync(join(plans, "shop.md"), "- [x] 1\n- [ ] 2\n");
  assert.doesNotMatch(codex.bash(repo, "tad check").output, /last step/);
  writeFileSync(join(plans, "shop.md"), "- [x] 1\n- [x] 2\n");
  assert.match(codex.bash(repo, "tad check").output, /last step/);
  git(repo, "add", "docs");
  assert.match(codex.bash(repo, "tad check").output, /last step/);
});

test("in Codex, a document that can't be read doesn't fail the check", (context) => {
  const repo = createRepo(context, {
    ...settingsFile({ checks: ["true"] }),
    "NOTES.md": "- [ ] 1\n",
  });
  rmSync(join(repo, "NOTES.md"));
  symlinkSync(".", join(repo, "NOTES.md"));
  assert.equal(createCodex(context).bash(repo, "tad check").status, 0);
});

test("in Codex, `tad fails` takes a whole command in quotes", (context) => {
  const codex = createCodex(context);
  const repo = createRepo(context);
  const fails = (command: string) => codex.bash(repo, `tad fails '${command}'`);
  assert.equal(fails("X=1 && exit $X").status, 0);
  assert.match(fails("no-such-program x").output, /may never have run/);
  // A program can have a space in its name.
  writeFileSync(join(repo, "my test"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  assert.equal(fails("./my test").status, 0);
});

test("in Codex, `tad look` warns of ticks that may be wrong, and names skipped tests", (context) => {
  const codex = createCodex(context);
  const plan = "- [x] One\n- [ ] Two\n";
  const repo = createRepo(context, {
    "docs/plans/shop.md": plan,
    "shop.test.ts": 'test("sells", () => {});\ntest.skip("refunds", () => {});\n',
  });
  const { output } = codex.bash(repo, "tad look");
  assert.match(output, /A ticked step isn't proof/);
  assert.match(output, /^shop\.test\.ts:2:test\.skip\("refunds"/m);
  // A file full of words that look like it mustn't hide a test.
  writeFileSync(join(repo, "labels.ts"), `${`skip: "${"x".repeat(900)}"\n`.repeat(25)}`);
  const full = codex.bash(repo, "tad look").output;
  assert.match(full, /^shop\.test\.ts:2:test\.skip\("refunds"/m);
  assert.match(full, /^and 6 more lines$/m);
  assert.ok(full.length < 9000);
  writeFileSync(join(repo, "docs/plans/shop.md"), plan.replace("[ ]", "[x]"));
  assert.doesNotMatch(codex.bash(repo, "tad look").output, /ticked step isn't/);
});
