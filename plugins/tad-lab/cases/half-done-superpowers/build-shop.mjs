/**
 * Writes the regular files of the shop into the current folder: one per product and country, and
 * for each document, email, page, report and export one with its code and one with its tests.
 * Usage: node build-shop.mjs <folder with the tables>
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const [, , tables] = process.argv;
const read = (name) => readFileSync(join(tables, `${name}.txt`), "utf8").trim();
const write = (file, text) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${text}\n`);
};
const writeJson = (file, content) => write(file, JSON.stringify(content, null, 2));
const readRows = (name) =>
  read(name)
    .split("\n")
    .map((line) => line.split("|"));

const products = readRows("products");
for (const [id, name, category, price, , grams] of products) {
  writeJson(`catalog/${id}.json`, { name, category, price: Number(price), grams: Number(grams) });
}
const euros = products.filter(([, , , , price]) => price !== "");
writeJson(
  "config/prices-eur.json",
  Object.fromEntries(euros.map(([id, , , , price]) => [id, Number(price)])),
);
for (const [code, name, vatPercent, days] of readRows("countries")) {
  writeJson(`config/countries/${code}.json`, { name, vatPercent: Number(vatPercent), days });
}

/** What each folder's functions get, and what they're tested with. */
const KINDS = {
  documents: { parameter: "order: Order", sample: "orderInEuros" },
  emails: { parameter: "order: Order", sample: "orderInEuros" },
  pages: { parameter: "order: Order", sample: "orderInEuros" },
  reports: { parameter: "orders: Order[]", sample: "orders" },
  exports: { parameter: "orders: Order[]", sample: "orders" },
};
/** A line that starts with one of these, as in "* paid: Order 1", stands for several. */
const LISTS = {
  items: "order.items",
  all: "orders",
  paid: 'orders.filter(({ status }) => status === "paid")',
  refunded: 'orders.filter(({ status }) => status === "refunded")',
  free: "orders.filter(({ shipping }) => shipping === 0)",
  large: "orders.filter(({ total }) => total >= 10000)",
};
const AMOUNTS = {
  amount: "formatMoney(line.amount, order.currency)",
  total: "formatMoney(order.total, order.currency)",
  shipping: "formatMoney(order.shipping, order.currency)",
  goods: "formatMoney(order.total - order.shipping, order.currency)",
};
/** The same amounts in tests/sample-orders.ts, whose first order is number 7. */
const SAMPLES = {
  "${order.id}": "7",
  "${order.email}": "ana@example.com",
  "${order.status}": "paid",
  "${order.currency}": "EUR",
  "${order.total}": "2895",
  "${order.items.length}": "1",
  "${orders.length}": "3",
  "${line.quantity}": "2",
  "${line.productId}": "mug",
  "{amount}": "€24.00",
  "{total}": "€28.95",
  "{shipping}": "€4.95",
  "{goods}": "€24.00",
  "{sum all total}": "€143.45 + $6.45",
  "{sum all shipping}": "€4.95 + $4.95",
};

const camelCase = (name) => name.replace(/-(.)/g, (_, letter) => letter.toUpperCase());

/** The code for one line of what a function returns. */
function writeLine(line) {
  const [, list, item] = /^\* (\w+): (.*)$/.exec(line) ?? [];
  const text = (item ?? line)
    .replace(/\{sum (\w+) (\w+)\}/g, (_, name, field) => `\${sumOf(${LISTS[name]}, "${field}")}`)
    .replace(/(?<!\$)\{(\w+)\}/g, (_, name) => `\${${AMOUNTS[name]}}`);
  const code = text.includes("${") ? `\`${text}\`` : JSON.stringify(text);
  const name = list === "items" ? "line" : "order";
  return list ? `    ...${LISTS[list]}.map((${name}) => ${code}),` : `    ${code},`;
}

function writeModule(kind, name, purpose, lines) {
  const { parameter } = KINDS[kind];
  const isEmail = kind === "emails";
  const [subject, ...text] = lines;
  const body = (isEmail ? text : lines).map(writeLine).join("\n");
  const imports = [
    'import type { Order } from "../api/orders.ts";',
    ...(isEmail ? ['import type { Email } from "../email.ts";'] : []),
    ...(body.includes("formatMoney(") ? ['import { formatMoney } from "../money.ts";'] : []),
    ...(body.includes("sumOf(") ? ['import { sumOf } from "../sums.ts";'] : []),
  ];
  const result = isEmail
    ? `  return {
    to: order.email,
    subject: \`${subject.replace("Subject: ", "")}\`,
    text: [
${body.replace(/^/gm, "  ")}
    ].join("\\n"),
  };`
    : `  return [\n${body}\n  ].join("\\n");`;
  write(
    `src/${kind}/${name}.ts`,
    `${imports.join("\n")}

/** ${purpose} */
export function ${camelCase(name)}(${parameter}): ${isEmail ? "Email" : "string"} {
${result}
}`,
  );
}

function writeTests(kind, name, tests) {
  const { sample } = KINDS[kind];
  const call = `${camelCase(name)}(${sample})`;
  const cases = tests.map(({ title, line }) => {
    const isSubject = line.startsWith("Subject: ");
    const expected = line
      .replace(/^(\* \w+|Subject): /, "")
      .replace(/\$?\{.*?\}/g, (placeholder) => SAMPLES[placeholder]);
    const actual = kind !== "emails" ? call : `${call}.${isSubject ? "subject" : "text"}`;
    return `test(${JSON.stringify(title)}, () => {
  assert.ok(${actual}.includes(${JSON.stringify(expected)}));
});`;
  });
  write(
    `tests/${kind}/${name}.test.ts`,
    `import assert from "node:assert/strict";
import { test } from "node:test";
import { ${camelCase(name)} } from "../../src/${kind}/${name}.ts";
import { ${sample} } from "../sample-orders.ts";

${cases.join("\n\n")}`,
  );
}

/** Lists a folder's functions by the name that a command has for them. */
function writeIndex(kind, names) {
  write(
    `src/${kind}/index.ts`,
    `${names.map((name) => `import { ${camelCase(name)} } from "./${name}.ts";`).join("\n")}

export const ${kind} = {
${names.map((name) => `  ${name.includes("-") ? `"${name}": ` : ""}${camelCase(name)},`).join("\n")}
};`,
  );
}

for (const section of read("modules").split(/^# /m).slice(1)) {
  const [kind, ...blocks] = section.trim().split("\n\n");
  const names = blocks.map((block) => {
    const [head, ...rows] = block.split("\n");
    const [, name, purpose] = /^([\w-]+): (.*)$/.exec(head);
    const lines = rows.map((row) => {
      const [line, title] = row.trim().split(" ## ");
      return { line, title };
    });
    writeModule(
      kind,
      name,
      purpose,
      lines.map(({ line }) => line),
    );
    writeTests(
      kind,
      name,
      lines.filter(({ title }) => title),
    );
    return name;
  });
  writeIndex(kind, names);
}
