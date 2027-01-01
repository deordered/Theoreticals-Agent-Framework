import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

// Your own git settings mustn't change a test, and neither may a Claude or Codex session that runs
// the tests: it can have this very guard in its variables.
for (const name of Object.keys(process.env)) {
  if (/^(GIT_|CLAUDE|CODEX|TAD_)/.test(name)) delete process.env[name];
}
Object.assign(process.env, { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" });
// Inside a test run, this variable makes a nested `node --test` skip every file.
const { NODE_TEST_CONTEXT: _, ...ENVIRONMENT } = process.env;

export { ENVIRONMENT };

export type Files = Record<string, string>;
export type Result = { status: number | null; output: string; errorOutput: string };

export function run(
  command: string,
  args: string[],
  cwd: string,
  options: { environment?: NodeJS.ProcessEnv; input?: string } = {},
): Result {
  const { environment = ENVIRONMENT, input = "" } = options;
  const result = spawnSync(command, args, { cwd, env: environment, input, encoding: "utf8" });
  const error: NodeJS.ErrnoException | undefined = result.error;
  // EPIPE only means that the command ended before it had read all its input. Its status still counts.
  if (error && error.code !== "EPIPE") throw error;
  return { status: result.status, output: result.stdout, errorOutput: result.stderr };
}

/** Runs git, which has to succeed, and returns what it prints. */
export function git(repo: string, ...args: string[]): string {
  const { status, output, errorOutput } = run("git", args, repo);
  if (status !== 0) throw new Error(`git ${args.join(" ")}: ${errorOutput}`);
  return output.trim();
}

/** What cleans up: one test, or `after` for a whole file. */
export type Cleaner = { after: (cleanUp: () => void) => void };

export function temporaryFolder(context: Cleaner): string {
  const folder = mkdtempSync(join(realpathSync(tmpdir()), "tad-"));
  context.after(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}

export function writeFiles(folder: string, files: Files): void {
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, name)), { recursive: true });
    writeFileSync(join(folder, name), content);
  }
}

/** A new repo on `main` without a commit, with these files in it. */
export function createEmptyRepo(context: Cleaner, files: Files = {}): string {
  const repo = temporaryFolder(context);
  git(repo, "init", "--quiet", "--initial-branch=main");
  git(repo, "config", "user.name", "Sam Rivers");
  git(repo, "config", "user.email", "sam@example.com");
  writeFiles(repo, files);
  return repo;
}

/** A repo with one commit, which holds these files. */
export function createRepo(context: Cleaner, files: Files = { "shop.ts": "open\n" }): string {
  const repo = createEmptyRepo(context, files);
  commitAll(repo);
  return repo;
}

export function commitAll(repo: string): void {
  git(repo, "add", "--all");
  git(repo, "commit", "--quiet", "--allow-empty", "--message", "Save");
}

/** The settings file, as text. */
export function settingsFile(settings: object): Files {
  return { ".claude/tad.json": JSON.stringify(settings) };
}
