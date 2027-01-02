import { createHash } from "node:crypto";
import {
  closeSync,
  existsSync,
  lstatSync,
  openSync,
  readlinkSync,
  readSync,
  type Stats,
} from "node:fs";
import { join } from "node:path";
import { runGit, tryGit } from "./git.ts";

/**
 * File names go from git to the disk byte for byte, because not every name is valid text. Only
 * names for people to read are decoded.
 */
const BYTES = "latin1";
const NOWHERE = "/dev/null";
/** What `git status` says about a file that was never added. */
const UNTRACKED = "??";
const CHUNK = Buffer.allocUnsafe(1 << 18);

/** Each file by its name, with a text that changes when the file does. */
export type FileVersions = Map<string, string>;

/**
 * A text that changes with any tracked or untracked file: its name, what's in it and whether it can
 * be executed. Staging and committing don't change it, and neither do files that git ignores.
 */
export function readCodeVersion(root: string): string {
  return combine(readFileVersions(root));
}

export function combine(versions: FileVersions): string {
  return createHash("sha256")
    .update(JSON.stringify([...versions]))
    .digest("hex");
}

/** With patterns, only the files that match one of them. */
export function readFileVersions(root: string, only: string[] = []): FileVersions {
  const options = ["-z", "-t", "--cached", "--others", "--exclude-standard"];
  const list = ["ls-files", ...options, "--", ...toPathspecs(only, "glob")];
  const entries = splitNames(runGit(root, list, { encoding: BYTES }));
  const files = new Map(
    entries.map((entry) => [entry.slice("H ".length), entry.startsWith("?")] as const),
  );
  const versions: FileVersions = new Map();
  for (const [name, isUntracked] of [...files].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const path = pathOf(root, name);
    const stats = lstatSync(path, { throwIfNoEntry: false });
    if (stats && !isLeftOut(name, path, stats, isUntracked)) {
      const version = readVersion(path, stats);
      if (version !== null) versions.set(decode(name), version);
    }
  }
  return versions;
}

/** A file that differs from the last commit. A renamed one has a change for both its names. */
export type Change = {
  name: string;
  /** Whether git is about to commit it. */
  isStaged: boolean;
  /** Whether git is about to commit another version than the one in the folder. */
  isStale: boolean;
};

/** Files that fit one of the patterns in `except` are left out. */
export function listChanges(root: string, except: string[] = []): Change[] {
  const patterns = toPathspecs(except, "exclude,glob");
  const options = ["-z", "--no-renames", "--ignore-submodules=dirty", "--untracked-files=all"];
  const status = ["status", "--porcelain", ...options, "--", ".", ...patterns];
  const lines = splitNames(runGit(root, status, { encoding: BYTES, usesCommitIndex: true }));
  const files = lines
    .map((line) => ({ status: line.slice(0, 2), name: line.slice("XY ".length) }))
    .filter(({ status, name }) => {
      const path = pathOf(root, name);
      const stats = lstatSync(path, { throwIfNoEntry: false });
      return !(stats && isLeftOut(name, path, stats, status === UNTRACKED));
    });
  const untracked = new Set(
    files.filter((file) => file.status === UNTRACKED).map(({ name }) => name),
  );
  return files.map(({ status, name }) => {
    const isStaged = !/^[ ?]/.test(status);
    const isStale = isStaged && (!status.endsWith(" ") || untracked.has(name));
    return { name: decode(name), isStaged, isStale };
  });
}

/** How git reads the patterns of the settings. */
function toPathspecs(patterns: string[], magic: string): string[] {
  return patterns.map((pattern) => `:(${magic})${pattern}`);
}

function splitNames(output: string): string[] {
  return output.split("\0").filter((name) => name !== "");
}

function pathOf(root: string, name: string): Buffer {
  return Buffer.concat([Buffer.from(`${root}/`), Buffer.from(name, BYTES)]);
}

function decode(name: string): string {
  return Buffer.from(name, BYTES).toString("utf8");
}

/**
 * Whether a file says nothing about the code. That's a worktree of this repo or another one inside
 * it, and what Claude Code's sandbox leaves behind: it covers files it protects with a device, and
 * can leave a new empty file in their place, a dotfile in the top folder or anything in `.claude`.
 * They come and go, and git can't store a device.
 */
function isLeftOut(name: string, path: Buffer, stats: Stats, isUntracked: boolean): boolean {
  if (stats.isDirectory()) return isUntracked && !lstatSync(join(`${path}`, ".git")).isDirectory();
  if (!stats.isFile() && !stats.isSymbolicLink()) return true;
  if (!isUntracked || !/^\.(claude\/)?[^/]+$/.test(name)) return false;
  return stats.isFile() ? stats.size === 0 : readlinkSync(path) === NOWHERE;
}

/** Whether a version is that of a link. */
export function isLink(version: string): boolean {
  return version.startsWith("link ");
}

/** Whether it's that of a submodule. */
export function isRepo(version: string): boolean {
  return version.startsWith("repo ");
}

/** Null for a folder that isn't a repo: a tracked file made way for it. */
function readVersion(path: Buffer, stats: Stats): string | null {
  if (stats.isSymbolicLink()) return `link ${readlinkSync(path, BYTES)}`;
  if (stats.isDirectory()) {
    const folder = path.toString();
    if (!existsSync(join(folder, ".git"))) return null;
    const { output } = tryGit(folder, ["rev-parse", "--quiet", "--verify", "HEAD"]);
    return `repo ${output.trim()} ${readCodeVersion(folder)}`;
  }
  // The owner's bit alone, as git records it.
  const kind = (stats.mode & 0o100) === 0 ? "file" : "program";
  return `${kind} ${hashFile(path)}`;
}

/** Reads in parts, so a large file fits too. */
function hashFile(path: Buffer): string {
  const hash = createHash("sha256");
  const file = openSync(path, "r");
  try {
    let length = readSync(file, CHUNK);
    while (length > 0) {
      hash.update(CHUNK.subarray(0, length));
      length = readSync(file, CHUNK);
    }
  } finally {
    closeSync(file);
  }
  return hash.digest("hex");
}
