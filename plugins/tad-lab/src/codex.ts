/** Starts Codex, OpenAI's coding agent, shut off from your files, your programs and your own Codex. */
import { spawnSync } from "node:child_process";
import {
  closeSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, isAbsolute, join } from "node:path";
import type { LabCase } from "./case.ts";
import type { StreamEvent } from "./claude.ts";
import type { SessionOptions } from "./codex-session.ts";
import { findStart, LastingProblem, type SetupProblem } from "./find-setup-problem.ts";
import { openGateway } from "./gateway.ts";
import { findPrograms, OWN_PATH } from "./programs.ts";
import type { StartingRepo } from "./project.ts";
import { claim } from "./results-file.ts";
import type { Arm } from "./run-case.ts";
import { closedFolders, copyPlugins, prepareRepo, type RunSetup } from "./run-setup.ts";

export type Codex = {
  /** The full path of the program. */
  command: string;
  version: string;
  /** The socket that leads to OpenAI, and nowhere else. */
  gateway: string;
};

/** Holds your sign-in for Lab. A run gets a folder of its own in its place, with only the login. */
export function codexFolder(): string {
  const { XDG_DATA_HOME: data = "" } = process.env;
  return join(isAbsolute(data) ? data : join(homedir(), ".local/share"), "tad-lab/codex");
}

const LOGIN = "auth.json";

/** Below 1, a program can read the memory of your other programs. Codex keeps the login there. */
const PTRACE_SCOPE = "/proc/sys/kernel/yama/ptrace_scope";

/** Finds what is missing before anything runs. `folder` is for the socket. */
export async function prepareCodex(
  folder: string,
  ptraceScope = PTRACE_SCOPE,
  path = OWN_PATH,
): Promise<Codex> {
  const command = findCodex(path);
  if (!existsSync(ptraceScope) || Number(readFileSync(ptraceScope, "utf8")) < 1) {
    throw new Error(
      "a command of the model could read the login from Codex's memory here. Lab needs a Linux kernel with Yama, set with: sudo sysctl kernel.yama.ptrace_scope=1",
    );
  }
  const home = codexFolder();
  mkdirSync(home, { recursive: true, mode: 0o700 });
  // Lab empties this folder, and a link could lead to your own Codex.
  if ([home, dirname(home)].some((folder) => lstatSync(folder).isSymbolicLink())) {
    throw new Error(`${home} has to be a folder of Lab's own, not a link`);
  }
  await claim(home, "another Lab is running Codex. Wait for it to end");
  if (!existsSync(join(home, LOGIN))) {
    // They also say where the login goes.
    writeSettings(home);
    throw new Error(
      `Lab's Codex isn't signed in yet. Its sign-in is its own, so your Codex stays as it is:\n  ${describeSignIn(command)}`,
    );
  }
  const [version] = runCodex(command, ["--version"]).match(/\d+\.\d+\.\d+\S*/) ?? [];
  if (version === undefined) throw new Error("codex didn't say which version it is");
  const gateway = join(folder, "openai.sock");
  await openGateway(gateway);
  return { command, version, gateway };
}

/** The command to type for it. */
export function describeSignIn(command: string): string {
  return `CODEX_HOME=${codexFolder()} ${command} login`;
}

/** The program itself. Scripts of the same name start it with settings of their own. */
function findCodex(searched: string): string {
  const file = searched
    .split(delimiter)
    .map((folder) => join(folder, "codex"))
    .find((path) => existsSync(path) && isProgram(path));
  if (file === undefined) {
    throw new Error("Lab needs Codex as a program of its own on your PATH, not as a script");
  }
  return realpathSync(file);
}

function isProgram(file: string): boolean {
  const start = Buffer.alloc(4);
  const opened = openSync(file, "r");
  readSync(opened, start);
  closeSync(opened);
  return start.toString("latin1") === "\x7fELF";
}

/** Runs a command of Codex that needs no model. */
function runCodex(command: string, args: string[]): string {
  const { PATH, LANG } = process.env;
  const env = { PATH, LANG, HOME: homedir(), CODEX_HOME: codexFolder() };
  const options = { cwd: "/", env, encoding: "utf8", timeout: 60_000 } as const;
  const { status, stdout, stderr, error } = spawnSync(command, args, options);
  if (status === 0) return stdout;
  throw new Error(`codex ${args.join(" ")} failed: ${error?.message ?? stderr.trim()}`);
}

/** All that isn't about writing code in a repo. Some of it acts in your account at OpenAI. */
const UNWANTED_FEATURES = [
  ...["apps", "browser_use", "browser_use_external", "computer_use", "image_generation"],
  ...["in_app_browser", "daemon_auto_start", "daemon_updates"],
];

/** Codex's own way of working, without what isn't about the repo. */
function writeSettings(home: string): void {
  const settings = `cli_auth_credentials_store = "file"
check_for_update_on_startup = false
default_permissions = ":workspace"
web_search = "disabled"

[analytics]
enabled = false

[features]
${UNWANTED_FEATURES.map((name) => `${name} = false`).join("\n")}

[history]
persistence = "none"
`;
  writeFileSync(join(home, "config.toml"), settings);
}

/** Read once, so editing it meanwhile changes no run. */
const SESSION = readFileSync(join(import.meta.dirname, "codex-session.ts"), "utf8");
const MARKETPLACE = "lab";

/** Puts everything a run needs in `folder` and in Codex's own folder, where only one run fits. */
export async function setUpCodexRun(
  folder: string,
  labCase: LabCase & StartingRepo,
  arm: Arm,
  { codex, model }: { codex: Codex; model: string },
): Promise<RunSetup> {
  const { command, gateway } = codex;
  const repo = join(folder, labCase.project);
  const firstCommit = await prepareRepo(repo, labCase);
  const home = codexFolder();
  for (const name of readdirSync(home).filter((name) => name !== LOGIN)) {
    rmSync(join(home, name), { recursive: true, force: true });
  }
  writeSettings(home);
  const pluginDirectories = copyPlugins(folder, arm);
  if (pluginDirectories.length > 0) installPlugin(command, folder, arm.name);

  const session = join(folder, "codex-session.mts");
  writeFileSync(session, SESSION);
  const emptyLogin = join(folder, "no-login.json");
  writeFileSync(emptyLogin, "{}");
  // There's nothing else in /run here, and Codex wants no folder in /tmp.
  const saved = "/run/tad-lab-codex";
  const options: SessionOptions = {
    ...{ codex: command, model, home, saved, emptyLogin, gateway },
    userId: process.getuid?.() ?? 0,
  };
  const { LANG = "C.UTF-8" } = process.env;
  const { path, folders } = findPrograms();
  const shown = [...folders, ...filesOf(command), session, emptyLogin, gateway];
  const settings = join(home, "config.toml");
  const plugins = join(home, "plugins/cache");
  return {
    repo,
    firstCommit,
    pluginDirectories,
    command: "bwrap",
    args: [
      ...["--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc"],
      ...findClosed(labCase).flatMap((closed) => ["--tmpfs", closed]),
      ...shown.flatMap((path) => ["--ro-bind", path, path]),
      // What a run leaves in Codex's folder must be gone when you sign in again: some of it says
      // where the login goes. The session needs Lab's own folder only before the model starts.
      ...["--bind", home, saved, "--tmpfs", home, "--ro-bind", settings, settings],
      // Hooks run outside Codex's sandbox, so a run mustn't be able to change them.
      ...(existsSync(plugins) ? ["--ro-bind", plugins, plugins] : []),
      ...["--bind", repo, repo, "--chdir", repo],
      ...["--unshare-net", "--unshare-pid", "--unshare-ipc", "--die-with-parent"],
      // What the session needs to hide the login. Codex itself doesn't get these rights.
      ...["--unshare-user", "--uid", "0", "--gid", "0"],
      ...["--cap-add", "CAP_SYS_ADMIN", "--cap-add", "CAP_SETFCAP"],
      "--clearenv",
      ...Object.entries({
        ...{ PATH: path, HOME: homedir(), CODEX_HOME: home, TMPDIR: "/tmp" },
        ...{ LANG, GIT_CONFIG_NOSYSTEM: "1" },
      }).flatMap(([name, value]) => ["--setenv", name, value]),
      ...[process.execPath, session, JSON.stringify(options)],
    ],
    variables: {},
  };
}

/** Codex's own files, and nothing that was installed next to them. */
function filesOf(command: string): string[] {
  const bin = dirname(command);
  if (existsSync(join(bin, "../codex-package.json"))) return [dirname(bin)];
  const names = readdirSync(bin).filter((name) => name.startsWith("codex"));
  return names.map((name) => join(bin, name));
}

/** What a run can't see. The outer folders come first. */
function findClosed(labCase: LabCase): string[] {
  const real = closedFolders(labCase)
    .filter(existsSync)
    .map((folder) => realpathSync(folder));
  return [...new Set(real)].sort((a, b) => a.length - b.length);
}

/** The way a user would, from a marketplace that has nothing else. */
function installPlugin(command: string, folder: string, name: string): void {
  const plugins = join(folder, "plugins");
  mkdirSync(join(plugins, ".agents/plugins"), { recursive: true });
  const entry = {
    ...{ name, category: "Productivity", source: { source: "local", path: "./0" } },
    policy: { installation: "AVAILABLE", authentication: "ON_INSTALL" },
  };
  const file = join(plugins, ".agents/plugins/marketplace.json");
  writeFileSync(file, JSON.stringify({ name: MARKETPLACE, plugins: [entry] }));
  try {
    runCodex(command, ["plugin", "marketplace", "add", plugins]);
    runCodex(command, ["plugin", "add", `${name}@${MARKETPLACE}`]);
  } catch (error) {
    throw new LastingProblem(error instanceof Error ? error.message : String(error));
  }
}

/** Compares the set-up that the session reports at its start with the one Lab asked for. */
export function findCodexProblem(
  events: StreamEvent[],
  { name, pluginDirectories, firstCommand }: Arm,
  codexVersion: string,
): SetupProblem | null {
  const start = findStart(events);
  if (!start) return { reason: "codex didn't say how it was set up", isLasting: false };
  const { claude_code_version: version, plugin_errors: errors = [], plugins = [] } = start;
  const { slash_commands: commands = [], sandbox_enabled: isSafe } = start;
  const lasting = (reason: string) => ({ reason, isLasting: true });
  if (version !== codexVersion) {
    return lasting(
      `the run was on Codex ${version ?? "of an unknown version"}, not ${codexVersion}`,
    );
  }
  if (errors.length > 0) {
    const reasons = errors.map(({ message }) => message).join("; ");
    return lasting(`Codex couldn't load the whole plugin: ${reasons}`);
  }
  const expected = pluginDirectories.length > 0 ? `${name}@${MARKETPLACE}` : "none";
  const loaded = plugins.map((plugin) => plugin.name).join(", ") || "none";
  if (loaded !== expected) {
    return lasting(`the wrong plugins were loaded: ${loaded}, not ${expected}`);
  }
  const [command] = firstCommand?.split(/\s/) ?? [];
  if (command !== undefined && !commands.includes(command.slice(1))) {
    return lasting(
      `there's no command ${command} in ${name}. If you mistyped it, start over with another --out`,
    );
  }
  return isSafe ? null : lasting("Codex's sandbox was off");
}
