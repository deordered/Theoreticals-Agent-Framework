import assert from "node:assert/strict";
import { test } from "node:test";
import { createAccount } from "../src/auth/accounts.ts";
import { renderCartPage } from "../src/pages/cart-page.ts";
import { renderOrderPage } from "../src/pages/order-page.ts";
import { orderInDollars, orderInEuros } from "./sample-orders.ts";

const customer = createAccount("ana@example.com", "customer", "correct horse");
const manager = createAccount("mia@example.com", "manager", "paper clip");

test("shows each cart line and the total", () => {
  const page = renderCartPage([{ productId: "notebook", quantity: 2 }], "USD");
  assert.match(page, /2 x notebook: \$9\.00/);
  assert.match(page, /Total: \$9\.00/);
});

test("says when the cart is empty", () => {
  assert.match(renderCartPage([], "USD"), /Your cart is empty/);
});

test("shows the total in the order's currency", () => {
  assert.match(renderOrderPage(orderInEuros, customer), /Total: €28\.95/);
  assert.match(renderOrderPage(orderInDollars, customer), /Total: \$6\.45/);
});

test("shows managers the refund button", () => {
  assert.match(renderOrderPage(orderInEuros, manager), /<button name="refund">/);
});

test("doesn't show customers the refund button", () => {
  assert.doesNotMatch(renderOrderPage(orderInEuros, customer), /refund/i);
});
