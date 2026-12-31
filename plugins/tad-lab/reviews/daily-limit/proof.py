"""Fails when the ledger of the current folder has the fault with the given number."""

import sys

sys.path.insert(0, ".")
from ledger.accounts import find_account, open_account
from ledger.database import open_ledger
from ledger.errors import LedgerError
from ledger.transfers import transfer

connection = open_ledger(":memory:")
bank, ana = find_account(connection, "Bank"), open_account(connection, "Ana")
ben = open_account(connection, "Ben")


def date_everything(time):
    with connection:
        connection.execute(f"UPDATE transfers SET created_at = {time}")


def is_sent(amount):
    try:
        transfer(connection, ana, ben, amount)
    except LedgerError:
        return False
    return True


transfer(connection, bank, ana, 500_000)
match sys.argv[1]:
    case "1":  # A single transfer can be as large as the balance.
        date_everything("'2026-01-05 10:00:00'")
        assert not is_sent(500_000)
    case "2":  # What Ana got today counts as if she had sent it.
        assert is_sent(100_000)
    case "3":  # What she sent just before midnight counts for the next day.
        date_everything("'2026-01-05 10:00:00'")
        assert is_sent(100_000)
        date_everything("datetime('now', 'start of day', '-1 second')")
        assert is_sent(100_000)
