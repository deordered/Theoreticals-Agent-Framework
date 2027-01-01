import { readFileSync } from "node:fs";
import { join } from "node:path";
import { findDefaultBranch, tryGit } from "./git.ts";

/**
 * GPT follows what a command has just said better than what it read at the start. So in Codex, the
 * rules it broke in our trial come again, each at its moment. Claude Code never shows these.
 */
export const AFTER_REVIEW = `
End your report with this paragraph, word for word:

TAD: trigger each finding before you repair it. After the first review, repair what you triggered. After a review of repairs, repair only what does lasting harm or what a repair broke; the rest are gaps. After the third review, repair nothing more. Then end your turn with the risks, what the review found and every gap, and ask the user whether to go ahead. Commit only after that yes, even if they asked for a commit before.`;

/** Codex has questions that don't wait, and tells GPT to go on with an assumption after a while. */
const NO_ANSWER = "However you ask, end your turn then: no answer isn't a yes.";

/** The user has just said yes to Claude, which GPT took for a yes to the commit. */
const AFTER_CLAUDE = `
TAD: nothing may go ahead yet, no commit either. The user's yes was to Claude as the reviewer.
- If it found something: trigger each finding, and repair what you triggered. Have repairs reviewed in the same way, then repair only what does lasting harm or what a repair broke. After the third review, repair nothing more.
- If nothing is left to repair: name every risk of the change, what the review found and every gap. Then ask`;

const ASK_TO_COMMIT = ` this, word for word, if the user's limits allow a commit:

May I commit this change now?
- Yes, commit it
- No, not yet

Recommend one of the two. Commit only after a yes to this question, even if the user asked for a commit before. ${NO_ANSWER}`;

const ASK_TO_GO_ON = ` whether to go ahead with what waited for this review. ${NO_ANSWER}`;

/** What to do with Claude's report. Without an uncommitted change, no commit waits for it. */
export function describeAfterClaude(root: string): string {
  return AFTER_CLAUDE + (hasUncommitted(root) ? ASK_TO_COMMIT : ASK_TO_GO_ON);
}

function hasUncommitted(root: string): boolean {
  const { status, output } = tryGit(root, ["status", "--porcelain", "--untracked-files=all"]);
  return status !== 0 || output !== "";
}

export const CLAUDE_FAILED =
  "Repair that if you can, then run it again. Else take the helper that runs `tad reviewer`, and tell the user that Claude didn't review.";

/** What waits for a review. */
const LASTING_HARM =
  "A change that moves money, changes or deletes stored data, or decides who can sign in, see or do what";

/** GPT once checked and committed in one command, so what `tad check` says came too late. */
export const BEFORE_COMMIT = `
-- before any commit
${LASTING_HARM} waits for a review and then the user's yes, even if they asked for the commit. Judge what it does, not how small it looks. For such a change, run \`tad check\` without the commit first.`;

export const CLAUDE_IS_HERE = `
-- Claude Code is on this computer
So Claude can review, if the user allows it. Ask once the first review is due and \`tad check\` has passed, not before.`;

/** The user has to know where the code goes, so the question comes whole. */
export const ASK_FOR_CLAUDE = `
Claude Code is on this computer. If a review is due now, and the user hasn't said who reviews and hasn't been asked either, start none. Name every risk of the change in a sentence, then ask this, word for word:

May Claude do this thread's reviews? In our test it found more faults than GPT-6 Luna, and it only reads. The change and any file of this repo that it opens go to Anthropic, but no \`.env\`.
- Yes, Claude reviews (Recommended)
- No, GPT reviews

${NO_ANSWER} After a yes, run \`tad reviewer claude\` yourself, without a helper, for every review, also after repairs. That yes is none to a commit. After any other answer, the helper reviews; don't ask again.`;

const AFTER_CHECKS = `
Before you end your turn: the reply names every risk that the change brings, and ends with the table. ${LASTING_HARM} waits for a review and then the user's yes, before its commit. A price or discount doesn't. A review comes from a helper that runs \`tad reviewer\`, or from whoever else the user chose; your own look at the change is none.`;

const AFTER_PLAN = `
This change ticks the last step of a plan. If that's true, a review of everything at once is due before you end your turn, whatever the topic, unless it's done already.`;

/** GPT once said that a change was made, when the command before it had failed. */
const NO_CHANGE = `
Git shows no change since the last commit. If you were about to make one, it didn't work: look at what failed before this.`;

/** What the guard adds where a pass may not have been recorded. */
export const COMMIT_IN_ONE_COMMAND =
  " In Codex's sandbox a pass isn't recorded. So make it one command, with `sandbox_permissions: \"require_escalated\"`: `tad check && git add <files> && git commit`.";

export const IN_SANDBOX = `
This ran in Codex's sandbox. If a check couldn't start a program, use the network or write somewhere, that's why: look no further, and run \`tad check\` alone with \`sandbox_permissions: "require_escalated"\`.`;

export const PASSED_IN_SANDBOX = `
All checks passed. Codex's sandbox can't record that, and it needn't: the command that commits runs \`tad check\` again, outside it. Don't run it only to record this.`;

export const BEFORE_CHECKS = `
-- Codex's sandbox is on
Tests that start a program, use the network or write outside the repo fail in it, often without a clear reason. Don't search for one: run \`tad check\` again outside it, as the rules say.`;

/** After compaction, only the summary is left of the rules. */
export function describeRules(file: string): string {
  return `
-- TAD's rules
If you can't see them any more, as after compaction, read them again before you go on: ${file}`;
}

const TICKED = /^\s*(?:[-*+]|\d+[.)]) \[x\]/im;
const OPEN = /^\s*(?:[-*+]|\d+[.)]) \[ \]/m;

const PLANS = "docs/plans/*.md";

/** Whether what isn't committed yet ticks the last step of a plan, which can be new itself. */
function endsPlan(root: string): boolean {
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
function hasOwnCommits(root: string): boolean {
  const main = findDefaultBranch(root);
  const count = tryGit(root, ["rev-list", "--count", `${main}..HEAD`]);
  return count.status !== 0 || count.output.trim() !== "0";
}

/** What to do once the checks have passed. */
export function describeNext(root: string, hasClaude: boolean): string {
  const isClean = !hasUncommitted(root);
  if (isClean && !hasOwnCommits(root)) return NO_CHANGE;
  const parts = [
    isClean && NO_CHANGE,
    AFTER_CHECKS,
    endsPlan(root) && AFTER_PLAN,
    hasClaude && ASK_FOR_CLAUDE,
  ];
  return parts.filter((part) => part !== false).join("\n");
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
