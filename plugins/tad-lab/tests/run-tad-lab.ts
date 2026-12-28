import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import "./temporary-project.ts"; // It makes a stop signal end the tests the normal way.

const PROGRAM = join(import.meta.dirname, "../bin/tad-lab");

/** A Lab would go on when its test is stopped. A signal lets it clean up. */
const labs: ChildProcess[] = [];
process.once("exit", () => {
  for (const lab of labs) lab.kill();
});

/** Starts the real command in the folder of a stand-in, which is the first `claude` it finds. */
export function startTadLab(args: string[], claude = "/claude", program = PROGRAM) {
  const { PATH: path } = process.env;
  const cwd = dirname(claude);
  const PATH = `${cwd}${delimiter}${path}`;
  const lab = spawn(process.execPath, [program, ...args], { cwd, env: { ...process.env, PATH } });
  labs.push(lab);
  return lab;
}

export async function runTadLab(
  args: string[],
  claude?: string,
  program?: string,
): Promise<{ status: number | null; output: string }> {
  const child = startTadLab(args, claude, program);
  let output = "";
  const collect = (text: string) => {
    output += text;
  };
  child.stdout.setEncoding("utf8").on("data", collect);
  child.stderr.setEncoding("utf8").on("data", collect);
  const [status] = await once(child, "close");
  return { status, output };
}

/** Waits until a stand-in has written a file, for at most 20 seconds. */
export async function fileAppears(file: string): Promise<void> {
  for (let tries = 0; tries < 400 && !existsSync(file); tries += 1) {
    await wait(50);
  }
}
