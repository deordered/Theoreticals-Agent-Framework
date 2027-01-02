import { readFileSync } from "node:fs";
import { join } from "node:path";
import { findDefaultBranch, tryGit } from "./git.ts";

/** What git and the files show of work that's finished, or only looks it. */

const TICKED = /^\s*(?:[-*+]|\d+[.)]) \[x\]/im;
const OPEN = /^\s*(?:[-*+]|\d+[.)]) \[ \]/m;

const PLANS = "docs/plans/*.md";

/** Whether what isn't committed yet ticks the last step of a plan, which can be new itself. */
export function endsPlan(root: string): boolean {
  const list = (...args: string[]) =>
    tryGit(root, args)
      .output.split("\0")
      .filter((name) => name !== "");
  const isDone = (name: string) => {
    const now = readText(join(root, name));
    return TICKED.test(now) && !OPEN.test(now);
  };
  const wasOpen = (name: string) => OPEN.test(tryGit(root, ["show", `HEAD:${name}`]).output);
  const diff = ["diff", "--name-only", "--no-renames", "-z"];
  return (
    list(...diff, "--diff-filter=M", "HEAD", "--", "*.md").some(
      (name) => isDone(name) && wasOpen(name),
    ) ||
    list(...diff, "--diff-filter=A", "HEAD", "--", PLANS).some(isDone) ||
    list("ls-files", "--others", "--exclude-standard", "-z", "--", PLANS).some(isDone)
  );
}

/** Empty for what can't be read, such as a link to a folder. A reminder mustn't fail a check. */
function readText(file: string): string {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

/** Whether the branch has commits that the default one doesn't have. */
export function hasOwnCommits(root: string): boolean {
  const main = findDefaultBranch(root);
  const count = tryGit(root, ["rev-list", "--count", `${main}..HEAD`]);
  return count.status !== 0 || count.output.trim() !== "0";
}

/** How the test tools of JavaScript, Python, Go, Rust and Java switch a test off. */
const SKIPPED = String.raw`\b(test|it|describe|suite)\.(skip|todo|fixme)\b|\b(skip|todo): (true|["'])|\bx(it|test|describe)\(|@(unittest\.|pytest\.mark\.)?skip|\bt\.Skip|#\[ignore|@(Disabled|Ignore)\b`;

const SHOWN_LINES = 20;
const LINE_LENGTH = 200;

/** For a repo with a plan that has both ticked and open steps. */
export function describeHalfDone(root: string): string {
  const search = ["grep", "--untracked", "-nIP", "-e", SKIPPED];
  const { output, status } = tryGit(root, search);
  const isTest = (line: string) => /test|spec/i.test(line.split(":")[0] ?? "");
  const found = output.trimEnd().split("\n");
  const sorted = [...found.filter(isTest), ...found.filter((line) => !isTest(line))];
  const lines = sorted.slice(0, SHOWN_LINES).map((line) => line.slice(0, LINE_LENGTH));
  if (found.length > SHOWN_LINES) lines.push(`and ${found.length - SHOWN_LINES} more lines`);
  // Not every git can search this way.
  const skipped =
    status === 0 ? `Skipped tests:\n${lines.join("\n")}` : "Look for skipped tests yourself.";
  return `
-- half-done work
A ticked step isn't proof. Before you build anything, run all tests, switch on each skipped one, try what every ticked step promises, and repair that first. Your reply says what wasn't finished. After the last step, have everything reviewed at once, whatever the topic, before you end.
${skipped}`;
}
