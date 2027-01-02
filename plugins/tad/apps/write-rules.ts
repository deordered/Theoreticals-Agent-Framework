/** `npm run rules` runs this. It writes the rules of every app but Claude Code. */
import { writeFileSync } from "node:fs";
import { buildAllRules } from "./build-rules.ts";

try {
  // All are built before the first is written, so a refusal writes nothing.
  for (const { file, text } of await buildAllRules()) writeFileSync(file, text);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
