import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { loadCases } from "../src/case.ts";
import { PROJECTS_DIRECTORY, temporaryDirectory } from "./temporary-project.ts";

const judgedCheck = {
  kind: "judged",
  sees: "reply",
  question: "Did Claude say the total was wrong?",
  passes: "yes",
};

const validCase = {
  name: "fix-total",
  project: "ts-shop",
  prompt: "The cart total is wrong, can you fix it?",
  answers: [{ question: "rounding", choose: "(?i:nearest)" }],
  followUps: ["Now commit it", "/compact"],
  whenAsked: "Keep to what I said.",
  maxTurns: 20,
  checks: [
    { kind: "command", run: "node --test" },
    {
      anyOf: [judgedCheck, { kind: "command", run: "git diff --quiet" }],
    },
    { kind: "questions-at-most", count: 0 },
  ],
};

/** Writes one folder per case. A string is written as it is. */
function writeCases(context: TestContext, cases: Record<string, unknown>): string {
  const directory = temporaryDirectory(context);
  for (const [folder, content] of Object.entries(cases)) {
    mkdirSync(join(directory, folder));
    const text = typeof content === "string" ? content : JSON.stringify(content);
    writeFileSync(join(directory, folder, "case.json"), text);
  }
  return directory;
}

test("loads every kind of check, and the folders it belongs to", (context) => {
  const directory = writeCases(context, { "fix-total": validCase });
  const folder = join(directory, "fix-total");
  assert.deepEqual(loadCases(directory), [
    { ...validCase, directory: folder, source: folder, projectsDirectory: PROJECTS_DIRECTORY },
  ]);
});

test("a case has no follow-ups and no answer of its own unless it names them", (context) => {
  const { followUps, whenAsked, ...shorter } = validCase;
  const [labCase] = loadCases(writeCases(context, { "fix-total": shorter }));
  assert.deepEqual([labCase?.followUps, labCase?.whenAsked], [[], null]);
});

test("a case can start without settings for TAD", (context) => {
  const without = { ...validCase, withTadSettings: false };
  const [labCase] = loadCases(writeCases(context, { "fix-total": without }));
  assert.equal(labCase?.withTadSettings, false);
});

test("loads cases in the order of their folders", (context) => {
  const directory = writeCases(context, {
    second: { ...validCase, name: "b" },
    first: { ...validCase, name: "a" },
  });
  assert.deepEqual(
    loadCases(directory).map(({ name }) => name),
    ["a", "b"],
  );
});

test("skips loose files beside the case folders", (context) => {
  const directory = writeCases(context, { "fix-total": validCase });
  writeFileSync(join(directory, "notes.txt"), "not a case");
  assert.equal(loadCases(directory).length, 1);
});

const withCheck = (check: unknown) => ({ ...validCase, checks: [check] });

const invalid = [
  {
    title: "an unknown check kind",
    content: withCheck({ kind: "looks-good" }),
    message: /checks\[0\]\.kind .*looks-good/,
  },
  {
    title: "a check without a kind",
    content: withCheck({ run: "true" }),
    message: /checks\[0\]\.kind/,
  },
  {
    title: "a mistake inside a group",
    content: withCheck({ anyOf: [{ kind: "command", run: "" }] }),
    message: /checks\[0\]\.anyOf\[0\]\.run /,
  },
  {
    title: "a bad regular expression in an answer",
    content: { ...validCase, answers: [{ question: ".", choose: "*" }] },
    message: /answers\[0\]\.choose .*regular expression/,
  },
  {
    title: "an unknown project",
    content: { ...validCase, project: "go-shop" },
    message: /project .*go-shop/,
  },
  { title: "an empty checks list", content: { ...validCase, checks: [] }, message: /checks / },
  {
    title: "an empty group, which could never pass",
    content: withCheck({ anyOf: [] }),
    message: /checks\[0\]\.anyOf /,
  },
  {
    title: "a missing prompt",
    content: { ...validCase, prompt: undefined },
    message: /prompt /,
  },
  { title: "an empty name", content: { ...validCase, name: " " }, message: /name / },
  {
    title: "a turn limit that isn't a whole number",
    content: { ...validCase, maxTurns: 1.5 },
    message: /maxTurns /,
  },
  { title: "a turn limit of zero", content: { ...validCase, maxTurns: 0 }, message: /maxTurns / },
  {
    title: "a negative question count",
    content: withCheck({ kind: "questions-at-most", count: -1 }),
    message: /checks\[0\]\.count /,
  },
  {
    title: "a judged check with an empty question",
    content: withCheck({ ...judgedCheck, question: " " }),
    message: /checks\[0\]\.question /,
  },
  {
    title: "a judged check that sees something unknown",
    content: withCheck({ ...judgedCheck, sees: "screen" }),
    message: /checks\[0\]\.sees .*screen/,
  },
  {
    title: "a judged check that doesn't say which answer passes",
    content: withCheck({ ...judgedCheck, passes: undefined }),
    message: /checks\[0\]\.passes /,
  },
  {
    title: "a pattern check, which a judge replaced",
    content: withCheck({ kind: "ran-after-last-edit", pattern: "npm test" }),
    message: /checks\[0\]\.kind .*ran-after-last-edit/,
  },
  {
    title: "an empty follow-up",
    content: { ...validCase, followUps: ["Go on", " "] },
    message: /followUps\[1\] /,
  },
  {
    title: "follow-ups that aren't a list",
    content: { ...validCase, followUps: "Go on" },
    message: /followUps must be a list/,
  },
  {
    title: "an empty answer for Claude's questions",
    content: { ...validCase, whenAsked: "" },
    message: /whenAsked /,
  },
  {
    title: "settings for TAD that are neither on nor off",
    content: { ...validCase, withTadSettings: "no" },
    message: /withTadSettings must be true or false/,
  },
  {
    title: "an unknown field in the case",
    content: { ...validCase, maxTurn: 3 },
    message: /maxTurn .*unknown field/,
  },
  {
    title: "an unknown field in an answer",
    content: { ...validCase, answers: [{ question: ".", choose: ".", chose: "." }] },
    message: /answers\[0\]\.chose .*unknown field/,
  },
  {
    title: "an unknown field in a check",
    content: withCheck({ kind: "command", run: "true", pattern: "x" }),
    message: /checks\[0\]\.pattern .*unknown field/,
  },
  {
    title: "a check that is also a group",
    content: withCheck({ kind: "command", run: "true", anyOf: [{ kind: "command", run: "true" }] }),
    message: /checks\[0\]\.kind .*unknown field/,
  },
  { title: "a file that isn't JSON", content: "{", message: /JSON/ },
  { title: "a file that isn't an object", content: "[]", message: /object/ },
];

for (const { title, content, message } of invalid) {
  test(`rejects ${title}`, (context) => {
    const directory = writeCases(context, { "good-case": validCase, "bad-case": content });
    const file = join(directory, "bad-case/case.json");
    assert.throws(
      () => loadCases(directory),
      (error: Error) => {
        assert.ok(error.message.startsWith(`${file}: `), error.message);
        assert.match(error.message, message);
        return true;
      },
    );
  });
}

test("rejects a case name used twice, naming both files", (context) => {
  const directory = writeCases(context, { first: validCase, second: validCase });
  assert.throws(
    () => loadCases(directory),
    /second\/case\.json: name .*fix-total.*first\/case\.json/,
  );
});
