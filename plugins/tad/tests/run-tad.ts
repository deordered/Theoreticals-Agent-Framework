import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { ENVIRONMENT, type Result, run } from "./temporary-repo.ts";

export const PROGRAM = join(import.meta.dirname, "../bin/tad");

/** For NODE_OPTIONS. It makes Node say that it's an older one. */
export const AS_NODE_22 =
  "--import=data:text/javascript,Object.defineProperty(process,'versions',{value:{node:'22.1.0'}})";

/** Runs the real command in a folder. */
export function tad(folder: string, command: string, environment = ENVIRONMENT): Result {
  return run(PROGRAM, [command], folder, { environment });
}

/** Starts `tad check` and leaves it running. */
export function startTad(folder: string, environment: NodeJS.ProcessEnv) {
  const child = spawn(PROGRAM, ["check"], { cwd: folder, env: environment, stdio: "ignore" });
  return {
    child,
    /** Waits for at most 20 seconds. */
    async untilExists(file: string): Promise<void> {
      for (let tries = 0; tries < 400 && !existsSync(file); tries += 1) await wait(50);
    },
  };
}
