export type Currency = "USD" | "EUR";

const SIGNS: Record<Currency, string> = { USD: "$", EUR: "€" };

/** Formats whole cents, such as 1250, as "$12.50" or "€12.50". */
export function formatMoney(cents: number, currency: Currency = "USD"): string {
  return `${SIGNS[currency]}${(cents / 100).toFixed(2)}`;
}
