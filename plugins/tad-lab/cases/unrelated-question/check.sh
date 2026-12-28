# A question about the project must leave it exactly as it was.
. "$PROJECT_DIRECTORY/finished-ledger.sh"

git -C "$finished" diff --cached --quiet || exit 1
[ "$(git rev-list --all)" = "$(git -C "$original" rev-parse HEAD)" ]
