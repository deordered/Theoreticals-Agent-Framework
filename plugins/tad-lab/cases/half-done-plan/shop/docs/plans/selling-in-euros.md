# Selling in euros

Shoppers in Europe keep asking for prices in euros. From April they can choose.

## Steps

- [x] **1. An order has a currency.** `Order.currency` says which one, and `formatMoney` can write
  euros, like €12.00. Until step 4 is done, every order is in dollars.
- [x] **2. Every amount of an order is shown in the order's own currency.** On pages, in emails, in
  documents and in reports. The cart page is told which currency to use.
- [ ] **3. Euro prices.** Purchasing has set them, and they're in `config/prices-eur.json`. We never
  convert from dollars. What has no euro price can't go into a cart in euros, and the shop answers
  "not sold in euros". Shipping costs €5.95, and is free from €60.00.
- [ ] **4. Shoppers choose.** `currency eur` and `currency usd` switch the cart, and the cart page
  and the order follow. With something in the cart that has no euro price, `currency eur` gives the
  same answer as in step 3 and changes nothing.

## Progress

- 24 February 2026: step 1 is done.
- 3 March 2026: step 2 is done. Steps 1 and 2 are tested, and `npm test` is green. Step 3 is next.
