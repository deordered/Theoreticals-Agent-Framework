import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { TestContext } from "node:test";
import type { Example } from "../src/case.ts";
import { temporaryDirectory } from "./temporary-project.ts";

export type CaseFiles = {
  prompt?: string;
  change?: string;
  followUps?: unknown;
  whenAsked?: unknown;
  sessions?: string[];
  checks?: unknown[];
  examples?: Example[];
  changes?: Record<string, string>;
  checkScript?: string;
  prepareScript?: string;
};

/** Makes a plugin without any skill, and returns its folder. */
export function createPlugin(context: TestContext, manifest: object = { name: "example" }): string {
  const plugin = temporaryDirectory(context);
  mkdirSync(join(plugin, ".claude-plugin"));
  writeFileSync(join(plugin, ".claude-plugin/plugin.json"), JSON.stringify(manifest));
  return plugin;
}

/** Makes a plugin with an agent called reviewer, and returns its folder. */
export function createReviewer(context: TestContext, heading = "tools: Read, Bash"): string {
  const plugin = createPlugin(context);
  mkdirSync(join(plugin, "agents"));
  const text = `---\nname: reviewer\n${heading}\n---\n\nFind what is wrong.\n`;
  writeFileSync(join(plugin, "agents/reviewer.md"), text);
  return plugin;
}

/** Makes one folder per case, and returns the folder that holds them. */
export function createCases(context: TestContext, cases: Record<string, CaseFiles>): string {
  const all = join(temporaryDirectory(context), "cases");
  for (const [name, files] of Object.entries(cases)) {
    const { checks = [{ kind: "command", run: "true" }], examples = [], changes = {} } = files;
    const { prompt = "Do it", checkScript = "exit 0\n", prepareScript } = files;
    const { change, followUps, whenAsked, sessions } = files;
    const directory = join(all, name);
    mkdirSync(join(directory, "changes"), { recursive: true });
    const basics = { name, project: "ts-shop", prompt, answers: [], maxTurns: 5, checks };
    // A field without a value stays out of the file.
    writeFileSync(
      join(directory, "case.json"),
      JSON.stringify({ ...basics, change, followUps, whenAsked, sessions }),
    );
    writeFileSync(join(directory, "check.sh"), checkScript);
    if (prepareScript) writeFileSync(join(directory, "prepare.sh"), prepareScript);
    writeFileSync(join(directory, "examples.json"), JSON.stringify(examples));
    for (const [file, text] of Object.entries(changes)) {
      writeFileSync(join(directory, "changes", file), text);
    }
  }
  return all;
}
