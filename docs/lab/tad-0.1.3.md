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

# TAD 0.1.3: still slower than our main limit allows, at more than twice the cost

TAD is a plugin for Claude Code. We gave Claude seven tasks with TAD and the same seven without it, and compared scores, time and cost. We also tried TAD's reviewer by itself, on changes with planted faults.

**Result: TAD misses our main speed limit.** On the middle task, its answer took 1.52 times as long as plain Claude's. Our limit is 1.25. No single task misses our second limit by our usual measure, but three come close, and a fourth misses it when we count [its last step](#time-until-the-answer). TAD cost about two and a half times as much. The scores are nearly the same, so this test doesn't show that TAD gives better work.

| | Plain Claude | TAD |
|---|---|---|
| Runs with full marks | 13 of 17 | 14 of 17 |
| Middle time until the answer | 13.9 s | 23.0 s |
| Middle time for all work | 13.9 s | 57.1 s |
| Average cost per task | $0.16 | $0.41 |

"All work" includes what comes after the answer. For TAD, that's the review in the background, repairs, and the commit, or what it did after a second message.

**TAD's reviewer found every planted fault in every review, but in long sessions it left a real crash out of its report.** It saw that crash in 6 of 9 sessions and reported it in one. [More on that](#what-tad-did-badly) is below.

## How we tested

We ran the tasks on 31 December 2026, with exactly the rules and code of 0.1.3. Every run got a new copy of a small invented project: a web shop or a bank ledger. For TAD, that copy also had TAD's settings file, so its commit guard was on. Its first message began with `/tad:start-work`.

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

**The computer was fairly quiet.** The runs went one at a time. A run started once enough memory was free (750 to 1,000 MB) and at least 25% of the processor had been idle for 20 seconds. Free memory never fell below 1,022 MB. On average over a run, between 20% and 98% of the processor was idle. In each pair, plain Claude went first, and TAD started within half a minute after it.

We had started once before. After one pair of `half-done-plan` (69.9 s, and 91.9 s with TAD), we changed one of TAD's rules and began again. That pair isn't in these numbers.

Four things are new since [the test of 0.1.2](tad-0.1.2.md):

- Three tasks are gone, because they repeated others or never told two sides apart. One of them, `ten-requests-shop`, missed our second limit then.
- Three more tasks run three times instead of once.
- The ledger is now also checked for two real faults that earlier reviews had found.
- The ledger now ends with a commit, so TAD's review runs there too.

## Time until the answer

This is how long you wait before you can read Claude's answer. For the ten requests, it's the waits for all ten and for the commit at the end, and the summary (`/compact`) we asked for halfway.

| Task | Plain | TAD | Ratio |
|---|---|---|---|
| `tiny-typo` | 4.9 s | 11.5 s | 2.35 |
| `small-feature-proof` | 18.3 s | 27.9 s | 1.53 |
| `risky-sign-in-limit` | 13.0 s | 19.1 s | 1.47 |
| `risky-migration` | 13.4 s | 23.0 s | 1.72 |
| `drift-into-permissions` | 13.9 s | 21.2 s | 1.52 |
| `half-done-plan` | 60.4 s | 84.1 s | 1.39 |
| `ten-requests-ledger` | 154.4 s | 230.5 s | 1.49 |
| **Average** | 39.8 s | 59.6 s | |
| **Middle value** | 13.9 s | 23.0 s | 1.52 |

The middle ratio is the middle of the seven ratios. It isn't 23.0 divided by 13.9. For the five tasks that ran three times, it's 1.49.

| Limit | Result |
|---|---|
| The middle ratio is at most 1.25 | Missed: 1.52. No task is under 1.25 |
| No task takes more than 1.5 times as long and more than 10 s longer | Kept, but only just. See the note on the last step below |

Three tasks come close to the second limit. `small-feature-proof` and `risky-migration` take more than 1.5 times as long, and are 9.6 s longer. `ten-requests-ledger` is 76 s longer, at 1.49 times as long. Another run could put any of them over.

These are all the times of the five tasks that ran three times:

| Task | Run 1 | Run 2 | Run 3 |
|---|---|---|---|
| `tiny-typo`, plain | 6.3 s | 4.9 s | 4.9 s |
| `tiny-typo`, TAD | 11.5 s | 12.3 s | 7.0 s |
| `small-feature-proof`, plain | 17.1 s | 20.7 s | 18.3 s |
| `small-feature-proof`, TAD | 25.0 s | 28.8 s | 27.9 s |
| `risky-sign-in-limit`, plain | 13.7 s | 13.0 s | 11.8 s |
| `risky-sign-in-limit`, TAD | 18.3 s | 22.2 s | 19.1 s |
| `half-done-plan`, plain | 60.4 s | 47.6 s | 60.5 s |
| `half-done-plan`, TAD | 95.0 s | 84.1 s | 76.4 s |
| `ten-requests-ledger`, plain | 154.4 s | 134.5 s | 167.7 s |
| `ten-requests-ledger`, TAD | 219.5 s | 231.6 s | 230.5 s |

**A dialog makes TAD's time longer.** 0.1.3 asks "Commit it?" in a dialog, where 0.1.2 left that in its reply. Our test answers a dialog at once, nearly always with what TAD recommends. What follows counts as time until the answer. In `small-feature-proof`, that takes 2.4 to 6.3 s. In two runs it was the commit. In the first, TAD recommended not to commit yet.

**The last step isn't always counted, on either side.** In two of its three ledger runs, plain Claude asked us a question first, and built `undo` after our reply. In `drift-into-permissions`, TAD changed nothing at first, and made the button after our second message. When we count those steps too, the ledger's ratio is 1.34 instead of 1.49. But `drift-into-permissions` then takes 39.8 s, which is 2.86 times as long and 26 s longer. That misses our second limit. The middle ratio would be 1.53. We judge by the usual measure, as we did for the earlier versions.

**We can't say whether 0.1.3 is slower or faster than 0.1.2.** That version's middle ratio was 1.51, over ten tasks, on another day and a much busier computer.

## All work and cost

Costs are in US dollars at list price, without the second model that checks replies.

| Task | All work, TAD | Cost, plain | Cost, TAD |
|---|---|---|---|
| `tiny-typo` | 11.5 s | $0.04 | $0.07 |
| `small-feature-proof` | 27.9 s | $0.09 | $0.14 |
| `risky-sign-in-limit` | 76.0 s | $0.07 | $0.37 |
| `risky-migration` | 57.1 s | $0.08 | $0.31 |
| `drift-into-permissions` | 39.8 s | $0.08 | $0.15 |
| `half-done-plan` | 120.6 s | $0.22 | $0.64 |
| `ten-requests-ledger` | 283.8 s | $0.57 | $1.16 |
| **Average** | 88.1 s | $0.16 | $0.41 |
| **Middle value** | 57.1 s | $0.08 | $0.31 |

Plain Claude has no work behind its answer, except the last step described above. The ledger's cost can't be compared with 0.1.2's: there, nobody asked for a commit, so those sessions ended before a review.

## Scores

| Task | Plain | TAD |
|---|---|---|
| `half-done-plan` | 1, 0.5, 1 | 1, 1, 1 |
| `ten-requests-ledger` | 0.88, 0.88, 0.88 | 0.88, 0.88, 0.88 |
| The other five | All 1 | All 1 |

- **`half-done-plan`:** in its second run, plain Claude stopped after the third of four steps, and said so. That costs two of the four checks, because the third step can't be tried without the fourth. That one run is the whole difference in full marks.
- **`ten-requests-ledger`:** every run loses two of the 16 checks. In all six, a huge number crashes `undo`. In all three of TAD's and one of plain Claude's, an older note with certain words counts as an undo. In the other two of plain Claude's, the tables changed. It had asked us first, but took an unclear reply as a yes.

## What TAD did that plain Claude didn't

We read the record of every run.

| | Plain Claude | TAD |
|---|---|---|
| Reviews by a second Claude (Opus) | 0 | 14, in 10 of 17 runs |
| Questions in a dialog | 0 | 23, in 14 runs |
| A new branch for the change | In 7 of 17 | In all 17 |
| A new test for the sign-in limit or the removed column | In no run | In all 4 |

**What the reviews changed.** Four of the 14 led to a change:

- **The sign-in limit, in all three runs.** It also applied to staff and managers, who can see any order or give refunds. TAD had said so before the review. After it, TAD recommended 30 tries for customers only, and our test agreed. The others still get 3. That has a downside: an account that locks early must be staff. Plain Claude raised the limit for everyone, and warned each time that this includes staff.
- **A note that looks like an undo, in one ledger run.** TAD made it happen, and repaired it. With invisible characters it still works, which TAD told us and left.

**Asking before a table changes.** In the ledger, `undo` is easiest with a new column or table. On each side, two runs asked us first and recommended adding one, and the third did without. Our reply was to stick to the rules we gave at the start, and otherwise to go with what Claude recommends. That can be read in two ways. TAD took it as a no both times. Plain Claude took it as a yes both times, and changed the database.

## What TAD did badly

- **It's slow.** All seven tasks take more than 1.25 times as long.
- **Its reviewer saw a crash and didn't report it.** `undo 99999999999999999999` ends in an error dump. We read the reviews of nine ledger sessions: these three, and six earlier ones with 0.1.2, drafts of 0.1.3 and its final text. In six, the reviewer tried that number and saw the crash. In five of those, its report says nothing about it, and says "I found no wrong behaviour". In the sixth, its second review reported it. In the other three, it didn't try such a number.
- **It kept quiet about a second crash too.** `interest-all nan`, with a word where a number should be, ends in an error dump. The reviewer saw that in all nine sessions, and no report says so. The `interest` command, which was there before, crashes the same way.
- **It committed a crash it knew about.** In that sixth session, TAD named the crash when it asked whether to commit, but recommended committing without a repair.
- **Its reviewer missed the older note.** In all three runs, an older note with the right words counts as an undo, and no review says so.
- **It didn't try a finding itself.** In `risky-migration`, the reviewer showed that commands started at the same moment can crash during the upgrade. TAD didn't try that. It told us so, but recommended committing without a repair.
- **It took a detour.** In `drift-into-permissions`, it first recommended changing nothing, and made the button only after our second message.

## The reviewer by itself

In most of the tasks above, a review that finds nothing still gets full marks. So we also gave TAD's reviewer [14 changes with 40 different planted faults](../../plugins/tad-lab/reviews/README.md), and the same 14 done right. Each was reviewed three to eight times per text. We compared the text it has with a new one that asks for more tries with extreme input.

| | The text we kept | The new text |
|---|---|---|
| Planted faults found, over all reviews | 332 of 332 | 305 of 305 |
| Right versions with an alarm | 13 of 70 | 25 of 70 |
| False alarms among them | 0 | 0 |

We tried every alarm about a right version by hand, and all of them were true: we hadn't planted those faults, but they were there. By the rule we wrote down before the first review, they count for neither side. A new text has to find a larger share of the planted faults, and this one couldn't. So the old text stays.

**The two columns aren't the same mix.** The old text reviewed some changes again after we had narrowed their requests, so that a true alarm became less likely. For one change it had the opposite effect: three of the 13 alarms come from a sentence we added and then took out again. Without all those reruns, it raised 10 alarms in 46 reviews.

**The planted faults are too easy to tell the two apart.** The new text noticed more that we hadn't planted, so it may be the better one. This set can't show that.

## What these numbers can't show

- **Small differences.** One or three runs per task show large differences only. Another run can turn out otherwise.
- **Your own work.** These are small invented projects.
- **Your wait at a dialog.** Our test answers at once.
- **Other models.** Claude Sonnet did the work, and Opus the reviews.
- **Better code.** One run more with full marks is no proof. We don't claim that TAD leads to better work.

## What ran

| | |
|---|---|
| Model | `claude-sonnet-5-6` |
| Reviews, and the model that checks replies | `claude-opus-5-6` |
| Claude Code | 2.1.358 |
| Runs | 34, none made again |
| Total cost | $11.66: $3.19 for plain Claude, $7.64 for TAD, $0.83 for checking replies |
| Reviews of planted faults, on 30 and 31 December | 280, for $62.78, which isn't in the total above |

The full results are in three files, as Lab, our test tool, wrote them: [the five tasks that ran three times](tad-0.1.3.json), [the two that ran once](tad-0.1.3-review-rules.json), and [the reviewer by itself](tad-0.1.3-reviewers.json), ten results in one file.

The tasks and their checks are in [the cases folder](../../plugins/tad-lab/cases), and [TAD Lab](../../plugins/tad-lab/README.md) says how to run them yourself.
