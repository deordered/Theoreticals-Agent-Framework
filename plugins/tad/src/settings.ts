import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const SETTINGS_FILE = ".claude/tad.json";

export type Check = {
  /** The command. */
  run: string;
  /** Patterns for all that it reads, each with a file. While those stay as it passed them, it's skipped. */
  files?: string[];
  /** How long it may take before it's stopped. */
  minutes?: number;
};

export type Settings = {
  /** What must pass, in order. */
  checks: Check[];
  /** Patterns for files that need no checks. */
  documents: string[];
  /** Whether Claude may commit on the default branch. */
  allowDefaultBranch: boolean;
};

/** A mistake in the settings file, with the field it's in. */
export class SettingsError extends Error {
  field: string;

  constructor(field: string, problem: string) {
    super(`${SETTINGS_FILE}: ${field} ${problem}`);
    this.name = "SettingsError";
    this.field = field;
  }
}

const WHOLE_FILE = "(the whole file)";

/** Also true when it's a link that leads nowhere. */
export function hasSettings(root: string): boolean {
  return lstatSync(join(root, SETTINGS_FILE), { throwIfNoEntry: false }) !== undefined;
}

/** Reads the settings of the repo in `root`, or gives null when it has none. */
export function loadSettings(root: string): Settings | null {
  if (!hasSettings(root)) return null;
  const content = readJson(join(root, SETTINGS_FILE));
  if (!isObject(content)) {
    throw new SettingsError(WHOLE_FILE, 'must be an object, such as {"checks": ["npm test"]}');
  }
  const {
    checks,
    documents = ["**/*.md", "docs/**"],
    allowDefaultBranch = false,
    ...others
  } = content;
  const [unknown] = Object.keys(others);
  if (unknown !== undefined) {
    throw new SettingsError(
      unknown,
      "isn't a setting. They are checks, documents and allowDefaultBranch",
    );
  }
  if (!Array.isArray(checks) || checks.length === 0) {
    throw new SettingsError("checks", 'must be a list of commands, such as ["npm test"]');
  }
  if (typeof allowDefaultBranch !== "boolean") {
    throw new SettingsError("allowDefaultBranch", "must be true or false");
  }
  return {
    checks: checks.map((check, index) => readCheck(`checks[${index}]`, check)),
    documents: readPatterns("documents", documents),
    allowDefaultBranch,
  };
}

function readJson(file: string): unknown {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (error) {
    const reason = error instanceof Error ? error.message : error;
    throw new SettingsError(WHOLE_FILE, `can't be read: ${reason}`);
  }
  try {
    return JSON.parse(text);
  } catch {
    // Node's own message shows part of the file, which can be a link to one with secrets.
    throw new SettingsError(WHOLE_FILE, "isn't valid JSON");
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A check is a command, or an object with the command and what else it needs. */
function readCheck(field: string, value: unknown): Check {
  if (typeof value === "string") return { run: readText(field, value) };
  if (!isObject(value)) {
    throw new SettingsError(field, 'must be a command, or an object such as {"run": "npm test"}');
  }
  const { run, files, minutes, ...others } = value;
  const [unknown] = Object.keys(others);
  if (unknown !== undefined) {
    throw new SettingsError(
      `${field}.${unknown}`,
      "isn't a field of a check. They are run, files and minutes",
    );
  }
  return {
    run: readText(`${field}.run`, run),
    ...(files !== undefined && { files: readFiles(`${field}.files`, files) }),
    ...(minutes !== undefined && { minutes: readMinutes(`${field}.minutes`, minutes) }),
  };
}

/** An empty list would match no file, so the check could never be skipped. */
function readFiles(field: string, value: unknown): string[] {
  const patterns = readPatterns(field, value);
  if (patterns.length === 0) throw new SettingsError(field, "must name at least one pattern");
  return patterns;
}

function readMinutes(field: string, value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    throw new SettingsError(field, "must be a number above 0");
  }
  return value;
}

function readPatterns(field: string, value: unknown): string[] {
  if (!Array.isArray(value)) {
    throw new SettingsError(field, 'must be a list of patterns, such as ["docs/**"]');
  }
  return value.map((pattern, index) => readPattern(`${field}[${index}]`, pattern));
}

function readText(field: string, value: unknown): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new SettingsError(field, "must be text, and not empty");
  }
  return value;
}

function readPattern(field: string, value: unknown): string {
  const pattern = readText(field, value);
  if (pattern.startsWith("/")) {
    throw new SettingsError(field, "starts at the top of the repo already. Leave out the first /");
  }
  if (pattern.split("/").includes("..")) {
    throw new SettingsError(field, "can't use .., because it's for files in this repo");
  }
  return pattern;
}
