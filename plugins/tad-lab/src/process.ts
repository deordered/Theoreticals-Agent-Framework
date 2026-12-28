import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import type { Writable } from "node:stream";

export type ProcessResult = {
  status: number | null;
  output: string;
  errorOutput: string;
  timedOut: boolean;
  /** How long it was allowed to take. */
  timeoutMs: number;
};

/** Why a program failed, for an error message. */
export function describeFailure({ timedOut, timeoutMs, errorOutput }: ProcessResult): string {
  return timedOut
    ? `it took longer than the ${timeoutMs / 1000} seconds allowed`
    : errorOutput.trim();
}

/** The time a program has left. It stands still while the program waits for Lab. */
export type Clock = {
  pause: () => void;
  resume: () => void;
  /** Gives the program its full time again. */
  restart: () => void;
  /** Leaves a program that has done its work at most this long to stop by itself. */
  end: (mostMs: number) => void;
};

/** Hears each line of output, and can write more input. */
export type OnLine = (line: string, input: Writable, clock: Clock) => void;

/** How long a process may take to stop by itself before it's killed. */
const GRACE_MS = 5000;

/** One function per running process, which kills it. */
const running = new Set<() => void>();
process.once("exit", () => {
  for (const kill of running) kill();
});

/**
 * Runs a program to its end, with `input` as all it can read. With `keepsInputOpen`, `onLine` can
 * write more and has to end it. When it takes too long or Lab stops, its whole group is stopped.
 */
export function runProcess(
  command: string,
  args: string[],
  options: {
    cwd: string;
    environment: NodeJS.ProcessEnv;
    timeoutMs: number;
    input?: string;
    onLine?: OnLine;
    keepsInputOpen?: boolean;
  },
): Promise<ProcessResult> {
  const { cwd, environment, timeoutMs, input = "", onLine, keepsInputOpen } = options;
  return new Promise((resolve, reject) => {
    // Detached makes it the leader of its own group, so the whole group can be stopped.
    const child = spawn(command, args, { cwd, env: environment, detached: true });
    const result = { output: "", errorOutput: "", timedOut: false, timeoutMs };

    const signalGroup = (signal: NodeJS.Signals) => {
      if (child.pid === undefined) return;
      try {
        process.kill(-child.pid, signal);
      } catch {
        // The group has ended already.
      }
    };
    const kill = () => signalGroup("SIGKILL");
    let graceTimer: NodeJS.Timeout | undefined;
    const stop = () => {
      result.timedOut = true;
      signalGroup("SIGINT");
      graceTimer = setTimeout(kill, GRACE_MS);
    };
    let timer: NodeJS.Timeout | undefined;
    let startedAt = 0;
    let leftMs = timeoutMs;
    const clock: Clock = {
      pause() {
        clearTimeout(timer);
        leftMs -= performance.now() - startedAt;
      },
      resume() {
        if (result.timedOut || !running.has(kill)) return;
        startedAt = performance.now();
        timer = setTimeout(stop, leftMs);
      },
      restart() {
        leftMs = timeoutMs;
        clock.resume();
      },
      end(mostMs) {
        leftMs = Math.min(leftMs, mostMs);
        clock.resume();
      },
    };
    const finish = () => {
      clearTimeout(timer);
      clearTimeout(graceTimer);
      running.delete(kill);
    };

    running.add(kill);
    clock.resume();
    child.stdout.setEncoding("utf8").on("data", (text: string) => {
      result.output += text;
    });
    child.stderr.setEncoding("utf8").on("data", (text: string) => {
      result.errorOutput += text;
    });
    child.stdin.on("error", () => {}); // It may end without reading its input.
    child.stdin.write(input);
    if (!keepsInputOpen) child.stdin.end();
    createInterface({ input: child.stdout }).on("line", (line) => {
      onLine?.(line, child.stdin, clock);
    });
    child.on("error", (error) => {
      finish();
      reject(error);
    });
    child.on("close", (status) => {
      finish();
      resolve({ status, ...result });
    });
  });
}
