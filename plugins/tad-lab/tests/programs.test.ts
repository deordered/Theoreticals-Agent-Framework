import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { findProgram, installationOf } from "../src/programs.ts";
import { temporaryDirectory } from "./temporary-project.ts";

const installations = [
  { bin: "/home/you/.tools/node/24/bin", folder: "/home/you/.tools/node/24" },
  { bin: "/home/you/bin", folder: "/home/you/bin" },
  { bin: "/home/you/.local/bin", folder: "/home/you/.local/bin" },
  { bin: "/bin", folder: "/bin" },
];

for (const { bin, folder } of installations) {
  test(`shows ${folder} for a program in ${bin}`, () => {
    assert.equal(installationOf(bin, "/home/you"), folder);
  });
}

test("finds a program on PATH by its full path", () => {
  assert.match(findProgram("sh") ?? "", /^\/.*\/sh$/);
});

test("finds no program that isn't there", (context) => {
  assert.equal(findProgram("sh", join(temporaryDirectory(context), "bin")), undefined);
});
