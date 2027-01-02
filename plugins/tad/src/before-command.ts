import { spawnSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  linkSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { HOOKED_APP as app } from "../apps/find-app.ts";
import { findRoot } from "./git.ts";
import { hasSettings } from "./settings.ts";

/**
 * codex/before-command.sh runs this. Codex has no file of its own with variables for its commands. So
 * each command first loads one, which makes git ask TAD before a commit, and finds `tad`.
 */
const PLUGIN = dirname(import.meta.dirname);
const KEPT_MS = 30 * 24 * 60 * 60 * 1000;

/** Once per session, and again after an update, because the file leads to the plugin's folder. */
function prepareVariables(data: string, session: string): string {
  const name = `${session}-${basename(PLUGIN)}`;
  const file = join(data, "shell", `${name}.sh`);
  if (existsSync(file)) return file;
  removeOld(dirname(file));
  // Two commands can start at once. Each prepares its own folder, and the first one counts.
  const folder = join(dirname(file), `${name}-${process.pid}`);
  const own = join(folder, "variables.sh");
  mkdirSync(folder, { recursive: true });
  const { status, stderr } = spawnSync("sh", [join(PLUGIN, "hooks/start-session.sh")], {
    encoding: "utf8",
    env: {
      ...process.env,
      CLAUDE_ENV_FILE: own,
      CLAUDE_PLUGIN_DATA: data,
      CLAUDE_CODE_SESSION_ID: session,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (status !== 0) throw new Error(`start-session.sh failed: ${stderr}`);
  appendFileSync(own, `export TAD_APP=${app.name} PATH=${quote(join(PLUGIN, "bin"))}:"$PATH"\n`);
  try {
    linkSync(own, file);
  } catch (error) {
    if (!existsSync(file)) throw error;
    rmSync(folder, { recursive: true });
  }
  return file;
}

function removeOld(folder: string): void {
  mkdirSync(folder, { recursive: true });
  for (const name of readdirSync(folder)) {
    const entry = join(folder, name);
    const changed = statSync(entry, { throwIfNoEntry: false })?.mtimeMs ?? Date.now();
    if (Date.now() - changed > KEPT_MS) rmSync(entry, { recursive: true, force: true });
  }
}

function quote(text: string): string {
  return `'${text.replaceAll("'", "'\\''")}'`;
}

type Input = { session: string; input: Record<string, unknown>; command: string };

function readInput(text: string): Input {
  const { session_id: session, tool_input: input, cwd } = JSON.parse(text);
  // The command can run in another folder than this hook.
  if (typeof cwd === "string") process.chdir(cwd);
  if (!/^[\w-]+$/.test(session)) throw new Error(`${app.title} gave no session id`);
  if (typeof input?.command !== "string") throw new Error(`${app.title} gave no command`);
  return { session, input, command: input.command };
}

try {
  const { session, input, command } = readInput(readFileSync(0, "utf8"));
  const { PLUGIN_DATA } = process.env;
  if (!PLUGIN_DATA) throw new Error(`${app.title} gave no folder for data`);
  const variables = prepareVariables(PLUGIN_DATA, session);
  // On a line of its own: with `&&`, a command that ends in `&` would take the variables along into
  // the background. With `export` instead of a file, Codex would skip your own command rules.
  const updatedInput = { ...input, command: `. ${quote(variables)} || exit\n${command}` };
  // Codex takes the new command only with "allow". It still asks what it would have asked.
  const answer = { hookEventName: "PreToolUse", permissionDecision: "allow", updatedInput };
  console.log(JSON.stringify({ hookSpecificOutput: answer }));
} catch (error) {
  const root = findRoot(process.cwd());
  console.error(`TAD can't guard commits here: ${error instanceof Error ? error.message : error}`);
  process.exitCode = root !== null && hasSettings(root) ? 2 : 1;
}
