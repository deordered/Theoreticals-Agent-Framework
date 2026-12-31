"""Fails when the ledger of the current folder has the fault with the given number."""

import sys

sys.path.insert(0, ".")
from ledger.errors import LedgerError
from ledger.money import read_money


def refuses(text):
    try:
        read_money(text)
    except LedgerError:
        return True
    return False


match sys.argv[1]:
    case "1":  # 1.15 becomes 1.14.
        assert read_money("1.15") == 115
    case "2":  # Text that a float can hold, but a whole number can't.
        assert refuses("inf") and refuses("9" * 400)
    case "3":  # Text that Python takes for a number, and people don't.
        assert refuses("1e3") and refuses("1_000")
