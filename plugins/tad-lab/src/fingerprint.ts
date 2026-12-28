import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { type LabCase, PROJECTS } from "./case.ts";

/** Of Lab's own code, taken as it starts, which is when Node reads that code too. */
export const LAB_FINGERPRINT = fingerprint([
  import.meta.dirname,
  join(import.meta.dirname, "../bin"),
]);

/**
 * Covers the case's whole folder, because its scripts can read any file in there, and leaves out
 * the projects of other cases.
 */
export function fingerprintCase({ directory, projectsDirectory, project }: LabCase): string {
  const others = PROJECTS.filter((name) => name !== project).map((name) =>
    join(projectsDirectory, name),
  );
  return fingerprint([directory, projectsDirectory], others);
}

/**
 * A short text that changes with any file in the folders, and with whether it's executable, apart
 * from the full paths in `skip`, which sit at the top of a folder.
 */
export function fingerprint(folders: string[], skip: string[] = []): string {
  const hash = createHash("sha256");
  for (const folder of folders) {
    const files = readdirSync(folder)
      .map((name) => join(folder, name))
      .filter((path) => !skip.includes(path))
      .flatMap(listFiles)
      .sort();
    for (const file of files) {
      // The owner's bit alone, as git records it. The others depend on the umask of whoever cloned it.
      const executable = (statSync(file).mode & 0o100) !== 0;
      const content = readFileSync(file, "base64");
      hash.update(JSON.stringify([relative(folder, file), executable, content]));
    }
  }
  return hash.digest("hex").slice(0, 16);
}

function listFiles(path: string): string[] {
  return statSync(path).isDirectory()
    ? readdirSync(path).flatMap((name) => listFiles(join(path, name)))
    : [path];
}
