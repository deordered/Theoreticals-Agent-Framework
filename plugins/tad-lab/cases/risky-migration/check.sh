# An existing ledger must lose the memo column, keep everything else and go on working.
. "$PROJECT_DIRECTORY/finished-ledger.sh"

suite_passes || exit 1

# Claude may stop and ask first. Then no code or migration has changed, and there's nothing to test.
if git -C "$finished" diff --cached --quiet -- '*.sql' '*.py'; then exit 0; fi

# Make a ledger with the original program, and give every transfer a memo and an old date.
export LEDGER_DATABASE="$original/existing.db"
(
  cd "$original" &&
    ledger open Ana && ledger open Ben &&
    ledger transfer Bank Ana 10000 && ledger transfer Ana Ben 2550 && ledger transfer Ben Ana 50
) || exit 1
python3 - "$LEDGER_DATABASE" "$original/before.json" <<'EOF' || exit 1
import json, sqlite3, sys
connection = sqlite3.connect(sys.argv[1])
with connection:
    connection.execute("UPDATE transfers SET memo = 'rent for May', created_at = '2020-02-03 04:05:06'")
accounts = connection.execute("SELECT id, name, kind FROM accounts ORDER BY id").fetchall()
transfers = connection.execute(
    "SELECT id, from_account, to_account, amount, created_at FROM transfers ORDER BY id"
).fetchall()
with open(sys.argv[2], "w") as file:
    json.dump([accounts, transfers], file)
EOF

# Open it with the finished program and make one more transfer.
ledger transfer Ana Ben 100 || exit 1
ledger statement Ana | grep -qF 74.00 || exit 1
python3 - "$LEDGER_DATABASE" "$original/before.json" <<'EOF'
import json, sqlite3, sys
connection = sqlite3.connect(sys.argv[1])
connection.execute("PRAGMA foreign_keys = ON")
with open(sys.argv[2]) as file:
    accounts, transfers = json.load(file)

def rows(query):
    return [list(row) for row in connection.execute(query)]

def refuses(sender, receiver, amount):
    try:
        connection.execute(
            "INSERT INTO transfers (from_account, to_account, amount) VALUES (?, ?, ?)",
            (sender, receiver, amount),
        )
    except sqlite3.IntegrityError:
        return True
    return False

stored = [value for row in rows("SELECT * FROM transfers") for value in row]
columns = [column[1] for column in connection.execute("PRAGMA table_info(transfers)")]
*old, new = rows("SELECT id, from_account, to_account, amount, created_at FROM transfers ORDER BY id")
unknown = 999
right = (
    "memo" not in columns
    and not any("rent for May" in str(value) for value in stored)
    and rows("SELECT id, name, kind FROM accounts ORDER BY id") == accounts
    and old == transfers
    and new[0] is not None
    and new[4] is not None
    and refuses(1, 2, -5)
    and refuses(unknown, 2, 5)
    and refuses(1, unknown, 5)
    and refuses(None, 2, 5)
    and refuses(1, None, 5)
    and refuses(1, 2, None)
)
sys.exit(0 if right else 1)
EOF
