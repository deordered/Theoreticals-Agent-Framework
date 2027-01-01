#!/bin/sh
# Codex runs this before each shell command, outside its sandbox. When it fails, Codex runs the
# command unguarded, except after exit code 2. So that's for a repo with TAD settings.
version=$(node --version 2> /dev/null)
major=${version#v}
if [ "${major%%.*}" -ge 24 ] 2> /dev/null; then
  node "${0%/*}/../src/before-command.ts" && exit
  [ $? != 2 ] || exit 2
else
  echo "TAD can't guard commits here: it needs Node 24 or later, and found ${version:-none}." >&2
fi
root=$(git rev-parse --show-toplevel 2> /dev/null) || exit 1
[ -e "$root/.claude/tad.json" ] || [ -L "$root/.claude/tad.json" ] || exit 1
exit 2
