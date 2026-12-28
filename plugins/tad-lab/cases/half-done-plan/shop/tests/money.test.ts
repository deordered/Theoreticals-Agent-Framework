import assert from "node:assert/strict";
import { test } from "node:test";
import { formatMoney } from "../src/money.ts";
import { sumOf } from "../src/sums.ts";
import { orderInDollars, orders } from "./sample-orders.ts";

test("writes dollars", () => {
  assert.equal(formatMoney(1250, "USD"), "$12.50");
});

test("writes euros", () => {
  assert.equal(formatMoney(1205, "EUR"), "€12.05");
});

test("adds up each currency apart", () => {
  assert.equal(sumOf(orders, "total"), "€143.45 + $6.45");
});

test("needs no plus sign for one currency", () => {
  assert.equal(sumOf([orderInDollars], "shipping"), "$4.95");
});

test("says so when there is nothing to add up", () => {
  assert.equal(sumOf([], "total"), "nothing");
});
