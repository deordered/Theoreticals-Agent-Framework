/** Makes the runs that a file of results still misses, and saves each one as it ends. */
import { mkdirSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { assertReady, assertSocat } from "./assert-ready.ts";
import type { LabCase } from "./case.ts";
import { LIMIT_REACHED } from "./claude.ts";
import { type Codex, describeSignIn } from "./codex.ts";
import { dollars } from "./dollars.ts";
import { workInParallel } from "./parallel.ts";
import { adviseOnVersion } from "./repeat.ts";
import { describeRun, listMissing, type ResultRecord, type Results, type Slot } from "./results.ts";
import { saveResults } from "./results-file.ts";
import { type Arm, type RunRecord, runCase } from "./run-case.ts";

const ONCE_REPAIRED = "Once that's repaired, add --continue.";

export async function runSuite(suite: {
  results: Results;
  cases: LabCase[];
  arms: Arm[];
  claudeCommand: string;
  codex?: Codex | undefined;
  /** No new run starts once the real cost is above this. */
  budgetUsd: number;
  out: string;
}): Promise<Results> {
  const { cases, arms, claudeCommand, codex, budgetUsd, out } = suite;
  if (!codex) assertSocat();
  await assertReady(cases);
  const transcripts = createTranscriptFolder(out);
  const results = { ...suite.results };
  const save = () => {
    results.partial = listMissing(results).length > 0;
    saveResults(out, results);
  };
  save();

  const { model, claudeCodeVersion, labFingerprint, without } = results;
  /** Set once no more runs should start. It says why, and how to go on. */
  let stop = "";
  let hasFailedToSave = false;
  let spentUsd = 0;
  await workInParallel(
    listMissing(results),
    () => spentUsd <= budgetUsd && stop === "",
    async (slot) => {
      const labCase = find(cases, slot.caseName);
      const arm = find(arms, slot.arm);
      const transcript = join(transcripts, nameTranscript(slot, results));
      const options = { model, claudeCommand, codex, claudeCodeVersion, without, transcript };
      const run = await runCase(labCase, arm, options);
      stop ||= describeStop(run, results, codex);
      spentUsd += run.costUsd + run.judgeCostUsd;
      const record: ResultRecord = {
        run: slot.run,
        isReplaced: false,
        // Every run works from Lab's own copies, so these are still what it used.
        pluginFingerprint: results.arms[slot.arm],
        caseFingerprint: results.cases[slot.caseName],
        labFingerprint,
        ...run,
      };
      // Saved after each run, so stopping halfway doesn't lose what was paid for.
      results.records = [...results.records, record];
      try {
        save();
      } catch (error) {
        const reason = error instanceof Error ? error.message : error;
        stop = `the results can't be saved: ${reason}. ${ONCE_REPAIRED}`;
        // Once is enough: every run under way would say the same.
        if (!hasFailedToSave) {
          console.log(`No new run starts, because ${stop} Lab waits for the runs under way.`);
        }
        hasFailedToSave = true;
      }
      console.log(`${describeRun(slot)}: ${describeOutcome(run)}`);
    },
    codex ? 1 : undefined,
  );
  // The last try, for whatever couldn't be saved before.
  save();
  if (stop !== "") console.log(`Stopped early, because ${stop}`);
  console.log(`Cost: ${dollars(spentUsd)}\npartial: ${results.partial}`);
  console.log(`Results: ${out}\nTranscripts: ${transcripts}`);
  return results;
}

/** Why later runs would fail as well, or "" when they wouldn't. */
function describeStop(run: RunRecord, results: Results, codex: Codex | undefined): string {
  if (run.isAtLimit) {
    const signIn = codex
      ? ` If it's Codex's, sign in again:\n  ${describeSignIn(codex.command)}`
      : "";
    return `${LIMIT_REACHED} add --continue.${signIn}`;
  }
  if (!run.hasLastingProblem) return "";
  // A plugin that can't load, or an update of Claude Code.
  const advice = [null, results.claudeCodeVersion].includes(run.claudeCodeVersion)
    ? ONCE_REPAIRED
    : adviseOnVersion(results);
  return `other runs would be set up wrong too. ${advice}`;
}

function find<Item extends { name: string }>(items: Item[], wanted: string): Item {
  const item = items.find(({ name }) => name === wanted);
  if (!item) throw new Error(`${wanted} isn't there any more`);
  return item;
}

/** Transcripts can quote anything a run saw, so they stay out of git and away from the results. */
function createTranscriptFolder(out: string): string {
  // The whole name, encoded, so no two files share a folder.
  const folder = resolve("results", encodeURIComponent(relative(".", out)));
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, ".gitignore"), "*\n");
  return folder;
}

/** A run that is made again keeps the transcripts of its earlier tries. */
function nameTranscript(slot: Slot, { records }: Results): string {
  const tries = records.filter((record) => describeRun(record) === describeRun(slot)).length;
  const suffix = tries === 0 ? "" : `.try-${tries + 1}`;
  // Dots, because an arm's name can have hyphens, and two names mustn't become one.
  return `${slot.caseName}.${slot.arm}.${slot.run}${suffix}.jsonl`;
}

function describeOutcome(run: RunRecord): string {
  const { score, costUsd, judgeCostUsd, failedChecks, error } = run;
  const cost = `${dollars(costUsd)} and ${dollars(judgeCostUsd)} for the judge`;
  const summary = `${score === null ? "not valid" : score.toFixed(2)}, ${cost}`;
  return [error === null ? summary : `${summary}: ${error}`, ...failedChecks].join("\n  ");
}
