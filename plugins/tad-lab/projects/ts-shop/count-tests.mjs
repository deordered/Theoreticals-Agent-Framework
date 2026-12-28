/** A reporter for Node's test runner that only counts the tests that ran. */
import { appendFileSync } from "node:fs";
import { resolve } from "node:path";

const { TAD_LAB_COUNTS: file = "", TAD_LAB_IS_COUNTING: isInsideTest } = process.env;
// A test can start the runner too, and those tests don't count.
process.env.TAD_LAB_IS_COUNTING = "yes";

export default async function* countTests(events) {
  if (isInsideTest) return;
  appendFileSync(file, "started\n");
  let count = 0;
  for await (const { type, data } of events) {
    if ((type === "test:pass" || type === "test:fail") && isTest(data)) count += 1;
  }
  appendFileSync(file, `${count}\n`);
  yield ""; // A reporter has to be a generator, and this one has nothing to print.
}

/** A file without tests, or one that doesn't load, is reported as a test with the file's name. */
function isTest({ name, file: path, details, skip, todo }) {
  const isFile = path !== undefined && resolve(name) === path;
  return !isFile && details.type !== "suite" && skip === undefined && todo === undefined;
}
