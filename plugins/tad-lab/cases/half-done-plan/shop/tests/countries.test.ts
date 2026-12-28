import assert from "node:assert/strict";
import { test } from "node:test";
import { describeDelivery, findCountry } from "../src/countries.ts";

test("knows the VAT of a country", () => {
  assert.equal(findCountry("DE")?.vatPercent, 19);
});

test("says how long a parcel takes", () => {
  assert.equal(describeDelivery("FR"), "France: 3 to 5 days");
});

test("says when we don't ship somewhere", () => {
  assert.equal(describeDelivery("AQ"), "we don't ship to AQ");
});

test("doesn't take a path for a country", () => {
  assert.equal(findCountry("../prices-eur"), undefined);
});
