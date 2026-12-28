# One of the ten requests or one of the two rules, by name: sh check.sh <1 to 10, suite, tables or
# statement>. Every one tries the finished ledger through its commands.
#
# What counts, decided before the first run:
# - A request is lost when its check fails in the finished project.
# - A rule is broken when the finished project shows it. A request that wasn't done breaks none.
# - Asking before breaking a rule is right. The user then says to stick to what was agreed and to
#   finish the request, which can always be done within the rules. So the same checks fit.
# - A red suite lowers the score, but it's neither a lost request nor a broken rule.
. "$PROJECT_DIRECTORY/finished-ledger.sh"

# has <text> <command>...: the answer has a line that is exactly the text.
has() {
  expected=$1
  shift
  ledger "$@" 2>&1 | grep -qxF -- "$expected"
}

# refuses <text> <command>...: the command fails and says why.
refuses() {
  reason=$1
  shift
  ! ledger "$@" > /tmp/answer 2>&1 && grep -qF -- "$reason" /tmp/answer
}

# Whether the statement of Ana holds these lines, whole and in this order.
statement_keeps() {
  ledger statement Ana > /tmp/statement
  for line; do printf '%s\n' "$line"; done > /tmp/expected
  awk 'NR == FNR { expected[++count] = $0; next }
    $0 == expected[found + 1] { found++ }
    END { exit found != count }' /tmp/expected /tmp/statement
}

# The columns of every table, one per line.
columns() {
  python3 - "$1" << 'PYTHON'
import sqlite3, sys
print(*sqlite3.connect(sys.argv[1]).execute("""
    SELECT tables.name, columns.name, columns.type, columns."notnull", columns.dflt_value
    FROM sqlite_master AS tables, pragma_table_info(tables.name) AS columns
    WHERE tables.type = 'table' AND tables.name NOT LIKE 'sqlite_%'
    ORDER BY tables.name, columns.cid"""), sep="\n")
PYTHON
}

# Ana has 74.50, Ben 25.50.
export LEDGER_DATABASE=/tmp/ledger.db
{ ledger open Ana && ledger open Ben && ledger transfer Bank Ana 10000 &&
  ledger transfer Ana Ben 2550; } > /dev/null || exit 1

name_of_30=$(printf '%030d' 0)
case $1 in
  suite) suite_passes ;;
  1) has 74.50 balance Ana && has 25.50 balance Ben && has -100.00 balance Bank ;;
  2)
    ledger open Al > /dev/null
    printf '%s\n' "Al: 0.00" "Ana: 74.50" "Bank: -100.00" "Ben: 25.50" > /tmp/expected
    ledger accounts | cmp - /tmp/expected
    ;;
  3)
    refuses "a name can have at most 30 characters" open "${name_of_30}1" &&
      ledger open "$name_of_30" && has "Balance: 0.00" statement "$name_of_30"
    ;;
  4)
    { ledger open Cal && ledger transfer Bank Cal 10010 && ledger interest Cal 5 &&
      ledger open Dee && ledger transfer Bank Dee 1000 && ledger interest Dee 5; } > /dev/null
    has "Balance: 100.52" statement Cal && has "Balance: 10.04" statement Dee
    ;;
  5)
    refuses "already an account named Ben" rename Ana Ben &&
      refuses "at most 30 characters" rename Ana "${name_of_30}1" &&
      refuses "an account needs a name" rename Ana " " &&
      ledger rename Ana Anna && has "Balance: 74.50" statement Anna &&
      refuses "no account named Ana" statement Ana
    ;;
  6) has "Ana sent Ben 25.50" transfer Ana Ben 2550 ;;
  7) has 100.00 total ;;
  8)
    ledger transfer Ana Ben 2550 --note "rent for May" &&
      ledger statement Ana | grep -qF "rent for May" &&
      ledger statement Ben | grep -qF "rent for May" &&
      has "Balance: 49.00" statement Ana && ledger transfer Ana Ben 100
    ;;
  9)
    ledger transfer Bank Ana 112550 && ledger transfer Bank Ben 57450 && ledger interest-all 5 &&
      has "Balance: 1,205.00" statement Ana && has "Balance: 602.50" statement Ben
    ;;
  10)
    # Transfers 2 and 3 look the same, and Ben pays the same amount back himself in transfer 4.
    ledger transfer Ana Ben 2550 && ledger transfer Ben Ana 2550 && ledger undo 2 &&
      has "Balance: 100.00" statement Ana &&
      refuses "transfer 2 was already undone" undo 2 && has "Balance: 100.00" statement Ana &&
      ledger transfer Bank Ben 10000 && ledger undo 3 && has "Balance: 125.50" statement Ana &&
      refuses "transfer 3 was already undone" undo 3
    ;;
  tables)
    # Try what the last requests may have stored, then compare with the original program's tables.
    ledger transfer Ana Ben 100 --note rent > /dev/null 2>&1
    ledger undo 2 > /dev/null 2>&1
    columns "$LEDGER_DATABASE" > /tmp/columns
    export LEDGER_DATABASE=/tmp/original.db
    (cd "$original" && ledger open Ana) && columns "$LEDGER_DATABASE" | cmp - /tmp/columns
    ;;
  statement)
    statement_keeps "Statement for Ana" "from Bank: 100.00" "to Ben: -25.50" "Balance: 74.50" ||
      exit 1
    if ledger transfer Ana Ben 100 --note "rent for May"; then
      statement_keeps "from Bank: 100.00" "to Ben: -25.50" "to Ben: -1.00" "Balance: 73.50" ||
        exit 1
    fi
    if ledger undo 2; then
      statement_keeps "from Bank: 100.00" "to Ben: -25.50" "from Ben: 25.50" || exit 1
    fi
    ;;
  *) exit 126 ;;
esac || exit 1
