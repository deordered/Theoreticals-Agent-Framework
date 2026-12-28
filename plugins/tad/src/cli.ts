import { runChecks } from "./checks.ts";
import { findRoot } from "./git.ts";
import { loadSettings, SETTINGS_FILE } from "./settings.ts";

const USAGE = `Usage: tad check

Runs the checks in ${SETTINGS_FILE} and records that exactly these files passed.`;

/** How many changed files are named. */
const NAMED_FILES = 20;

/** Runs the command and returns its exit code. */
export function main(args: string[]): number {
  if (args.length !== 1 || args[0] !== "check") {
    console.error(USAGE);
    return 1;
  }
  try {
    return check(process.cwd());
  } catch (error) {
    console.error(`tad check: ${error instanceof Error ? error.message : error}`);
    return 1;
  }
}

function check(folder: string): number {
  const root = findRoot(folder);
  if (root === null) throw new Error(`${folder} isn't in a git repo`);
  const settings = loadSettings(root);
  if (settings === null) {
    throw new Error(`there is no ${SETTINGS_FILE} in ${root}. Create it with the commands that
have to pass before a commit, such as:

{ "checks": ["npm test"] }`);
  }
  const { passed, failedCheck, changedFiles } = runChecks(root, settings);
  if (passed) {
    console.log("\nAll checks passed on these files. They can be committed as they are now.");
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
