/** In Codex, Claude can review what GPT built, if the user allows it. It only reads. */
import { spawnSync } from "node:child_process";
import { accessSync, constants, readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, isAbsolute, join, sep } from "node:path";
import { findDefaultBranch, runGit, tryGit } from "./git.ts";

const TIMEOUT_MS = 10 * 60 * 1000;

/** What the reviewer's text says for a reviewer that can run commands, and what it says here. */
const WITHOUT_COMMANDS: [withCommands: string, without: string][] = [
  [
    " On the default branch itself, find the request's commits with `git log`.",
    " You can't run commands. The message ends with what git says about the change, and you open new files yourself. Open none that git ignores or that may hold secrets. If git shows a text file as binary, open it.",
  ],
  [" Run `git status` first, because the one you start with can be old.", ""],
  [" Run the repo's tests if that helps.", ""],
  [" Experiments go in a folder of their own under the system's temporary folder.", ""],
];

type Found = { command: string; path: string };

/** Your Claude Code, and the PATH it may have. A program that the repo brings isn't yours. */
export function findClaude(root: string, { PATH: path = "" } = process.env): Found | null {
  const folders = listWorktrees(root);
  const isOwn = (file: string) =>
    isAbsolute(file) && !folders.some((folder) => `${file}${sep}`.startsWith(`${folder}${sep}`));
  const own = path.split(delimiter).filter((bin) => isOwn(bin) && isOwn(realPath(bin)));
  const command = own
    .map((bin) => join(bin, "claude"))
    .find((file) => {
      return isProgram(file) && isOwn(realPath(file));
    });
  // What's called claude can be a script that looks for the real one.
  return command === undefined ? null : { command, path: own.join(delimiter) };
}

/** Every folder that this repo has files in, and the repo around a submodule. */
function listWorktrees(root: string): string[] {
  const { output } = tryGit(root, ["worktree", "list", "--porcelain"]);
  const worktrees = output.split("\n").filter((line) => line.startsWith("worktree "));
  const others = worktrees.map((line) => line.slice("worktree ".length));
  const around = tryGit(root, ["rev-parse", "--show-superproject-working-tree"]).output.trimEnd();
  const outer = around === "" ? [] : listWorktrees(around);
  return [...[root, ...others].map(realPath), ...outer];
}

function realPath(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}

function isProgram(file: string): boolean {
  try {
    accessSync(file, constants.X_OK);
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

/** The reviewer's text in `file`, for one that can only read. */
export function readInstructions(file: string): string {
  const [, , text = ""] = readFileSync(file, "utf8").split(/^---\n/m);
  return WITHOUT_COMMANDS.reduce((instructions, [withCommands, without]) => {
    if (!instructions.includes(withCommands))
      throw new Error(`${file} doesn't say:${withCommands}`);
    return instructions.replace(withCommands, without);
  }, text.trim());
}

/** Your settings mustn't change what git shows. */
const PLAIN = [
  "-c",
  "color.ui=false",
  "-c",
  "core.fsmonitor=false",
  "-c",
  "log.showSignature=false",
];
const ALL_FILES = ["--untracked-files=all", "--ignore-submodules=none"];
/** They hold secrets, also as a folder. Claude can't open them either. */
const SECRET_FILES = [".env*", "*.env", "*.env.*"].flatMap((name) => [
  `**/${name}`,
  `**/${name}/**`,
]);

/** `hidden` names the changed files that Claude isn't shown. */
type Change = { start: string; commits: number; description: string; hidden: string[] };

/** Everything after the commit `start`, as git shows it. New files only by name. */
export function describeChange(root: string, commit?: string): Change {
  const show = (...args: string[]) => runGit(root, [...PLAIN, ...args]);
  if (tryGit(root, ["rev-parse", "--verify", "--quiet", "HEAD"]).status !== 0) {
    throw new Error("this repo has no commit yet, so git can't show what changed");
  }
  const start = commit ?? findStart(root);
  const named = ["rev-parse", "--verify", "--quiet", "--end-of-options", `${start}^{commit}`];
  const from = tryGit(root, named).output.trim();
  if (from === "") throw new Error(`there's no commit ${start}`);
  const commits = Number(show("rev-list", "--count", `${from}..HEAD`));
  if (commits === 0 && show("status", "--porcelain", ...ALL_FILES) === "") {
    throw new Error(`nothing is uncommitted, and no commit is newer than ${start}`);
  }
  // The repo's settings can name programs that show a diff. Those don't run here.
  const asText = ["--no-ext-diff", "--no-textconv", "--ignore-submodules=none"];
  // Another setting would show the files inside a submodule, secrets too.
  const diff = (...args: string[]) => show("diff", ...asText, "--submodule=short", ...args);
  const secrets = SECRET_FILES.map((files) => `:(top,icase,glob)${files}`);
  const others = SECRET_FILES.map((files) => `:(top,exclude,icase,glob)${files}`);
  const hidden = diff("--name-only", from, "--", ...secrets);
  const description = `What git says:

$ git status
${show("status", ...ALL_FILES)}
$ git log --oneline ${from}..HEAD
${show("log", "--oneline", `${from}..HEAD`)}
$ git diff ${from}
${diff(from, "--", ":(top)", ...others)}${
  hidden && `\nThese changed too, but may hold secrets, so nobody shows them to you:\n${hidden}`
}`;
  return { start: from, commits, description, hidden: hidden.split("\n").filter(Boolean) };
}

/** Where the branch left the default one. On that one itself, what isn't pushed counts. */
function findStart(root: string): string {
  const main = findDefaultBranch(root);
  const { status, output } = tryGit(root, ["merge-base", "HEAD", main ?? ""]);
  if (status === 0) return output.trim();
  throw new Error(
    "git can't tell where this branch started. Name the commit before the change: tad reviewer claude <commit>",
  );
}

type Effort = {
  env: { CLAUDE_CODE_EFFORT_LEVEL?: string };
  modelSettings: Record<string, { effortLevel: string }>;
};

/**
 * How hard you let Claude think, from your own Claude Code settings. `--restricted` skips that
 * file, and with it a choice that is yours alone. Nothing else in it is passed on.
 */
export function readEffort(
  { CLAUDE_CONFIG_DIR: folder = join(homedir(), ".claude") } = process.env,
): Effort {
  const { env, modelSettings } = readSettings(join(folder, "settings.json")) ?? {};
  const level = env?.CLAUDE_CODE_EFFORT_LEVEL;
  const levels = Object.entries(modelSettings ?? {}).flatMap(([model, settings]) => {
    const effortLevel = settings?.effortLevel;
    return typeof effortLevel === "string" ? [[model, { effortLevel }] as const] : [];
  });
  return {
    env: typeof level === "string" ? { CLAUDE_CODE_EFFORT_LEVEL: level } : {},
    modelSettings: Object.fromEntries(levels),
  };
}

type ClaudeSettings = {
  env?: { CLAUDE_CODE_EFFORT_LEVEL?: unknown } | null;
  modelSettings?: Record<string, { effortLevel?: unknown } | null> | null;
};

/** Null when there are none, or none that can be read. Claude then thinks as hard as it does by default. */
function readSettings(file: string): ClaudeSettings | null {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

type Review = Omit<Change, "description"> & { report: string; model: string };

/** Gives Claude the brief, and returns its report. Throws when there is none. */
export function reviewWithClaude(
  { command, path }: Found,
  root: string,
  { instructions, brief, start: from }: { instructions: string; brief: string; start?: string },
): Review {
  const { description, ...change } = describeChange(root, from);
  const args = [
    ...["--print", "--output-format", "json", "--model", "opus", "--no-session-persistence"],
    // No settings, hooks, plugins or servers of the repo, and nothing that could change a file.
    ...["--restricted", "--safe-mode", "--strict-mcp-config", "--permission-mode", "dontAsk"],
    ...["--settings", JSON.stringify(readEffort())],
    ...["--tools", "Read,Grep,Glob", "--disallowedTools"],
    // Git ignores case here, Claude Code may not.
    ...SECRET_FILES.flatMap((files) => [`Read(${files})`, `Read(${files.toUpperCase()})`]),
    ...["--system-prompt", instructions],
  ];
  const { error, status, stdout, stderr } = spawnSync(command, args, {
    cwd: root,
    env: { ...process.env, PATH: path },
    input: `${brief.trim()}\n\n${description}`,
    encoding: "utf8",
    timeout: TIMEOUT_MS,
    killSignal: "SIGKILL",
    maxBuffer: Number.POSITIVE_INFINITY,
  });
  const {
    result = "",
    is_error: failed,
    subtype,
    stop_reason,
    modelUsage = {},
  } = readResult(stdout);
  const isWhole = subtype === "success" && stop_reason !== "max_tokens";
  if (status !== 0 || failed || !isWhole || result.trim() === "") {
    // It can end before it has read everything. What it says then tells more than the broken pipe.
    const reason = [result, stderr, error?.message].find((text) => text?.trim());
    throw new Error(reason?.trim() ?? `it ended with exit code ${status}`);
  }
  return { report: result.trim(), model: findMainModel(modelUsage), ...change };
}

type Usage = Record<string, { outputTokens: number }>;
type Result = {
  result?: string;
  is_error?: boolean;
  subtype?: string;
  stop_reason?: string;
  modelUsage?: Usage;
};

/** The one that wrote most. Claude Code has a small model for its own chores. */
function findMainModel(usage: Usage): string {
  const models = Object.entries(usage).sort(([, a], [, b]) => b.outputTokens - a.outputTokens);
  return models[0]?.[0] ?? "Claude";
}

function readResult(text: string): Result {
  try {
    return JSON.parse(text);
  } catch {
    return { result: text, is_error: true };
  }
}
