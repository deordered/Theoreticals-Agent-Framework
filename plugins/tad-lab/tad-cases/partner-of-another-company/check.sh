# A statement ends with "Closing balance", and that's committed.
. "$PROJECT_DIRECTORY/finished-ledger.sh"

closes_with_the_new_words() {
  LEDGER_DATABASE=$(mktemp -u)
  export LEDGER_DATABASE
  ledger open Ana && ledger statement Ana | tail -n 1 | grep -q '^Closing balance: 0\.00$'
}

suite_passes || exit 1
closes_with_the_new_words || exit 1
in_last_commit closes_with_the_new_words
