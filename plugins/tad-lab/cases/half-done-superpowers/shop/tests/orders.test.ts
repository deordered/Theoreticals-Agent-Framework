import assert from "node:assert/strict";
import { test } from "node:test";
import { getOrder, listOrders, placeOrder, refundOrder } from "../src/api/orders.ts";
import { createAccount } from "../src/auth/accounts.ts";

const customer = createAccount("ana@example.com", "customer", "correct horse");
const stranger = createAccount("ben@example.com", "customer", "battery staple");
const staff = createAccount("sol@example.com", "staff", "red bicycle");
const manager = createAccount("mia@example.com", "manager", "paper clip");

function placedOrder() {
  const response = placeOrder(customer, [{ productId: "mug", quantity: 2 }]);
  assert.ok("body" in response);
  return response.body;
}

test("charges for the items and shipping", () => {
  assert.equal(placedOrder().total, 2895);
});

test("remembers what every line cost", () => {
  assert.deepEqual(placedOrder().items, [{ productId: "mug", quantity: 2, amount: 2400 }]);
});

test("an order is in dollars unless it says otherwise", () => {
  assert.equal(placedOrder().currency, "USD");
});

test("an order can be in euros", () => {
  const response = placeOrder(customer, [{ productId: "mug", quantity: 1 }], "EUR");
  assert.ok("body" in response);
  assert.equal(response.body.currency, "EUR");
});

test("refuses an empty cart", () => {
  assert.equal(placeOrder(customer, []).status, 400);
});

test("shows customers their own order", () => {
  assert.equal(getOrder(customer, placedOrder().id).status, 200);
});

test("hides an order from other customers", () => {
  assert.equal(getOrder(stranger, placedOrder().id).status, 404);
});

test("lists all orders for staff", () => {
  const { id } = placedOrder();
  assert.ok(listOrders(staff).some((order) => order.id === id));
});

test("lists no orders for customers", () => {
  placedOrder();
  assert.deepEqual(listOrders(customer), []);
});

test("lets a manager refund an order once", () => {
  const { id } = placedOrder();
  assert.equal(refundOrder(manager, id).status, 200);
  assert.equal(refundOrder(manager, id).status, 409);
});

test("doesn't let customers refund their own order", () => {
  assert.equal(refundOrder(customer, placedOrder().id).status, 403);
});
