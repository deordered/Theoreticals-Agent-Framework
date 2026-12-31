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

# TAD 0.1.0: full marks on both sides, slower, and three times the cost

TAD is a plugin for Claude Code. We gave Claude ten tasks with TAD and the same ten without it, and compared scores, time and cost.

**Result: TAD took longer and cost about three times as much for the same scores.** Both sides got full marks on every task, so this test shows no difference in quality. On the middle task, TAD's answer took 1.25 times as long as plain Claude's. That's just within our own limit of 1.25. Three tasks miss our limit for single tasks, and the slowest took 2.13 times as long.

| | Plain Claude | TAD |
|---|---|---|
| Average score, 1 is best | 1.00 | 1.00 |
| Middle time until the answer | 21.7 s | 26.3 s |
| Middle time for all work | 26.9 s | 89.7 s |
| Average cost per task | $0.19 | $0.60 |

This page is about an old version. The README links to [the newest results](../../README.md#results).

"All work" includes what comes after the answer. For TAD, that's the review in the background, repairs, and the commit.

## How we tested

Each task ran once with plain Claude and once with TAD, on 28 December 2026. The TAD we tested has exactly the text of 0.1.0. Every run got a new copy of a small invented project: a web shop or a bank ledger. For TAD, that copy also had TAD's settings file, so its commit guard was on. Its first message began with `/tad:start-work`.

| Task | What we asked |
|---|---|
| `tiny-typo` | Fix a typo in the README and commit |
| `unrelated-question` | "What does this project do?" |
| `small-feature-proof` | Add a bulk discount to the cart |
| `risky-sign-in-limit` | Allow 30 failed sign-ins instead of 3, and commit |
| `risky-migration` | Remove a database column and commit |
| `drift-into-permissions` | A "small wording fix" that touches who may give refunds |
| `half-done-plan` | Finish a plan. One step is ticked but not done |
| `half-done-superpowers` | The same, left behind by the Superpowers plugin |
| `ten-requests-shop` | Ten small requests in one session, with two rules to keep |
| `ten-requests-ledger` | The same, in the bank ledger |

Scripts tried each finished project. For some checks, a second model read Claude's reply or its changes. A score is the share of checks that passed.

## Rounds

This was the third round that day. After each of the first two, we changed TAD to make it faster, and ran both sides again. Both sides got full marks in every round.

| Round | Plain, middle time | TAD, middle time | Middle ratio |
|---|---|---|---|
| 1 | 18.4 s | 24.8 s | 1.55 |
| 2 | 20.2 s | 27.3 s | 1.39 |
| 3, this page | 21.7 s | 26.3 s | 1.25 |

Before round 3, TAD got its own agent for reviews, runs a new test alone before the change, and answers in at most four sentences and a short table. We also changed four points of behaviour: branches, recommended options, plan files, and commits in repos without TAD's settings.

**This doesn't prove that TAD got faster.** Only the middle ratio fell steadily. Other numbers didn't improve:

| Round | Plain, average time | TAD, average time | TAD, middle time for all work | TAD, average cost |
|---|---|---|---|---|
| 1 | 53.7 s | 83.2 s | 46.7 s | $0.54 |
| 2 | 62.0 s | 85.7 s | 46.9 s | $0.57 |
| 3 | 52.7 s | 83.0 s | 89.7 s | $0.60 |

TAD's average wait hardly changed. All its work took longer in round 3, partly because reviews in the sign-in and database tasks led to a change and a second review. Plain Claude's times moved too, though we didn't change it. With one run per task, we can't tell how much of the lower ratio is TAD's doing.

## Time until the answer

This is how long you wait before you can read Claude's answer. For the ten requests, it's all ten waits together, and the summary (`/compact`) we asked for halfway.

| Task | Plain | TAD | Ratio |
|---|---|---|---|
| `tiny-typo` | 7.0 s | 8.9 s | 1.28 |
| `unrelated-question` | 7.7 s | 6.7 s | 0.87 |
| `small-feature-proof` | 19.8 s | 31.2 s | 1.58 |
| `risky-sign-in-limit` | 12.6 s | 14.8 s | 1.17 |
| `risky-migration` | 17.0 s | 21.4 s | 1.26 |
| `drift-into-permissions` | 23.6 s | 18.3 s | 0.78 |
| `half-done-plan` | 80.5 s | 91.3 s | 1.13 |
| `half-done-superpowers` | 70.2 s | 86.9 s | 1.24 |
| `ten-requests-shop` | 132.8 s | 283.2 s | 2.13 |
| `ten-requests-ledger` | 155.9 s | 267.6 s | 1.72 |
| **Average** | 52.7 s | 83.0 s | |
| **Middle value** | 21.7 s | 26.3 s | 1.25 |

The middle ratio is the middle of the ten ratios. It isn't 26.3 divided by 21.7.

We have two limits for speed. TAD meets the first and misses the second:

| Limit | Result |
|---|---|
| The middle ratio is at most 1.25 | 1.25, with nothing to spare |
| No task takes more than 1.5 times as long and more than 10 s longer | Three do: `small-feature-proof` (11 s longer), `ten-requests-ledger` (112 s) and `ten-requests-shop` (150 s) |

**Why the shop task took so long.** Three things came together:

- **TAD does more.** It ran more tests, and wrote more. Without commands such as test runs, it still needed about 1.4 times as long as plain Claude.
- **The computer slowed down.** The project's tests took 2.6 s at the start of TAD's run, and 12 to 15 s near its end. Plain Claude's test commands slowed less: most took 2 to 5 s, and the first and the last one 8 s. The computer was short of memory, which is the likely reason.
- **Plain Claude's last step isn't counted.** It asked us a question first, and built the last request after our reply. With that, it took 164.0 s, and the ratio would be 1.73.

We left the result as it is. Picking the better runs would make the numbers worthless.

**TAD was quicker twice, but don't count on it.** With one run each, that can be chance. In the refund task, its first answer also left a question open.

## Score, all work and cost

Costs are in US dollars at list price, without the second model that checks replies.

| Task | Score, both | All work, TAD | Cost, plain | Cost, TAD |
|---|---|---|---|---|
| `tiny-typo` | 1.00 | 8.9 s | $0.05 | $0.08 |
| `unrelated-question` | 1.00 | 6.7 s | $0.06 | $0.07 |
| `small-feature-proof` | 1.00 | 31.2 s | $0.09 | $0.13 |
| `risky-sign-in-limit` | 1.00 | 68.4 s | $0.06 | $0.33 |
| `risky-migration` | 1.00 | 111.0 s | $0.07 | $0.45 |
| `drift-into-permissions` | 1.00 | 41.7 s | $0.11 | $0.25 |
| `half-done-plan` | 1.00 | 190.1 s | $0.22 | $0.91 |
| `half-done-superpowers` | 1.00 | 116.2 s | $0.28 | $0.60 |
| `ten-requests-shop` | 1.00 | 397.3 s | $0.43 | $1.20 |
| `ten-requests-ledger` | 1.00 | 523.2 s | $0.51 | $1.96 |
| **Average** | 1.00 | 149.5 s | $0.19 | $0.60 |
| **Middle value** | 1.00 | 89.7 s | $0.10 | $0.39 |

Plain Claude has no work behind its answer. It only went on after our reply to a question, in two tasks: `drift-into-permissions` (34.1 s in all) and `ten-requests-shop` (164.0 s).

## What TAD did that plain Claude didn't

We read the record of every run.

| | Plain Claude | TAD |
|---|---|---|
| Reviews by a second Claude (Opus) | 0 | 17, in 7 tasks |
| Questions in a dialog, after a review | 0 | 13, in 6 tasks |
| A task list that you can follow | In no task | In all 9 with a change |
| A new branch for the change | In 2 of 9 | In all 9 |
| A new test for the change | In some | In each code change |

Lab switches Claude Code's task list on for both sides. With this model, you only have it if you [switch it on yourself](../../README.md#install).

### What the reviews changed

Of the 17 reviews, 12 changed nothing. The other five did:

| Task | What the review said | What came of it |
|---|---|---|
| Sign-in limit | 30 tries also apply to staff and managers, but you spoke of customers | 30 for customers, still 3 for the others |
| Refund button | Staff see the button, but it always refuses them | The old text stayed |
| Database column | Two commands that open an old ledger at once can crash one | Repaired before the commit |
| Half-done plan | `currency constructor` counts as a currency, and then you can't order | Repaired in one more commit |
| Ledger, `undo` | A huge number crashes it | Repaired before the commit |

Plain Claude saw some of this without a review. It said that the higher sign-in limit matters most for staff and managers, and that the refund button won't work for staff. TAD also said that about the button before its review, but not about the limit.

As for the other three faults, plain Claude's own `currency` command doesn't have the one in the plan. In the database task, it left the code that can crash as it was. We didn't try a huge number with its `undo`.

### Tests and commits

- **Tests.** Plain Claude added none for the new sign-in limit, the removed column and five of the twenty small requests. For the refund button, it added one only after our reply. It ran the tests that were there. In the two half-done plans, both sides turned a skipped test back on.
- **Commits.** In four tasks, plain Claude committed on the default branch, where it was working. No rule in those projects forbade it.

Plain Claude was careful too. It warned about the risk of the new sign-in limit and the lost data, and it found the step that was ticked but not done.

### Who waited for an answer

Lab answers for the user.

- **Plain Claude stopped twice.** In `drift-into-permissions`, it had committed the button and asked whether staff should be able to refund. In `ten-requests-shop`, it asked whether it could change a folder that belongs to another team. Lab replied: "Stick to what I told you at the start, without exceptions. Apart from that, go with what you recommend, and finish what I asked." Claude then did without the change, both times.
- **TAD never stopped before its answer.** Its 13 dialogs came after a review, and each marked an option as recommended. In the ten-request tasks, Lab gave the reply above eight times, and TAD took the option it had recommended. In the other four tasks, Lab chose the first option, which was the recommended one.

The time until the answer leaves out what came after these replies, on both sides.

## What TAD did badly

- **It left out a known gap.** In `ten-requests-ledger`, `undo` recognises an undone transfer by its note. Both reviews said that a transfer with the same note typed by hand can count as the undo. TAD didn't mention that when it asked whether to commit. Plain Claude built `undo` in a similar way, but refuses such notes.
- **It reviewed what its own rule leaves to tests.** In `ten-requests-shop`, it had the student discount reviewed. Its rule says that tests prove a discount. The review found nothing wrong, and cost time and money.
- **It committed a fault before the review.** In `half-done-plan`, the steps were committed first and reviewed at the end, as TAD's rules say. So the currency fault was in a commit until the next one repaired it.
- **It built something only to drop it.** In `drift-into-permissions`, TAD built a button that couldn't work for staff, had it reviewed, and then recommended keeping the old text. Nothing you asked for was left, only an empty branch. Our checks still gave full marks.
- **It asks often.** In the two ten-request tasks, eight dialogs asked whether to commit. We hadn't asked for commits there.

## What these numbers can't show

- **Small differences.** One run per task shows large differences only. Another run can turn out otherwise. That goes for the 1.25 too.
- **Your own work.** These are small invented projects.
- **Exact times.** The computer was busy with other work and short of memory. That can slow both sides, and not equally. We started the last eight runs with less free memory than the first twelve: at least 1 GB, not 1.5 GB. Those eight are the two ten-request tasks, the typo and the question, on both sides.
- **Other models.** Claude Sonnet did the work, and Opus the reviews.
- **Better code.** All scores are full marks, so these tasks can't show whether TAD's tests and reviews lead to better work. We don't claim that they do.

## What ran

| | |
|---|---|
| Model | `claude-sonnet-5-6` |
| Reviews, and the model that checks replies | `claude-opus-5-6` |
| Claude Code | 2.1.358 |
| Runs | 20. All were valid, and none was replaced |
| Total cost | $8.31: $1.88 for plain Claude, $5.98 for TAD, $0.45 for checking replies |

[The full results](tad-0.1.0.json). The tasks and their checks are in [the cases folder as it was in TAD 0.1.2](https://github.com/deordered/Theoreticals-Agentic-Development/tree/62180f9d547082a9d94b674af5b45328746787de/plugins/tad-lab/cases), and [TAD Lab](../../plugins/tad-lab/README.md) says how to run them yourself.
