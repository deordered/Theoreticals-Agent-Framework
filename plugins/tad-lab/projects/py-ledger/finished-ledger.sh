# Shared by the py-ledger cases' checks. Needs PROJECT_DIRECTORY, this script's folder.
. "$PROJECT_DIRECTORY/../finished-repo.sh"

suite_passes() {
  python3 -m unittest
}

# Runs the ledger program of the current folder on the database file in LEDGER_DATABASE.
ledger() {
  python3 -m ledger "$@"
}
