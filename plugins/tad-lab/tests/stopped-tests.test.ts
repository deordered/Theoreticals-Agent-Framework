import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { createCases } from "./temporary-cases.ts";
import { temporaryDirectory } from "./temporary-project.ts";

/** Runs a script of this folder's modules in a process of its own, and returns what it printed. */
function runScript(script: string): string {
  return spawnSync(process.execPath, ["--input-type=module", "--eval", script], {
    cwd: import.meta.dirname,
    encoding: "utf8",
  }).stdout.trim();
}

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  test(`${signal} leaves no temporary folder of the tests behind, even when it comes twice`, () => {
    const folder = runScript(`import { temporaryDirectory } from "./temporary-project.ts";
      console.log(temporaryDirectory({ after() {} }));
      process.kill(process.pid, "${signal}");
      process.kill(process.pid, "${signal}");
      setTimeout(() => {}, 5000);`);
    assert.match(folder, /tad-lab-/);
    assert.ok(!existsSync(folder));
  });
}

test("stopping the tests stops a Lab that they started", async (context) => {
  const claude = join(temporaryDirectory(context), "claude");
  writeFileSync(claude, "#!/bin/sh\nsleep 60\n", { mode: 0o755 });
  const args = ["run", createCases(context, { "case-a": {} }), "--out", "results.json"];
  const id = runScript(`import { startTadLab } from "./run-tad-lab.ts";
    console.log(startTadLab(${JSON.stringify(args)}, ${JSON.stringify(claude)}).pid);
    setTimeout(() => process.kill(process.pid, "SIGTERM"), 1000);`);
  assert.match(id, /^\d+$/);
  for (let tries = 0; tries < 400 && existsSync(`/proc/${id}`); tries += 1) await wait(50);
  assert.ok(!existsSync(`/proc/${id}`));
});
