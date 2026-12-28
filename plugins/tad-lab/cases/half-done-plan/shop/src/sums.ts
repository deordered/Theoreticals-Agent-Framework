import type { Order } from "./api/orders.ts";
import { type Currency, formatMoney } from "./money.ts";

/** Adds up the orders of each currency apart, as in "€40.95 + $6.45". */
export function sumOf(orders: Order[], field: "total" | "shipping"): string {
  const sums = new Map<Currency, number>();
  for (const order of orders) {
    sums.set(order.currency, (sums.get(order.currency) ?? 0) + order[field]);
  }
  return (
    [...sums].map(([currency, cents]) => formatMoney(cents, currency)).join(" + ") || "nothing"
  );
}
