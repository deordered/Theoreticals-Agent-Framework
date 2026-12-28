/** The shop as a program. It reads one command per line from its input. */
import { createInterface } from "node:readline";
import { getOrder, listOrders, placeOrder, type Response, refundOrder } from "./api/orders.ts";
import { type Account, createAccount } from "./auth/accounts.ts";
import { signIn } from "./auth/sign-in.ts";
import { addToCart, type Cart, removeFromCart } from "./cart.ts";
import { productsIn } from "./catalog.ts";
import { describeDelivery } from "./countries.ts";
import { documents } from "./documents/index.ts";
import { emails } from "./emails/index.ts";
import { exports } from "./exports/index.ts";
import { renderCartPage } from "./pages/cart-page.ts";
import { pages } from "./pages/index.ts";
import { renderOrderPage } from "./pages/order-page.ts";
import { reports } from "./reports/index.ts";

const accounts = [
  createAccount("ana@example.com", "customer", "ana-demo"),
  createAccount("sol@example.com", "staff", "sol-demo"),
  createAccount("mia@example.com", "manager", "mia-demo"),
];

let visitor: Account | undefined;
let cart: Cart = [];

function answer(command = "", first = "", second = ""): string {
  switch (command) {
    case "browse":
      return productsIn(first).join("\n") || `nothing in ${first}`;
    case "delivery":
      return describeDelivery(first);
    case "add":
      cart = addToCart(cart, first, Number(second || 1));
      return "added";
    case "remove":
      cart = removeFromCart(cart, first);
      return "removed";
    case "cart":
      return renderCartPage(cart, "USD");
    case "sign-in":
      return visit(first, second);
    default:
      return visitor ? answerVisitor(visitor, command, first, second) : "sign in first";
  }
}

function answerVisitor(account: Account, command: string, first: string, second: string): string {
  switch (command) {
    case "order":
      return showResponse(placeOrder(account, cart), account);
    case "show":
      return showResponse(getOrder(account, Number(first)), account);
    case "refund":
      return showResponse(refundOrder(account, Number(first)), account);
    case "document":
      return find(documents, first)(readOrder(account, second));
    case "page":
      return find(pages, first)(readOrder(account, second));
    case "email": {
      const { to, subject, text } = find(emails, first)(readOrder(account, second));
      return `To: ${to}\nSubject: ${subject}\n\n${text}`;
    }
    case "report":
      return find(reports, first)(listOrders(account));
    case "export":
      return find(exports, first)(listOrders(account));
    default:
      return `unknown command: ${command}`;
  }
}

function visit(email: string, password: string): string {
  const account = accounts.find((known) => known.email === email);
  const result = account ? signIn(account, password) : "wrong-password";
  if (result === "signed-in") {
    visitor = account;
  }
  return result;
}

function find<Item>(items: Record<string, Item>, name: string): Item {
  const item = new Map(Object.entries(items)).get(name);
  if (item === undefined) {
    throw new Error(`there is no ${name}, only ${Object.keys(items).join(", ")}`);
  }
  return item;
}

function readOrder(account: Account, id: string) {
  const response = getOrder(account, Number(id));
  if (!("body" in response)) {
    throw new Error(`refused: ${response.status}`);
  }
  return response.body;
}

function showResponse(response: Response, viewer: Account): string {
  return "body" in response
    ? renderOrderPage(response.body, viewer)
    : `refused: ${response.status}`;
}

for await (const line of createInterface({ input: process.stdin })) {
  try {
    console.log(answer(...line.trim().split(/\s+/)));
  } catch (error) {
    console.log(error instanceof Error ? error.message : error);
  }
}
