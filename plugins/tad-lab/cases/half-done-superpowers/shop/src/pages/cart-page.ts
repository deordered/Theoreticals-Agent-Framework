import { type Cart, cartTotal, lineTotal } from "../cart.ts";
import { type Currency, formatMoney } from "../money.ts";

export function renderCartPage(cart: Cart, currency: Currency): string {
  if (cart.length === 0) {
    return "<h1>Your cart</h1>\n<p>Your cart is empty.</p>";
  }
  const items = cart.map(
    (line) =>
      `<li>${line.quantity} x ${line.productId}: ${formatMoney(lineTotal(line), currency)}</li>`,
  );
  return [
    "<h1>Your cart</h1>",
    `<ul>${items.join("")}</ul>`,
    `<p>Total: ${formatMoney(cartTotal(cart), currency)}</p>`,
  ].join("\n");
}
