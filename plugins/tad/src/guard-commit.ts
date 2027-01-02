import { findApp } from "../apps/find-app.ts";
import { hasPassed } from "./checks.ts";
import { type Change, listChanges } from "./code-version.ts";
import { isDefaultBranch, readBranch } from "./git.ts";
import { loadSettings, type Settings, SettingsError } from "./settings.ts";

export type Decision = { allow: true } | { allow: false; reason: string };

const { TAD_APP } = process.env;
const { other } = findApp(TAD_APP);

/** How many files a reason names. */
const NAMED_FILES = 10;

/** Whether Claude may make the commit that git is about to make, and if not, what to do first. */
export function decideCommit(root: string): Decision {
  try {
    const settings = loadSettings(root);
    const reason = settings && findObjection(root, settings);
    return reason === null ? { allow: true } : { allow: false, reason };
  } catch (error) {
    const problem = error instanceof Error ? error.message : error;
    const reason =
      error instanceof SettingsError
        ? `${problem}. Repair that file, then commit again.`
        : `it couldn't decide, because ${problem}`;
    return { allow: false, reason };
  }
}

function findObjection(root: string, settings: Settings): string | null {
  const branch = readBranch(root);
  if (branch !== null && isDefaultBranch(root, branch) && !settings.allowDefaultBranch) {
    return (
      `${branch} is the default branch. Make a branch with \`git checkout -b <name>\`, which takes ` +
      "your changes along, then commit again."
    );
  }
  const changes = listChanges(root);
  const problem = findUnchecked(root, settings, changes);
  // Last, because it asks git for the changes once more.
  return problem && hasOnlyDocuments(changes, listChanges(root, settings.documents))
    ? null
    : problem;
}

/** What in the commit didn't pass the checks. */
function findUnchecked(root: string, settings: Settings, changes: Change[]): string | null {
  if (!hasPassed(root, settings)) {
    return (
      "the checks haven't passed on the files as they are now. Run `tad check` there, which " +
      "runs the repo's own checks. Once it passes, stage your changes and commit, without " +
      `changing any file in between.${other?.sandbox.commitInOneCommand ?? ""}`
    );
  }
  const stale = changes.filter(({ isStale }) => isStale).map(({ name }) => name);
  return stale.length === 0
    ? null
    : `it would hold another version of these files than the one that was checked: ` +
        `${stale.slice(0, NAMED_FILES).join(", ")}` +
        `${stale.length > NAMED_FILES ? ` and ${stale.length - NAMED_FILES} more` : ""}. ` +
        "Stage them again with `git add`, then commit again. If you took a file out of git, " +
        "delete it or let git ignore it, then run `tad check` there.";
}

/** In the commit, or among everything that changed since the last one. `others` need checks. */
function hasOnlyDocuments(changes: Change[], others: Change[]): boolean {
  const isStaged = (change: Change) => change.isStaged;
  return (
    (changes.length > 0 && others.length === 0) ||
    (changes.some(isStaged) && !others.some(isStaged))
  );
}
