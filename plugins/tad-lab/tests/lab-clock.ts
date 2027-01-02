import childProcess, { type ChildProcess, type SpawnOptions } from "node:child_process";
import { writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { createInterface } from "node:readline";
import type { TestContext } from "node:test";

/** What a line of a program says about the time: how many seconds have passed, and who waits. */
type Passed = { seconds: number; done?: string };

/** When nothing ends a program in this time, Lab has missed its limit, and the test has to fail. */
const MOST_MS = 60_000;

/**
 * Lets Lab's time limits run by a clock that moves only when a program says so, instead of by real
 * seconds. So a busy computer can't use up a limit, and no test has to sit one out. A fake Claude
 * says it with `work(seconds)` and `hang(seconds)`. For other programs, `hear` reads their lines.
 */
export function controlClock(context: TestContext, hear = hearClaude): void {
  const spawn = childProcess.spawn;
  const programs: ChildProcess[] = [];
  const stopAll = () => {
    for (const program of programs) program.kill("SIGKILL");
  };
  const lastResort = setTimeout(stopAll, MOST_MS);
  let now = 0;
  const pass = ({ seconds, done }: Passed) => {
    now += seconds * 1000;
    context.mock.timers.tick(seconds * 1000);
    if (done !== undefined) writeFileSync(done, "");
  };
  const spawnAndHear = (command: string, args: string[], options: SpawnOptions) => {
    const program = spawn(command, args, options);
    programs.push(program);
    for (const output of [program.stdout, program.stderr]) {
      if (!output) continue;
      createInterface({ input: output }).on("line", (line) => {
        const passed = hear(line);
        // Lab reads the line first.
        if (passed) setImmediate(pass, passed);
      });
    }
    return program;
  };
  context.mock.method(childProcess, "spawn", spawnAndHear as typeof spawn);
  // Before the clock stops. Otherwise the pauses that Lab imports would stop too, also afterwards.
  syncBuiltinESMExports();
  context.mock.timers.enable({ apis: ["setTimeout"] });
  context.mock.method(performance, "now", () => now);
  context.after(() => {
    context.mock.timers.reset();
    context.mock.restoreAll();
    syncBuiltinESMExports();
    clearTimeout(lastResort);
    stopAll();
  });
}

function hearClaude(line: string): Passed | undefined {
  if (!line.includes('"lab-clock"')) return undefined;
  return JSON.parse(line);
}

/** For a program that says "ready" once it has started, and then takes this long. */
export function hearReady(seconds: number): (line: string) => Passed | undefined {
  return (line) => (line === "ready" ? { seconds } : undefined);
}
