import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { describeMinutes } from "../src/run-command.ts";
import { PROGRAM, tad } from "./run-tad.ts";
import { createRepo, ENVIRONMENT, settingsFile } from "./temporary-repo.ts";

/** A shell in the background starts a program of its own, says which, and both wait for it. */
const SLEEPS = "sh -c 'sleep 1000 & echo $! > .git/draft; mv .git/draft .git/sleeper; wait' & wait";

/** Time enough to start, also on a busy computer. */
const STARTS = 0.2;

function createShop(context: TestContext, run: string, minutes: number): string {
  return createRepo(context, settingsFile({ checks: [{ run, minutes }] }));
}

function isRunning(id: number): boolean {
  try {
    process.kill(id, 0);
    return true;
  } catch {
    return false;
  }
}

/** Waits for at most 30 seconds. */
async function until(isTrue: () => boolean): Promise<boolean> {
  for (let tries = 0; tries < 600 && !isTrue(); tries += 1) await wait(50);
  return isTrue();
}

/** The number of the program that the check's background shell started. */
function readSleeper(context: TestContext, repo: string): number {
  const id = Number(readFileSync(join(repo, ".git/sleeper"), "utf8"));
  assert.ok(id > 1);
  // So a failing test leaves nothing behind.
  context.after(() => isRunning(id) && process.kill(id, "SIGKILL"));
  return id;
}

test("a check over its time fails, and what it started ends with it", async (context) => {
  const repo = createShop(context, SLEEPS, STARTS);
  const { status, output } = tad(repo, "check");
  const sleeper = readSleeper(context, repo);
  assert.equal(status, 1);
  assert.match(output, /^Stopped after 0\.2 minutes: sh -c 'sleep 1000/m);
  assert.equal(await until(() => !isRunning(sleeper)), true);
});

for (const { minutes, limit } of [
  { minutes: 20, limit: "20 minutes" },
  { minutes: 1, limit: "1 minute" },
  { minutes: 0.02, limit: "0.02 minutes" },
]) {
  test(`a limit of ${minutes} is named as ${limit}`, () => {
    assert.equal(describeMinutes(minutes), limit);
  });
}

test("what a check over its time had printed is shown", (context) => {
  const { output } = tad(createShop(context, "echo waiting; sleep 1000", 0.05), "check");
  assert.match(output, /^waiting$/m);
});

test("a check within its time passes", (context) => {
  const { status, output } = tad(createShop(context, "true", 60), "check");
  assert.equal(status, 0, output);
});

test("a time longer than a timer can count doesn't stop a check at once", (context) => {
  const { status, output } = tad(createShop(context, "sleep 1", 100_000), "check");
  assert.equal(status, 0, output);
});

for (const { run, problem } of [
  { run: "echo out; exit 7", problem: /^out\nFailed with exit code 7 after .*: echo/m },
  { run: "kill -TERM $$", problem: /^Stopped by SIGTERM after /m },
]) {
  test(`within its time, a check fails as it would without one: ${run}`, (context) => {
    const { status, output } = tad(createShop(context, run, 60), "check");
    assert.equal(status, 1);
    assert.match(output, problem);
  });
}

/** Starts `tad check` as a terminal does, and waits for what the check starts. */
async function startSleeping(context: TestContext) {
  const repo = createShop(context, SLEEPS, 60);
  const options = { cwd: repo, env: ENVIRONMENT, stdio: "ignore", detached: true } as const;
  const child = spawn(PROGRAM, ["check"], options);
  assert.equal(await until(() => existsSync(join(repo, ".git/sleeper"))), true);
  assert.ok(child.pid);
  return { child, group: -child.pid, sleeper: readSleeper(context, repo) };
}

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP", "SIGQUIT", "SIGKILL"] as const) {
  test(`${signal} to tad's group ends what a limited check started`, async (context) => {
    const { child, group, sleeper } = await startSleeping(context);
    process.kill(group, signal);
    await once(child, "close");
    assert.equal(await until(() => !isRunning(sleeper)), true);
  });
}

test("nothing that comes after the stuck command still runs", (context) => {
  // Many at once, because each one alone would mostly be stopped in time by luck.
  const run =
    "for id in $(seq 60); do { sleep 1000; echo went-on >> .git/marker; } & done; wait; echo went-on >> .git/marker";
  const repo = createShop(context, run, 0.1);
  assert.equal(tad(repo, "check").status, 1);
  assert.equal(existsSync(join(repo, ".git/marker")), false);
});

test("a limited check ends when tad is gone", async (context) => {
  const { child, sleeper } = await startSleeping(context);
  child.kill("SIGKILL");
  assert.equal(await until(() => !isRunning(sleeper)), true);
});

test("a program in a group of its own ends with the check too", async (context) => {
  // As `timeout` starts one.
  const leaves = `require("node:child_process").spawn("sh", ["-c", "echo $$ > .git/draft; mv .git/draft .git/sleeper; exec sleep 1000"], { detached: true }); setInterval(() => {}, 1000);`;
  const repo = createShop(context, `node -e '${leaves}'`, STARTS);
  const { status, output } = tad(repo, "check");
  assert.equal(status, 1);
  assert.match(output, /Stopped after 0\.2 minutes/);
  const sleeper = readSleeper(context, repo);
  assert.ok(await until(() => !isRunning(sleeper)));
});
