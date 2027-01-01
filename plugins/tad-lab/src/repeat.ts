/** Starts a file of results, or picks one up again for the runs that are to be made. */
import type { LabCase } from "./case.ts";
import { fingerprint, fingerprintCase, LAB_FINGERPRINT } from "./fingerprint.ts";
import { JUDGE_MODEL } from "./judge.ts";
import { currentRecords, type Results, replaceRecords } from "./results.ts";
import type { Arm } from "./run-case.ts";

export type Suite = {
  cases: LabCase[];
  arms: Arm[];
  /** Runs per case and arm. */
  runs: number;
  model: string;
  isCodex?: boolean;
  /** Of Codex, if that does the cases. */
  claudeCodeVersion: string;
  /** The tools that no run is offered. */
  without: string[];
};

export function startResults(suite: Suite): Results {
  const { cases, arms, runs, model, isCodex, claudeCodeVersion, without } = suite;
  const firstCommand = arms.find((arm) => arm.firstCommand !== undefined)?.firstCommand;
  const agent = arms.find((arm) => arm.agent !== undefined)?.agent?.name;
  return {
    model,
    judgeModel: JUDGE_MODEL,
    ...(isCodex && { isCodex }),
    claudeCodeVersion,
    labFingerprint: LAB_FINGERPRINT,
    runs,
    arms: Object.fromEntries(
      arms.map(({ name, pluginDirectories }) => [name, fingerprint(pluginDirectories)]),
    ),
    pluginVersions: Object.fromEntries(
      arms.flatMap(({ name, version }) => (version === undefined ? [] : [[name, version]])),
    ),
    ...(firstCommand !== undefined && { firstCommand }),
    ...(agent !== undefined && { agent }),
    ...(without.length > 0 && { without }),
    cases: Object.fromEntries(cases.map((labCase) => [labCase.name, fingerprintCase(labCase)])),
    partial: true,
    records: [],
  };
}

/**
 * Marks the runs to make again: those without a score, or every run of the case `again`. What
 * stays must have been measured the same way as what is added, so any difference is refused. A
 * plugin without a score so far may have changed, because it may have needed a repair to load.
 */
export function repeatRuns(results: Results, suite: Suite, again: string | undefined): Results {
  const now = startResults(suite);
  assertSame("model", results.model, now.model);
  assertSame("judge", results.judgeModel, now.judgeModel);
  const advice = `. ${adviseOnVersion(results)}`;
  assertSame(
    `${nameAgent(results)} version`,
    results.claudeCodeVersion,
    now.claudeCodeVersion,
    advice,
  );
  assertSame("version of Lab", results.labFingerprint, now.labFingerprint);
  const scored = new Set(
    currentRecords(results)
      .filter(({ outcome }) => outcome !== "not-valid")
      .map(({ arm }) => arm),
  );
  const changed = [
    ...Object.entries(now.arms)
      .filter(([name]) => scored.has(name))
      .filter(([name, print]) => print !== lookUp(results.arms, name)),
    ...Object.entries(now.cases)
      .filter(([name]) => name !== again)
      .filter(([name, print]) => print !== lookUp(results.cases, name)),
  ].map(([name]) => name);
  if (changed.length > 0) {
    throw new Error(`${changed.join(" and ")} changed after the runs in this file were made`);
  }
  const repeated = replaceRecords(results, ({ caseName, outcome }) =>
    again === undefined ? outcome === "not-valid" : caseName === again,
  );
  const { arms, pluginVersions = {}, cases } = now;
  return { ...repeated, arms, pluginVersions, cases };
}

function lookUp(prints: object, name: string): unknown {
  return new Map(Object.entries(prints)).get(name);
}

/** What to do once the agent isn't the version any more that a file of results was made with. */
export function adviseOnVersion(results: Results): string {
  const { claudeCodeVersion: version } = results;
  return `--continue only works with ${nameAgent(results)} ${version}. Install that version again, or start over with another --out.`;
}

function nameAgent({ isCodex }: Results): string {
  return isCodex ? "Codex" : "Claude Code";
}

function assertSame(what: string, before: string, now: string, advice = ""): void {
  if (before !== now) {
    throw new Error(
      `the runs in this file were made with another ${what}: ${before}, not ${now}${advice}`,
    );
  }
}
