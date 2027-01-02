import assert from "node:assert/strict";
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { type TestContext, test } from "node:test";
import { buildAllRules, buildRules } from "../apps/build-rules.ts";
import { findApp, OTHER_APPS } from "../apps/find-app.ts";
import { PLUGIN } from "./session.ts";
import { run, temporaryFolder } from "./temporary-repo.ts";

const SOURCE = "skills/start-work/SKILL.md";
const TARGET = "codex/skills/start-work/SKILL.md";

test("TAD_APP names the app, and anything else means Claude Code", () => {
  const codex = findApp("codex");
  assert.equal(codex.other?.name, "codex");
  assert.equal(codex.repoRules, "AGENTS.md");
  for (const name of [undefined, "", "Codex", "other", "toString"]) {
    const app = findApp(name);
    assert.equal(app.other, null, name);
    assert.equal(app.repoRules, "CLAUDE.md", name);
  }
});

test("each app's rules are Claude Code's, word for word, but for its listed words", async () => {
  const written = await buildAllRules();
  assert.equal(written.length, OTHER_APPS.length);
  for (const { file, text } of written) {
    const stale = `${relative(PLUGIN, file)} is out of date. Run \`npm run rules\`.`;
    assert.equal(readFileSync(file, "utf8"), text, stale);
  }
});

test("the rules keep their own fields, and take each listed text once", () => {
  const source = "---\nname: a\n---\n\nAsk Claude. Then stop.\n";
  const target = "---\nname: b\n---\n\nold\n";
  assert.equal(
    buildRules(source, target, [["Claude", "$& GPT"]]),
    "---\nname: b\n---\n\nAsk $& GPT. Then stop.\n",
  );
  assert.throws(() => buildRules(source, target, [["Opus", "GPT"]]), /is there 0 times:\nOpus/);
  assert.throws(() => buildRules(source, target, [["s", "z"]]), /is there 2 times/);
  assert.throws(() => buildRules(source, "no fields\n", []), /fields/);
});

/** A copy of the plugin, so the script has files that it may change. */
function copyPlugin(context: TestContext) {
  const plugin = join(temporaryFolder(context), "tad");
  cpSync(PLUGIN, plugin, { recursive: true });
  return {
    read: (file: string) => readFileSync(join(plugin, file), "utf8"),
    write: (file: string, text: string) => writeFileSync(join(plugin, file), text),
    writeRules: () => run(process.execPath, [join(plugin, "apps/write-rules.ts")], plugin),
  };
}

test("the script writes rules that are out of date", (context) => {
  const { read, write, writeRules } = copyPlugin(context);
  const current = read(TARGET);
  write(TARGET, `${current}More\n`);
  assert.equal(writeRules().status, 0);
  assert.equal(read(TARGET), current);
});

test("the script writes nothing when a listed text isn't there once", (context) => {
  const { read, write, writeRules } = copyPlugin(context);
  write(SOURCE, read(SOURCE).replace("Request: $ARGUMENTS", "Request:"));
  write(TARGET, `${read(TARGET)}More\n`);
  const before = read(TARGET);
  const { status, errorOutput } = writeRules();
  assert.equal(status, 1);
  assert.match(
    errorOutput,
    /apps\/codex\/words\.ts: .*exactly once.*0 times:\nRequest: \$ARGUMENTS/,
  );
  assert.equal(read(TARGET), before);
});
