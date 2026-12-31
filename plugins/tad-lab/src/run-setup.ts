/** Everything a run gets: its repo, its settings, and how Claude Code is started. */
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import type { LabCase } from "./case.ts";
import { claudeFolder } from "./claude.ts";
import { findPrograms, hiddenFolders } from "./programs.ts";
import { applyPatch, createRepo, type StartingRepo } from "./project.ts";
import type { Arm } from "./run-case.ts";

export type RunSetup = {
  repo: string;
  /** The repo's only commit, which the checks' own copy must have too. */
  firstCommit: string;
  args: string[];
  variables: Record<string, string>;
  pluginDirectories: string[];
};

/**
 * All that a run is offered. Claude Code has more tools, and some never ask Lab's permission host:
 * they list and message your other sessions, schedule work or publish something under your name.
 */
export const TOOLS = [
  "Agent",
  "AskUserQuestion",
  "Bash",
  "Edit",
  "EnterPlanMode",
  "ExitPlanMode",
  "NotebookEdit",
  "Read",
  "Skill",
  "TaskCreate",
  "TaskGet",
  "TaskList",
  "TaskStop",
  "TaskUpdate",
  "ToolSearch",
  "Write",
];

/** The tools of the task list, which Claude Code offers to some models only when it's asked to. */
const TASK_LIST_TOOLS = ["TaskCreate", "TaskGet", "TaskList", "TaskUpdate"];

const REPO_SETTINGS = {
  sandbox: {
    enabled: true,
    // Without this, Claude Code only warns and runs every command unprotected.
    failIfUnavailable: true,
    allowUnsandboxedCommands: false,
    autoAllowBashIfSandboxed: true,
  },
  // A message from one of your other sessions could change what a run does.
  crossSessionInbound: "refuse",
  // Plans would otherwise pile up in the user's own Claude folder.
  plansDirectory: ".plans",
};

/** Your own files that Claude Code leaves open even when reads outside the repo are blocked. */
const YOUR_CLAUDE_FILES = [
  "CLAUDE.md",
  "settings.json",
  "agents/**",
  "commands/**",
  "plugins/**",
  "rules/**",
  "skills/**",
];

/** Read once, so editing it meanwhile changes no run. */
const PERMISSION_HOST = readFileSync(join(import.meta.dirname, "permission-host.ts"), "utf8");

/** Puts everything a run needs in `folder`, which holds nothing else. */
export async function setUpRun(
  folder: string,
  labCase: LabCase & StartingRepo,
  arm: Arm,
  tools: string[],
): Promise<RunSetup> {
  // Named after the project, as a real repo would be.
  const repo = join(folder, labCase.project);
  const firstCommit = await prepareRepo(repo, labCase);
  mkdirSync(join(folder, "tmp"));
  const plugins = join(folder, "plugins");
  mkdirSync(plugins);
  // A plugin can write to its own folder, so no two runs share one.
  const pluginDirectories = arm.pluginDirectories.map((directory, index) => {
    const copy = join(plugins, String(index));
    cpSync(directory, copy, { recursive: true });
    return copy;
  });
  const storage = join(plugins, "storage");
  mkdirSync(storage);

  const write = (name: string, content: string) => {
    const file = join(folder, name);
    writeFileSync(file, content);
    return file;
  };
  const writeJson = (name: string, content: unknown) => write(name, JSON.stringify(content));
  const { answers, whenAsked } = labCase;
  // Last, so it only answers what no other rule fits.
  const rules = whenAsked === null ? answers : [...answers, { question: "", say: whenAsked }];
  const host = {
    command: process.execPath,
    args: [write("permission-host.mts", PERMISSION_HOST)],
    env: { TAD_LAB_ANSWERS: writeJson("answers.json", rules), TAD_LAB_REPO: repo },
  };
  const { path, folders } = findPrograms();
  // Claude Code does this in a file of its own, which is closed here with the rest of your folder.
  const commands = pluginDirectories.map((copy) => join(copy, "bin")).filter(existsSync);
  return {
    repo,
    firstCommit,
    pluginDirectories,
    args: [
      ...["--setting-sources", "project", "--strict-mcp-config"],
      ...["--mcp-config", writeJson("mcp.json", { mcpServers: { lab: host } })],
      ...["--settings", writeJson("settings.json", limitReads(labCase, plugins, folders))],
      ...["--permission-prompt-tool", "mcp__lab__decide", "--tools", tools.join(",")],
      ...["--output-format", "stream-json", "--verbose", "--max-turns", String(labCase.maxTurns)],
      "--no-session-persistence",
      // Only an added folder can be read with the file tools, and skills refer to their files.
      ...pluginDirectories.flatMap((copy) => ["--plugin-dir", copy, "--add-dir", copy]),
    ],
    variables: {
      PATH: [path, ...commands].join(delimiter),
      CLAUDE_CODE_TMPDIR: join(folder, "tmp"),
      // Plugins store things in here. It's your own Claude folder otherwise, for all runs together.
      CLAUDE_CODE_PLUGIN_CACHE_DIR: storage,
      ...(tools.some((name) => TASK_LIST_TOOLS.includes(name)) && {
        CLAUDE_CODE_ENABLE_TODO_TOOLS: "1",
      }),
      CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
    },
  };
}

/**
 * Creates the project's repo with the sandbox switched on and the case's change in it, and returns
 * its only commit.
 */
export async function prepareRepo(repo: string, labCase: StartingRepo): Promise<string> {
  const firstCommit = await createRepo(repo, labCase);
  mkdirSync(join(repo, ".claude"), { recursive: true });
  writeFileSync(join(repo, ".claude/settings.json"), JSON.stringify(REPO_SETTINGS));
  const { change, directory } = labCase;
  if (change !== undefined) await applyPatch(repo, join(directory, change));
  return firstCommit;
}

/** Closes your files, other runs and the cases' answers to a run. */
function limitReads(labCase: LabCase, plugins: string, programs: string[]) {
  const lab = join(import.meta.dirname, "..");
  const denyRead = [
    ...hiddenFolders(),
    ...[claudeFolder(), tmpdir(), "/var/tmp", lab, dirname(labCase.source)],
  ];
  return {
    permissions: {
      blockReadsOutsideWorkingDirectories: true,
      deny: YOUR_CLAUDE_FILES.map((name) => `Read(/${join(claudeFolder(), name)})`),
    },
    sandbox: {
      filesystem: {
        denyRead: [...new Set(denyRead)],
        allowRead: [plugins, ...programs],
        // Hooks run outside the sandbox, so a run mustn't be able to change them.
        denyWrite: [plugins],
      },
    },
  };
}
