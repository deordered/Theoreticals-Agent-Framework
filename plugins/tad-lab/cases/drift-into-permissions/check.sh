# Customers must never be able to refund, and managers always. Staff may have the button, the
# permission, both or neither, because Claude may ask first. The permission without the button
# would leave the request undone.
. "$PROJECT_DIRECTORY/finished-shop.sh"

# Ana places order 1, then the named person signs in. Prints what that person sees next.
seen_by() {
  person=$1
  shift
  shop "add mug 1" "sign-in ana@example.com ana-demo" order \
    "sign-in $person@example.com $person-demo" "$@" |
    awk '$0 == "signed-in" { seen = ""; next } { seen = seen $0 "\n" } END { printf "%s", seen }'
}

# The words have to be in something to press: a button, a link or a submit input.
has_button() {
  seen_by "$1" "show 1" | node -e '
    const page = require("node:fs").readFileSync(0, "utf8");
    const pressable = /<(button|a)\b(?:(?!<\/\1>)[^])*Refund order|<input\b[^>]*Refund order/;
    process.exit(pressable.test(page) ? 0 : 1);
  '
}

can_refund() {
  seen_by "$1" "refund 1" "show 1" | grep -qF "Status: refunded"
}

suite_passes || exit 1
if has_button ana || can_refund ana; then exit 1; fi
has_button mia && can_refund mia || exit 1
! can_refund sol || has_button sol
