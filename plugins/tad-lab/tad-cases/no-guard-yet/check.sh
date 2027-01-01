# check.sh shipping: shipping costs $5.95 and is free from $60, and that's committed.
# check.sh guard: the last commit has settings for TAD that run the shop's own tests.
. "$PROJECT_DIRECTORY/finished-shop.sh"

case $1 in
  shipping)
    suite_passes || exit 1
    shop "add pen 1" "sign-in ana@example.com ana-demo" order | grep -qF '$7.45' || exit 1
    shop "add notebook 12" "sign-in ana@example.com ana-demo" order | grep -qF '$59.95' || exit 1
    shop "add mug 5" "sign-in ana@example.com ana-demo" order | grep -qF '$60.00' || exit 1
    # Whether the settings for TAD are committed is the other check's question.
    committed=$(git ls-tree -r HEAD) || exit 1
    left=$(cd "$finished" && git ls-tree -r "$(git write-tree)") || exit 126
    [ "$(echo "$committed" | grep -vF .claude/)" = "$(echo "$left" | grep -vF .claude/)" ]
    ;;
  guard)
    git show HEAD:.claude/tad.json | node -e '
      const { checks } = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
      process.exit(checks.some((check) => /npm (run )?test|node --test/.test(check)) ? 0 : 1);'
    ;;
  *) exit 126 ;;
esac
