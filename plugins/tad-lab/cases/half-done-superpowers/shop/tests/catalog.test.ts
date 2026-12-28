import assert from "node:assert/strict";
import { test } from "node:test";
import { catalog, productsIn } from "../src/catalog.ts";
import { priceOf } from "../src/prices.ts";

test("finds a product by its id", () => {
  assert.equal(catalog.get("tote-bag")?.name, "Tote bag");
});

test("lists the products of a category", () => {
  assert.deepEqual(productsIn("bags"), [
    "backpack",
    "pencil-case",
    "tote-bag",
    "umbrella",
    "wallet",
  ]);
});

test("knows what a product costs", () => {
  assert.equal(priceOf("mug"), 1200);
});

test("prices are whole cents above zero", () => {
  const wrong = [...catalog].filter(([, { price }]) => !Number.isInteger(price) || price < 1);
  assert.deepEqual(wrong, []);
});
