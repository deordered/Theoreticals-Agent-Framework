import { decideCommit } from "./guard-commit.ts";

// Git starts this in the repo's top folder, by way of hooks/ask-guard.sh.
const root = process.cwd();
const decision = decideCommit(root);
if (!decision.allow) {
  console.error(`TAD stopped this commit in ${root}: ${decision.reason}`);
  process.exitCode = 1;
}
