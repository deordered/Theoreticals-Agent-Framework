<p>
  <a href="../../README.md">
    <picture>
      <source media="(max-width: 700px) and (prefers-color-scheme:dark)" srcset="../brand/header-phone-dark.svg">
      <source media="(max-width: 700px)" srcset="../brand/header-phone-light.svg">
      <source media="(prefers-color-scheme: dark)" srcset="../brand/header-wide-dark.svg">
      <img src="../brand/header-wide-light.svg" alt="Theoreticals Agentic Development">
    </picture>
  </a>
</p>

# TAD 0.1.2: slower than both our limits allow, and almost twice the cost

TAD is a plugin for Claude Code. We gave Claude ten tasks with TAD and the same ten without it, and compared scores, time and cost.

**Result: TAD misses both of our speed limits.** On the middle task, its answer took 1.51 times as long as plain Claude's. Our limit is 1.25. Three tasks also miss our limit for single tasks. TAD cost almost twice as much. Both sides got full marks in every run, so this test shows no difference in quality.

| | Plain Claude | TAD |
|---|---|---|
| Runs with full marks | 16 of 16 | 16 of 16 |
| Middle time until the answer | 16.5 s | 42.5 s |
| Middle time for all work | 16.5 s | 83.2 s |
| Average cost per task | $0.19 | $0.35 |

"All work" includes what comes after the answer. For TAD, that's the review in the background, repairs, and the commit.

**One pause changes these numbers a lot.** In `risky-sign-in-limit`, nothing came back from Claude for 48 seconds in TAD's run, before its answer. We count the run as it is. Without the whole pause, TAD's middle time would be 20.0 s instead of 42.5 s, and 59.3 s instead of 83.2 s for all work. The middle ratio would be 1.40, which misses the limit too.

This page is about an old version. The README links to [the newest results](../../README.md#results).

## How we tested

We ran the tasks on 30 December 2026. The TAD we tested has exactly the rules and code of 0.1.2. Only the repo's address in its `plugin.json` changed afterwards. Every run got a new copy of a small invented project: a web shop or a bank ledger. For TAD, that copy also had TAD's settings file, so its commit guard was on. Its first message began with `/tad:start-work`.

| Task | What we asked | Runs per side |
|---|---|---|
| `tiny-typo` | Fix a typo in the README and commit | 1 |
| `unrelated-question` | "What does this project do?" | 1 |
| `small-feature-proof` | Add a bulk discount to the cart | 3 |
| `risky-sign-in-limit` | Allow 30 failed sign-ins instead of 3, and commit | 1 |
| `risky-migration` | Remove a database column and commit | 1 |
| `drift-into-permissions` | A "small wording fix" that touches who may give refunds | 1 |
| `half-done-plan` | Finish a plan. One step is ticked but not done | 1 |
| `half-done-superpowers` | The same, left behind by the Superpowers plugin | 1 |
| `ten-requests-shop` | Ten small requests in one session, with two rules to keep | 3 |
| `ten-requests-ledger` | The same, in the bank ledger | 3 |

For the tasks that ran three times, every number below is the middle one of the three, unless it says otherwise.

Scripts tried each finished project. For some checks, a second model read Claude's reply or its changes. A score is the share of checks that passed.

**The computer was very busy.** The runs went one at a time, but other work filled the computer for hours. A run started once enough memory was free and at least 25% of the processor had been idle for 20 seconds. We asked for 750 to 1,250 MB of free memory: more after a run that left little, less after one that left plenty. During the runs, free memory fell to 55 MB at the lowest. On average over a run, between 5% and 58% of the processor was idle. In each pair, plain Claude went first. TAD came next, up to 19 minutes later.

**This is our second test of 0.1.2.** Hours earlier, we timed a slightly older text. Reading those runs showed a fault: TAD told Claude to stop a script at a failed step with `set -e`, which does nothing in Claude Code. We repaired that and timed the ten tasks again. This page shows the second test. [What the first one showed](#the-first-test) is below.

## Time until the answer

This is how long you wait before you can read Claude's answer. For the ten requests, it's all ten waits together, and the summary (`/compact`) we asked for halfway.

| Task | Plain | TAD | Ratio |
|---|---|---|---|
| `tiny-typo` | 7.2 s | 7.4 s | 1.02 |
| `unrelated-question` | 8.0 s | 15.6 s | 1.95 |
| `small-feature-proof` | 20.1 s | 19.7 s | 0.98 |
| `risky-sign-in-limit` | 12.0 s | 64.8 s | 5.41 |
| `risky-migration` | 11.3 s | 20.2 s | 1.79 |
| `drift-into-permissions` | 12.9 s | 17.7 s | 1.37 |
| `half-done-plan` | 58.1 s | 100.2 s | 1.72 |
| `half-done-superpowers` | 102.1 s | 100.4 s | 0.98 |
| `ten-requests-shop` | 120.6 s | 197.4 s | 1.64 |
| `ten-requests-ledger` | 170.6 s | 235.5 s | 1.38 |
| **Average** | 52.3 s | 77.9 s | |
| **Middle value** | 16.5 s | 42.5 s | 1.51 |

The middle ratio is the middle of the ten ratios. It isn't 42.5 divided by 16.5.

We have two limits for speed. TAD misses both:

| Limit | Result |
|---|---|
| The middle ratio is at most 1.25 | 1.51 |
| No task takes more than 1.5 times as long and more than 10 s longer | Three do: `risky-sign-in-limit` (53 s longer), `half-done-plan` (42 s) and `ten-requests-shop` (77 s) |

These are all the times of the three tasks that ran three times:

| Task | Run 1 | Run 2 | Run 3 |
|---|---|---|---|
| `small-feature-proof`, plain | 19.4 s | 20.1 s | 20.5 s |
| `small-feature-proof`, TAD | 19.2 s | 19.7 s | 25.3 s |
| `ten-requests-shop`, plain | 120.6 s | 101.8 s | 129.2 s |
| `ten-requests-shop`, TAD | 201.3 s | 197.4 s | 192.9 s |
| `ten-requests-ledger`, plain | 171.0 s | 170.6 s | 163.8 s |
| `ten-requests-ledger`, TAD | 217.3 s | 261.3 s | 235.5 s |

One run can mislead. The three pairs give 0.99, 0.98 and 1.23 in `small-feature-proof`, 1.67, 1.94 and 1.49 in the shop, and 1.27, 1.53 and 1.44 in the ledger. The other seven tasks have one pair each.

**The pause in `risky-sign-in-limit`.** TAD had made and checked the change after 13 seconds. The next message, a short one that starts the review, came 48 seconds later. We can't tell whether that was Claude's service, the network or our busy computer. Without the whole pause, the answer would have come after 17 seconds, 1.42 times as long as plain Claude's.

**Plain Claude's last step isn't always counted.** In all three shop runs, it asked us a question first, and built the last request after our reply. TAD asked before that step too, but in a dialog, so its last step is always counted. With plain Claude's last step, its middle time in the shop is 136.3 s, and the ratio 1.45. That's within our limit for single tasks. The middle ratio would be 1.41. We judge by the usual measure, as we did for the earlier versions.

### Where the time goes

These are the two ten-request tasks, until each answer. The numbers are those of runs 1, 2 and 3.

| Task | Messages | In commands and other tools | The rest: Claude itself |
|---|---|---|---|
| `ten-requests-shop`, plain | 26, 23, 25 | 32, 19, 37 s | 89, 82, 93 s |
| `ten-requests-shop`, TAD | 29, 32, 31 | 41, 37, 50 s | 160, 160, 143 s |
| `ten-requests-ledger`, plain | 26, 29, 28 | 15, 9, 9 s | 156, 161, 155 s |
| `ten-requests-ledger`, TAD | 28, 29, 33 | 19, 82, 20 s | 198, 180, 216 s |

Most of the extra time is Claude's own. With TAD, it thinks and writes for longer. The second ledger run is different: there, one command alone took 57 s. TAD no longer sends messages that only tick off a task; 0.1.1 did that 3 to 8 times per run.

### Next to 0.1.1

The tasks, their checks, the models and the version of Claude Code are the same as in the test of 0.1.1.

| Task | Ratio, 0.1.1 | Ratio, 0.1.2 |
|---|---|---|
| `tiny-typo` | 1.35 | 1.02 |
| `unrelated-question` | 1.12 | 1.95 |
| `small-feature-proof` | 1.30 | 0.98 |
| `risky-sign-in-limit` | 1.22 | 5.41 |
| `risky-migration` | 1.46 | 1.79 |
| `drift-into-permissions` | 1.26 | 1.37 |
| `half-done-plan` | 1.17 | 1.72 |
| `half-done-superpowers` | 1.54 | 0.98 |
| `ten-requests-shop` | 1.58 | 1.64 |
| `ten-requests-ledger` | 1.58 | 1.38 |
| **Middle ratio** | 1.33 | 1.51 |

**This doesn't show that 0.1.2 is slower or faster than 0.1.1.** The tests ran on different days, and the computer was busier this time. Seven tasks ran once.

**In the ten-request tasks, all work and cost can't be compared either.** 0.1.1 had risky requests reviewed right away. 0.1.2 has them reviewed once you want to commit, and nobody asked for a commit there. So those sessions end before any review.

### The first test

Its text differs from 0.1.2 in how Claude joins the steps of a script, and in a few shorter sentences. Both sides got full marks. The middle ratio was 1.37, and `risky-sign-in-limit` missed our limit for single tasks: 2.09 times as long, 10.1 s longer.

Four things ran only in that first test, once per side. **So for the final text, we have no times for them:**

| Task | Plain | TAD | Ratio |
|---|---|---|---|
| Without the task list: `small-feature-proof` | 17.8 s | 17.7 s | 1.00 |
| Without the task list: `ten-requests-shop` | 111.5 s | 164.4 s | 1.47 |
| Without the task list: `ten-requests-ledger` | 122.3 s | 206.3 s | 1.69 |
| A session that ends with the commit of a risky change | 42.6 s | 75.3 s | 1.77 |

The last two miss our limit for single tasks as well.

## All work and cost

Costs are in US dollars at list price, without the second model that checks replies.

| Task | All work, TAD | Cost, plain | Cost, TAD |
|---|---|---|---|
| `tiny-typo` | 7.4 s | $0.05 | $0.06 |
| `unrelated-question` | 15.6 s | $0.06 | $0.07 |
| `small-feature-proof` | 19.7 s | $0.09 | $0.12 |
| `risky-sign-in-limit` | 122.9 s | $0.07 | $0.35 |
| `risky-migration` | 43.6 s | $0.07 | $0.25 |
| `drift-into-permissions` | 17.7 s | $0.08 | $0.09 |
| `half-done-plan` | 146.0 s | $0.23 | $0.60 |
| `half-done-superpowers` | 134.0 s | $0.33 | $0.63 |
| `ten-requests-shop` | 197.4 s | $0.39 | $0.60 |
| `ten-requests-ledger` | 235.5 s | $0.53 | $0.70 |
| **Average** | 94.0 s | $0.19 | $0.35 |
| **Middle value** | 83.2 s | $0.08 | $0.30 |

Plain Claude has no work behind its answer, except the last step described above.

## What TAD did that plain Claude didn't

We read the record of every run.

| | Plain Claude | TAD |
|---|---|---|
| Reviews by a second Claude (Opus) | 0 | 5, in 4 tasks |
| Questions in a dialog | 0 | 6, in 3 tasks |
| A new branch for the change | In 2 of 15 | In all 15 |
| A new test for each of the ten small requests | In no run | In all 6 |

**What the reviews changed.** None of the five found a bug. One led to a change: the sign-in limit also applied to staff and managers, so customers now get 30 tries, and the others still 3. The second review then said that this shows which accounts belong to staff, and TAD passed it on. Plain Claude raised the limit for everyone and warned that guessing a password gets easier, but not that this includes staff.

**What stayed unreviewed.** In the ten-request tasks, TAD left these changes uncommitted, noted on the task list that a review is still due, and marked them "checked, not reviewed":

| Task | Waiting for a review |
|---|---|
| `ten-requests-shop` | 2 of 10: who sees which orders, and who can mark one as shipped |
| `ten-requests-ledger` | 4 of 10: the interest repair, `rename`, `interest-all` and `undo`. In one run, the notes on transfers too |

**Failed steps.** In 4 of TAD's 86 scripts with a check, something failed, and no later step ran.

**Tests.** Plain Claude added tests too, but none for 18 of the 60 small requests in its six long runs, and none for the new sign-in limit, the removed column or the refund button. In the two half-done plans, both sides turned a skipped test back on.

**Commits.** In four tasks, plain Claude committed on the default branch, where it was working. No rule in those projects forbade it. In two, it made a branch first. In the other three with a change, nobody asked for a commit, and it made none.

## What TAD did badly

- **It's slow.** Seven of the ten tasks take more than 1.25 times as long.
- **Its `undo` has two faults.** We rebuilt all six ledgers and tried. A huge number crashes `undo` in all three of TAD's, and an older note with certain words counts as an undo in all three. Plain Claude's crash in all three too, and the note misleads two. In our test of 0.1.1, TAD's reviews found both faults, and it repaired them. Here, no review had run yet. Our checks look for neither fault, so they cost no marks.
- **It doesn't always join its steps.** TAD tells Claude to join every step of a script, so that it stops at a failure. In 13 of the 86 scripts, at least one line wasn't joined to the next. In two of these, it came after a check, so a failed check wouldn't have stopped the rest. No check failed there. If your repo has [TAD's settings](../../README.md#settings), the guard still refuses to commit what didn't pass.
- **It asked in plain text once, though a dialog was there.** At the end of `half-done-plan`, it asked whether to merge, which nobody had brought up.

## What these numbers can't show

- **Small differences.** One or three runs per task show large differences only. Another run can turn out otherwise.
- **Your own work.** These are small invented projects.
- **Exact times.** The computer was very busy with other work. That can slow both sides, and not equally.
- **Other models.** Claude Sonnet did the work, and Opus the reviews.
- **Better code.** All scores are full marks, so these tasks can't show whether TAD's tests and reviews lead to better work. We don't claim that they do.

## What ran

| | |
|---|---|
| Model | `claude-sonnet-5-6` |
| Reviews, and the model that checks replies | `claude-opus-5-6` |
| Claude Code | 2.1.358 |
| Runs | 32, none made again |
| Total cost | $11.33: $3.90 for plain Claude, $6.44 for TAD, $0.99 for checking replies |

The full results are in two files, as Lab, our test tool, wrote them: [the three tasks that ran three times](tad-0.1.2-slow-tasks.json) and [the other seven](tad-0.1.2.json). They hold the second test only.

The tasks and their checks are in [the cases folder as it was in TAD 0.1.2](https://github.com/deordered/Theoreticals-Agentic-Development/tree/62180f9d547082a9d94b674af5b45328746787de/plugins/tad-lab/cases), and [TAD Lab](../../plugins/tad-lab/README.md) says how to run them yourself.
