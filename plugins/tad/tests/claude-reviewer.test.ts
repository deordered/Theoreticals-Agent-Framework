import assert from "node:assert/strict";
import { chmodSync, existsSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { ASK_FOR_CLAUDE, describeAfterClaude, describeNext } from "../apps/codex/advice.ts";
import {
  describeChange,
  findClaude,
  readEffort,
  readInstructions,
  reviewWithClaude,
} from "../src/claude-reviewer.ts";
import { PROGRAM } from "./run-tad.ts";
import { PLUGIN } from "./session.ts";
import {
  commitAll,
  createEmptyRepo,
  createRepo,
  ENVIRONMENT,
  git,
  run,
  temporaryFolder,
  writeFiles,
} from "./temporary-repo.ts";

const { PATH = "" } = ENVIRONMENT;
const EMPTY_COMMIT = ["commit", "--quiet", "--allow-empty", "--message", "More"];
const REVIEWER = join(PLUGIN, "agents/reviewer.md");

function writeProgram(file: string, text = "#!/bin/sh\n"): string {
  writeFileSync(file, text);
  chmodSync(file, 0o755);
  return file;
}

/** A stand-in for Claude Code. It notes what it was given, and then does what `script` says. */
function createReviewer(context: TestContext, script: string) {
  const folder = temporaryFolder(context);
  const seen = join(folder, "seen.json");
  const command = writeProgram(
    join(folder, "reviewer"),
    `#!${process.execPath}
const { readFileSync, writeFileSync } = require("node:fs");
const input = readFileSync(0, "utf8");
writeFileSync(${JSON.stringify(seen)}, JSON.stringify({ args: process.argv.slice(2), input, cwd: process.cwd() }));
${script}`,
  );
  const found = { command, path: PATH };
  return { found, read: () => JSON.parse(readFileSync(seen, "utf8")) };
}

test("finds your Claude Code, and none that the repo brings", (context) => {
  const repo = createRepo(context);
  const [yours, linked, unfinished] = [1, 2, 3].map(() => temporaryFolder(context)) as [
    string,
    string,
    string,
  ];
  const planted = writeProgram(join(repo, "claude"));
  symlinkSync(planted, join(linked, "claude"));
  writeFileSync(join(unfinished, "claude"), "");
  // The repo's main folder can bring one too, for a worktree elsewhere.
  const worktree = join(temporaryFolder(context), "worktree");
  git(repo, "worktree", "add", "--quiet", worktree);
  for (const root of [repo, worktree]) {
    const path = ["", ".", repo, linked, unfinished];
    assert.equal(findClaude(root, { PATH: path.join(":") }), null);
    const command = writeProgram(join(yours, "claude"));
    // A script of that name can look for the next one, so it gets no folder of the repo.
    const own = [linked, unfinished, yours].join(":");
    assert.deepEqual(findClaude(root, { PATH: [...path, yours].join(":") }), {
      command,
      path: own,
    });
  }
});

test("a reviewer without commands gets a text that asks for none", () => {
  const text = readInstructions(REVIEWER);
  assert.match(text, /^You review a change[\s\S]*You can't run commands/);
  assert.doesNotMatch(text, /git status|git log|Run the repo's tests|---/);
});

test("the change is all that's newer than the default branch, committed or not", (context) => {
  const repo = createRepo(context);
  assert.throws(() => describeChange(repo), /nothing is uncommitted/);
  git(repo, "switch", "--quiet", "--create", "work");
  writeFiles(repo, { "shop.ts": "closed\n" });
  commitAll(repo);
  writeFiles(repo, { "cart.ts": "cart\n", "new/note.ts": "note\n" });
  git(repo, "add", "cart.ts");
  // A repo's own program for diffs mustn't run.
  const trace = join(temporaryFolder(context), "ran");
  git(repo, "config", "diff.external", `touch ${trace} #`);
  const { commits, description } = describeChange(repo);
  assert.equal(commits, 1);
  for (const part of ["-open\n+closed", "+cart", "new/note.ts"]) {
    assert.ok(description.includes(part), part);
  }
  assert.ok(!existsSync(trace));
});

test("on the default branch, the change starts at what's pushed, or at the commit you name", (context) => {
  const repo = createRepo(context);
  const first = git(repo, "rev-parse", "HEAD");
  writeFiles(repo, { "shop.ts": "closed\n" });
  commitAll(repo);
  assert.throws(() => describeChange(repo), /nothing is uncommitted/);
  assert.equal(describeChange(repo, first).commits, 1);
  git(repo, "update-ref", "refs/remotes/origin/main", first);
  assert.equal(describeChange(repo).commits, 1);
});

test("a repo without a commit says so", (context) => {
  const repo = createEmptyRepo(context, { "shop.ts": "open\n" });
  assert.throws(() => describeChange(repo), /no commit yet/);
});

test("without a known start, nothing is reviewed instead of a part", (context) => {
  const repo = createRepo(context);
  git(repo, "branch", "--move", "main", "develop");
  writeFiles(repo, { "shop.ts": "closed\n" });
  assert.throws(() => describeChange(repo), /can't tell where this branch started/);
  assert.throws(() => describeChange(repo, "--output=x"), /no commit --output=x/);
});

test("no settings of yours or the repo's hide a part of the change", (context) => {
  const inner = createRepo(context);
  const repo = createRepo(context);
  git(repo, "-c", "protocol.file.allow=always", "submodule", "--quiet", "add", inner, "inner");
  git(repo, "config", "--file", ".gitmodules", "submodule.inner.ignore", "all");
  commitAll(repo);
  git(repo, "config", "status.showUntrackedFiles", "no");
  git(repo, "config", "color.ui", "always");
  git(repo, "config", "log.showSignature", "true");
  git(join(repo, "inner"), "-c", "user.name=x", "-c", "user.email=x@y", ...EMPTY_COMMIT);
  assert.match(describeChange(repo).description, /\+Subproject commit/);
  // This one would show the files in it, and run its programs.
  git(repo, "config", "diff.submodule", "diff");
  assert.match(describeChange(repo).description, /\+Subproject commit/);
  // The repo around a submodule can bring a program too.
  writeProgram(join(repo, "claude"));
  assert.equal(findClaude(join(repo, "inner"), { PATH: repo }), null);
  git(repo, "submodule", "--quiet", "update");
  writeFiles(repo, { "new.ts": "new\n" });
  const { description } = describeChange(repo);
  assert.match(description, /^\tnew\.ts$/m);
});

test("secrets in .env files stay here, and only their names go along", (context) => {
  const repo = createRepo(context, { ".env": "KEY=old\n", "shop.ts": "open\n" });
  writeFiles(repo, {
    ".env": "KEY=heron\n",
    "app/.env.local": "KEY=heron\n",
    "app/.env.d/key": "KEY=heron\n",
    "app/shop.env": "KEY=heron\n",
    "app/.ENV": "KEY=heron\n",
    "prod.env.local": "KEY=heron\n",
    "prod.env/key": "KEY=heron\n",
    "shop.ts": "closed\n",
  });
  git(repo, "add", "--all");
  const { description, hidden } = describeChange(repo);
  assert.equal(hidden.length, 7);
  assert.match(description, /\+closed/);
  assert.match(
    description,
    /hold secrets.*\n\.env\napp\/\.ENV\napp\/\.env\.d\/key\napp\/\.env\.local\napp\/shop\.env\nprod\.env\.local\nprod\.env\/key/,
  );
  assert.doesNotMatch(description, /KEY/);
});

test("Claude gets the brief and the change, and can only read", (context) => {
  const repo = createRepo(context);
  writeFiles(repo, { "shop.ts": "closed\n" });
  const modelUsage = { small: { outputTokens: 9 }, large: { outputTokens: 800 } };
  const answer = { subtype: "success", result: "No findings.\n", is_error: false, modelUsage };
  const reviewer = createReviewer(
    context,
    `console.log(${JSON.stringify(JSON.stringify(answer))})`,
  );
  const review = reviewWithClaude(reviewer.found, repo, {
    instructions: "Review",
    brief: "Close",
  });
  assert.deepEqual(review, {
    report: "No findings.",
    model: "large",
    start: git(repo, "rev-parse", "HEAD"),
    commits: 0,
    hidden: [],
  });
  const { args, input, cwd } = reviewer.read();
  assert.equal(cwd, repo);
  assert.match(input, /^Close\n\nWhat git says:[\s\S]*\+closed/);
  assert.equal(args[args.indexOf("--tools") + 1], "Read,Grep,Glob");
  for (const files of ["**/.env*", "**/.ENV*"]) assert.ok(args.includes(`Read(${files})`), files);
  assert.deepEqual(Object.keys(JSON.parse(args[args.indexOf("--settings") + 1] ?? "")), [
    "env",
    "modelSettings",
  ]);
  assert.ok(!args.includes("--effort"));
  for (const option of ["--restricted", "--safe-mode", "--strict-mcp-config", "dontAsk"]) {
    assert.ok(args.includes(option), option);
  }
});

test("Claude reviews at the effort you saved, and gets nothing else from your settings", (context) => {
  const folder = temporaryFolder(context);
  const readFrom = (text: string) => {
    writeFiles(folder, { "settings.json": text });
    return readEffort({ CLAUDE_CONFIG_DIR: folder });
  };
  const settings = {
    env: { CLAUDE_CODE_EFFORT_LEVEL: "max", API_KEY: "heron" },
    permissions: { allow: ["Bash"] },
    modelSettings: { opus: { effortLevel: "high", autoCompactWindow: 9 }, sonnet: {} },
  };
  assert.deepEqual(readFrom(JSON.stringify(settings)), {
    env: { CLAUDE_CODE_EFFORT_LEVEL: "max" },
    modelSettings: { opus: { effortLevel: "high" } },
  });
  for (const text of [
    "{}",
    "null",
    "{ broken",
    '{ "env": null, "modelSettings": { "opus": null } }',
  ]) {
    assert.deepEqual(readFrom(text), { env: {}, modelSettings: {} }, text);
  }
  assert.deepEqual(readEffort({ CLAUDE_CONFIG_DIR: join(folder, "none") }), {
    env: {},
    modelSettings: {},
  });
});

test("nothing in TAD sets an effort of its own", () => {
  const files = [
    "skills/start-work/SKILL.md",
    "agents/reviewer.md",
    "codex/skills/start-work/SKILL.md",
  ];
  for (const file of files) {
    const [, frontmatter = ""] = readFileSync(join(PLUGIN, file), "utf8").split(/^---\n/m);
    assert.match(frontmatter, /^name: /m, file);
    assert.doesNotMatch(frontmatter, /effort/i, file);
  }
});

const say = (answer: object) =>
  `console.log(${JSON.stringify(JSON.stringify({ subtype: "success", ...answer }))})`;

test("a review that failed is none", (context) => {
  const repo = createRepo(context);
  writeFiles(repo, { "shop.ts": "closed\n" });
  const failures: [script: string, problem: RegExp][] = [
    [say({ result: "Not signed in", is_error: true }), /Not signed in/],
    [say({ result: " " }), /exit code 0/],
    [say({ result: "Half", stop_reason: "max_tokens" }), /Half/],
    [say({ result: "Broke off", subtype: "error_during_execution" }), /Broke off/],
    [`${say({ result: "Fine" })}; process.exitCode = 1`, /Fine/],
    ['console.log("No such option"); process.exitCode = 1', /No such option/],
    ['console.error("Crashed"); process.exitCode = 1', /Crashed/],
  ];
  for (const [script, problem] of failures) {
    const { found } = createReviewer(context, script);
    const brief = { instructions: "Review", brief: "Close" };
    assert.throws(() => reviewWithClaude(found, repo, brief), problem);
  }
});

test("`tad reviewer claude` says when nothing was reviewed", (context) => {
  const { status, errorOutput } = run(PROGRAM, ["reviewer", "claude"], temporaryFolder(context));
  assert.equal(status, 1);
  assert.match(errorOutput, /Claude reviewed nothing: .*git repo[\s\S]*take the helper/);
});

test("the question about Claude comes only where Claude Code is", (context) => {
  const repo = createRepo(context);
  writeFiles(repo, { "shop.ts": "closed\n" });
  assert.ok(describeNext(repo, true).includes(ASK_FOR_CLAUDE));
  assert.doesNotMatch(describeNext(repo, false), /Claude/);
});

test("after Claude's review, the commit gets its own question, if there is one to make", (context) => {
  const repo = createRepo(context);
  assert.doesNotMatch(describeAfterClaude(repo), /May I commit/);
  writeFiles(repo, { "shop.ts": "closed\n" });
  assert.match(describeAfterClaude(repo), /^May I commit this change now\?$/m);
});

test("the question about Claude says where your code goes, in the rules too", () => {
  const [question = ""] = ASK_FOR_CLAUDE.match(/^May Claude .*$/m) ?? [];
  assert.match(question, /go to Anthropic/);
  const rules = readFileSync(join(PLUGIN, "codex/skills/start-work/SKILL.md"), "utf8");
  assert.ok(rules.includes(`"${question}"`));
});
