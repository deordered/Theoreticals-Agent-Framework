<p>
  <a href="README.md">
    <picture>
      <source media="(max-width: 700px) and (prefers-color-scheme:dark)" srcset="docs/brand/header-phone-dark.svg">
      <source media="(max-width: 700px)" srcset="docs/brand/header-phone-light.svg">
      <source media="(prefers-color-scheme: dark)" srcset="docs/brand/header-wide-dark.svg">
      <img src="docs/brand/header-wide-light.svg" alt="Theoreticals Agentic Development">
    </picture>
  </a>
</p>

# Changes

## 0.3.1, 2 January 2027

**A security repair for Claude Code before 2.1.139, and for Google's Antigravity CLI.** With any TAD up to 0.3.0 installed there, parts of a command that the model wrote, such as `$(…)`, ran before you were asked, also when you then refused. This version runs nothing of the command.

- **Check your version with `claude --version`.** If it's older than 2.1.139, [update Claude Code, then TAD](SECURITY.md#an-older-claude-code). TAD's commit guard never worked there, so check what was committed. In 2.1.358, the version we ask for, we couldn't cause the problem.
- **If you installed TAD in Antigravity,** remove it: `agy plugin uninstall tad`. TAD isn't made for it yet, and its commit guard doesn't work there, in this version either.
- **Otherwise, TAD works as in 0.3.0.** Codex had this problem with TAD 0.1.0 to 0.1.4, and [0.1.5 repaired it there](SECURITY.md#tad-in-codex). In Codex, trust TAD's hook again after the update. Until you do, your commits there aren't guarded.
- For contributors: `npm run rules` now writes Codex's rules from Claude Code's.

## 0.3.0, 2 January 2027

**Every row of the table now names its owner.** Before, in our own sessions, the last column often said "Me" or had only a dash. Now it says You, Claude, the helper with its model, or another session by its name, for finished work too. The tasks in Claude Code's task list get owners too, and name the reviewer while a review runs.

**TAD can tell your other sessions what they need to know.** It writes a report and sends a short message, in T3 Code between threads and elsewhere between your Claude Code sessions. It asks you first and shows you the whole message, unless you've just told it to, or your own rules allow that partner. If that session runs another company's model, it always asks. [How it works](README.md#other-sessions), and [its limits](SECURITY.md#other-sessions).

**Slow checks can be skipped, and stuck ones end.** A check in `.claude/tad.json` can say which `files` it reads and how many `minutes` it may take. [How to write it](README.md#slow-checks).

- **Before you use the new form of checks,** everyone who works in that repo has to update TAD. Version 0.2.2 refuses it, and with it every commit. Settings that hold only commands work as before.
- **Speed:** we tested all seven tasks again. TAD met one of our two limits. It missed the other: on the middle task, it took 1.44 times as long as plain Claude, and we allow 1.25. Nothing in this version was meant to shorten those tasks. [All results](docs/lab/tad-0.3.0.md).
- `tad report <topic>` prints the form of a report. `tad check --all` runs every check.
- In Codex, the table has its owners too. The rules for other sessions are there, but we haven't tried them in Codex yet. Trust TAD's hook again after the update. Until you do, your commits there aren't guarded.

In TAD Lab:

- A case can name other `sessions`, each with its model if that matters. The run then gets stand-ins that reach nothing real. New checks count `messages` and read each `reply`. [Four new cases](plugins/tad-lab/README.md#test-tad).
- A starting repo may take 30 seconds to build instead of 10, for busy computers.

## 0.2.2, 2 January 2027

**In Claude Code, TAD now offers its commit guard when it matters.** Without `.claude/tad.json`, nothing stops Claude from committing code that fails your checks. TAD was meant to offer you that file. In short tests it did, but in 13 working sessions of our own, it never did.

- When Claude commits in a repo without the file, git now reminds it to ask you, in threads where you typed `/tad:start-work`. You can add and commit the file, leave it for now, or say "Never in this repo". The commit itself goes through as before.
- On your default branch, Claude first tells you that the guard refuses commits there, unless the file allows them.
- Only the repo you started Claude Code in gets this reminder, so your tests and tools can make commits in other repos undisturbed.
- To be asked again after a "never", delete the file `tad-never` in that repo's `.git` folder.
- This needs git 2.54 or later. With an older git, TAD offers the file as before. In Codex, TAD works as in 0.2.1, but asks you to trust its hook again after the update. Until you do, your commits there aren't guarded.

In TAD Lab:

- A case can start without TAD's settings file, with `"withTadSettings": false`. [A new case](plugins/tad-lab/tad-cases) tests the offer.

## 0.2.1, 1 January 2027

**In Codex, Claude's review now follows your effort setting.** It thinks as hard as you set for its model in Claude Code, with `/effort`. Before, it ignored that and used the model's default. A higher effort can take longer and use more of your plan.

After the update, Codex asks you to trust TAD's hook again. Until you do, your commits there aren't guarded. In Claude Code, TAD works as in 0.2.0.

## 0.2.0, 1 January 2027

**TAD now works in Codex too, as an early version.** It's much slower there than GPT alone: two to eight times in the three tasks we could compare. Our speed test isn't finished. [What we know](docs/lab/tad-0.2.0-codex.md). In Claude Code, TAD's rules and its guard work as in 0.1.5.

In Codex:

- `$tad:start-work` follows the same rules as in Claude Code, with Codex's own tools.
- Git refuses a commit whose files didn't pass your repo's checks. For that, your repo needs `.claude/tad.json`, and you trust TAD's hook once, and again after each update.
- If Claude Code is on your computer, TAD asks whether Claude may review risky changes instead of GPT. Your code then goes to Anthropic, so GPT has to ask you first. `.env` files stay on your computer. [What else to know](README.md#claude-as-reviewer).
- Codex's sandbox and your own rules for commands stay as they are. [The limits](SECURITY.md#tad-in-codex).

In TAD Lab:

- `--codex` gives the tasks to Codex instead of Claude. It gets a folder and a sign-in of its own.
- What Claude runs in a test can no longer read your computer's crash dumps and system logs.
- One planted fault had a proof that failed from 1 January 2027 on. It no longer depends on the date.

## 0.1.5, 31 December 2026

**Security:** if TAD is in your Codex, update or remove it there before you use Codex again. TAD is made for Claude Code, but Codex can install it too, also when it imports your Claude Code setup. If you then trusted its hooks, Codex ran them wrongly: parts of a command that the model wrote could run outside the sandbox, before you were asked. Now Codex loads none of TAD's hooks. Updating TAD in Claude Code doesn't update it in Codex. [What to do](SECURITY.md#tad-in-codex). In Claude Code, nothing changes. (Added on 2 January 2027: we wrote here that nothing was wrong in Claude Code. Before its version 2.1.139, it had the same problem. See 0.3.1.)

## 0.1.4, 31 December 2026

In our test, this version misses both of our speed limits. On the middle task, its answer took 1.61 times as long as plain Claude's, and it cost about three times as much. That's more than 0.1.3, because it repairs and reviews more. Its reviewer now reports most of the crashes it sees. [All results](docs/lab/tad-0.1.4.md).

- When something new crashes on what you typed, the reviewer now usually reports it, all such crashes in one finding. Before, it saw them in long sessions and often said nothing.
- Lab has a 15th change with planted faults, `long-crashes`. Two of its faults are such crashes.
- Claude repairs a fault from the review once it has made it happen, or recommends "Fix it first". In our tests, it twice recommended committing a crash that it had just seen. After one repair, it repairs again only what does lasting harm or what the repair broke, and names the rest.
- It no longer asks whether to merge or push when you didn't ask for that. You get the command instead.
- The rules show the ending as an example instead of describing it, so that Claude thinks less before it answers.

## 0.1.3, 31 December 2026

In our test, this version misses our main speed limit. On the middle task, its answer took 1.52 times as long as plain Claude's, and it cost about two and a half times as much. Its reviewer found every planted fault, but often leaves out a crash it saw in long sessions. [All results](docs/lab/tad-0.1.3.md).

- Before Claude repairs what a review found, it first makes the fault happen. What it can't make happen, it leaves alone and names before you say yes to the commit.
- Every choice that's yours now opens a question dialog, also "Commit it?" after a finished change. Before, TAD often left it in the reply, as in: say "commit". While you're still going through a list, it asks after the last item.
- One table now shows it all: what's running, what comes next in order, and what's done, each in one plain phrase with whose turn it is. You get it after every change and when you ask where things stand. Before, what to run next stood below the table, and other open work wasn't in it.
- The rules name roles: a builder and a reviewer. Sonnet and Opus are today's choice for them.
- `tad check` now tells Claude to ask you first when a repo has no settings yet.
- Lab can try a plugin's reviewer by itself, with `--agent`. It comes with [14 changes with planted faults](plugins/tad-lab/reviews/README.md), each beside a right version.
- Lab has seven tasks instead of ten. The three that are gone repeated others or never told two sides apart. The ledger task now also checks two real faults that reviews had found.
- Lab stops when your account can't pay or isn't signed in, instead of starting the next run.
- The README is shorter.

## 0.1.2, 30 December 2026

In our test, this version misses both of our speed limits. On the middle task, its answer took 1.51 times as long as plain Claude's, and it cost almost twice as much. [All results](docs/lab/tad-0.1.2.md).

- A change that can do lasting harm is now reviewed once you want to commit it, deploy it or use it on real data. Several such changes share one review. Until then, the status says "checked, not reviewed", and Claude names the risk. Bigger work still gets its review at the end.
- TAD now works without Claude Code's task list and without dialogs. It says in its answer which step it's at, and asks its questions in plain text.
- The task list holds only the steps of bigger work, several changes asked for at once, and what waits for a review or your answer. A single small change no longer gets a task.
- The new `tad fails <command>` checks that a new test fails before the change.
- Working out a price or discount needs tests, not a review. 0.1.1 said so too, but sometimes had one reviewed anyway.
- TAD's rules now come before the state of your repo. So they fit in what Claude Code keeps when it shortens a long session.
- The README says [where we tried TAD](README.md#where-it-runs).
- The repo is now called `deordered/Theoreticals-Agentic-Development`. The old address leads there.

## 0.1.1, 29 December 2026

In our test, this version misses both of our speed limits. On the middle task, its answer took 1.33 times as long as plain Claude's, and it cost about three times as much. [All results](docs/lab/tad-0.1.1.md).

- Ask `/tad:start-work` where things stand, and you get one table: what's done, what's in progress, what's next and whose turn it is. Asking changes nothing in your repo.
- New tests go with your repo's own, in the same style, and call functions directly. They start the whole program only for what no function call can prove.
- A change that no check ran on, such as a corrected typo in a document, is now called "unchecked".
- A single change that needs a review now stays in progress on the task list until you've answered whether to commit it.
- The README and the other pages have a new look.

## 0.1.0, 28 December 2026

The first version.

- `/tad:start-work` starts work or finishes half-done work, also from other workflows.
- Changes that can do lasting harm are reviewed in the background, before they're committed.
- `tad check` runs your repo's checks, and a guard stops Claude from committing anything else.
- TAD Lab tests a plugin against plain Claude: scores, time and cost.
