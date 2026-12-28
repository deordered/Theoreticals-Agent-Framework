/** Reads what Claude says line by line, and answers it when there is something to say. */
import { randomUUID } from "node:crypto";
import type { Writable } from "node:stream";
import type { StreamEvent } from "./claude.ts";
import type { Clock, OnLine } from "./process.ts";

/** What Lab says after the first message: an answer to a question, or the user's next request. */
export type LabMessage = { type: "lab-reply" | "lab-request"; text: string };

/** What to say after a good result, or null to end. */
export type Reply = (events: StreamEvent[]) => Promise<LabMessage | null>;

export type Conversation = {
  events: StreamEvent[];
  isReadable: boolean;
  /** The result that ended Claude's work on what was said last, or null while it still works. */
  result: StreamEvent | null;
  /** Counted over a request and all answers after it. Claude Code counts each message apart. */
  hasTooManyTurns: boolean;
  /** Why no reply could be decided, or null. */
  replyError: string | null;
  /** Settles when the last reply has been decided. */
  replying: Promise<void>;
  onLine: OnLine;
};

export function startConversation(
  reply: Reply | undefined,
  maxTurns: number,
  /** How long Claude Code may take to stop after a good end. */
  leftoverMs: number,
): Conversation {
  const talk: Conversation = {
    events: [],
    isReadable: true,
    result: null,
    hasTooManyTurns: false,
    replyError: null,
    replying: Promise.resolve(),
    onLine(line, input, clock) {
      if (line.trim() === "") return;
      const event = readEvent(line);
      if (!event) {
        // It may have been the result, so nothing else would end the session.
        talk.isReadable = false;
        input.end();
        return;
      }
      talk.events.push(event);
      if (event.type !== "result" || talk.result !== null) return;
      // An agent's report makes Claude go on by itself, with another result at the end.
      const goesOn = hasAgentAtWork(talk.events) || !hasAnswer(talk.events);
      if (isGood(event) && goesOn) return;
      talk.result = event;
      // Deciding what to say can take the judge a while, and that isn't Claude's time.
      clock.pause();
      talk.replying = answer(event, input, clock);
    },
  };

  const answer = async (result: StreamEvent, input: Writable, clock: Clock) => {
    const own = talk.events.slice(findRequest(talk.events) + 1);
    const hasReplied = own.some(({ type }) => type === "lab-reply");
    const turnsLeft = maxTurns - countTurns(own);
    if (hasReplied && turnsLeft < 0) talk.hasTooManyTurns = true;
    try {
      const message = reply && isGood(result) ? await reply(talk.events) : null;
      const isNewRequest = message?.type === "lab-request";
      if (message !== null && !(isNewRequest && talk.hasTooManyTurns)) {
        const sent = { ...message, uuid: randomUUID() };
        talk.events.push(sent);
        talk.hasTooManyTurns = !isNewRequest && turnsLeft <= 0;
        if (!talk.hasTooManyTurns) {
          talk.result = null;
          if (isNewRequest) clock.restart();
          else clock.resume();
          input.write(writeMessage(sent.text, sent.uuid));
          return;
        }
      }
    } catch (error) {
      talk.replyError = error instanceof Error ? error.message : String(error);
    }
    // Claude Code would wait for commands in the background, which can take longer than any run.
    if (isGood(result)) clock.end(leftoverMs);
    else clock.resume();
    input.end();
  };
  return talk;
}

/** Where the user's latest request is, or -1 while that is still the first message. */
export function findRequest(events: StreamEvent[]): number {
  return events.findLastIndex(({ type }) => type === "lab-request");
}

/** Whether Lab added the event itself. */
export function isFromLab({ type }: StreamEvent): boolean {
  return type.startsWith("lab-");
}

/** With a uuid, Claude Code names it in the result that answers the message. */
export function writeMessage(content: string, uuid?: string): string {
  return `${JSON.stringify({ type: "user", uuid, message: { role: "user", content } })}\n`;
}

export function isGood(result: StreamEvent | null): boolean {
  return result?.subtype === "success" && !result.is_error;
}

/**
 * Whether it's the result that answers Lab's message. Claude also takes turns by itself, because
 * something in the background has ended, and can answer a message that waits in such a turn.
 */
export function isAnswer(event: StreamEvent, message: StreamEvent | undefined): boolean {
  const { type, origin, user_message_uuids: answered = [] } = event;
  const isOwnTurn = origin?.kind === "task-notification";
  return type === "result" && (!isOwnTurn || answered.some((uuid) => uuid === message?.uuid));
}

/** Whether Claude has answered what was said last. */
function hasAnswer(events: StreamEvent[]): boolean {
  const last = events.findLastIndex(isFromLab);
  return events.slice(last + 1).some((event) => isAnswer(event, events[last]));
}

/**
 * Whether an agent still has to report to Claude itself. Commands don't count: one that was left in
 * the background may never end.
 */
export function hasAgentAtWork(events: StreamEvent[]): boolean {
  const reported = new Set(
    events.flatMap(({ subtype, task_id: id }) => (subtype === "task_notification" ? [id] : [])),
  );
  return events.some(
    ({ subtype, task_type: type, task_id: id, spawn_depth: depth = 1 }) =>
      subtype === "task_started" && type === "local_agent" && depth === 1 && !reported.has(id),
  );
}

function readEvent(line: string): StreamEvent | undefined {
  try {
    const event = JSON.parse(line);
    return typeof event?.type === "string" ? event : undefined;
  } catch {
    return undefined;
  }
}

/** Claude's own answers, as `--max-turns` counts them. One answer can take several events. */
function countTurns(events: StreamEvent[]): number {
  const own = events.filter(({ parent_tool_use_id: parent }) => !parent);
  return new Set(own.flatMap(({ type, message }) => (type === "assistant" ? message?.id : [])))
    .size;
}
