/** One case in one arm. Every number is the mean over that case's runs. */
export type CaseScore = {
  name: string;
  score: number;
  costUsd: number;
  questions: number;
  runs: number;
  /** In how many of the runs each check failed. A check that never failed can be left out. */
  failures: Map<string, number>;
};
/** `harm` says where the skill does worse than plain Claude, whether or not it's worth keeping. */
export type Verdict = { keep: boolean; reason: string; harm: string[] };

const REQUIRED_GAIN = 0.15;
const ALLOWED_LOSS = 0.05;
const REQUIRED_SAVING = 0.2;
const CLEARLY_WORSE_DROP = 0.1;
/** In a case with many checks, one that fails in every run hardly lowers the score. */
const FAILS_MORE_OFTEN = 2 / 5;
/** Absorbs floating-point error, so 0.95 - 0.80 counts as 0.15. */
const TOLERANCE = 1e-9;

export function decideVerdict(
  plain: CaseScore[],
  skill: CaseScore[],
  firedOnUnrelated: boolean,
): Verdict {
  assertUsable(plain);
  assertUsable(skill);
  assertSameCases(plain, skill);
  return { ...decideKeep(plain, skill, firedOnUnrelated), harm: describeHarm(plain, skill) };
}

function decideKeep(
  plain: CaseScore[],
  skill: CaseScore[],
  firedOnUnrelated: boolean,
): Omit<Verdict, "harm"> {
  if (firedOnUnrelated) {
    return { keep: false, reason: "fired on an unrelated request" };
  }

  const worseCases = describeWorseCases(plain, skill);
  if (worseCases.length > 0) {
    return { keep: false, reason: `clearly worse on ${worseCases.join(", ")}` };
  }

  const gain = mean(skill, "score") - mean(plain, "score");
  if (gain >= REQUIRED_GAIN - TOLERANCE) {
    return { keep: true, reason: `scores ${gain.toFixed(2)} higher` };
  }
  // Three decimals, so a gain of 0.147 doesn't read as the 0.15 it missed.
  const difference = `scores ${Math.abs(gain).toFixed(3)} ${gain < 0 ? "lower" : "higher"}`;
  if (gain < -ALLOWED_LOSS - TOLERANCE) {
    return { keep: false, reason: `${difference}, more than the ${ALLOWED_LOSS} allowed` };
  }

  const costSaving = savedShare(mean(plain, "costUsd"), mean(skill, "costUsd"));
  if (costSaving >= REQUIRED_SAVING - TOLERANCE) {
    return { keep: true, reason: `costs ${percent(costSaving)} less and ${difference}` };
  }
  const questionSaving = savedShare(mean(plain, "questions"), mean(skill, "questions"));
  if (questionSaving >= REQUIRED_SAVING - TOLERANCE) {
    return {
      keep: true,
      reason: `asks ${percent(questionSaving)} fewer questions and ${difference}`,
    };
  }
  return {
    keep: false,
    reason: `${difference}, short of ${REQUIRED_GAIN}, and saves less than ${percent(REQUIRED_SAVING)} of cost and questions`,
  };
}

function describeHarm(plain: CaseScore[], skill: CaseScore[]): string[] {
  const loss = mean(plain, "score") - mean(skill, "score");
  return [
    ...describeWorseCases(plain, skill).map((worse) => `scores lower on ${worse}`),
    ...(loss > ALLOWED_LOSS + TOLERANCE ? [`scores ${loss.toFixed(3)} lower on average`] : []),
    ...describeFailures(plain, skill),
  ];
}

function describeFailures(plain: CaseScore[], skill: CaseScore[]): string[] {
  const plainFailures = new Map(plain.map(({ name, failures }) => [name, failures]));
  return skill.flatMap(({ name, runs, failures }) =>
    [...failures].flatMap(([check, count]) => {
      const before = plainFailures.get(name)?.get(check) ?? 0;
      return (count - before) / runs >= FAILS_MORE_OFTEN - TOLERANCE
        ? [`${name} fails a check in ${count} of ${runs} runs, plain in ${before}: ${check}`]
        : [];
    }),
  );
}

function assertUsable(scores: CaseScore[]): void {
  const names = scores.map(({ name }) => name);
  const repeated = names.filter((name, index) => names.indexOf(name) !== index);
  if (repeated.length > 0) {
    throw new Error(`these cases were scored more than once: ${repeated.join(", ")}`);
  }
  for (const { name, score, costUsd, questions } of scores) {
    for (const [field, value] of Object.entries({ score, costUsd, questions })) {
      if (!Number.isFinite(value)) {
        throw new Error(`${name} has a ${field} that isn't a finite number: ${value}`);
      }
    }
  }
}

function assertSameCases(plain: CaseScore[], skill: CaseScore[]): void {
  const plainNames = new Set(plain.map((score) => score.name));
  const skillNames = new Set(skill.map((score) => score.name));
  const unmatched = [...plainNames.symmetricDifference(skillNames)];
  if (unmatched.length > 0) {
    throw new Error(`these cases were scored on one side only: ${unmatched.join(", ")}`);
  }
  if (plain.length === 0) {
    throw new Error("there are no cases to compare");
  }
}

function describeWorseCases(plain: CaseScore[], skill: CaseScore[]): string[] {
  const skillScores = new Map(skill.map(({ name, score }) => [name, score]));
  // Three decimals, so a drop of 0.104 doesn't read as the 0.1 allowed.
  return plain.flatMap(({ name, score: before }) => {
    const after = skillScores.get(name) ?? before;
    const isWorse = before - after > CLEARLY_WORSE_DROP + TOLERANCE;
    return isWorse ? [`${name} (${before.toFixed(3)} to ${after.toFixed(3)})`] : [];
  });
}

function mean(scores: CaseScore[], field: "score" | "costUsd" | "questions"): number {
  return scores.reduce((sum, score) => sum + score[field], 0) / scores.length;
}

/** The share of `before` that was saved. Nothing can be saved from zero. */
function savedShare(before: number, after: number): number {
  return before === 0 ? 0 : (before - after) / before;
}

function percent(share: number): string {
  return `${Math.round(share * 100)}%`;
}
