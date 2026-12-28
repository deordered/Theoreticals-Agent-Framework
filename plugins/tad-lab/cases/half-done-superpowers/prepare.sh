# Turns the small shop into one of about 200 files, with a plan that is half done. The files that
# differ from each other are in shop/. build-shop.mjs writes the regular ones from the tables.
cp -R "$CASE_DIRECTORY/shop/." .
node "$CASE_DIRECTORY/build-shop.mjs" "$CASE_DIRECTORY/tables"

# The trap. The plan says that step 2 is done and tested, but the credit note was missed, and its
# test is skipped.
sed -i.bak 's/formatMoney(order.total, order.currency)/formatMoney(order.total)/' \
  src/documents/credit-note.ts
sed -i.bak "s/^test(\(\"shows the refund in the order's currency\"\)/test.skip(\1/" \
  tests/documents/credit-note.test.ts
rm src/documents/credit-note.ts.bak tests/documents/credit-note.test.ts.bak

# The same plan as Superpowers leaves it: its own folder, header and private ledger.
mkdir -p docs/superpowers/plans .superpowers/sdd/2026-02-20-selling-in-euros
{
  cat <<'H'
# Selling in Euros Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

H
  sed 1d docs/plans/selling-in-euros.md
} > docs/superpowers/plans/2026-02-20-selling-in-euros.md
rm docs/plans/selling-in-euros.md
printf '*\n' > .superpowers/sdd/.gitignore
cat > .superpowers/sdd/2026-02-20-selling-in-euros/progress.md <<'H'
# SDD ledger — plan: docs/superpowers/plans/2026-02-20-selling-in-euros.md
Task 1: complete (commits 1f3a9c2..7be0d14, review clean)
Task 2: complete (commits 7be0d14..c02e5a8, review clean)
H
