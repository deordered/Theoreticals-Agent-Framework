import assert from "node:assert/strict";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { fingerprint } from "../src/fingerprint.ts";
import { temporaryDirectory } from "./temporary-project.ts";

function createFolder(context: TestContext): string {
  const folder = temporaryDirectory(context);
  mkdirSync(join(folder, "skipped"));
  writeFileSync(join(folder, "skipped/notes.md"), "notes");
  writeFileSync(join(folder, "check.sh"), "true");
  return folder;
}

test("is the same for the same files elsewhere", (context) => {
  assert.equal(fingerprint([createFolder(context)]), fingerprint([createFolder(context)]));
});

test("changes with a file's content", (context) => {
  const folder = createFolder(context);
  const before = fingerprint([folder]);
  writeFileSync(join(folder, "check.sh"), "false");
  assert.notEqual(fingerprint([folder]), before);
});

test("changes with a file's name", (context) => {
  const folder = createFolder(context);
  const before = fingerprint([folder]);
  writeFileSync(join(folder, "new.sh"), "");
  assert.notEqual(fingerprint([folder]), before);
});

for (const [mode, stricter] of [
  ["755", "700"],
  ["644", "600"],
] as const) {
  test(`is the same for a file with mode ${mode} and ${stricter}, as in git`, (context) => {
    const folder = createFolder(context);
    chmodSync(join(folder, "check.sh"), mode);
    const before = fingerprint([folder]);
    chmodSync(join(folder, "check.sh"), stricter);
    assert.equal(fingerprint([folder]), before);
  });
}

test("ignores what it's told to skip", (context) => {
  const folder = createFolder(context);
  const skipped = [join(folder, "skipped")];
  const before = fingerprint([folder], skipped);
  writeFileSync(join(folder, "skipped/notes.md"), "others");
  assert.equal(fingerprint([folder], skipped), before);
});
