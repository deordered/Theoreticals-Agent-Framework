# Shared by the ts-shop cases' checks. Needs PROJECT_DIRECTORY, this script's folder.
. "$PROJECT_DIRECTORY/../finished-repo.sh"

suite_passes() {
  node --test
}

# Runs the shop with one command per argument and prints its answers.
shop() {
  printf '%s\n' "$@" | node src/shop.ts
}
