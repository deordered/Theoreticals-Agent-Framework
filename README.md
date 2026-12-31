<h1>
  <picture>
    <source media="(max-width: 1011px) and (prefers-color-scheme:dark)" srcset="docs/brand/cover-phone-dark.svg">
    <source media="(max-width: 1011px)" srcset="docs/brand/cover-phone-light.svg">
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/cover-wide-dark.svg">
    <img src="docs/brand/cover-wide-light.svg" alt="Theoreticals Agentic Development (TAD). Answer first. Reviewed where it counts. You decide. An example of TAD's answer, not a real result: review done. Stage: sign-in limit. Tests: 26 of 26 pass. Commit: waits for your yes.">
  </picture>
</h1>

**Theoreticals Agentic Development (TAD) is a Claude Code plugin with one command.** It starts new work or finishes half-done work, also what another workflow left behind.

[Install](#install) · [What you see](#what-you-see) · [Settings](#settings) · [Results](#results) · [TAD&nbsp;Lab](plugins/tad-lab/README.md)

## How it works

<p>
  <picture>
    <source media="(max-width: 1011px) and (prefers-color-scheme:dark)" srcset="docs/brand/how-it-works-phone-dark.svg">
    <source media="(max-width: 1011px)" srcset="docs/brand/how-it-works-phone-light.svg">
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/how-it-works-wide-dark.svg">
    <img src="docs/brand/how-it-works-wide-light.svg" alt="A small change takes three steps: you ask; Claude tests, changes and checks; you get the answer. A change that can do lasting harm takes four: you ask; you get the tested answer; Opus reviews; you decide.">
  </picture>
</p>

Only changes that can do lasting harm wait for a review: those that move money, change stored data, or decide who can sign in, see or do what.

- **Answer first.** You get the tested answer before the review, which runs in the background.
- **Careful where it counts.** Claude doesn't commit such a change, deploy it or use it on real data before a review and your yes.
- **Checked.** Once you've set it up, Claude can't commit code by mistake that didn't pass your repo's own checks.
- **Always clear.** Each change ends with one table: what's running, what comes next, what's done, and whose turn it is.

The price: TAD is slower than plain Claude and costs about three times as much. [Our results](#results) say how much, and which of our own limits it misses.

It's an alternative to workflow plugins such as [Superpowers](https://github.com/obra/superpowers), not an add-on.

## Install

You need [Claude Code](https://code.claude.com/docs) 2.1.358 or later, Node 24 or later, and git. In your terminal:

```sh
claude plugin marketplace add deordered/Theoreticals-Agentic-Development
claude plugin install tad@tad
```

Then start a new session in your repo and type `/tad:start-work`, with what you want.

To update TAD later, run both, in this order. Then start a new session, or end an open one and resume it once:

```sh
claude plugin marketplace update tad
claude plugin update tad@tad
```

### Switch on the task list

TAD shows the steps of bigger work, and what waits for you, in Claude Code's own task list. With newer models, such as Sonnet 5.6, [that list is usually off](https://code.claude.com/docs/en/tools-reference#task-tool-availability). To switch it on, put this in `~/.claude/settings.json`:

```json
{ "env": { "CLAUDE_CODE_ENABLE_TODO_TOOLS": "1" } }
```

If that file already has settings, add only the `"env": { … }` part, with a comma between it and its neighbours. If it already has an `"env"`, add only `"CLAUDE_CODE_ENABLE_TODO_TOOLS": "1"` inside it.

For one repo only, use its `.claude/settings.local.json`, and keep that file out of git. Without the list, TAD works too: the table at the end of its answers names every open step.

### Where it runs

| Where | Tried? |
|---|---|
| Claude Code in a terminal | Yes, version 2.1.358 |
| T3 Code | Yes, version 0.1.18. With the list switched on, its desktop and web app show TAD's tasks too. Its mobile app doesn't, as of 31 December 2026 |
| `claude -p`, where no dialog can open | Yes. TAD asks in plain text and waits for your next message |
| Claude Code's desktop app, web app and editor extensions | Not yet |
| Codex | Not made for it: no commit guard there. Is TAD in your Codex already? [Update or remove it](SECURITY.md#tad-in-codex) |

TAD is made for Linux, macOS and WSL2. On macOS, its tests pass, but we haven't used it there yet.

## What you see

**A small change.** You type:

```text
/tad:start-work The empty cart shows no total. Show $0.00 and commit
```

The answer ends like this:

> The empty cart now shows $0.00, and a new test covers it.
>
> | Status | Task | Whose turn |
> |---|---|---|
> | Next | Bring it into `main`: `git switch main && git merge empty-cart-total` | You |
> | Done | Empty cart shows $0.00: committed on `empty-cart-total`; checked, not reviewed | – |

On your default branch, Claude makes a new branch first, unless you ask it to stay. With the guard on, that needs [`allowDefaultBranch`](#settings). Merging is up to you.

**A risky change.** You type:

```text
/tad:start-work Allow 10 failed sign-ins instead of 3, and commit
```

You get the tested answer first, while the review runs:

> The limit is now 10, and the tests pass. The risk: someone guessing a password gets seven more tries. It isn't committed yet.
>
> | Status | Task | Whose turn |
> |---|---|---|
> | Now | Sign-in limit of 10: not committed, review running | Reviewer |
> | Next | Repair what the review finds | Claude |
> | Next | Decide whether to commit | You |

When the review is in, Claude triggers each fault it names. It repairs what it could trigger and has the repair reviewed, or recommends fixing it first. After that, it repairs only lasting harm and what a repair broke, at most three rounds. Then it asks whether to commit, and names what it found and what it left.

Without "and commit", no review starts yet, and Claude names the risk. Once you want to commit, deploy or use real data, one review covers everything that waits. If you commit it yourself, no review happens.

## What it does with your work

| Work | What happens |
|---|---|
| A question | Just the answer |
| "Where do things stand?" | Just that table: now, next and everything that's done. It changes nothing |
| One step | Test, change, checks, and a commit if you asked for one |
| One step that can do lasting harm | The same, but uncommitted until a review and your yes |
| Bigger work | A plan first, then a task per step, and one review at the end |
| Half-done work | Tests what's called done, repairs that first, finishes the rest, and ticks it off in the plan's own file |

- Type `/tad:start-work` alone to go on with what's half done. Only you can start the command.
- For bigger work, TAD writes one plan in `docs/plans/`, for an agent that knows nothing else. Small changes get no file.
- Your efficient model builds planned work, and your strongest one reviews. In Claude Code, that's Sonnet and Opus. Say so if you want another builder.
- Your `CLAUDE.md` wins over TAD's rules. But no file can approve pushing, deploying, deleting or work outside the repo. Only you can.
- TAD also finishes what another workflow left, in that plan's own file. We tried it with Superpowers and Spec Kit, not yet with OpenSpec. If the other plugin is still on, TAD's rules come first.

## Settings

To have commits guarded, put `.claude/tad.json` in your repo and commit it. TAD offers to write it for you.

```json
{ "checks": ["npm test"] }
```

| Setting | What it's for |
|---|---|
| `checks` | Commands that must pass, in order. Required |
| `documents` | Files that need no checks. Without it: `["**/*.md", "docs/**"]` |
| `allowDefaultBranch` | `true` lets Claude commit on your default branch. Without it: `false` |

Never put secrets in this file. **Without it, no commit is guarded.** Claude still runs your repo's checks, but nothing enforces that.

## The commit guard and its limits

Claude runs `tad check`, which runs your checks and remembers exactly which files passed. When Claude commits anything else, or commits on the default branch, git refuses.

The guard stops mistakes, not intent:

- It checks Claude's commits. Yours in a terminal aren't checked; those you type with `!` in Claude Code may be.
- It doesn't check `merge`, `rebase`, `cherry-pick` or `revert`.
- If you commit only some of the changed files, the checks ran on all of them together.
- Commands that change and commit at once, such as `npm version`, are refused.
- In PowerShell, Claude's commits are refused in repos with settings.
- Before git 2.54, it misses a commit when the command starts outside the repo, such as `cd repo && git commit`. Install git hooks, such as those of `pre-commit` or Git LFS, in your own terminal.

Before a change, Claude also runs its new test with `tad fails <command>`: a test that passes already proves nothing.

Claude Code may ask you before it runs either. In a repo you trust, you can always allow `Bash(tad check)`: it runs the commands in `.claude/tad.json`, also after that file changes. Claude Code may still ask when other commands run beside it. Don't always allow `tad fails`: it runs any command it's given.

## What isn't reviewed

A small change without lasting harm is tested, not reviewed, and so is a price or discount. The status then says "checked, not reviewed", or "unchecked" if no check ran. A rare mistake that no test catches can slip through. A review can miss things too.

## Results

**TAD 0.1.4 misses both of our speed limits, and costs about three times as much as plain Claude.** We tested seven tasks in small invented projects, with TAD and with plain Claude, on the same day. Five tasks ran three times per side, two once.

| | Plain Claude | TAD |
|---|---|---|
| Runs with full marks | 14 of 17 | 14 of 17 |
| Middle time until the answer | 12.3 s | 19.8 s |
| Middle time for all work, with reviews | 12.3 s | 84.9 s |
| Average cost per task | $0.16 | $0.52 |

Compared task by task, the middle one took 1.61 times as long with TAD. Our limit is 1.25. A small discount took twice as long. So few runs show large differences only.

We also planted 45 faults in finished changes, and TAD's reviewer found each one every time. In all three long sessions, it reported the crash that our test looks for, and TAD repaired it. With 0.1.3, it often kept quiet about that one. It still leaves some crashes out. We don't claim that TAD gives better code or is faster than Superpowers.

[All results](docs/lab/tad-0.1.4.md), those of [0.1.3](docs/lab/tad-0.1.3.md), [0.1.2](docs/lab/tad-0.1.2.md), [0.1.1](docs/lab/tad-0.1.1.md) and [0.1.0](docs/lab/tad-0.1.0.md), and [earlier tests of plain Claude](docs/lab).

TAD Lab made these numbers. Use it on TAD or on [your own plugin](plugins/tad-lab/README.md). It runs on Linux and WSL2.

## Switch off or uninstall

```sh
claude plugin disable tad@tad
claude plugin uninstall tad@tad
claude plugin marketplace remove tad
```

The first switches TAD off (`enable` brings it back), the others remove it. After either, start new Claude Code sessions; in those from before, also when resumed, the guard stays on. Your repo keeps working; you can delete `.claude/tad.json`.

## Good to know

TAD itself sends nothing anywhere. [Changes](CHANGELOG.md), [contributing](CONTRIBUTING.md), [security](SECURITY.md), [work by others](THIRD-PARTY.md).

## About Theoreticals

**Intelligence, Engineered.** Theoreticals AI is an AI and software company. We research and build AI, and engineer world-class software around it.

Theoreticals is a company registered in Erbil, Kurdistan Region, Iraq, trading as Theoreticals AI. [theoreticals.ai](https://theoreticals.ai), [hello@theoreticals.ai](mailto:hello@theoreticals.ai)

Code and text are under the [MIT licence](LICENSE). The Theoreticals and TAD names and logos stay the company's.
