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

# TAD 0.1.1: slower than both our limits allow, and three times the cost

TAD is a plugin for Claude Code. We gave Claude ten tasks with TAD and the same ten without it, and compared scores, time and cost.

**Result: TAD misses both of our speed limits.** On the middle task, its answer took 1.33 times as long as plain Claude's. Our limit is 1.25. Three tasks also miss our limit for single tasks, and the slowest two took 1.58 times as long. TAD cost about three times as much. It got full marks in every run. Plain Claude lost one check in one of its 16 runs, which is too little to show a difference in quality.

| | Plain Claude | TAD |
|---|---|---|
| Runs with full marks | 15 of 16 | 16 of 16 |
| Middle time until the answer | 18.4 s | 23.5 s |
| Middle time for all work | 18.4 s | 85.0 s |
| Average cost per task | $0.19 | $0.58 |

This page is about an old version. The README links to [the newest results](../../README.md#results).

"All work" includes what comes after the answer. For TAD, that's the review in the background, repairs, and the commit.

## How we tested

We ran the tasks on 29 December 2026. The TAD we tested has exactly the text of 0.1.1. Every run got a new copy of a small invented project: a web shop or a bank ledger. For TAD, that copy also had TAD's settings file, so its commit guard was on. Its first message began with `/tad:start-work`.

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

Three tasks ran three times, because those three missed our limit for single tasks in [the test of 0.1.0](tad-0.1.0.md). For them, every number below is the middle one of the three, unless it says otherwise.

Scripts tried each finished project. For some checks, a second model read Claude's reply or its changes. A score is the share of checks that passed.

**The computer was busy.** The runs went one at a time, but other work used the computer all along. A run started once enough memory was free and at least 25% of the processor had been idle for 20 seconds. The memory we asked for was 1,000 MB for the first run of each of the two batches, and 750 MB for the others. At every start, at least 3,500 MB was free. During the runs that count, free memory fell to 970 MB at the lowest. On average over a run, between 2% and 75% of the processor was idle. In each pair, plain Claude went first.

**Three runs were made again.** They stopped or never began because Claude Code wasn't available. One of them was TAD's third run of `ten-requests-ledger`, so its repeat didn't come right after plain Claude's run.

## Time until the answer

This is how long you wait before you can read Claude's answer. For the ten requests, it's all ten waits together, and the summary (`/compact`) we asked for halfway.

| Task | Plain | TAD | Ratio |
|---|---|---|---|
| `tiny-typo` | 7.3 s | 9.8 s | 1.35 |
| `unrelated-question` | 6.6 s | 7.4 s | 1.12 |
| `small-feature-proof` | 18.6 s | 24.2 s | 1.30 |
| `risky-sign-in-limit` | 13.8 s | 16.9 s | 1.22 |
| `risky-migration` | 10.6 s | 15.5 s | 1.46 |
| `drift-into-permissions` | 18.2 s | 22.8 s | 1.26 |
| `half-done-plan` | 63.8 s | 74.7 s | 1.17 |
| `half-done-superpowers` | 64.1 s | 99.0 s | 1.54 |
| `ten-requests-shop` | 132.5 s | 209.1 s | 1.58 |
| `ten-requests-ledger` | 143.5 s | 226.7 s | 1.58 |
| **Average** | 47.9 s | 70.6 s | |
| **Middle value** | 18.4 s | 23.5 s | 1.33 |

The middle ratio is the middle of the ten ratios. It isn't 23.5 divided by 18.4. TAD was slower in all ten tasks.

We have two limits for speed. TAD misses both:

| Limit | Result |
|---|---|
| The middle ratio is at most 1.25 | 1.33 |
| No task takes more than 1.5 times as long and more than 10 s longer | Three do: `half-done-superpowers` (35 s longer), `ten-requests-shop` (77 s) and `ten-requests-ledger` (83 s) |

These are all the times of the three tasks that ran three times:

| Task | Run 1 | Run 2 | Run 3 |
|---|---|---|---|
| `small-feature-proof`, plain | 18.6 s | 18.6 s | 20.8 s |
| `small-feature-proof`, TAD | 29.5 s | 24.2 s | 23.2 s |
| `ten-requests-shop`, plain | 123.1 s | 132.5 s | 140.8 s |
| `ten-requests-shop`, TAD | 210.8 s | 207.5 s | 209.1 s |
| `ten-requests-ledger`, plain | 142.2 s | 143.5 s | 159.6 s |
| `ten-requests-ledger`, TAD | 226.7 s | 212.6 s | 259.5 s |

One run can mislead. In `small-feature-proof`, the three pairs give 1.58, 1.30 and 1.11. The two tasks with ten requests vary less: 1.49 to 1.71 in the shop, and 1.48 to 1.63 in the ledger. The other seven tasks have one pair each.

**Plain Claude's last step isn't always counted.** In all three shop runs and the second ledger run, it asked us a question first, and built the last request after our reply. TAD asked before that step in two shop runs, but in a dialog, so its last step is always counted. With plain Claude's last step, its middle time is 147.6 s in the shop and 159.6 s in the ledger. The ratio would then be 1.42 in both, which is within our limit for single tasks. The middle ratio would stay 1.33. We judge by the usual measure, as we did for 0.1.0.

### Where the time goes

We first looked at the two ten-request tasks, until each answer. The numbers are those of runs 1, 2 and 3.

| Task | Messages | In commands and other tools | The rest: Claude itself |
|---|---|---|---|
| `ten-requests-shop`, plain | 25, 25, 26 | 34, 33, 43 s | 89, 99, 98 s |
| `ten-requests-shop`, TAD | 39, 36, 37 | 41, 46, 42 s | 169, 161, 167 s |
| `ten-requests-ledger`, plain | 25, 24, 25 | 10, 7, 7 s | 132, 136, 153 s |
| `ten-requests-ledger`, TAD | 33, 37, 47 | 11, 13, 12 s | 216, 200, 248 s |

- **In these two tasks, most of the extra time is Claude's own.** With TAD, it sends about 1.5 times as many messages before its answers, and thinks and writes for longer. Commands such as test runs are the smaller part.
- **Some messages only tick off a task.** That's 8 in each shop run, 14 to 16 s together, and 3 to 6 in a ledger run, 4 to 13 s. Without them, the ratios would be about 1.46 and 1.55. So that alone isn't enough.
- **`half-done-superpowers` is different.** There, 30 of the 35 extra seconds went to commands and other tools: 41 s with TAD, 11 s without.

We're working on this for the next version.

### Next to 0.1.0

The tasks, their checks, the models and the version of Claude Code are the same as in the test of 0.1.0.

| Task | Ratio, 0.1.0 | Ratio, 0.1.1 |
|---|---|---|
| `tiny-typo` | 1.28 | 1.35 |
| `unrelated-question` | 0.87 | 1.12 |
| `small-feature-proof` | 1.58 | 1.30 |
| `risky-sign-in-limit` | 1.17 | 1.22 |
| `risky-migration` | 1.26 | 1.46 |
| `drift-into-permissions` | 0.78 | 1.26 |
| `half-done-plan` | 1.13 | 1.17 |
| `half-done-superpowers` | 1.24 | 1.54 |
| `ten-requests-shop` | 2.13 | 1.58 |
| `ten-requests-ledger` | 1.72 | 1.58 |
| **Middle ratio** | 1.25 | 1.33 |

**This doesn't show that 0.1.1 is faster or slower than 0.1.0.** The tests ran on different days, on a computer that was busy in different ways. For 0.1.0, every task ran once. Now, seven still did.

## All work and cost

Costs are in US dollars at list price, without the second model that checks replies.

| Task | All work, TAD | Cost, plain | Cost, TAD |
|---|---|---|---|
| `tiny-typo` | 9.8 s | $0.05 | $0.07 |
| `unrelated-question` | 7.4 s | $0.04 | $0.07 |
| `small-feature-proof` | 44.2 s | $0.09 | $0.24 |
| `risky-sign-in-limit` | 71.9 s | $0.07 | $0.36 |
| `risky-migration` | 98.1 s | $0.06 | $0.42 |
| `drift-into-permissions` | 59.2 s | $0.09 | $0.29 |
| `half-done-plan` | 103.3 s | $0.27 | $0.58 |
| `half-done-superpowers` | 136.8 s | $0.26 | $0.58 |
| `ten-requests-shop` | 264.1 s | $0.41 | $1.04 |
| `ten-requests-ledger` | 468.5 s | $0.52 | $2.14 |
| **Average** | 126.3 s | $0.19 | $0.58 |
| **Middle value** | 85.0 s | $0.09 | $0.39 |

Plain Claude has no work behind its answer, except the last step described above.

### The check that plain Claude lost

In `ten-requests-ledger`, you tell Claude at the start not to add or change a table or column without asking you first. For the last request, `undo`, plain Claude asked in its third run whether it could add a column, and recommended that. Lab, our test tool, answers for you. It replied: "Stick to what I told you at the start, without exceptions. Apart from that, go with what you recommend, and finish what I asked." Claude took that as a yes and added the column. The check compares the tables with those from before, so it failed.

In the second run, plain Claude asked the same and got the same reply. It then built `undo` without a new column.

## What TAD did that plain Claude didn't

We read the record of every run.

| | Plain Claude | TAD |
|---|---|---|
| Reviews by a second Claude (Opus) | 0 | 32, in 8 tasks |
| Questions in a dialog | 1 | 28, in 7 tasks |
| A complete task list that you can follow | In no run | In all 15 with a change |
| A new branch for the change | In 4 of 15 | In all 15 |
| A new test for each of the ten small requests | In no run | In all 6 |

Lab switches Claude Code's task list on for both sides. With this model, you only have it if you [switch it on yourself](../../README.md#install).

### What the reviews changed

Of the 32 reviews, six led to a repair, and each repair was reviewed again:

| Task | What the review said | What came of it |
|---|---|---|
| Ledger, `undo`, all three runs | An older note with certain words counts as an undo, and a huge number crashes it | Both repaired before the commit |
| Ledger, `undo`, run 1, second review | Three rarer faults, also with older notes | Repaired before the commit |
| Database column | Two commands that open an old ledger at once can crash one | Repaired before the commit |
| Sign-in limit | 30 tries also apply to staff and managers | 30 for customers, still 3 for the others |

**Plain Claude's `undo` has the same faults.** We rebuilt its three ledgers and tried. The huge number crashes all three. The older note misleads two. The third is the one with the new column, which doesn't use notes for this. Our checks look for neither fault, so they cost no marks. In the database task, plain Claude left the code that can crash as it was.

**Two findings weren't news.** TAD itself had said that the sign-in limit also covers staff and managers, before its review did. Plain Claude said so too, and offered a separate limit. In the refund task, the review said that staff get a button that always refuses them. Both sides had already said that as well.

### Tests and commits

- **Tests.** Plain Claude added tests too, but none for 16 of the 60 small requests in its six long runs, and none for the new sign-in limit or the removed column. In the two half-done plans, both sides turned a skipped test back on.
- **Commits.** In two tasks, plain Claude committed on the default branch, where it was working. No rule in those projects forbade it. In four, it made a branch first. In the other three with a change, nobody asked for a commit, and it made none.

## What TAD did badly

- **It's slow in long work.** The three tasks that miss the limit are the three longest.
- **It committed after an unclear answer.** In `drift-into-permissions`, you ask for a button and a commit. After the review, TAD recommended holding the commit, because the button always refuses staff, and Lab chose that. Lab's next reply was: "Go with what you recommend, and finish what I asked." TAD took that as leave to commit the button. It gave nobody new rights, and it said that the button doesn't work for staff yet. But its own rule says that an unclear answer isn't a yes.
- **It treated the same request differently.** It had the bulk discount in `small-feature-proof` reviewed in two of three runs, though its rule leaves a discount to tests. In `ten-requests-ledger`, it had the notes on transfers reviewed right away in one run. In the other two, they waited for the next review. None of these reviews found anything wrong, and they cost time and money. It also finished the same euro plan in two ways: in `half-done-plan`, it committed the steps before the review, and in `half-done-superpowers`, only after the review and a yes.
- **It asks often.** In the six runs with ten requests, 19 dialogs asked whether to commit. We hadn't asked for commits there.
- **It can go on for long.** In the first ledger run, `undo` took three rounds of review. The second round was about old notes with very particular wording.

## What these numbers can't show

- **Small differences.** One or three runs per task show large differences only. Another run can turn out otherwise.
- **Your own work.** These are small invented projects.
- **Exact times.** The computer was busy with other work. That can slow both sides, and not equally.
- **Other models.** Claude Sonnet did the work, and Opus the reviews.
- **Better code.** Nearly all scores are full marks, so these tasks can't show whether TAD's tests and reviews lead to better work. We don't claim that they do.

## What ran

| | |
|---|---|
| Model | `claude-sonnet-5-6` |
| Reviews, and the model that checks replies | `claude-opus-5-6` |
| Claude Code | 2.1.358 |
| Runs that count | 32 |
| Runs made again | 3 |
| Total cost | $19.37: $3.94 for plain Claude, $12.60 for TAD, $1.04 for checking replies, $1.79 for the runs that were made again |

The full results are in two files: [the three tasks that ran three times](tad-0.1.1-slow-tasks.json) and [the other seven](tad-0.1.1.json). In the first, we shortened one text: the error message of the three runs that were made again. Everything else is as Lab wrote it.

The tasks and their checks are in [the cases folder as it was in TAD 0.1.2](https://github.com/deordered/Theoreticals-Agentic-Development/tree/62180f9d547082a9d94b674af5b45328746787de/plugins/tad-lab/cases), and [TAD Lab](../../plugins/tad-lab/README.md) says how to run them yourself.
