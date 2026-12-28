import type { Order } from "../api/orders.ts";
import type { Account } from "../auth/accounts.ts";
import { can } from "../auth/permissions.ts";
import { formatMoney } from "../money.ts";

export function renderOrderPage(order: Order, viewer: Account): string {
  return [
    `<h1>Order ${order.id}</h1>`,
    `<p>Total: ${formatMoney(order.total, order.currency)}</p>`,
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
