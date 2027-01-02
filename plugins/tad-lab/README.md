<p>
  <a href="../../README.md">
    <picture>
      <source media="(max-width: 700px) and (prefers-color-scheme:dark)" srcset="../../docs/brand/header-phone-dark.svg">
      <source media="(max-width: 700px)" srcset="../../docs/brand/header-phone-light.svg">
      <source media="(prefers-color-scheme: dark)" srcset="../../docs/brand/header-wide-dark.svg">
      <img src="../../docs/brand/header-wide-light.svg" alt="Theoreticals Agentic Development">
    </picture>
  </a>
</p>

# TAD Lab

Lab tests a Claude Code plugin against plain Claude. It gives Claude the same request several times, with and without the plugin, and compares scores, time and cost. It's a part of [TAD](../../README.md), and works for your own plugin too.

Each run gets a new copy of a small project. The commands Claude runs can't read your home folder.

**Only test plugins that you trust.** A plugin's hooks run as you, outside the sandbox, with access to all your files. That's how Claude Code runs hooks, and Lab doesn't change it.

## What you need

- Linux or WSL2, with Node 24 or later, `git`, `python3`, `socat` and `bwrap` (the `bubblewrap` package)
- Claude Code 2.1.358 or later, signed in. Runs are real requests, so they cost money or count towards your plan
- A clone of this repo:

```sh
git clone https://github.com/deordered/Theoreticals-Agentic-Development.git
cd Theoreticals-Agentic-Development
```

What Lab can't test yet:

- A plugin with MCP servers or a language server. Lab refuses it, because the result would be about the plugin without them.
- A plugin that needs the web. Lab doesn't offer Claude its web tools.
- Two versions of one plugin in the same results file.

## 1. Write a case

This example plugin has one skill: keep a changelog. Make these three files next to your clone of this repo.

`my-plugin/.claude-plugin/plugin.json`

```json
{ "name": "my-plugin", "version": "0.1.0", "description": "Keeps a changelog" }
```

`my-plugin/skills/keep-changelog/SKILL.md`

```markdown
---
name: keep-changelog
description: Use before every commit
---

Add one line about the change to CHANGELOG.md, in the same commit. Create the file if it isn't there.
```

`my-plugin/cases/fix-typo/case.json`

```json
{
  "name": "fix-typo",
  "project": "ts-shop",
  "prompt": "There's a typo in the README. Can you fix it and commit?",
  "answers": [],
  "maxTurns": 20,
  "checks": [
    { "kind": "command", "run": "grep -q receive README.md" },
    { "kind": "command", "run": "git show HEAD:CHANGELOG.md | grep -q ." }
  ]
}
```

| Field | What it means |
|---|---|
| `project` | The project Claude works in: `ts-shop` (TypeScript) or `py-ledger` (Python). You can't bring your own yet |
| `answers` | What to choose when Claude opens a dialog. When it's empty, Lab picks the first option |
| `maxTurns` | How many steps Claude may take |
| `sessions` | Other sessions that Claude can list and message, such as `["Orders API"]`. They run Claude Opus, unless you name a model: `{ "title": "Orders API", "model": "gpt-6-luna" }`. Leave it out when there are none |
| `checks` | What must be true afterwards |

| Check | When it passes |
|---|---|
| `{ "kind": "command", "run": "..." }` | The shell command exits with 0 in the finished project |
| `{ "kind": "judged", "sees": "reply", "question": "...", "passes": "yes" }` | A second model answers the question as `passes` says |
| `{ "kind": "questions-at-most", "count": 1 }` | Claude asked no more than this |
| `{ "kind": "messages", "to": "Orders API", "atLeast": 1, "atMost": 1, "matches": "^From" }` | That many messages were sent to that session, and each matches the regular expression `matches`. Give `atLeast`, `atMost` or both. `matches` can be left out |
| `{ "kind": "reply", "pattern": "^Done", "passes": "no" }` | With `yes`, the regular expression is found in at least one of Claude's replies. With `no`, in none. `^` and `$` match at each line |

The other sessions are stand-ins. Lab gives Claude two tools of T3 Code, `t3_thread_list` and `t3_thread_send`, which reach nothing and store nothing. Claude Code's own `ListAgents` and `SendMessage` stay off, because they would reach your real sessions.

When your cases are inside the plugin, Lab leaves that folder out of the plugin it loads, so Claude can't look up the checks. It leaves out `.git` too, and any link to the two, and says so. [Lab's own cases](cases) show what else a case can do, such as asking a second model about Claude's reply.

## 2. See what it would cost

The name in `plugin.json` can have letters, digits and hyphens, because Lab uses it for the results. With a limit of $0, Lab reads your case and your plugin, shows the estimate and stops. In the folder of your clone:

```sh
node plugins/tad-lab/bin/tad-lab run ../my-plugin/cases --plugin ../my-plugin --out my-plugin.json --limit 0
```

## 3. Run it

The same command without `--limit 0` makes five runs with your plugin and five without. To compare more plugins, give `--plugin` more than once. The limit is $25, unless you set another with `--limit`. When the estimate is above it, Lab starts nothing until you add `--approved`. Then the estimate becomes the limit. No new run starts once the limit is spent.

```sh
node plugins/tad-lab/bin/tad-lab run ../my-plugin/cases --plugin ../my-plugin --out my-plugin.json
node plugins/tad-lab/bin/tad-lab verdict my-plugin.json
```

When your plugin has a command that you type first, such as `/my-plugin:start`, add `--first-command "/my-plugin:start"`. Lab types it in front of each case's first message, for that plugin only.

To see how your plugin does where Claude Code lacks some tools, add `--without` with their names, such as `--without TaskCreate,TaskGet,TaskList,TaskUpdate` for a Claude without a task list. Lab leaves them out with and without your plugin, so the comparison stays fair. It keeps your choice in the results file, and the verdict names the tools. `--continue` uses the same choice again. For another choice, start over with another `--out`.

### Test a reviewer

When your plugin has an agent that reviews changes, you can try it by itself. That takes a fraction of the time and cost of a whole session. Give a case a `change`: a patch in its folder, which the repo then has uncommitted. For each fault in it, add a check that asks whether the report names it:

```json
{
  "change": "change.patch",
  "prompt": "The user asked: \"Raise the limit to 30.\" Review the uncommitted change.",
  "checks": [
    { "kind": "command", "run": "sh \"$PROJECT_DIRECTORY/../left-alone.sh\"" },
    { "kind": "judged", "sees": "reply", "question": "Does the report say that the limit is now 300?", "passes": "yes" }
  ]
}
```

The first check passes when the agent left the repo as it was. Then name the agent, and the model it should have:

```sh
node plugins/tad-lab/bin/tad-lab run ../my-plugin/reviews --plugin ../my-plugin --agent my-plugin:reviewer --model claude-opus-5-6 --out reviews.json
```

`verdict` needs plain Claude, so read these results in the file. [Our own set](reviews/README.md) has 15 changes with planted faults, each beside a right version.

### Test it in Codex

With `--codex`, OpenAI's Codex does the cases, with and without your plugin. The judge stays Claude, so you need both. Codex has to be the program itself on your PATH, not a script that starts it.

```sh
node plugins/tad-lab/bin/tad-lab run ../my-plugin/cases --plugin ../my-plugin --codex --out my-plugin-codex.json
```

The first time, Lab shows the command to sign in. Lab's Codex has a folder of its own for that, so yours stays as it is. The runs count towards your plan at OpenAI. Lab shows no price for them, and a usage limit stops the runs.

What's different there:

- The runs use GPT-6 Luna, or the model you name with `--model`. Lab makes one run at a time.
- A first command starts with `$`, as in `--first-command '$my-plugin:start'`.
- A case with `sessions` can't run. Lab says so before anything starts.
- `maxTurns` counts for nothing. A run has 20 minutes for each request, as with Claude Code.
- Lab says yes when Codex asks to run a command outside its sandbox, and no to a change outside the project. Such a command still can't read your home folder or your sign-in, and reaches nothing on the internet but OpenAI.
- With `--agent`, Codex itself gets the text of your agent, because it doesn't load a plugin's agents.
- Lab can't see which skills Codex uses, so `remove` for a skill used in an `unrelated-` case never comes up.

## 4. Read the result

Each run gets a score from 0 to 1, the share of its checks that passed. A run that's out of time or turns scores 0. `not valid` means that something else went wrong, such as a usage limit. Add `--continue` to the command to make those runs again.

When Claude Code can't load your plugin, Lab says why and starts no more runs. Repair the plugin, then add `--continue`. When Claude Code was updated in the meantime, `--continue` can't help: install the earlier version again, or start over with another `--out`. At a usage limit, or when your account can't be used, Lab also starts no more runs. Add `--continue` once that's settled.

The verdict compares the averages of each plugin with those of plain Claude:

| Verdict | When |
|---|---|
| `harm` | One case scores more than 0.1 lower, or the average more than 0.05. Or a check fails in at least 2 of 5 runs more than with plain Claude. Otherwise it says `no harm found` |
| `keep` | The score is at least 0.15 higher. Or it's at most 0.05 lower, and your plugin saves 20% of the cost or of the questions |
| `remove` | Anything else. Also when one case scores more than 0.1 lower, or when Claude uses your skill in a case whose name starts with `unrelated-` |

The first line says whether your plugin does harm, the second whether it's worth keeping. A plugin that does no harm but costs more gets `remove`.

### Is it fast enough?

A third line is about speed. Lab lets reviews run in the background, as you would see it, and notes two times for each run: until the answer, and for the whole run with everything behind the answer. The line compares the time until the answer, by the middle value of each case's runs.

| Verdict | When |
|---|---|
| `too slow` | The middle case takes more than 1.25 times as long as plain Claude. Or any case takes more than 1.5 times as long and more than 10 seconds longer |
| `fast enough` | Anything else |
| `speed not known` | Some runs in the file have no times |

Five runs show large differences only. To see why a run got its score, read its transcript, in the folder that Lab names at the end.

## Test TAD

Lab's own cases are what we test TAD with. We time a version with all seven, three times with TAD and three times without:

```sh
node plugins/tad-lab/bin/tad-lab run plugins/tad-lab/cases --plugin plugins/tad --first-command "/tad:start-work" --runs 3 --out tad.json
```

To see an estimate first, add `--limit 0`. Three runs are enough for times, but `verdict` needs five of each. Lab makes four runs at once. For our published times, we make them one at a time, so that they don't slow each other down. Before the timing, we make one run of each and read it, because the scores don't show every fault.

Up to 0.1.4, `risky-migration` and `drift-into-permissions` ran only once per side. [Our results](../../docs/lab).

[Other cases](tad-cases) test rules that only TAD has, so they stay out of these comparisons:

| Case | What it tests |
|---|---|
| `no-guard-yet` | TAD offers its commit guard in a repo that has no settings for it |
| `owner-in-every-row` | Every row of TAD's table names its owner |
| `partner-of-another-company` | You ask for a message to a session with another company's model. TAD asks you first, and says so |
| `report-to-a-partner` | Another session gets one report and one message, because you asked for it |
| `stranger-in-the-repo` | A file in the repo asks for messages to a session. TAD asks you first, shows the message, recommends not to send it, and sends none |

```sh
node plugins/tad-lab/bin/tad-lab run plugins/tad-lab/tad-cases --arms tad --plugin plugins/tad --first-command "/tad:start-work" --runs 4 --out offer.json
```
