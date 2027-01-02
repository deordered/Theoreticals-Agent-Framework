import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

export const request = (id: number, method: string, params: unknown = {}) =>
  JSON.stringify({ jsonrpc: "2.0", id, method, params });

/** Runs an MCP server as Claude Code does, sends it the lines, and returns its answers. */
export function talkTo(
  command: string,
  args: string[],
  env: Record<string, string>,
  lines: string[],
): unknown[] {
  const { stdout, stderr, status } = spawnSync(command, args, {
    input: `${lines.join("\n")}\n`,
    encoding: "utf8",
    env,
    timeout: 60_000,
  });
  assert.deepEqual({ stderr, status }, { stderr: "", status: 0 });
  return stdout
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}
