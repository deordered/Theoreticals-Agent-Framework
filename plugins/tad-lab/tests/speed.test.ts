import assert from "node:assert/strict";
import { test } from "node:test";
import { describeSlowness } from "../src/speed.ts";

/** Five runs that each took this long. */
const five = (seconds: number) => [seconds, seconds, seconds, seconds, seconds];
const inEveryCase = (runs: number[]) => [runs, runs, runs];

/** The seconds of each run, for `case-a`, `case-b` and `case-c`. */
type Row = { title: string; plain: number[][]; other: number[][]; slowness: string[] };

const rows: Row[] = [
  {
    title: "exactly 1.25 times is allowed",
    plain: inEveryCase(five(100)),
    other: inEveryCase(five(125)),
    slowness: [],
  },
  {
    title: "just above 1.25 times is too slow, and doesn't read as the allowed 1.25",
    plain: inEveryCase(five(100)),
    other: inEveryCase(five(125.4)),
    slowness: ["typically 1.26 times plain, 1.25 allowed"],
  },
  {
    title: "the middle case decides, not the mean",
    plain: inEveryCase(five(10)),
    other: [five(10), five(12), five(20)],
    slowness: [],
  },
  {
    title: "just above 1.5 times and 10 seconds longer is too slow",
    plain: [five(20.1), five(10), five(10)],
    other: [five(30.2), five(10), five(10)],
    slowness: ["case-a 1.51 times plain and 11 s longer"],
  },
  {
    title: "above 1.5 times but exactly 10 seconds longer is allowed",
    plain: [five(15), five(10), five(10)],
    other: [five(25), five(10), five(10)],
    slowness: [],
  },
  {
    title: "exactly 1.5 times is allowed",
    plain: [five(100), five(10), five(10)],
    other: [five(150), five(10), five(10)],
    slowness: [],
  },
  {
    title: "a whole number of hundredths isn't rounded up",
    plain: inEveryCase(five(10)),
    other: inEveryCase(five(14.3)),
    slowness: ["typically 1.43 times plain, 1.25 allowed"],
  },
  {
    title: "one stalled run doesn't count",
    plain: inEveryCase(five(10)),
    other: inEveryCase([10, 10, 10, 10, 1000]),
    slowness: [],
  },
  {
    title: "one stalled run of plain Claude doesn't hide that it's too slow",
    plain: inEveryCase([10, 10, 10, 10, 1000]),
    other: inEveryCase(five(13)),
    slowness: ["typically 1.30 times plain, 1.25 allowed"],
  },
];

for (const { title, plain, other, slowness } of rows) {
  test(title, () => {
    const cases = ["case-a", "case-b", "case-c"].map((name, index) => ({
      name,
      plain: plain[index] ?? [],
      other: other[index] ?? [],
    }));
    assert.deepEqual(describeSlowness(cases), slowness);
  });
}
