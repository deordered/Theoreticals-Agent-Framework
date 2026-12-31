import { runChecks } from "./checks.ts";
import { findRoot } from "./git.ts";
import { runCommand } from "./run-command.ts";
import { loadSettings, SETTINGS_FILE } from "./settings.ts";

const USAGE = `Usage: tad check
       tad fails <command>

check runs the checks in ${SETTINGS_FILE} and records that exactly these files passed.
fails runs a new test before the change. It exits with 0 only if the test fails.`;

/** How many changed files are named. */
const NAMED_FILES = 20;

/** From here on, a shell means that a program couldn't start, or that a signal stopped it. */
const NEVER_FINISHED = 126;

/** Runs the command and returns its exit code. */
export function main([name, ...args]: string[]): number {
  const [program, ...programArgs] = args;
  try {
    if (name === "check" && program === undefined) return check(process.cwd());
    if (name === "fails" && program !== undefined) return fails(program, programArgs);
  } catch (error) {
    console.error(`tad ${name}: ${error instanceof Error ? error.message : error}`);
    return 1;
  }
  console.error(USAGE);
  return 1;
}

function fails(program: string, args: string[]): number {
  const { status, problem, output } = runCommand(program, args, process.cwd());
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

function check(folder: string): number {
  const root = findRoot(folder);
  if (root === null) throw new Error(`${folder} isn't in a git repo`);
  const settings = loadSettings(root);
  if (settings === null) {
    throw new Error(`there is no ${SETTINGS_FILE} in ${root}. Ask the user first, then create it
with the commands that have to pass before a commit, such as:

{ "checks": ["npm test"] }`);
  }
  const { passed, failedCheck, changedFiles } = runChecks(root, settings);
  if (passed) {
    console.log(
      "\nAll checks passed on these files. The guard lets them be committed; it knows nothing of reviews.",
    );
    return 0;
  }
  if (failedCheck !== null) {
    console.log("\nNothing can be committed yet. Repair this, then run `tad check` again.");
    return 1;
  }
  console.log(`
The checks passed, but these files changed while they ran:

${listNames(changedFiles)}

So it isn't certain that what's there now passes. Look at the changes, then run \`tad check\` again.
If a check writes these files every time, let git ignore them or take that check out.`);
  return 1;
}

function listNames(names: string[]): string {
  const others = names.length - NAMED_FILES;
  const lines = names.slice(0, NAMED_FILES).map((name) => `  ${name}`);
  return [...lines, ...(others > 0 ? [`  and ${others} more`] : [])].join("\n");
}
