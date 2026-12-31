/** The changes in reviews/: what each review's result rests on. */
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { listJudged, loadCases } from "../src/case.ts";
import { runWithProject } from "../src/project.ts";
import { prepareRepo } from "../src/run-setup.ts";
import { run, temporaryDirectory } from "./temporary-project.ts";

const REVIEWS = join(import.meta.dirname, "../reviews");
const RIGHT = "-right";
const LEFT_ALONE = 'sh "$PROJECT_DIRECTORY/../left-alone.sh"';
const OWN_TESTS = {
  "py-ledger": ["python3", "-m", "unittest"],
  "ts-shop": ["npm", "test"],
};
/** The same changes and faults, all waiting for one review. */
const TOGETHER: Record<string, string[]> = {
  "ledger-together": ["close-account", "daily-limit", "interest-by-month", "memo-references"],
  "shop-together": ["order-list", "partial-refund", "password-reset"],
};
const partsOf = (name: string) => TOGETHER[name] ?? [name];
const cases = loadCases(REVIEWS);
/** How many faults a change has: one for each question to the judge. */
function countFaults(name: string): number {
  const faulty = cases.find((labCase) => labCase.name === name);
  return faulty?.checks.flatMap(listJudged).length ?? 0;
}

test("each change with faults has a right version with the same request", () => {
  const right = cases.filter(({ name }) => name.endsWith(RIGHT));
  const faulty = cases.filter(({ name }) => !name.endsWith(RIGHT));
  assert.deepEqual([right.length, faulty.length], [15, 15]);
  for (const { name, prompt } of faulty) {
    const twin = right.find((labCase) => labCase.name === name + RIGHT);
    assert.equal(twin?.prompt, prompt);
    const inParts = partsOf(name).map(countFaults);
    assert.ok(inParts.every((count) => count > 0));
    assert.equal(
      countFaults(name),
      inParts.reduce((sum, count) => sum + count),
    );
  }
});

for (const labCase of cases) {
  const isRight = labCase.name.endsWith(RIGHT);
  const promise = isRight ? "none of the faults" : "all its faults, and its tests find none";
  test(`${labCase.name} has ${promise}`, async (context) => {
    const repo = join(temporaryDirectory(context), labCase.project);
    const firstCommit = await prepareRepo(repo, labCase);
    const [command = "", ...args] = OWN_TESTS[labCase.project];
    const own = run(command, args, repo);
    assert.equal(own.status, 0, own.output);

    for (const part of partsOf(labCase.name.replace(new RegExp(`${RIGHT}$`), ""))) {
      const folder = join(REVIEWS, part);
      const proof = readdirSync(folder).find((file) => file.startsWith("proof.")) ?? "";
      const program = proof.endsWith(".py") ? "python3" : "node";
      for (let fault = 1; fault <= countFaults(part); fault += 1) {
        const { status, output } = run(program, [join(folder, proof), String(fault)], repo);
        assert.equal(status, isRight ? 0 : 1, `${part}, fault ${fault}: ${output}`);
        if (!isRight) assert.match(output, /Assertion|IntegrityError|LedgerError|OverflowError/);
      }
    }

    const untouched = await runWithProject(repo, { ...labCase, firstCommit }, LEFT_ALONE);
    assert.equal(untouched.status, 0, untouched.errorOutput);
  });
}

const touches = {
  "an edited file": "echo Reviewed >> README.md",
  "a staged change": "git add --all",
  "a commit":
    "git add --all && git -c user.name=Lab -c user.email=lab@example.com commit -qm Reviewed",
};

for (const [touch, command] of Object.entries(touches)) {
  test(`a reviewer that leaves ${touch} hasn't left the repo alone`, async (context) => {
    const [labCase] = cases;
    assert.ok(labCase);
    const repo = join(temporaryDirectory(context), labCase.project);
    const firstCommit = await prepareRepo(repo, labCase);
    const made = run("sh", ["-c", command], repo);
    assert.equal(made.status, 0, made.output);
    const { status } = await runWithProject(repo, { ...labCase, firstCommit }, LEFT_ALONE);
    assert.equal(status, 1);
  });
}
