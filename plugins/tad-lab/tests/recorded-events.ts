import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { StreamEvent } from "../src/claude.ts";

/** A real session, cut down to what Lab reads. Its repo was at /repo. */
export function recordedEvents(name: "dialog" | "plan-mode"): StreamEvent[] {
  const file = join(import.meta.dirname, "events", `${name}.jsonl`);
  return readFileSync(file, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
}

export function toolCall(id: string, name: string, input: unknown): StreamEvent {
  return { type: "assistant", message: { content: [{ type: "tool_use", id, name, input }] } };
}
