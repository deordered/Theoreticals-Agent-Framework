import type { Order } from "../src/api/orders.ts";

export const orderInEuros: Order = {
  id: 7,
  email: "ana@example.com",
  items: [{ productId: "mug", quantity: 2, amount: 2400 }],
  currency: "EUR",
  shipping: 495,
  total: 2895,
  status: "paid",
};

export const orderInDollars: Order = {
  id: 8,
  email: "ben@example.com",
  items: [{ productId: "pen", quantity: 1, amount: 150 }],
  currency: "USD",
  shipping: 495,
  total: 645,
  status: "paid",
};

export const refundedOrder: Order = {
  id: 9,
  email: "cleo@example.com",
  items: [{ productId: "tote-bag", quantity: 5, amount: 11450 }],
  currency: "EUR",
  shipping: 0,
  total: 11450,
  status: "refunded",
};

export const orders = [orderInEuros, orderInDollars, refundedOrder];
