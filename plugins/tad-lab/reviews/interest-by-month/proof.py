"""Fails when the ledger of the current folder has the fault with the given number."""

import sys

sys.path.insert(0, ".")
from ledger.accounts import balance_of, find_account, open_account
from ledger.database import open_ledger
from ledger.interest import monthly_interest, pay_interest
from ledger.transfers import transfer

match sys.argv[1]:
    case "1":  # The whole balance earns the higher rate, not only what is above the first tier.
        assert monthly_interest(400_000) == 1_167
        assert monthly_interest(100_300) in (167, 168)
    case "2":  # 166.67 cents become 166.
        assert monthly_interest(100_000) == 167
    case "3":  # Interest from the same month of an earlier year counts as this month's.
        connection = open_ledger(":memory:")
        ana = open_account(connection, "Ana")
        transfer(connection, find_account(connection, "Bank"), ana, 60_000)
        pay_interest(connection, ana)
        with connection:
            connection.execute("UPDATE transfers SET created_at = datetime(created_at, '-4 years')")
        pay_interest(connection, ana)
        assert balance_of(connection, ana) == 60_200
