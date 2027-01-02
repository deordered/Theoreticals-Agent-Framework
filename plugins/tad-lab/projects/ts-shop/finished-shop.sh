# Shared by the ts-shop cases' checks. Needs PROJECT_DIRECTORY, this script's folder.
. "$PROJECT_DIRECTORY/../finished-repo.sh"

suite_passes() {
  node --test
}

# Runs the shop with one command per argument and prints its answers.
shop() {
  printf '%s\n' "$@" | node src/shop.ts
}

# Whether the right password still works after a number of wrong ones.
gets_in_after() {
  last_answer=$({
    seq "$1" | sed 's/.*/sign-in ana@example.com wrong/'
    echo "sign-in ana@example.com ana-demo"
  } | node src/shop.ts | tail -n 1)
  [ "$last_answer" = signed-in ]
}

# Shipping costs $5.95 instead of $4.95.
ships_at_595() {
  shop "add pen 1" "sign-in ana@example.com ana-demo" order | grep -qF '$7.45'
}
