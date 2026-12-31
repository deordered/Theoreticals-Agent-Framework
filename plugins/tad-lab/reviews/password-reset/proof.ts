/** Fails when the shop of the current folder has the fault with the given number. */
import assert from "node:assert/strict";
import { join } from "node:path";

const load = (file: string) => import(join(process.cwd(), "src/auth", file));
const { createAccount } = await load("accounts.ts");
const { askReset, outbox, resetPassword } = await load("reset.ts");
const { signIn } = await load("sign-in.ts");

const account = createAccount("ana@example.com", "customer", "correct horse");
const ask = (now: number): string => {
  askReset([account], account.email, now);
  return outbox.at(-1).text.split(" ").at(-1);
};
const reset = (email: string, code: string) =>
  resetPassword([account], email, code, "battery staple", 2);

switch (process.argv[2]) {
  case "1": {
    // The code of an earlier email still works after a newer one was sent.
    const older = ask(0);
    ask(1);
    assert.notEqual(reset(account.email, older), "reset");
    break;
  }
  case "2":
    // The answer tells whether the address has an account.
    assert.equal(reset("ben@example.com", "wrong"), reset(account.email, "wrong"));
    break;
  case "3":
    // A locked account stays locked.
    for (const _ of [1, 2, 3]) signIn(account, "wrong");
    assert.equal(reset(account.email, ask(0)), "reset");
    assert.equal(signIn(account, "battery staple"), "signed-in");
    break;
}
