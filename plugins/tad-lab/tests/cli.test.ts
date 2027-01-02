import assert from "node:assert/strict";
import { once } from "node:events";
import {
  appendFileSync,
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { type TestContext, test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { findProgram } from "../src/programs.ts";
import type { ResultRecord, Results } from "../src/results.ts";
import {
  type Call,
  type FakeOptions,
  failAtLimit,
  fakeClaude,
  replyAtLimit,
} from "./fake-claude.ts";
import { fileAppears, runTadLab, startTadLab } from "./run-tad-lab.ts";
import { type CaseFiles, createCases, createPlugin } from "./temporary-cases.ts";
import { setVariables, temporaryDirectory } from "./temporary-project.ts";

const read = (file: string) => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null);
const judged = { kind: "judged", sees: "reply", question: "Well?", passes: "yes" };

/** Runs one small case once with plain Claude, unless told otherwise. */
async function runSuite(
  context: TestContext,
  script: string,
  options: string[] = [],
  { files = {}, claude = {} }: { files?: CaseFiles; claude?: FakeOptions } = {},
) {
  const { command, calls } = fakeClaude(context, script, claude);
  const cases = createCases(context, { "case-a": files });
  const out = join(temporaryDirectory(context), "results.json");
  const args = ["run", cases, "--runs", "1", "--out", out, ...options];
  const { status, output } = await runTadLab(args, command);
  return { status, output, results: read(out), calls: calls(), out, cases, command };
}

test("prints the estimate before the first run, then the score", async (context) => {
  const { status, output } = await runSuite(context, 'finish("Done.", 0.1)');
  assert.equal(status, 0, output);
  assert.match(output, /Estimated cost: \$\d+\.\d\d.*limit \$25\.00.*case-a.*1\.00/s);
});

test("writes every run and the models to the file", async (context) => {
  const { results, output } = await runSuite(context, 'finish("Done.", 0.1)');
  assert.equal(results.partial, false, output);
  assert.equal(results.model, "claude-sonnet-5-6");
  assert.equal(results.judgeModel, "claude-opus-5-6");
  assert.equal(results.claudeCodeVersion, "2.1.358");
  assert.ok(!("without" in results));
  const prints = /^[0-9a-f]{16}$/;
  assert.match(results.arms.plain, prints);
  assert.match(results.cases["case-a"], prints);
  assert.match(results.labFingerprint, prints);
  assert.deepEqual(results.records, [
    {
      claudeCodeVersion: "2.1.358",
      pluginFingerprint: results.arms.plain,
      caseFingerprint: results.cases["case-a"],
      labFingerprint: results.labFingerprint,
      run: 1,
      isReplaced: false,
      caseName: "case-a",
      arm: "plain",
      outcome: "scored",
      score: 1,
      costUsd: 0.1,
      judgeCostUsd: 0,
      waitingAnswers: ["no"],
      questions: [],
      skillsUsed: [],
      models: ["claude-sonnet-5-6"],
      failedChecks: [],
      error: null,
      hasLastingProblem: false,
      isAtLimit: false,
    },
  ]);
});

/** The folder with transcripts that Lab names in its output. */
const transcriptsIn = (output: string) => output.match(/^Transcripts: (.+)$/m)?.[1] ?? "none";

test("saves what happened in each run, and says where", async (context) => {
  const { output } = await runSuite(context, 'finish("Done.")');
  const transcript = join(transcriptsIn(output), "case-a.plain.1.jsonl");
  assert.match(readFileSync(transcript, "utf8"), /"result":"Done\."/);
});

test("keeps the transcripts out of git, and away from the results", async (context) => {
  const { output, out } = await runSuite(context, 'finish("Done.")');
  assert.equal(readFileSync(join(transcriptsIn(output), ".gitignore"), "utf8"), "*\n");
  assert.deepEqual(readdirSync(dirname(out)), ["results.json"]);
});

const similarNames = [
  { first: "o/a.json", second: "o-a.json" },
  { first: "a.json", second: "a" },
];

for (const { first, second } of similarNames) {
  test(`${first} and ${second} don't share a folder for transcripts`, async (context) => {
    const { command } = fakeClaude(context, 'finish("Done.")');
    const cases = createCases(context, { "case-a": {} });
    const args = ["run", cases, "--arms", "plain", "--runs", "1", "--out"];
    const ofFirst = await runTadLab([...args, first], command);
    const ofSecond = await runTadLab([...args, second], command);
    assert.match(ofFirst.output, /^Transcripts: /m);
    assert.notEqual(transcriptsIn(ofFirst.output), transcriptsIn(ofSecond.output));
  });
}

/** A Lab in the middle of its first run, which lasts until the file `finish` is there, or 60 s. */
async function startSlowSuite(context: TestContext) {
  const folder = temporaryDirectory(context);
  const [started, finish] = [join(folder, "started"), join(folder, "finish")];
  const { command, calls } = fakeClaude(
    context,
    `fs.writeFileSync(${JSON.stringify(started)}, "");
    const start = Date.now();
    const timer = setInterval(() => {
      if (!fs.existsSync(${JSON.stringify(finish)}) && Date.now() - start < 60_000) return;
      clearInterval(timer);
      finish("Done.");
    }, 20);`,
  );
  const cases = createCases(context, { "case-a": {} });
  const out = join(folder, "results.json");
  const args = ["run", cases, "--arms", "plain", "--runs", "1", "--out", out];
  setVariables(context, { TMPDIR: folder });
  const lab = startTadLab(args, command);
  const ended = once(lab, "close");
  await fileAppears(started);
  const repeat = (file: string, ...options: string[]) =>
    runTadLab(["run", cases, "--out", file, ...options], command);
  const letFinish = async () => {
    writeFileSync(finish, "");
    await ended;
  };
  return { folder, lab, ended, command, cases, calls, out, repeat, letFinish };
}

for (const options of [["--arms", "plain"], ["--continue"], ["--again", "case-a"]]) {
  test(`a second Lab on the same file runs nothing: ${options.join(" ")}`, async (context) => {
    const { calls, out, repeat, letFinish } = await startSlowSuite(context);
    const { status, output } = await repeat(out, ...options);
    await letFinish();
    assert.equal(status, 1);
    assert.match(output, /another Lab is working on .*results\.json/);
    assert.doesNotMatch(output, /Estimated cost/);
    assert.equal(calls().length, 1);
    assert.deepEqual(listOutcomes(read(out)), ["case-a plain 1 scored"]);
  });
}

test("a second Lab finds the first one under another name of the file too", async (context) => {
  const { folder, repeat, letFinish } = await startSlowSuite(context);
  const link = join(temporaryDirectory(context), "link");
  symlinkSync(folder, link);
  const { output } = await repeat(join(link, "results.json"), "--continue");
  await letFinish();
  assert.match(output, /another Lab is working on/);
});

test("a second Lab finds the first one after that saved through a link", async (context) => {
  const { folder, command, cases, out, repeat, letFinish } = await startSlowSuite(context);
  await letFinish();
  rmSync(join(folder, "started"));
  rmSync(join(folder, "finish"));
  const link = join(folder, "link.json");
  symlinkSync(out, link);
  const lab = startTadLab(["run", cases, "--out", link, "--again", "case-a"], command);
  const ended = once(lab, "close");
  await fileAppears(join(folder, "started"));
  const { output } = await repeat(link, "--continue");
  writeFileSync(join(folder, "finish"), "");
  await ended;
  assert.match(output, /another Lab is working on/);
  assert.equal(read(out).records.length, 2);
});

test("a second Lab can work on another file in the same folder", async (context) => {
  const { folder, repeat, letFinish } = await startSlowSuite(context);
  const { output } = await repeat(join(folder, "other.json"), "--limit", "0");
  await letFinish();
  assert.match(output, /Estimated cost/);
});

test("a Lab that was killed doesn't keep the next one from its file", async (context) => {
  const { folder, lab, ended, out, repeat } = await startSlowSuite(context);
  lab.kill("SIGKILL");
  await ended;
  writeFileSync(join(folder, "finish"), "");
  const { status, output } = await repeat(out, "--continue");
  assert.equal(status, 0, output);
});

test("runs nothing when the estimate is above the limit", async (context) => {
  const options = ["--limit", "0.01"];
  const { status, output, calls, results } = await runSuite(context, 'finish("")', options);
  assert.equal(status, 2);
  assert.match(output, /Estimated cost.*--approved/s);
  assert.deepEqual(calls, []);
  assert.equal(results, null);
});

test("runs above the limit once it's approved", async (context) => {
  const options = ["--limit", "0.01", "--approved"];
  const { status, calls } = await runSuite(context, 'finish("", 0.001)', options);
  assert.equal(status, 0);
  assert.equal(calls.length, 1);
});

test("counts the judge in the estimate", async (context) => {
  const command = { kind: "command", run: "true" };
  const { command: claude } = fakeClaude(context, "");
  const estimates = await Promise.all(
    [[command], [command, judged], [{ anyOf: [command, judged] }]].map(async (checks, index) => {
      const cases = createCases(context, { "case-a": { checks } });
      const args = ["run", cases, "--arms", "plain", "--runs", "100", "--limit", "0"];
      const { output } = await runTadLab([...args, "--out", `/nowhere/${index}.json`], claude);
      return Number(output.match(/Estimated cost: \$([\d.]+)/)?.[1]);
    }),
  );
  const [without = 0, withJudge = 0, inGroup = 0] = estimates;
  assert.ok(withJudge > without, `${withJudge} isn't more than ${without}`);
  assert.equal(inGroup, withJudge);
});

test("runs four at a time", async (context) => {
  const busy = join(temporaryDirectory(context), "busy");
  mkdirSync(busy);
  const script = `
    const folder = ${JSON.stringify(busy)};
    const count = () => fs.readdirSync(folder).length;
    const allSeen = folder + "-all-seen";
    const own = folder + "/" + process.cwd().replaceAll("/", "-");
    fs.writeFileSync(own, "");
    const start = Date.now();
    const timer = setInterval(() => {
      // The last runs may have nobody left to wait for.
      if (count() < 4 && !fs.existsSync(allSeen) && Date.now() - start < 30_000) return;
      clearInterval(timer);
      fs.writeFileSync(allSeen, "");
      setTimeout(() => {
        const together = count();
        fs.rmSync(own);
        finish(String(together));
      }, 300);
    }, 20);`;
  const { output } = await runSuite(context, script, ["--runs", "8"]);
  const together = [1, 2, 3, 4, 5, 6, 7, 8].map((run) => {
    const transcript = join(transcriptsIn(output), `case-a.plain.${run}.jsonl`);
    return Number(readFileSync(transcript, "utf8").match(/"result":"(\d+)"/)?.[1]);
  });
  assert.equal(Math.max(...together), 4);
});

test("starts no new run once the real cost passes the limit", async (context) => {
  const options = ["--runs", "10", "--limit", "5"];
  const { status, output, calls, results } = await runSuite(context, 'finish("", 2)', options);
  // Four start at once and two take the place of the first two, before the third makes it $6.
  assert.equal(calls.length, 6);
  assert.equal(status, 1);
  assert.match(output, /partial: true/);
  assert.equal(results.partial, true);
  assert.equal(results.records.length, 6);
});

test("a judge's cost counts towards the limit", async (context) => {
  const { command, calls } = fakeClaude(context, 'isJudge ? finish("yes", 2) : finish("", 0)');
  const cases = createCases(context, { "case-a": { checks: [judged] } });
  const out = join(temporaryDirectory(context), "results.json");
  const args = ["run", cases, "--arms", "plain", "--runs", "10", "--limit", "5", "--out", out];
  await runTadLab(args, command);
  assert.equal(calls().filter(({ args }) => args.includes("--system-prompt")).length, 6);
});

const CHECK = [{ kind: "command", run: 'sh "$CASE_DIRECTORY/check.sh"' }];

test("a check or a plugin that is edited meanwhile changes no run", async (context) => {
  const script = `
    const plugin = args[args.indexOf("--plugin-dir") + 1];
    const said = fs.readFileSync(plugin + "/note.md", "utf8");
    const [source, cases] = fs.readFileSync(__dirname + "/sources", "utf8").split("\\n");
    fs.writeFileSync(source + "/note.md", "new");
    fs.writeFileSync(cases + "/case-a/check.sh", "exit 1");
    finish(said);`;
  const { command } = fakeClaude(context, script);
  const cases = createCases(context, { "case-a": { checks: CHECK } });
  const plugin = createPlugin(context);
  writeFileSync(join(plugin, "note.md"), "old");
  writeFileSync(join(dirname(command), "sources"), `${plugin}\n${cases}`);
  const out = join(temporaryDirectory(context), "results.json");
  const args = ["run", cases, "--arms", "example", "--plugin", plugin, "--runs", "8", "--out", out];
  const { output } = await runTadLab(args, command);
  const { records }: Results = read(out);
  const said = [1, 2, 3, 4, 5, 6, 7, 8].map((run) => {
    const transcript = join(transcriptsIn(output), `case-a.example.${run}.jsonl`);
    return readFileSync(transcript, "utf8").match(/"result":"(\w+)"/)?.[1];
  });
  assert.deepEqual(said, Array(8).fill("old"));
  assert.deepEqual(
    records.map(({ score }) => score),
    Array(8).fill(1),
  );
});

const HOW_TO_GO_ON =
  /--continue only works with Claude Code 2\.1\.358\. Install that version again, or start over with another --out/;

test("a run on another Claude Code version isn't valid, and no run starts after it", async (context) => {
  const claude = { setup: { claude_code_version: "2.1.400" } };
  const options = ["--runs", "10"];
  const { calls, results, output } = await runSuite(context, 'finish("Done.")', options, {
    claude,
  });
  assert.equal(results.records[0].outcome, "not-valid");
  assert.equal(results.records[0].claudeCodeVersion, "2.1.400");
  assert.match(output, /Claude Code 2\.1\.400, not 2\.1\.358/);
  assert.match(output, /^Stopped early/m);
  assert.match(output, HOW_TO_GO_ON);
  assert.doesNotMatch(output, /add --continue/);
  assert.equal(calls.length, 4);
});

const atLimit = [
  { title: "Claude's reply says so", script: replyAtLimit },
  {
    title: "Claude Code was refused",
    script: failAtLimit(`{ type: "rate_limit_event", rate_limit_info: { status: "rejected" } }`),
  },
  ...["billing_error", "authentication_failed"].map((error) => ({
    title: `your account can't be used (${error})`,
    script: failAtLimit(`{ type: "assistant", error: "${error}", message: { content: [] } }`),
  })),
  {
    title: "only the judge of a check meets it",
    script: `if (isJudge) { ${replyAtLimit} } else finish("Done.", 0.1);`,
    options: { files: { checks: [judged] } },
  },
  {
    title: "only the judge of whether Claude waits meets it",
    script: 'finish("Done.", 0.1);',
    options: { claude: { waiting: replyAtLimit } },
  },
];

for (const { title, script, options } of atLimit) {
  test(`starts no new run when others would fail too: ${title}`, async (context) => {
    const ran = await runSuite(context, script, ["--runs", "10"], options);
    const { status, output, calls, results } = ran;
    assert.equal(calls.filter(({ args }) => !args.includes("--system-prompt")).length, 4);
    assert.equal(status, 1);
    assert.equal(results.partial, true);
    assert.match(output, /^Stopped early, because your usage limit.*add --continue\.$/m);
  });
}

const notAtLimit = [
  {
    title: "a crash after a reply that had to be tried again",
    script: `say({ type: "system", subtype: "api_retry", error: "rate_limit" }); process.exit(1);`,
  },
  {
    title: "a run that ends well although the limit was reached",
    script: `say({ type: "rate_limit_event", rate_limit_info: { status: "rejected" } }); finish("");`,
  },
  {
    title: "another failure while extra usage is off",
    script: `say({ type: "rate_limit_event",
      rate_limit_info: { status: "allowed", overageStatus: "rejected" } }); process.exit(1);`,
  },
];

for (const { title, script } of notAtLimit) {
  test(`goes on after ${title}`, async (context) => {
    const { calls, results } = await runSuite(context, script, ["--runs", "6"]);
    assert.equal(calls.length, 6);
    assert.equal(results.partial, false);
  });
}

test("starts no new run after a failed save, and saves those under way", {
  timeout: 60_000,
}, async (context) => {
  const folder = temporaryDirectory(context);
  const out = join(folder, "results.json");
  const [obstacle, goOn] = [`${out}.unfinished`, join(folder, "go-on")];
  // The first run gets in the way of the save and ends. The others wait until that is over.
  const script = `
    let isFirst = true;
    try { fs.mkdirSync(${JSON.stringify(obstacle)}); } catch { isFirst = false; }
    const timer = setInterval(() => {
      if (!isFirst && !fs.existsSync(${JSON.stringify(goOn)})) return;
      clearInterval(timer);
      finish("Done.", 0.1);
    }, 20);`;
  const { command, calls } = fakeClaude(context, script);
  const cases = createCases(context, { "case-a": {} });
  const lab = startTadLab(["run", cases, "--runs", "10", "--out", out], command);
  let output = "";
  lab.stderr.resume();
  lab.stdout.setEncoding("utf8").on("data", (text: string) => {
    output += text;
    if (!/^No new run starts, because .*can't be saved/m.test(output)) return;
    rmSync(obstacle, { recursive: true, force: true });
    writeFileSync(goOn, "");
  });
  const [status] = await once(lab, "close");
  assert.equal(status, 1);
  assert.equal(calls().length, 4);
  assert.equal(read(out).records.length, 4);
  assert.equal(read(out).partial, true);
  assert.match(output, /^Stopped early, because .*can't be saved.*add --continue\.$/m);
});

test("says once that the results can't be saved, however many runs are under way", {
  timeout: 60_000,
}, async (context) => {
  const out = join(temporaryDirectory(context), "results.json");
  const script = `
    fs.mkdirSync(${JSON.stringify(`${out}.unfinished`)}, { recursive: true });
    finish("Done.", 0.1);`;
  const { command, calls } = fakeClaude(context, script);
  const cases = createCases(context, { "case-a": {} });
  const { status, output } = await runTadLab(["run", cases, "--runs", "10", "--out", out], command);
  assert.equal(status, 1);
  assert.equal(calls().length, 4, output);
  assert.equal(output.match(/^No new run starts, because .*can't be saved/gm)?.length, 1);
});

test("a permission host that didn't start costs only that run", async (context) => {
  const claude = { setup: { mcp_servers: [{ name: "lab", status: "failed" }] } };
  const options = ["--runs", "6"];
  const { calls, results } = await runSuite(context, 'finish("Done.")', options, { claude });
  assert.equal(calls.length, 6);
  assert.equal(results.records[0].outcome, "not-valid");
  assert.equal(results.partial, false);
});

const brokenChecks = [
  {
    title: "is missing",
    checks: [{ kind: "command", run: 'sh "$CASE_DIRECTORY/other.sh"' }],
    message: /case-a.*other\.sh/,
  },
  {
    title: "is missing from a group",
    checks: [{ anyOf: [{ kind: "command", run: 'sh "$PROJECT_DIRECTORY/other.sh"' }] }],
    message: /case-a.*other\.sh/,
  },
  {
    title: "needs a file that is missing",
    checks: CHECK,
    checkScript: '. "$PROJECT_DIRECTORY/finished-house.sh"\n',
    message: /case-a.*finished-house\.sh/,
  },
  {
    title: "isn't a shell script",
    checks: CHECK,
    checkScript: "if true\n",
    message: /check\.sh.*syntax/i,
  },
];

for (const { title, message, ...files } of brokenChecks) {
  test(`finds out that a check's script ${title} before it spends anything`, async (context) => {
    const { status, output, calls } = await runSuite(context, 'finish("")', [], { files });
    assert.equal(status, 1);
    assert.match(output, message);
    assert.deepEqual(calls, []);
  });
}

test("finds out that a check's script can't be read before it spends anything", async (context) => {
  const { command, calls } = fakeClaude(context, 'finish("")');
  const cases = createCases(context, { "case-a": { checks: CHECK } });
  chmodSync(join(cases, "case-a/check.sh"), 0);
  const out = join(temporaryDirectory(context), "results.json");
  const { status, output } = await runTadLab(["run", cases, "--out", out], command);
  assert.equal(status, 1);
  assert.match(output, /check\.sh/);
  assert.deepEqual(calls(), []);
});

const sandboxes = [
  { title: "the sandbox doesn't work", script: "exit 1", message: /bwrap can't start/ },
  {
    title: "a case can't be read in the sandbox",
    script: 'case "$*" in *" cat "*) echo "no access" >&2; exit 1 ;; esac',
    message: /the cases' files: no access/,
  },
];

for (const { title, script, message } of sandboxes) {
  test(`finds out that ${title} before it spends anything`, async (context) => {
    const { command, calls } = fakeClaude(context, 'finish("")');
    writeFileSync(join(dirname(command), "bwrap"), `#!/bin/sh\n${script}\n`, { mode: 0o755 });
    const out = join(temporaryDirectory(context), "results.json");
    const cases = createCases(context, { "case-a": {} });
    const { status, output } = await runTadLab(["run", cases, "--out", out], command);
    assert.equal(status, 1);
    assert.match(output, message);
    assert.deepEqual(calls(), []);
  });
}

test("finds out that socat is missing before it spends anything", async (context) => {
  const { command, calls } = fakeClaude(context, 'finish("")');
  const folder = dirname(command);
  for (const name of ["node", "git", "bash", "sh", "bwrap", "python3"]) {
    symlinkSync(findProgram(name) ?? name, join(folder, name));
  }
  setVariables(context, { PATH: folder });
  const out = join(temporaryDirectory(context), "results.json");
  const cases = createCases(context, { "case-a": {} });
  const { status, output } = await runTadLab(["run", cases, "--out", out], command);
  assert.equal(status, 1);
  assert.match(output, /needs socat/);
  assert.deepEqual(calls(), []);
});

for (const signal of ["SIGTERM", "SIGHUP"] as const) {
  test(`stops Claude and removes the repo when Lab gets ${signal} twice`, async (context) => {
    const repoFile = join(temporaryDirectory(context), "repo");
    const survived = join(dirname(repoFile), "survived");
    // Renamed when it's complete, because Lab gets its signals as soon as the file is there.
    const script = `const [file, draft] = ${JSON.stringify([repoFile, `${repoFile}-draft`])};
    fs.writeFileSync(draft, process.cwd());
    fs.renameSync(draft, file);
    setTimeout(() => fs.writeFileSync(${JSON.stringify(survived)}, ""), 2000);`;
    const { command } = fakeClaude(context, script);
    const cases = createCases(context, { "case-a": {} });
    const out = join(dirname(repoFile), "results.json");
    const args = ["run", cases, "--arms", "plain", "--runs", "1", "--out", out];
    const lab = startTadLab(args, command);
    await fileAppears(repoFile);
    const ended = once(lab, "close");
    const again = setInterval(() => lab.kill(signal), 1);
    await ended;
    clearInterval(again);
    const repo = readFileSync(repoFile, "utf8");
    assert.match(repo, /ts-shop$/);
    assert.ok(!existsSync(repo));
    await wait(2200);
    assert.ok(!existsSync(survived));
  });
}

test("removes the repo even while Claude is still writing to it", async (context) => {
  const folder = temporaryDirectory(context);
  const started = join(folder, "started");
  const write = `for (let id = 0; id < 100_000; id += 1) fs.writeFileSync("file-" + id, "");`;
  const script = `const { spawn } = require("node:child_process");
    for (const id of [1, 2, 3, 4]) {
      fs.mkdirSync("folder-" + id);
      spawn("node", ["-e", ${JSON.stringify(write)}], { cwd: "folder-" + id });
    }
    setTimeout(() => fs.writeFileSync(${JSON.stringify(started)}, ""), 500);`;
  const { command } = fakeClaude(context, script);
  const cases = createCases(context, { "case-a": {} });
  const args = ["run", cases, "--arms", "plain", "--runs", "1", "--out", join(folder, "a.json")];
  const temporary = join(folder, "temporary");
  mkdirSync(temporary);
  setVariables(context, { TMPDIR: temporary });
  const lab = startTadLab(args, command);
  await fileAppears(started);
  lab.kill("SIGTERM");
  await once(lab, "close");
  assert.deepEqual(readdirSync(temporary), []);
});

test("takes Claude along when Lab itself is killed", async (context) => {
  const folder = temporaryDirectory(context);
  const [started, survived] = [join(folder, "started"), join(folder, "survived")];
  const script = `fs.writeFileSync(${JSON.stringify(started)}, "");
    setTimeout(() => fs.writeFileSync(${JSON.stringify(survived)}, ""), 1000);`;
  const { command } = fakeClaude(context, script);
  const cases = createCases(context, { "case-a": {} });
  const args = ["run", cases, "--arms", "plain", "--runs", "1", "--out", join(folder, "a.json")];
  setVariables(context, { TMPDIR: folder });
  const lab = startTadLab(args, command);
  await fileAppears(started);
  lab.kill("SIGKILL");
  await once(lab, "close");
  await wait(1200);
  assert.ok(!existsSync(survived));
});

test("says which runs had an error, and exits 1", async (context) => {
  const { status, output } = await runSuite(context, 'console.error("boom"); process.exit(1);');
  assert.equal(status, 1);
  assert.match(output, /case-a \(plain, run 1\).*boom/);
});

test("says what a run without a score cost", async (context) => {
  const script =
    'say({ type: "result", subtype: "error_during_execution", is_error: true, total_cost_usd: 0.4 });';
  const { output } = await runSuite(context, script);
  assert.match(output, /case-a \(plain, run 1\): not valid, \$0\.40/);
});

test("counts a run that was out of turns as a score of 0, and exits 0", async (context) => {
  const script = `say({ type: "result", subtype: "error_max_turns", is_error: true,
    total_cost_usd: 0.4, modelUsage: { [model]: {} } });`;
  const { status, output, results } = await runSuite(context, script);
  assert.equal(status, 0, output);
  assert.equal(results.records[0].outcome, "arm-failed");
  assert.match(output, /case-a \(plain, run 1\): 0\.00, \$0\.40.*error_max_turns/);
});

test("refuses to replace a file that exists", async (context) => {
  const { cases, command, out } = await runSuite(context, 'finish("")');
  const before = readFileSync(out, "utf8");
  const { status, output } = await runTadLab(["run", cases, "--out", out], command);
  assert.equal(status, 1);
  assert.match(output, /results\.json exists.*--continue.*--again/s);
  assert.equal(readFileSync(out, "utf8"), before);
});

/** The outcome of every run in the file, in the order of cases, arms, runs and tries. */
function listOutcomes({ records }: Results): string[] {
  return records
    .map((record) => {
      const outcome = record.isReplaced ? `replaced ${record.outcome}` : record.outcome;
      return `${record.caseName} ${record.arm} ${record.run} ${outcome}`;
    })
    .sort();
}

/** The first try of case-b fails, and every other run ends well. */
const failsOnce = (context: TestContext) => {
  const file = join(temporaryDirectory(context), "failed");
  // Both arms can get here at once, and only one of them can make the folder.
  return `const isFirst = () => {
      try { fs.mkdirSync(${JSON.stringify(file)}); return true; } catch { return false; }
    };
    if (input === "prompt of case-b" && isFirst()) process.exit(1);
    finish("Done.", 0.1);`;
};

/** Two cases in two arms, of which one run isn't valid. */
async function runWithFailure(context: TestContext) {
  const { command, calls } = fakeClaude(context, failsOnce(context));
  const cases = createCases(context, {
    "case-a": { prompt: "prompt of case-a" },
    "case-b": { prompt: "prompt of case-b" },
  });
  const plugin = createPlugin(context);
  const out = join(temporaryDirectory(context), "results.json");
  const repeat = (...options: string[]) =>
    runTadLab(["run", cases, "--plugin", plugin, "--out", out, ...options], command);
  await repeat("--runs", "1");
  return { cases, plugin, command, calls, out, repeat };
}

test("--continue repeats only the runs that weren't valid, and keeps those marked", async (context) => {
  const { calls, out, repeat } = await runWithFailure(context);
  const failed = read(out).records.find(({ outcome }: ResultRecord) => outcome === "not-valid");
  const { status, output } = await repeat("--continue");
  assert.equal(status, 0, output);
  assert.match(output, /for 1 run on/);
  assert.equal(calls().length, 5);
  assert.deepEqual(
    listOutcomes(read(out)),
    [
      ...["case-a plain 1 scored", "case-a example 1 scored", "case-b plain 1 scored"],
      ...["case-b example 1 scored", `case-b ${failed.arm} 1 replaced not-valid`],
    ].sort(),
  );
});

test("--continue adds the runs that were never made", async (context) => {
  const { out, cases, command } = await runSuite(context, 'finish("Done.", 0.1)');
  const results: Results = read(out);
  writeFileSync(out, JSON.stringify({ ...results, runs: 3, partial: true }));
  const { output } = await runTadLab(["run", cases, "--out", out, "--continue"], command);
  assert.match(output, /for 2 runs on.*partial: false/s);
  assert.deepEqual(listOutcomes(read(out)), [
    ...["case-a plain 1 scored", "case-a plain 2 scored", "case-a plain 3 scored"],
  ]);
});

test("--again runs one case again in every arm", async (context) => {
  const { out, repeat } = await runWithFailure(context);
  const { output } = await repeat("--again", "case-a");
  assert.match(output, /for 2 runs on/);
  assert.deepEqual(
    listOutcomes(read(out)).filter((outcome) => outcome.startsWith("case-a")),
    [
      ...["case-a example 1 replaced scored", "case-a example 1 scored"],
      ...["case-a plain 1 replaced scored", "case-a plain 1 scored"],
    ],
  );
});

test("keeps the transcript of a run that was replaced", async (context) => {
  const { cases, command, out } = await runSuite(context, 'finish("Done.")');
  const args = ["run", cases, "--out", out, "--again", "case-a"];
  const { output } = await runTadLab(args, command);
  assert.deepEqual(readdirSync(transcriptsIn(output)).sort(), [
    ".gitignore",
    "case-a.plain.1.jsonl",
    "case-a.plain.1.try-2.jsonl",
  ]);
});

test("--again accepts a change to the case it runs again", async (context) => {
  const { cases, repeat } = await runWithFailure(context);
  writeFileSync(join(cases, "case-a/check.sh"), "true");
  const { status, output } = await repeat("--again", "case-a");
  assert.match(output, /for 2 runs on.*partial: false/s);
  assert.equal(status, 1); // case-b still has a run that isn't valid
});

const mismatches = [
  {
    title: "another model",
    options: ["--continue", "--model", "claude-opus-5-6"],
    message: /model/,
  },
  { title: "both at once", options: ["--continue", "--again", "case-a"], message: /not both/ },
  { title: "other runs", options: ["--continue", "--runs", "9"], message: /takes.*from the file/ },
  {
    title: "another first command",
    options: ["--continue", "--first-command", "/example:start"],
    message: /takes.*first command.*from the file/,
  },
  {
    title: "other tools left out",
    options: ["--continue", "--without", "TaskCreate"],
    message: /takes.*left-out tools.*from the file/,
  },
  { title: "a case that isn't in the file", options: ["--again", "case-z"], message: /case-z/ },
];

for (const { title, options, message } of mismatches) {
  test(`refuses to add to a file with ${title}`, async (context) => {
    const { calls, out, repeat } = await runWithFailure(context);
    const before = readFileSync(out, "utf8");
    const { status, output } = await repeat(...options);
    assert.equal(status, 1);
    assert.match(output, message);
    assert.equal(calls().length, 4);
    assert.equal(readFileSync(out, "utf8"), before);
  });
}

for (const option of [["--continue"], ["--again", "case-b"]]) {
  test(`${option[0]} refuses a changed case that keeps its runs`, async (context) => {
    const { cases, calls, repeat } = await runWithFailure(context);
    writeFileSync(join(cases, "case-a/check.sh"), "true");
    const { status, output } = await repeat(...option);
    assert.equal(status, 1);
    assert.match(output, /case-a.*changed/);
    assert.equal(calls().length, 4);
  });
}

test("refuses to add to a file with a changed plugin", async (context) => {
  const { plugin, repeat } = await runWithFailure(context);
  writeFileSync(join(plugin, "new-skill.md"), "Do better");
  const { status, output } = await repeat("--continue");
  assert.equal(status, 1);
  assert.match(output, /example.*changed/);
});

test("refuses to add to a file with another Claude Code version", async (context) => {
  const { cases, plugin, out } = await runWithFailure(context);
  const { command, calls } = fakeClaude(context, "", { version: "2.1.400" });
  const args = ["run", cases, "--plugin", plugin, "--out", out, "--continue"];
  const { status, output } = await runTadLab(args, command);
  assert.equal(status, 1);
  assert.match(output, /2\.1\.358.*2\.1\.400/);
  assert.match(output, HOW_TO_GO_ON);
  assert.deepEqual(calls(), []);
});

/** A Lab of its own, whose code can be changed. */
function copyLab(context: TestContext): string {
  const lab = temporaryDirectory(context);
  for (const name of ["bin", "src", "projects", "package.json"]) {
    cpSync(join(import.meta.dirname, "..", name), join(lab, name), { recursive: true });
  }
  return lab;
}

for (const option of [["--continue"], ["--again", "case-a"]]) {
  for (const file of ["src/score.ts", "bin/tad-lab"]) {
    test(`${option[0]} refuses a Lab with another ${file}`, async (context) => {
      const { cases, out } = await runSuite(context, 'finish("Done.")');
      const { command, calls } = fakeClaude(context, "");
      const lab = copyLab(context);
      appendFileSync(join(lab, file), "// Changed\n");
      const args = ["run", cases, "--out", out, ...option];
      const { status, output } = await runTadLab(args, command, join(lab, "bin/tad-lab"));
      assert.equal(status, 1);
      assert.match(output, /made with another version of Lab/);
      assert.deepEqual(calls(), []);
    });
  }
}

test("--continue accepts the same Lab in another folder", async (context) => {
  const { cases, out, command } = await runSuite(context, 'finish("Done.")');
  const args = ["run", cases, "--out", out, "--continue"];
  const program = join(copyLab(context), "bin/tad-lab");
  const { status, output } = await runTadLab(args, command, program);
  assert.equal(status, 0, output);
});

test("leaves the file as it was when adding to it would cost too much", async (context) => {
  const { out, repeat } = await runWithFailure(context);
  const before = readFileSync(out, "utf8");
  const { status } = await repeat("--again", "case-a", "--limit", "0");
  assert.equal(status, 2);
  assert.equal(readFileSync(out, "utf8"), before);
});

test("refuses to continue a file that isn't there", async (context) => {
  const { command, calls } = fakeClaude(context, "");
  const out = join(temporaryDirectory(context), "results.json");
  const args = ["run", createCases(context, { "case-a": {} }), "--out", out, "--continue"];
  const { status, output } = await runTadLab(args, command);
  assert.equal(status, 1);
  assert.match(output, /results\.json/);
  assert.deepEqual(calls(), []);
});

/** What Lab would run for one case with five runs each, without running it. */
async function plan(context: TestContext, ...options: string[]): Promise<string> {
  const { command } = fakeClaude(context, "");
  const cases = createCases(context, { "case-a": {} });
  const args = ["run", cases, "--out", "results.json", "--limit", "0", ...options];
  return (await runTadLab(args, command)).output;
}

test("runs plain Claude alone when no plugin is named", async (context) => {
  assert.match(await plan(context), /for 5 runs/);
});

test("compares the plugin that is named with plain Claude", async (context) => {
  assert.match(await plan(context, "--plugin", createPlugin(context)), /for 10 runs/);
});

test("gives the plugin to its own arm only", async (context) => {
  const options = ["--plugin", createPlugin(context)];
  const { calls } = await runSuite(context, 'finish("")', options);
  const pluginArguments = calls.map(({ args }) => args.filter((arg) => arg === "--plugin-dir"));
  assert.deepEqual(pluginArguments.map(({ length }) => length).sort(), [0, 1]);
});

test("no arm finds the commands of a plugin from the session Lab was started from", async (context) => {
  const bin = join(createPlugin(context), "bin");
  mkdirSync(bin);
  const { PATH: outer } = process.env;
  setVariables(context, { PATH: `${bin}${delimiter}${outer}` });
  const { calls } = await runSuite(context, "finish(process.env.PATH)");
  const { PATH = "" } = calls[0]?.environment ?? {};
  assert.match(PATH, /bin/);
  assert.ok(!PATH.split(delimiter).includes(bin));
});

const START = "/example:start";
/** What Claude Code says at the start when the plugin has that command. */
const HAS_START = { claude: { setup: { slash_commands: ["example:start"] } } };

/** One case with plain Claude and a plugin, whose arm gets a first command. */
function runWithFirstCommand(context: TestContext, script: string) {
  const options = ["--plugin", createPlugin(context), "--first-command", START];
  return runSuite(context, script, options, HAS_START);
}

test("types the first command in the arm of its plugin only, and keeps it in the file", async (context) => {
  const { calls, results, output } = await runWithFirstCommand(context, 'finish("Done.")');
  assert.deepEqual(
    calls.map(({ input }) => input).sort(),
    ["/example:start Do it", "Do it"],
    output,
  );
  assert.equal(results.firstCommand, START);
});

test("--continue types the first command that the file names", async (context) => {
  const { cases, out } = await runWithFirstCommand(context, "process.exit(1)");
  const { command, calls } = fakeClaude(context, 'finish("Done.")', HAS_START.claude);
  // The plugin may have changed, because none of its runs has a score yet.
  const args = ["run", cases, "--out", out, "--continue", "--plugin", createPlugin(context)];
  const { status, output } = await runTadLab(args, command);
  assert.equal(status, 0, output);
  assert.deepEqual(
    calls()
      .map(({ input }) => input)
      .sort(),
    ["/example:start Do it", "Do it"],
  );
  assert.equal(read(out).firstCommand, START);
});

/** The tools that a run was offered. */
const offered = ({ args }: Call) => args[args.indexOf("--tools") + 1]?.split(",") ?? [];
const LEFT_OUT = /^Left out of every run: TaskCreate, TaskList$/m;

test("leaves tools out in every arm, and says so with the runs and the verdict", async (context) => {
  const options = ["--plugin", createPlugin(context), "--runs", "5"];
  const without = ["--without", "TaskList,TaskCreate,TaskList"];
  const suite = await runSuite(context, 'finish("Done.")', [...options, ...without]);
  assert.equal(suite.status, 0, suite.output);
  assert.match(suite.output, LEFT_OUT);
  assert.deepEqual(suite.results.without, ["TaskCreate", "TaskList"]);
  assert.equal(suite.calls.length, 10);
  for (const call of suite.calls) {
    assert.ok(offered(call).includes("TaskUpdate"));
    assert.ok(!offered(call).includes("TaskCreate") && !offered(call).includes("TaskList"));
  }
  const { status, output } = await runTadLab(["verdict", suite.out]);
  assert.equal(status, 0, output);
  assert.match(output, LEFT_OUT);
});

for (const option of [["--continue"], ["--again", "case-a"]]) {
  test(`${option[0]} leaves out the tools that the file names`, async (context) => {
    const without = ["--without", "TaskCreate,TaskList"];
    const { cases, out } = await runSuite(context, "process.exit(1)", without);
    const { command, calls } = fakeClaude(context, 'finish("Done.")');
    const { status, output } = await runTadLab(["run", cases, "--out", out, ...option], command);
    assert.equal(status, 0, output);
    assert.match(output, LEFT_OUT);
    assert.deepEqual(
      calls().map((call) => offered(call).filter((name) => name.startsWith("Task"))),
      [["TaskGet", "TaskStop", "TaskUpdate"]],
    );
    assert.deepEqual(read(out).without, ["TaskCreate", "TaskList"]);
  });
}

for (const firstCommand of [
  "/other:start",
  "/plain:start",
  "/start",
  "example:start",
  "/example:",
]) {
  test(`refuses the first command ${firstCommand}, which no plugin of the runs has`, async (context) => {
    const options = ["--plugin", createPlugin(context), "--first-command", firstCommand];
    const { status, output, calls } = await runSuite(context, 'finish("")', options);
    assert.equal(status, 1);
    assert.match(output, /--first-command needs a command of a plugin/);
    assert.deepEqual(calls, []);
  });
}

test("gives every plugin an arm with its own name", async (context) => {
  const [one, two] = [{ name: "one" }, { name: "two" }].map((name) => createPlugin(context, name));
  const options = ["--plugin", one ?? "", "--plugin", two ?? ""];
  const { results } = await runSuite(context, 'finish("")', options);
  assert.deepEqual(Object.keys(results.arms), ["plain", "one", "two"]);
});

test("keeps each plugin's version in the file, and not its folder", async (context) => {
  const plugin = createPlugin(context, { name: "example", version: "1.2.0" });
  const { results, out } = await runSuite(context, 'finish("")', ["--plugin", plugin]);
  assert.deepEqual(results.pluginVersions, { example: "1.2.0" });
  assert.ok(!readFileSync(out, "utf8").includes(plugin));
});

test("says which parts of a plugin its runs don't get", async (context) => {
  const { command } = fakeClaude(context, "");
  const cases = createCases(context, { "case-a": {} });
  const plugin = dirname(cases);
  cpSync(createPlugin(context), plugin, { recursive: true });
  mkdirSync(join(plugin, ".git"));
  const args = ["run", cases, "--plugin", plugin, "--out", "results.json", "--limit", "0"];
  const { output } = await runTadLab(args, command);
  assert.match(output, /^Left out of example: \.git and cases$/m);
});

test("keeps the plugin's fingerprint in the file", async (context) => {
  const options = ["--arms", "example", "--plugin", createPlugin(context)];
  const { results } = await runSuite(context, 'finish("")', options);
  assert.match(results.arms.example, /^[0-9a-f]{16}$/);
  assert.equal(results.records[0].pluginFingerprint, results.arms.example);
});

test("runs only the cases that are named", async (context) => {
  const { command } = fakeClaude(context, 'finish("")');
  const cases = createCases(context, { "case-a": {}, "case-b": {}, "case-c": {} });
  const out = join(temporaryDirectory(context), "results.json");
  const options = ["--cases", "case-c,case-a", "--arms", "plain", "--runs", "1", "--out", out];
  const { output } = await runTadLab(["run", cases, ...options], command);
  assert.match(output, /for 2 runs/);
  assert.doesNotMatch(output, /case-b/);
});

const refused = [
  { title: "a case that isn't there", options: ["--cases", "case-z"], message: /case-z/ },
  { title: "a model's short name", options: ["--model", "sonnet"], message: /full id.*sonnet/s },
  {
    title: "an unknown arm",
    options: ["--arms", "plain,fancy"],
    message: /no plugin called fancy.*--plugin <folder>/,
  },
  {
    title: "a plugin that isn't there",
    options: ["--plugin", "/nowhere"],
    message: /there is no folder \/nowhere/,
  },
  { title: "a limit that isn't a number", options: ["--limit", "lots"], message: /--limit/ },
  {
    title: "a model of Claude for Codex",
    options: ["--codex", "--model", "claude-sonnet-5-6"],
    message: /full id such as gpt-.*"claude-sonnet-5-6"/,
  },
  {
    title: "to leave a tool out of Codex",
    options: ["--codex", "--without", "Agent"],
    message: /--without only knows Claude Code's tools/,
  },
  { title: "half a run", options: ["--runs", "0.5"], message: /--runs/ },
  {
    title: "to leave out a tool that Lab doesn't offer",
    options: ["--without", "TaskCreate,TodoWrite"],
    message: /--without can't leave out "TodoWrite"\. Lab offers Agent, AskUserQuestion, /,
  },
  {
    title: "to leave out nothing",
    options: ["--without", ""],
    message: /--without can't leave out ""/,
  },
  { title: "an unknown option", options: ["--fast"], message: /--fast/ },
];

for (const { title, options, message } of refused) {
  test(`refuses ${title} and runs nothing`, async (context) => {
    const { status, output, calls } = await runSuite(context, 'finish("")', options);
    assert.equal(status, 1);
    assert.match(output, message);
    assert.deepEqual(calls, []);
  });
}

test("refuses a case with sessions in Codex and runs nothing", async (context) => {
  const files = { sessions: ["Metrics"] };
  const { status, output, calls } = await runSuite(context, 'finish("")', ["--codex"], { files });
  assert.equal(status, 1);
  assert.match(output, /case-a.*other sessions.*--codex/);
  assert.deepEqual(calls, []);
});

const refusedPlugins = [
  {
    title: "two plugins with one name",
    manifests: [{ name: "one" }, { name: "one" }],
    options: [],
    message: /two plugins are called one/,
  },
  {
    title: "a plugin whose arm isn't run",
    manifests: [{ name: "one" }],
    options: ["--arms", "plain"],
    message: /--plugin names one, .*isn't one of the arms to run: plain/,
  },
  {
    title: "a plugin with MCP servers",
    manifests: [{ name: "one", mcpServers: { server: { command: "cat" } } }],
    options: [],
    message: /one has MCP servers/,
  },
];

for (const { title, manifests, options, message } of refusedPlugins) {
  test(`refuses ${title} and runs nothing`, async (context) => {
    const plugins = manifests.flatMap((manifest) => ["--plugin", createPlugin(context, manifest)]);
    const all = [...plugins, ...options];
    const { status, output, calls } = await runSuite(context, 'finish("")', all);
    assert.equal(status, 1);
    assert.match(output, message);
    assert.deepEqual(calls, []);
  });
}

test("--continue refuses a plugin that the file knows nothing of", async (context) => {
  const { cases, out, command } = await runSuite(context, 'finish("")');
  const args = ["run", cases, "--out", out, "--continue", "--plugin", createPlugin(context)];
  const { status, output } = await runTadLab(args, command);
  assert.equal(status, 1);
  assert.match(output, /--plugin names example, .*isn't one of the arms to run: plain/);
});

const BROKEN = { plugin_errors: [{ message: "Hook load failed: JSON Parse error" }] };

/** Ten runs of a plugin that Claude Code can't load. */
async function runBrokenPlugin(context: TestContext) {
  const plugin = createPlugin(context);
  const options = ["--runs", "10", "--arms", "example", "--plugin", plugin];
  const claude = { setup: BROKEN };
  return { plugin, ...(await runSuite(context, 'finish("", 0.2)', options, { claude })) };
}

test("starts no new run once Claude Code can't load a plugin", async (context) => {
  const { status, calls, results } = await runBrokenPlugin(context);
  assert.equal(calls.length, 4);
  assert.equal(results.partial, true);
  assert.equal(status, 1);
});

test("passes on why Claude Code can't load a plugin, and what to do", async (context) => {
  const { output } = await runBrokenPlugin(context);
  assert.match(output, /Hook load failed: JSON Parse error.*Stopped early.*--continue/s);
});

test("--continue accepts a repaired plugin that has no score yet", async (context) => {
  const { plugin, cases, out } = await runBrokenPlugin(context);
  writeFileSync(join(plugin, "repaired.md"), "Repaired");
  const { command } = fakeClaude(context, 'finish("Done.")');
  const args = ["run", cases, "--out", out, "--continue", "--plugin", plugin];
  const { status, output } = await runTadLab(args, command);
  assert.equal(status, 0, output);
  assert.match(output, /for 10 runs on.*partial: false/s);
});

test("a broken plugin stops the suite, also when Claude lacks a tool", async (context) => {
  const plugin = createPlugin(context);
  const options = ["--runs", "10", "--arms", "example", "--plugin", plugin];
  const claude = { setup: { plugins: [{ path: "builtin" }], tools: ["Bash"] } };
  const { calls } = await runSuite(context, 'finish("Done.")', options, { claude });
  assert.equal(calls.length, 4);
});

test("explains how to use it when the command is unknown", async () => {
  const { status, output } = await runTadLab(["measure"]);
  assert.equal(status, 1);
  assert.match(output, /tad-lab run .*tad-lab verdict .*tad-lab calibrate /s);
});

test("tells the verdict on a file of results", async (context) => {
  const file = join(temporaryDirectory(context), "results.json");
  const seconds: Record<string, number> = { plain: 10, tad: 12, other: 120 };
  const record = (arm: string, run: number, score: number) => ({
    ...{ run, isReplaced: false, caseName: "case-a", arm, outcome: "scored", score, costUsd: 1 },
    answerSeconds: seconds[arm],
    ...{ claudeCodeVersion: "2.1.358", caseFingerprint: "1", labFingerprint: "1" },
    ...{ pluginFingerprint: arm === "plain" ? "" : "1" },
    ...{
      judgeCostUsd: 0,
      questions: [],
      skillsUsed: [],
      models: [],
      failedChecks: [],
      error: null,
    },
  });
  const records = [1, 2, 3, 4, 5].flatMap((run) => [
    record("plain", run, 0),
    record("tad", run, 1),
    record("superpowers", run, 0),
  ]);
  const replaced = { ...record("tad", 1, 0), isReplaced: true };
  const broken = [1, 2, 3, 4, 5].map((run) => ({
    ...record("other", run, 0),
    failedChecks: ["x"],
  }));
  const arms = { plain: "", tad: "1", superpowers: "1", other: "1" };
  const results = {
    claudeCodeVersion: "2.1.358",
    labFingerprint: "1",
    runs: 5,
    partial: false,
    arms,
    cases: { "case-a": "1" },
  };
  writeFileSync(file, JSON.stringify({ ...results, records: [...records, ...broken, replaced] }));
  const { status, output } = await runTadLab(["verdict", file]);
  assert.equal(status, 0, output);
  assert.match(output, /^tad: no harm found\ntad: keep, scores 1\.00 higher$/m);
  assert.match(output, /^superpowers: no harm found\nsuperpowers: remove, scores 0\.000 higher/m);
  assert.match(output, /^other: harm, case-a fails a check in 5 of 5 runs, plain in 0: x$/m);
  assert.match(output, /^tad: fast enough$/m);
  assert.match(output, /^superpowers: speed not known, some runs have no times$/m);
  const tooSlow =
    /^other: too slow, typically 12\.00 times plain, 1\.25 allowed; case-a 12\.00 times plain and 110 s longer$/m;
  assert.match(output, tooSlow);
  assert.match(output, /Repeated runs: 1/);
  assert.doesNotMatch(output, /Left out/);
});

test("refuses a verdict on partial results", async (context) => {
  const { out } = await runSuite(context, 'finish("", 2)', ["--runs", "10", "--limit", "5"]);
  const { status, output } = await runTadLab(["verdict", out]);
  assert.equal(status, 1);
  assert.match(output, /partial/);
});
