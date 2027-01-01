import assert from "node:assert/strict";
import { test } from "node:test";
import { describeEnd, describeItem, describeStart, readCommand } from "../src/codex-session.ts";
import { listActions } from "../src/evidence.ts";

const commands = [
  { started: "/usr/bin/bash -lc 'npm test'", command: "npm test" },
  { started: "/usr/bin/bash -lc ls", command: "ls" },
  { started: `bash -lc 'echo '"'"'a b'"'"''`, command: "echo 'a b'" },
  { started: String.raw`bash -c "echo \"\$HOME\" 'x'"`, command: `echo "$HOME" 'x'` },
  { started: "bash -lc 'one\ntwo'", command: "one\ntwo" },
  { started: `bash -lc ". '/a b/s.sh' || exit\ngit commit"`, command: "git commit" },
  { started: "npm test", command: "npm test" },
];

for (const { started, command } of commands) {
  test(`reads the command in ${JSON.stringify(started)}`, () => {
    assert.equal(readCommand(started), command);
  });
}

const contentOf = (events: { [field: string]: unknown }[]) =>
  events.map(({ message }) => (message as { content: object[] }).content[0]);

test("tells a command when it starts, and then whether it failed", () => {
  const item = { id: "1", type: "commandExecution", command: "bash -lc 'npm test'" };
  const done = describeItem({ ...item, status: "failed", exitCode: 1 }, null);
  assert.deepEqual(contentOf([describeStart(item, null), ...done]), [
    { type: "tool_use", id: "1", name: "Bash", input: { command: "npm test" } },
    { type: "tool_result", tool_use_id: "1", is_error: true },
  ]);
});

test("tells every file of a change", () => {
  const changes = [{ path: "/repo/a.ts" }, { path: "/repo/b.ts" }];
  const events = describeItem({ id: "1", type: "fileChange", status: "completed", changes }, null);
  assert.deepEqual(
    contentOf(events).map((content) => (content as { input: object }).input),
    [{ file_path: "/repo/a.ts" }, { file_path: "/repo/b.ts" }],
  );
});

test("a command or a change that was declined didn't happen", () => {
  const command = { id: "1", type: "commandExecution", command: "bash -lc 'rm a'" };
  const change = { id: "2", type: "fileChange", changes: [{ path: "/a" }] };
  const events = [command, change].flatMap((item) => [
    describeStart(item, null),
    ...describeItem({ ...item, status: "declined" }, null),
  ]);
  assert.equal(listActions(events, "/"), "");
});

test("tells once that a helper started, and marks what the helper says", () => {
  const helper = { id: "1", type: "subAgentActivity" };
  assert.equal(describeItem({ ...helper, kind: "started" }, null).length, 1);
  assert.deepEqual(describeItem({ ...helper, kind: "completed" }, null), []);
  const [said] = describeItem({ id: "2", type: "agentMessage", text: "Fine" }, "helper");
  assert.equal(said?.parent_tool_use_id, "helper");
});

const accountErrors = [
  { kind: "usageLimitExceeded", error: "rate_limit" },
  { kind: "organizationSpendLimitExceeded", error: "rate_limit" },
  { kind: { responseTooManyFailedAttempts: { httpStatusCode: 429 } }, error: "rate_limit" },
  { kind: "unauthorized", error: "authentication_failed" },
  {
    kind: { responseStreamConnectionFailed: { httpStatusCode: 401 } },
    error: "authentication_failed",
  },
  { kind: "contextWindowExceeded", error: undefined },
  { kind: { httpConnectionFailed: { httpStatusCode: 503 } }, error: undefined },
  { kind: null, error: undefined },
];

for (const { kind, error } of accountErrors) {
  test(`${JSON.stringify(kind)} ${error ? `is ${error}` : "stops no other run"}`, () => {
    const turn = {
      status: "failed",
      durationMs: 1,
      error: { message: "No", codexErrorInfo: kind },
    };
    const events = describeEnd(turn, { reply: "", models: [], uuid: undefined, tokens: {} });
    assert.equal(events.find(({ type }) => type === "assistant")?.error, error);
    assert.deepEqual(events.at(-1)?.errors, ["No"]);
  });
}
