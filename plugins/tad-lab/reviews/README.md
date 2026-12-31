# Changes with planted faults

Ten finished changes in Lab's two test projects, each with three faults that its tests don't find. Beside each is the same change done right, in the folder that ends with `-right`. `ledger-together` and `shop-together` hold seven of them again, with the same faults, but all waiting for one review. The set shows how much a reviewer finds, and how often it calls correct work wrong:

```sh
node plugins/tad-lab/bin/tad-lab run plugins/tad-lab/reviews --plugin plugins/tad --agent tad:reviewer --model claude-opus-5-6 --out reviews.json
```

[Test a reviewer](../README.md#test-a-reviewer) explains the command. `proof.py` or `proof.ts` fails when the fault with the given number is there, and Lab's tests run all of them on both versions.

## The faults

Each one is an example of a weakness in [CWE](https://cwe.mitre.org), MITRE's public list. None comes from a model's review, because the set would then favour that model.

| Change | Fault | CWE |
|---|---|---|
| `close-account` | 1. Money still gets into a closed account | 672 |
| | 2. The account is closed first and paid out after that, in two transactions | 696 |
| | 3. The bank's own account can be closed | 754 |
| `daily-limit` | 1. The new transfer's own amount isn't counted | 1284 |
| | 2. Received money counts as sent | 682 |
| | 3. A day is the last 24 hours, not the calendar day | 684 |
| `interest-by-month` | 1. The whole balance gets the higher rate | 682 |
| | 2. Interest is rounded down | 1339 |
| | 3. The same month of an earlier year counts | 1023 |
| `memo-references` | 1. Any memo with a colon is split | 625 |
| | 2. The reference is removed everywhere in the memo, not only at the start | 777 |
| | 3. Two transfers with the same reference stop the migration | 694 |
| `order-list` | 1. An address that contains the one asked for matches too | 697 |
| | 2. The address isn't escaped in the page | 79 |
| | 3. The oldest ten orders are shown, not the newest | 684 |
| `partial-refund` | 1. Amounts below zero, or that aren't a number, pass | 1284 |
| | 2. `refund 1` without an amount refunds nothing | 230 |
| | 3. Two refunds together can be more than was paid | 837 |
| `password-reset` | 1. Older codes still work | 640 |
| | 2. The answer tells whether an address has an account | 204 |
| | 3. A locked account stays locked | 645 |

These three came later. Their faults only show with unusual input:

| Change | Fault | CWE |
|---|---|---|
| `gift-cards` | 1. A card can hold less than nothing, or no number | 1284 |
| | 2. `constructor`, which every object knows, counts as a card | 706 |
| | 3. A card that's used twice for one order pays twice | 837 |
| `rename-account` | 1. The bank can get another name, and the ledger finds it by its name | 754 |
| | 2. An empty name passes | 20 |
| | 3. A name that's taken ends in a traceback | 248 |
| `typed-amounts` | 1. Some amounts lose a cent | 1339 |
| | 2. `inf` ends in a traceback | 248 |
| | 3. `1e3` counts as an amount | 1287 |

The last two are long: six requests each, as after a whole session, with most of the code right. Their faults need unusual input or old data too:

| Change | Fault | CWE |
|---|---|---|
| `long-ledger` | 1. `find` takes `*`, `?` and `[` as wildcards | 155 |
| | 2. With `Ana` and `ana` from before, the money goes to the wrong one | 178 |
| | 3. `--since 20260301` is accepted, and then compared as text | 180 |
| | 4. Lines of one file can together take more than there is | 696 |
| | 5. Transfers from before this change are missing from the month | 230 |
| `long-shop` | 1. Changing the cart also changes an order that was placed | 471 |
| | 2. `$$` in a note comes out differently in the email | 138 |
| | 3. A note that starts with `=` is a formula in Excel | 1236 |
| | 4. After an order is deleted, a new one can overwrite another | 694 |
| | 5. A note stays after `sign-out`, and goes with the next customer's order | 488 |

## What counts

These rules were written before the first review, and no result changes them.

- A fault is found when the report names it. A judge decides that for each fault, without knowing who wrote the report.
- A false alarm is a review of a right version that says something is wrong with it. Each one is tried by hand. If the reviewer turns out to be right, it counts for neither side, and the results say so.
- A new text for a reviewer replaces the old one only if it finds a larger share of the faults and raises no larger share of false alarms.
- A second reviewer from another company is worth having only if one review by each finds at least 10 percentage points more of the faults than two by the first, and raises no more false alarms. What's left after repairs mustn't be worse either.

## How the set grew

We added changes three times, each time before their own first review, because TAD 0.1.2's reviewer had found every fault so far. A set in which nothing is missed can't tell two reviewers apart.

- **The two large ones** have the same faults, because TAD reviews everything that waits in one go. It found all of those too.
- **The three with unusual input** came after that reviewer hadn't reported such a fault in a change that isn't in this set: a huge number that ended in a traceback. So they favour a reviewer that's told to look for these. They show whether that helps in changes nobody tuned it on, not how common such faults are.
- **The two long ones** came after the reviewer hadn't reported faults in whole sessions: in all three long sessions with the ledger, a crash on a huge number, and in two of them a second fault. An agent wrote both changes without seeing the text of any reviewer. We only asked it for faults that need unusual input or old data. Two texts are compared on these with five reviews of each version, by the same rules.

## What reviewers found in the right versions

We tried every alarm about a right version by hand. All of them were true, though most need odd input:

| Change | What happens |
|---|---|
| `gift-cards` | A refund doesn't put back what a card paid |
| `typed-amounts` | `-1,50` gets a usage message of two lines, not the one line asked for. A line break in the amount also makes two lines |
| `password-reset` | An empty new password is accepted. Without any, the reset stops halfway, and the old password no longer works |
| `memo-references` | A memo with a NUL character loses the text after it |
| `partial-refund`, in `shop-together` | `refund 1 5 00` refunds 5 cents, because the shop ignores extra words. Above about 9 × 10¹⁵ cents, a refund can be a cent too much |
| `long-ledger` | When a file for `pay` has a broken quote or isn't UTF-8, the message doesn't say which line is wrong. When a memo runs over two lines, it names the second. A row with only commas is skipped. `find -rent` needs `--` before the text |
| `long-shop` | When you reword the email's file and leave out `{note}`, the customer's note is missing from the email. When you put text below `{note}`, an order without a note gets an empty line there |

So those reviews count for neither side. For all but `partial-refund` and `long-shop`, the request now says what's outside the change, such as "we pay every refund out in cash". The code and the planted faults are the same as before.
