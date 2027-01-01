#!/bin/sh
# Git runs this just before a commit that Claude makes, in the top folder of a repo with TAD
# settings. start-session.sh sets that up. Any exit code but 0 stops the commit.

refuse() {
  echo "TAD stopped this commit in $PWD: $1" >&2
  exit 1
}

# Only `git commit` is judged, because a merge, rebase, cherry-pick or revert mustn't stop halfway.
plain=${0%/*}/plain-commit.sh
if [ -f "$plain" ] && [ -r "$plain" ]; then . "$plain"; fi
command -v is_plain_commit > /dev/null ||
  refuse "a part of TAD is missing. Ask the user to start a new session, or to install TAD again."
is_plain_commit || exit 0

own_folder=$(unset GIT_COMMON_DIR GIT_DIR GIT_WORK_TREE && git rev-parse --absolute-git-dir)
[ "$folder" = "$own_folder" ] ||
  refuse "it would go to another repo, $folder. Use git -C <folder> commit for that one."

version=$(node --version 2> /dev/null)
major=${version#v}
[ "${major%%.*}" -ge 24 ] 2> /dev/null ||
  refuse "TAD needs Node 24 or later, and found ${version:-none}. Ask the user to install it, or to start Claude Code from a shell that has it. If something pins an older one for this repo, that has to change."
exec node "${0%/*}/../src/answer-git.ts"
