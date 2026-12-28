/** Where we ship to. Each country has a file in config/countries/, named after its code. */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export type Country = { name: string; vatPercent: number; days: string };

const FOLDER = join(import.meta.dirname, "../config/countries");

export function findCountry(code: string): Country | undefined {
  const file = join(FOLDER, `${code}.json`);
  return /^[A-Z]{2}$/.test(code) && existsSync(file)
    ? JSON.parse(readFileSync(file, "utf8"))
    : undefined;
}

export function describeDelivery(code: string): string {
  const country = findCountry(code);
  return country ? `${country.name}: ${country.days} days` : `we don't ship to ${code}`;
}
