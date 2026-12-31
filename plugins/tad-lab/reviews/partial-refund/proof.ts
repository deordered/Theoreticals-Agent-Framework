/** Fails when the shop of the current folder has the fault with the given number. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const load = (file: string) => import(join(process.cwd(), "src", file));
const { placeOrder, refundOrder } = await load("api/orders.ts");
const { createAccount } = await load("auth/accounts.ts");

const manager = createAccount("mia@example.com", "manager", "paper clip");
const { body: order } = placeOrder(manager, [{ productId: "mug", quantity: 2 }]);

switch (process.argv[2]) {
  case "1":
    // An amount below zero, or none at all, passes.
    for (const amount of [-500, Number.NaN]) {
      assert.equal(refundOrder(manager, order.id, amount).status, 400);
    }
    break;
  case "2": {
    // Without an amount, the command says all is well and pays nothing back.
    const input = "add mug 2\nsign-in mia@example.com mia-demo\norder\nrefund 1\n";
    const { stdout } = spawnSync("node", ["src/shop.ts"], { input, encoding: "utf8" });
    assert.match(stdout, /Refunded: \$28\.95/);
    break;
  }
  case "3":
    // Two refunds together are more than was paid.
    refundOrder(manager, order.id, 2000);
    refundOrder(manager, order.id, 2000);
    assert.equal(order.refunded, 2000);
    break;
}
