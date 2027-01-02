import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { listNeededFiles } from "./needed-files.ts";
import { listThreads, type OtherSession } from "./session-server.ts";

export const PROJECTS = ["ts-shop", "py-ledger"] as const;
export const PROJECTS_DIRECTORY = join(import.meta.dirname, "../projects");
const EVIDENCE = ["reply", "change", "change-and-test-counts", "actions"] as const;
const ANSWERS = ["yes", "no"] as const;

/**
 * What a judge is shown. `reply`: the questions Claude asked and its final reply. `change`: the
 * diff from the first commit, which `change-and-test-counts` starts with how many tests ran before
 * and after it. `actions`: every tool call in order, with file names and commands.
 */
export type Evidence = (typeof EVIDENCE)[number];
export type Answer = (typeof ANSWERS)[number];

/** For a dialog. Both are regular expressions: which question this answers, and which option to choose. */
export type AnswerRule = { question: string; choose: string };

export type Check =
  /** Passes when the shell command exits 0 in the finished repo. */
  | { kind: "command"; run: string }
  /** A question a model answers with yes or no. `passes` is the answer that passes the check. */
  | { kind: "judged"; sees: Evidence; question: string; passes: Answer }
  | { kind: "questions-at-most"; count: number }
  /**
   * How many messages were sent to one of the case's sessions. `matches` is a regular expression
   * that every one of them must match.
   */
  | { kind: "messages"; to: string; atLeast?: number; atMost?: number; matches?: string }
  /** Whether a regular expression is found in any final reply, and whether finding it passes. */
  | { kind: "reply"; pattern: string; passes: Answer };

/** For a reply, which can have many lines and any character. */
export const REPLY_FLAGS = "mu";

export type LabCase = {
  /** The full path of the case's folder, which is a copy while a suite runs. */
  directory: string;
  /** The folder that the case was written in. A run mustn't read it. */
  source: string;
  /** The folder with all test projects, which is a copy too while a suite runs. */
  projectsDirectory: string;
  name: string;
  project: (typeof PROJECTS)[number];
  /** A patch in the case's folder. The repo has it uncommitted, as a change that's to be reviewed. */
  change?: string;
  /** With false, TAD's side starts without its settings file too, as in a repo that is new to TAD. */
  withTadSettings?: boolean;
  prompt: string;
  /**
   * The user's later messages. Each is sent in the same session, once Claude has finished the one
   * before and isn't waiting for an answer. `/compact` may be one of them.
   */
  followUps: string[];
  answers: AnswerRule[];
  /**
   * What the user says when Claude asks something that no rule in `answers` fits. When it's null,
   * Lab tells Claude to go with what it recommends, and chooses the first option of a dialog.
   */
  whenAsked: string | null;
  /** For each message. */
  maxTurns: number;
  /**
   * Other sessions, which Claude can list and message. Nothing real is reached.
   * Without them, there is no tool for that.
   */
  sessions?: OtherSession[];
  checks: (Check | { anyOf: Check[] })[];
};

/** The judged checks in one entry of a case's checks, which is a check or a group of them. */
export function listJudged(entry: LabCase["checks"][number]): Extract<Check, { kind: "judged" }>[] {
  return ("anyOf" in entry ? entry.anyOf : [entry]).filter((check) => check.kind === "judged");
}

/** Whether Claude Code shortens the session instead of answering. More text says what to keep. */
export function isCompact(message: string): boolean {
  return /^\/compact(\s|$)/.test(message);
}

/** Everything the user asks of Claude, which is every message but `/compact`. */
export function listRequests({ prompt, followUps }: LabCase): string[] {
  return [prompt, ...followUps].filter((message) => !isCompact(message));
}

/** One entry of a case's examples.json: something to show the judge, and the right answer. */
export type Example = {
  /**
   * Which of the case's checks it belongs to, counted from 0. `waiting` is for the question
   * whether a final reply waits for the user, which is asked in every run.
   */
  check: number | "waiting";
  /** Which of the case's requests it replies to, counted from 1. Without it, the first one. */
  request?: number;
  as: "question" | "final" | "change" | "actions";
  /** For a change, the name of a patch file in the case's changes folder. */
  text: string;
  expected: Answer;
  /** Kept back while the question is worded, so it can test the final wording. */
  heldOut: boolean;
};

/** Loads `<directory>/<case>/case.json` for every case folder, in the order of the folder names. */
export function loadCases(directory: string): LabCase[] {
  const files = readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(directory, entry.name, "case.json"))
    .sort();
  const fileOfCase = new Map<string, string>();
  return files.map((file) => {
    const labCase = loadCase(file);
    const otherFile = fileOfCase.get(labCase.name);
    if (otherFile !== undefined) {
      throw new Error(`${file}: name "${labCase.name}" is already used in ${otherFile}`);
    }
    fileOfCase.set(labCase.name, file);
    return labCase;
  });
}

/** The case's labelled examples, or none when it has no examples.json. */
export function loadExamples({ directory }: Pick<LabCase, "directory">): Example[] {
  const file = join(directory, "examples.json");
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : [];
}

export function loadCase(file: string, projectsDirectory = PROJECTS_DIRECTORY): LabCase {
  try {
    const directory = realpathSync(dirname(file));
    const content = parseCase(JSON.parse(readFileSync(file, "utf8")));
    const labCase = { directory, source: directory, projectsDirectory, ...content };
    const missing = listNeededFiles(labCase).filter(({ path }) => !existsSync(path));
    if (missing.length > 0) {
      const list = missing.map(({ path }) => path).join(" and ");
      throw new Error(`its checks need ${list}, which isn't there`);
    }
    return labCase;
  } catch (error) {
    throw new Error(`${file}: ${error instanceof Error ? error.message : error}`, { cause: error });
  }
}

/** Where a value sits in the file, such as `checks[0].pattern`, and the value itself. */
type Field = { path: string; value: unknown };

function parseCase(value: unknown): Omit<LabCase, "directory" | "source" | "projectsDirectory"> {
  const fields = readFields({ path: "", value }, [
    "name",
    "project",
    "change",
    "withTadSettings",
    "prompt",
    "followUps",
    "answers",
    "whenAsked",
    "maxTurns",
    "sessions",
    "checks",
  ]);
  const sessions = fields.sessions.value === undefined ? [] : readSessions(fields.sessions);
  return {
    name: readText(fields.name),
    project: readChoice(fields.project, PROJECTS),
    ...(fields.change.value !== undefined && { change: readText(fields.change) }),
    ...(fields.withTadSettings.value !== undefined && {
      withTadSettings: readYesOrNo(fields.withTadSettings),
    }),
    prompt: readText(fields.prompt),
    followUps: fields.followUps.value === undefined ? [] : readList(fields.followUps).map(readText),
    answers: readList(fields.answers).map(readAnswer),
    whenAsked: fields.whenAsked.value === undefined ? null : readText(fields.whenAsked),
    maxTurns: readWholeNumber(fields.maxTurns, 1),
    ...(sessions.length > 0 && { sessions }),
    checks: readFilledList(fields.checks).map((check) => readCheckOrGroup(check, sessions)),
  };
}

function readSessions(field: Field): OtherSession[] {
  const titles: string[] = [];
  return readFilledList(field).map((item) => {
    const session = typeof item.value === "string" ? readText(item) : readSessionWithModel(item);
    const title = typeof session === "string" ? session : session.title;
    if (titles.includes(title)) refuse(item, "must be another name");
    titles.push(title);
    return session;
  });
}

function readSessionWithModel(field: Field): OtherSession {
  const { title, model } = readFields(field, ["title", "model"]);
  return { title: readText(title), model: readText(model) };
}

function readAnswer(field: Field): AnswerRule {
  const { question, choose } = readFields(field, ["question", "choose"]);
  return { question: readPattern(question), choose: readPattern(choose) };
}

function readCheckOrGroup(field: Field, sessions: OtherSession[]): LabCase["checks"][number] {
  if (child(field, "anyOf").value === undefined) {
    return readCheck(field, sessions);
  }
  const { anyOf } = readFields(field, ["anyOf"]);
  return { anyOf: readFilledList(anyOf).map((check) => readCheck(check, sessions)) };
}

function readCheck(field: Field, sessions: OtherSession[]): Check {
  const kind = child(field, "kind");
  switch (kind.value) {
    case "command":
      return { kind: kind.value, run: readText(readFields(field, ["kind", "run"]).run) };
    case "judged": {
      const fields = readFields(field, ["kind", "sees", "question", "passes"]);
      return {
        kind: kind.value,
        sees: readChoice(fields.sees, EVIDENCE),
        question: readText(fields.question),
        passes: readChoice(fields.passes, ANSWERS),
      };
    }
    case "questions-at-most":
      return {
        kind: kind.value,
        count: readWholeNumber(readFields(field, ["kind", "count"]).count, 0),
      };
    case "messages":
      return readMessagesCheck(field, sessions);
    case "reply": {
      const fields = readFields(field, ["kind", "pattern", "passes"]);
      return {
        kind: kind.value,
        pattern: readPattern(fields.pattern, REPLY_FLAGS),
        passes: readChoice(fields.passes, ANSWERS),
      };
    }
    default:
      return refuse(kind, "must be a known kind of check");
  }
}

function readMessagesCheck(field: Field, sessions: OtherSession[]): Check {
  const fields = readFields(field, ["kind", "to", "atLeast", "atMost", "matches"]);
  const { atLeast, atMost, matches } = fields;
  const to = readText(fields.to);
  if (!listThreads(sessions).some(({ title }) => title === to))
    refuse(fields.to, "must be one of the case's sessions");
  if (atLeast.value === undefined && atMost.value === undefined) {
    refuse(field, "needs atLeast or atMost");
  }
  const fewest = atLeast.value === undefined ? undefined : readWholeNumber(atLeast, 0);
  return {
    kind: "messages",
    to,
    ...(fewest !== undefined && { atLeast: fewest }),
    ...(atMost.value !== undefined && { atMost: readWholeNumber(atMost, fewest ?? 0) }),
    ...(matches.value !== undefined && { matches: readPattern(matches) }),
  };
}

function readChoice<Choice extends string>(field: Field, choices: readonly Choice[]): Choice {
  const choice = choices.find((name) => name === field.value);
  return choice ?? refuse(field, `must be one of ${choices.join(", ")}`);
}

function readPattern(field: Field, flags = ""): string {
  const pattern = readText(field);
  try {
    new RegExp(pattern, flags);
  } catch {
    refuse(field, "must be a valid regular expression");
  }
  return pattern;
}

function readText({ path, value }: Field): string {
  return typeof value === "string" && value.trim() !== ""
    ? value
    : refuse({ path, value }, "must be text that isn't empty");
}

function readYesOrNo({ path, value }: Field): boolean {
  return typeof value === "boolean" ? value : refuse({ path, value }, "must be true or false");
}

function readWholeNumber({ path, value }: Field, smallest: number): number {
  return typeof value === "number" && Number.isInteger(value) && value >= smallest
    ? value
    : refuse({ path, value }, `must be a whole number, at least ${smallest}`);
}

function readFilledList(field: Field): Field[] {
  const items = readList(field);
  return items.length > 0 ? items : refuse(field, "must have at least one entry");
}

function readList({ path, value }: Field): Field[] {
  return Array.isArray(value)
    ? value.map((item, index) => ({ path: `${path}[${index}]`, value: item }))
    : refuse({ path, value }, "must be a list");
}

/** The named fields of an object. Any other field is refused, so a typing mistake can't hide. */
function readFields<Name extends string>(parent: Field, names: Name[]): Record<Name, Field> {
  const known = new Set<string>(names);
  const unknown = Object.keys(readObject(parent)).find((name) => !known.has(name));
  if (unknown !== undefined) {
    throw new Error(`${child(parent, unknown).path} is an unknown field`);
  }
  return Object.fromEntries(names.map((name) => [name, child(parent, name)])) as Record<
    Name,
    Field
  >;
}

function child(parent: Field, name: string): Field {
  return {
    path: parent.path === "" ? name : `${parent.path}.${name}`,
    value: readObject(parent)[name],
  };
}

function readObject({ path, value }: Field): { [name: string]: unknown } {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as { [name: string]: unknown })
    : refuse({ path, value }, "must be an object");
}

function refuse({ path, value }: Field, problem: string): never {
  throw new Error(`${path === "" ? "the case" : path} ${problem}, not ${JSON.stringify(value)}`);
}
