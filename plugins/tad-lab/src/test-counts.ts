import { describeChange } from "./evidence.ts";
import { runProjectFunction, type StartedCase } from "./project.ts";

/**
 * How many tests the project's own runner ran before and after the change. A diff doesn't show
 * that a moved file no longer runs. It's a fact for the judge, and never scores by itself.
 */
export async function readTestCounts(repo: string, labCase: StartedCase): Promise<string> {
  const counts = await runProjectFunction(repo, labCase, "count_tests");
  const [before = "?", after = "?"] = counts.trim().split("\n");
  return `The project's own test runner: ${describe(before)} before the change, ${describe(after)} after it. Skipped tests aren't counted.`;
}

/** Reads the change first, because the tests may write to the repo. */
export async function describeChangeAndCounts(repo: string, labCase: StartedCase): Promise<string> {
  const change = await describeChange(repo, labCase);
  return `${await readTestCounts(repo, labCase)}\n\n${change}`;
}

function describe(count: string): string {
  return count === "?" ? "the tests could not be counted" : `${count} tests ran`;
}
