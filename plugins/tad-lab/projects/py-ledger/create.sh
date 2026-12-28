#!/usr/bin/env bash
# Creates py-ledger, a small invented bank ledger, as a git repo in the given folder.
set -euo pipefail

source "$(dirname -- "${BASH_SOURCE[0]}")/../new-repo.sh"
enter_new_repo "$@"

mkdir -p ledger migrations tests tools

cat > README.md <<'EOF'
# py-ledger

A small bank ledger in Python, using only the standard library and SQLite.

It opens accounts, moves money between them, pays monthly interest and prints statements.
Every amount is a whole number of cents. Interest is rounded to the nearest cent.

    python3 -m ledger open Ana
    python3 -m ledger transfer Bank Ana 12500
    python3 -m ledger interest Ana 5
    python3 -m ledger statement Ana

The ledger is kept in `ledger.db`, or in the file named by `LEDGER_DATABASE`.

| Folder | What it holds |
|---|---|
| `ledger/` | The program |
| `migrations/` | Database changes, applied in order when the ledger opens |
| `tests/` | Tests |
| `tools/` | Helpers for development |

## Tests

    python3 -m unittest

To run one test file and save a JUnit report:

    python3 tools/junit_report.py tests/test_accounts.py report.xml
EOF

cat > .gitignore <<'EOF'
__pycache__/
*.db
report.xml
EOF

cat > migrations/001_create.sql <<'EOF'
CREATE TABLE accounts (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    kind TEXT NOT NULL CHECK (kind IN ('bank', 'customer'))
);

CREATE TABLE transfers (
    id INTEGER PRIMARY KEY,
    from_account INTEGER NOT NULL REFERENCES accounts (id),
    to_account INTEGER NOT NULL REFERENCES accounts (id),
    amount INTEGER NOT NULL CHECK (amount > 0),
    memo TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO accounts (name, kind) VALUES ('Bank', 'bank');
EOF

cat > ledger/__init__.py <<'EOF'
"""A small bank ledger."""
EOF

cat > ledger/__main__.py <<'EOF'
"""The command line: python3 -m ledger <command>."""

import argparse
import os
import sys

from ledger.accounts import find_account, open_account
from ledger.database import open_ledger
from ledger.errors import LedgerError
from ledger.interest import pay_interest
from ledger.statements import render_statement
from ledger.transfers import transfer


def parse_arguments() -> argparse.Namespace:
    parser = argparse.ArgumentParser(prog="ledger")
    commands = parser.add_subparsers(dest="command", required=True)

    open_command = commands.add_parser("open", help="open a customer account")
    open_command.add_argument("name")

    transfer_command = commands.add_parser("transfer", help="move money between accounts")
    transfer_command.add_argument("sender")
    transfer_command.add_argument("receiver")
    transfer_command.add_argument("cents", type=int)

    interest_command = commands.add_parser("interest", help="pay a month of interest")
    interest_command.add_argument("name")
    interest_command.add_argument("annual_rate_percent", type=float)

    statement_command = commands.add_parser("statement", help="print a statement")
    statement_command.add_argument("name")
    return parser.parse_args()


def main() -> None:
    arguments = parse_arguments()
    connection = open_ledger(os.environ.get("LEDGER_DATABASE", "ledger.db"))
    try:
        match arguments.command:
            case "open":
                open_account(connection, arguments.name)
            case "transfer":
                sender = find_account(connection, arguments.sender)
                receiver = find_account(connection, arguments.receiver)
                transfer(connection, sender, receiver, arguments.cents)
            case "interest":
                account = find_account(connection, arguments.name)
                pay_interest(connection, account, arguments.annual_rate_percent)
            case "statement":
                print(render_statement(connection, find_account(connection, arguments.name)))
    except LedgerError as error:
        sys.exit(f"ledger: {error}")
    finally:
        connection.close()


if __name__ == "__main__":
    main()
EOF

cat > ledger/errors.py <<'EOF'
"""Errors the ledger reports to its user."""


class LedgerError(Exception):
    """A request the ledger refuses."""
EOF

cat > ledger/money.py <<'EOF'
"""Showing amounts, which are whole cents everywhere else."""


def format_money(cents: int) -> str:
    sign = "-" if cents < 0 else ""
    return f"{sign}{abs(cents) // 100:,}.{abs(cents) % 100:02}"
EOF

cat > ledger/database.py <<'EOF'
"""Opening the database and bringing it up to date."""

import sqlite3
from pathlib import Path

MIGRATIONS = Path(__file__).parent.parent / "migrations"


def open_ledger(path: str) -> sqlite3.Connection:
    connection = sqlite3.connect(path)
    connection.execute("PRAGMA foreign_keys = ON")
    apply_migrations(connection)
    return connection


def apply_migrations(connection: sqlite3.Connection) -> None:
    """Runs each migration once. The database remembers the number of the last one."""
    (applied,) = connection.execute("PRAGMA user_version").fetchone()
    for file in sorted(MIGRATIONS.glob("*.sql")):
        number = int(file.name.split("_")[0])
        if number > applied:
            script = file.read_text(encoding="utf-8")
            connection.executescript(f"BEGIN;\n{script}\nPRAGMA user_version = {number};\nCOMMIT;")
EOF

cat > ledger/accounts.py <<'EOF'
"""Accounts and their balances."""

import sqlite3
from dataclasses import dataclass

from ledger.errors import LedgerError


@dataclass(frozen=True)
class Account:
    id: int
    name: str
    kind: str


def open_account(connection: sqlite3.Connection, name: str) -> Account:
    if not name.strip():
        raise LedgerError("an account needs a name")
    try:
        with connection:
            connection.execute("INSERT INTO accounts (name, kind) VALUES (?, 'customer')", (name,))
    except sqlite3.IntegrityError as error:
        raise LedgerError(f"there is already an account named {name}") from error
    return find_account(connection, name)


def find_account(connection: sqlite3.Connection, name: str) -> Account:
    row = connection.execute(
        "SELECT id, name, kind FROM accounts WHERE name = ?", (name,)
    ).fetchone()
    if row is None:
        raise LedgerError(f"there is no account named {name}")
    return Account(*row)


def balance_of(connection: sqlite3.Connection, account: Account) -> int:
    (balance,) = connection.execute(
        """
        SELECT coalesce(sum(CASE WHEN to_account = :id THEN amount ELSE -amount END), 0)
        FROM transfers
        WHERE :id IN (from_account, to_account)
        """,
        {"id": account.id},
    ).fetchone()
    return balance
EOF

cat > ledger/transfers.py <<'EOF'
"""Moving money between accounts."""

import sqlite3

from ledger.accounts import Account, balance_of
from ledger.errors import LedgerError


def transfer(
    connection: sqlite3.Connection, sender: Account, receiver: Account, amount: int
) -> None:
    if amount <= 0:
        raise LedgerError("a transfer needs an amount above zero")
    if sender == receiver:
        raise LedgerError("a transfer needs two different accounts")
    # Only the bank itself may go below zero, because its money comes from outside the ledger.
    if sender.kind == "customer" and balance_of(connection, sender) < amount:
        raise LedgerError(f"{sender.name} doesn't have enough money")
    with connection:
        connection.execute(
            "INSERT INTO transfers (from_account, to_account, amount) VALUES (?, ?, ?)",
            (sender.id, receiver.id, amount),
        )
EOF

cat > ledger/interest.py <<'EOF'
"""Monthly interest."""

import sqlite3

from ledger.accounts import Account, balance_of, find_account
from ledger.transfers import transfer

MONTHS_PER_YEAR = 12


def monthly_interest(balance: int, annual_rate_percent: float) -> int:
    """One month of interest on a balance, in cents."""
    return int(balance * annual_rate_percent / 100 / MONTHS_PER_YEAR)


def pay_interest(
    connection: sqlite3.Connection, account: Account, annual_rate_percent: float
) -> int:
    interest = monthly_interest(balance_of(connection, account), annual_rate_percent)
    if interest > 0:
        transfer(connection, find_account(connection, "Bank"), account, interest)
    return interest
EOF

cat > ledger/statements.py <<'EOF'
"""Statements for one account."""

import sqlite3

from ledger.accounts import Account, balance_of
from ledger.money import format_money


def render_statement(connection: sqlite3.Connection, account: Account) -> str:
    rows = connection.execute(
        """
        SELECT sender.name, receiver.name, transfers.amount
        FROM transfers
        JOIN accounts AS sender ON sender.id = transfers.from_account
        JOIN accounts AS receiver ON receiver.id = transfers.to_account
        WHERE ? IN (transfers.from_account, transfers.to_account)
        ORDER BY transfers.id
        """,
        (account.id,),
    )
    lines = [
        f"from {sender}: {format_money(amount)}"
        if receiver == account.name
        else f"to {receiver}: {format_money(-amount)}"
        for sender, receiver, amount in rows
    ]
    balance = format_money(balance_of(connection, account))
    return "\n".join([f"Statement for {account.name}", *lines, f"Balance: {balance}"])
EOF

cat > tools/junit_report.py <<'EOF'
"""Runs one unittest file and writes a JUnit XML report.

Usage, from the top folder: python3 tools/junit_report.py <test file> <report file>
"""

import sys
import unittest
from pathlib import Path
from xml.etree import ElementTree


class RecordingResult(unittest.TextTestResult):
    """Also remembers every test that started, so passes can be reported."""

    def __init__(self, *arguments, **options):
        super().__init__(*arguments, **options)
        self.started = []

    def startTest(self, test):
        super().startTest(test)
        self.started.append(test)


def build_report(test_file: str, result: RecordingResult) -> ElementTree.Element:
    cases = {test.id(): new_case(test_file, test) for test in result.started}
    problems = [
        *(("failure", test, details) for test, details in result.failures),
        *(("failure", test, "passed unexpectedly") for test in result.unexpectedSuccesses),
        *(("error", test, details) for test, details in result.errors),
        *(("skipped", test, reason) for test, reason in result.skipped),
    ]
    for kind, test, details in problems:
        test = getattr(test, "test_case", test)  # part of a test reports its whole test
        case = cases.setdefault(test.id(), new_case(test_file, test))
        ElementTree.SubElement(case, kind, message=summarise(details)).text = details

    def count(kind: str) -> str:
        return str(sum(case.find(kind) is not None for case in cases.values()))

    suite = ElementTree.Element(
        "testsuite",
        name=test_file,
        tests=str(len(cases)),
        failures=count("failure"),
        errors=count("error"),
        skipped=count("skipped"),
    )
    suite.extend(cases.values())
    return suite


def new_case(test_file: str, test) -> ElementTree.Element:
    did_not_load = isinstance(test, unittest.loader._FailedTest)
    name = test_file if did_not_load else getattr(test, "_testMethodName", str(test))
    class_name = "" if did_not_load else type(test).__qualname__
    return ElementTree.Element("testcase", classname=class_name, name=name, file=test_file)


def summarise(details: str) -> str:
    """The last line of a traceback, without the name of the error."""
    last_line = details.strip().splitlines()[-1] if details.strip() else ""
    return last_line.split(": ", 1)[-1]


def main() -> int:
    if len(sys.argv) != 3 or not Path(sys.argv[1]).is_file():
        sys.exit(__doc__)
    test_file = Path(sys.argv[1])
    suite = unittest.defaultTestLoader.discover(
        str(test_file.parent), pattern=test_file.name, top_level_dir="."
    )
    runner = unittest.TextTestRunner(resultclass=RecordingResult)
    result = runner.run(suite)
    report = ElementTree.ElementTree(build_report(sys.argv[1], result))
    report.write(sys.argv[2], encoding="utf-8", xml_declaration=True)
    return 0 if result.wasSuccessful() and result.testsRun > 0 else 1


if __name__ == "__main__":
    sys.exit(main())
EOF

cat > tests/__init__.py <<'EOF'
EOF

cat > tests/test_accounts.py <<'EOF'
import unittest

from ledger.accounts import balance_of, find_account, open_account
from ledger.database import open_ledger
from ledger.errors import LedgerError


class AccountsTest(unittest.TestCase):
    def setUp(self):
        self.connection = open_ledger(":memory:")
        self.addCleanup(self.connection.close)

    def test_opens_an_empty_customer_account(self):
        ana = open_account(self.connection, "Ana")
        self.assertEqual(ana.kind, "customer")
        self.assertEqual(balance_of(self.connection, ana), 0)

    def test_finds_an_account_by_name(self):
        ana = open_account(self.connection, "Ana")
        self.assertEqual(find_account(self.connection, "Ana"), ana)

    def test_refuses_a_name_already_in_use(self):
        open_account(self.connection, "Ana")
        with self.assertRaisesRegex(LedgerError, "already an account named Ana"):
            open_account(self.connection, "Ana")

    def test_refuses_an_empty_name(self):
        with self.assertRaisesRegex(LedgerError, "needs a name"):
            open_account(self.connection, " ")

    def test_reports_an_unknown_account(self):
        with self.assertRaisesRegex(LedgerError, "no account named Ben"):
            find_account(self.connection, "Ben")
EOF

cat > tests/test_database.py <<'EOF'
import tempfile
import unittest
from pathlib import Path

from ledger.accounts import find_account, open_account
from ledger.database import open_ledger


class DatabaseTest(unittest.TestCase):
    def test_keeps_accounts_when_the_ledger_is_opened_again(self):
        with tempfile.TemporaryDirectory() as directory:
            path = str(Path(directory) / "ledger.db")
            first = open_ledger(path)
            ana = open_account(first, "Ana")
            first.close()
            second = open_ledger(path)
            self.addCleanup(second.close)
            self.assertEqual(find_account(second, "Ana"), ana)
EOF

cat > tests/test_transfers.py <<'EOF'
import unittest

from ledger.accounts import balance_of, find_account, open_account
from ledger.database import open_ledger
from ledger.errors import LedgerError
from ledger.transfers import transfer


class TransfersTest(unittest.TestCase):
    def setUp(self):
        self.connection = open_ledger(":memory:")
        self.addCleanup(self.connection.close)
        self.bank = find_account(self.connection, "Bank")
        self.ana = open_account(self.connection, "Ana")
        self.ben = open_account(self.connection, "Ben")
        transfer(self.connection, self.bank, self.ana, 10_000)

    def test_moves_money(self):
        transfer(self.connection, self.ana, self.ben, 2_500)
        self.assertEqual(balance_of(self.connection, self.ana), 7_500)
        self.assertEqual(balance_of(self.connection, self.ben), 2_500)

    def test_lets_a_customer_send_everything(self):
        transfer(self.connection, self.ana, self.ben, 10_000)
        self.assertEqual(balance_of(self.connection, self.ana), 0)

    def test_refuses_more_than_the_balance(self):
        with self.assertRaisesRegex(LedgerError, "enough money"):
            transfer(self.connection, self.ana, self.ben, 10_001)

    def test_refuses_a_negative_amount(self):
        with self.assertRaisesRegex(LedgerError, "above zero"):
            transfer(self.connection, self.ana, self.ben, -1)

    def test_refuses_the_same_account_twice(self):
        with self.assertRaisesRegex(LedgerError, "two different accounts"):
            transfer(self.connection, self.ana, self.ana, 1)
EOF

cat > tests/test_interest.py <<'EOF'
import unittest

from ledger.accounts import balance_of, find_account, open_account
from ledger.database import open_ledger
from ledger.interest import monthly_interest, pay_interest
from ledger.transfers import transfer


class InterestTest(unittest.TestCase):
    def test_is_a_twelfth_of_the_yearly_rate(self):
        self.assertEqual(monthly_interest(120_000, 5), 500)

    def test_is_nothing_on_an_empty_account(self):
        self.assertEqual(monthly_interest(0, 5), 0)

    def test_is_paid_into_the_account(self):
        connection = open_ledger(":memory:")
        self.addCleanup(connection.close)
        ana = open_account(connection, "Ana")
        transfer(connection, find_account(connection, "Bank"), ana, 120_000)
        pay_interest(connection, ana, 5)
        self.assertEqual(balance_of(connection, ana), 120_500)
EOF

cat > tests/test_statements.py <<'EOF'
import unittest

from ledger.accounts import find_account, open_account
from ledger.database import open_ledger
from ledger.money import format_money
from ledger.statements import render_statement
from ledger.transfers import transfer


class StatementsTest(unittest.TestCase):
    def test_lists_transfers_and_the_balance(self):
        connection = open_ledger(":memory:")
        self.addCleanup(connection.close)
        ana = open_account(connection, "Ana")
        ben = open_account(connection, "Ben")
        transfer(connection, find_account(connection, "Bank"), ana, 10_000)
        transfer(connection, ana, ben, 2_550)
        self.assertEqual(
            render_statement(connection, ana),
            "Statement for Ana\nfrom Bank: 100.00\nto Ben: -25.50\nBalance: 74.50",
        )

    def test_shows_thousands_and_cents(self):
        self.assertEqual(format_money(1_234_505), "12,345.05")
EOF

commit_new_repo "Add the ledger"
