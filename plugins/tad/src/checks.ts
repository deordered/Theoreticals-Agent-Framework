import { createHash } from "node:crypto";
import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { combine, type FileVersions, readCodeVersion, readFileVersions } from "./code-version.ts";
import { runGit } from "./git.ts";
import { runCommand } from "./run-command.ts";
import type { Settings } from "./settings.ts";

export type CheckResult = {
  passed: boolean;
  failedCheck: string | null;
  /** The files that changed while the checks ran, so it isn't known which files passed. */
  changedFiles: string[];
};

/** All checks passed, and only the record of it is missing. */
export class UnrecordedPass extends Error {}

/**
 * Runs the checks in order in the repo's top folder until one fails. When all pass and no file
 * changed meanwhile, it records that exactly these files passed. Otherwise any older record goes.
 */
export function runChecks(root: string, settings: Settings, print = console.log): CheckResult {
  const before = readFileVersions(root);
  for (const check of settings.checks) {
    print(`$ ${check}`);
    const problem = runCheck(root, check, print);
    if (problem !== null) {
      removeRecord(root, print);
      print(`${problem}: ${check}`);
      return { passed: false, failedCheck: check, changedFiles: [] };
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

/** Returns what went wrong, or null when the check passed. */
function runCheck(root: string, check: string, print: (text: string) => void): string | null {
  const { problem, seconds, output } = runCommand("sh", ["-c", check], root);
  if (problem === null) {
    print(`Passed in ${seconds}`);
    return null;
  }
  print(output);
  return `${problem} after ${seconds}`;
}

function compare(before: FileVersions, after: FileVersions): string[] {
  const names = new Set([...before.keys(), ...after.keys()]);
  return [...names].filter((name) => before.get(name) !== after.get(name)).sort();
}

/** Covers the checks too: a pass under other checks says nothing about these. */
function describePass(codeVersion: string, { checks }: Settings): string {
  return createHash("sha256")
    .update(JSON.stringify([codeVersion, checks]))
    .digest("hex");
}

/** In git's own folder for this worktree. */
function recordFile(root: string): string {
  return join(runGit(root, ["rev-parse", "--absolute-git-dir"]).trimEnd(), "tad-passed");
}

function readRecord(root: string): string | null {
  try {
    return readFileSync(recordFile(root), "utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return null;
    throw error;
  }
}

/** Puts it in place in one step, so nobody can read half a record. */
function record(root: string, pass: string): void {
  const file = recordFile(root);
  const draft = `${file}.${process.pid}`;
  try {
    writeFileSync(draft, pass);
    renameSync(draft, file);
  } catch (error) {
    rmSync(draft, { force: true });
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
