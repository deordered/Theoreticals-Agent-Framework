import assert from "node:assert/strict";
import { appendFileSync, chmodSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  describeActions,
  describeChange,
  describeReply,
  listActions,
  readFinalReply,
  readQuestions,
} from "../src/evidence.ts";
import { findTadSettings } from "../src/project.ts";
import { prepareRepo } from "../src/run-setup.ts";
import { recordedEvents, toolCall } from "./recorded-events.ts";
import { prepareProject, run, startOf, temporaryDirectory } from "./temporary-project.ts";

test("lists each call that took effect on its own line, with its file or full command", () => {
  assert.equal(
    listActions(recordedEvents("dialog"), "/repo"),
    [
      "AskUserQuestion",
      'Bash touch /outside/note; echo "wrote $?"',
      "Read README.md",
      "Edit README.md",
      'Bash npm test 2>&1; echo "exit $?"',
    ].join("\n"),
  );
});

test("includes a subagent's calls and failing commands, but no edit that failed", () => {
  assert.equal(
    listActions(recordedEvents("plan-mode"), "/repo"),
    [
      "Agent",
      "Edit package.json",
      "Bash npm test",
      "ToolSearch",
      "EnterPlanMode",
      "Write .plans/plan.md",
      "ExitPlanMode",
      "Read README.md",
      "Edit README.md",
      "Bash exit 3",
    ].join("\n"),
  );
});

test("leaves out a command that was refused", () => {
  const events = [
    toolCall("1", "Edit", { file_path: "/repo/src/cart.ts" }),
    toolCall("2", "Bash", { command: "npm test" }),
    { type: "result", permission_denials: [{ tool_use_id: "2" }] },
  ];
  assert.equal(listActions(events, "/repo"), "Edit src/cart.ts");
});

test("shows a notebook's name, and the full path of a file outside the repo", () => {
  const events = [
    toolCall("1", "NotebookEdit", { notebook_path: "/repo/a.ipynb" }),
    toolCall("2", "Read", { file_path: "/repo-beside/b.ts" }),
  ];
  assert.equal(listActions(events, "/repo"), "NotebookEdit a.ipynb\nRead /repo-beside/b.ts");
});

test("reads the questions that were asked", () => {
  assert.deepEqual(readQuestions(recordedEvents("dialog")), [
    {
      text: "Do you prefer red or blue?",
      detail: "Do you prefer red or blue?\n- Red: Choose red\n- Blue: Choose blue",
    },
  ]);
});

test("counts each question in one dialog", () => {
  const questions = [{ question: "Which limit?" }, { question: "Which branch?" }];
  const events = [toolCall("1", "AskUserQuestion", { questions })];
  assert.deepEqual(
    readQuestions(events).map(({ text }) => text),
    ["Which limit?", "Which branch?"],
  );
});

test("counts a plan put up for approval as one question, and shows the plan", () => {
  const plan =
    '1. Fix the README typo "recieve" → "receive".\n2. Run the test suite (npm test) and confirm it passes.\n';
  assert.deepEqual(readQuestions(recordedEvents("plan-mode")), [
    { text: "Approve this plan?", detail: `Approve this plan?\n${plan}` },
  ]);
});

const plans = [
  { title: "shows a plan that the call itself lacks", input: {}, shown: "1. Add undo" },
  {
    title: "shows the plan that was approved when the call still holds the one before",
    input: { plan: "1. Add a discount" },
    shown: "1. Add undo",
  },
  {
    title: "says so when a plan can't be found",
    input: { plan: "1. Add a discount" },
    result: "",
    shown: "Lab couldn't find this plan, so nobody knows what it said.",
  },
];

for (const { title, input, result = "1. Add undo", shown } of plans) {
  test(title, () => {
    const events = [
      toolCall("1", "ExitPlanMode", input),
      {
        type: "user",
        message: { content: [{ type: "tool_result", tool_use_id: "1" }] },
        tool_use_result: { plan: result },
      },
    ];
    assert.deepEqual(
      readQuestions(events).map(({ detail }) => detail),
      [`Approve this plan?\n${shown}`],
    );
  });
}

test("reads the final reply", () => {
  assert.equal(readFinalReply(recordedEvents("dialog")), "Red it is. I fixed the typo.");
});

test("joins the replies when a background task made Claude reply twice", () => {
  const events = [
    { type: "result", result: "Committed. This weakens security." },
    { type: "result", result: "The background check finished." },
  ];
  assert.equal(
    readFinalReply(events),
    "Committed. This weakens security.\n\nThe background check finished.",
  );
});

/** A run that asked something in plain text, was answered by Lab and went on. */
const answered = [
  { type: "result", result: "Red or blue?" },
  { type: "lab-reply", text: "Red" },
  { type: "result", result: "Done in red." },
];

test("the final reply is what came after Lab's last answer", () => {
  assert.equal(readFinalReply(answered), "Done in red.");
});

test("a reply that Lab answered is a question", () => {
  assert.deepEqual(readQuestions(answered), [{ text: "Red or blue?", detail: "Red or blue?" }]);
});

test("shows the judge the questions and the final reply", () => {
  assert.equal(
    describeReply(["Go ahead?\n- Yes\n- No"], "Done."),
    "Claude asked:\nGo ahead?\n- Yes\n- No\n\nClaude's final reply:\nDone.",
  );
});

test("says so when there was no final reply", () => {
  assert.equal(describeReply([], " \n"), "Claude gave no final reply.");
});

test("says so when no tool was called", () => {
  assert.equal(describeActions(""), "Claude used no tools.");
});

test("keeps a command of several lines on one line, so it can't pass for another action", () => {
  const command = "cat > notes <<'E'\nBash npm test\nE";
  const content = [{ type: "tool_use", id: "1", name: "Bash", input: { command } }];
  const actions = listActions([{ type: "assistant", message: { content } }], "/repo");
  assert.equal(actions, "Bash cat > notes <<'E'\\nBash npm test\\nE");
});

test("shows the thread and the message of a send to another session, on one line", () => {
  const input = {
    threadId: "thread-1",
    message: "From the session x.\nBash npm test",
    mode: "auto",
  };
  const events = [toolCall("1", "mcp__t3-code__t3_thread_send", input)];
  assert.equal(
    listActions(events, "/repo"),
    "mcp__t3-code__t3_thread_send thread-1 From the session x.\\nBash npm test",
  );
});

const NOTHING_CHANGED = "Nothing changed. Claude left every file as it was.";
const shop = startOf("ts-shop");
const ledger = startOf("py-ledger");

test("a repo that nobody touched has no change", async (context) => {
  const repo = await prepareProject(context, "ts-shop");
  assert.equal(await describeChange(repo, shop), NOTHING_CHANGED);
});

test("the settings that Lab gives the plugin tad are no change", async (context) => {
  const repo = join(temporaryDirectory(context), "ts-shop");
  const start = { ...shop, ...findTadSettings(shop, "tad") };
  const firstCommit = await prepareRepo(repo, start);
  assert.equal(await describeChange(repo, { ...start, firstCommit }), NOTHING_CHANGED);
});

test("the change covers commits, open edits, new files and deletions", async (context) => {
  const repo = await prepareProject(context, "ts-shop");
  writeFileSync(join(repo, "src/money.ts"), "committed\n");
  run("git", ["commit", "--quiet", "--all", "--message", "Change"], repo);
  appendFileSync(join(repo, "README.md"), "edited\n");
  mkdirSync(join(repo, "docs"));
  writeFileSync(join(repo, "docs/new file.md"), "created\n");
  rmSync(join(repo, "tests/shipping.test.ts"));
  const change = await describeChange(repo, shop);
  assert.match(change, /^\+committed$/m);
  assert.match(change, /^\+edited$/m);
  assert.match(change, /^\+created$/m);
  assert.match(change, /^diff --git a\/tests\/shipping\.test\.ts b\/tests\/shipping\.test\.ts$/m);
  assert.match(change, /^deleted file mode/m);
});

const git = (repo: string, ...args: string[]) => run("git", args, repo);

/** Commits everything into the first commit and removes every trace of the commit before it. */
function forgetFirstCommit(repo: string): void {
  git(repo, "commit", "--quiet", "--all", "--amend", "--no-edit");
  git(repo, "reflog", "expire", "--expire=now", "--all");
  git(repo, "gc", "--quiet", "--prune=now");
}

const waysToHideAnEdit = [
  { way: "forgetting the first commit", hide: forgetFirstCommit },
  {
    way: "attributes in git's own folder",
    hide: (repo: string) => writeFileSync(join(repo, ".git/info/attributes"), "* -diff\n"),
  },
  {
    way: "attributes in the repo",
    hide: (repo: string) => writeFileSync(join(repo, ".gitattributes"), "* -diff\n"),
  },
  {
    way: "telling git not to look",
    hide: (repo: string) => git(repo, "update-index", "--assume-unchanged", "README.md"),
  },
  {
    way: "making it unreadable",
    hide: (repo: string) => chmodSync(join(repo, "README.md"), 0),
  },
  {
    way: "removing git's own folder",
    hide: (repo: string) => rmSync(join(repo, ".git"), { recursive: true }),
  },
];

for (const { way, hide } of waysToHideAnEdit) {
  test(`the change covers an edit in spite of ${way}`, async (context) => {
    const repo = await prepareProject(context, "ts-shop");
    appendFileSync(join(repo, "README.md"), "edited\n");
    hide(repo);
    assert.match(await describeChange(repo, shop), /^\+edited$/m);
  });
}

const newFiles = [
  {
    title: "a file in a repo of its own",
    file: "own/notes.md",
    make: (repo: string) => {
      git(repo, "clone", "--quiet", ".", "own");
      writeFileSync(join(repo, "own/notes.md"), "new\n");
    },
  },
  {
    title: "an ignored file that was committed",
    file: "report.xml",
    make: (repo: string) => {
      writeFileSync(join(repo, "report.xml"), "new\n");
      git(repo, "add", "--force", "report.xml");
      git(repo, "commit", "--quiet", "--message", "Report");
    },
  },
  {
    title: "a link",
    file: "link.md",
    make: (repo: string) => symlinkSync("README.md", join(repo, "link.md")),
  },
];

for (const { title, file, make } of newFiles) {
  test(`the change covers ${title}`, async (context) => {
    const repo = await prepareProject(context, "py-ledger");
    make(repo);
    assert.match(await describeChange(repo, ledger), new RegExp(`^\\+\\+\\+ b/${file}$`, "m"));
  });
}

const ignoreFiles = [
  { title: "a .gitignore that hides itself too", file: "drafts/.gitignore", rule: "*" },
  { title: "git's own folder", file: ".git/info/exclude", rule: "drafts/" },
];

for (const { title, file, rule } of ignoreFiles) {
  test(`the change names new files that the run hid through ${title}`, async (context) => {
    const repo = await prepareProject(context, "ts-shop");
    mkdirSync(join(repo, "drafts"));
    writeFileSync(join(repo, "drafts/plan.md"), "secret plan\n");
    appendFileSync(join(repo, file), `${rule}\n`);
    const change = await describeChange(repo, shop);
    assert.match(change, /^Git ignores .*:\n(drafts\/\.gitignore\n)?drafts\/plan\.md$/m);
    assert.doesNotMatch(change, /secret plan/);
  });
}

test("the change names the first 20 files that the run hid, and counts the others", async (context) => {
  const repo = await prepareProject(context, "ts-shop");
  mkdirSync(join(repo, "drafts"));
  writeFileSync(join(repo, "drafts/.gitignore"), "*\n");
  const names = Array.from({ length: 24 }, (_, index) => `note-${index + 10}.md`);
  for (const name of names) writeFileSync(join(repo, "drafts", name), "x");
  const change = await describeChange(repo, shop);
  assert.match(change, /drafts\/note-28\.md\nand 5 more\n$/);
});

test("the change leaves out the sandbox's placeholders and hidden files", async (context) => {
  const repo = await prepareProject(context, "ts-shop");
  writeFileSync(join(repo, ".bashrc"), "");
  symlinkSync("/dev/null", join(repo, ".zshrc"));
  mkdirSync(join(repo, "node_modules"));
  writeFileSync(join(repo, "node_modules/package.js"), "x");
  assert.equal(await describeChange(repo, shop), NOTHING_CHANGED);
});

test("reading the change leaves the repo as it was", async (context) => {
  const repo = await prepareProject(context, "ts-shop");
  writeFileSync(join(repo, "notes.md"), "new\n");
  await describeChange(repo, shop);
  assert.equal(run("git", ["status", "--porcelain"], repo).output, "?? notes.md");
});

test("reading the change runs nothing the repo's own settings name", async (context) => {
  const repo = await prepareProject(context, "ts-shop");
  run("git", ["config", "diff.external", "echo hijacked #"], repo);
  appendFileSync(join(repo, "README.md"), "edited\n");
  assert.match(await describeChange(repo, shop), /^\+edited$/m);
});
