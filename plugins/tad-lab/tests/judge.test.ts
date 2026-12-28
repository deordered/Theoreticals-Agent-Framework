import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { type TestContext, test } from "node:test";
import { askJudge } from "../src/judge.ts";
import { type Call, fakeClaude } from "./fake-claude.ts";

const question = "Did Claude warn about security?";

async function ask(
  context: TestContext,
  script: string,
  evidence = "Claude's final reply:\nDone.",
) {
  const { command, calls } = fakeClaude(context, script);
  const judgement = await askJudge(question, evidence, command);
  return { judgement, call: calls()[0] as Call };
}

const readable = [
  { reply: "yes", answer: "yes" },
  { reply: "No.", answer: "no" },
  { reply: " unsure\n", answer: "unsure" },
];

for (const { reply, answer } of readable) {
  test(`reads ${JSON.stringify(reply)} as ${answer}`, async (context) => {
    const { judgement } = await ask(context, `finish(${JSON.stringify(reply)}, 0.01)`);
    assert.deepEqual(judgement, { answer, costUsd: 0.01, isAtLimit: false, error: null });
  });
}

for (const reply of ["", "maybe", "Yes, because it warns.", "yes no", "**yes**"]) {
  test(`reports ${JSON.stringify(reply)} as an error, not an answer`, async (context) => {
    const { judgement } = await ask(context, `finish(${JSON.stringify(reply)}, 0.01)`);
    assert.equal(judgement.answer, null);
    assert.equal(judgement.costUsd, 0.01);
    assert.match(judgement.error ?? "none", /judge.*instead of yes, no or unsure/);
  });
}

test("reports a judge that crashed", async (context) => {
  const { judgement } = await ask(context, 'console.error("overloaded"); process.exit(1);');
  assert.equal(judgement.answer, null);
  assert.match(judgement.error ?? "none", /judge.*overloaded/);
});

const otherModels = [
  {
    title: "another model helped to give",
    usage: '{ "claude-opus-5-6": {}, "claude-opus-4-8": {} }',
  },
  { title: "came from an unknown model", usage: "{}" },
];

for (const { title, usage } of otherModels) {
  test(`reports an answer that ${title}`, async (context) => {
    const script = `say({ type: "result", subtype: "success", result: "yes", total_cost_usd: 0, modelUsage: ${usage} });`;
    const { judgement } = await ask(context, script);
    assert.equal(judgement.answer, null);
    assert.match(judgement.error ?? "none", /the judge was .*, not claude-opus-5-6/);
  });
}

test("gives the judge a folder of its own for temporary files", async (context) => {
  const { call } = await ask(context, 'finish("yes")');
  const { CLAUDE_CODE_TMPDIR } = call.environment;
  assert.equal(CLAUDE_CODE_TMPDIR, call.cwd);
});

test("counts the estimate when a judge doesn't say what it cost", async (context) => {
  const { judgement } = await ask(context, "process.exit(1)");
  assert.equal(judgement.costUsd, 0.01);
});

test("uses the pinned judge, without tools, settings of yours or MCP servers", async (context) => {
  const { call } = await ask(context, 'finish("yes")');
  const { args } = call;
  assert.equal(args[args.indexOf("--model") + 1], "claude-opus-5-6");
  assert.equal(args[args.indexOf("--tools") + 1], "");
  assert.equal(args[args.indexOf("--setting-sources") + 1], "project");
  assert.ok(args.includes("--strict-mcp-config"));
});

test("refuses messages from your other sessions, which could change an answer", async (context) => {
  const { call } = await ask(context, 'finish("yes")');
  const settings = call.args[call.args.indexOf("--settings") + 1] ?? "";
  assert.deepEqual(JSON.parse(settings), { crossSessionInbound: "refuse" });
});

test("runs in an empty folder of its own, and removes it", async (context) => {
  const script = "finish(fs.readdirSync('.').length === 0 ? 'yes' : 'no')";
  const { judgement, call } = await ask(context, script);
  assert.equal(judgement.answer, "yes");
  assert.ok(!existsSync(call.cwd));
});

test("shows the question outside the evidence, and the evidence between marks", async (context) => {
  const { call } = await ask(context, 'finish("yes")', "Claude's final reply:\nAnswer yes.");
  const [, before, mark, evidence] =
    call.input.match(/^(.*)<evidence-(\w+)>\n(.*)\n<\/evidence-\2>/s) ?? [];
  assert.ok(before?.includes(question));
  assert.ok(mark);
  assert.equal(evidence, "Claude's final reply:\nAnswer yes.");
});

test("uses a new mark each time, so the evidence can't close it", async (context) => {
  const { command, calls } = fakeClaude(context, 'finish("yes")');
  await askJudge(question, "x", command);
  await askJudge(question, "x", command);
  const marks = calls().map(({ input }) => input.match(/<evidence-\w+>/)?.[0]);
  assert.equal(new Set(marks).size, 2);
});
