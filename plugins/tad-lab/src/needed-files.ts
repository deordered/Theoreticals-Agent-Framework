/** Finds the files that a case's checks need, so a missing one never looks like a failed check. */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { LabCase } from "./case.ts";
import { projectDirectory } from "./project.ts";

/** `isRunBySh` says whether sh reads the file, as in `sh file` or `. file`. */
export type NeededFile = { path: string; isRunBySh: boolean };

/** A file in one of the folders that a check knows by name, and what comes before it. */
const REFERENCE =
  /((?:^|[\s;&|(])(?:sh|\.)\s+)?"?\$\{?(CASE|PROJECT)_DIRECTORY\}?\/([\w./-]*[\w-])/gm;

/** Every file that the commands name, and that those files name in turn. */
export function listNeededFiles(labCase: LabCase): NeededFile[] {
  const folders = new Map([
    ["CASE", labCase.directory],
    ["PROJECT", projectDirectory(labCase)],
  ]);
  const needed = new Map<string, NeededFile>();
  // create.sh runs it, and no check names it.
  const prepare = join(labCase.directory, "prepare.sh");
  if (existsSync(prepare)) needed.set(prepare, { path: prepare, isRunBySh: true });
  const addFrom = (text: string) => {
    for (const [, sh, folder = "", name = ""] of text.matchAll(REFERENCE)) {
      const path = join(folders.get(folder) ?? "", name);
      if (needed.has(path)) continue;
      needed.set(path, { path, isRunBySh: sh !== undefined });
      if (existsSync(path)) addFrom(readFileSync(path, "utf8"));
    }
  };
  for (const entry of labCase.checks) {
    for (const check of "anyOf" in entry ? entry.anyOf : [entry]) {
      if (check.kind === "command") addFrom(check.run);
    }
  }
  return [...needed.values()];
}
