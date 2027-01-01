import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const SETTINGS_FILE = ".claude/tad.json";

export type Settings = {
  /** Commands that must pass, in order. */
  checks: string[];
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
  if (typeof content !== "object" || content === null || Array.isArray(content)) {
    throw new SettingsError(WHOLE_FILE, 'must be an object, such as {"checks": ["npm test"]}');
  }
  const {
    checks,
    documents = ["**/*.md", "docs/**"],
    allowDefaultBranch = false,
    ...others
  } = content as Record<string, unknown>;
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
  if (!Array.isArray(documents)) {
    throw new SettingsError("documents", 'must be a list of patterns, such as ["docs/**"]');
  }
  if (typeof allowDefaultBranch !== "boolean") {
    throw new SettingsError("allowDefaultBranch", "must be true or false");
  }
  return {
    checks: checks.map((check, index) => readText(`checks[${index}]`, check)),
    documents: documents.map((pattern, index) => readPattern(`documents[${index}]`, pattern)),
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
