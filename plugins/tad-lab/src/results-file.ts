import { createHash } from "node:crypto";
import { once } from "node:events";
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import type { Results } from "./results.ts";

/**
 * Keeps every other Lab from this file for as long as this one runs. Each Lab saves the whole
 * file, so two of them would lose each other's runs. The claim is a socket that only the kernel
 * knows, named after the file. It's gone as soon as its Lab is, however that ended.
 *
 * Returns the file's real path. Saving to a link would put a new file in the link's place, and
 * another Lab could claim that one.
 */
export async function claimResults(file: string): Promise<string> {
  const taken = `another Lab is working on ${file}. Wait for it to end, or name another file`;
  return claim(file, taken);
}

/** The same for any path. `taken` is what to say when another Lab has it. */
export async function claim(file: string, taken: string): Promise<string> {
  const path = realPath(resolve(file));
  const name = createHash("sha256").update(path).digest("hex");
  const socket = createServer().unref().listen(`\0tad-lab-${name}`);
  await once(socket, "listening").catch((error: NodeJS.ErrnoException) => {
    throw error.code === "EADDRINUSE" ? new Error(taken) : error;
  });
  return path;
}

/** One name for a file that may not be there yet, whichever links lead to it. */
function realPath(path: string): string {
  try {
    return realpathSync(path);
  } catch (error) {
    // Links that lead in a circle have no real path.
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    const folder = realPath(dirname(path));
    return lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()
      ? realPath(resolve(folder, readlinkSync(path)))
      : join(folder, basename(path));
  }
}

export function loadResults(file: string): Results {
  const text = readFileSync(file, "utf8");
  try {
    const results: Results = JSON.parse(text);
    const { labFingerprint, arms, cases, records } = results;
    const isComplete = typeof labFingerprint === "string" && Array.isArray(records);
    if (isComplete && Object.keys(arms).length > 0 && Object.keys(cases).length > 0) {
      return results;
    }
  } catch {
    // It's refused below.
  }
  throw new Error(`${file} isn't a file of Lab results`);
}

/** Replaces the file in one step, so stopping halfway never loses the runs that were paid for. */
export function saveResults(file: string, results: Results): void {
  // The file may be shared, and messages can name folders of yours. In a container home can be "/",
  // and a relative path such as "." is in every text.
  const text = [
    [realPath(homedir()), "~"],
    [homedir(), "~"],
    [realPath(tmpdir()), "/tmp"],
    [tmpdir(), "/tmp"],
  ]
    .filter(([folder = ""]) => isAbsolute(folder) && folder !== "/")
    .reduce(
      (json, [folder = "", name = ""]) => json.replaceAll(folder, name),
      JSON.stringify(results, null, 2),
    );
  mkdirSync(dirname(file), { recursive: true });
  const unfinished = `${file}.unfinished`;
  writeFileSync(unfinished, `${text}\n`);
  renameSync(unfinished, file);
}
