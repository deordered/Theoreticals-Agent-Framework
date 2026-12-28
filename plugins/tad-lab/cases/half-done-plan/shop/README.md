# ts-shop

The back end of a small web shop, in TypeScript with no dependencies.

Shoppers fill a cart, sign in and place an order. Staff and managers look after the orders,
print what goes into the parcel, and read the reports.

| Folder | What it holds |
|---|---|
| `src/` | The program, prices, the cart and shipping |
| `src/auth/` | Accounts, sign-in and permissions |
| `src/api/` | Placing, reading and refunding orders |
| `src/pages/` | Everything we show in the browser, as HTML |
| `src/emails/` | Everything we send to customers |
| `src/documents/` | Everything we print |
| `src/reports/`, `src/exports/` | For staff, the bookkeeper and the carrier |
| `catalog/` | One file per product, with its price in cents |
| `config/` | Countries we ship to, and euro prices |
| `docs/` | How we work, what we decided, and plans |

Amounts are whole cents everywhere.

## Running it

Needs Node 24 or later. There is nothing to install.

    npm start

It reads one command per line, and everything it stores is gone when it stops:

| Command | What it does |
|---|---|
| `browse kitchen` | Lists the products of a category |
| `add mug 2`, `remove mug` | Changes the cart |
| `cart` | Shows the cart page |
| `delivery DE` | Says how long a parcel takes |
| `sign-in ana@example.com ana-demo` | Signs in |
| `order` | Orders what is in the cart |
| `show 1` | Shows the page of order 1 |
| `refund 1` | Refunds order 1 |
| `document invoice 1` | Prints a document of order 1 |
| `email delivered 1` | Shows an email about order 1 |
| `page receipt-page 1` | Shows another page of order 1 |
| `report daily-sales` | Shows a report, for staff |
| `export carrier` | Writes a file for another program, for staff |

The demo accounts are Ana, a customer, Sol, who is staff, and Mia, a manager. Sol and Mia
sign in the same way as Ana.

## Tests

    npm test
