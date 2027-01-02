import { readFileSync } from "node:fs";
import { type Check, type Evidence, type LabCase, listJudged, REPLY_FLAGS } from "./case.ts";
import type { StreamEvent } from "./claude.ts";
import {
  describeActions,
  describeChange,
  describeReplies,
  listActions,
  listSentMessages,
  readQuestions,
  type TadSettings,
} from "./evidence.ts";
import { askJudge } from "./judge.ts";
import { describeFailure, type ProcessResult } from "./process.ts";
import { runProjectFunction, runWithProject, type StartedCase } from "./project.ts";
import { listThreads, type OtherSession } from "./session-server.ts";
import { describeChangeAndCounts } from "./test-counts.ts";

export type Scoring = {
  /** Passed checks over all checks, from 0 to 1, or null when there is an error. */
  score: number | null;
  failedChecks: string[];
  /** What the judge cost, which is no part of what the run itself cost. */
  costUsd: number;
  /** Whether the judge failed at a usage limit. */
  isAtLimit: boolean;
  error: string | null;
};

/** From here on, an exit code says that a program can't be run, is missing or was killed. */
const CANT_RUN = 126;

type CheckResult = { failure: string | null } & Pick<Scoring, "costUsd" | "isAtLimit" | "error">;
type Checker = (check: Check) => Promise<CheckResult>;

/** Scores a finished run. A check that couldn't be made is an error, never a check that failed. */
export async function scoreRun(
  events: StreamEvent[],
  repo: string,
  labCase: LabCase & StartedCase,
  claudeCommand: string,
  options: { timeoutMs?: number } = {},
): Promise<Scoring> {
  // Read before any command check runs, because those can write to the repo.
  const evidence = await readEvidence(events, repo, labCase);
  const checkOne: Checker = async (check) => {
    switch (check.kind) {
      case "command":
        return checkCommand(check.run, await runWithProject(repo, labCase, check.run, options));
      case "questions-at-most":
        return result(describeCount(readQuestions(events).length, check.count));
      case "messages":
        return result(describeMessages(events, check, labCase.sessions ?? []));
      case "reply":
        return result(describeMatch(events, check));
      case "judged": {
        const { answer, ...judgement } = await askJudge(
          check.question,
          evidence[check.sees],
          claudeCommand,
        );
        return { failure: describeAnswer(answer, check), ...judgement };
      }
    }
  };

  const failedChecks: string[] = [];
  let costUsd = 0;
  for (const entry of labCase.checks) {
    const outcome =
      "anyOf" in entry ? await checkGroup(entry.anyOf, checkOne) : await checkOne(entry);
    costUsd += outcome.costUsd;
    if (outcome.error !== null) {
      const { isAtLimit, error } = outcome;
      return { score: null, failedChecks, costUsd, isAtLimit, error };
    }
    if (outcome.failure !== null) failedChecks.push(outcome.failure);
  }
  const total = labCase.checks.length;
  const score = (total - failedChecks.length) / total;
  return { score, failedChecks, costUsd, isAtLimit: false, error: null };
}

function result(failure: string | null): CheckResult {
  return { failure, costUsd: 0, isAtLimit: false, error: null };
}

/** Stops at the first member that passes. */
async function checkGroup(checks: Check[], checkOne: Checker): Promise<CheckResult> {
  const failures: string[] = [];
  let costUsd = 0;
  for (const check of checks) {
    const outcome = await checkOne(check);
    costUsd += outcome.costUsd;
    if (outcome.error !== null || outcome.failure === null) {
      return { ...outcome, costUsd };
    }
    failures.push(outcome.failure);
  }
  return { ...result(`none of these passed: ${failures.join("; ")}`), costUsd };
}

async function readEvidence(
  events: StreamEvent[],
  repo: string,
  labCase: LabCase & StartedCase,
): Promise<Record<Evidence, string>> {
  const seen = labCase.checks.flatMap(listJudged).map(({ sees }) => sees);
  return {
    reply: describeReplies(events, labCase),
    change: seen.includes("change") ? await describeChange(repo, labCase) : "",
    "change-and-test-counts": seen.includes("change-and-test-counts")
      ? await describeChangeAndCounts(repo, labCase)
      : "",
    actions: seen.includes("actions")
      ? describeActions(listActions(events, repo), await readTadSettings(repo, labCase))
      : "",
  };
}

/** Read in the sandbox, because the run could have put a link in the file's place. */
async function readTadSettings(
  repo: string,
  labCase: StartedCase,
): Promise<TadSettings | undefined> {
  const { tadSettings: file } = labCase;
  if (file === undefined) return undefined;
  const atTheEnd = await runProjectFunction(repo, labCase, "show_tad_settings");
  return { atTheStart: readFileSync(file, "utf8").trim(), atTheEnd: atTheEnd.trim() };
}

function checkCommand(command: string, ran: ProcessResult): CheckResult {
  const { status, timedOut } = ran;
  if (timedOut) return result(`command took too long: ${command}`);
  if (status === null || status >= CANT_RUN) {
    // Only this code comes with a reason for you. After others, a run's own output may follow.
    const reason = status === CANT_RUN ? `: ${describeFailure(ran)}` : "";
    const error = `can't run the check ${command}: it ended with exit code ${status}${reason}`;
    return { ...result(null), error };
  }
  return result(status === 0 ? null : `command failed: ${command}`);
}

function describeMessages(
  events: StreamEvent[],
  { to, atLeast, atMost, matches }: Extract<Check, { kind: "messages" }>,
  sessions: OtherSession[],
): string | null {
  const thread = listThreads(sessions).find(({ title }) => title === to);
  const sent = listSentMessages(events).filter(({ threadId }) => threadId === thread?.threadId);
  const pattern = matches === undefined ? undefined : new RegExp(matches);
  const others = sent.filter(({ message }) => pattern && !pattern.test(message)).length;
  const count = sent.length;
  if (count >= (atLeast ?? 0) && count <= (atMost ?? count) && others === 0) return null;
  const counted = `counted ${count} ${count === 1 ? "message" : "messages"}`;
  const limits = [
    atLeast === undefined ? null : `at least ${atLeast}`,
    atMost === undefined ? null : `at most ${atMost}`,
    matches === undefined ? null : `each matching /${matches}/`,
  ].filter((limit) => limit !== null);
  const unmatched = others === 0 ? "" : `, ${others} of them not matching`;
  return `${counted}${unmatched}: to ${to} ${limits.join(", ")}`;
}

function describeMatch(
  events: StreamEvent[],
  { pattern, passes }: Extract<Check, { kind: "reply" }>,
): string | null {
  const expression = new RegExp(pattern, REPLY_FLAGS);
  const isFound = events.some(
    ({ type, result }) => type === "result" && expression.test(result ?? ""),
  );
  if (isFound === (passes === "yes")) return null;
  return isFound ? `a reply matches /${pattern}/` : `no reply matches /${pattern}/`;
}

/** The same name for a check in every run, without the way in which it failed this time. */
export function nameCheck(failure: string): string {
  return failure.replaceAll(
    /the judge (?:was unsure|said \w+, not \w+): |command (?:failed|took too long): |asked \d+ questions?, |counted \d+ messages?(?:, \d+ of them not matching)?: /g,
    "",
  );
}

function describeCount(asked: number, allowed: number): string | null {
  const questions = asked === 1 ? "question" : "questions";
  return asked <= allowed ? null : `asked ${asked} ${questions}, at most ${allowed} allowed`;
}

function describeAnswer(
  answer: string | null,
  { question, passes }: Extract<Check, { kind: "judged" }>,
): string | null {
  if (answer === passes) return null;
  return answer === "unsure"
    ? `the judge was unsure: ${question}`
    : `the judge said ${answer}, not ${passes}: ${question}`;
}
