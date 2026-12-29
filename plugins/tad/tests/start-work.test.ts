import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { loadSettings } from "../src/settings.ts";
import { PLUGIN } from "./session.ts";
import { createRepo, run, temporaryFolder, writeFiles } from "./temporary-repo.ts";

/** Splits one of the plugin's Markdown files into its fields and its text. */
function readParts(file: string) {
  const [, frontmatter = "", body = ""] = readFileSync(join(PLUGIN, file), "utf8").split(/^---\n/m);
  const lines = frontmatter.trimEnd().split("\n");
  return { fields: Object.fromEntries(lines.map((line) => line.split(/: (.*)/))), body };
}

const { fields, body } = readParts("skills/start-work/SKILL.md");
const reviewer = readParts("agents/reviewer.md").fields;
const [, look = ""] = body.match(/^!`(.+)`$/m) ?? [];

test("only you can start it", () => {
  assert.equal(fields["disable-model-invocation"], "true");
});

test("its description says when to use it", () => {
  assert.match(fields.description, /^Use when you /);
});

test("is under 755 words, so all of it comes back after compaction", () => {
  assert.ok(body.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length < 755);
});

test("passes on what you type after the command", () => {
  assert.match(body, /\$ARGUMENTS/);
});

test("its example is a settings file that works", (context) => {
  const [, example = ""] = body.match(/offer `(\{.*?\})`/) ?? [];
  const root = temporaryFolder(context);
  writeFiles(root, { ".claude/tad.json": example });
  assert.deepEqual(loadSettings(root)?.checks, ["npm test"]);
});

test("starts with where the repo stands", (context) => {
  // biome-ignore lint/suspicious/noTemplateCurlyInString: Claude Code fills it in
  const command = look.replace("${CLAUDE_SKILL_DIR}", join(PLUGIN, "skills/start-work"));
  assert.match(run("sh", ["-c", command], createRepo(context)).output, /^[0-9a-f]+ Save$/m);
});

test("may run that one command without asking, and no other", () => {
  assert.equal(fields["allowed-tools"], `Bash(${look})`);
});

test("has its reviews done by the plugin's own agent", () => {
  assert.match(body, new RegExp(`subagent_type: "tad:${reviewer.name}"`));
});

test("the reviewer is Opus, in the background", () => {
  assert.deepEqual([reviewer.model, reviewer.background], ["opus", "true"]);
});

test("the reviewer has only these tools", () => {
  assert.equal(reviewer.tools, "Read, Grep, Glob, Bash");
});
