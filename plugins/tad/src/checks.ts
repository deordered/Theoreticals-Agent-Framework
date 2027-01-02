import { createHash } from "node:crypto";
import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  combine,
  type FileVersions,
  isLink,
  isRepo,
  readCodeVersion,
  readFileVersions,
} from "./code-version.ts";
import { runGit } from "./git.ts";
import { runCommand } from "./run-command.ts";
import type { Check, Settings } from "./settings.ts";

export type CheckResult = {
  passed: boolean;
  failedCheck: string | null;
  /** The files that changed while the checks ran, so it isn't known which files passed. */
  changedFiles: string[];
};

/** All checks passed, and only the record of it is missing. */
export class UnrecordedPass extends Error {}

/** In git's folder: for each check with files, the versions that it last passed with. */
const PASSED_CHECKS = "tad-passed-checks";

/**
 * Runs the checks in order in the repo's top folder until one fails. One with `files` is skipped
 * while those are as it last passed them, unless `runsAll`. When all pass and no file changed
 * meanwhile, it records that exactly these files passed. Otherwise any older record goes.
 */
export function runChecks(
  root: string,
  settings: Settings,
  print = console.log,
  runsAll = false,
): CheckResult {
  const before = readFileVersions(root);
  // Drops the checks that are gone, also when every one that's left is skipped.
  tryEditPasses(root, settings.checks);
  for (const check of settings.checks) {
    print(`$ ${check.run}`);
    const problem = runOrSkip(root, settings.checks, check, runsAll, print);
    if (problem !== null) {
      removeRecord(root, print);
      print(`${problem}: ${check.run}`);
      return { passed: false, failedCheck: check.run, changedFiles: [] };
    }
  }
  const changedFiles = compare(before, readFileVersions(root));
  if (changedFiles.length > 0) {
    removeRecord(root, print);
    return { passed: false, failedCheck: null, changedFiles };
  }
  record(root, describePass(combine(before), settings));
  return { passed: true, failedCheck: null, changedFiles };
}

/** Whether the last pass was on exactly these files, with exactly these checks. */
export function hasPassed(root: string, settings: Settings): boolean {
  const pass = readRecord(root);
  return pass !== null && pass === describePass(readCodeVersion(root), settings);
}

/** Returns what went wrong, or null when the check passed or was skipped. */
function runOrSkip(
  root: string,
  checks: Check[],
  check: Check,
  runsAll: boolean,
  print: (text: string) => void,
): string | null {
  const { files } = check;
  if (files === undefined) return runCheck(root, check, print);
  const key = JSON.stringify([check.run, files]);
  const doubt = findDoubt(root, files);
  if (doubt !== null) print(`${doubt}, so this check is never skipped`);
  const version = doubt === null ? combine(readFileVersions(root, files)) : null;
  const passes = readPasses(gitFile(root, PASSED_CHECKS));
  if (!runsAll && version !== null && passes.get(key) === version) {
    print("Skipped: its files are the same as when it last passed");
    return null;
  }
  // Gone before it runs, so a check that fails or is interrupted leaves no pass behind.
  const problemForgetting = tryEditPasses(root, checks, (passes) => passes.delete(key));
  if (problemForgetting !== null && version !== null && passes.get(key) === version) {
    print(problemForgetting);
    return "Not run, because its earlier pass can't be removed, and would still count if it failed now";
  }
  const problem = runCheck(root, check, print);
  if (problem === null && version === combine(readFileVersions(root, files))) {
    // If it can't be written, the check passed all the same. It just runs again next time.
    tryEditPasses(root, checks, (passes) => passes.set(key, version));
  }
  return problem;
}

/** Why changes could stay unseen, or null. */
function findDoubt(root: string, files: string[]): string | null {
  // Mistyped, or for files that git doesn't show.
  const unmatched = files.find((pattern) => readFileVersions(root, [pattern]).size === 0);
  if (unmatched !== undefined) return `No file matches ${unmatched}`;
  // Only where it leads counts as its version, not what's there.
  const link = findLink(root, files);
  return link === null ? null : `${link} is a link`;
}

/** The first link among the files, also inside a submodule, or null. */
function findLink(root: string, files: string[] = []): string | null {
  for (const [name, version] of readFileVersions(root, files)) {
    if (isLink(version)) return name;
    const inside = isRepo(version) ? findLink(join(root, name)) : null;
    if (inside !== null) return join(name, inside);
  }
  return null;
}

/** Returns what went wrong, or null when the check passed. */
function runCheck(root: string, check: Check, print: (text: string) => void): string | null {
  const command = ["-c", check.run];
  const { isOutOfTime, problem, seconds, output } = runCommand("sh", command, root, check.minutes);
  if (problem === null) {
    print(`Passed in ${seconds}`);
    return null;
  }
  print(output);
  return isOutOfTime ? problem : `${problem} after ${seconds}`;
}

/** Empty when the file can't be read or holds something else, so that every check runs. */
function readPasses(file: string): Map<string, unknown> {
  try {
    return new Map(Object.entries(JSON.parse(readFileSync(file, "utf8"))));
  } catch {
    return new Map();
  }
}

/**
 * Changes what is remembered, and drops the checks that are no longer in the settings. Returns why
 * it couldn't be written, or null. It never throws for that, as in a sandbox.
 */
function tryEditPasses(
  root: string,
  checks: Check[],
  edit?: (passes: Map<string, unknown>) => void,
): string | null {
  const file = gitFile(root, PASSED_CHECKS);
  const old = readPasses(file);
  const keys = new Set(checks.map(({ run, files }) => JSON.stringify([run, files])));
  const passes = new Map([...old].filter(([key]) => keys.has(key)));
  edit?.(passes);
  const text = JSON.stringify(Object.fromEntries(passes));
  if (text === JSON.stringify(Object.fromEntries(old))) return null;
  try {
    writeInOneStep(file, text);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : `${error}`;
  }
}

function compare(before: FileVersions, after: FileVersions): string[] {
  const names = new Set([...before.keys(), ...after.keys()]);
  return [...names].filter((name) => before.get(name) !== after.get(name)).sort();
}

/** Covers the checks too: a pass under other checks says nothing about these. */
function describePass(codeVersion: string, settings: Settings): string {
  // A command alone as 0.2.2 wrote it, so an update or a session with that version keeps its pass.
  const checks = settings.checks.map((check) =>
    Object.keys(check).length === 1 ? check.run : check,
  );
  return createHash("sha256")
    .update(JSON.stringify([codeVersion, checks]))
    .digest("hex");
}

/** In git's own folder for this worktree. */
function gitFile(root: string, name: string): string {
  return join(runGit(root, ["rev-parse", "--absolute-git-dir"]).trimEnd(), name);
}

function recordFile(root: string): string {
  return gitFile(root, "tad-passed");
}

function readRecord(root: string): string | null {
  try {
    return readFileSync(recordFile(root), "utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return null;
    throw error;
  }
}

/** Puts it in place in one step, so nobody can read half a file. */
function writeInOneStep(file: string, text: string): void {
  const draft = `${file}.${process.pid}`;
  try {
    writeFileSync(draft, text);
    renameSync(draft, file);
  } catch (error) {
    rmSync(draft, { force: true });
    throw error;
  }
}

function record(root: string, pass: string): void {
  const file = recordFile(root);
  try {
    writeInOneStep(file, pass);
  } catch (error) {
    const reason = error instanceof Error ? error.message : error;
    throw new UnrecordedPass(`the checks passed, but that can't be recorded: ${reason}`);
  }
}

/** What the checks found counts more than a record that stays, as in a sandbox. */
function removeRecord(root: string, print: (text: string) => void): void {
  try {
    rmSync(recordFile(root), { force: true });
  } catch (error) {
    const reason = error instanceof Error ? error.message : error;
    print(`The record of an earlier pass can't be removed: ${reason}`);
  }
}
