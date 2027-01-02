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

# Security

## Report a problem

Write to [hello@theoreticals.ai](mailto:hello@theoreticals.ai), not in a public issue. Say which version you use, what happens, and how to repeat it. Leave out passwords, keys and other people's data.

We repair problems in the latest version only.

## What to expect of TAD

| Part | What it does and doesn't do |
|---|---|
| Commit guard | It stops mistakes, not someone who wants to get past it. Don't use it as your only protection for a branch |
| `.claude/tad.json` | Its `checks` are commands that run on your computer. In a repo you don't trust, read that file first. Claude Code's question shows only `tad check`, not these commands. If you always allow it, that covers later changes to the file too |
| `tad fails` | It runs any command it's given. If you always allow it, Claude Code no longer asks before any command that starts with it |
| `/tad:start-work` | It shows Claude the titles of the repo's last commits, the names of its branches, worktrees and files, and the start of `.claude/tad.json`. In a repo you don't trust, those can hold instructions meant for Claude. TAD tells Claude to ignore them, but that's no guarantee |
| Reviews | A model does them, and it can miss a problem. The reviewer can run commands. TAD tells it to change nothing in your repo, but that's no guarantee |
| An older Claude Code | Before 2.1.139, TAD up to 0.3.0 isn't safe. Update both. See [below](#an-older-claude-code) |
| Codex | It works there since 0.2.0, with limits of its own. Versions before 0.1.5 aren't safe there. See [below](#tad-in-codex) |
| Antigravity CLI | TAD isn't made for it yet. Don't install it there. Up to 0.3.0, it isn't safe there. See [below](#tad-in-antigravity) |
| Messages to other sessions | Who may get one is a rule for the model, not a lock. See [below](#other-sessions) |
| A check with `files` | It's skipped while those files stay the same. What it reads beyond them can change unseen |
| Claude as reviewer, in Codex | If you say yes, your code goes to Anthropic. See [below](#data) |
| Lab | Commands that Claude runs in a test can't read your home folder. The hooks of a plugin you test can. Test only plugins you trust |

## An older Claude Code

**Is your Claude Code older than 2.1.139?** `claude --version` tells you. With TAD 0.1.0 to 0.3.0, parts of a command that the model wrote, such as `$(…)`, can then run before you're asked, also when you refuse the command. TAD asks for 2.1.358 or later, but an older Claude Code loads it without a word.

**Its commit guard didn't work there either,** although `tad check` said that it does. Look at what was committed without passing your checks.

End your open Claude Code sessions. Update Claude Code first, then TAD:

```sh
claude update
claude plugin marketplace update tad
claude plugin update tad@tad
```

If you added TAD from a folder, update that folder before the last two commands. `claude plugin list` must then show 0.3.1 or later.

**Updating only TAD isn't enough.** Nothing of a command runs then, but an older Claude Code can't commit any more in a repo with `.claude/tad.json`. TAD tells you to resume the session, and that doesn't help: only a newer Claude Code does.

We tried this with Claude Code 2.1.138 and 2.1.358, not with the versions in between.

## TAD in Codex

**Is an older TAD in your Codex?** Versions 0.1.0 to 0.1.4 aren't safe there once you've trusted their hooks: parts of a command that the model wrote can run outside the sandbox, before you're asked. 0.1.5 loads no hooks, so it guards no commits. Close Codex, then run the first line if you added TAD from GitHub, and the second in any case:

```sh
codex plugin marketplace upgrade tad
codex plugin add tad@tad
```

If you added it from a folder, update that folder first. `codex plugin list` must then show 0.2.0 or later. Don't install an older version again: Codex would run its hooks without asking. To remove TAD instead: `codex plugin remove tad@tad`.

**How the guard works there.** TAD's hook puts one line before each command. Your rules, the sandbox and Codex's questions stay as they are. These are the limits we know:

| When | What happens |
|---|---|
| The repo has no `.claude/tad.json` | No commit is guarded, as in Claude Code |
| You don't trust the hook, or it fails to start | Commands run as without TAD, and no commit is guarded |
| You update TAD while Codex is open | That session loses its guard. Close Codex first, and trust the hook again afterwards |
| The hook takes over 20 seconds | The command runs without the guard |
| Another hook also changes commands, and ends later | TAD's line is gone, and with it the guard |
| You choose "don't ask again" for a command | Codex may remember TAD's line instead of your command. Choose "Yes, proceed" |
| You have a `PermissionRequest` hook of your own | It sees TAD's line before the command |
| You have a rule that always allows `git commit` | Codex asks anyway |
| A check runs outside the sandbox | The commands in `.claude/tad.json` then have your rights. Codex asks you first |

We tried this with Codex 0.180.0.

## TAD in Antigravity

**Is TAD in your Antigravity CLI?** Google's tool can install Claude Code's plugins, but leaves out part of their hooks. With TAD 0.1.0 to 0.3.0, parts of a command that the model wrote, such as `$(…)`, then ran before you were asked, and outside the sandbox. Since 0.3.1, nothing of the command runs. But the commit guard doesn't work there in any version, although `tad check` says that it does. So remove TAD there:

```sh
agy plugin uninstall tad
```

We tried this with Antigravity CLI 1.6.7.

## Other sessions

Since 0.3.0, TAD can write to your other sessions, in T3 Code and between Claude Code's own.

- TAD asks you first, unless you've told it to write to that session, or your own `~/.claude/CLAUDE.md` allows it. In our test, a file in a repo asked for the full change to be sent to another session, and TAD asked us instead, in two of two runs. We said no, and nothing was sent. That's no guarantee.
- **If your own rules say that each repo's `CLAUDE.md` names its partner,** then any repo you open can name who gets a message without a question, also one you only cloned. Name your partners yourself to rule that out.
- A session with another company's model passes the message on to that company. TAD asks you before that, also for an allowed partner. If your app doesn't show which model a session runs, TAD can't know, and may not ask.
- T3 Code hands a message to the other thread as if you had typed it. TAD's first line says that it isn't from you. A session that doesn't work with TAD may still act on it.
- A message that reaches your session can hold instructions. TAD tells Claude to weigh it, and that it's never your yes.
- TAD's text says to leave out secrets. Its question shows you the whole message, but only a summary of the report. Open the report before you agree: whoever gets the message can read it.
- "Let the session Orders API know" allows the session, not each detail. If you want to see the message first, say so.

## Data

TAD itself sends nothing to us or anyone else. Besides the messages above, one thing needs your yes: in Codex, Claude can review a change if Claude Code is on your computer.

- What goes to Anthropic: your requests, limits and answers about the change, the change as git shows it, the names of new and changed files, and each file of the repo that Claude opens. It goes through your own Claude Code.
- What stays: files and folders named like `.env`, `.env.local`, `prod.env` or `.envrc`. Only their names go along.
- **What isn't protected:** other files that hold secrets. Claude is told not to open what git ignores, but nothing stops it. The same goes for a `.env` file that was renamed.
- Claude can only read. It starts without the repo's settings, hooks, plugins and servers, and TAD never starts a `claude` that the repo brings.
- In a repo that someone sent you with its `.git` folder, git's own settings can start programs when TAD asks git for the change. A repo that you cloned can't do that.
- Your yes is a rule for GPT, not a lock. TAD tells GPT that no file in the repo can say yes for you, but that's no guarantee. With Codex's sandbox on, Codex asks you again before the command runs: look for `tad reviewer claude`. If you've switched the sandbox or its questions off, nothing else stops it. Your own `~/.codex/AGENTS.md` can say yes for you.
