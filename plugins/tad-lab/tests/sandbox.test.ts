import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { runInSandbox } from "../src/sandbox.ts";
import { controlClock, hearReady } from "./lab-clock.ts";
import { setVariables, temporaryDirectory } from "./temporary-project.ts";

test("returns a command's exit code and output", async (context) => {
  const repo = temporaryDirectory(context);
  const result = await runInSandbox(repo, "echo hello; exit 3");
  assert.equal(result.status, 3);
  assert.equal(result.output, "hello\n");
});

test("can write to the repo", async (context) => {
  const repo = temporaryDirectory(context);
  await runInSandbox(repo, "touch inside");
  assert.ok(existsSync(join(repo, "inside")));
});

test("can't write outside the repo", async (context) => {
  const repo = temporaryDirectory(context);
  const outside = join(import.meta.dirname, "written-from-the-sandbox");
  const result = await runInSandbox(repo, `touch '${outside}'`);
  assert.notEqual(result.status, 0);
  assert.ok(!existsSync(outside));
});

test("has its own empty /tmp apart from the repo", async (context) => {
  const other = temporaryDirectory(context);
  writeFileSync(join(other, "secret"), "x");
  const repo = temporaryDirectory(context);
  const result = await runInSandbox(repo, `test ! -e '${other}/secret' && touch /tmp/tad-lab-x`);
  assert.equal(result.status, 0);
  assert.ok(!existsSync(join(tmpdir(), "tad-lab-x")));
});

test("can't see the sockets of your running programs", async (context) => {
  const repo = temporaryDirectory(context);
  const { output } = await runInSandbox(repo, "ls -A /run");
  assert.equal(output, "");
});

/** Makes an invented home folder the current one, outside /tmp, which is hidden anyway. */
function inventHome(context: TestContext): string {
  const home = temporaryDirectory(context, "/var/tmp");
  setVariables(context, { HOME: home });
  writeFileSync(join(home, "secret"), "x");
  return home;
}

test("can't see your home folder", async (context) => {
  const home = inventHome(context);
  const repo = temporaryDirectory(context);
  const { status } = await runInSandbox(repo, `test -d '${home}' && test ! -e '${home}/secret'`);
  assert.equal(status, 0);
});

test("works when there is no home folder", async (context) => {
  setVariables(context, { HOME: "/nowhere/home" });
  const { status } = await runInSandbox(temporaryDirectory(context), "true");
  assert.equal(status, 0);
});

test("can read, but not write, a folder it's given, even in your home folder", async (context) => {
  const home = inventHome(context);
  const command = `test -e '${home}/secret' && ! touch '${home}/other'`;
  const repo = temporaryDirectory(context);
  const { status } = await runInSandbox(repo, command, {}, { readable: [home] });
  assert.equal(status, 0);
});

test("runs the same Node as Lab", async (context) => {
  const repo = temporaryDirectory(context);
  const { output } = await runInSandbox(repo, "node -p process.execPath");
  assert.equal(output.trim(), process.execPath);
});

test("has no network", async (context) => {
  const server = createServer((_request, response) => response.end("reached"));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  context.after(() => server.close());
  const address = server.address();
  assert.ok(typeof address === "object" && address);
  const repo = temporaryDirectory(context);
  const result = await runInSandbox(
    repo,
    `node -e 'fetch("http://127.0.0.1:${address.port}").then(() => process.exit(0), () => process.exit(7))'`,
  );
  assert.equal(result.status, 7);
});

test("passes on only the variables it's given, and TMPDIR", async (context) => {
  setVariables(context, { NODE_TEST_CONTEXT: "child-v8" });
  const repo = temporaryDirectory(context);
  const result = await runInSandbox(
    repo,
    'echo "$CASE_DIRECTORY|$TMPDIR|$NODE_TEST_CONTEXT|$GIT_CONFIG_GLOBAL"',
    { CASE_DIRECTORY: "/cases/one" },
  );
  assert.equal(result.output, "/cases/one|/tmp||/dev/null\n");
});

test("stops a command that takes too long, and says so", async (context) => {
  const repo = temporaryDirectory(context);
  controlClock(context, hearReady(3));
  const result = await runInSandbox(repo, "echo ready; sleep 30", {}, { timeoutMs: 3000 });
  assert.equal(result.timedOut, true);
});

test("says so when bwrap can't start, instead of failing the command", async (context) => {
  const repo = temporaryDirectory(context);
  await assert.rejects(runInSandbox(repo, "true", {}, { bwrap: "false" }), /bwrap can't start/);
});
