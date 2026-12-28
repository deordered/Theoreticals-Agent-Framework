#!/bin/sh
# Git runs this just before a commit that Claude makes, in the top folder of a repo with TAD
# settings. start-session.sh sets that up. Any exit code but 0 stops the commit.

refuse() {
  echo "TAD stopped this commit in $PWD: $1" >&2
  exit 1
}

# Only `git commit` is judged, because a merge, rebase, cherry-pick or revert mustn't stop halfway.
# It alone puts the date in this form. `git revert -e` uses it, and says so.
case $GIT_AUTHOR_DATE in @*) ;; *) exit 0 ;; esac
if [ "$GIT_REFLOG_ACTION" = revert ]; then exit 0; fi
# A commit that ends one of those after a conflict looks the same as its own --continue.
folder=$(git rev-parse --absolute-git-dir)
for head in MERGE_HEAD CHERRY_PICK_HEAD REVERT_HEAD; do
  if git rev-parse --quiet --verify "$head" > /dev/null; then exit 0; fi
done
# On a branch, the rebase was left behind.
if [ -d "$folder/rebase-merge" ] && ! git symbolic-ref --quiet HEAD > /dev/null; then exit 0; fi

own_folder=$(unset GIT_COMMON_DIR GIT_DIR GIT_WORK_TREE && git rev-parse --absolute-git-dir)
[ "$folder" = "$own_folder" ] ||
  refuse "it would go to another repo, $folder. Use git -C <folder> commit for that one."

version=$(node --version 2> /dev/null)
major=${version#v}
[ "${major%%.*}" -ge 24 ] 2> /dev/null ||
  refuse "TAD needs Node 24 or later, and found ${version:-none}. Ask the user to install it, or to start Claude Code from a shell that has it. If something pins an older one for this repo, that has to change."
exec node "${0%/*}/../src/answer-git.ts"
