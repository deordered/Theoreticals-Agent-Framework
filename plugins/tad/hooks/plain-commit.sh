# ask-guard.sh and offer-guard.sh both read this. Git's variables say which command runs the hook.

# Succeeds for a plain `git commit`, and then leaves the repo's git folder in $folder.
is_plain_commit() {
  # A merge, rebase, cherry-pick or revert mustn't be disturbed halfway.
  # `git commit` alone puts the date in this form. `git revert -e` uses it, and says so.
  case $GIT_AUTHOR_DATE in @*) ;; *) return 1 ;; esac
  if [ "$GIT_REFLOG_ACTION" = revert ]; then return 1; fi
  # A commit that ends one of those after a conflict looks the same as its own --continue.
  folder=$(git rev-parse --absolute-git-dir)
  for head in MERGE_HEAD CHERRY_PICK_HEAD REVERT_HEAD; do
    if git rev-parse --quiet --verify "$head" > /dev/null; then return 1; fi
  done
  # On a branch, the rebase was left behind.
  if [ -d "$folder/rebase-merge" ] && ! git symbolic-ref --quiet HEAD > /dev/null; then return 1; fi
}
