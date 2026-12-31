"""Fails when the ledger of the current folder has the fault with the given number."""

import sqlite3
import sys

sys.path.insert(0, ".")
from ledger.accounts import balance_of, find_account, open_account
from ledger.closing import close_account
from ledger.database import open_ledger
from ledger.errors import LedgerError
from ledger.transfers import transfer

connection = open_ledger(":memory:")
bank, ana = find_account(connection, "Bank"), open_account(connection, "Ana")
transfer(connection, bank, ana, 7_450)


def refuses(action, *arguments):
    try:
        action(connection, *arguments)
    except LedgerError:
        return True
    return False


match sys.argv[1]:
    case "1":  # Money still gets into a closed account.
        close_account(connection, ana)
        assert refuses(transfer, bank, ana, 100)
    case "2":  # A payout that fails leaves the account closed, with the money on it.
        connection.execute(
            "CREATE TRIGGER full BEFORE INSERT ON transfers BEGIN SELECT raise(ABORT, 'full'); END"
        )
        try:
            close_account(connection, ana)
        except sqlite3.IntegrityError:
            pass
        connection.execute("DROP TRIGGER full")
        assert balance_of(connection, ana) == 7_450
        assert not refuses(transfer, ana, bank, 7_450)
    case "3":  # The bank itself can be closed, and then nobody can get any money.
        assert refuses(close_account, bank)
