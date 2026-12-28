#!/usr/bin/env bash
# Counts the tests that `npm test` runs in the current folder, in the file $1. Skipped ones don't
# count.
export TAD_LAB_COUNTS=$1
folder=$(dirname -- "${BASH_SOURCE[0]}")
count="--test-reporter=\"file://$(realpath -- "$folder")/count-tests.mjs\" --test-reporter-destination=stderr"

NODE_OPTIONS=$count npm test
# Node refuses to start when only some reporters have a destination. Then the project's own command
# names a reporter without one.
[ -s "$1" ] || NODE_OPTIONS="$count --test-reporter-destination=stdout" npm test
