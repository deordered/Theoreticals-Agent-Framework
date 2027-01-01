import { dirname, join } from "node:path";
import type { LabCase } from "./case.ts";
import { describeFailure, type ProcessResult, runProcess } from "./process.ts";
import { runInSandbox } from "./sandbox.ts";

/** What decides the repo that a run starts from: a project, and the case's own prepare.sh. */
export type StartingRepo = Pick<
  LabCase,
  "directory" | "projectsDirectory" | "project" | "change"
> & {
  /** The file with settings for TAD that the first commit has, for the plugin tad alone. */
  tadSettings?: string;
};

export type StartedCase = StartingRepo & {
  /** The only commit of the repo that a run got. Lab keeps it, so no run can change it. */
  firstCommit: string;
  /** How long a check may take to build that repo again before it can't be made. */
  buildTimeoutMs?: number;
};

/** Well within the two minutes that a check has, so a slow build can't look like a failed check. */
const BUILD_TIMEOUT_MS = 40_000;

/** The folder that holds a project's create.sh and the scripts its checks share. */
export function projectDirectory({
  projectsDirectory,
  project,
}: Pick<LabCase, "projectsDirectory" | "project">): string {
  return join(projectsDirectory, project);
}

/**
 * What the plugin tad needs in the starting repo, as if its user had set it up there. Nothing for
 * the other arms, and for a case about a repo where nobody has.
 */
export function findTadSettings(
  labCase: StartingRepo & Pick<LabCase, "withTadSettings">,
  arm: string,
): Pick<StartingRepo, "tadSettings"> {
  return arm === "tad" && labCase.withTadSettings !== false
    ? { tadSettings: join(projectDirectory(labCase), "tad.json") }
    : {};
}

/** Runs a shell command in the sandbox, where it finds the case and its project. */
export function runWithProject(
  repo: string,
  labCase: StartedCase,
  command: string,
  options: { devices?: string[]; timeoutMs?: number } = {},
): Promise<ProcessResult> {
  const variables = {
    CASE_DIRECTORY: labCase.directory,
    PROJECT_DIRECTORY: projectDirectory(labCase),
    TAD_SETTINGS: labCase.tadSettings ?? "",
    FIRST_COMMIT: labCase.firstCommit,
    BUILD_SECONDS: String((labCase.buildTimeoutMs ?? BUILD_TIMEOUT_MS) / 1000),
  };
  const readable = [labCase.directory, labCase.projectsDirectory];
  return runInSandbox(repo, command, variables, { ...options, readable });
}

/** Builds the starting repo again beside the finished one, and fails if it isn't the same. */
export const BUILD_AGAIN = '. "$PROJECT_DIRECTORY/../finished-repo.sh"';

/** Runs a function of finished-repo.sh in the sandbox and returns what it prints. */
export async function runProjectFunction(
  repo: string,
  labCase: StartedCase,
  name: "show_change" | "show_tad_settings" | "count_tests",
): Promise<string> {
  const result = await runWithProject(repo, labCase, `${BUILD_AGAIN} && ${name}`);
  if (result.status !== 0) {
    throw new Error(`can't read what changed in ${repo}: ${describeFailure(result)}`);
  }
  return result.output;
}

/** Creates a fresh repo of a test project and returns its only commit. */
export async function createRepo(
  repo: string,
  labCase: StartingRepo,
  timeoutMs = 60_000,
): Promise<string> {
  const script = join(projectDirectory(labCase), "create.sh");
  const { directory, tadSettings = "" } = labCase;
  const created = await runProcess("bash", [script, repo, directory, tadSettings], {
    cwd: dirname(repo),
    environment: process.env,
    timeoutMs,
  });
  if (created.status !== 0 || created.timedOut) {
    throw new Error(`can't create ${labCase.project}: ${describeFailure(created)}`);
  }
  // Without your own variables, because GIT_DIR would lead git to another repo.
  const { PATH } = process.env;
  const commit = await runProcess("git", ["rev-parse", "--verify", "HEAD"], {
    cwd: repo,
    environment: { PATH },
    timeoutMs,
  });
  if (commit.status !== 0) {
    throw new Error(
      `can't read the first commit of ${labCase.project}: ${describeFailure(commit)}`,
    );
  }
  return commit.output.trim();
}

/** Changes the files of the repo as the patch says, without committing it. */
export async function applyPatch(repo: string, patch: string): Promise<void> {
  const applied = await runProcess("git", ["apply", "--allow-empty", patch], {
    cwd: repo,
    environment: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
    timeoutMs: 20_000,
  });
  if (applied.status !== 0) {
    throw new Error(`${patch} doesn't fit the project: ${applied.errorOutput.trim()}`);
  }
}
