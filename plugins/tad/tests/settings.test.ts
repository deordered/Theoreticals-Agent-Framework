import assert from "node:assert/strict";
import { mkdirSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { loadSettings, SettingsError } from "../src/settings.ts";
import { settingsFile, temporaryFolder, writeFiles } from "./temporary-repo.ts";

test("fills in what the file leaves out", (context) => {
  const root = temporaryFolder(context);
  writeFiles(root, settingsFile({ checks: ["npm test"] }));
  assert.deepEqual(loadSettings(root), {
    checks: ["npm test"],
    documents: ["**/*.md", "docs/**"],
    allowDefaultBranch: false,
  });
});

test("reads every field", (context) => {
  const root = temporaryFolder(context);
  const settings = {
    checks: ["make", "make test"],
    documents: ["v1..v2/**"],
    allowDefaultBranch: true,
  };
  writeFiles(root, settingsFile(settings));
  assert.deepEqual(loadSettings(root), settings);
});

test("gives null when there is no file", (context) => {
  assert.equal(loadSettings(temporaryFolder(context)), null);
});

for (const { problem, content, field } of [
  { problem: "no checks", content: "{}", field: "checks" },
  { problem: "an empty list of checks", content: '{"checks": []}', field: "checks" },
  { problem: "one check as text", content: '{"checks": "npm test"}', field: "checks" },
  { problem: "a check that's a number", content: '{"checks": ["a", 1]}', field: "checks[1]" },
  { problem: "a blank check", content: '{"checks": [" "]}', field: "checks[0]" },
  {
    problem: "documents as text",
    content: '{"checks": ["a"], "documents": "docs/**"}',
    field: "documents",
  },
  {
    problem: "an empty pattern, which would fit every file",
    content: '{"checks": ["a"], "documents": [""]}',
    field: "documents[0]",
  },
  {
    problem: "a pattern from the top of the disk",
    content: '{"checks": ["a"], "documents": ["/docs/**"]}',
    field: "documents[0]",
  },
  {
    problem: "a pattern that leads out of the repo",
    content: '{"checks": ["a"], "documents": ["docs/../../notes/**"]}',
    field: "documents[0]",
  },
  {
    problem: "yes as text",
    content: '{"checks": ["a"], "allowDefaultBranch": "true"}',
    field: "allowDefaultBranch",
  },
  { problem: "an unknown field", content: '{"checks": ["a"], "chekcs": []}', field: "chekcs" },
  { problem: "a list", content: "[]", field: "(the whole file)" },
  { problem: "text that isn't JSON", content: "{checks", field: "(the whole file)" },
]) {
  test(`refuses ${problem} and names ${field}`, (context) => {
    const root = temporaryFolder(context);
    writeFiles(root, { ".claude/tad.json": content });
    assert.throws(
      () => loadSettings(root),
      (error) =>
        error instanceof SettingsError && error.field === field && error.message.includes(field),
    );
  });
}

test("refuses a file that can't be read", (context) => {
  const root = temporaryFolder(context);
  mkdirSync(join(root, ".claude/tad.json"), { recursive: true });
  assert.throws(() => loadSettings(root), SettingsError);
});

test("says that a file isn't JSON without showing any of it", (context) => {
  const root = temporaryFolder(context);
  writeFiles(root, { ".claude/tad.json": "secret=1" });
  assert.throws(() => loadSettings(root), {
    message: ".claude/tad.json: (the whole file) isn't valid JSON",
  });
});

test("shows nothing of the file that a link leads to", (context) => {
  const root = temporaryFolder(context);
  writeFiles(root, { credentials: "secret=1" });
  mkdirSync(join(root, ".claude"));
  symlinkSync("../credentials", join(root, ".claude/tad.json"));
  assert.throws(() => loadSettings(root), {
    message: ".claude/tad.json: (the whole file) isn't valid JSON",
  });
});

test("refuses a link that leads nowhere", (context) => {
  const root = temporaryFolder(context);
  mkdirSync(join(root, ".claude"));
  symlinkSync("gone.json", join(root, ".claude/tad.json"));
  assert.throws(() => loadSettings(root), SettingsError);
});
