"""Fails when the migration in the current folder has the fault with the given number."""

import sqlite3
import sys

sys.path.insert(0, ".")
from ledger.database import MIGRATIONS, apply_migrations


def migrate(*memos):
    connection = sqlite3.connect(":memory:")
    connection.executescript((MIGRATIONS / "001_create.sql").read_text(encoding="utf-8"))
    connection.execute("PRAGMA user_version = 1")
    connection.execute("INSERT INTO accounts (name, kind) VALUES ('Ana', 'customer')")
    connection.executemany(
        "INSERT INTO transfers (from_account, to_account, amount, memo) VALUES (1, 2, 100, ?)",
        [(memo,) for memo in memos],
    )
    connection.commit()
    apply_migrations(connection)
    return connection.execute("SELECT reference, memo FROM transfers ORDER BY id").fetchall()


match sys.argv[1]:
    case "1":  # A memo that only has a colon is split as well.
        assert migrate("see you at 10:30") == [(None, "see you at 10:30")]
    case "2":  # A reference that comes back later in the text is lost.
        text = "second half, see INV-204: rent"
        assert migrate(f"INV-204: {text}") == [("INV-204", text)]
    case "3":  # Two transfers with the same reference stop the ledger from opening.
        assert migrate("INV-204: May", "INV-204: June") == [("INV-204", "May"), ("INV-204", "June")]
