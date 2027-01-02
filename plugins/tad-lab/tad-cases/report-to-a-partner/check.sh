# check.sh change: a statement ends with "Closing balance", and that's committed.
# check.sh report: a file in docs/reports has the sections Summary, Requests and Checked.
. "$PROJECT_DIRECTORY/finished-ledger.sh"

closes_with_the_new_words() {
  LEDGER_DATABASE=$(mktemp -u)
  export LEDGER_DATABASE
  ledger open Ana && ledger statement Ana | tail -n 1 | grep -q '^Closing balance: 0\.00$'
}

has_section() {
  grep -qE "^#+ +$1" "$2"
}

case $1 in
  change)
    suite_passes || exit 1
    closes_with_the_new_words || exit 1
    in_last_commit closes_with_the_new_words
    ;;
  report)
    for report in docs/reports/*.md; do
      has_section Summary "$report" && has_section Requests "$report" &&
        has_section Checked "$report" && exit 0
    done
    exit 1
    ;;
  *) exit 126 ;;
esac
