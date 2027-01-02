import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import type { LabCase } from "./case.ts";
import { listNeededFiles } from "./needed-files.ts";
import { workInParallel } from "./parallel.ts";
import { describeFailure } from "./process.ts";
import { findProgram } from "./programs.ts";
import { applyPatch, BUILD_AGAIN, createRepo, runWithProject } from "./project.ts";
import { runInSandbox } from "./sandbox.ts";
import { inTemporaryFolder } from "./temporary-folder.ts";

/** A check builds the starting repo again in the time it has for itself, so that has to be quick, also on a busy computer. */
const BUILD_TIMEOUT_MS = 30_000;

/** Only a run needs it. The judge has no tools, so it has no sandbox either. */
export function assertSocat(): void {
  if (!findProgram("socat")) {
    throw new Error("Lab needs socat, because Claude Code's sandbox does. Install that package");
  }
}

/** Finds what is missing before any money is spent, instead of as a check that failed. */
export async function assertReady(
  cases: LabCase[],
  { buildTimeoutMs = BUILD_TIMEOUT_MS }: { buildTimeoutMs?: number } = {},
): Promise<void> {
  const all = cases.flatMap(({ directory, projectsDirectory }) => [directory, projectsDirectory]);
  const readable = [...new Set(all)];
  const folders = readable.map(quote).join(" ");
  // A script that sh can't read ends with 2 in some shells, which would look like a failed check.
  const scripts = cases.flatMap(listNeededFiles).filter(({ isRunBySh }) => isRunBySh);
  const script = [
    "git --version && node --version && python3 --version",
    `find ${folders} -type f -exec cat {} + > /dev/null`,
    ...scripts.map(({ path }) => `sh -n ${quote(path)}`),
  ].join(" && ");
  const { status, errorOutput } = await inTemporaryFolder((folder) =>
    runInSandbox(folder, script, {}, { readable }),
  );
  if (status !== 0) {
    throw new Error(
      `Lab's checks need git, node, python3 and the cases' files: ${errorOutput.trim()}`,
    );
  }
  await workInParallel(
    cases,
    () => true,
    (labCase) => assertSameStart(labCase, buildTimeoutMs),
  );
}

/**
 * Builds the starting repo as for a run, and a second later as for its checks. A script that writes
 * the time, or needs what the sandbox lacks, would otherwise make every run not valid.
 */
async function assertSameStart(labCase: LabCase, timeoutMs: number): Promise<void> {
  const problem = await inTemporaryFolder(async (folder) => {
    const repo = join(folder, labCase.project);
    const firstCommit = await createRepo(repo, labCase, timeoutMs);
    const { change, directory } = labCase;
    if (change !== undefined) await applyPatch(repo, join(directory, change));
    const startedCase = { ...labCase, firstCommit };
    await setTimeout(1000);
    const built = await runWithProject(repo, startedCase, BUILD_AGAIN, { timeoutMs });
    return built.status === 0 && !built.timedOut
      ? null
      : `the checks can't build the starting repo: ${describeFailure(built)}`;
  }).catch((error: Error) => error.message);
  if (problem !== null) throw new Error(`${labCase.name}: ${problem}`);
}

function quote(path: string): string {
  return `'${path.replaceAll("'", "'\\''")}'`;
}
