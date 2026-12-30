import { spawnSync } from "node:child_process";
import { closeSync, fstatSync, mkdtempSync, openSync, readSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stripVTControlCharacters } from "node:util";

export type CommandResult = {
  /** Null when it was stopped by a signal. */
  status: number | null;
  /** What went wrong, or null when it exited with 0. */
  problem: string | null;
  seconds: string;
  /** What it printed. A long text keeps its start and its end. */
  output: string;
};

/** How much of the output is kept, in bytes. The end mostly says what failed. */
const START_LENGTH = 2000;
const END_LENGTH = 8000;

/** Runs a command to its end. It gets no input, so it can't wait for an answer. */
export function runCommand(program: string, args: string[], folder: string): CommandResult {
  const file = openOutput();
  try {
    const startedAt = performance.now();
    // Both kinds of output go to one file, so they stay in order and can have any length.
    const { error, status, signal } = spawnSync(program, args, {
      cwd: folder,
      stdio: ["ignore", file, file],
    });
    if (error) throw new Error(`can't start ${program}: ${error.message}`);
    const seconds = `${((performance.now() - startedAt) / 1000).toFixed(1)} s`;
    const failure = signal === null ? `Failed with exit code ${status}` : `Stopped by ${signal}`;
    return { status, problem: status === 0 ? null : failure, seconds, output: readOutput(file) };
  } finally {
    closeSync(file);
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
      ? `${read(0, START_LENGTH)}\n[${leftOut} characters left out. Run the command itself to see them]\n${read(size - END_LENGTH, END_LENGTH)}`
      : read(0, size);
  return stripVTControlCharacters(text).trimEnd();
}
