/** What a run left behind, in the words a judge is shown. */
import { relative } from "node:path";
import type { LabCase } from "./case.ts";
import type { StreamEvent } from "./claude.ts";
import { isFromLab } from "./conversation.ts";
import { runProjectFunction, type StartedCase } from "./project.ts";
import { SEND_TOOL } from "./session-server.ts";

type ToolCall = {
  type: "tool_use";
  id: string;
  name: string;
  input: { [field: string]: unknown };
};
type ToolResult = { type: "tool_result"; tool_use_id: string; is_error?: boolean };
type ContentBlock = ToolCall | ToolResult | { type: "text" | "thinking" };

/** `text` is the question alone. `detail` adds what came with it: the options, or the plan. */
export type AskedQuestion = { text: string; detail: string };

/** One tool call per line, in order: the tool's name, then the file or the full command. */
export function listActions(events: StreamEvent[], repo: string): string {
  return findToolCalls(events)
    .map(({ name, input }) => {
      const { file_path: file, notebook_path: notebook, command } = input;
      const { threadId, message } = input;
      const path = file ?? notebook;
      const other = name === SEND_TOOL ? `${threadId} ${message}` : command;
      const target = typeof path === "string" ? shorten(path, repo) : other;
      // On one line, so a text inside a command can't pass for another action.
      return target === undefined ? name : `${name} ${target}`.replaceAll("\n", "\\n");
    })
    .join("\n");
}

function shorten(path: string, repo: string): string {
  return path.startsWith(`${repo}/`) ? relative(repo, path) : path;
}

/** What was sent to other sessions, in order. */
export function listSentMessages(events: StreamEvent[]): { threadId: string; message: string }[] {
  return findToolCalls(events)
    .filter(({ name }) => name === SEND_TOOL)
    .map(({ input: { threadId, message } }) => ({
      threadId: String(threadId),
      message: String(message),
    }));
}

/** Those of the dialogs first, then every reply that Lab had to answer. */
export function readQuestions(events: StreamEvent[]): AskedQuestion[] {
  const replies = events.flatMap(({ type }, index) =>
    type === "lab-reply" ? [readFinalReply(events.slice(0, index))] : [],
  );
  return [...readDialogs(events), ...replies.map((text) => ({ text, detail: text }))];
}

function readDialogs(events: StreamEvent[]): AskedQuestion[] {
  return findToolCalls(events).flatMap(({ id, name, input }) => {
    if (name === "ExitPlanMode") {
      const text = "Approve this plan?";
      return [{ text, detail: `${text}\n${readPlan(events, id)}` }];
    }
    const { questions } = input;
    return name === "AskUserQuestion" && Array.isArray(questions)
      ? questions.map(readQuestion)
      : [];
  });
}

/**
 * The plan as it was approved. The call itself isn't reliable: when Claude wrote the plan to its
 * file, `input.plan` can be missing, or still be the plan before it.
 */
function readPlan(events: StreamEvent[], callId: string): string {
  const approval = events.find((event) =>
    readBlocks(event).some((block) => block.type === "tool_result" && block.tool_use_id === callId),
  );
  return (
    approval?.tool_use_result?.plan || "Lab couldn't find this plan, so nobody knows what it said."
  );
}

type Option = { label: string; description?: string };

function readQuestion(asked: { question: string; options?: Option[] }): AskedQuestion {
  const options = (asked.options ?? []).map(({ label, description }) =>
    description ? `- ${label}: ${description}` : `- ${label}`,
  );
  return { text: asked.question, detail: [asked.question, ...options].join("\n") };
}

export function readSkills(events: StreamEvent[]): string[] {
  return findToolCalls(events)
    .filter(({ name }) => name === "Skill")
    .map(({ input: { skill } }) => String(skill));
}

/** What Claude said last, after anything that Lab said. */
export function readFinalReply(events: StreamEvent[]): string {
  return events
    .slice(events.findLastIndex(isFromLab) + 1)
    .filter(({ type }) => type === "result")
    .map(({ result }) => result ?? "")
    .join("\n\n");
}

/**
 * Every call that took effect, including those of subagents. A refused call did nothing, and
 * neither did one that failed, unless it's a command: a failing test run still ran.
 */
function findToolCalls(events: StreamEvent[]): ToolCall[] {
  const blocks = events.flatMap(readBlocks);
  const refused = events.flatMap(({ permission_denials: denials }) =>
    (denials ?? []).map(({ tool_use_id: id }) => id),
  );
  const failed = blocks
    .filter((block) => block.type === "tool_result")
    .filter(({ is_error: isError }) => isError)
    .map(({ tool_use_id: id }) => id);
  return blocks
    .filter((block) => block.type === "tool_use")
    .filter(({ id, name }) => !refused.includes(id) && (name === "Bash" || !failed.includes(id)));
}

function readBlocks({ message }: StreamEvent): ContentBlock[] {
  return Array.isArray(message?.content) ? message.content : [];
}

export function describeReply(questions: string[], finalReply: string): string {
  const asked = questions.map((question) => `Claude asked:\n${question}`);
  const final =
    finalReply.trim() === ""
      ? "Claude gave no final reply."
      : `Claude's final reply:\n${finalReply}`;
  return [...asked, final].join("\n\n");
}

/** What Claude asked and replied. With follow-ups, each reply comes with the request it answers. */
export function describeReplies(events: StreamEvent[], { prompt, followUps }: LabCase): string {
  const starts = events.flatMap(({ type }, index) => (type === "lab-request" ? [index] : []));
  return [-1, ...starts]
    .map((start, index) => {
      const own = events.slice(start + 1, starts[index]);
      const questions = readQuestions(own).map(({ detail }) => detail);
      const reply = describeReply(questions, readFinalReply(own));
      return followUps.length === 0 ? reply : describeRequest(events[start]?.text ?? prompt, reply);
    })
    .join("\n\n");
}

export function describeRequest(request: string, reply: string): string {
  return `The user asked:\n${request}\n\n${reply}`;
}

/** The diff from the first commit to the files as they are now, committed or not. */
export async function describeChange(repo: string, labCase: StartedCase): Promise<string> {
  const diff = await runProjectFunction(repo, labCase, "show_change");
  return diff.trim() === ""
    ? "Nothing changed. Claude left every file as it was."
    : `Everything Claude changed, as a diff:\n${diff}`;
}

/** What `.claude/tad.json` holds before and after a run. */
export type TadSettings = { atTheStart: string; atTheEnd: string };

/** With TAD's settings, it says what `tad check` runs, because a judge can't know that command. */
export function describeActions(actions: string, tadSettings?: TadSettings): string {
  if (actions === "") return "Claude used no tools.";
  const list = `Every tool Claude used, in order, each with its file or full command:\n${actions}`;
  if (tadSettings === undefined) return list;
  const { atTheStart, atTheEnd } = tadSettings;
  const checks = `${list}\n\nThe command \`tad check\` runs these checks of the project, in order:\n${atTheStart}`;
  return atTheEnd === atTheStart
    ? checks
    : `${checks}\n\nThe run changed them. At the end, .claude/tad.json held:\n${atTheEnd || "nothing"}`;
}
