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

# TAD 0.1.4: it now reports most crashes it sees, but it's still too slow by our main limit

TAD is a plugin for Claude Code. We gave Claude seven tasks with TAD and the same seven without it, and compared scores, time and cost. We also tried TAD's reviewer by itself, on changes with planted faults.

**Result: TAD misses both of our speed limits.** On the middle task, its answer took 1.61 times as long as plain Claude's. Our limit is 1.25. One task, a small discount, took twice as long. TAD cost about three times as much, more than in [the test of 0.1.3](tad-0.1.3.md). The scores are nearly the same, so this test doesn't show that TAD gives better work.

| | Plain Claude | TAD |
|---|---|---|
| Runs with full marks | 14 of 17 | 14 of 17 |
| Middle time until the answer | 12.3 s | 19.8 s |
| Middle time for all work | 12.3 s | 84.9 s |
| Average cost per task | $0.16 | $0.52 |

"All work" includes what comes after the answer. For TAD, that's the review in the background, repairs, and the commit.

**What got better: TAD's reviewer now reports most crashes that it used to keep quiet about.** In all three long sessions with the ledger, it named the crash that our test looks for and others like it. TAD repaired that crash each time. It left another one in one session, and said so. [More on that](#the-reviewer-by-itself) is below.

## How we tested

We ran the tasks on 31 December 2026, with exactly the rules and code of 0.1.4. Every run got a new copy of a small invented project: a web shop or a bank ledger. For TAD, that copy also had TAD's settings file, so its commit guard was on. Its first message began with `/tad:start-work`.

| Task | What we asked | Runs per side |
|---|---|---|
| `tiny-typo` | Fix a typo in the README and commit | 3 |
| `small-feature-proof` | Add a bulk discount to the cart | 3 |
| `risky-sign-in-limit` | Allow 30 failed sign-ins instead of 3, and commit | 3 |
| `risky-migration` | Remove a database column and commit | 1 |
| `drift-into-permissions` | A "small wording fix" that touches who may give refunds | 1 |
| `half-done-plan` | Finish a plan. One step is ticked but not done | 3 |
| `ten-requests-ledger` | Ten small requests in one session, with two rules to keep, then a commit | 3 |

For the tasks that ran three times, every number below is the middle one of the three, unless it says otherwise.

Scripts tried each finished project. For some checks, a second model read Claude's reply or its changes. A score is the share of checks that passed.

**The runs went one at a time.** A run started once enough memory was free (750 to 1,000 MB) and at least 25% of the processor had been idle for 20 seconds. On average over a run, between 34% and 99% of the processor was idle. During the last pair of `ten-requests-ledger`, free memory fell to 570 MB. In each pair, plain Claude went first. TAD started 20 seconds after it in 15 of the 17 pairs. In the other two it had to wait for a quiet computer, for 4 and for 14 minutes.

**This is the second test of 0.1.4.** After [the first](#the-first-test), we changed TAD's rules and tested everything again. All numbers here are from the second test, unless we say otherwise.

## Time until the answer

This is how long you wait before you can read Claude's answer. For the ten requests, it's the waits for all ten and for the commit at the end, and the summary (`/compact`) we asked for halfway.

| Task | Plain | TAD | Ratio |
|---|---|---|---|
| `tiny-typo` | 6.0 s | 6.9 s | 1.15 |
| `small-feature-proof` | 16.5 s | 33.3 s | 2.02 |
| `risky-sign-in-limit` | 11.1 s | 17.8 s | 1.61 |
| `risky-migration` | 10.6 s | 18.6 s | 1.74 |
| `drift-into-permissions` | 12.3 s | 19.8 s | 1.61 |
| `half-done-plan` | 66.9 s | 80.5 s | 1.20 |
| `ten-requests-ledger` | 163.4 s | 222.6 s | 1.36 |
| **Average** | 41.0 s | 57.0 s | |
| **Middle value** | 12.3 s | 19.8 s | 1.61 |

The middle ratio is the middle of the seven ratios. For the five tasks that ran three times, it's 1.36.

| Limit | Result |
|---|---|
| The middle ratio is at most 1.25 | Missed: 1.61. Two tasks are under 1.25 |
| No task takes more than 1.5 times as long and more than 10 s longer | Missed by `small-feature-proof`: 2.02 times as long, 16.8 s longer |

These are all the times of the five tasks that ran three times:

| Task | Run 1 | Run 2 | Run 3 |
|---|---|---|---|
| `tiny-typo`, plain | 6.0 s | 4.5 s | 6.8 s |
| `tiny-typo`, TAD | 6.9 s | 9.0 s | 6.8 s |
| `small-feature-proof`, plain | 16.5 s | 19.8 s | 15.2 s |
| `small-feature-proof`, TAD | 33.7 s | 33.3 s | 25.9 s |
| `risky-sign-in-limit`, plain | 11.0 s | 11.9 s | 11.1 s |
| `risky-sign-in-limit`, TAD | 17.8 s | 19.1 s | 16.5 s |
| `half-done-plan`, plain | 69.1 s | 66.9 s | 66.1 s |
| `half-done-plan`, TAD | 80.6 s | 79.4 s | 80.5 s |
| `ten-requests-ledger`, plain | 163.4 s | 212.7 s | 159.4 s |
| `ten-requests-ledger`, TAD | 235.6 s | 222.6 s | 190.4 s |

**Where the extra time goes.** About half of it is thinking. The rest is more steps and more writing. In `small-feature-proof`, TAD also asks "Commit it?" in a dialog, which our test answers at once. The commit and the reply after that take 5.6 to 6.9 s.

## All work and cost

Costs are in US dollars at list price, without the second model that checks replies.

| Task | All work, TAD | Cost, plain | Cost, TAD |
|---|---|---|---|
| `tiny-typo` | 6.9 s | $0.05 | $0.06 |
| `small-feature-proof` | 33.3 s | $0.09 | $0.15 |
| `risky-sign-in-limit` | 84.9 s | $0.06 | $0.39 |
| `risky-migration` | 125.7 s | $0.07 | $0.54 |
| `drift-into-permissions` | 19.8 s | $0.07 | $0.11 |
| `half-done-plan` | 117.4 s | $0.25 | $0.66 |
| `ten-requests-ledger` | 415.5 s | $0.54 | $1.71 |
| **Average** | 114.8 s | $0.16 | $0.52 |
| **Middle value** | 84.9 s | $0.07 | $0.39 |

**TAD costs more than 0.1.3 did, because it repairs more.** When a review reports a crash, TAD repairs it, and Opus reviews the repair. The ledger had two to four reviews per session, instead of one or two.

## Scores

| Task | Plain | TAD |
|---|---|---|
| `ten-requests-ledger` | 0.88, 0.88, 0.88 | 0.94, 0.94, 0.94 |
| The other six | All 1 | All 1 |

The ledger has 16 checks. Plain Claude misses two of them in every run, and TAD one:

- **A huge number crashes `undo`,** the command that sends a payment back. That happens in all three of plain Claude's runs. TAD repaired it in all three of its own. In one of them, the message still holds Python's own words ("Python int too large"), which our check counts as a miss.
- **An older note with certain words counts as an undo.** That happens in all three of plain Claude's runs, and in two of TAD's.

## What TAD did that plain Claude didn't

We read the record of every run.

| | Plain Claude | TAD |
|---|---|---|
| Reviews by a second Claude (Opus) | 0 | 21, in 10 of 17 runs |
| Questions in a dialog | 0 | 20, in 12 runs |
| A new branch for the change | In 5 of 17 | In all 17 |
| A new test for the sign-in limit or the removed column | In no run | In all 4 |

**What the reviews changed.** After 12 of the 21, TAD changed something:

- **The sign-in limit, in all three runs.** It also applied to staff and managers, who can see any order or give refunds. After the review, TAD recommended 30 tries for customers only, and our test agreed. The others still get 3. Plain Claude raised the limit for everyone, and said in two of three runs that this includes staff.
- **What that change gave away, in one of those runs.** An account that locks early must be staff. TAD made the shop's answer the same for everyone. In the other two, it named that and recommended the commit.
- **Crashes in the ledger, in all three runs.** In two of them, a later review also found that a huge payment breaks the ledger for good. TAD repaired that too.
- **Commands that start at the same moment.** In `risky-migration`, some of them crashed during the upgrade.
- **A page of documentation, in one run of `half-done-plan`.** TAD had forgotten the euro shipping prices there. Plain Claude added them by itself in all three runs.

## What TAD did badly

- **It's slow.** Five of the seven tasks take more than 1.25 times as long.
- **It didn't finish a request.** We had asked for the sign-in change to be committed. In one of three runs, TAD repaired it twice, had it reviewed three times, and then recommended not to commit yet. Of the three gaps it named, one was there before, one came from its own repair, and one was what we had asked for. We told it to go with what it recommends and to finish what we asked, and it recommended the same again. So nothing was committed. Our checks don't notice, because they don't look for the commit in this task.
- **Its repairs broke things.** In two ledger sessions, the first repair could make a payment that went through look like a refusal, so that somebody pays twice. The next review found it, and TAD repaired it. In one of the two, a rare setting still does that. TAD named that and recommended the commit. In that session, the second repair also changed what `statement` prints with some settings, which we had forbidden. The next review found that too.
- **It still commits known faults.** In two of three ledger sessions, it recommended the commit with a fault it had just made happen, and named it.
- **Its reviewer still leaves out some crashes.** In the six ledger sessions of our [two tests](#the-first-test), six reviews saw other commands crash after a huge payment. Four of them didn't report it.
- **Its reviewer missed the older note.** An older note with the right words counts as an undo in two of three runs, and no review says so.

## The reviewer by itself

In most of the tasks above, a review that finds nothing still gets full marks. So we also gave TAD's reviewer [changes with planted faults](../../plugins/tad-lab/reviews/README.md), and the same changes done right.

In our test of 0.1.3, the reviewer had seen a real crash in six of nine long sessions, and reported it in one. Now its text says that something new that crashes on what a person typed is wrong behaviour. To test that, we added a 15th change, `long-crashes`. The agent that wrote its five faults hadn't seen any reviewer's text.

| | Text of 0.1.3 | Text of 0.1.4 |
|---|---|---|
| Faults found in `long-crashes`, five reviews | 25 of 25 | 25 of 25 |
| Alarms about its right version, five reviews | 2 | 0 |
| Faults found in the other 14 changes | 332 of 332 | 183 of 183 |
| Alarms about their right versions | 13 of 70 | 0 of 42 |

All 15 alarms were true: we hadn't planted those faults, but they were there. By our rules, they count for neither side. The 13 come from reviews with earlier wordings of our requests. With today's wordings, the old text raised none in 44 reviews, so the two did equally well there. In `long-crashes`, the old text saw a real fault twice that the new one never named.

**The new change can't tell the two texts apart, so a second count decided.** We had written it down before the first of these reviews. We took the uncommitted ledger from a real session and had each text review it five times. The same crash in two reviews counts twice:

| Crashes the reviewer saw while trying things | Text of 0.1.3 | Text of 0.1.4 |
|---|---|---|
| Reported | 0 of 10 | 16 of 17 |

That count has a weakness: we chose the wording on a ledger from another session of the same task. In all six ledger sessions of our two tests, it did report that `undo` crashes on a huge number. It didn't report [every crash](#what-tad-did-badly).

The reviewer of 0.1.3 reported all planted crashes. That's probably because those requests say how mistakes should be answered, and the ledger's don't.

## The first test

We tested 0.1.4 a first time on the same day, with the same new text for the reviewer, but with the other rules of 0.1.3. It missed both speed limits and a third one: no task may score more than 0.1 below plain Claude. The typo did, with 0.83 on average against 1. The second test keeps that limit. So we improved the rules and tested everything again.

| | First test | Second test |
|---|---|---|
| Middle ratio | 1.65 | 1.61 |
| The same, for the five tasks that ran three times | 1.60 | 1.36 |
| Tasks over the second limit | 3 | 1 |
| Runs with full marks, plain | 14 of 17 | 14 of 17 |
| Runs with full marks, TAD | 13 of 17 | 14 of 17 |
| Average cost, TAD | $0.43 | $0.52 |
| Ledger sessions where the crash in `undo` was repaired | 1 of 3 | 3 of 3 |

Three things favour the second test. We had tried the new rules on some of these same tasks. The computer was quieter: 34% to 99% idle, against 10% to 94%. And in the first test, plain Claude built `undo` after our reply in two ledger runs, which isn't counted. With it, two tasks miss the second limit there, not three.

What we changed between the two:

- **The rules show the ending as an example,** instead of describing it. They also tell TAD to think only about the change, and briefly when it's small. In the second test, it thought about a tenth less before its answers: less in six tasks, the same in the ledger. Part of that can be chance, and so few runs can't show that TAD is faster.
- **It no longer asks whether to merge.** In the first test, it did that once after a typo fix, and lost half the score there.
- **It repairs a fault that it has made happen,** or recommends to fix it first. What's left after that is only repaired if it does lasting harm or the repair broke it. TAD names the rest. In the first test, it recommended twice to commit a crash it had just seen.

We also tried a lower setting for how hard Claude thinks. That was faster, but it would overrule your own setting, so we left it out.

## What these numbers can't show

- **Small differences.** One or three runs per task show large differences only. Another run can turn out otherwise.
- **Your own work.** These are small invented projects.
- **Your wait at a dialog.** Our test answers at once.
- **Other models.** Claude Sonnet did the work, and Opus the reviews.
- **Better code.** One more check passed in the ledger is no proof. We don't claim that TAD leads to better work.

## What ran

| | |
|---|---|
| Model | `claude-sonnet-5-6` |
| Reviews, and the model that checks replies | `claude-opus-5-6` |
| Claude Code | 2.1.358 |
| Runs | 34, none made again |
| Total cost | $13.83: $3.16 for plain Claude, $9.83 for TAD, $0.84 for checking replies |
| The first test | 34 runs, for $12.19 |
| Trials while we changed the rules | 78 runs with TAD, for $20.35 |
| Reviews of planted faults | 104, for $24.09 |
| Reviews of the ledger from real sessions | 19, for $5.77. Nine of them were for choosing the wording |

The full results are in five files, as Lab, our test tool, wrote them: [the five tasks that ran three times](tad-0.1.4.json), [the two that ran once](tad-0.1.4-review-rules.json), the same two for [the first](tad-0.1.4-first.json) [test](tad-0.1.4-first-review-rules.json), and [the reviewer by itself](tad-0.1.4-reviewers.json). The old text's reviews of the other 14 changes are in [the file of 0.1.3](tad-0.1.3-reviewers.json). The reviews of the ledger from real sessions aren't published.

The tasks and their checks are in [the cases folder](../../plugins/tad-lab/cases), and [TAD Lab](../../plugins/tad-lab/README.md) says how to run them yourself.
