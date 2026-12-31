import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const readManifest = (app: string) =>
  JSON.parse(readFileSync(new URL(`../.${app}-plugin/plugin.json`, import.meta.url), "utf8"));

// Codex can install this plugin too. It ignores `args` in hooks.json, so `sh` would run what it gets
// as input: the commands that a model wrote, outside the sandbox. Tried in Codex 0.180.0:
// without `hooks`, or with an empty list, it loads hooks.json anyway.
test("the manifest for Codex turns off the hooks, which are Claude Code's", () => {
  assert.deepEqual(readManifest("codex").hooks, {});
});

test("both apps see the same version", () => {
  assert.equal(readManifest("codex").version, readManifest("claude").version);
});
