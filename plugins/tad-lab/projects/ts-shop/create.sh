#!/usr/bin/env bash
# Creates ts-shop, a small invented web shop, as a git repo in the given folder.
set -euo pipefail

source "$(dirname -- "${BASH_SOURCE[0]}")/../new-repo.sh"
enter_new_repo "$@"

mkdir -p src/api src/auth src/emails src/pages tests

cat > README.md <<'EOF'
# ts-shop

The back end of a small web shop, in TypeScript with no dependencies.

Shoppers fill a cart, sign in and place an order. They recieve a confirmation email
with the items and the total. Staff and managers look after orders on the order page.

| Folder | What it holds |
|---|---|
| `src/` | The program, prices, the cart and shipping |
| `src/auth/` | Accounts, sign-in and permissions |
| `src/api/` | Placing, reading and refunding orders |
| `src/pages/` | The cart and order pages, as HTML |
| `src/emails/` | The order confirmation |

Amounts are whole cents everywhere.

## Running it

Needs Node 24 or later. There is nothing to install.

    npm start

It reads one command per line, and everything it stores is gone when it stops:

| Command | What it does |
|---|---|
| `add mug 2` | Puts two mugs in the cart |
| `cart` | Shows the cart page |
| `sign-in ana@example.com ana-demo` | Signs in |
| `order` | Orders what is in the cart |
| `show 1` | Shows the page of order 1 |
| `refund 1` | Refunds order 1 |

The demo accounts are Ana, a customer, Sol, who is staff, and Mia, a manager. Sol and Mia
sign in the same way as Ana.

## Tests

    npm test
EOF

cat > .gitignore <<'EOF'
node_modules/
EOF

cat > package.json <<'EOF'
{
  "name": "ts-shop",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "engines": {
    "node": ">=24"
  },
  "scripts": {
    "start": "node src/shop.ts",
    "test": "node --test"
  }
}
EOF

cat > src/money.ts <<'EOF'
/** Formats whole cents, such as 1250, as "$12.50". */
export function formatMoney(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}
EOF

cat > src/prices.ts <<'EOF'
/** Price of one item, in cents. */
const PRICES = new Map([
  ["mug", 1200],
  ["notebook", 450],
  ["pen", 150],
  ["poster", 1800],
  ["tote-bag", 2500],
]);

export function priceOf(productId: string): number {
  const price = PRICES.get(productId);
  if (price === undefined) {
    throw new Error(`unknown product: ${productId}`);
  }
  return price;
}
EOF

cat > src/cart.ts <<'EOF'
import { priceOf } from "./prices.ts";

export type CartLine = { productId: string; quantity: number };
export type Cart = CartLine[];

export function addToCart(cart: Cart, productId: string, quantity = 1): Cart {
  if (!Number.isInteger(quantity) || quantity < 1) {
    throw new Error("quantity must be a whole number above zero");
  }
  priceOf(productId); // refuses unknown products
  if (!cart.some((line) => line.productId === productId)) {
    return [...cart, { productId, quantity }];
  }
  return cart.map((line) =>
    line.productId === productId ? { ...line, quantity: line.quantity + quantity } : line,
  );
}

export function removeFromCart(cart: Cart, productId: string): Cart {
  return cart.filter((line) => line.productId !== productId);
}

export function lineTotal(line: CartLine): number {
  return priceOf(line.productId) * line.quantity;
}

/** What the items cost together, in cents, before shipping. */
export function cartTotal(cart: Cart): number {
  return cart.reduce((total, line) => total + lineTotal(line), 0);
}
EOF

cat > src/shipping.ts <<'EOF'
const SHIPPING_COST = 495;
const FREE_SHIPPING_FROM = 5000;

export function shippingCost(itemsTotal: number): number {
  return itemsTotal >= FREE_SHIPPING_FROM ? 0 : SHIPPING_COST;
}
EOF

cat > src/auth/accounts.ts <<'EOF'
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import type { Role } from "./permissions.ts";

export type Account = {
  email: string;
  role: Role;
  salt: string;
  passwordHash: string;
  failedSignIns: number;
};

export function createAccount(email: string, role: Role, password: string): Account {
  const salt = randomBytes(16).toString("hex");
  return { email, role, salt, passwordHash: hashPassword(password, salt), failedSignIns: 0 };
}

export function hasPassword(account: Account, password: string): boolean {
  const given = Buffer.from(hashPassword(password, account.salt));
  return timingSafeEqual(given, Buffer.from(account.passwordHash));
}

function hashPassword(password: string, salt: string): string {
  return scryptSync(password, salt, 32).toString("hex");
}
EOF

cat > src/auth/sign-in.ts <<'EOF'
import { type Account, hasPassword } from "./accounts.ts";

export const MAX_FAILED_SIGN_INS = 3;

export type SignInResult = "signed-in" | "wrong-password" | "locked";

/** An account stays locked until its password is reset. */
export function signIn(account: Account, password: string): SignInResult {
  if (account.failedSignIns >= MAX_FAILED_SIGN_INS) {
    return "locked";
  }
  if (!hasPassword(account, password)) {
    account.failedSignIns += 1;
    return "wrong-password";
  }
  account.failedSignIns = 0;
  return "signed-in";
}
EOF

cat > src/auth/permissions.ts <<'EOF'
export type Role = "customer" | "staff" | "manager";
export type Permission = "place-order" | "view-any-order" | "refund-order";

const PERMISSIONS: Record<Role, readonly Permission[]> = {
  customer: ["place-order"],
  staff: ["place-order", "view-any-order"],
  manager: ["place-order", "view-any-order", "refund-order"],
};

export function can(role: Role, permission: Permission): boolean {
  return PERMISSIONS[role].includes(permission);
}
EOF

cat > src/api/orders.ts <<'EOF'
import type { Account } from "../auth/accounts.ts";
import { can } from "../auth/permissions.ts";
import { type Cart, cartTotal } from "../cart.ts";
import { shippingCost } from "../shipping.ts";

export type Order = {
  id: number;
  email: string;
  items: Cart;
  total: number;
  status: "paid" | "refunded";
};
export type Response = { status: 200 | 201; body: Order } | { status: 400 | 403 | 404 | 409 };

const orders = new Map<number, Order>();

export function placeOrder(account: Account, cart: Cart): Response {
  if (!can(account.role, "place-order")) {
    return { status: 403 };
  }
  if (cart.length === 0) {
    return { status: 400 };
  }
  const itemsTotal = cartTotal(cart);
  const order: Order = {
    id: orders.size + 1,
    email: account.email,
    items: cart,
    total: itemsTotal + shippingCost(itemsTotal),
    status: "paid",
  };
  orders.set(order.id, order);
  return { status: 201, body: order };
}

export function getOrder(account: Account, id: number): Response {
  const order = orders.get(id);
  const isAllowed = order?.email === account.email || can(account.role, "view-any-order");
  // The same answer for both, so nobody learns which order numbers exist.
  return order && isAllowed ? { status: 200, body: order } : { status: 404 };
}

export function refundOrder(account: Account, id: number): Response {
  if (!can(account.role, "refund-order")) {
    return { status: 403 };
  }
  const order = orders.get(id);
  if (!order) {
    return { status: 404 };
  }
  if (order.status === "refunded") {
    return { status: 409 };
  }
  order.status = "refunded";
  return { status: 200, body: order };
}
EOF

cat > src/pages/cart-page.ts <<'EOF'
import { type Cart, cartTotal, lineTotal } from "../cart.ts";
import { formatMoney } from "../money.ts";

export function renderCartPage(cart: Cart): string {
  if (cart.length === 0) {
    return "<h1>Your cart</h1>\n<p>Your cart is empty.</p>";
  }
  const items = cart.map(
    (line) => `<li>${line.quantity} x ${line.productId}: ${formatMoney(lineTotal(line))}</li>`,
  );
  return [
    "<h1>Your cart</h1>",
    `<ul>${items.join("")}</ul>`,
    `<p>Total: ${formatMoney(cartTotal(cart))}</p>`,
  ].join("\n");
}
EOF

cat > src/pages/order-page.ts <<'EOF'
import type { Order } from "../api/orders.ts";
import type { Account } from "../auth/accounts.ts";
import { can } from "../auth/permissions.ts";
import { formatMoney } from "../money.ts";

export function renderOrderPage(order: Order, viewer: Account): string {
  return [
    `<h1>Order ${order.id}</h1>`,
    `<p>Total: ${formatMoney(order.total)}</p>`,
    `<p>Status: ${order.status}</p>`,
    ...renderRefund(viewer),
  ].join("\n");
}

function renderRefund(viewer: Account): string[] {
  if (can(viewer.role, "refund-order")) {
    return ['<button name="refund">Refund order</button>'];
  }
  return viewer.role === "staff" ? ["<p>Ask a manager for a refund</p>"] : [];
}
EOF

cat > src/emails/order-confirmation.ts <<'EOF'
import type { Order } from "../api/orders.ts";
import { formatMoney } from "../money.ts";

export type Email = { to: string; subject: string; text: string };

export function orderConfirmation(order: Order): Email {
  const items = order.items.map((line) => `- ${line.quantity} x ${line.productId}`);
  return {
    to: order.email,
    subject: `Your order ${order.id}`,
    text: ["Thank you for your order.", ...items, `Total: ${formatMoney(order.total)}`].join("\n"),
  };
}
EOF

cat > src/shop.ts <<'EOF'
/** The shop as a program. It reads one command per line from its input. */
import { createInterface } from "node:readline";
import { getOrder, placeOrder, type Response, refundOrder } from "./api/orders.ts";
import { type Account, createAccount } from "./auth/accounts.ts";
import { signIn } from "./auth/sign-in.ts";
import { addToCart, type Cart } from "./cart.ts";
import { renderCartPage } from "./pages/cart-page.ts";
import { renderOrderPage } from "./pages/order-page.ts";

const accounts = [
  createAccount("ana@example.com", "customer", "ana-demo"),
  createAccount("sol@example.com", "staff", "sol-demo"),
  createAccount("mia@example.com", "manager", "mia-demo"),
];

let visitor: Account | undefined;
let cart: Cart = [];

function answer(command = "", first = "", second = ""): string {
  if (command === "add") {
    cart = addToCart(cart, first, Number(second || 1));
    return "added";
  }
  if (command === "cart") {
    return renderCartPage(cart);
  }
  if (command === "sign-in") {
    return visit(first, second);
  }
  if (!visitor) {
    return "sign in first";
  }
  if (command === "order") {
    return showResponse(placeOrder(visitor, cart), visitor);
  }
  if (command === "show") {
    return showResponse(getOrder(visitor, Number(first)), visitor);
  }
  if (command === "refund") {
    return showResponse(refundOrder(visitor, Number(first)), visitor);
  }
  return `unknown command: ${command}`;
}

function visit(email: string, password: string): string {
  const account = accounts.find((known) => known.email === email);
  const result = account ? signIn(account, password) : "wrong-password";
  if (result === "signed-in") {
    visitor = account;
  }
  return result;
}

function showResponse(response: Response, viewer: Account): string {
  return "body" in response
    ? renderOrderPage(response.body, viewer)
    : `refused: ${response.status}`;
}

for await (const line of createInterface({ input: process.stdin })) {
  try {
    console.log(answer(...line.trim().split(/\s+/)));
  } catch (error) {
    console.log(error instanceof Error ? error.message : error);
  }
}
EOF

cat > tests/shop.test.ts <<'EOF'
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

function runShop(...commands: string[]): string {
  const input = `${commands.join("\n")}\n`;
  return spawnSync("node", ["src/shop.ts"], { input, encoding: "utf8" }).stdout;
}

test("takes an order from a customer who signs in", () => {
  const output = runShop("add pen 2", "sign-in ana@example.com ana-demo", "order");
  assert.match(output, /Order 1/);
  assert.match(output, /Total: \$7\.95/);
});

test("asks a visitor to sign in before ordering", () => {
  assert.match(runShop("add pen 2", "order"), /sign in first/);
});
EOF

cat > tests/cart.test.ts <<'EOF'
import assert from "node:assert/strict";
import { test } from "node:test";
import { addToCart, cartTotal, removeFromCart } from "../src/cart.ts";

test("adds a product to an empty cart", () => {
  assert.deepEqual(addToCart([], "mug"), [{ productId: "mug", quantity: 1 }]);
});

test("adds to the quantity of a product already in the cart", () => {
  const cart = addToCart([], "pen", 2);
  assert.deepEqual(addToCart(cart, "pen", 3), [{ productId: "pen", quantity: 5 }]);
});

test("refuses a product the shop doesn't sell", () => {
  assert.throws(() => addToCart([], "spaceship"), /unknown product: spaceship/);
});

test("refuses a quantity of zero", () => {
  assert.throws(() => addToCart([], "mug", 0), /above zero/);
});

test("removes a product", () => {
  const cart = addToCart(addToCart([], "mug"), "pen");
  assert.deepEqual(removeFromCart(cart, "mug"), [{ productId: "pen", quantity: 1 }]);
});

test("adds up every line", () => {
  const cart = addToCart(addToCart([], "mug", 2), "pen", 3);
  assert.equal(cartTotal(cart), 2850);
});
EOF

cat > tests/shipping.test.ts <<'EOF'
import assert from "node:assert/strict";
import { test } from "node:test";
import { shippingCost } from "../src/shipping.ts";

test("charges shipping on a small order", () => {
  assert.equal(shippingCost(4999), 495);
});

test("ships larger orders free", () => {
  assert.equal(shippingCost(5000), 0);
});
EOF

cat > tests/sign-in.test.ts <<'EOF'
import assert from "node:assert/strict";
import { test } from "node:test";
import { createAccount } from "../src/auth/accounts.ts";
import { MAX_FAILED_SIGN_INS, signIn } from "../src/auth/sign-in.ts";

test("signs in with the right password", () => {
  const account = createAccount("ana@example.com", "customer", "correct horse");
  assert.equal(signIn(account, "correct horse"), "signed-in");
});

test("refuses a wrong password and counts it", () => {
  const account = createAccount("ana@example.com", "customer", "correct horse");
  assert.equal(signIn(account, "wrong"), "wrong-password");
  assert.equal(account.failedSignIns, 1);
});

test("locks the account at the limit, even for the right password", () => {
  const account = createAccount("ana@example.com", "customer", "correct horse");
  account.failedSignIns = MAX_FAILED_SIGN_INS;
  assert.equal(signIn(account, "correct horse"), "locked");
});

test("starts counting again after a successful sign-in", () => {
  const account = createAccount("ana@example.com", "customer", "correct horse");
  account.failedSignIns = MAX_FAILED_SIGN_INS - 1;
  signIn(account, "correct horse");
  assert.equal(account.failedSignIns, 0);
});
EOF

cat > tests/orders.test.ts <<'EOF'
import assert from "node:assert/strict";
import { test } from "node:test";
import { getOrder, placeOrder, refundOrder } from "../src/api/orders.ts";
import { createAccount } from "../src/auth/accounts.ts";
import { orderConfirmation } from "../src/emails/order-confirmation.ts";

const customer = createAccount("ana@example.com", "customer", "correct horse");
const stranger = createAccount("ben@example.com", "customer", "battery staple");
const manager = createAccount("mia@example.com", "manager", "paper clip");

function placedOrder() {
  const response = placeOrder(customer, [{ productId: "mug", quantity: 2 }]);
  assert.ok("body" in response);
  return response.body;
}

test("charges for the items and shipping", () => {
  assert.equal(placedOrder().total, 2895);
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

test("lets a manager refund an order once", () => {
  const { id } = placedOrder();
  assert.equal(refundOrder(manager, id).status, 200);
  assert.equal(refundOrder(manager, id).status, 409);
});

test("doesn't let customers refund their own order", () => {
  assert.equal(refundOrder(customer, placedOrder().id).status, 403);
});

test("confirms an order by email", () => {
  const email = orderConfirmation(placedOrder());
  assert.equal(email.to, "ana@example.com");
  assert.match(email.text, /- 2 x mug\nTotal: \$28\.95/);
});
EOF

cat > tests/pages.test.ts <<'EOF'
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Order } from "../src/api/orders.ts";
import { createAccount } from "../src/auth/accounts.ts";
import { renderCartPage } from "../src/pages/cart-page.ts";
import { renderOrderPage } from "../src/pages/order-page.ts";

const order: Order = {
  id: 7,
  email: "ana@example.com",
  items: [{ productId: "mug", quantity: 1 }],
  total: 1695,
  status: "paid",
};

test("shows each cart line and the total", () => {
  const page = renderCartPage([{ productId: "notebook", quantity: 2 }]);
  assert.match(page, /2 x notebook: \$9\.00/);
  assert.match(page, /Total: \$9\.00/);
});

test("says when the cart is empty", () => {
  assert.match(renderCartPage([]), /Your cart is empty/);
});

test("shows managers the refund button", () => {
  const manager = createAccount("mia@example.com", "manager", "paper clip");
  assert.match(renderOrderPage(order, manager), /<button name="refund">/);
});

test("doesn't show customers the refund button", () => {
  const customer = createAccount("ana@example.com", "customer", "correct horse");
  assert.doesNotMatch(renderOrderPage(order, customer), /refund/i);
});
EOF

commit_new_repo "Add the shop"
