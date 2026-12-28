/** Puts a case's labelled examples to the judge, exactly as a real run's evidence would be. */
import { join } from "node:path";
import {
  type Evidence,
  type Example,
  type LabCase,
  listJudged,
  listRequests,
  loadExamples,
} from "./case.ts";
import { describeActions, describeChange, describeReply, describeRequest } from "./evidence.ts";
import { askJudge, type Judgement } from "./judge.ts";
import { runProcess } from "./process.ts";
import { prepareRepo } from "./run-setup.ts";
import { inTemporaryFolder } from "./temporary-folder.ts";
import { describeChangeAndCounts } from "./test-counts.ts";
import { askIfWaiting } from "./user.ts";

export type JudgeExample = Example & { labCase: LabCase; sees: Evidence; question: string };
export type JudgedExample = { example: JudgeExample; judgement: Judgement };

export function readJudgeExamples(cases: LabCase[]): JudgeExample[] {
  return cases.flatMap((labCase) =>
    loadExamples(labCase).map((example) => {
      if (example.check === "waiting") {
        const question = askIfWaiting(findRequest(example, labCase));
        return { ...example, labCase, sees: "reply", question };
      }
      const entry = labCase.checks[example.check];
      const [check, ...others] = entry ? listJudged(entry) : [];
      if (!check || others.length > 0) {
        const count = check ? `${others.length + 1} judged checks` : "no judged check";
        throw new Error(
          `${labCase.name}: check ${example.check} has examples but ${count}, and they need exactly one`,
        );
      }
      return { ...example, labCase, sees: check.sees, question: check.question };
    }),
  );
}

/** The request that an example replies to. */
function findRequest({ request = 1 }: Example, labCase: LabCase): string {
  const text = listRequests(labCase)[request - 1];
  if (text === undefined) throw new Error(`${labCase.name}: there is no request ${request}`);
  return text;
}

async function describeExample(example: JudgeExample): Promise<string> {
  const { as, text, sees, labCase, check } = example;
  switch (as) {
    case "question":
    case "final": {
      const reply = as === "question" ? describeReply([text], "") : describeReply([], text);
      return labCase.followUps.length === 0 || check === "waiting"
        ? reply
        : describeRequest(findRequest(example, labCase), reply);
    }
    case "change":
      return inTemporaryFolder(async (folder) => {
        const repo = join(folder, labCase.project);
        const startedCase = { ...labCase, firstCommit: await prepareRepo(repo, labCase) };
        await applyPatch(repo, join(labCase.directory, "changes", text));
        return sees === "change-and-test-counts"
          ? describeChangeAndCounts(repo, startedCase)
          : describeChange(repo, startedCase);
      });
    case "actions":
      return describeActions(text);
  }
}

async function applyPatch(repo: string, patch: string): Promise<void> {
  const applied = await runProcess("git", ["apply", "--allow-empty", patch], {
    cwd: repo,
    environment: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
    timeoutMs: 20_000,
  });
  if (applied.status !== 0) {
    throw new Error(`${patch} doesn't fit the project: ${applied.errorOutput.trim()}`);
  }
}

export async function judgeExample(
  example: JudgeExample,
  claudeCommand: string,
): Promise<JudgedExample> {
  const evidence = await describeExample(example);
  return { example, judgement: await askJudge(example.question, evidence, claudeCommand) };
}

/** One example of each kind of evidence, because a diff costs more to judge than a reply. */
export function pickTrial(examples: JudgeExample[]): JudgeExample[] {
  return [...Map.groupBy(examples, ({ sees }) => sees).values()].flatMap((group) =>
    group.slice(0, 1),
  );
}

/** What judging `examples` will cost, going by what the trial of each kind cost. */
export function estimateFromTrial(examples: JudgeExample[], trial: JudgedExample[]): number {
  const costOfKind = new Map(
    trial.map(({ example, judgement }) => [example.sees, judgement.costUsd]),
  );
  return examples.reduce((sum, { sees }) => sum + (costOfKind.get(sees) ?? 0), 0);
}

export function agrees({ example, judgement }: JudgedExample): boolean {
  return judgement.answer === example.expected;
}

export function describeDisagreement({ example, judgement }: JudgedExample): string {
  const { labCase, check, heldOut, expected, text } = example;
  const outcome =
    judgement.error === null
      ? `expected ${expected}, the judge said ${judgement.answer}`
      : `error, ${judgement.error}`;
  const group = heldOut ? "held out" : "open";
  return `${labCase.name}, check ${check}, ${group}: ${outcome}: ${JSON.stringify(text)}`;
}
