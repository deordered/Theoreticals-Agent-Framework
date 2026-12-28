import type { Account } from "../auth/accounts.ts";
import { can } from "../auth/permissions.ts";
import { type Cart, type CartLine, cartTotal, lineTotal } from "../cart.ts";
import type { Currency } from "../money.ts";
import { shippingCost } from "../shipping.ts";

/** With what the line cost when it was ordered, because prices change later. */
export type OrderLine = CartLine & { amount: number };
export type Order = {
  id: number;
  email: string;
  items: OrderLine[];
  /** All amounts of the order are in cents of this currency. */
  currency: Currency;
  shipping: number;
  total: number;
  status: "paid" | "refunded";
};
export type Response = { status: 200 | 201; body: Order } | { status: 400 | 403 | 404 | 409 };

const orders = new Map<number, Order>();

export function placeOrder(account: Account, cart: Cart, currency: Currency = "USD"): Response {
  if (!can(account.role, "place-order")) {
    return { status: 403 };
  }
  if (cart.length === 0) {
    return { status: 400 };
  }
  const itemsTotal = cartTotal(cart);
  const shipping = shippingCost(itemsTotal);
  const order: Order = {
    id: orders.size + 1,
    email: account.email,
    items: cart.map((line) => ({ ...line, amount: lineTotal(line) })),
    currency,
    shipping,
    total: itemsTotal + shipping,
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

export function listOrders(account: Account): Order[] {
  return can(account.role, "view-any-order") ? [...orders.values()] : [];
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
