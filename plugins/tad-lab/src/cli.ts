import { existsSync } from "node:fs";
import { parseArgs } from "node:util";
import { assertReady } from "./assert-ready.ts";
import {
  agrees,
  describeDisagreement,
  estimateFromTrial,
  type JudgedExample,
  judgeExample,
  pickTrial,
  readJudgeExamples,
} from "./calibrate.ts";
import { type LabCase, loadCases } from "./case.ts";
import { findClaude, LIMIT_REACHED, readClaudeVersion } from "./claude.ts";
import { prepareCodex } from "./codex.ts";
import { dollars } from "./dollars.ts";
import { estimateCaseCostUsd, needsApproval } from "./estimate.ts";
import { workInParallel } from "./parallel.ts";
import { PLAIN, readAgent, readPlugin } from "./plugin.ts";
import { repeatRuns, startResults } from "./repeat.ts";
import { currentRecords, decideResults, listMissing, type Results } from "./results.ts";
import { claimResults, loadResults } from "./results-file.ts";
import type { Arm } from "./run-case.ts";
import { TOOLS } from "./run-setup.ts";
import { runSuite } from "./run-suite.ts";
import { copySuite } from "./suite-copy.ts";
import { inTemporaryFolder } from "./temporary-folder.ts";

const DEFAULT_MODEL = "claude-sonnet-5-6";
const DEFAULT_CODEX_MODEL = "gpt-6-luna";
const USAGE = `Usage:
  tad-lab run <cases folder> --out <file> [--plugin <folder>]... [--arms plain,name]
      [--cases name,name] [--runs 5] [--model ${DEFAULT_MODEL}] [--limit 25] [--approved]
      [--first-command "/name:command"] [--without Tool,Tool]
      [--agent name:agent] [--codex]
  tad-lab run <cases folder> --out <file> [--plugin <folder>]... --continue | --again <case>
  tad-lab verdict <file>
  tad-lab calibrate <cases folder> [--limit 25] [--approved]

--plugin names the folder of a plugin to test, and can be given more than once. Each plugin gets an
arm with its own name, next to plain, which is Claude without a plugin. The limit is in US dollars
at list price.
--first-command is typed in front of each case's first message, as a user would. It's a command of
one of the plugins, and only that plugin's arm gets it.
--without leaves tools of Claude Code out, in every arm.
--agent has an agent of the plugin do each case by itself, without Claude in between.
--codex has OpenAI's Codex do the cases, one at a time, on ${DEFAULT_CODEX_MODEL} unless --model names
another. The judge stays Claude. A first command starts with "$" there. It goes without --without.
--continue adds the runs that are missing or have no score to a file of results. --again makes
every run of one case again. Both take the cases, arms, runs, models, first command, agent, Codex and
left-out tools from the file, and need each --plugin again. Only one Lab can work on a file at a time.`;

const EXIT_FAILED = 1;
const EXIT_NEEDS_APPROVAL = 2;

/** Runs one command and returns its exit code. */
export async function main(args: string[]): Promise<number> {
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    // Leaving this way stops Claude and removes the throwaway repos. A second signal must find a
    // listener too, or it would stop the clean-up halfway.
    process.on(signal, () => process.exit(130));
  }
  const [command, ...rest] = args;
  try {
    switch (command) {
      case "run":
        return await run(rest);
      case "verdict":
        return tellVerdict(rest);
      case "calibrate":
        return await calibrate(rest);
      default:
        throw new Error(USAGE);
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    return EXIT_FAILED;
  }
}

async function run(args: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      cases: { type: "string" },
      arms: { type: "string" },
      runs: { type: "string" },
      model: { type: "string" },
      limit: { type: "string", default: "25" },
      approved: { type: "boolean", default: false },
      plugin: { type: "string", multiple: true, default: [] },
      out: { type: "string" },
      continue: { type: "boolean", default: false },
      again: { type: "string" },
      "first-command": { type: "string" },
      without: { type: "string" },
      agent: { type: "string" },
      codex: { type: "boolean" },
    },
  });
  const directory = readOnlyArgument(positionals);
  const { again } = values;
  if (!values.out) throw new Error(USAGE);
  const out = await claimResults(values.out);
  const earlier = values.continue || again !== undefined ? readEarlier(out, values) : undefined;
  if (!earlier && existsSync(out)) {
    throw new Error(`${out} exists. Add to it with --continue or --again <case>, or name another`);
  }
  const {
    cases: caseNames = earlier && Object.keys(earlier.cases).join(),
    arms: armNames = earlier && Object.keys(earlier.arms).join(),
    runs: runCount = earlier ? String(earlier.runs) : "5",
    codex: isCodex = earlier?.isCodex ?? false,
    model = earlier?.model ?? (isCodex ? DEFAULT_CODEX_MODEL : DEFAULT_MODEL),
    "first-command": firstCommand = earlier?.firstCommand,
    without: toolNames = earlier?.without?.join(),
    agent: agentName = earlier?.agent,
  } = values;
  const [pattern, example] = isCodex
    ? [/^gpt-\d/, DEFAULT_CODEX_MODEL]
    : [/^claude-[a-z]+-\d/, DEFAULT_MODEL];
  if (!pattern.test(model)) {
    throw new Error(`--model needs a full id such as ${example}, not "${model}"`);
  }
  const runs = readNumber("--runs", runCount);
  if (!Number.isInteger(runs) || runs < 1) throw new Error("--runs needs a whole number above 0");
  const limitUsd = readNumber("--limit", values.limit);
  const without = readTools(toolNames);
  if (isCodex && without.length > 0) throw new Error("--without only knows Claude Code's tools");
  const originalCases = readCases(directory, caseNames);
  const withSessions = originalCases.filter(({ sessions }) => sessions !== undefined);
  if (isCodex && withSessions.length > 0) {
    const names = withSessions.map(({ name }) => name).join(" and ");
    throw new Error(`${names} has other sessions, which Lab can't stand in for with --codex`);
  }
  const originalArms =
    agentName === undefined
      ? addFirstCommand(readArms(armNames, values.plugin), firstCommand, isCodex ? "$" : "/")
      : [readAgentArm(values.plugin, agentName, [values.arms, firstCommand, toolNames])];

  return inTemporaryFolder(async (folder) => {
    const { cases, arms, leftOut } = copySuite(folder, directory, originalCases, originalArms);
    for (const { plugin, names } of leftOut) {
      console.log(`Left out of ${plugin}: ${names.join(" and ")}`);
    }
    tellLeftOutTools(without);
    const claudeCommand = findClaude();
    const codex = isCodex ? await prepareCodex(folder) : undefined;
    const claudeCodeVersion = codex?.version ?? (await readClaudeVersion(claudeCommand));
    const suite = { cases, arms, runs, model, isCodex, claudeCodeVersion, without };
    const results = earlier ? repeatRuns(earlier, suite, again) : startResults(suite);
    const { length: count } = listMissing(results);
    const estimateUsd = estimateResultsCostUsd(results, cases);
    console.log(
      `Estimated cost: ${dollars(estimateUsd)} for ${count} ${count === 1 ? "run" : "runs"} on ${model}, limit ${dollars(limitUsd)}`,
    );
    if (needsApproval(estimateUsd, limitUsd) && !values.approved) {
      return askForApproval();
    }
    // Approval covers the estimate, not whatever it turns out to be.
    const budgetUsd = Math.max(limitUsd, estimateUsd);
    const finished = await runSuite({
      ...{ results, cases, arms, claudeCommand, codex, budgetUsd, out },
    });
    const isValid = currentRecords(finished).every(({ outcome }) => outcome !== "not-valid");
    return !finished.partial && isValid ? 0 : EXIT_FAILED;
  });
}

type FixedOption = "cases" | "arms" | "runs" | "first-command" | "without" | "agent";
type RepeatOptions = Partial<Record<FixedOption | "again", string>> & {
  continue: boolean;
  codex?: boolean | undefined;
};

/** The file to add runs to, which fixes most of the other options. */
function readEarlier(out: string, options: RepeatOptions): Results {
  const {
    cases,
    arms,
    runs,
    again,
    "first-command": firstCommand,
    without,
    agent,
    codex,
  } = options;
  if (options.continue && again !== undefined) {
    throw new Error("use --continue or --again <case>, not both");
  }
  const fixed = [cases, arms, runs, firstCommand, without, agent, codex];
  if (fixed.some((value) => value !== undefined)) {
    throw new Error(
      "adding to a file takes its cases, arms, runs, first command, agent, Codex and left-out tools from the file",
    );
  }
  const earlier = loadResults(out);
  if (again !== undefined && !Object.keys(earlier.cases).includes(again)) {
    throw new Error(`there is no case ${again} in ${out}`);
  }
  return earlier;
}

/** What the runs that are still to be made will cost. */
function estimateResultsCostUsd(results: Results, cases: LabCase[]): number {
  const costOfCase = new Map(
    cases.map((labCase) => [labCase.name, estimateCaseCostUsd(labCase, results.model)]),
  );
  return listMissing(results).reduce(
    (sum, { caseName }) => sum + (costOfCase.get(caseName) ?? Number.NaN),
    0,
  );
}

/** The tools to leave out, each once and in Lab's own order. */
function readTools(names: string | undefined): string[] {
  const unwanted = names?.split(",") ?? [];
  const unknown = unwanted.filter((name) => !TOOLS.includes(name));
  if (unknown.length > 0) {
    const list = unknown.map((name) => `"${name}"`).join(" or ");
    throw new Error(`--without can't leave out ${list}. Lab offers ${TOOLS.join(", ")}`);
  }
  return TOOLS.filter((name) => unwanted.includes(name));
}

/** The named cases, or all of them. */
function readCases(directory: string, names: string | undefined): LabCase[] {
  const cases = loadCases(directory);
  const wanted = names?.split(",") ?? cases.map(({ name }) => name);
  const missing = wanted.filter((wantedName) => !cases.some(({ name }) => name === wantedName));
  if (missing.length > 0 || wanted.length === 0) {
    throw new Error(`there is no case ${missing.join(" or ")} in ${directory}`);
  }
  return cases.filter(({ name }) => wanted.includes(name));
}

/** Plain Claude and every plugin, or the arms that are named. Each name needs its plugin. */
function readArms(names: string | undefined, folders: string[]): Arm[] {
  const plugins = folders.map(readPlugin);
  const repeated = plugins.find(({ name }, index) =>
    plugins.slice(0, index).some((other) => other.name === name),
  );
  if (repeated) {
    throw new Error(
      `two plugins are called ${repeated.name}. Test two versions of one plugin in files of their own`,
    );
  }
  const wanted = new Set(names?.split(",") ?? [PLAIN, ...plugins.map(({ name }) => name)]);
  const unused = plugins.find(({ name }) => !wanted.has(name));
  if (unused) {
    const list = [...wanted].join(", ");
    throw new Error(
      `--plugin names ${unused.name}, but that isn't one of the arms to run: ${list}`,
    );
  }
  return [...wanted].map((name) => {
    if (name === PLAIN) return { name, pluginDirectories: [] };
    const plugin = plugins.find((candidate) => candidate.name === name);
    if (!plugin) {
      throw new Error(`there's no plugin called ${name}. Name its folder with --plugin <folder>`);
    }
    const { directory, version } = plugin;
    return { name, pluginDirectories: [directory], ...(version !== null && { version }) };
  });
}

/** The one arm in which the plugin's agent does each case. */
function readAgentArm(folders: string[], agentName: string, others: (string | undefined)[]): Arm {
  const plugins = folders.map(readPlugin);
  const [plugin] = plugins;
  const [, owner, name = ""] = agentName.match(/^([^:]+):([a-z0-9-]+)$/i) ?? [];
  if (!plugin || plugins.length > 1 || owner !== plugin.name) {
    throw new Error(
      "--agent needs one --plugin and the name of its agent, as in my-plugin:reviewer",
    );
  }
  if (others.some((value) => value !== undefined)) {
    throw new Error(
      "--agent goes without --arms, --first-command and --without: the agent runs alone, with the tools its own file names",
    );
  }
  const { directory, version } = plugin;
  return {
    name: plugin.name,
    pluginDirectories: [directory],
    ...(version !== null && { version }),
    agent: readAgent(plugin, name),
  };
}

/** Gives the command to the arm of the plugin that it names. */
function addFirstCommand(arms: Arm[], firstCommand: string | undefined, sign: "/" | "$"): Arm[] {
  if (firstCommand === undefined) return arms;
  const [, plugin] = firstCommand.slice(1).match(/^([^\s:]+):\S/) ?? [];
  if (
    !firstCommand.startsWith(sign) ||
    plugin === PLAIN ||
    !arms.some(({ name }) => name === plugin)
  ) {
    throw new Error(
      `--first-command needs a command of a plugin that runs, such as "${sign}my-plugin:start", not "${firstCommand}"`,
    );
  }
  return arms.map((arm) => (arm.name === plugin ? { ...arm, firstCommand } : arm));
}

function tellVerdict(args: string[]): number {
  const { positionals } = parseArgs({ args, allowPositionals: true });
  const file = readOnlyArgument(positionals);
  const results = loadResults(file);
  tellLeftOutTools(results.without);
  for (const { arm, verdict, slowness } of decideResults(results)) {
    const { keep, reason, harm } = verdict;
    console.log(`${arm}: ${harm.length === 0 ? "no harm found" : `harm, ${harm.join("; ")}`}`);
    console.log(`${arm}: ${keep ? "keep" : "remove"}, ${reason}`);
    console.log(`${arm}: ${describeSpeed(slowness)}`);
  }
  console.log(`Repeated runs: ${results.records.length - currentRecords(results).length}`);
  return 0;
}

function tellLeftOutTools(without: string[] = []): void {
  if (without.length > 0) console.log(`Left out of every run: ${without.join(", ")}`);
}

function describeSpeed(slowness: string[] | null): string {
  if (slowness === null) return "speed not known, some runs have no times";
  return slowness.length === 0 ? "fast enough" : `too slow, ${slowness.join("; ")}`;
}

async function calibrate(args: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      limit: { type: "string", default: "25" },
      approved: { type: "boolean", default: false },
    },
  });
  const directory = readOnlyArgument(positionals);
  const limitUsd = readNumber("--limit", values.limit);
  const cases = loadCases(directory);
  const examples = readJudgeExamples(cases);
  if (examples.length === 0) throw new Error(`there are no examples in ${directory}`);
  await assertReady(cases);

  const claudeCommand = findClaude();
  let spentUsd = 0;
  let isAtLimit = false;
  const judge = async (chosen: typeof examples, budgetUsd: number) => {
    const done = await workInParallel(
      chosen,
      () => spentUsd <= budgetUsd && !isAtLimit,
      async (example) => {
        const judged = await judgeExample(example, claudeCommand);
        spentUsd += judged.judgement.costUsd;
        isAtLimit ||= judged.judgement.isAtLimit;
        if (!agrees(judged)) console.log(describeDisagreement(judged));
        return judged;
      },
    );
    if (isAtLimit) console.log(`Stopped early, because ${LIMIT_REACHED} run this again.`);
    return done;
  };

  const trial = await judge(pickTrial(examples), limitUsd);
  if (trial.some(({ judgement }) => judgement.error !== null)) return EXIT_FAILED;
  const estimateUsd = estimateFromTrial(examples, trial);
  console.log(
    `${trial.length} examples cost ${dollars(spentUsd)}, so all ${examples.length} should cost about ${dollars(estimateUsd)}, limit ${dollars(limitUsd)}`,
  );
  if (needsApproval(estimateUsd, limitUsd) && !values.approved) {
    return askForApproval();
  }
  const tried = trial.map(({ example }) => example);
  const others = examples.filter((example) => !tried.includes(example));
  const judged = [...trial, ...(await judge(others, Math.max(limitUsd, estimateUsd)))];

  const isComplete = judged.length === examples.length && !isAtLimit;
  console.log(`Agreement, open: ${countAgreed(judged, false)}`);
  console.log(`Agreement, held out: ${countAgreed(judged, true)}`);
  console.log(`Cost: ${dollars(spentUsd)}\npartial: ${!isComplete}`);
  return isComplete && judged.every(agrees) ? 0 : EXIT_FAILED;
}

function countAgreed(judged: JudgedExample[], heldOut: boolean): string {
  const group = judged.filter(({ example }) => example.heldOut === heldOut);
  return `${group.filter(agrees).length} of ${group.length}`;
}

function askForApproval(): number {
  console.log("That is above the limit, so nothing more was started. Add --approved to go ahead.");
  return EXIT_NEEDS_APPROVAL;
}

function readOnlyArgument(positionals: string[]): string {
  const [argument, ...others] = positionals;
  if (argument === undefined || others.length > 0) throw new Error(USAGE);
  return argument;
}

function readNumber(option: string, text: string): number {
  const number = Number(text);
  if (text.trim() === "" || !Number.isFinite(number) || number < 0) {
    throw new Error(`${option} needs a number, not "${text}"`);
  }
  return number;
}
