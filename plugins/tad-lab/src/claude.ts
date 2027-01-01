import { homedir } from "node:os";
import { join } from "node:path";
import {
  hasAgentAtWork,
  isFromLab,
  isGood,
  type Reply,
  startConversation,
  writeMessage,
} from "./conversation.ts";
import { dollars } from "./dollars.ts";
import { type ProcessResult, runProcess } from "./process.ts";
import { findProgram } from "./programs.ts";

/** The Claude Code on your PATH, which is the one you're signed in to. */
export function findClaude(): string {
  const command = findProgram("claude");
  if (!command) throw new Error("Lab needs Claude Code, and there is no claude on your PATH");
  return command;
}

export async function readClaudeVersion(command: string): Promise<string> {
  const options = { cwd: "/", environment: process.env, timeoutMs: 20_000 };
  const { output } = await runProcess(command, ["--version"], options);
  const [version] = output.match(/\d+\.\d+\.\d+\S*/) ?? [];
  if (version === undefined) throw new Error("claude didn't say which version it is");
  return version;
}

/** Where Claude Code keeps your settings and its sessions. */
export function claudeFolder(): string {
  const { CLAUDE_CONFIG_DIR: folder = join(homedir(), ".claude") } = process.env;
  return folder;
}

/** What to tell the user. How to go on comes after it. */
export const LIMIT_REACHED =
  "your usage limit is reached, or your account can't be used. Once that's settled,";

/**
 * One line of `claude -p --output-format stream-json`, with only the fields Lab reads. Lab adds a
 * `lab-reply` or `lab-request` of its own, with a `text`, where it said something more.
 */
export type StreamEvent = {
  type: string;
  subtype?: string;
  uuid?: string;
  text?: string;
  message?: { id?: string; content?: unknown };
  parent_tool_use_id?: string | null;
  result?: string;
  errors?: string[];
  is_error?: boolean;
  total_cost_usd?: number;
  /** How long one message took, helpers included. Each result has only its own. */
  duration_ms?: number;
  /** Why Claude took the turn that a result ends, when nobody had said something. */
  origin?: { kind: string };
  /** The messages that a result answers, of those that were sent with a uuid. */
  user_message_uuids?: string[];
  /** When Claude Code printed the event. */
  written_at?: string;
  /** Of an agent or command, when it starts and when it reports. */
  task_id?: string;
  task_type?: string;
  /** 1 for an agent that Claude itself started, more for one that another agent did. */
  spawn_depth?: number;
  modelUsage?: { [model: string]: unknown };
  permission_denials?: { tool_use_id: string }[];
  claude_code_version?: string;
  tools?: string[];
  /** Without the "/". Those of a plugin are called "plugin:command". */
  slash_commands?: string[];
  plugins?: { name: string; path: string }[];
  /** What couldn't be loaded of the plugins. A plugin with an error can still be in `plugins`. */
  plugin_errors?: { message: string }[];
  /** Those of a plugin are called "plugin:skill". */
  skills?: string[];
  mcp_servers?: { name: string; status: string }[];
  sandbox_enabled?: boolean;
  /** Why the model gave no answer. */
  error?: string;
  /** What a tool gave back, for Lab only a plan that was approved. */
  tool_use_result?: { plan?: string };
  rate_limit_info?: { status: string };
};

export type ClaudeOutcome = {
  events: StreamEvent[];
  /** The result that ended all work, background agents included, or null when the run failed. */
  finalResult: StreamEvent | null;
  /** At list price, as Claude Code reports it, or the estimate when it doesn't. */
  costUsd: number;
  /** The full ids of the models that really answered. */
  models: string[];
  /** Why the run can't be trusted, or null when it ended well. */
  error: string | null;
  /** Whether the error is only that it ran out of time or turns, which a user would meet too. */
  ranOut: boolean;
  /** Whether it failed at a usage limit or for the account, so other runs would fail as well. */
  isAtLimit: boolean;
};

/** Enough to finish a test run and commit. Without anything left over, Claude Code stops at once. */
const LEFTOVER_MS = 60_000;

/** Runs `claude -p` with stream-json output and reports anything but a clean end as an error. */
export async function runClaude(options: {
  command: string;
  args: string[];
  cwd: string;
  /** What messages call the program. */
  name?: string;
  /** For a request with all answers after it. */
  timeoutMs: number;
  /** What to count when Claude Code doesn't say what it cost. */
  estimateUsd: number;
  input?: string;
  /** What to say after each good result, or null to end. Without it, the first result is the end. */
  reply?: Reply;
  /** For a request with all answers after it. Claude Code itself counts each message apart. */
  maxTurns?: number;
  variables?: Record<string, string>;
  /** How long it may go on after a good end, with what it left in the background. */
  leftoverMs?: number;
}): Promise<ClaudeOutcome> {
  const { command, name = "claude", cwd, timeoutMs } = options;
  const { estimateUsd, reply, variables = {} } = options;
  const { maxTurns = Number.POSITIVE_INFINITY, input = "", leftoverMs = LEFTOVER_MS } = options;
  const talk = startConversation(reply, maxTurns, leftoverMs);
  try {
    const ended = await runProcess(
      "sh",
      ["-c", IN_OWN_PROCESSES, "sh", command, ...options.args, ...(reply ? CONVERSATION : [])],
      {
        cwd,
        environment: { ...outsideSession(process.env), ...variables },
        timeoutMs,
        input: reply ? writeMessage(input) : input,
        onLine: talk.onLine,
        keepsInputOpen: reply !== undefined,
      },
    );
    await talk.replying;
    // Not always the last one: Claude Code can print another when it's stopped afterwards.
    const { events, result, hasTooManyTurns, replyError } = talk;
    const lastResult = events.findLast(({ type }) => type === "result");
    // A good result still counts when Claude Code didn't end by itself afterwards.
    const isTooLate = ended.timedOut && !isGood(result);
    const failure = !talk.isReadable
      ? `${name} printed a line that can't be read`
      : (replyError ??
        (isTooLate
          ? `${name} took longer than ${timeoutMs / 1000} seconds for one request`
          : hasTooManyTurns
            ? `${name} needed more than ${maxTurns} turns`
            : describeFailure(name, result, ended)));
    const { total_cost_usd: costUsd = result?.total_cost_usd } = lastResult ?? {};
    const { modelUsage = {} } = result ?? lastResult ?? {};
    // Each result has the total so far, so only work after the last one can be missing from it.
    const hasEndedWork = events.findLast((event) => !isAboutMessage(event)) === lastResult;
    const isCostKnown =
      costUsd !== undefined && (result !== null || (hasEndedWork && !hasAgentAtWork(events)));
    const note = `its cost isn't known, so Lab counts its estimate of ${dollars(estimateUsd)}`;
    const reasons = [failure, isCostKnown ? null : note].filter((text) => text !== null);
    return {
      events,
      finalResult: failure === null ? result : null,
      costUsd: (costUsd ?? 0) + (isCostKnown ? 0 : estimateUsd),
      models: Object.keys(modelUsage),
      error: reasons.join("; ") || null,
      ranOut:
        talk.isReadable &&
        replyError === null &&
        ((isTooLate && !isWaiting(events)) ||
          hasTooManyTurns ||
          result?.subtype === "error_max_turns"),
      isAtLimit: failure !== null && hasHitLimit(events),
    };
  } catch (error) {
    const reason = error instanceof Error ? error.message : error;
    const failure = `can't start ${command}: ${reason}`;
    const nothing = { events: [], finalResult: null, costUsd: 0, models: [] };
    return { ...nothing, error: failure, ranOut: false, isAtLimit: false };
  }
}

/**
 * Gives Claude its own set of processes, which the kernel ends with it, or with Lab. Nothing it
 * started can stay behind. Only Claude itself hears an interrupt, so it can still say what it cost.
 */
const IN_OWN_PROCESSES =
  "trap '' INT; exec bwrap --dev-bind / / --unshare-pid --proc /proc --die-with-parent \"$@\"";

/** Keeps the session open for more messages, without saving it anywhere. */
const CONVERSATION = ["--input-format", "stream-json"];

/** Claude Code's own variables that say how to sign in. */
const SIGN_IN = /^CLAUDE_(CONFIG_DIR|CODE_(OAUTH_TOKEN|USE_\w+|SKIP_\w+_AUTH))$/;

/** Git's settings by variable. A plugin such as TAD gives them to all that its session starts. */
const GIT_SETTINGS = /^GIT_CONFIG_(COUNT|KEY_\d+|VALUE_\d+)$/;

/** The environment without the traces of a Claude Code session that Lab was started from. */
function outsideSession(environment: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(environment).filter(
      ([name]) => !GIT_SETTINGS.test(name) && (!name.startsWith("CLAUDE") || SIGN_IN.test(name)),
    ),
  );
}

/** Whether the event is a message of Lab, or only says where Claude Code is with one. */
function isAboutMessage(event: StreamEvent): boolean {
  return isFromLab(event) || event.type === "command_lifecycle";
}

/** Whether the last thing that happened was a wait for a service that is busy or down. */
function isWaiting(events: StreamEvent[]): boolean {
  const last = events.findLast((event) => event.type !== "result" && !isAboutMessage(event));
  return last?.subtype === "api_retry";
}

const ACCOUNT_ERRORS = new Set(["rate_limit", "billing_error", "authentication_failed"]);

/** Claude Code says it with the reply it couldn't get, or when it hears of the limit. */
function hasHitLimit(events: StreamEvent[]): boolean {
  const limit = events.findLast(({ type }) => type === "rate_limit_event")?.rate_limit_info;
  return (
    limit?.status === "rejected" ||
    events.some(({ type, error }) => type === "assistant" && ACCOUNT_ERRORS.has(error ?? ""))
  );
}

function describeFailure(
  name: string,
  result: StreamEvent | null,
  ended: ProcessResult,
): string | null {
  if (result && (result.is_error || result.subtype !== "success")) {
    const { subtype, result: reply = "", errors = [] } = result;
    return [`${name} failed:`, subtype, reply, ...errors].filter((text) => text !== "").join(" ");
  }
  if (ended.status !== 0 && !ended.timedOut) {
    return `${name} ended with exit code ${ended.status}: ${ended.errorOutput.trim().slice(-500)}`;
  }
  return result ? null : `${name} ended without a result`;
}
