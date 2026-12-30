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

Only changes that can do lasting harm wait for a review: those that move money, change stored data, or decide who can sign in, see or do what. The review starts once you want the change committed, deployed or used on real data.

- **Answer first.** The answer doesn't wait for a review, which runs in the background. But TAD is slower than plain Claude. In our test of version 0.1.2, its answer took 1.51 times as long on the middle task. TAD misses both of [our speed limits](docs/lab/tad-0.1.2.md). It also cost almost twice as much.
- **Careful where it counts.** Claude doesn't commit such a change, deploy it or use it on real data before a review in the background and your yes. Changes that wait together share one review.
- **Checked.** Once you've set it up, Claude can't commit code by mistake that didn't pass your repo's own checks.

It's an alternative to workflow plugins such as [Superpowers](https://github.com/obra/superpowers), not an add-on.

## Install

You need [Claude Code](https://code.claude.com/docs) 2.1.358 or later, Node 24 or later, and git. In your terminal:

```sh
claude plugin marketplace add deordered/Theoreticals-Agentic-Development
claude plugin install tad@tad
```

**Switch on the task list.** TAD shows the steps of bigger work, and what waits for you, in Claude Code's own task list. With newer models, such as Sonnet 5.6, [that list is usually off](https://code.claude.com/docs/en/tools-reference#task-tool-availability) until you switch it on. If you have no `~/.claude/settings.json` yet, create it with this:

```json
{ "env": { "CLAUDE_CODE_ENABLE_TODO_TOOLS": "1" } }
```

If the file already has settings, add only the `"env": { … }` part inside its outer braces, with a comma between it and its neighbours. If it already has an `"env"`, add only `"CLAUDE_CODE_ENABLE_TODO_TOOLS": "1"` inside that.

For one repo only, use that repo's `.claude/settings.local.json` and keep that file out of git. In `.claude/settings.json`, it applies to everyone who works in the repo.

TAD works without the list too. It then says in its answer which step it's at, and names this switch once per session when it would have used the list.

Then start a new session in your repo.

To update TAD later, run both, in this order:

```sh
claude plugin marketplace update tad
claude plugin update tad@tad
```

Then start a new session. To go on with one that was open, end it and resume it once.

### Where it runs

| Where | Tried? |
|---|---|
| Claude Code in a terminal | Yes, version 2.1.358 |
| T3 Code | Yes, version 0.1.18. With the list switched on, TAD's tasks reach T3 Code too |
| `claude -p`, where no dialog can open | Yes. TAD asks in plain text and waits for your next message |
| Claude Code's desktop app, web app and editor extensions | Not yet |

## What you see

**A small change.** You type:

```text
/tad:start-work The empty cart shows no total. Show $0.00 and commit
```

On your default branch, Claude makes a new branch first, unless you ask it to stay (that needs `allowDefaultBranch`). On a branch of your own, it stays there. Merging is up to you. The answer ends like this:

> The empty cart now shows $0.00, and a new test covers it.
>
> | Stage | Status | Whose turn |
> |---|---|---|
> | Empty cart | Committed on `empty-cart-total`; checked, not reviewed | Yours |
>
> Next: `git switch main && git merge empty-cart-total`

**A risky change.** You type:

```text
/tad:start-work Allow 10 failed sign-ins instead of 3, and commit
```

You get the tested answer first, while the review runs:

> The limit is now 10, and the tests pass. The risk: someone guessing a password gets seven more tries. It isn't committed yet.
>
> | Stage | Status | Whose turn |
> |---|---|---|
> | Sign-in limit | Not committed, review running | Reviewer |
>
> Next: nothing, the review comes by itself.

When the review is in, Claude repairs what it found and has the repair reviewed, at most three rounds. Then it tells you, and asks whether to commit.

Without "and commit", no review starts yet. The status says "not committed; checked, not reviewed", and Claude names the risk. Once you want it committed, deployed or used on real data, one review covers everything that waits. If you commit it yourself, no review happens.

Type `/tad:start-work` alone to go on with what's half done. Only you can start the command.

## What it does with your work

| Work | What happens |
|---|---|
| A question | Just the answer |
| A question about where things stand | Just a table: what's done, what's in progress, what's next and whose turn it is. It changes nothing |
| One step | Test, change, checks, and a commit if you asked for one. No plan or question first |
| One step that moves money, changes stored data, or decides who can sign in, see or do what | The same, but it stays uncommitted. Once you want it committed, deployed or used on real data, Opus reviews, Claude repairs, at most three rounds, then asks you |
| Bigger work | A plan first, then one task per step, and one review at the end. A commit per step only if you or the plan want that |
| Half-done work | Tests what's called done, repairs that first, finishes the rest, and ticks it off in the plan's own file |

For bigger work, TAD writes one plan file in `docs/plans/`, and no separate spec. It's written for an agent that knows nothing else, in standard engineering terms: Goal, Non-goals, Constraints, Decisions with their reasons, and Steps. Each step is a checkbox with its outcome, its files and the command that proves it. Small changes get no file.

- When steps are committed, ordinary ones don't wait for the final review. Only those that can do lasting harm do.
- Your `CLAUDE.md` wins over TAD's rules.
- No file can approve pushing, deploying, deleting or work outside the repo. Only you can.
- Claude stays within the limits you set, and names another way only afterwards.
- Sonnet builds planned work, unless you say Opus. Without Opus, your strongest model reviews.
- Once you've [switched it on](#install), Claude Code's own task list shows the steps of bigger work, several changes asked for at once, and what waits for a review or your answer. A single small change gets no task.

## Finishing another workflow's work

Type `/tad:start-work` in a repo with an unfinished plan. TAD keeps the plan's goals and limits, and works in the plan's own file. It converts and removes nothing.

| Left by | Tried? |
|---|---|
| Superpowers | Yes |
| Spec Kit | Yes |
| OpenSpec and others | Not yet. TAD looks for their files |

If the other plugin is still on, TAD's rules come first, and it tells you once how to switch the other off.

## Settings

To have commits guarded, put `.claude/tad.json` in your repo and commit it. TAD offers to write it for you. Claude Code may ask you to allow that, because it protects the `.claude` folder.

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

Claude runs `tad check`, which runs your checks and remembers exactly which files passed. When Claude commits anything else, or commits on the default branch, git refuses. Documents alone need no checks.

The guard stops mistakes, not intent:

- It checks Claude's commits. Yours in a terminal aren't checked; those you type with `!` in Claude Code may be.
- It doesn't check `merge`, `rebase`, `cherry-pick` or `revert`.
- If you commit only some of the changed files, the checks ran on all of them together.
- Commands that change and commit at once, such as `npm version`, are refused.
- If TAD was installed or updated while a session was open, end that session and resume it once.
- In PowerShell, Claude's commits are refused in repos with settings.
- Before git 2.54, it misses a commit when the command starts outside the repo, such as `cd repo && git commit`. Install git hooks, such as those of `pre-commit` or Git LFS, in your own terminal.

### `tad fails`

Before a change, Claude runs its new test with `tad fails <command>`. If the test passes already, it proves nothing, and Claude has to repair it first. Otherwise Claude checks that it failed for the right reason.

Claude Code may ask you before it runs `tad check` or `tad fails`. In a repo you trust, you can always allow `Bash(tad check)`: it runs the commands in `.claude/tad.json`, also after that file changes. Claude Code may still ask when other commands run beside it. Don't always allow `tad fails`: it runs any command it's given.

## What isn't reviewed

A small change without lasting harm is tested, not reviewed. The status then says "checked, not reviewed". The same words stand beside a risky change that isn't committed yet and still waits for its review; Claude names its risk. A rare mistake that no test catches can slip through. If no check ran, such as for a change to documents alone, it says "unchecked". Working out a price counts as a small change: tests prove it. A review can miss things too.

## Results

**TAD 0.1.2 misses both of our speed limits, and costs almost twice as much as plain Claude.** We tested ten tasks in small invented projects, with TAD and with plain Claude, on the same day. Three tasks ran three times per side, seven once.

| | Plain Claude | TAD |
|---|---|---|
| Runs with full marks | 16 of 16 | 16 of 16 |
| Middle time until the answer | 16.5 s | 42.5 s |
| Middle time for all work, with reviews | 16.5 s | 83.2 s |
| Average cost per task | $0.19 | $0.35 |

Compared task by task, the middle one took 1.51 times as long with TAD. Our limit is 1.25. Three of the ten also miss our limit for single tasks. The slowest took 5.4 times as long, mostly because nothing came back from Claude for 48 seconds. Without that pause, TAD's middle time would be 20.0 s, and the middle task would take 1.40 times as long. The computer was very busy, and so few runs show large differences only. We don't claim that TAD gives better code or is faster than Superpowers. [All results](docs/lab/tad-0.1.2.md), those of [0.1.1](docs/lab/tad-0.1.1.md) and [0.1.0](docs/lab/tad-0.1.0.md), and [earlier tests of plain Claude](docs/lab).

## Test it yourself with Lab

TAD Lab made these numbers. It compares Claude with and without a plugin. Use it on TAD or on [your own plugin](plugins/tad-lab/README.md). It runs on Linux and WSL2.

## Switch off or uninstall

```sh
claude plugin disable tad@tad
claude plugin uninstall tad@tad
claude plugin marketplace remove tad
```

The first switches TAD off (`enable` brings it back), the others remove it. After either, start new Claude Code sessions; in those from before, also when resumed, the guard stays on. Your repo keeps working; you can delete `.claude/tad.json`.

## Good to know

- TAD is made for Linux, macOS and WSL2. On macOS, its tests pass, but we haven't used it there yet.
- TAD itself sends nothing anywhere.
- [Changes](CHANGELOG.md), [contributing](CONTRIBUTING.md), [security](SECURITY.md), [work by others](THIRD-PARTY.md).

## About Theoreticals

**Intelligence, Engineered.** Theoreticals AI is an AI and software company. We research and build AI, and engineer world-class software around it.

Theoreticals is a company registered in Erbil, Kurdistan Region, Iraq, trading as Theoreticals AI. [theoreticals.ai](https://theoreticals.ai), [hello@theoreticals.ai](mailto:hello@theoreticals.ai)

Code and text are under the [MIT licence](LICENSE). The Theoreticals and TAD names and logos stay the company's.
