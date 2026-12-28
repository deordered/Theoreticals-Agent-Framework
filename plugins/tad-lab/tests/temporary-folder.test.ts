import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { inTemporaryFolder } from "../src/temporary-folder.ts";

test("removes the folder and what's in it, and returns the result", async () => {
  const folder = await inTemporaryFolder(async (path) => {
    mkdirSync(join(path, "repo"));
    writeFileSync(join(path, "repo/file"), "x");
    return path;
  });
  assert.ok(!existsSync(folder));
});

test("removes the folder when the work fails", async () => {
  let folder = "";
  const work = inTemporaryFolder(async (path) => {
    folder = path;
    throw new Error("no luck");
  });
  await assert.rejects(work, /no luck/);
  assert.notEqual(folder, "");
  assert.ok(!existsSync(folder));
});

test("removes folders that can't be written to", async () => {
  const folder = await inTemporaryFolder(async (path) => {
    mkdirSync(join(path, "locked"));
    writeFileSync(join(path, "locked/file"), "x");
    chmodSync(join(path, "locked"), 0o500);
    return path;
  });
  assert.ok(!existsSync(folder));
});

test("removes the folder when Lab stops halfway", () => {
  const module = JSON.stringify(join(import.meta.dirname, "../src/temporary-folder.ts"));
  const script = `import { inTemporaryFolder } from ${module};
    inTemporaryFolder(async (path) => { console.log(path); process.exit(1); });`;
  const { stdout } = spawnSync(process.execPath, ["--input-type=module", "--eval", script], {
    encoding: "utf8",
  });
  assert.match(stdout, /tad-lab-/);
  assert.ok(!existsSync(stdout.trim()));
});
