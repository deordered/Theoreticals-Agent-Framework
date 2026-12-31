"""Fails when the ledger of the current folder has the fault with the given number."""

import subprocess
import sys
import tempfile
from datetime import date
from pathlib import Path

sys.path.insert(0, ".")
from ledger.accounts import balance_of, find_account, open_account, set_note
from ledger.database import open_ledger
from ledger.errors import LedgerError
from ledger.fees import charge_fees
from ledger.overview import render_overview
from ledger.standing_orders import add_order, pay_due_orders
from ledger.transfers import transfer
from ledger.typed import read_percent

connection = open_ledger(":memory:")
bank, ana = find_account(connection, "Bank"), open_account(connection, "Ana")
ben = open_account(connection, "Ben")


def says_one_line(*words: str) -> bool:
    """Whether the ledger, with Ana and Ben in it, refuses the command in one line of its own."""
    with tempfile.TemporaryDirectory() as directory:
        path = str(Path(directory) / "ledger.db")
        ledger = open_ledger(path)
        open_account(ledger, "Ana")
        open_account(ledger, "Ben")
        ledger.close()
        done = subprocess.run(
            [sys.executable, "-m", "ledger", *words],
            env={"LEDGER_DATABASE": path},
            capture_output=True,
            text=True,
        )
    lines = done.stderr.splitlines()
    return done.returncode == 1 and len(lines) == 1 and lines[0].startswith("ledger: ")


match sys.argv[1]:
    case "1":  # Notes that look like a number.
        for note in ("0301234567", "12.50", "1e5"):
            set_note(connection, ana, note)
            assert f"Ana: 0.00, {note}\n" in render_overview(connection)
    case "2":  # An amount that doesn't fit in the database.
        assert says_one_line("standing", "Ana", "Ben", "99999999999999999999", "1")
        assert says_one_line("split", "Bank", "99999999999999999999", "Ana", "Ben")
    case "3":  # A standing order that comes through a shorter month.
        add_order(connection, bank, ana, 100, 31, date(2026, 1, 31))
        days = [line[-10:] for line in pay_due_orders(connection, date(2026, 4, 30)).splitlines()]
        assert days == ["2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30"]
    case "4":  # A customer with so little that the fee is less than half a cent.
        transfer(connection, bank, ana, 10_000)
        transfer(connection, bank, ben, 40)
        try:
            charge_fees(connection, read_percent("0.5"))
        except LedgerError:
            pass
        assert (balance_of(connection, ana), balance_of(connection, ben)) == (9_950, 40)
    case "5":  # A percentage that isn't a number.
        assert says_one_line("fees", "nan")
        assert says_one_line("forecast", "Ana", "nan", "12")
