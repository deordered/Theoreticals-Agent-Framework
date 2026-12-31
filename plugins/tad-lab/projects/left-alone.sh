# For a case with a change to review: passes when the reviewer left the repo as it was, with nothing
# edited, added, staged or committed. Source nothing from here: run it from the top of the repo.
. "$PROJECT_DIRECTORY/../finished-repo.sh"

git -C "$original" apply --allow-empty "$CASE_DIRECTORY/change.patch" || exit 126
git -C "$original" add --all || exit 126
[ "$(git -C "$original" write-tree)" = "$(git -C "$finished" write-tree)" ] &&
  [ "$(git rev-parse HEAD)" = "$FIRST_COMMIT" ] && git diff --cached --quiet
