import type { StreamEvent } from "./claude.ts";
import type { Arm } from "./run-case.ts";
import { SESSION_SERVER, SESSION_TOOLS } from "./session-server.ts";

/** Claude Code reports the tool Agent by this old name. */
const OLD_AGENT_NAME = "Task";
/** Nothing can take this tool away. */
const FIXED_TOOL = "EndConversation";

export type SetupProblem = {
  reason: string;
  /** Whether later runs would have it too. Any other problem can be over by the next run. */
  isLasting: boolean;
};

/** What keeps a run from being set up, and later runs too. */
export class LastingProblem extends Error {}

/**
 * Compares the set-up that Claude Code reports at its start with the one Lab asked for. It goes
 * on without a plugin or server that can't load, and the score would then be of something else.
 */
export function findSetupProblem(
  events: StreamEvent[],
  tools: string[],
  { name, pluginDirectories, firstCommand }: Arm,
  claudeCodeVersion: string,
  hasSessions = false,
): SetupProblem | null {
  const start = findStart(events);
  if (!start) return passing("claude didn't say how it was set up");

  const { claude_code_version: version } = start;
  if (version !== claudeCodeVersion) {
    return lasting(
      `the run was on Claude Code ${version ?? "of an unknown version"}, not ${claudeCodeVersion}`,
    );
  }
  const { plugin_errors: errors = [] } = start;
  if (errors.length > 0) {
    const reasons = errors.map(({ message }) => message).join("; ");
    return lasting(`Claude Code couldn't load the whole plugin: ${reasons}`);
  }
  const loaded = (start.plugins ?? []).filter(({ path }) => path !== "builtin");
  const paths = new Set(loaded.map(({ path }) => path));
  if (paths.symmetricDifference(new Set(pluginDirectories)).size > 0) {
    const names = loaded.map((plugin) => plugin.name);
    const expected = pluginDirectories.length > 0 ? name : "none";
    return lasting(`the wrong plugins were loaded: ${list(names)}, not ${expected}`);
  }
  // Claude Code would answer by itself that it doesn't know the command, and do none of the work.
  const [command] = firstCommand?.split(/\s/) ?? [];
  if (command !== undefined && !start.slash_commands?.includes(command.slice(1))) {
    return lasting(
      `there's no command ${command} in ${name}. If you mistyped it, start over with another --out`,
    );
  }
  const offered = start.tools ?? [];
  const missing = tools.filter(
    (name) => !offered.includes(name === "Agent" ? OLD_AGENT_NAME : name),
  );
  if (missing.length > 0) {
    return passing(`claude wasn't offered all the tools it needs, missing: ${list(missing)}`);
  }
  const expected = [...tools, ...(tools.includes("Agent") ? [OLD_AGENT_NAME] : []), FIXED_TOOL];
  if (hasSessions) expected.push(...SESSION_TOOLS);
  const extra = offered.filter(
    (name) => !expected.includes(name) && !name.startsWith("mcp__lab__"),
  );
  if (extra.length > 0) {
    return passing(`claude was offered tools that Lab didn't choose: ${list(extra)}`);
  }
  const servers = start.mcp_servers ?? [];
  const own = ["lab", ...(hasSessions ? [SESSION_SERVER] : [])];
  const others = servers.map(({ name }) => name).filter((name) => !own.includes(name));
  if (others.length > 0) {
    return passing(`an MCP server that isn't Lab's was loaded: ${list(others)}`);
  }
  const isConnected = (wanted: string) =>
    servers.some(({ name, status }) => name === wanted && status === "connected");
  if (!isConnected("lab")) {
    return passing("Lab's permission host didn't start");
  }
  if (hasSessions && !isConnected(SESSION_SERVER)) {
    return passing("Lab's stand-in for other sessions didn't start");
  }
  return start.sandbox_enabled ? null : passing("Claude Code's sandbox was off");
}

/** Where Claude Code says how it was set up. */
export function findStart(events: StreamEvent[]): StreamEvent | undefined {
  return events.find(({ subtype }) => subtype === "init");
}

function lasting(reason: string): SetupProblem {
  return { reason, isLasting: true };
}

function passing(reason: string): SetupProblem {
  return { reason, isLasting: false };
}

function list(names: string[]): string {
  return names.join(", ") || "none";
}
