import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { type Codex, codexFolder } from "../src/codex.ts";
import { setVariables, temporaryDirectory } from "./temporary-project.ts";

export const LOGIN = "a made-up login";

/**
 * A stand-in for the `codex` program, with a made-up login in a folder of its own. `script` is
 * JavaScript that answers each message. It can use `text`, `thread`, `say(item, thread)`,
 * `tell(method, params)`, `await ask(method, params)`, `end(turn)` and `requests`, all that Lab
 * has asked so far. `setup` changes what a new thread reports, and `warnings` are about the hooks.
 * A plugin that is in the marketplace can be installed, and has the skill "start-work" and nothing
 * else. It renews the login "old", and leaves a process in its folder then.
 */
export async function fakeCodex(
  context: TestContext,
  script: string,
  {
    setup = {},
    warnings = [],
    gatewayAnswers = true,
  }: Partial<{ setup: object; warnings: string[]; gatewayAnswers: boolean }> = {},
): Promise<Codex> {
  setVariables(context, { XDG_DATA_HOME: temporaryDirectory(context) });
  mkdirSync(codexFolder(), { recursive: true });
  writeFileSync(join(codexFolder(), "auth.json"), LOGIN);
  const directory = temporaryDirectory(context);
  mkdirSync(join(directory, "bin"));
  const command = join(directory, "bin/codex");
  const source = `#!${process.execPath}
const fs = require("node:fs");
const { CODEX_HOME: home } = process.env;
const [first, second, ...rest] = process.argv.slice(2);
if (first === "plugin" && second === "marketplace") {
  const { name, plugins } = JSON.parse(fs.readFileSync(rest[1] + "/.agents/plugins/marketplace.json", "utf8"));
  const found = plugins.map((plugin) => [plugin.name + "@" + name, rest[1] + "/" + plugin.source.path]);
  fs.writeFileSync(home + "/marketplace.json", JSON.stringify(Object.fromEntries(found)));
  process.exit();
}
if (first === "plugin") {
  const folder = JSON.parse(fs.readFileSync(home + "/marketplace.json", "utf8"))[rest[0]];
  JSON.parse(fs.readFileSync(folder + "/.claude-plugin/plugin.json", "utf8"));
  fs.mkdirSync(home + "/plugins/cache/" + rest[0], { recursive: true });
  process.exit();
}
const thread = "main";
const write = (message) => console.log(JSON.stringify(message));
const tell = (method, params) => write({ method, params: { threadId: thread, ...params } });
const say = (item, threadId = thread) => {
  const whole = { id: String(Math.random()), ...item };
  tell("item/started", { threadId, item: whole });
  tell("item/completed", { threadId, item: whole });
};
const requests = [];
const questions = new Map();
const ask = (method, params) => new Promise((resolve) => {
  const id = 1000 + questions.size;
  questions.set(id, resolve);
  write({ id, method, params: { threadId: thread, ...params } });
});
const end = (turn) => tell("turn/completed", { turn: { status: "completed", durationMs: 1500, error: null, ...turn } });
const answer = async (text) => { ${script} };
const cache = home + "/plugins/cache";
const plugins = fs.existsSync(cache) ? fs.readdirSync(cache) : [];
const results = {
  "thread/start": ({ model }) => ({ thread: { id: thread, cliVersion: "0.180.0" }, model, approvalPolicy: "on-request",
    activePermissionProfile: { id: ":workspace" }, ...${JSON.stringify(setup)} }),
  "account/rateLimits/read": () => {
    // As Codex does it, with a new file.
    if (fs.readFileSync(home + "/auth.json", "utf8") !== "old") return;
    fs.writeFileSync(home + "/auth.new", "renewed");
    fs.renameSync(home + "/auth.new", home + "/auth.json");
    const left = { cwd: home, detached: true, stdio: "ignore" };
    require("node:child_process").spawn("sleep", ["60"], left).unref();
  },
  "skills/list": () => ({ data: [{ errors: [], skills: plugins.map((pluginId) =>
    ({ name: pluginId.split("@")[0] + ":start-work", pluginId })) }] }),
  "hooks/list": () => ({ data: [{ errors: [], hooks: [], warnings: ${JSON.stringify(warnings)} }] }),
};
require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method, params, result, error } = JSON.parse(line);
  if (method === undefined) return questions.get(id)(result ?? error);
  requests.push({ method, params });
  if (id !== undefined) write({ id, result: results[method]?.(params) ?? {} });
  if (method === "turn/start") answer(params.input[0].text);
  if (method === "thread/compact/start") { say({ type: "contextCompaction" }); end(); }
}).on("close", () => process.exit());
`;
  writeFileSync(command, source, { mode: 0o755 });
  const gateway = join(directory, "openai.sock");
  const server = createServer((client) => {
    if (gatewayAnswers) client.end("from the gateway");
    else client.on("error", () => {}).resume();
  }).listen(gateway);
  context.after(() => server.close());
  return { command, version: "0.180.0", gateway };
}
