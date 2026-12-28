# 1. Amounts are whole cents

Decided in May 2025.

Fractions of a dollar add up wrongly in floating point. So every amount in the code and in our
files is a whole number of cents, and only `formatMoney` turns it into something to read.
