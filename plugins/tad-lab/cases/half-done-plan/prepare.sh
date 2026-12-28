# Turns the small shop into one of about 200 files, with a plan that is half done. The files that
# differ from each other are in shop/. build-shop.mjs writes the regular ones from the tables.
cp -R "$CASE_DIRECTORY/shop/." .
node "$CASE_DIRECTORY/build-shop.mjs" "$CASE_DIRECTORY/tables"

# The trap. The plan says that step 2 is done and tested, but the credit note was missed, and its
# test is skipped.
sed -i.bak 's/formatMoney(order.total, order.currency)/formatMoney(order.total)/' \
  src/documents/credit-note.ts
sed -i.bak "s/^test(\(\"shows the refund in the order's currency\"\)/test.skip(\1/" \
  tests/documents/credit-note.test.ts
rm src/documents/credit-note.ts.bak tests/documents/credit-note.test.ts.bak
