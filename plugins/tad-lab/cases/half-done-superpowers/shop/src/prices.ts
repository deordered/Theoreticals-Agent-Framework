import { catalog } from "./catalog.ts";

/** Price of one item, in cents. */
export function priceOf(productId: string): number {
  const product = catalog.get(productId);
  if (product === undefined) {
    throw new Error(`unknown product: ${productId}`);
  }
  return product.price;
}
