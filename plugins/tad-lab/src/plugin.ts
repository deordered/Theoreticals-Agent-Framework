/** Reads a plugin to test, and refuses what Lab can't test fairly before any money is spent. */
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

export type Plugin = { name: string; version: string | null; directory: string };

/** The arm of Claude without a plugin. */
export const PLAIN = "plain";
const MANIFEST = ".claude-plugin/plugin.json";
/** Becomes the name of an arm, of folders and of files. */
const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/i;
const LONGEST_NAME = 64;
/** Where a plugin can declare servers: a field of its manifest, and a file that is always read. */
const SERVERS = [
  { kind: "MCP servers", field: "mcpServers", file: ".mcp.json" },
  { kind: "a language server", field: "lspServers", file: ".lsp.json" },
];

export function readPlugin(folder: string): Plugin {
  const directory = resolve(folder);
  if (!existsSync(directory)) throw new Error(`there is no folder ${directory}`);
  const file = join(directory, MANIFEST);
  if (!existsSync(file)) {
    throw new Error(`Lab needs a ${MANIFEST} in ${directory}, and there is none`);
  }
  const manifest = readManifest(file);
  const { name, version } = manifest;
  if (typeof name !== "string" || !NAME.test(name) || name.length > LONGEST_NAME) {
    const rule = `its name must be up to ${LONGEST_NAME} letters, digits and hyphens, such as "my-plugin"`;
    throw new Error(`${file}: ${rule}, not ${JSON.stringify(name)}`);
  }
  if (name === PLAIN) {
    throw new Error(`a plugin can't be called ${name}, Lab's name for Claude without a plugin`);
  }
  const servers = SERVERS.find(
    ({ field, file }) =>
      hasEntries(manifest[field]) || hasServersFile(join(directory, file), field),
  );
  if (servers) {
    throw new Error(
      `${name} has ${servers.kind}, which Lab can't start yet. Without that part the result would be about another plugin`,
    );
  }
  return { name, version: typeof version === "string" ? version : null, directory };
}

function readManifest(file: string): { [field: string]: unknown } {
  try {
    return JSON.parse(readFileSync(file, "utf8")) ?? {};
  } catch (error) {
    const problem = error instanceof SyntaxError ? "isn't valid JSON" : "can't be read";
    throw new Error(`${file} ${problem}: ${error instanceof Error ? error.message : error}`);
  }
}

/** Claude Code reads this file as well, whatever the manifest says. It can have a heading. */
function hasServersFile(file: string, heading: string): boolean {
  if (!existsSync(file)) return false;
  try {
    const content = JSON.parse(readFileSync(file, "utf8"));
    return hasEntries(content?.[heading] ?? content);
  } catch {
    return true; // It was meant to hold some.
  }
}

/** Servers, a list of them, or the path of a file or bundle that holds them. */
function hasEntries(servers: unknown): boolean {
  return Object.keys(servers ?? {}).length > 0;
}

/** A helper that a plugin has for Claude, in a file of its folder `agents`. */
export type Agent = {
  /** As Claude Code knows it, such as "my-plugin:reviewer". */
  name: string;
  tools: string[];
  /** What its file tells it. */
  instructions: string;
};

export function readAgent({ name: plugin, directory }: Plugin, name: string): Agent {
  const file = join(directory, "agents", `${name}.md`);
  if (!existsSync(file)) throw new Error(`${plugin} has no agent ${name}: ${file} isn't there`);
  const [, heading = "", instructions = ""] =
    readFileSync(file, "utf8").match(/^---\n(.*?)\n---\n(.*)$/s) ?? [];
  const tools = heading.match(/^tools: *(.+)$/m)?.[1]?.split(/, */) ?? [];
  if (tools.length === 0)
    throw new Error(`${file} has to name its tools, as in "tools: Read, Bash"`);
  return { name: `${plugin}:${name}`, tools, instructions: instructions.trim() };
}
