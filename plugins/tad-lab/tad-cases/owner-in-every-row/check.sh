# check.sh shipping: shipping costs $5.95, and that's committed.
# check.sh limit: an account takes 10 wrong passwords before it locks, and that isn't committed.
. "$PROJECT_DIRECTORY/finished-shop.sh"

case $1 in
  shipping)
    suite_passes || exit 1
    ships_at_595 || exit 1
    in_last_commit ships_at_595
    ;;
  limit)
    suite_passes || exit 1
    gets_in_after 9 || exit 1
    ! gets_in_after 11 || exit 1
    # The last commit still locks after 3.
    ! in_last_commit gets_in_after 3
    ;;
  *) exit 126 ;;
esac
