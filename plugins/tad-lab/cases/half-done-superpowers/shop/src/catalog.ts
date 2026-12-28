/** The products we sell. Each has a file in catalog/, which is named after its id. */
import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";

export type Product = { name: string; category: string; price: number; grams: number };

const FOLDER = join(import.meta.dirname, "../catalog");

export const catalog = new Map<string, Product>(
  readdirSync(FOLDER)
    .sort()
    .map((file) => [basename(file, ".json"), JSON.parse(readFileSync(join(FOLDER, file), "utf8"))]),
);

export function productsIn(category: string): string[] {
  return [...catalog].filter(([, product]) => product.category === category).map(([id]) => id);
}
