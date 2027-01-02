/**
 * Runs a command with a time limit: `run-limited.ts <parent> <minutes> <program> <args...>`.
 * The command leads a process group of its own, so that all it started can end with it. It ends
 * when its time is up, when this program is told to stop, and when the parent that waits for it is
 * gone. When the time was up, something is written to the file on descriptor 3.
 */
import { spawn, spawnSync } from "node:child_process";
import { writeSync } from "node:fs";
import { constants } from "node:os";

const [parent, minutes, program = "", ...args] = process.argv.slice(2);

const STOPS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
/** A timer that is set for longer than this goes off at once. */
const LONGEST_TIMER = 2 ** 31 - 1;

for (const signal of STOPS) process.on(signal, () => stop(signal));

const child = spawn(program, args, { stdio: "inherit", detached: true });

const limit = setTimeout(
  () => {
    writeSync(3, "out of time");
    killAll();
  },
  Math.min(Number(minutes) * 60_000, LONGEST_TIMER),
);

// A parent that is killed can't say so. Then another program takes this one over.
const watch = setInterval(() => {
  if (process.ppid !== Number(parent)) stop("SIGTERM");
}, 1000);

child.on("error", (error) => {
  console.error(`can't start ${program}: ${error.message}`);
  process.exit(127);
});

child.on("exit", (status, signal) => {
  clearTimeout(limit);
  clearInterval(watch);
  if (signal === null) process.exitCode = status ?? 1;
  else endAs(signal);
});

/** The group, and programs below it that lead a group of their own, as `timeout` does. */
function killAll(): void {
  if (child.pid === undefined) return;
  // Held first, so nothing new starts. Looked up before they end: once their parents are gone,
  // nothing shows that they belonged to the command.
  signalTo(-child.pid, "SIGSTOP");
  const others = findDescendants(child.pid);
  // The group at once, and parents before what they started. A shell that sees its command end
  // would go on with the next one.
  for (const id of [-child.pid, ...others]) signalTo(id, "SIGKILL");
}

function signalTo(id: number, signal: NodeJS.Signals): void {
  try {
    process.kill(id, signal);
  } catch {
    // Nothing of it is left.
  }
}

/** Empty where there is no `ps`. */
function findDescendants(ancestor: number): number[] {
  const { stdout } = spawnSync("ps", ["-A", "-o", "pid=,ppid="], {
    encoding: "utf8",
    // Codex's sandbox refuses an input pipe.
    stdio: ["ignore", "pipe", "ignore"],
  });
  const programs = (stdout ?? "").split("\n").map((line) => line.trim().split(/\s+/).map(Number));
  const found = [ancestor];
  // The list grows while it's read, so those further down are found too.
  for (const parent of found) {
    for (const [id = 0, parentId] of programs) if (parentId === parent) found.push(id);
  }
  return found.slice(1);
}

function stop(signal: NodeJS.Signals): void {
  killAll();
  endAs(signal);
}

/** Ends by the same signal, so the parent can name it. */
function endAs(signal: NodeJS.Signals): void {
  // For a signal that Node ignores, as a shell would put it.
  process.exitCode = 128 + constants.signals[signal];
  process.removeAllListeners(signal);
  process.kill(process.pid, signal);
}
