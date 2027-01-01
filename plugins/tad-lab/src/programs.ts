/** The programs that runs and checks use, and what must stay visible for them to work. */
import { spawnSync } from "node:child_process";
import { accessSync, constants, existsSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, join, sep } from "node:path";

const { PATH = "" } = process.env;
/** Without the plugins of a Claude Code session that Lab was started from, so no arm gets those. */
export const OWN_PATH = PATH.split(delimiter)
  .filter((bin) => !existsSync(join(dirname(bin), ".claude-plugin")))
  .join(delimiter);

/** A program's full path, or undefined when it isn't on PATH. */
export function findProgram(name: string, path = OWN_PATH): string | undefined {
  return path
    .split(delimiter)
    .map((folder) => join(folder, name))
    .find((file) => {
      try {
        accessSync(file, constants.X_OK);
        return true;
      } catch {
        return false;
      }
    });
}

/** Hidden from everything a model runs, because your files and live programs are reached there. */
export function hiddenFolders(): string[] {
  return [homedir(), "/run", "/tmp"];
}

/**
 * A PATH that starts with Lab's own Node, and the hidden folders that have to be shown for it.
 * A program in your home folder needs its libraries, but nothing else there.
 */
export function findPrograms(): { path: string; folders: string[] } {
  const files = [process.execPath, findPython(), findProgram("git")].filter((file) => file);
  const bins = [...new Set(files.map((file) => dirname(realpathSync(file as string))))];
  const folders = bins
    .map((bin) => installationOf(bin, homedir()))
    .filter((folder) => hiddenFolders().some((hidden) => folder.startsWith(`${hidden}${sep}`)));
  return { path: [...bins, OWN_PATH].join(delimiter), folders };
}

/** The folder that holds a program's `bin`, unless that folder is shared with other things. */
export function installationOf(bin: string, home: string): string {
  const parent = dirname(bin);
  return [home, join(home, ".local"), "/"].includes(parent) ? bin : parent;
}

let python: string | undefined;

/** Asks Python itself, because version managers put a script of their own on PATH. */
function findPython(): string {
  python ??= spawnSync("python3", ["-I", "-c", "import sys; print(sys.executable)"], {
    encoding: "utf8",
  }).stdout?.trim();
  return python ?? "";
}
