import type { App, OtherApp } from "./app.ts";
import { CODEX } from "./codex/advice.ts";

/** Every app but Claude Code. */
export const OTHER_APPS: OtherApp[] = [CODEX];

/** The app whose hook is src/before-command.ts. */
export const HOOKED_APP = CODEX.other;

/** `tad look` and `tad reviewer` are for the other apps. In Claude Code they answer as in Codex. */
const CLAUDE_CODE: App = {
  ...CODEX,
  repoRules: "CLAUDE.md",
  ownRules: "~/.claude/CLAUDE.md",
  otherTools: ", else `ListAgents` and `SendMessage`. One of them, never both.",
  other: null,
};

/** The app that TAD_APP names. Claude Code sets none, and an unknown one counts as none. */
export function findApp(name: string | undefined): App {
  return OTHER_APPS.find(({ other }) => other.name === name) ?? CLAUDE_CODE;
}
