import assert from "node:assert/strict";
import { test } from "node:test";
import { AS_NODE_22, PROGRAM } from "./run-tad.ts";
import { ENVIRONMENT, run, temporaryFolder, writeFiles } from "./temporary-repo.ts";

test("a command that fails is what was wanted, so it exits 0 and shows why", (context) => {
  const { status, output } = run(
    PROGRAM,
    ["fails", "sh", "-c", "echo 'expected 5, got 3'; exit 1"],
    temporaryFolder(context),
  );
  assert.equal(status, 0);
  assert.match(output, /^expected 5, got 3$/m);
  assert.match(
    output,
    /Failed with exit code 1\. Check above that the new test ran, and failed for the reason/,
  );
});

test("a command that passes exits 1, so steps joined by && stop before the change", (context) => {
  const folder = temporaryFolder(context);
  const { status, output } = run(
    "sh",
    ["-c", `eval '"${PROGRAM}" fails true &&\necho changed' && true`],
    folder,
  );
  assert.equal(status, 1);
  assert.match(output, /It passes already, so it proves nothing about a change/);
  assert.doesNotMatch(output, /^changed$/m);
});

test("a test name that finds nothing counts as a pass", (context) => {
  const folder = temporaryFolder(context);
  writeFiles(folder, {
    "shop.test.mjs": 'import { test } from "node:test";\ntest("counts", () => {});\n',
  });
  const args = ["fails", "node", "--test", "--test-name-pattern=missing", "shop.test.mjs"];
  assert.equal(run(PROGRAM, args, folder).status, 1);
});

test("a command that never ran proves nothing", (context) => {
  const folder = temporaryFolder(context);
  const missing = run(PROGRAM, ["fails", "no-such-program"], folder);
  assert.equal(missing.status, 1);
  assert.match(missing.errorOutput, /tad fails: can't start no-such-program/);
  const missingInside = run(PROGRAM, ["fails", "sh", "-c", "no-such-program"], folder);
  assert.equal(missingInside.status, 1);
  assert.match(missingInside.output, /exit code 127, so the test may never have run/);
  for (const code of [126, 139]) {
    assert.equal(run(PROGRAM, ["fails", "sh", "-c", `exit ${code}`], folder).status, 1);
  }
});

test("a command that was stopped proves nothing, and the signal is named", (context) => {
  const args = ["fails", "sh", "-c", "kill -TERM $$"];
  const { status, output } = run(PROGRAM, args, temporaryFolder(context));
  assert.equal(status, 1);
  assert.match(output, /Stopped by SIGTERM, so the test may never have run/);
});

test("arguments reach the command as they are, in the folder you're in", (context) => {
  const folder = temporaryFolder(context);
  const args = [
    "fails",
    "sh",
    "-c",
    'pwd; printf "%s\\n" "$@"; exit 1',
    "sh",
    "a  b",
    "$HOME",
    "*",
  ];
  const { output } = run(PROGRAM, args, folder);
  assert.ok(output.startsWith(`${folder}\na  b\n$HOME\n*\n`), output);
});

test("without a command it shows how to use it", (context) => {
  const { status, errorOutput } = run(PROGRAM, ["fails"], temporaryFolder(context));
  assert.equal(status, 1);
  assert.match(errorOutput, /tad fails <command>/);
});

test("needs no repo and no settings, but the same Node", (context) => {
  const environment = { ...ENVIRONMENT, NODE_OPTIONS: AS_NODE_22 };
  const folder = temporaryFolder(context);
  assert.equal(run(PROGRAM, ["fails", "false"], folder).status, 0);
  assert.equal(run(PROGRAM, ["fails", "false"], folder, { environment }).status, 1);
});
