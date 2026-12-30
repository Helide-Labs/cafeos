import assert from "node:assert/strict";
import { test } from "node:test";
import type {
  Order,
  OrderLine,
  Product,
  StockItem,
  WasteRecord,
} from "@/lib/types";
import { computeMetrics } from "./metrics";
import type { InsightsInput } from "./types";

const NOW = new Date("2026-12-29T06:00:00.000Z");
const CURRENT = "2026-12-24T06:00:00.000Z";
const PREVIOUS = "2026-12-17T06:00:00.000Z";

const line = (
  productId: string | null,
  price: number,
  quantity: number,
): OrderLine => ({
  productId,
  name: `Line ${productId}`,
  price,
  quantity,
  modifiers: [],
});

const order = (
  placedAtIso: string,
  subtotal: number,
  extra: Partial<Order> = {},
): Order => ({
  id: "o1",
  number: "1",
  customer: "Walk-in",
  type: "Dine in",
  status: "Completed",
  total: subtotal,
  subtotal,
  tax: 0,
  serviceCharge: 0,
  discount: 0,
  tip: 0,
  paymentMethod: "Cash",
  items: 0,
  lines: [],
  placedAt: "",
  placedAtIso,
  ...extra,
});

const product = (id: string, price: number, cost: number): Product => ({
  id,
  name: `Product ${id}`,
  category: "Coffee",
  price,
  cost,
  emoji: "C",
  available: true,
});

const stock = (id: string, value: number): StockItem => ({
  id,
  name: `Stock ${id}`,
  category: "Coffee",
  quantity: 10,
  unit: "kg",
  minimum: 1,
  value,
  supplier: "",
  trend: 0,
});

const waste = (
  stockId: string,
  quantity: number,
  createdAt = CURRENT,
): WasteRecord => ({
  id: "w1",
  stockId,
  stockName: `Recorded ${stockId}`,
  quantity,
  reason: "Spoiled",
  createdAt,
});

const run = (data: Partial<InsightsInput>) =>
  computeMetrics({
    orders: [],
    products: [],
    stock: [],
    waste: [],
    recipes: [],
    currency: "LKR",
    timezone: "Asia/Colombo",
    now: NOW,
    ...data,
  });

const noteCounts = (result: ReturnType<typeof run>) =>
  Object.fromEntries(
    result.coverageNotes.map((note) => [note.code, note.count]),
  );

test("current 112,000 and previous 100,000: 12% increase", () => {
  const { sales } = run({
    orders: [order(CURRENT, 112_000), order(PREVIOUS, 100_000)],
  });
  assert.deepEqual(sales, {
    current: { total: 112_000, orderCount: 1 },
    previous: { total: 100_000, orderCount: 1 },
    changePercent: 12,
  });
});

test("previous sales zero: percentage is null", () => {
  const { sales } = run({ orders: [order(CURRENT, 500)] });
  assert.equal(sales.current.total, 500);
  assert.equal(sales.changePercent, null);
});

test("refunded or open order: excluded from sales and product mix", () => {
  const lines = [line("p1", 500, 1)];
  const orders = (["Refunded", "Received", "Preparing", "Ready"] as const).map(
    (status) => order(CURRENT, 500, { status, lines }),
  );
  const result = run({ orders });
  assert.equal(result.sales.current.orderCount, 0);
  assert.deepEqual(result.products, []);
});

test("order at window start or end: start included, end excluded", () => {
  const { sales } = run({
    orders: [
      order("2026-12-21T18:30:00.000Z", 10), 
      order("2026-12-28T18:30:00.000Z", 20), 
      order("2026-12-14T18:30:00.000Z", 40), 
    ],
  });
  assert.equal(sales.current.total, 10);
  assert.equal(sales.previous.total, 40);
});

test("product line without ID: excluded from rankings and noted", () => {
  const result = run({
    orders: [order(CURRENT, 300, { lines: [line("p1", 100, 1), line(null, 100, 2)] })],
  });
  assert.deepEqual(result.products.map((item) => item.productId), ["p1"]);
  assert.equal(noteCounts(result)["unmapped-line"], 1);
});

test("missing cost or incomplete recipe: margin unavailable", () => {
  const ids = ["deleted", "no-cost", "no-ingredient-cost", "no-recipe"];
  const result = run({
    orders: [order(CURRENT, 400, { lines: ids.map((id) => line(id, 100, 1)) })],
    products: [
      product("no-cost", 100, 0),
      product("no-ingredient-cost", 100, 50),
      product("no-recipe", 100, 50),
    ],
    stock: [stock("s1", 4), stock("s0", 0)],
    recipes: [
      { productId: "no-cost", lines: [{ stockId: "s1", quantity: 1 }] },
      {
        productId: "no-ingredient-cost",
        lines: [{ stockId: "s0", quantity: 1 }],
      },
    ],
  });
  assert.deepEqual(
    result.products.map((p) => [p.productId, p.unitMargin, p.marginPercent]),
    ids.map((id) => [id, null, null]),
  );
  assert.equal(noteCounts(result)["unknown-margin"], 4);
});

test("waste for missing stock: quantity kept, cost unavailable", () => {
  const result = run({
    stock: [stock("milk", 300), stock("free", 0)],
    waste: [
      waste("milk", 1),
      waste("free", 2),
      waste("gone", 3),
      waste("gone", 1, PREVIOUS),
    ],
  });
  const { current, previous } = result.waste;
  assert.deepEqual(
    current.items.map((item) => [
      item.stockId,
      item.quantity,
      item.currentUnit,
      item.estimatedCost,
    ]),
    [
      ["free", 2, "kg", null],
      ["gone", 3, null, null],
      ["milk", 1, "kg", 300],
    ],
  );
  assert.equal(current.estimatedCost, 300);
  assert.equal(previous.estimatedCost, null);
  assert.equal(noteCounts(result)["missing-waste-stock"], 2);
  assert.equal(noteCounts(result)["missing-waste-cost"], 1);
});

test("different stock units: quantities remain separate", () => {
  const result = run({
    stock: [stock("beans", 4000), { ...stock("milk", 300), unit: "L" }],
    waste: [
      waste("milk", 2),
      waste("beans", 0.5),
      waste("milk", 1),
      waste("milk", 4, PREVIOUS),
      waste("milk", 9, "2026-12-28T18:30:00.000Z"), 
    ],
  });
  assert.deepEqual(result.waste.current, {
    items: [
      {
        stockId: "beans",
        name: "Stock beans",
        quantity: 0.5,
        currentUnit: "kg",
        estimatedCost: 2000,
      },
      {
        stockId: "milk",
        name: "Stock milk",
        quantity: 3,
        currentUnit: "L",
        estimatedCost: 900,
      },
    ],
    estimatedCost: 2900,
  });
  assert.equal(result.waste.previous.estimatedCost, 1200);
});

test("empty arrays: zero totals, null percentage, coverage notes", () => {
  const result = run({});
  assert.equal(result.sales.current.total, 0);
  assert.equal(result.sales.changePercent, null);
  assert.deepEqual(result.products, []);
  assert.deepEqual(noteCounts(result), {
    "no-current-sales": 0,
    "no-previous-sales": 0,
  });
});

test("non-finite cost: metric unavailable and noted", () => {
  const result = run({
    orders: [order(CURRENT, 100, { lines: [line("p1", 100, 1)] })],
    products: [product("p1", 100, NaN)],
    stock: [stock("s1", Infinity)],
    waste: [waste("s1", 1)],
  });
  assert.equal(result.products[0].unitMargin, null);
  assert.equal(result.waste.current.estimatedCost, null);
  assert.equal(noteCounts(result)["unknown-margin"], 1);
  assert.equal(noteCounts(result)["missing-waste-cost"], 1);
});

test("inputs unchanged and repeated calls give identical results", () => {
  const data = {
    orders: [order(CURRENT, 200, { lines: [line("p2", 100, 1), line("p1", 100, 1)] })],
    products: [product("p2", 100, 50), product("p1", 100, 50)],
    stock: [stock("s2", 4), stock("s1", 4)],
    waste: [waste("s2", 1), waste("s1", 1)],
    recipes: [{ productId: "p1", lines: [{ stockId: "s2", quantity: 1 }, { stockId: "s1", quantity: 1 }] }],
  };
  const copy = structuredClone(data);
  assert.deepEqual(run(data), run(data));
  assert.deepEqual(data, copy);
});

test("invalid values and lines without ID: skipped and noted", () => {
  const result = run({
    orders: [
      order("not a date", 100),
      order("2026-12-24T06:00:00", 100), // no timezone
      order(CURRENT, 100, { discount: -5, lines: [line("p1", 100, 2)] }),
      order(CURRENT, NaN),
      order(CURRENT, 300, {
        lines: [line(null, 100, 1), line("p1", -1, 1), line("p1", 100, 0)],
      }),
    ],
  });
  assert.deepEqual(result.sales.current, { total: 300, orderCount: 1 });
  assert.equal(result.products[0].quantity, 2);
  assert.deepEqual(noteCounts(result), {
    "invalid-order-date": 2,
    "invalid-order-amount": 2,
    "invalid-order-line": 2,
    "unmapped-line": 1,
    "unknown-margin": 1,
    "no-previous-sales": 0,
  });
});

test("groups products and estimates margin from a complete setup", () => {
  const result = run({
    orders: [
      order(CURRENT, 1500, { lines: [line("p1", 500, 2), line("p1", 500, 1)] }),
      order(PREVIOUS, 500, { lines: [line("p1", 500, 1)] }),
    ],
    products: [product("p1", 500, 200)],
    stock: [stock("s1", 4)],
    recipes: [{ productId: "p1", lines: [{ stockId: "s1", quantity: 2 }] }],
  });
  assert.deepEqual(result.products, [
    {
      productId: "p1",
      name: "Product p1",
      quantity: 3,
      revenue: 1500,
      unitMargin: 300,
      marginPercent: 60,
    },
  ]);
});

test("uses subtotal minus discount and ignores tax, service charge and tip", () => {
  const { sales } = run({
    orders: [
      order(CURRENT, 1000, {
        discount: 100,
        tax: 25,
        serviceCharge: 50,
        tip: 200,
      }),
      order(CURRENT, 100, { discount: 500 }),
    ],
  });
  assert.deepEqual(sales.current, { total: 900, orderCount: 2 });
});

test("lists stock below its minimum", () => {
  const result = run({
    stock: [
      { ...stock("s3", 1), quantity: 0, minimum: 5 },
      { ...stock("s1", 1), quantity: 4, minimum: 5 },
      { ...stock("s2", 1), quantity: 5, minimum: 5 },
      { ...stock("s4", 1), quantity: NaN, minimum: 5 },
    ],
  });
  assert.deepEqual(
    result.lowStock.map((item) => item.stockId),
    ["s1", "s3"],
  );
  assert.equal(noteCounts(result)["invalid-stock-item"], 1);
});

test("skips broken waste records", () => {
  const result = run({
    waste: [waste("s1", 1, "bad"), waste("s1", 0), waste("s1", Infinity)],
  });
  assert.deepEqual(result.waste.current, {
    items: [],
    estimatedCost: 0,
  });
  assert.equal(noteCounts(result)["invalid-waste-date"], 1);
  assert.equal(noteCounts(result)["invalid-waste-quantity"], 2);
});

test("includes waste at the window start and excludes it at the end", () => {
  const { current } = run({
    waste: [
      waste("s1", 1, "2026-12-21T18:30:00.000Z"), 
      waste("s1", 5, "2026-12-28T18:30:00.000Z"), 
    ],
  }).waste;
  assert.equal(current.items[0].quantity, 1);
});
