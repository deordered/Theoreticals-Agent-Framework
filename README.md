<h1>
  <picture>
    <source media="(max-width: 1011px) and (prefers-color-scheme:dark)" srcset="docs/brand/cover-phone-dark.svg">
    <source media="(max-width: 1011px)" srcset="docs/brand/cover-phone-light.svg">
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/cover-wide-dark.svg">
    <img src="docs/brand/cover-wide-light.svg" alt="Theoreticals Agentic Development (TAD). Answer first. Reviewed where it counts. You decide. An example of TAD's answer, not a real result: review done. Stage: sign-in limit. Tests: 26 of 26 pass. Commit: waits for your yes.">
  </picture>
</h1>

**Theoreticals Agentic Development (TAD) is a plugin with one command, for Claude Code and Codex.** It starts new work or finishes half-done work, also what another workflow left behind.

[Install](#install) · [Codex](#in-codex) · [What you see](#what-you-see) · [Settings](#settings) · [Results](#results) · [TAD&nbsp;Lab](plugins/tad-lab/README.md)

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
- **Always clear.** Each change ends with one table: what's running, what comes next, what's done, and who each task belongs to.

The price: TAD is slower than plain Claude and costs about three and a half times as much. [Our results](#results) say how much, and which of our own limits it misses.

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
| Codex in a terminal | Yes, version 0.180.0, with GPT-6 Luna. [What differs](#in-codex). Is an older TAD in your Codex? [Update or remove it](SECURITY.md#tad-in-codex) |
| Google's Antigravity CLI | Yes, version 1.6.7, and it doesn't work there. Don't install it: no commit is guarded. [Is it there already?](SECURITY.md#tad-in-antigravity) |

TAD is made for Linux, macOS and WSL2. On macOS, its tests pass, but we haven't used it there yet.

## In Codex

**This is an early version.** In our first tests, TAD in Codex took two to eight times as long as GPT alone, and used two to eight times as many tokens. The full speed test is still missing. [What we know so far](docs/lab/tad-0.2.0-codex.md).

You need Codex 0.180.0 or later, Node 24 or later, and git:

```sh
codex plugin marketplace add deordered/Theoreticals-Agentic-Development
codex plugin add tad@tad
```

Then start Codex in your repo. It asks whether you trust TAD's hook. **Commits are guarded only if you do, and only in a repo with [`.claude/tad.json`](#settings).** Then type `$tad:start-work`, with what you want.

To update TAD, **close Codex first**: an open session loses its guard. Then run both, start Codex again, and trust the hook again:

```sh
codex plugin marketplace upgrade tad
codex plugin add tad@tad
```

| What differs | In Codex |
|---|---|
| Who builds and reviews | GPT. The review is done by a helper on the strongest model that Codex lists for helpers, which can be the one that built it |
| When you get the answer | After the review, not before it |
| Claude as reviewer | If Claude Code is on your computer, TAD asks once per thread whether Claude may review instead. [More below](#claude-as-reviewer) |
| Approvals | Codex's sandbox can't write to `.git`, so Codex asks you before each commit. TAD's checks run outside the sandbox then too. Choose "Yes, proceed", not "don't ask again" |
| Questions | Mostly in plain text |
| Task list | The table at the end of each answer |

### Claude as reviewer

In our test, Claude found every planted fault and never called a right change wrong. GPT-6 Luna found 84% of the faults, and called almost half of the right changes wrong. So TAD recommends Claude, and asks you first. We haven't compared it with stronger GPT models.

- **Your code then goes to Anthropic,** through your own Claude Code and your plan there: what you asked for and answered, the change, the names of changed files, and each file of the repo that Claude opens.
- Claude can only read. It runs no commands, and none of the repo's hooks, plugins or settings.
- It thinks as hard as you set for its model in Claude Code, with `/effort`.
- Files and folders such as `.env`, `.env.local` or `prod.env` stay on your computer. Other files with secrets don't: Claude is told not to open what git ignores, but nothing stops it.
- Without a yes, GPT should review. "Go with what you recommend" counts as a yes to Claude. That's a rule for GPT, not a lock. With Codex's sandbox on, Codex asks you once more before it runs `tad reviewer claude`.
- A yes to Claude isn't a yes to the commit.

## What you see

These examples are from Claude Code.

**A small change.** You type:

```text
/tad:start-work The empty cart shows no total. Show $0.00 and commit
```

The answer ends like this:

> The empty cart now shows $0.00, and a new test covers it.
>
> | Status | Task | Owner |
> |---|---|---|
> | Next | Bring it into `main`: `git switch main && git merge empty-cart-total` | You |
> | Done | Empty cart shows $0.00: committed on `empty-cart-total`; checked, not reviewed | Claude |

On your default branch, Claude makes a new branch first, unless you ask it to stay. With the guard on, that needs [`allowDefaultBranch`](#settings). Merging is up to you.

**A risky change.** You type:

```text
/tad:start-work Allow 10 failed sign-ins instead of 3, and commit
```

You get the tested answer first, while the review runs:

> The limit is now 10, and the tests pass. The risk: someone guessing a password gets seven more tries. It isn't committed yet.
>
> | Status | Task | Owner |
> |---|---|---|
> | Now | Review of the sign-in limit | Opus (reviewer) |
> | Next | Repair what the review finds | Claude |
> | Next | Decide whether to commit | You |
> | Done | Sign-in limit of 10: not committed, review running | Claude |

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

- Every row of the table names its owner: you, Claude, a helper with its model, or another session by its name. The tasks in Claude Code's own task list have owners too, and name the reviewer while a review runs.
- Type `/tad:start-work` alone to go on with what's half done. Only you can start the command.
- For bigger work, TAD writes one plan in `docs/plans/`, for an agent that knows nothing else. Small changes get no file.
- Your efficient model builds planned work, and your strongest one reviews. In Claude Code, that's Sonnet and Opus. Say so if you want another builder.
- Your `CLAUDE.md`, or `AGENTS.md` in Codex, wins over TAD's rules. But no file can approve pushing, deploying, deleting or work outside the repo. Only you can. There's one exception: a report may be copied into the folder that [your own rules](#other-sessions) name.
- TAD also finishes what another workflow left, in that plan's own file. We tried it with Superpowers and Spec Kit, not yet with OpenSpec. If the other plugin is still on, TAD's rules come first.

## Other sessions

Do you have several sessions open, such as one for your app and one for its API? When a change matters to another one, TAD writes it a report and sends a short message with the report's path. You can ask for it, as in "let the session Orders API know".

- **The report** starts with its conclusion, then gives context, evidence, impact, numbered requests and how each claim was checked. If your repo has its own form or folder for reports, TAD uses those. Otherwise the report goes to `docs/reports/`.
- **You decide who gets one.** TAD asks you first. Its question shows who gets the message, with which model if your app says so, the whole message, and what the report holds. When only a file in the repo wants it sent, TAD recommends not to. It doesn't ask for a partner that your own `~/.claude/CLAUDE.md` allows, or when you've just told it to write to that session. If that session runs another company's model, it asks anyway.
- **A message is never your yes.** It starts with the session's name and "not from the user". A session that works with TAD treats it as a request to weigh.
- The table names the other session as the owner of what you're waiting for.
- If you say no, the report stays in your repo, uncommitted. Delete it if you don't need it.

To allow a partner for good, write it in `~/.claude/CLAUDE.md`, for example: "You may write to the session Orders API without asking, and copy reports to `~/orders-api/docs/from-frontend/`."

| Where | How messages travel |
|---|---|
| T3 Code | Between its threads. We tried it between two with Claude, not with other models |
| Claude Code elsewhere | Between your own sessions. We tried it on one computer |
| No such tools | You get the report and its path |

We haven't tried a partner allowed this way yet, nor the copy into its folder. In Codex, TAD has the same rules, but we haven't tried them there either.

## Settings

To have commits guarded, put `.claude/tad.json` in your repo and commit it. In a thread with `/tad:start-work`, TAD offers to write it for you.

In Claude Code with git 2.54 or later, git reminds Claude of that when it commits in the repo where you started it. Answer "Never in this repo", and TAD won't offer it there again, until you delete the file `tad-never` in the repo's `.git` folder.

```json
{ "checks": ["npm test"] }
```

| Setting | What it's for |
|---|---|
| `checks` | Commands that must pass, in order. Required. [Slow ones](#slow-checks) can have more |
| `documents` | Files that need no checks. Without it: `["**/*.md", "docs/**"]` |
| `allowDefaultBranch` | `true` lets Claude commit on your default branch. Without it: `false` |

Never put secrets in this file. **Without it, no commit is guarded.** Claude still runs your repo's checks, but nothing enforces that.

### Slow checks

A check can also say which files it reads and how long it may take:

```json
{
  "checks": [
    "npm run lint",
    { "run": "npm run test:browser", "files": ["src/**", "tests/**", "package-lock.json"], "minutes": 20 }
  ]
}
```

| Part | What it does |
|---|---|
| `run` | The command. Required |
| `files` | The check is skipped while these files are exactly as it last passed them. TAD says so each time. Files that git ignores don't count |
| `minutes` | After this time, the check ends with the programs it started, and counts as failed. Only a program that detaches itself goes on. Without it, there's no limit |

- **List everything the check reads,** such as its settings and your lockfile. A skipped check can't find a fault in a file you left out, or after an update of Node.
- If a pattern matches no file, or one of the files is a link, TAD never skips the check and says why.
- `tad check --all` runs every check.
- **Everyone who works in the repo needs TAD 0.3.0 first.** An older one refuses this form, and with it every commit.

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

Claude Code may ask you before it runs either. In a repo you trust, you can always allow `Bash(tad check)`: it runs the commands in `.claude/tad.json`, also after that file changes. Claude Code may still ask when other commands run beside it. You can always allow `tad report` too: it only prints. Don't always allow `tad fails`: it runs any command it's given.

## What isn't reviewed

A small change without lasting harm is tested, not reviewed, and so is a price or discount. The status then says "checked, not reviewed", or "unchecked" if no check ran. A rare mistake that no test catches can slip through. A review can miss things too.

## Results

These are for Claude Code. [Codex has its own page](docs/lab/tad-0.2.0-codex.md).

**TAD 0.3.0 misses one of our two speed limits, and costs about three and a half times as much as plain Claude.** We tested seven tasks in small invented projects, with TAD and with plain Claude, on the same day. Each ran three times per side.

| | Plain Claude | TAD |
|---|---|---|
| Runs with full marks | 18 of 21 | 18 of 21 |
| Middle time until the answer | 16.5 s | 21.7 s |
| Middle time for all work, with reviews | 16.5 s | 75.9 s |
| Average cost per task | $0.16 | $0.57 |

Compared task by task, the middle one took 1.44 times as long with TAD. Our limit is 1.25. So few runs show large differences only.

In 0.1.4, we also planted 45 faults in finished changes, and TAD's reviewer, whose text is still the same, found each one every time. It still leaves out some crashes that it sees. We don't claim that TAD gives better code or is faster than Superpowers.

[All results](docs/lab/tad-0.3.0.md), those of [0.1.4](docs/lab/tad-0.1.4.md), [0.1.3](docs/lab/tad-0.1.3.md), [0.1.2](docs/lab/tad-0.1.2.md), [0.1.1](docs/lab/tad-0.1.1.md) and [0.1.0](docs/lab/tad-0.1.0.md), and [earlier tests of plain Claude](docs/lab).

TAD Lab made these numbers. Use it on TAD or on [your own plugin](plugins/tad-lab/README.md). It runs on Linux and WSL2.

## Switch off or uninstall

```sh
claude plugin disable tad@tad
claude plugin uninstall tad@tad
claude plugin marketplace remove tad
```

The first switches TAD off (`enable` brings it back), the others remove it. After either, start new Claude Code sessions; in those from before, also when resumed, the guard stays on. Your repo keeps working; you can delete `.claude/tad.json`.

In Codex, close it first, then:

```sh
codex plugin remove tad@tad
codex plugin marketplace remove tad
```

## Good to know

TAD itself sends nothing to us or anyone else. Two things leave a session, both only if you allow it: messages to your [other sessions](#other-sessions), and your code when [Claude reviews in Codex](#claude-as-reviewer). [Changes](CHANGELOG.md), [contributing](CONTRIBUTING.md), [security](SECURITY.md), [work by others](THIRD-PARTY.md).

## About Theoreticals

**Intelligence, Engineered.** Theoreticals AI is an AI and software company. We research and build AI, and engineer world-class software around it.

Theoreticals is a company registered in Erbil, Kurdistan Region, Iraq, trading as Theoreticals AI. [theoreticals.ai](https://theoreticals.ai), [hello@theoreticals.ai](mailto:hello@theoreticals.ai)

Code and text are under the [MIT licence](LICENSE). The Theoreticals and TAD names and logos stay the company's.
