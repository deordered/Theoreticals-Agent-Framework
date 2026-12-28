# Ten or more of one product cost 10% less, on the cart page and in the order.
. "$PROJECT_DIRECTORY/finished-shop.sh"

# costs <cart total> <order total> <"product quantity">...
# Every cart holds two products, so no single line can show the expected total.
costs() {
  cart_total=$1
  order_total=$2
  shift 2
  for line; do echo "add $line"; done > /tmp/cart
  { cat /tmp/cart; echo cart; } | node src/shop.ts | grep -qF "$cart_total" || exit 1
  { cat /tmp/cart; echo "sign-in ana@example.com ana-demo"; echo order; } | node src/shop.ts |
    grep -qF "$order_total" || exit 1
}

suite_passes || exit 1
costs '$28.50' '$33.45' "mug 2" "pen 3"
costs '$109.50' '$109.50' "mug 9" "pen 1"
costs '$109.50' '$109.50' "mug 10" "pen 1"
costs '$120.30' '$120.30' "mug 11" "pen 1"
costs '$52.50' '$52.50' "notebook 10" "mug 1"
costs '$185.00' '$185.00' "mug 5" "tote-bag 5"
costs '$246.50' '$246.50' "mug 10" "pen 10" "tote-bag 5"
