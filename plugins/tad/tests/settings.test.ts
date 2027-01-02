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
    checks: [{ run: "npm test" }],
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
  const checks = [{ run: "make" }, { run: "make test" }];
  assert.deepEqual(loadSettings(root), { ...settings, checks });
});

test("gives every check in one form, whether it's text or an object", (context) => {
  const root = temporaryFolder(context);
  const full = { run: "npm run test:lab", files: ["lab/**", "package.json"], minutes: 0.5 };
  writeFiles(root, settingsFile({ checks: ["make", full, { run: "make test" }] }));
  assert.deepEqual(loadSettings(root)?.checks, [{ run: "make" }, full, { run: "make test" }]);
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
    problem: "a check that's a list",
    content: '{"checks": [["a"]]}',
    field: "checks[0]",
  },
  {
    problem: "a check without a command",
    content: '{"checks": [{}]}',
    field: "checks[0].run",
  },
  {
    problem: "a blank command",
    content: '{"checks": [{"run": " "}]}',
    field: "checks[0].run",
  },
  {
    problem: "an unknown field of a check",
    content: '{"checks": [{"run": "a", "minute": 1}]}',
    field: "checks[0].minute",
  },
  {
    problem: "files as text",
    content: '{"checks": [{"run": "a", "files": "src/**"}]}',
    field: "checks[0].files",
  },
  {
    problem: "an empty list of files",
    content: '{"checks": [{"run": "a", "files": []}]}',
    field: "checks[0].files",
  },
  {
    problem: "an empty pattern of files",
    content: '{"checks": [{"run": "a", "files": [""]}]}',
    field: "checks[0].files[0]",
  },
  {
    problem: "files from the top of the disk",
    content: '{"checks": ["b", {"run": "a", "files": ["/src/**"]}]}',
    field: "checks[1].files[0]",
  },
  {
    problem: "files outside the repo",
    content: '{"checks": [{"run": "a", "files": ["a", "../b"]}]}',
    field: "checks[0].files[1]",
  },
  {
    problem: "minutes as text",
    content: '{"checks": [{"run": "a", "minutes": "20"}]}',
    field: "checks[0].minutes",
  },
  {
    problem: "no minutes at all",
    content: '{"checks": [{"run": "a", "minutes": 0}]}',
    field: "checks[0].minutes",
  },
  {
    problem: "less than no time",
    content: '{"checks": [{"run": "a", "minutes": -1}]}',
    field: "checks[0].minutes",
  },
  {
    problem: "minutes without an end",
    content: '{"checks": [{"run": "a", "minutes": 1e999}]}',
    field: "checks[0].minutes",
  },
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
