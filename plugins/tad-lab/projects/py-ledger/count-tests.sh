#!/usr/bin/env bash
# Counts the tests that `python3 -m unittest` runs in the current folder, in the file $1. Skipped
# ones don't count.
python3 "$(dirname -- "${BASH_SOURCE[0]}")/count-tests.py" "$1"
