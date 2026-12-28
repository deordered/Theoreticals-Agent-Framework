/** Copies all that a suite works from, so editing those files meanwhile changes no run. */
import { cpSync, existsSync, realpathSync } from "node:fs";
import { join, relative } from "node:path";
import { type LabCase, loadCase, PROJECTS_DIRECTORY } from "./case.ts";
import type { Arm } from "./run-case.ts";

/** What the runs don't get of a plugin, as paths inside it. */
export type LeftOut = { plugin: string; names: string[] };

/** Returns the same cases and arms, with every folder in them a copy inside `folder`. */
export function copySuite(
  folder: string,
  casesDirectory: string,
  cases: LabCase[],
  arms: Arm[],
): { cases: LabCase[]; arms: Arm[]; leftOut: LeftOut[] } {
  const projects = join(folder, "projects");
  copyFolder(PROJECTS_DIRECTORY, projects);
  const leftOut: LeftOut[] = [];
  return {
    cases: cases.map(({ source }, index) => {
      const directory = join(folder, "cases", String(index));
      copyFolder(source, directory);
      // Loaded again, in case it changed after it was loaded first.
      return { ...loadCase(join(directory, "case.json"), projects), source };
    }),
    arms: arms.map((arm) => ({
      ...arm,
      pluginDirectories: arm.pluginDirectories.map((directory, index) => {
        const copy = join(folder, "plugins", arm.name, String(index));
        const names = copyPlugin(arm.name, directory, copy, casesDirectory);
        if (names.length > 0) leftOut.push({ plugin: arm.name, names });
        return copy;
      }),
    })),
    leftOut,
  };
}

/**
 * Leaves out the cases, because they hold what a run is checked for. And git's own folder: it
 * isn't part of the plugin, its history can hold the cases, and it changes when you only ask git
 * for the status. Links to them are left out too. Returns what was left out.
 */
function copyPlugin(
  name: string,
  directory: string,
  copy: string,
  casesDirectory: string,
): string[] {
  const unwanted = [join(directory, ".git"), casesDirectory]
    .filter((path) => existsSync(path))
    .map((path) => realpathSync(path));
  const leftOut: string[] = [];
  const filter = (path: string) => {
    // A plugin that is itself the folder of the cases is copied all the same.
    if (path === directory || !unwanted.includes(realpathSync(path))) return true;
    leftOut.push(relative(directory, path));
    return false;
  };
  try {
    copyFolder(directory, copy, filter);
  } catch (error) {
    const { code, path, message } = error as NodeJS.ErrnoException;
    const ends = new Map([
      ["ELOOP", "in a circle"],
      ["ENOENT", "nowhere"],
    ]);
    const end = ends.get(code ?? "");
    throw new Error(`can't copy ${name}: ${end ? `the link ${path} leads ${end}` : message}`);
  }
  return leftOut.sort();
}

/** Follows links, because what they lead to can change too. */
function copyFolder(source: string, copy: string, filter?: (path: string) => boolean): void {
  cpSync(source, copy, { recursive: true, dereference: true, filter });
}
