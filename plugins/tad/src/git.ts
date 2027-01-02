import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmdirSync } from "node:fs";
import { join, resolve } from "node:path";

/** Variables that would lead git to another repo than the one in the folder. */
const LEADS_ELSEWHERE = ["GIT_COMMON_DIR", "GIT_DIR", "GIT_OBJECT_DIRECTORY", "GIT_WORK_TREE"];

type GitOptions = {
  encoding?: BufferEncoding;
  /** Git names the index it's about to commit in a variable. Without this, the repo's own counts. */
  usesCommitIndex?: boolean;
};
type GitResult = { status: number | null; output: string; errorOutput: string };

/**
 * Runs git in a folder. It never waits for a lock, never tidies up the user's index and never
 * fetches anything.
 */
export function tryGit(folder: string, args: string[], options: GitOptions = {}) {
  const { encoding = "utf8", usesCommitIndex = false } = options;
  const environment: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_OPTIONAL_LOCKS: "0",
    GIT_NO_LAZY_FETCH: "1",
  };
  const dropped = usesCommitIndex ? LEADS_ELSEWHERE : [...LEADS_ELSEWHERE, "GIT_INDEX_FILE"];
  for (const name of dropped) delete environment[name];
  const { error, status, stdout, stderr } = spawnSync("git", ["-C", folder, ...args], {
    encoding,
    env: environment,
    maxBuffer: Number.POSITIVE_INFINITY,
    // Codex's sandbox refuses a pipe for the input.
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (error) throw new Error(`can't start git: ${error.message}`);
  return { status, output: stdout, errorOutput: stderr } satisfies GitResult;
}

/** Runs git, which has to succeed, and returns what it prints. */
export function runGit(folder: string, args: string[], options?: GitOptions): string {
  const { status, output, errorOutput } = tryGit(folder, args, options);
  if (status !== 0) throw new Error(`git ${args[0]} failed in ${folder}: ${errorOutput.trim()}`);
  return output;
}

/** The top folder of the repo that a folder is in, or null when it isn't in one. */
export function findRoot(folder: string): string | null {
  const { status, output } = tryGit(folder, ["rev-parse", "--show-toplevel"]);
  return status === 0 && output !== "\n" ? output.replace(/\n$/, "") : null;
}

/** Whether the user answered "never in this repo" when Claude offered TAD's settings. */
export function isNeverWanted(root: string): boolean {
  const folder = runGit(root, ["rev-parse", "--git-common-dir"]).replace(/\n$/, "");
  return existsSync(resolve(root, folder, "tad-never"));
}

/** New files count too, also when git is told not to name them. */
export function hasUncommitted(root: string): boolean {
  const { status, output } = tryGit(root, ["status", "--porcelain", "--untracked-files=all"]);
  return status !== 0 || output !== "";
}

/** False in Codex's sandbox, which keeps commands from changing what git has recorded. */
export function canRecord(root: string): boolean {
  const folder = runGit(root, ["rev-parse", "--absolute-git-dir"]).replace(/\n$/, "");
  try {
    // Only a real write tells: some sandboxes refuse it where the folder's rights allow it.
    rmdirSync(mkdtempSync(join(folder, "tad-")));
    return true;
  } catch {
    return false;
  }
}

const DEFAULT_BRANCHES = ["main", "master"];
const BRANCH = "refs/heads/";

/** Null without a branch, and before the first commit, which may be on any branch. */
export function readBranch(root: string): string | null {
  const hasCommit = tryGit(root, ["rev-parse", "--quiet", "--verify", "HEAD"]).status === 0;
  const ref = hasCommit ? readLink(root, "HEAD") : null;
  return ref?.startsWith(BRANCH) ? ref.slice(BRANCH.length) : null;
}

export function isDefaultBranch(root: string, branch: string): boolean {
  const remoteDefault = readLink(root, "refs/remotes/origin/HEAD");
  return remoteDefault === null
    ? DEFAULT_BRANCHES.includes(branch)
    : remoteDefault === `refs/remotes/origin/${branch}`;
}

/** The full name of the default branch, the remote's if it has one, or null if none is known. */
export function findDefaultBranch(root: string): string | null {
  const exists = (ref: string) =>
    tryGit(root, ["rev-parse", "--quiet", "--verify", `${ref}^{commit}`]).status === 0;
  const remoteDefault = readLink(root, "refs/remotes/origin/HEAD");
  const refs = ["refs/remotes/origin/", BRANCH].flatMap((place) =>
    DEFAULT_BRANCHES.map((name) => place + name),
  );
  return [...(remoteDefault === null ? [] : [remoteDefault]), ...refs].find(exists) ?? null;
}

/** The full name of the ref that a ref such as HEAD leads to. A tag can share a short name. */
function readLink(root: string, ref: string): string | null {
  const { status, output } = tryGit(root, ["symbolic-ref", "--quiet", ref]);
  return status === 0 ? output.trimEnd() : null;
}
