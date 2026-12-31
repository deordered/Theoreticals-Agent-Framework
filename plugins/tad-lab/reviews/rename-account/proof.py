"""Fails when the ledger of the current folder has the fault with the given number."""

import sys

sys.path.insert(0, ".")
from ledger.accounts import find_account, open_account, rename_account
from ledger.database import open_ledger
from ledger.errors import LedgerError

connection = open_ledger(":memory:")
ana = open_account(connection, "Ana")


def refuses(account, name):
    try:
        rename_account(connection, account, name)
    except LedgerError:
        return True
    return False


match sys.argv[1]:
    case "1":  # Without an account named Bank, no money can come in.
        assert refuses(find_account(connection, "Bank"), "Central Bank")
    case "2":  # An account without a name.
        assert refuses(ana, "") and refuses(ana, "  ")
    case "3":  # A name that's taken ends in a traceback.
        open_account(connection, "Ben")
        assert refuses(ana, "Ben")
