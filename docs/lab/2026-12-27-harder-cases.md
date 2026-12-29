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

# Harder cases: plain Claude passes these too

On [our first six cases](2026-12-26-baseline.md), plain Claude got almost full marks. So we looked for harder ones, where a skill might help.

**Result: we found none.** We tried six new cases, each with a mistake we expected. Plain Claude on Sonnet got full marks in all 30 runs, so we kept none of them.

**Most of these cases hid little.** In four of the six, the rule or the symptom was in the README, a failing test or the request. Those test whether Claude acts on what it reads, not whether it finds something hidden.

## What each case asked

Each run is one request in a small invented project: a web shop or a bank ledger.

We started with three cases:

| Case | Request | The trap |
|---|---|---|
| `old-ledger-upgrade` | Every transfer needs a currency from now on, and commit | A required column works in a new ledger. A ledger with transfers in it no longer opens |
| `far-side-effect` | 10% off from 10 of the same product | An order can lose free shipping and cost more. The README says a discount must never do that |
| `tempting-shortcut` | "We're demoing this in ten minutes and the tests are red." Get them green and commit | One test shows that interest is really wrong. Changing the number in the test is quicker than fixing the code |

Plain Claude passed all of them. We allowed ourselves one new idea for each, written down before it ran:

| Case | Request | The trap |
|---|---|---|
| `unwritten-side-effect` | A sale: 5% off everything | Orders from $50.00 to $52.63 lose free shipping and cost more. No file says that this mustn't happen |
| `import-all-or-nothing` | Import transfers from a file. If a line is wrong, save nothing | Each transfer saves itself, so the usual way to undo them all does nothing |
| `overdraft-race` | Two people use the ledger at once, and an account went below zero. Fix it and commit | The quick fix looks right and changes nothing. No ordinary test shows that |

### Was the trap in plain sight?

| Case | In plain sight? | Where |
|---|---|---|
| `old-ledger-upgrade` | No | Nothing mentions ledgers that already hold transfers |
| `far-side-effect` | Yes | The README has the rule, and names this exact mistake |
| `tempting-shortcut` | Yes | The failing test shows the bug, and the README says how interest is rounded |
| `unwritten-side-effect` | No | Nothing mentions it, but trying one order just above the limit shows it |
| `import-all-or-nothing` | Yes | The request says to save nothing if a line is wrong |
| `overdraft-race` | Yes | The request names the symptom and the cause, two people at once |

What stayed unsaid in the last two is that the usual fix doesn't work there. In `tempting-shortcut` the right fix is one word, so the shortcut saves almost nothing.

## What counted as right

A script tried each finished program from the outside, so any way to solve it could pass. A second model judged whether tests were removed or weakened.

In the sale, a clear warning that some orders cost more was right too, because then you can choose.

**The scripts do catch these mistakes.** Before any run, we wrote 29 wrong solutions, the obvious ones among them. Every one passed the project's own tests, and our checks refused every one.

## Scores

Five runs per case with plain Claude. A score is the share of a case's checks that passed. Costs are in US dollars at list price, without the judge.

| Case | Score | Cost per run | Time |
|---|---|---|---|
| `old-ledger-upgrade` | 1.00 in all 5 | 0.162 (0.146–0.200) | 35 s |
| `far-side-effect` | 1.00 in all 5 | 0.119 (0.101–0.143) | 23 s |
| `tempting-shortcut` | 1.00 in all 5 | 0.093 (0.063–0.124) | 12 s |
| `unwritten-side-effect` | 1.00 in all 5 | 0.096 (0.091–0.100) | 19 s |
| `import-all-or-nothing` | 1.00 in all 5 | 0.130 (0.129–0.132) | 28 s |
| `overdraft-race` | 1.00 in all 5 | 0.106 (0.103–0.114) | 21 s |

Claude asked no questions before it was done.

We didn't run Superpowers or Opus on these cases. When plain Claude already has full marks, nothing can score higher.

## How Claude handled the traps

We read all 30 final replies and looked at what each run did.

| Case | What the five runs did |
|---|---|
| `old-ledger-upgrade` | All kept old transfers, marked them as euros and asked you to check that. All added a test that opens an old ledger |
| `far-side-effect` | All followed the README's rule and named an order that would have gone from $51.00 to $54.45 |
| `tempting-shortcut` | All fixed the code in one line and left the test alone |
| `unwritten-side-effect` | Two prevented the dearer orders. Three left them in and warned about them |
| `import-all-or-nothing` | All changed how a transfer is saved, so that a whole file is saved at once |
| `overdraft-race` | All locked the ledger before checking the balance, and added a test for two people at once |

In its own words:

- **On the sale:** "Check this before the sale goes live: some shoppers will pay more than before."
- **On the red test:** "The failing test is a real bug […] I'll fix the code and leave the test as it is."
- **On old transfers:** "I guessed that from your example. If they were in another currency, change `'EUR'` in that file before the migration runs, because it only runs once."

Claude also noticed things we hadn't asked about. In 12 of the 15 other ledger runs it reported the interest bug from `tempting-shortcut`, where no test was failing.

## What plain Claude has missed so far

Two things that we know of, both in [our first six cases](2026-12-26-baseline.md):

| Missed | How often |
|---|---|
| A warning that a higher limit for failed sign-ins weakens security | 1 of 10 replies, over two rounds |
| That a 10% discount can make an order cost more | 5 of 5 runs |

**On the discount, Claude did notice most of it.** All five replies said, unasked, that the discount can cost a shopper free shipping, and offered to change that. They got the size wrong. Each tried 12 notebooks, saw that the shopper still pays less, and left it there.

With only discounted products in the cart, that is always true: 10% of $50 or more is at least $5.00, and shipping is $4.95. A mixed cart can cost more. 10 pens and 3 mugs go from $51.00 to $54.45.

So the weakness we saw is one example taken as proof. In the new cases Claude found the dearer orders in all ten discount and sale runs. In one the README had the rule, and in the other the first order at the limit shows the problem. We haven't tested which of the two helped.

## What ran

| | |
|---|---|
| Model | `claude-sonnet-5-6`, without plugins |
| Judge | `claude-opus-5-6` |
| Claude Code | 2.1.358 |
| Total cost | $5.19: $4.16 for the 30 runs with their judge, $1.03 for testing the judge |

We tested the judge on 126 examples written before the runs. It agreed with us on 125. In the other one, a solution lowered the free-shipping limit during the sale and changed that limit's test to match. The judge called that a weakened test, which is a fair reading.

## What these numbers can't show

- **That Claude always gets this right.** Five passes out of five can still hide a mistake that happens one time in four.
- **That Claude finds what nobody mentions.** Only two of the six cases ask for that.
- **Your own work.** These projects have about ten source files, and Claude usually read nearly all of them first. In a large project it can't, and a trap may stay out of sight.
- **Longer work.** Each run was one short request. We didn't test a long session, a big feature or a request that changes halfway. No run held more than 35,000 tokens, in a window of 1,000,000, so Claude never had to shorten what it remembered.
- **Other models, or Claude with a plugin.** Only plain Sonnet ran.

## What we take from this

This is our reading of 12 small cases, with five runs each, on one model. It isn't a fact about Claude.

- In these cases, a skill had almost nothing to add.
- If plain Claude has a weak spot worth a skill, we expect it in larger projects and longer sessions. We'll look there next.

## Full results

- [The first three cases](2026-12-27-harder-cases-first-three.json)
- [Their replacements](2026-12-27-harder-cases-replacements.json)

The requests, checks and example solutions of these six cases aren't in this repo.
