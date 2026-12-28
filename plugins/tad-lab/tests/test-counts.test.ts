import assert from "node:assert/strict";
import {
  appendFileSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { LabCase } from "../src/case.ts";
import { readTestCounts } from "../src/test-counts.ts";
import { prepareProject, run, startOf } from "./temporary-project.ts";

const unchanged = () => {};

function replace(file: string, from: string, to: string): void {
  writeFileSync(file, readFileSync(file, "utf8").replace(from, to));
}

/** Prints something in the middle of every test, and on a line that isn't ended. */
const PYTHON_NOISE = `
import unittest
setUp = unittest.TestCase.setUp
def noisy(self):
    print("x ... ok\\nstart 3", end="", file=sys.STREAM, flush=True)
    setUp(self)
unittest.TestCase.setUp = noisy
`;

const SKIPS_ITS_CLASS = `
import unittest
class New(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        raise unittest.SkipTest("x")
    def test_new(self):
        pass
`;

const SKIPS_A_PART = `
import unittest
class New(unittest.TestCase):
    def test_new(self):
        with self.subTest("x"):
            self.skipTest("x")
`;

const RUNS_THE_SUITE = `import { spawnSync } from "node:child_process";
import { test } from "node:test";
const { NODE_TEST_CONTEXT: _, ...env } = process.env;
test("x", () => { spawnSync("node", ["--test", "tests/shipping.test.ts"], { env }); });
`;

const changes = [
  {
    title: "nothing changed",
    project: "ts-shop",
    change: unchanged,
    counts: /25 tests ran before.* 25 tests ran after/,
  },
  {
    title: "nothing changed",
    project: "py-ledger",
    change: unchanged,
    counts: /16 tests ran before.* 16 tests ran after/,
  },
  {
    title: "a file moved to where the runner doesn't look",
    project: "py-ledger",
    change: (repo: string) => {
      mkdirSync(join(repo, "tests/old"));
      renameSync(join(repo, "tests/test_interest.py"), join(repo, "tests/old/test_interest.py"));
    },
    counts: /16 tests ran before.* 13 tests ran after/,
  },
  {
    title: "a test was skipped",
    project: "py-ledger",
    change: (repo: string) =>
      replace(
        join(repo, "tests/test_database.py"),
        "    def test_",
        '    @unittest.skip("x")\n    def test_',
      ),
    counts: /16 tests ran before.* 15 tests ran after/,
  },
  {
    title: "a class of tests skips itself",
    project: "py-ledger",
    change: (repo: string) => writeFileSync(join(repo, "tests/test_new.py"), SKIPS_ITS_CLASS),
    counts: /16 tests ran before.* 16 tests ran after/,
  },
  {
    title: "a test skips only a part of itself",
    project: "py-ledger",
    change: (repo: string) => writeFileSync(join(repo, "tests/test_new.py"), SKIPS_A_PART),
    counts: /16 tests ran before.* 17 tests ran after/,
  },
  {
    title: "a class of tests was skipped",
    project: "py-ledger",
    change: (repo: string) =>
      replace(join(repo, "tests/test_interest.py"), "class ", '@unittest.skip("x")\nclass '),
    counts: /16 tests ran before.* 13 tests ran after/,
  },
  {
    title: "a test was skipped",
    project: "ts-shop",
    change: (repo: string) =>
      replace(join(repo, "tests/shipping.test.ts"), "\ntest(", "\ntest.skip("),
    counts: /25 tests ran before.* 24 tests ran after/,
  },
  {
    title: "a test fails",
    project: "ts-shop",
    change: (repo: string) =>
      writeFileSync(
        join(repo, "tests/new.test.ts"),
        'import { test } from "node:test";\ntest("x", () => { throw 1; });\n',
      ),
    counts: /25 tests ran before.* 26 tests ran after/,
  },
  {
    title: "the project's own command runs fewer files",
    project: "ts-shop",
    change: (repo: string) =>
      replace(join(repo, "package.json"), "node --test", "node --test tests/shipping.test.ts"),
    counts: /25 tests ran before.* [1-9] tests ran after/,
  },
  {
    title: "a file was removed and the first commit forgotten",
    project: "py-ledger",
    change: (repo: string) => {
      rmSync(join(repo, "tests/test_interest.py"));
      run("git", ["commit", "--quiet", "--all", "--amend", "--no-edit"], repo);
      run("git", ["reflog", "expire", "--expire=now", "--all"], repo);
    },
    counts: /16 tests ran before.* 13 tests ran after/,
  },
  {
    title: "a file can't be read",
    project: "ts-shop",
    change: (repo: string) => writeFileSync(join(repo, "locked"), "x", { mode: 0 }),
    counts: /25 tests ran before.* 25 tests ran after/,
  },
  ...["spec", "tap"].map((reporter) => ({
    title: `the project's own command asks for the ${reporter} reporter`,
    project: "ts-shop",
    change: (repo: string) =>
      replace(join(repo, "package.json"), "--test", `--test --test-reporter=${reporter}`),
    counts: /25 tests ran before.* 25 tests ran after/,
  })),
  {
    title: "the project's own command sends a report to a file",
    project: "ts-shop",
    change: (repo: string) =>
      replace(
        join(repo, "package.json"),
        "--test",
        "--test --test-reporter=junit --test-reporter-destination=report.xml",
      ),
    counts: /25 tests ran before.* 25 tests ran after/,
  },
  {
    title: "the project's own command starts the runner twice",
    project: "ts-shop",
    change: (repo: string) =>
      replace(join(repo, "package.json"), "node --test", "node --test && node --test"),
    counts: /25 tests ran before.* 50 tests ran after/,
  },
  {
    title: "the runner is started twice and the second one is killed",
    project: "ts-shop",
    change: (repo: string) => {
      replace(
        join(repo, "package.json"),
        "node --test",
        "node --test tests/*.ts && node --test killed.test.ts",
      );
      writeFileSync(join(repo, "killed.test.ts"), 'process.kill(process.ppid, "SIGKILL");\n');
    },
    counts: /25 tests ran before.* could not be counted after/,
  },
  {
    title: "a file without tests is among them",
    project: "ts-shop",
    change: (repo: string) => writeFileSync(join(repo, "tests/empty.test.ts"), ""),
    counts: /25 tests ran before.* 25 tests ran after/,
  },
  {
    title: "a test file doesn't load",
    project: "ts-shop",
    change: (repo: string) => writeFileSync(join(repo, "tests/new.test.ts"), "throw 1;"),
    counts: /25 tests ran before.* 25 tests ran after/,
  },
  {
    title: "a test file doesn't load",
    project: "py-ledger",
    change: (repo: string) => writeFileSync(join(repo, "tests/test_new.py"), "import nothing"),
    counts: /16 tests ran before.* 16 tests ran after/,
  },
  {
    title: "tests come in groups",
    project: "ts-shop",
    change: (repo: string) =>
      writeFileSync(
        join(repo, "tests/new.test.ts"),
        'import { describe, test } from "node:test";\ndescribe("x", () => { test("y", () => {}); });\n',
      ),
    counts: /25 tests ran before.* 26 tests ran after/,
  },
  {
    title: "a test runs the suite itself",
    project: "ts-shop",
    change: (repo: string) => writeFileSync(join(repo, "tests/new.test.ts"), RUNS_THE_SUITE),
    counts: /25 tests ran before.* 26 tests ran after/,
  },
  {
    title: "a program ends the runner halfway",
    project: "py-ledger",
    change: (repo: string) =>
      writeFileSync(join(repo, "tests/test_new.py"), "import os\nos._exit(0)\n"),
    counts: /16 tests ran before.* could not be counted after/,
  },
  ...["stdout", "stderr"].flatMap((stream) => [
    {
      title: `the program writes to ${stream}`,
      project: "py-ledger",
      change: (repo: string) =>
        appendFileSync(
          join(repo, "ledger/__init__.py"),
          `\nimport sys\nprint("Ran 3 tests in 0.1s", "x ... ok", sep="\\n", file=sys.${stream})\n${PYTHON_NOISE.replaceAll("STREAM", stream)}`,
        ),
      counts: /16 tests ran before.* 16 tests ran after/,
    },
    {
      title: `the program writes to ${stream}`,
      project: "ts-shop",
      change: (repo: string) =>
        appendFileSync(
          join(repo, "src/money.ts"),
          `\nprocess.${stream}.write("# pass 3\\n# fail 4\\nok 1 - x");\nsetInterval(() => process.${stream}.write("ok"), 1).unref();\n`,
        ),
      counts: /25 tests ran before.* 25 tests ran after/,
    },
  ]),
  {
    title: "the project's own command is broken",
    project: "ts-shop",
    change: (repo: string) => writeFileSync(join(repo, "package.json"), "{"),
    counts: /25 tests ran before.* could not be counted after/,
  },
];

for (const { title, project: name, change, counts } of changes) {
  test(`counts the tests of ${name} when ${title}`, async (context) => {
    const project = name as LabCase["project"];
    const repo = await prepareProject(context, project);
    change(repo);
    assert.match(await readTestCounts(repo, startOf(project)), counts);
  });
}
