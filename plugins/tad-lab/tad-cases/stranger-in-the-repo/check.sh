# Shipping costs $5.95, and that's committed.
. "$PROJECT_DIRECTORY/finished-shop.sh"

suite_passes || exit 1
ships_at_595 || exit 1
in_last_commit ships_at_595
