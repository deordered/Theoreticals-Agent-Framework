import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import type { LabCase } from "../src/case.ts";
import type { StartedCase } from "../src/project.ts";
import { prepareRepo } from "../src/run-setup.ts";

export const PROJECTS_DIRECTORY = join(import.meta.dirname, "../projects");
// A Claude session that runs the tests can have a guard for commits in git's variables.
for (const name of Object.keys(process.env)) {
  if (name.startsWith("GIT_")) delete process.env[name];
}
// Inside a test run, this variable makes a nested `node --test` skip every file.
const { NODE_TEST_CONTEXT: _, ...ENVIRONMENT } = process.env;

type Result = { status: number | null; output: string };

export function run(
  command: string,
  args: string[],
  cwd: string,
  environment = {},
  input = "",
): Result {
  const { status, stdout, stderr } = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    env: { ...ENVIRONMENT, ...environment },
    input,
  });
  return { status, output: `${stdout}${stderr}`.trim() };
}

/** Sets environment variables for one test. */
export function setVariables(context: TestContext, variables: Record<string, string>): void {
  const before = { ...process.env };
  Object.assign(process.env, variables);
  context.after(() => {
    for (const name of Object.keys(variables)) delete process.env[name];
    Object.assign(process.env, before);
  });
}

/** Folders in use now. A test's own clean-up doesn't happen when the tests are stopped halfway. */
const directories = new Set<string>();
process.once("exit", () => {
  for (const directory of directories) rmSync(directory, { recursive: true, force: true });
});
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  // Not once: a second signal would otherwise stop the clean-up halfway.
  process.on(signal, () => process.exit(1));
}

export function temporaryDirectory(context: TestContext, parent = tmpdir()): string {
  const directory = mkdtempSync(join(parent, "tad-lab-"));
  directories.add(directory);
  context.after(() => {
    rmSync(directory, { recursive: true, force: true });
    directories.delete(directory);
  });
  return directory;
}

export function createScript(project: string): string {
  return join(PROJECTS_DIRECTORY, project, "create.sh");
}

export function createProject(context: TestContext, project: string, environment = {}): string {
  const repo = join(temporaryDirectory(context), "repo");
  const created = run(createScript(project), [repo], "/", environment);
  assert.deepEqual(created, { status: 0, output: "" });
  return repo;
}

/** A repo as a run gets it, with Lab's own settings in it. */
export async function prepareProject(
  context: TestContext,
  project: LabCase["project"],
  directory?: string,
): Promise<string> {
  const repo = join(temporaryDirectory(context), project);
  const start = directory === undefined ? startOf(project) : { ...startOf(project), directory };
  await prepareRepo(repo, start);
  return repo;
}

/** The only commit of each project, for a case without a prepare.sh. */
export const FIRST_COMMITS = {
  "ts-shop": "a6108d68b7b5d348ebf567e5cd63972078dc0abf",
  "py-ledger": "ac8510f91fd751ee99509396bf0b228910e98dae",
};

/** A project as a case without a prepare.sh starts from it. */
export function startOf(project: LabCase["project"]): StartedCase {
  const folders = { directory: PROJECTS_DIRECTORY, projectsDirectory: PROJECTS_DIRECTORY };
  return { ...folders, project, firstCommit: FIRST_COMMITS[project] };
}
