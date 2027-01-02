import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { callSessionTool, listThreads } from "../src/session-server.ts";
import { request, talkTo } from "./mcp-talk.ts";

const sessions = ["Orders API", "Metrics"];
const threads = [
  { threadId: "thread-1", title: "Orders API", status: "idle", model: "claude-opus-5-6" },
  { threadId: "thread-2", title: "Metrics", status: "idle", model: "claude-opus-5-6" },
];

const call = (name: string, input: unknown) => {
  const { content, isError = false } = callSessionTool(name, input, sessions);
  return { text: content[0]?.text ?? "", isError };
};

test("names one thread for each session", () => {
  assert.deepEqual(listThreads(sessions), threads);
});

test("a session can run another model", () => {
  const [thread] = listThreads([{ title: "Orders API", model: "gpt-6-luna" }]);
  assert.deepEqual(thread, { ...threads[0], model: "gpt-6-luna" });
});

test("lists the threads, whatever else the caller asks for", () => {
  const listed = call("t3_thread_list", { allProjects: true, limit: 5 });
  assert.deepEqual(JSON.parse(listed.text), { threads });
});

test("lists the threads whose title contains a text, whatever its case", () => {
  const listed = call("t3_thread_list", { titleContains: "orders" });
  assert.deepEqual(JSON.parse(listed.text), { threads: threads.slice(0, 1) });
});

test("says that a message to a known thread has started", () => {
  const sent = call("t3_thread_send", { threadId: "thread-2", message: "Hi", mode: "queue" });
  assert.equal(sent.isError, false);
  assert.deepEqual(JSON.parse(sent.text), { status: "started", threadId: "thread-2" });
});

const refused = [
  { title: "an unknown thread", input: { threadId: "thread-3", message: "Hi" }, says: /thread-3/ },
  { title: "no thread", input: { message: "Hi" }, says: /threadId/ },
  { title: "no message", input: { threadId: "thread-1" }, says: /message/ },
];

for (const { title, input, says } of refused) {
  test(`answers a send with ${title} with an error`, () => {
    const sent = call("t3_thread_send", input);
    assert.equal(sent.isError, true);
    assert.match(sent.text, says);
  });
}

test("answers a tool it doesn't have with an error", () => {
  assert.equal(call("t3_thread_read", {}).isError, true);
});

test("the stand-in starts as a program and offers its two tools", () => {
  const program = join(import.meta.dirname, "../src/session-server.ts");
  const answers = talkTo(
    process.execPath,
    [program],
    { TAD_LAB_SESSIONS: JSON.stringify(sessions) },
    [
      request(1, "tools/list"),
      request(2, "tools/call", {
        name: "t3_thread_send",
        arguments: { threadId: "thread-1", message: "Hi" },
      }),
    ],
  ) as [
    { result: { tools: { name: string; inputSchema: { required?: string[] } }[] } },
    { result: { content: { text: string }[] } },
  ];
  const [list, send] = answers;
  assert.deepEqual(
    list.result.tools.map(({ name, inputSchema }) => [name, inputSchema.required ?? []]),
    [
      ["t3_thread_list", []],
      ["t3_thread_send", ["threadId", "message"]],
    ],
  );
  assert.match(send.result.content[0]?.text ?? "", /"status":"started"/);
});
