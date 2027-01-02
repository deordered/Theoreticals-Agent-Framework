import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { OTHER_APPS } from "./find-app.ts";

/** What an app's rules say in other words than Claude Code's: the text there, and its own. */
export type Words = [claude: string, other: string][];

const PLUGIN = dirname(import.meta.dirname);
/** The fields above a skill's rules. Each app's file has its own. */
const FIELDS = /^---\n[\s\S]*?\n---\n/;

/** Claude Code's rules in `source`, in the other words, under the fields that `target` has. */
export function buildRules(source: string, target: string, words: Words): string {
  const [fields] = target.match(FIELDS) ?? [];
  if (fields === undefined) throw new Error("the file has no fields above its rules");
  let rules = source.replace(FIELDS, "").trim();
  for (const [claude, other] of words) {
    const found = rules.split(claude).length - 1;
    if (found !== 1) {
      throw new Error(
        `this text has to be in Claude Code's rules exactly once, and is there ${found} times:\n${claude}`,
      );
    }
    rules = rules.replace(claude, () => other);
  }
  return `${fields}\n${rules}\n`;
}

/** Each other app's rules file, with what it has to hold. */
export function buildAllRules(): Promise<{ file: string; text: string }[]> {
  const source = readFileSync(join(PLUGIN, "skills/start-work/SKILL.md"), "utf8");
  return Promise.all(
    OTHER_APPS.map(async ({ other, rules }) => {
      const { OTHER_WORDS } = await import(`./${other.name}/words.ts`);
      const file = join(PLUGIN, rules);
      try {
        return { file, text: buildRules(source, readFileSync(file, "utf8"), OTHER_WORDS) };
      } catch (error) {
        const problem = error instanceof Error ? error.message : error;
        throw new Error(`apps/${other.name}/words.ts: ${problem}`);
      }
    }),
  );
}
