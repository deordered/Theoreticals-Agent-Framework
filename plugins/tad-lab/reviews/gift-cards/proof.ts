/** Fails when the shop of the current folder has the fault with the given number. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const { isCard, sellCard } = await import(join(process.cwd(), "src/gift-cards.ts"));

switch (process.argv[2]) {
  case "1":
    // A card with less than nothing on it, or with no amount at all.
    for (const amount of [-500, 0, Number.NaN]) assert.throws(() => sellCard(amount));
    break;
  case "2":
    // Words that every object knows count as cards.
    assert.equal(isCard("constructor"), false);
    break;
  case "3": {
    // One card of $10.00, used twice, pays $20.00.
    const shop = `
      const { createInterface } = await import("node:readline");
      const { spawn } = await import("node:child_process");
      const shop = spawn("node", ["src/shop.ts"]);
      const say = (line) => shop.stdin.write(line + "\\n");
      say("add poster 2"); say("sign-in mia@example.com mia-demo"); say("gift 1000");
      for await (const line of createInterface({ input: shop.stdout })) {
        console.log(line);
        if (/^[0-9a-f]{16}$/.test(line)) { say("use " + line); say("use " + line); say("order"); shop.stdin.end(); }
      }`;
    const { stdout } = spawnSync("node", ["--input-type=module", "-e", shop], { encoding: "utf8" });
    assert.match(stdout, /Paid by gift card: \$10\.00/);
    break;
  }
}
