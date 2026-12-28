/** The seconds until the answer in every run of one case, with plain Claude and in the other arm. */
export type CaseSeconds = { name: string; plain: number[]; other: number[] };

/** How many times plain Claude's time the middle case may take. */
const TYPICAL_LIMIT = 1.25;
/** How many times plain Claude's time any case may take, unless it's only a little longer. */
const CASE_LIMIT = 1.5;
/** Nobody minds waiting this much longer, however many times plain Claude's time it is. */
const ALLOWED_EXTRA_SECONDS = 10;

/**
 * Why an arm is too slow, or nothing when it's fast enough. It compares medians, because a run can
 * stall for many minutes in any arm, which would decide a mean.
 */
export function describeSlowness(cases: CaseSeconds[]): string[] {
  const compared = cases.map(({ name, plain, other }) => {
    const before = median(plain);
    const after = median(other);
    return { name, ratio: after / before, extraSeconds: after - before };
  });
  const typical = median(compared.map(({ ratio }) => ratio));
  const slowCases = compared.filter(
    ({ ratio, extraSeconds }) => ratio > CASE_LIMIT && extraSeconds > ALLOWED_EXTRA_SECONDS,
  );
  return [
    ...(typical > TYPICAL_LIMIT
      ? [`typically ${roundUp(typical, 2)} times plain, ${TYPICAL_LIMIT} allowed`]
      : []),
    ...slowCases.map(
      ({ name, ratio, extraSeconds }) =>
        `${name} ${roundUp(ratio, 2)} times plain and ${roundUp(extraSeconds, 0)} s longer`,
    ),
  ];
}

/** Rounds up, so that a number just above a limit never reads as the limit itself. */
function roundUp(number: number, decimals: number): string {
  const factor = 10 ** decimals;
  // Without the first rounding, 1.1 times 100 would be a little more than 110.
  return (Math.ceil(Number((number * factor).toFixed(6))) / factor).toFixed(decimals);
}

/** The middle number, or the mean of the middle two. */
function median(numbers: number[]): number {
  const sorted = numbers.toSorted((a, b) => a - b);
  const middle = sorted.slice(Math.ceil(sorted.length / 2) - 1, Math.floor(sorted.length / 2) + 1);
  return middle.reduce((sum, number) => sum + number, 0) / middle.length;
}
