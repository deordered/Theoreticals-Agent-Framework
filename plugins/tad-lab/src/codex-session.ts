/**
 * Stands between Lab and Codex, OpenAI's coding agent. It reads messages the way `claude -p` does,
 * passes them on to `codex app-server`, and tells what Codex does as Claude Code would. So a run
 * is timed, answered and scored the same way with both. Lab starts a copy of this file by itself.
 */
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { realpathSync, writeFileSync } from "node:fs";
import { type AddressInfo, connect, createServer } from "node:net";
import { join } from "node:path";
import { createInterface } from "node:readline";
// Only types can come from Lab's other files, because Lab starts a copy of this one alone.
import type { StreamEvent } from "./claude.ts";

export type SessionOptions = {
  /** The full path of the program. */
  codex: string;
  model: string;
  /** Codex's folder for this run, which is gone afterwards. */
  home: string;
  /** Lab's folder with the login, which the model mustn't see. */
  saved: string;
  /** What the model sees in place of the login. */
  emptyLogin: string;
  /** The socket of Lab's way to OpenAI. There is no other network here. */
  gateway: string;
  /** The user that Codex runs as. */
  userId: number;
};

/** What Codex or one of its helpers did, with only the fields that Lab reads. */
export type Item = {
  id: string;
  type: string;
  status?: string;
  text?: string;
  /** Only in a message that asks you something, while Codex works on. */
  questions?: object[] | null;
  command?: string;
  exitCode?: number | null;
  changes?: { path: string }[];
  /** What happened to a helper, and which model it has. */
  kind?: string;
  model?: string | null;
};

type TurnError = { message: string; codexErrorInfo?: ErrorKind | null };
/** A name, or a name with what the server said. */
type ErrorKind = string | { [name: string]: { httpStatusCode?: number | null } };
export type Turn = {
  id?: string;
  status: string;
  durationMs: number | null;
  error: TurnError | null;
};

/** A message of Codex: an answer has an `id`, news a `method`, and a question both. */
type Message = {
  id?: number;
  method?: string;
  params?: Params;
  result?: Answer;
  error?: { message: string };
};

type Params = {
  threadId?: string;
  item?: Item;
  turn?: Turn;
  /** What a question is about, and why it's asked. */
  command?: string;
  reason?: string;
  fromModel?: string;
  toModel?: string;
  tokenUsage?: { total: object };
  willRetry?: boolean;
  error?: TurnError;
};

type Answer = {
  thread?: { id: string; cliVersion: string };
  model?: string;
  approvalPolicy?: unknown;
  activePermissionProfile?: { id: string } | null;
  data?: {
    skills?: Part[];
    hooks?: Part[];
    errors: { message: string }[];
    warnings?: string[];
  }[];
};

/** A skill or a hook. */
type Part = { name?: string; pluginId?: string | null };

/** What Claude Code would print, with the tokens of every thread for the transcript. */
type Event = StreamEvent & { tokens?: object };

/** The line that TAD's hook puts before each command in Codex. The command itself comes after it. */
const LINE_OF_HOOK = /^\. '(?:[^'\n]|'\\'')*' \|\| exit\n/;

/** The command alone, as Claude Code would name it, without the shell that Codex starts it with. */
export function readCommand(started: string): string {
  const [, quoted] = started.match(/^\S+ -l?c (.*)$/s) ?? [];
  return (quoted === undefined ? started : unquote(quoted)).replace(LINE_OF_HOOK, "");
}

/** What a shell makes of one word: a mix of parts in single quotes, in double quotes and bare. */
function unquote(word: string): string {
  return word.replaceAll(
    /'([^']*)'|"((?:[^"\\]|\\.)*)"|\\(.)/gs,
    (_, single?: string, double?: string, bare?: string) =>
      single ?? double?.replaceAll(/\\([$`"\\])/g, "$1") ?? bare ?? "",
  );
}

/** What Claude Code would print once it begins. `helper` is the thread of the helper that does it. */
export function describeStart({ id, type, command = "" }: Item, helper: string | null): Event {
  if (type !== "commandExecution") return { type: "codex-started", subtype: type };
  const input = { command: readCommand(command) };
  const content = [{ type: "tool_use", id, name: "Bash", input }];
  return { type: "assistant", parent_tool_use_id: helper, message: { id, content } };
}

/** What Claude Code would print once it's done, apart from what its start has said. */
export function describeItem(item: Item, helper: string | null): Event[] {
  const { id, type, status, changes = [] } = item;
  const say = (content: object) => ({
    type: "assistant",
    parent_tool_use_id: helper,
    message: { id, content: [content] },
  });
  const call = (name: string, input: object, callId = id) =>
    say({ type: "tool_use", id: callId, name, input });
  switch (type) {
    case "agentMessage":
      return [say({ type: "text", text: item.text })];
    case "commandExecution": {
      const result = { type: "tool_result", tool_use_id: id, is_error: item.exitCode !== 0 };
      const end = { type: "user", parent_tool_use_id: helper, message: { content: [result] } };
      // One that was declined never ran.
      return [status === "declined" ? { ...end, permission_denials: [{ tool_use_id: id }] } : end];
    }
    case "fileChange":
      return status === "completed"
        ? changes.map(({ path }, index) => call("Edit", { file_path: path }, `${id}-${index}`))
        : [];
    case "subAgentActivity":
      return item.kind === "started" ? [call("Agent", {})] : [];
    case "contextCompaction":
      return [{ type: "system", subtype: "compact_boundary" }];
    default:
      return [];
  }
}

/** Errors that every other run would meet too, in Claude Code's words. */
function nameAccountError(error: TurnError | null): string | null {
  const kind = error?.codexErrorInfo ?? "";
  const [name = "", { httpStatusCode: status = null } = {}] =
    typeof kind === "string" ? [kind] : (Object.entries(kind)[0] ?? []);
  if (name === "unauthorized" || status === 401) return "authentication_failed";
  return /(?:usage|rate|spend)LimitExceeded$/i.test(name) || status === 429 ? "rate_limit" : null;
}

/** The turn's end, with what is known of the session until then. */
export function describeEnd(
  { status, durationMs, error }: Turn,
  about: { reply: string; models: string[]; uuid: string | undefined; tokens: object },
): Event[] {
  const { reply, models, uuid, tokens } = about;
  const isGood = status === "completed";
  const accountError = nameAccountError(error);
  return [
    ...(accountError === null
      ? []
      : [{ type: "assistant", error: accountError, message: { content: [] } }]),
    {
      type: "result",
      subtype: isGood ? "success" : "error_during_execution",
      is_error: !isGood,
      ...(isGood ? { result: reply } : { errors: [error?.message ?? `the turn was ${status}`] }),
      ...(durationMs !== null && { duration_ms: durationMs }),
      written_at: new Date().toISOString(),
      user_message_uuids: uuid === undefined ? [] : [uuid],
      modelUsage: Object.fromEntries(models.map((model) => [model, {}])),
      // It counts towards your plan at OpenAI, and Codex doesn't say for how much.
      total_cost_usd: 0,
      tokens,
    },
  ];
}

function print(event: object): void {
  console.log(JSON.stringify(event));
}

/** Codex can use a proxy at a port, but not at a socket. */
async function openPort(gateway: string): Promise<string> {
  const server = createServer((client) => {
    const target = connect(gateway);
    client.on("error", () => target.destroy());
    target.on("error", () => client.destroy());
    client.pipe(target).pipe(client);
  });
  server.unref().listen(0, "127.0.0.1");
  await once(server, "listening");
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

type ServerOptions = {
  proxy: string;
  home: string;
  /** Gets news and questions. */
  hear: (message: Message) => void;
  /** A command to start it with. */
  wrapper?: string[];
};

/** Codex's app server in `home`, with one line for each message both ways. */
async function startCodex(
  { codex, userId }: SessionOptions,
  { proxy, home, hear, wrapper = [] }: ServerOptions,
) {
  // As a user without the right to undo what hides the login.
  const asUser = ["--user", `--map-user=${userId}`, `--map-group=${userId}`];
  // And without a file of its memory after a crash, because that has the login.
  const command = [...wrapper, "prlimit", "--core=0:0", "unshare", ...asUser, codex, "app-server"];
  const server = spawn("env", command, {
    stdio: ["pipe", "pipe", "inherit"],
    env: {
      ...{ ...process.env, CODEX_HOME: home, NO_PROXY: "localhost,127.0.0.1" },
      ...{ HTTPS_PROXY: proxy, HTTP_PROXY: proxy },
    },
  });
  const ended = once(server, "close");
  const waiting = new Map<number, PromiseWithResolvers<Answer>>();
  let count = 0;
  const send = (message: object) => server.stdin.write(`${JSON.stringify(message)}\n`);
  const request = (method: string, params: object): Promise<Answer> => {
    count += 1;
    const answer = Promise.withResolvers<Answer>();
    waiting.set(count, answer);
    send({ id: count, method, params });
    return answer.promise;
  };
  const settle = ({ id = 0, result = {}, error }: Message) => {
    if (error === undefined) waiting.get(id)?.resolve(result);
    else waiting.get(id)?.reject(new Error(error.message));
    waiting.delete(id);
  };
  createInterface({ input: server.stdout }).on("line", (line) => {
    const message: Message = JSON.parse(line);
    if (message.method === undefined) settle(message);
    else hear(message);
  });
  // It ends by itself only when something is wrong.
  let isDone = false;
  server.on("close", (status) => {
    if (!isDone) process.exit(status || 1);
  });
  const stop = async () => {
    isDone = true;
    server.stdin.end();
    await ended;
  };

  await request("initialize", {
    clientInfo: { name: "tad-lab", title: "TAD Lab", version: "1" },
    capabilities: { experimentalApi: true },
  });
  send({ method: "initialized" });
  // It needs the login for this. Any trouble comes back with the first message.
  await request("account/rateLimits/read", {}).catch(() => {});
  return { send, request, stop };
}

/** Changes what every program here sees at a path. Only the session may do that. */
function mount(command: string, ...args: string[]): void {
  const { status, stderr } = spawnSync(command, args, { encoding: "utf8" });
  if (status !== 0) throw new Error(`Lab can't hide the login from the model: ${stderr}`);
}

/** A helper that has something to do begins with it within this time. */
const NEXT_TURN_MS = 1000;

async function main(options: SessionOptions): Promise<void> {
  const { model, home, saved, emptyLogin, gateway } = options;
  let mainThread: string | undefined;
  let reply = "";
  let questions: string[] = [];
  let uuid: string | undefined;
  let turnEnd = Promise.withResolvers<void>();
  let isAnswered = false;
  /** The turns of helpers that still work, and what they were just given to do. */
  const atWork = new Set<string>();
  /** That OpenAI is busy, while nothing else has happened since. */
  let retry: object | undefined;
  const models = new Set<string>();
  /** Models that Codex was asked for and didn't use. */
  const replaced = new Set<string>();
  const tokens = new Map<string, object>();

  function answer(id: number, method: string, { command, reason }: Params): void {
    // For the transcript: what ran outside Codex's sandbox, or was refused.
    print({ type: "codex-question", method, command, reason });
    if (method === "item/commandExecution/requestApproval") {
      send({ id, result: { decision: "accept" } });
    } else if (method === "item/fileChange/requestApproval") {
      // It's for a file outside the repo.
      send({ id, result: { decision: "decline" } });
    } else {
      send({ id, error: { code: -32601, message: `Lab doesn't answer ${method}` } });
    }
  }

  function hear(method: string, params: Params): void {
    const { threadId = "", item, turn, fromModel = "", toModel, tokenUsage } = params;
    const helper = threadId === mainThread ? null : threadId;
    retry = undefined;
    if (method === "item/started" && item) {
      print(describeStart(item, helper));
    } else if (method === "item/completed" && item) {
      if (helper === null && item.type === "agentMessage") {
        const { text = "" } = item;
        if (item.questions?.length) questions.push(text);
        else reply = text;
      }
      if (item.model) models.add(item.model);
      if (item.type === "subAgentActivity" && /^(?:started|interacted)$/.test(item.kind ?? "")) {
        // Codex can end its own turn before the helper's begins.
        startHelper(item.id);
        setTimeout(() => endHelper(item.id), NEXT_TURN_MS);
      }
      for (const event of describeItem(item, helper)) print(event);
    } else if (method === "model/rerouted" && toModel) {
      // Then Lab finds that another model did the case.
      if (helper === null) replaced.add(fromModel);
      models.add(toModel);
    } else if (method === "thread/tokenUsage/updated" && tokenUsage) {
      tokens.set(threadId, tokenUsage.total);
    } else if (method === "error" && params.willRetry) {
      const event = { type: "system", subtype: "api_retry", reason: params.error?.message };
      retry = event;
      print(event);
    } else if (method === "turn/started" && helper !== null && turn?.id) {
      startHelper(turn.id);
    } else if (method === "turn/completed" && helper !== null && turn?.id) {
      const { id } = turn;
      if (nameAccountError(turn.error) !== null) {
        // No other run could go on either, so this one can't count.
        for (const event of describeAll(turn)) print(event);
        process.exit(1);
      }
      setTimeout(() => endHelper(id), NEXT_TURN_MS);
    } else if (method === "turn/completed" && turn) {
      for (const event of describeAll(turn)) print(event);
      isAnswered = true;
      // While a helper works, Lab waits with its next message.
      turnEnd.resolve();
    }
  }

  function startHelper(id: string): void {
    atWork.add(id);
    print({ ...aboutHelper(id), subtype: "task_started" });
  }

  function endHelper(id: string): void {
    atWork.delete(id);
    print({ ...aboutHelper(id), subtype: "task_notification" });
    // This comes late, and Lab needs to know what Codex itself is waiting for.
    if (retry) print(retry);
    if (!isAnswered || atWork.size > 0) return;
    // Codex doesn't go on by itself, so this result only says that all work is done.
    const nothing = { status: "completed", durationMs: 0, error: null };
    for (const event of describeAll(nothing, { reply: "", uuid: undefined })) {
      print({ ...event, origin: { kind: "task-notification" } });
    }
  }

  function aboutHelper(id: string) {
    return { type: "system", task_type: "local_agent", task_id: id };
  }

  function describeAll(
    turn: Turn,
    said = { reply: [...questions, reply].join("\n\n"), uuid },
  ): Event[] {
    return describeEnd(turn, {
      ...said,
      models: [...models].filter((model) => !replaced.has(model)),
      tokens: Object.fromEntries(tokens),
    });
  }

  // Lab does this when the time is up. The result says what ran until then.
  process.on("SIGINT", () => {
    const turn = { status: "interrupted", durationMs: null, error: null };
    for (const event of describeAll(turn)) print(event);
    process.exit(130);
  });
  const proxy = await openPort(gateway);
  // Codex renews an old login and saves it as a new file. That only lasts in Lab's own folder. The
  // kernel ends what this Codex has started with it, so nothing keeps that folder open.
  const wrapper = ["unshare", "--pid", "--fork"];
  const first = await startCodex(options, { proxy, home: saved, hear: () => {}, wrapper });
  await first.stop();
  const login = join(home, "auth.json");
  writeFileSync(login, "");
  mount("mount", "--bind", join(saved, "auth.json"), login);
  mount("umount", saved);
  const { send, request, stop } = await startCodex(options, {
    ...{ proxy, home },
    hear({ id, method = "", params = {} }) {
      if (id === undefined) hear(method, params);
      else answer(id, method, params);
    },
  });
  // Codex knows it by now. An approved command runs outside its sandbox and could read the file.
  mount("mount", "--bind", emptyLogin, login);
  const cwd = process.cwd();
  const started = await request("thread/start", {
    ...{ cwd, model, ephemeral: true, approvalPolicy: "on-request", approvalsReviewer: "user" },
    // Lab chose the plugin and its hooks, so nobody has to look at them first.
    config: { bypass_hook_trust: true },
  });
  const { thread, activePermissionProfile: profile } = started;
  mainThread = thread?.id;
  if (started.model) models.add(started.model);
  const list = async (method: string) => request(method, { cwds: [cwd] });
  const skills = (await list("skills/list")).data ?? [];
  const hooks = (await list("hooks/list")).data ?? [];
  const parts = [...skills, ...hooks].flatMap((entry) => [
    ...(entry.skills ?? []),
    ...(entry.hooks ?? []),
  ]);
  const plugins = new Set(parts.flatMap(({ pluginId }) => pluginId ?? []));
  print({
    type: "system",
    subtype: "init",
    claude_code_version: thread?.cliVersion,
    slash_commands: skills.flatMap((entry) => (entry.skills ?? []).map(({ name }) => name)),
    // Codex loads nothing else of a plugin, so one with neither isn't there.
    plugins: [...plugins].map((name) => ({ name })),
    plugin_errors: [...skills, ...hooks].flatMap(({ errors, warnings = [] }) => [
      ...errors,
      ...warnings.map((message) => ({ message })),
    ]),
    sandbox_enabled: profile?.id === ":workspace" && started.approvalPolicy === "on-request",
  });

  for await (const line of createInterface({ input: process.stdin })) {
    const { message, uuid: sent } = JSON.parse(line);
    uuid = sent;
    reply = "";
    questions = [];
    isAnswered = false;
    turnEnd = Promise.withResolvers();
    if (message.content === "/compact") {
      await request("thread/compact/start", { threadId: mainThread });
    } else {
      const input = [{ type: "text", text: message.content }];
      await request("turn/start", { threadId: mainThread, input });
    }
    await turnEnd.promise;
  }
  await stop();
  // Something that a command left running can still use the way to OpenAI.
  process.exit(0);
}

if (process.argv[1] && realpathSync(process.argv[1]) === import.meta.filename) {
  try {
    await main(JSON.parse(process.argv[2] ?? ""));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
