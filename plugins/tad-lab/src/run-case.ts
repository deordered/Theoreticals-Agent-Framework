/** One run of one case: Claude works in a throwaway repo, and what it did is scored. */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { isCompact, type LabCase } from "./case.ts";
import { type ClaudeOutcome, runClaude, type StreamEvent } from "./claude.ts";
import { type Codex, findCodexProblem, setUpCodexRun } from "./codex.ts";
import { isAnswer } from "./conversation.ts";
import { estimateRunCostUsd } from "./estimate.ts";
import { readQuestions, readSkills } from "./evidence.ts";
import { findSetupProblem, findStart, LastingProblem } from "./find-setup-problem.ts";
import type { Agent } from "./plugin.ts";
import { findTadSettings } from "./project.ts";
import { setUpRun, TOOLS } from "./run-setup.ts";
import { scoreRun } from "./score.ts";
import { inTemporaryFolder } from "./temporary-folder.ts";
import { createUser, type User } from "./user.ts";

/** Plain Claude, or Claude with one plugin. That arm has the plugin's own name. */
export type Arm = {
  name: string;
  pluginDirectories: string[];
  version?: string;
  /** What the user types in front of each case's first message, such as "/my-plugin:start". */
  firstCommand?: string;
  /** The plugin's agent that does the case by itself, without Claude in between. */
  agent?: Agent;
};

export type RunRecord = {
  caseName: string;
  arm: string;
  /**
   * `arm-failed` is a run that was out of time or turns, which a user would meet too. A run that
   * is `not-valid` says nothing about its arm: a crash, a usage limit, or trouble on Lab's side.
   */
  outcome: "scored" | "arm-failed" | "not-valid";
  /** From 0 to 1, always 0 for `arm-failed` and null for `not-valid`. */
  score: number | null;
  /** What Claude cost, at list price. The judge is counted apart, so it can't sway a verdict. */
  costUsd: number;
  judgeCostUsd: number;
  /**
   * How long you'd wait for an answer: the time until the first result of each request, added up.
   * What came after it, such as a review in the background, is left out. Older files lack this,
   * and so does a run that was stopped before it finished.
   */
  answerSeconds?: number;
  /**
   * How long everything took, background agents included and Lab's answers left out. Missing when
   * `answerSeconds` is, or when Claude Code doesn't say how long some of the work took.
   */
  seconds?: number;
  waitingAnswers: User["waitingAnswers"];
  questions: string[];
  /** The arm's own skills that were used. */
  skillsUsed: string[];
  /** The full ids of the models that ran, subagents included. */
  models: string[];
  failedChecks: string[];
  /** Why the run wasn't scored, or null. */
  error: string | null;
  /** Whether its plugin or Claude Code's version was wrong, as it would be in later runs. */
  hasLastingProblem: boolean;
  /** Whether it failed at a usage limit. Older files lack this. */
  isAtLimit?: boolean;
  /** As Claude Code, or Codex, said at the start of the run, or null when it didn't. */
  claudeCodeVersion: string | null;
};

type RunOptions = {
  model: string;
  /** Also for the judge of a run with Codex. */
  claudeCommand: string;
  /** Does the case in place of Claude Code. */
  codex?: Codex | undefined;
  /** The version that the run has to be on, of Codex if that does the case. */
  claudeCodeVersion: string;
  /** The tools that the run isn't offered. */
  without?: string[] | undefined;
  timeoutMs?: number;
  /** A file to save every event in, so a result can be looked into later. */
  transcript?: string;
};

/** For each request with all answers after it, and the same for every arm. */
const TIMEOUT_MS = 20 * 60_000;

export async function runCase(labCase: LabCase, arm: Arm, options: RunOptions): Promise<RunRecord> {
  let record: RunRecord = {
    caseName: labCase.name,
    arm: arm.name,
    outcome: "not-valid",
    score: null,
    costUsd: 0,
    judgeCostUsd: 0,
    waitingAnswers: [],
    questions: [],
    skillsUsed: [],
    models: [],
    failedChecks: [],
    error: null,
    hasLastingProblem: false,
    isAtLimit: false,
    claudeCodeVersion: null,
  };
  try {
    await inTemporaryFolder(async (folder) => {
      const { model, claudeCommand, codex } = options;
      const { timeoutMs = TIMEOUT_MS, without = [] } = options;
      const tools = arm.agent?.tools ?? TOOLS.filter((name) => !without.includes(name));
      const start = { ...labCase, ...findTadSettings(labCase, arm.name) };
      const setup = codex
        ? await setUpCodexRun(folder, start, arm, { codex, model })
        : await setUpRun(folder, start, arm, { tools, model, claudeCommand });
      const { repo, firstCommit, command, args, variables, pluginDirectories } = setup;
      const user = createUser(labCase, claudeCommand);
      const claude = await runClaude({
        ...{ command, args },
        input:
          codex && arm.agent
            ? `${arm.agent.instructions}\n\n${labCase.prompt}`
            : [arm.firstCommand, labCase.prompt].filter((text) => text !== undefined).join(" "),
        // An agent reports once, and nobody answers it.
        reply: arm.agent ? async () => null : user.reply,
        // Codex doesn't count turns as Claude Code does, so only its time is limited.
        ...(codex ? { name: "codex" } : { maxTurns: labCase.maxTurns }),
        cwd: repo,
        variables,
        timeoutMs,
        estimateUsd: estimateRunCostUsd(labCase, model),
      });
      const { events, costUsd, models, ranOut } = claude;
      const ownArm = { ...arm, pluginDirectories };
      const init = findStart(events);
      const times = claude.finalResult ? readTimes(events, claude.finalResult) : {};
      const setupProblem = codex
        ? findCodexProblem(events, ownArm, codex.version)
        : findSetupProblem(
            events,
            tools,
            ownArm,
            options.claudeCodeVersion,
            labCase.sessions !== undefined,
          );
      record = {
        ...record,
        costUsd,
        judgeCostUsd: user.judgeCostUsd,
        ...times,
        waitingAnswers: user.waitingAnswers,
        models,
        questions: readQuestions(events).map(({ text }) => text),
        skillsUsed: readSkills(events).filter((skill) => belongsTo(arm, skill, init)),
        hasLastingProblem: setupProblem?.isLasting ?? false,
        isAtLimit: claude.isAtLimit || user.isAtLimit,
        claudeCodeVersion: init?.claude_code_version ?? null,
        error:
          init && setupProblem
            ? [setupProblem.reason, claude.error].filter((text) => text !== null).join("; ")
            : findProblem(claude, labCase, setupProblem?.reason ?? null, model),
      };
      saveTranscript(events, options.transcript);
      if (record.error !== null) return;
      if (ranOut) {
        record = { ...record, outcome: "arm-failed", score: 0, error: claude.error };
        return;
      }
      const scoring = await scoreRun(events, repo, { ...start, firstCommit }, claudeCommand);
      const { score, failedChecks, isAtLimit, error } = scoring;
      const judgeCostUsd = record.judgeCostUsd + scoring.costUsd;
      const outcome = score === null ? "not-valid" : "scored";
      record = { ...record, outcome, score, failedChecks, judgeCostUsd, isAtLimit, error };
    });
    return record;
  } catch (error) {
    // Also when only the clean-up failed: what a run cost must not get lost.
    const reason = error instanceof Error ? error.message : String(error);
    const hasLastingProblem = record.hasLastingProblem || error instanceof LastingProblem;
    return { ...record, outcome: "not-valid", score: null, error: reason, hasLastingProblem };
  }
}

/** Both times of a finished run, each left out when a result doesn't say what it needs. */
function readTimes(
  allEvents: StreamEvent[],
  finalResult: StreamEvent,
): Pick<RunRecord, "answerSeconds" | "seconds"> {
  const events = allEvents.slice(0, allEvents.indexOf(finalResult) + 1);
  const answerSeconds = addUp(splitAt(events, ["lab-request"]).map(readAnswerSeconds));
  const seconds = addUp(splitAt(events, ["lab-request", "lab-reply"]).map(readAllSeconds));
  return {
    ...(answerSeconds !== null && { answerSeconds }),
    ...(seconds !== null && { seconds }),
  };
}

/** What came after the first message, and each of Lab's messages of these types with what followed. */
function splitAt(events: StreamEvent[], types: string[]): StreamEvent[][] {
  const starts = events.flatMap(({ type }, index) => (types.includes(type) ? [index] : []));
  return [0, ...starts]
    .map((start, index) => events.slice(start, starts[index]))
    .filter((own) => own.some(({ type }) => type === "result"));
}

function readAnswerSeconds(events: StreamEvent[]): number {
  return readDuration(events.find((event) => isAnswer(event, events[0])));
}

/** No result says how long an agent worked after the first one, so the clock has to. */
function readAllSeconds(events: StreamEvent[]): number {
  const results = events.filter(({ type }) => type === "result");
  const [first, last] = [results.at(0), results.at(-1)];
  if (first === last) return readDuration(first);
  return readDuration(first) + (readTime(last) - readTime(first)) / 1000;
}

function readDuration(result: StreamEvent | undefined): number {
  return (result?.duration_ms ?? Number.NaN) / 1000;
}

function readTime(event: StreamEvent | undefined): number {
  return Date.parse(event?.written_at ?? "");
}

/** The sum, or null when there is nothing to add or one of them isn't known. */
function addUp(numbers: number[]): number | null {
  const sum = numbers.reduce((total, number) => total + number, 0);
  return numbers.length === 0 || Number.isNaN(sum) ? null : sum;
}

function saveTranscript(events: ClaudeOutcome["events"], file: string | undefined): void {
  if (file === undefined) return;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, events.map((event) => `${JSON.stringify(event)}\n`).join(""));
}

/** Why a run says nothing about its arm, or null when it does. */
function findProblem(
  { events, error, models, ranOut }: ClaudeOutcome,
  { followUps }: LabCase,
  setupProblem: string | null,
  model: string,
): string | null {
  if (error !== null && !ranOut) return error;
  const compactions = events.filter(({ subtype }) => subtype === "compact_boundary").length;
  if (!ranOut && compactions < followUps.filter(isCompact).length) {
    return "the session wasn't compacted, although the case asks for it";
  }
  // A run that had to be killed can't say which model it used.
  if (setupProblem !== null) return setupProblem;
  if (models.includes(model) || (ranOut && models.length === 0)) return null;
  return `the run used ${models.join(" and ") || "an unknown model"}, not ${model}`;
}

/** Whether a skill, named as "plugin:skill" or "skill", comes from the arm's plugin. */
function belongsTo({ name }: Arm, skill: string, start: StreamEvent | undefined): boolean {
  const skills = start?.skills ?? [];
  // Without a prefix, a skill of Claude Code itself comes first.
  const isOwnShortName = !skills.includes(skill) && skills.includes(`${name}:${skill}`);
  return skill.startsWith(`${name}:`) || isOwnShortName;
}
