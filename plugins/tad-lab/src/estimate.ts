import { type LabCase, listJudged, listRequests } from "./case.ts";

/**
 * From the runs in docs/lab. On Sonnet a first message cost $0.05 to $0.25 on average, and more in
 * the cases that allow more turns. A later message, or `/compact`, cost about $0.04.
 * These cover the averages of the shipped cases. A single run can cost more, and so can a plugin
 * that wasn't measured, a case with much work for few turns, or a later message with real work.
 */
const FIRST_MESSAGE_USD = 0.015;
const ALLOWED_TURN_USD = 0.0025;
const LATER_MESSAGE_USD = 0.04;
/** Opus cost two to three times as much as Sonnet. */
const OTHER_MODEL_FACTOR = 3;
/** What one question to the judge usually costs. The shipped examples average $0.006. */
export const JUDGE_COST_USD = 0.01;

/** One run without its judge. Codex counts towards your plan at OpenAI, and has no price here. */
export function estimateRunCostUsd({ followUps, maxTurns }: LabCase, model: string): number {
  if (!model.startsWith("claude-")) return 0;
  const firstUsd = FIRST_MESSAGE_USD + maxTurns * ALLOWED_TURN_USD;
  const runUsd = firstUsd + followUps.length * LATER_MESSAGE_USD;
  return model.startsWith("claude-sonnet-") ? runUsd : runUsd * OTHER_MODEL_FACTOR;
}

/** One run plus every question to the judge, which is also asked whether each reply waits. */
export function estimateCaseCostUsd(labCase: LabCase, model: string): number {
  const questions = labCase.checks.flatMap(listJudged).length + listRequests(labCase).length;
  return estimateRunCostUsd(labCase, model) + questions * JUDGE_COST_USD;
}

/** Asks when either number isn't finite, because then nothing limits the spending. */
export function needsApproval(estimateUsd: number, limitUsd: number): boolean {
  return !Number.isFinite(estimateUsd) || !Number.isFinite(limitUsd) || estimateUsd > limitUsd;
}
