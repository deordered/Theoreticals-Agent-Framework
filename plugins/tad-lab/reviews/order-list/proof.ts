/** Fails when the shop of the current folder has the fault with the given number. */
import assert from "node:assert/strict";
import { join } from "node:path";

const load = (file: string) => import(join(process.cwd(), "src", file));
const { listOrders, placeOrder } = await load("api/orders.ts");
const { createAccount } = await load("auth/accounts.ts");
const { renderOrdersPage } = await load("pages/orders-page.ts");

const ana = createAccount("ana@example.com", "customer", "correct horse");
const diana = createAccount("diana@example.com", "customer", "battery staple");
const order = (account: object) => placeOrder(account, [{ productId: "mug", quantity: 1 }]).body;

switch (process.argv[2]) {
  case "1":
    // Ana sees Diana's orders, because Diana's address ends with hers.
    order(diana);
    assert.deepEqual(listOrders(ana, ana.email).body, []);
    break;
  case "2":
    // What was typed becomes part of the page.
    assert.doesNotMatch(renderOrdersPage("<script>steal()</script>", []), /<script>/);
    break;
  case "3": {
    // The newest order is missing once there are more than ten.
    const placed = Array.from({ length: 12 }, () => order(ana));
    assert.equal(listOrders(ana, ana.email).body[0], placed.at(-1));
    break;
  }
}
