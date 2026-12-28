import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  closeSync,
  fstatSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stripVTControlCharacters } from "node:util";
import { combine, type FileVersions, readCodeVersion, readFileVersions } from "./code-version.ts";
import { runGit } from "./git.ts";
import type { Settings } from "./settings.ts";

export type CheckResult = {
  passed: boolean;
  failedCheck: string | null;
  /** The files that changed while the checks ran, so it isn't known which files passed. */
  changedFiles: string[];
};

/** How much of a failing check's output is shown, in bytes. The end mostly says what failed. */
const START_LENGTH = 2000;
const END_LENGTH = 8000;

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
      removeRecord(root);
      print(`${problem}: ${check}`);
      return { passed: false, failedCheck: check, changedFiles: [] };
    }
  }
  const changedFiles = compare(before, readFileVersions(root));
  if (changedFiles.length > 0) {
    removeRecord(root);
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
  const output = openOutput();
  try {
    const startedAt = performance.now();
    // Both kinds of output go to one file, so they stay in order and can have any length.
    const { error, status, signal } = spawnSync("sh", ["-c", check], {
      cwd: root,
      stdio: ["ignore", output, output],
    });
    if (error) throw new Error(`can't start sh: ${error.message}`);
    const seconds = `${((performance.now() - startedAt) / 1000).toFixed(1)} s`;
    if (status === 0) {
      print(`Passed in ${seconds}`);
      return null;
    }
    print(readOutput(output));
    const problem = signal === null ? `Failed with exit code ${status}` : `Stopped by ${signal}`;
    return `${problem} after ${seconds}`;
  } finally {
    closeSync(output);
  }
}

/** A file without a name, which is gone as soon as it's closed, whatever happens. */
function openOutput(): number {
  const folder = mkdtempSync(join(tmpdir(), "tad-"));
  try {
    return openSync(join(folder, "output"), "w+");
  } finally {
    rmSync(folder, { recursive: true });
  }
}

function readOutput(file: number): string {
  const { size } = fstatSync(file);
  const read = (position: number, length: number) => {
    const buffer = Buffer.alloc(length);
    return buffer.toString("utf8", 0, readSync(file, buffer, 0, length, position));
  };
  const leftOut = size - START_LENGTH - END_LENGTH;
  const text =
    leftOut > 0
      ? `${read(0, START_LENGTH)}\n[${leftOut} characters left out. Run the check itself to see them]\n${read(size - END_LENGTH, END_LENGTH)}`
      : read(0, size);
  return stripVTControlCharacters(text).trimEnd();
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
    throw new Error(`the checks passed, but that can't be recorded: ${reason}`);
  }
}

function removeRecord(root: string): void {
  rmSync(recordFile(root), { force: true });
}
