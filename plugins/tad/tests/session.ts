import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { type Cleaner, ENVIRONMENT, type Result, run, temporaryFolder } from "./temporary-repo.ts";

export const PLUGIN = join(import.meta.dirname, "..");
export const SESSION = "5e20ff6a";

type HookGroup = { matcher: string; hooks: { command: string; args: string[] }[] };
type Options = { plugin?: string; hookEnvironment?: NodeJS.ProcessEnv };

/**
 * A stand-in for a Claude Code session. It runs the hooks in the plugin's hooks.json, and gives its
 * shell commands the variables that they wrote.
 */
export function createSession(context: Cleaner, options: Options = {}) {
  const { hookEnvironment = ENVIRONMENT } = options;
  let { plugin = PLUGIN } = options;
  let id = SESSION;
  const folder = temporaryFolder(context);
  const variables = join(folder, "Zoë's session/sessionstart-hook-0.sh");
  mkdirSync(dirname(variables));

  function runHooks(event: string, value: string, cwd: string, input: object): Result[] {
    const { hooks } = JSON.parse(readFileSync(join(plugin, "hooks/hooks.json"), "utf8"));
    const groups: HookGroup[] = hooks[event] ?? [];
    const handlers = groups.filter(({ matcher }) => matcher.split("|").includes(value));
    const environment = {
      ...hookEnvironment,
      CLAUDE_CODE_SESSION_ID: id,
      CLAUDE_PLUGIN_DATA: join(folder, "data"),
      ...(event === "SessionStart" ? { CLAUDE_ENV_FILE: variables } : {}),
    };
    return handlers
      .flatMap((group) => group.hooks)
      .map(({ command, args }) => {
        // biome-ignore lint/suspicious/noTemplateCurlyInString: Claude Code fills it in
        const filledIn = args.map((text) => text.replace("${CLAUDE_PLUGIN_ROOT}", plugin));
        const text = JSON.stringify({ session_id: id, cwd, hook_event_name: event, ...input });
        return run(command, filledIn, cwd, { environment, input: text });
      });
  }

  return {
    folder,
    variables,
    /** As after an update, which puts the plugin in another folder. */
    usePlugin(folder: string): void {
      plugin = folder;
    },
    /** As when Claude Code gives the hooks no session id. */
    forgetId(): void {
      id = "";
    },
    start: (source: string, cwd = folder) => runHooks("SessionStart", source, cwd, { source }),
    /** Runs a command the way the Bash tool does. */
    bash(cwd: string, command: string, more: NodeJS.ProcessEnv = {}): Result {
      const script = `[ ! -e "$0" ] || . "$0"\n${command}`;
      const environment = { ...ENVIRONMENT, ...more };
      return run("bash", ["-c", script, variables], cwd, { environment });
    },
    /** What the hooks say before Claude Code runs a command. */
    beforeCommand: (cwd: string, command: string, tool = "Bash") =>
      runHooks("PreToolUse", tool, cwd, {
        tool_name: tool,
        tool_input: { command, description: "Get ready for a git commit" },
      }),
  };
}

export type Session = ReturnType<typeof createSession>;

export function startSession(context: Cleaner, options?: Options): Session {
  const session = createSession(context, options);
  session.start("startup");
  return session;
}
