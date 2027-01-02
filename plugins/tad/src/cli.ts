import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { OtherApp } from "../apps/app.ts";
import { findApp } from "../apps/find-app.ts";
import { type CheckResult, runChecks, UnrecordedPass } from "./checks.ts";
import { findClaude, readInstructions, reviewWithClaude } from "./claude-reviewer.ts";
import { canRecord, findRoot, isNeverWanted } from "./git.ts";
import { describeReport } from "./report.ts";
import { runCommand } from "./run-command.ts";
import { loadSettings, SETTINGS_FILE, type Settings } from "./settings.ts";
import { describeHalfDone } from "./unfinished.ts";

const USAGE = `Usage: tad check [--all]
       tad fails <command>
       tad look
       tad report <topic>
       tad reviewer
       tad reviewer claude [<commit>] < <brief>

check runs the checks in ${SETTINGS_FILE} and records that exactly these files passed.
It skips a check whose files are as it last passed them. check --all runs every check.
fails runs a new test before the change. It exits with 0 only if the test fails.
look shows where the repo stands, and reviewer what a reviewer has to do. Codex needs these two.
report prints how to write a report for another session and send it. It writes and sends nothing.
reviewer claude has Claude Code review the change there, or all after a commit. Your code then goes
to Anthropic.`;

const PLUGIN = dirname(import.meta.dirname);
const REVIEWER = join(PLUGIN, "agents/reviewer.md");

/** How many changed files are named. */
const NAMED_FILES = 20;

/** From here on, a shell means that a program couldn't start, or that a signal stopped it. */
const NEVER_FINISHED = 126;

const { TAD_APP } = process.env;
const app = findApp(TAD_APP);

/** Runs the command and returns its exit code. */
export function main([name, ...args]: string[]): number {
  const [program, ...programArgs] = args;
  try {
    const runsAll = program === "--all" && programArgs.length === 0;
    if (name === "check" && (program === undefined || runsAll)) {
      return check(process.cwd(), runsAll);
    }
    if (name === "fails" && program !== undefined) return fails(program, programArgs);
    if (name === "look" && program === undefined) return look();
    if (name === "report") {
      const text = describeReport(process.cwd(), args.join(" "), new Date(), app);
      if (text !== null) {
        console.log(text);
        return 0;
      }
    }
    if (name === "reviewer" && program === undefined) return reviewer();
    if (name === "reviewer" && program === "claude" && programArgs.length < 2) {
      return claude(programArgs[0]);
    }
  } catch (error) {
    console.error(`tad ${name}: ${error instanceof Error ? error.message : error}`);
    return 1;
  }
  console.error(USAGE);
  return 1;
}

function look(): number {
  const root = findRoot(process.cwd());
  const script = join(PLUGIN, "skills/start-work/look.sh");
  const { stdout, status } = spawnSync("sh", [script], { encoding: "utf8" });
  console.log(stdout.trimEnd());
  if (/: [1-9]\d* ticked, [1-9]\d* open$/m.test(stdout)) {
    console.log(describeHalfDone(root ?? "."));
  }
  if (app.other) console.log(app.other.beforeCommit);
  const boxed = findBoxed(root);
  if (boxed) console.log(boxed.sandbox.beforeChecks);
  if (app.other && hasClaude()) console.log(app.other.claudeIsHere);
  console.log(app.describeRules(join(PLUGIN, app.rules)));
  return status ?? 1;
}

/** Codex loads no agents of a plugin, so a helper reads the text without the fields above it. */
function reviewer(): number {
  const [, , text = ""] = readFileSync(REVIEWER, "utf8").split(/^---\n/m);
  console.log(text.trim());
  console.log(app.afterReview);
  return 0;
}

/** Claude in place of the helper. The brief is what the helper's message would say. */
function claude(from: string | undefined): number {
  try {
    const root = findRoot(process.cwd());
    if (root === null) throw new Error("this folder isn't in a git repo");
    const boxed = findBoxed(root);
    if (boxed) throw new Error(boxed.sandbox.noClaude);
    const found = findClaude(root);
    if (found === null) throw new Error("Claude Code isn't on your PATH");
    const brief = process.stdin.isTTY ? "" : readFileSync(0, "utf8");
    if (brief.trim() === "") throw new Error("the brief is empty. Give it on the command's input");
    const instructions = readInstructions(REVIEWER);
    const options = { instructions, brief, ...(from !== undefined && { start: from }) };
    const { report, model, start, commits, hidden } = reviewWithClaude(found, root, options);
    console.log(`${report}

Reviewed by ${model}: what isn't committed, and the commits after ${start.slice(0, 9)}: ${commits}.
If older commits belong to it too, they weren't reviewed: tad reviewer claude <commit before them>`);
    if (hidden.length > 0) {
      console.log(`Not reviewed, because they may hold secrets:\n${listNames(hidden)}`);
    }
    console.log(app.describeAfterClaude(root));
    return 0;
  } catch (error) {
    const problem = error instanceof Error ? error.message : error;
    throw new Error(`Claude reviewed nothing: ${problem}\n\n${app.claudeFailed}`);
  }
}

function fails(program: string, args: string[]): number {
  // GPT often puts the whole command in quotes.
  const isText =
    app.other?.quotesCommands && args.length === 0 && /\s/.test(program) && !existsSync(program);
  const [file, fileArgs] = isText ? ["sh", ["-c", program]] : [program, args];
  const { status, problem, output } = runCommand(file, fileArgs, process.cwd());
  console.log(output);
  if (problem === null) {
    console.log("\nIt passes already, so it proves nothing about a change. Repair the test first.");
    return 1;
  }
  if (status === null || status >= NEVER_FINISHED) {
    console.log(`\n${problem}, so the test may never have run. Repair the command first.`);
    return 1;
  }
  console.log(
    `\n${problem}. Check above that the new test ran, and failed for the reason you expect.`,
  );
  return 0;
}

function check(folder: string, runsAll: boolean): number {
  const root = findRoot(folder);
  if (root === null) throw new Error(`${folder} isn't in a git repo`);
  const settings = loadSettings(root);
  if (settings === null && app.other === null && isNeverWanted(root)) {
    throw new Error(`there is no ${SETTINGS_FILE} in ${root}, and the user never wants one there.
Don't offer it. Run the repo's own checks instead.`);
  }
  if (settings === null) {
    throw new Error(`there is no ${SETTINGS_FILE} in ${root}. Ask the user first, then create it
with the commands that have to pass before a commit, such as:

{ "checks": ["npm test"] }`);
  }
  const result = tryChecks(root, settings, runsAll);
  if (result === null) return 0;
  const { passed, failedCheck, changedFiles } = result;
  if (passed) {
    console.log(
      "\nAll checks passed on these files. The guard lets them be committed; it knows nothing of reviews.",
    );
    if (app.other) console.log(app.other.describeNext(root, hasClaude()));
    return 0;
  }
  if (failedCheck !== null) {
    console.log("\nNothing can be committed yet. Repair this, then run `tad check` again.");
    const boxed = findBoxed(root);
    if (boxed) console.log(boxed.sandbox.failed);
    return 1;
  }
  console.log(`
The checks passed, but these files changed while they ran:

${listNames(changedFiles)}

So it isn't certain that what's there now passes. Look at the changes, then run \`tad check\` again.
If a check writes these files every time, let git ignore them or take that check out.`);
  return 1;
}

/** Null when all passed in the app's sandbox, where nothing can be recorded. */
function tryChecks(root: string, settings: Settings, runsAll: boolean): CheckResult | null {
  try {
    return runChecks(root, settings, console.log, runsAll);
  } catch (error) {
    const boxed = error instanceof UnrecordedPass ? findBoxed(root) : null;
    if (!boxed) throw error;
    console.log(boxed.sandbox.passed);
    console.log(boxed.describeNext(root, hasClaude()));
    return null;
  }
}

/**
 * The other app, when its sandbox runs this. Only a write tells: Codex names its sandbox in a
 * variable, but to approved commands outside it too.
 */
function findBoxed(root: string | null): OtherApp["other"] | null {
  return root !== null && app.other && !canRecord(root) ? app.other : null;
}

/** Only the other apps have Claude as a reviewer to offer. */
function hasClaude(): boolean {
  return app.other !== null && findClaude(findRoot(process.cwd()) ?? process.cwd()) !== null;
}

function listNames(names: string[]): string {
  const others = names.length - NAMED_FILES;
  const lines = names.slice(0, NAMED_FILES).map((name) => `  ${name}`);
  return [...lines, ...(others > 0 ? [`  and ${others} more`] : [])].join("\n");
}
