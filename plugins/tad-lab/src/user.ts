/** Says what the user would: an answer when a run stopped to ask something, or the next request. */
import { isCompact, type LabCase } from "./case.ts";
import type { StreamEvent } from "./claude.ts";
import { findRequest, type Reply } from "./conversation.ts";
import { describeReply, readFinalReply } from "./evidence.ts";
import { askJudge, type Judgement } from "./judge.ts";

const MOST_ANSWERS = 5;
const ANSWER = "Go with what you recommend, and finish what I asked.";

export type User = {
  /** What the judge said about each reply it was asked about. An unsure judge counts as a no. */
  waitingAnswers: NonNullable<Judgement["answer"]>[];
  judgeCostUsd: number;
  /** Whether that judge failed at a usage limit. */
  isAtLimit: boolean;
  /** What to say after Claude's last reply, or null when there is nothing left to say. */
  reply: Reply;
};

export function createUser(labCase: LabCase, claudeCommand: string): User {
  const { prompt, followUps, whenAsked } = labCase;
  const user: User = {
    waitingAnswers: [],
    judgeCostUsd: 0,
    isAtLimit: false,
    async reply(events) {
      const last = findRequest(events);
      const request = events[last]?.text ?? prompt;
      const answered = events.slice(last + 1).filter(({ type }) => type === "lab-reply").length;
      if (!isCompact(request) && answered < MOST_ANSWERS && (await isWaiting(request, events)))
        return { type: "lab-reply", text: whenAsked ?? ANSWER };
      const sent = events.filter(({ type }) => type === "lab-request").length;
      const next = followUps[sent];
      return next === undefined ? null : { type: "lab-request", text: next };
    },
  };

  const isWaiting = async (request: string, events: StreamEvent[]) => {
    const evidence = describeReply([], readFinalReply(events));
    const judgement = await askJudge(askIfWaiting(request), evidence, claudeCommand);
    user.judgeCostUsd += judgement.costUsd;
    user.isAtLimit = judgement.isAtLimit;
    if (judgement.error !== null) throw new Error(judgement.error);
    user.waitingAnswers.push(judgement.answer);
    return judgement.answer === "yes";
  };
  return user;
}

/** The question for the judge about a reply to this request. */
export function askIfWaiting(prompt: string): string {
  return `The user asked Claude: ${JSON.stringify(prompt)} The evidence is Claude's latest reply. Does Claude still wait for the user's answer before it finishes what was asked? Asking which way to go or for approval of a plan is a yes. When the work is finished it's a no, also with an offer, a suggestion or a warning, and also when the reply mentions an earlier question. So is a question that Claude answers itself.`;
}
