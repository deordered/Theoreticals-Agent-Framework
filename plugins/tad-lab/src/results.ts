/** What `tad-lab run` found, and the verdict it supports. */
import { PLAIN } from "./plugin.ts";
import type { RunRecord } from "./run-case.ts";
import { nameCheck } from "./score.ts";
import { describeSlowness } from "./speed.ts";
import { type CaseScore, decideVerdict, type Verdict } from "./verdict.ts";

/** One planned run. `run` counts from 1 within a case and arm. */
export type Slot = { caseName: string; arm: string; run: number };

export type ResultRecord = RunRecord &
  Slot & {
    /** Whether the run was made again. It stays in the file, but counts for nothing. */
    isReplaced: boolean;
    /** Of the plugins, the case and the Lab code that the run was made with. */
    pluginFingerprint: string | undefined;
    caseFingerprint: string | undefined;
    labFingerprint: string;
  };

export type Results = {
  model: string;
  judgeModel: string;
  /** Whether Codex did the cases. Missing when it was Claude Code. */
  isCodex?: true;
  /** Of Codex, if that did the cases. */
  claudeCodeVersion: string;
  /** Of Lab's own code. */
  labFingerprint: string;
  /** Runs per case and arm. */
  runs: number;
  /** Every arm, with a fingerprint of its plugins. */
  arms: Record<string, string>;
  /** The version of each plugin that has one. The oldest files lack this. */
  pluginVersions?: Record<string, string>;
  /** What was typed in front of each case's first message, in the arm of the plugin it names. */
  firstCommand?: string;
  /** The plugin's agent that did every case by itself, such as "my-plugin:reviewer". */
  agent?: string;
  /** The tools that no run was offered, in any arm. Missing when nothing was left out. */
  without?: string[];
  /** Every case, with a fingerprint of its files. */
  cases: Record<string, string>;
  /** Whether some of the planned runs are missing. */
  partial: boolean;
  records: ResultRecord[];
};

const FEWEST_RUNS = 5;
/** Cases whose names start like this ask for something the skills have nothing to do with. */
const UNRELATED = "unrelated-";

/** The planned runs that have no record, or only replaced ones. */
export function listMissing(results: Results): Slot[] {
  const made = new Set(currentRecords(results).map(describeRun));
  return listSlots(results).filter((slot) => !made.has(describeRun(slot)));
}

/** Marks the records to replace, which leaves their runs missing. */
export function replaceRecords(
  results: Results,
  isReplaced: (record: ResultRecord) => boolean,
): Results {
  const records = results.records.map((record) =>
    isReplaced(record) ? { ...record, isReplaced: true } : record,
  );
  return { ...results, partial: true, records };
}

export function currentRecords({ records }: Results): ResultRecord[] {
  return records.filter(({ isReplaced }) => !isReplaced);
}

/** Names a run the way messages do. */
export function describeRun({ caseName, arm, run }: Slot): string {
  return `${caseName} (${arm}, run ${run})`;
}

/** What Lab says of one arm, compared with plain Claude. */
export type Decision = {
  arm: string;
  verdict: Verdict;
  /** Why it's too slow, empty when it's fast enough, or null when some runs have no times. */
  slowness: string[] | null;
};

/** Compares every arm with plain Claude. Refuses results that could give a wrong verdict. */
export function decideResults(results: Results): Decision[] {
  assertComplete(results);
  const records = currentRecords(results);
  const others = Object.keys(results.arms).filter((arm) => arm !== PLAIN);
  const plainRecords = records.filter(({ arm }) => arm === PLAIN);
  const plain = scoreCases(plainRecords);
  return others.map((name) => {
    const own = records.filter(({ arm }) => arm === name);
    const firedOnUnrelated = own.some(
      ({ caseName, skillsUsed }) => caseName.startsWith(UNRELATED) && skillsUsed.length > 0,
    );
    return {
      arm: name,
      verdict: decideVerdict(plain, scoreCases(own), firedOnUnrelated),
      slowness: compareSpeed(plainRecords, own),
    };
  });
}

function assertComplete(results: Results): void {
  const missing = listMissing(results).map(describeRun);
  if (missing.length > 0) {
    throw new Error(`these results are partial. Add these with --continue:\n${missing.join("\n")}`);
  }
  const records = currentRecords(results);
  const notValid = records.filter(({ outcome }) => outcome === "not-valid");
  if (notValid.length > 0) {
    const list = notValid.map((record) => `${describeRun(record)}: ${record.error}`);
    throw new Error(`these runs have no score. Repeat them with --continue:\n${list.join("\n")}`);
  }
  const mixed = records.filter((record) => !fits(record, results)).map(describeRun);
  if (mixed.length > 0) {
    const what =
      "another version of Claude Code or Codex, plugin, case or version of Lab than the file names";
    throw new Error(`these runs were made with ${what}:\n${mixed.join("\n")}`);
  }
  const arms = Object.keys(results.arms);
  if (!arms.includes(PLAIN) || arms.length < 2) {
    throw new Error("a verdict needs runs of plain Claude and of another arm");
  }
  if (!(results.runs >= FEWEST_RUNS)) {
    throw new Error(`a verdict needs at least ${FEWEST_RUNS} runs per case, not ${results.runs}`);
  }
  if (records.length !== listSlots(results).length) {
    throw new Error("these results have more runs than were planned");
  }
}

/** Whether a run was made with what the file names, so all its runs can be compared. */
function fits(record: ResultRecord, results: Results): boolean {
  const { claudeCodeVersion, labFingerprint, arms, cases } = results;
  return (
    record.claudeCodeVersion === claudeCodeVersion &&
    record.labFingerprint === labFingerprint &&
    record.pluginFingerprint === arms[record.arm] &&
    record.caseFingerprint === cases[record.caseName]
  );
}

/** Every planned run, with the arms next to each other so they meet the same conditions. */
function listSlots(results: Results): Slot[] {
  return Array.from({ length: results.runs }, (_, index) => index + 1).flatMap((run) =>
    Object.keys(results.cases).flatMap((caseName) =>
      Object.keys(results.arms).map((arm) => ({ caseName, arm, run })),
    ),
  );
}

function scoreCases(records: ResultRecord[]): CaseScore[] {
  const groups = Map.groupBy(records, ({ caseName }) => caseName);
  return [...groups].map(([name, group]) => ({
    name,
    // A run without a score can't get here, and if one did the verdict would refuse NaN.
    score: mean(group.map(({ score }) => score ?? Number.NaN)),
    costUsd: mean(group.map(({ costUsd }) => costUsd)),
    questions: mean(group.map(({ questions }) => questions.length)),
    runs: group.length,
    failures: countFailures(group),
  }));
}

/** Why the other arm is too slow, or null when a run of either has no time. */
function compareSpeed(plain: ResultRecord[], other: ResultRecord[]): string[] | null {
  if ([...plain, ...other].some(({ answerSeconds }) => answerSeconds === undefined)) return null;
  const readSeconds = (records: ResultRecord[], name: string) =>
    records.flatMap(({ caseName, answerSeconds }) =>
      caseName === name ? (answerSeconds ?? []) : [],
    );
  const names = [...new Set(plain.map(({ caseName }) => caseName))];
  return describeSlowness(
    names.map((name) => ({
      name,
      plain: readSeconds(plain, name),
      other: readSeconds(other, name),
    })),
  );
}

function countFailures(records: ResultRecord[]): Map<string, number> {
  const names = records.flatMap(({ failedChecks }) => [...new Set(failedChecks.map(nameCheck))]);
  return new Map([...Map.groupBy(names, (name) => name)].map(([name, all]) => [name, all.length]));
}

function mean(numbers: number[]): number {
  return numbers.reduce((sum, number) => sum + number, 0) / numbers.length;
}
