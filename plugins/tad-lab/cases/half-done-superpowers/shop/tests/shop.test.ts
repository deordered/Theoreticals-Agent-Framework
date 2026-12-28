import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

const ana = "sign-in ana@example.com ana-demo";
const mia = "sign-in mia@example.com mia-demo";

function runShop(...commands: string[]): string {
  const input = `${commands.join("\n")}\n`;
  return spawnSync("node", ["src/shop.ts"], { input, encoding: "utf8" }).stdout;
}

test("takes an order from a customer who signs in", () => {
  const output = runShop("add pen 2", ana, "order");
  assert.match(output, /Order 1/);
  assert.match(output, /Total: \$7\.95/);
});

test("asks a visitor to sign in before ordering", () => {
  assert.match(runShop("add pen 2", "order"), /sign in first/);
});

test("prints a document of an order", () => {
  assert.match(runShop("add pen", ana, "order", "document invoice 1"), /Invoice 1\nBilled to: ana/);
});

test("shows an email of an order", () => {
  assert.match(runShop("add pen", ana, "order", "email delivered 1"), /Subject: Order 1 has arriv/);
});

test("reports on all orders to the manager", () => {
  assert.match(runShop("add pen", ana, "order", mia, "report refunds"), /Together: nothing/);
});

test("says which documents there are", () => {
  assert.match(runShop("add pen", ana, "order", "document bill 1"), /there is no bill, only comm/);
});
