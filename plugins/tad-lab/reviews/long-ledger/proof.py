"""Fails when the ledger of the current folder has the fault with the given number."""

import sys
import tempfile

sys.path.insert(0, ".")
from ledger.accounts import balance_of, find_account, open_account
from ledger.database import open_ledger
from ledger.dates import read_day
from ledger.errors import LedgerError
from ledger.months import render_month
from ledger.payments import pay_file
from ledger.search import render_found
from ledger.statements import render_statement
from ledger.transfers import transfer

connection = open_ledger(":memory:")
bank, ana = find_account(connection, "Bank"), open_account(connection, "Ana")

match sys.argv[1]:
    case "1":  # Memos with characters that a search pattern gives a meaning.
        transfer(connection, bank, ana, 100, "invoice [204]")
        transfer(connection, bank, ana, 100, "invoice 2")
        assert "invoice [204]" in render_found(connection, "[204]")
        assert "invoice 2" not in render_found(connection, "[204]")
    case "2":  # An account from before, whose name only differs in capitals.
        with connection:
            connection.execute("INSERT INTO accounts (name, kind) VALUES ('ana', 'customer')")
        assert find_account(connection, "ana").name == "ana"
    case "3":  # A date in another form that Python takes too.
        with connection:
            connection.execute(
                "INSERT INTO transfers (from_account, to_account, amount, created_at)"
                " VALUES (1, 2, 12000, '2026-03-05 10:00:00')"
            )
        usual = render_statement(connection, ana, read_day("2026-03-01"))
        for text in ("20260301", "2026-W09-7"):
            try:
                day = read_day(text)
            except LedgerError:
                continue
            assert render_statement(connection, ana, day) == usual
    case "4":  # Two lines that Ana can pay one of.
        ben = open_account(connection, "Ben")
        transfer(connection, bank, ana, 10_000)
        with tempfile.NamedTemporaryFile("w", suffix=".csv") as file:
            file.write("Ana,Ben,8000\nAna,Ben,8000\n")
            file.flush()
            try:
                pay_file(connection, file.name)
            except LedgerError:
                pass
        assert (balance_of(connection, ana), balance_of(connection, ben)) == (10_000, 0)
    case "5":  # A transfer from before there were memos to type.
        with connection:
            connection.execute(
                "INSERT INTO transfers (from_account, to_account, amount, created_at)"
                " VALUES (1, 2, 12000, '2026-03-05 10:00:00')"
            )
        assert render_month(connection, "2026-03") == "Transfers in 2026-03: 1\nMoved: 120.00"
