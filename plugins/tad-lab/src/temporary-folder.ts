import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { claudeFolder } from "./claude.ts";

/** Folders in use now. They're removed even when Lab is stopped halfway. */
const folders = new Set<string>();
process.once("exit", () => {
  for (const folder of folders) {
    try {
      remove(folder);
    } catch (error) {
      console.error(`can't remove ${folder}: ${error instanceof Error ? error.message : error}`);
    }
  }
});

/** Gives `work` a new empty folder and removes it afterwards, whatever happens. */
export async function inTemporaryFolder<T>(work: (folder: string) => Promise<T>): Promise<T> {
  const folder = mkdtempSync(join(realpathSync(tmpdir()), "tad-lab-"));
  folders.add(folder);
  try {
    return await work(folder);
  } finally {
    remove(folder);
    folders.delete(folder);
  }
}

function remove(folder: string): void {
  removeSessionFiles(folder);
  // A folder that was made read-only can't be emptied.
  spawnSync("chmod", ["-R", "u+rwX", folder]);
  // Retries, because a program that is just being stopped may still write a file.
  rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
}

/** Removes the long outputs and subagents' notes that Claude Code keeps for work in the folder. */
function removeSessionFiles(folder: string): void {
  const projects = join(claudeFolder(), "projects");
  const prefix = folder.replace(/[^a-zA-Z0-9]/g, "-");
  const names = existsSync(projects) ? readdirSync(projects) : [];
  for (const name of names.filter((name) => name.startsWith(prefix))) {
    rmSync(join(projects, name), { recursive: true, force: true });
  }
}
