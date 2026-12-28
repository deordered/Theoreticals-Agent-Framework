import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { type ProcessResult, runProcess } from "./process.ts";
import { findProgram, findPrograms, hiddenFolders } from "./programs.ts";

const TIMEOUT_MS = 120_000;

/**
 * Runs a shell command in a repo that a model has worked on, so its code can do no harm. There is
 * no network, the disk is read-only apart from the repo, and your home folder, /run and /tmp are
 * empty: the sockets in them lead to live programs. `readable` folders are shown even there.
 */
export async function runInSandbox(
  repo: string,
  command: string,
  variables: Record<string, string> = {},
  options: { devices?: string[]; readable?: string[]; timeoutMs?: number; bwrap?: string } = {},
): Promise<ProcessResult> {
  const {
    devices = [],
    readable = [],
    timeoutMs = TIMEOUT_MS,
    bwrap = findProgram("bwrap"),
  } = options;
  if (!bwrap) {
    throw new Error("Lab needs bwrap to check a run safely. Install the bubblewrap package");
  }
  const { LANG } = process.env;
  const { path, folders } = findPrograms();
  const environment = {
    PATH: path,
    HOME: homedir(),
    LANG,
    TMPDIR: "/tmp",
    // The user's git settings mustn't change a score.
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    ...variables,
  };
  const limits = [
    ...["--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc"],
    ...hiddenFolders()
      .filter(existsSync)
      .flatMap((folder) => ["--tmpfs", folder]),
    ...[...folders, ...readable].flatMap((folder) => ["--ro-bind", folder, folder]),
    ...["--bind", repo, repo, "--chdir", repo],
    ...devices.flatMap((file) => ["--dev-bind", "/dev/null", file]),
    ...["--unshare-net", "--unshare-pid", "--die-with-parent"],
  ];
  const start = (program: string[]) =>
    runProcess(bwrap, [...limits, ...program], { cwd: "/", environment, timeoutMs });

  // Otherwise a sandbox that can't start would look like a command that failed.
  const trial = await start(["true"]);
  if (trial.status !== 0) {
    throw new Error(`bwrap can't start here: ${trial.errorOutput.trim()}`);
  }
  return start(["sh", "-c", command]);
}
