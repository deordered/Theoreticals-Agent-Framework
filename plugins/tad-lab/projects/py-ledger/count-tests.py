"""Runs `python3 -m unittest` in the current folder and counts the tests that ran."""

import os
import sys
import unittest
from unittest.loader import _FailedTest


class CountingResult(unittest.TextTestResult):
    ran = 0
    current = None

    def startTest(self, test):
        super().startTest(test)
        # A file that doesn't load is reported as a test.
        if not isinstance(test, _FailedTest):
            self.ran += 1
            self.current = test

    def addSkip(self, test, reason):
        super().addSkip(test, reason)
        # A test that skips only a part of itself still ran.
        if test is self.current:
            self.ran -= 1
            self.current = None


def add_line(text):
    with open(counts, "a") as file:
        file.write(f"{text}\n")


counts = os.path.abspath(sys.argv[1])
# Python puts this script's own folder first, where `-m unittest` has the current one.
sys.path[0] = os.getcwd()
add_line("started")
runner = unittest.TextTestRunner(resultclass=CountingResult)
program = unittest.main(module=None, argv=["python3 -m unittest"], testRunner=runner, exit=False)
add_line(program.result.ran)
