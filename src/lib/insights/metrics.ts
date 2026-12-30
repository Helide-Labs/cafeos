import { stockInventoryValue } from "@/lib/money";
import type {
  Order,
  Product,
  Recipe,
  StockItem,
  WasteRecord,
} from "@/lib/types";
import { getPeriods } from "./periods";
import type {
  CoverageCode,
  CoverageNote,
  InsightsInput,
  InsightsMetrics,
  LowStockItem,
  Periods,
  ProductMetric,
  SalesMetrics,
  WasteItem,
  WastePeriod,
} from "./types";

const MESSAGES: Record<CoverageCode, string> = {
  "invalid-order-date": "Completed orders skipped because the date is invalid",
  "invalid-order-amount":
    "Orders left out of sales because subtotal or discount is invalid",
  "invalid-order-line":
    "Order lines skipped because price or quantity is invalid",
  "unmapped-line":
    "Order lines left out of product results because they have no product ID",
  "unknown-margin":
    "Products without a margin because cost or recipe setup is incomplete",
  "invalid-waste-date": "Waste records skipped because the date is invalid",
  "invalid-waste-quantity":
    "Waste records skipped because the quantity is invalid",
  "missing-waste-stock": "Waste records whose stock item no longer exists",
  "missing-waste-cost":
    "Waste records left out of cost totals because the unit cost is unknown",
  "invalid-stock-item":
    "Stock items skipped in the low-stock check because a number is invalid",
  "no-current-sales": "No completed sales in the current period",
  "no-previous-sales": "No completed sales in the previous period",
};

type AddNote = (code: CoverageCode, count?: number) => void;

function createNotes() {
  const counts = new Map<CoverageCode, number>();
  const add: AddNote = (code, count = 1) => {
    counts.set(code, (counts.get(code) ?? 0) + count);
  };
  const list = (): CoverageNote[] =>
    (Object.keys(MESSAGES) as CoverageCode[])
      .filter((code) => counts.has(code))
      .map((code) => ({
        code,
        message: MESSAGES[code],
        count: counts.get(code)!,
      }));
  return { add, list };
}

const isAmount = (value: number) => Number.isFinite(value) && value >= 0;
const isPositive = (value: number | undefined) =>
  value !== undefined && Number.isFinite(value) && value > 0;

function parseInstant(value: string) {
  return /^\d{4}-\d{2}-\d{2}T.+(Z|[+-]\d{2}:\d{2})$/.test(value)
    ? Date.parse(value)
    : NaN;
}

function periodOf(time: number, periods: Periods) {
  if (
    time >= Date.parse(periods.current.start) &&
    time < Date.parse(periods.current.end)
  )
    return "current";
  if (
    time >= Date.parse(periods.previous.start) &&
    time < Date.parse(periods.previous.end)
  )
    return "previous";
  return null;
}

function salesMetrics(
  orders: readonly Order[],
  periods: Periods,
  addNote: AddNote,
) {
  const totals = {
    current: { total: 0, orderCount: 0 },
    previous: { total: 0, orderCount: 0 },
  };
  const currentOrders: Order[] = [];

  for (const order of orders) {
    if (order.status !== "Completed") continue;
    const time = parseInstant(order.placedAtIso);
    if (Number.isNaN(time)) {
      addNote("invalid-order-date");
      continue;
    }
    const period = periodOf(time, periods);
    if (!period) continue;
    if (period === "current") currentOrders.push(order);

    if (!isAmount(order.subtotal) || !isAmount(order.discount)) {
      addNote("invalid-order-amount");
      continue;
    }
    totals[period].total += Math.max(0, order.subtotal - order.discount);
    totals[period].orderCount += 1;
  }

  const current = {
    ...totals.current,
    total: Math.round(totals.current.total),
  };
  const previous = {
    ...totals.previous,
    total: Math.round(totals.previous.total),
  };
  if (current.orderCount === 0) addNote("no-current-sales", 0);
  if (previous.orderCount === 0) addNote("no-previous-sales", 0);

  const changePercent =
    previous.total > 0
      ? ((current.total - previous.total) * 100) / previous.total
      : null;
  const sales: SalesMetrics = { current, previous, changePercent };
  return { sales, currentOrders };
}

function hasCompleteRecipe(
  recipe: Recipe | undefined,
  stockById: Map<string, StockItem>,
) {
  if (!recipe || recipe.lines.length === 0) return false;
  return recipe.lines.every(
    (line) =>
      isPositive(line.quantity) &&
      isPositive(stockById.get(line.stockId)?.value),
  );
}

function productMetrics(
  orders: Order[],
  input: InsightsInput,
  addNote: AddNote,
): ProductMetric[] {
  const sold = new Map<
    string,
    { name: string; quantity: number; revenue: number }
  >();

  for (const line of orders.flatMap((order) => order.lines)) {
    const revenue = line.price * line.quantity;
    if (
      !isAmount(line.price) ||
      !isPositive(line.quantity) ||
      !Number.isFinite(revenue)
    ) {
      addNote("invalid-order-line");
      continue;
    }
    if (!line.productId) {
      addNote("unmapped-line");
      continue;
    }
    const entry = sold.get(line.productId) ?? {
      name: line.name,
      quantity: 0,
      revenue: 0,
    };
    entry.quantity += line.quantity;
    entry.revenue += revenue;
    sold.set(line.productId, entry);
  }

  const productById = new Map<string, Product>(
    input.products.map((product) => [product.id, product]),
  );
  const stockById = new Map(input.stock.map((item) => [item.id, item]));
  const recipeById = new Map(
    input.recipes.map((recipe) => [recipe.productId, recipe]),
  );

  return [...sold.keys()].sort().map((productId) => {
    const { name, quantity, revenue } = sold.get(productId)!;
    const product = productById.get(productId);
    const known =
      product !== undefined &&
      isPositive(product.price) &&
      isPositive(product.cost) &&
      hasCompleteRecipe(recipeById.get(productId), stockById);
    const unitMargin = known ? product.price - product.cost : null;
    if (unitMargin === null) addNote("unknown-margin");

    return {
      productId,
      name: product?.name ?? name,
      quantity,
      revenue: Math.round(revenue),
      unitMargin,
      marginPercent: known
        ? ((product.price - product.cost) * 100) / product.price
        : null,
    };
  });
}

function lowStockItems(
  stock: readonly StockItem[],
  addNote: AddNote,
): LowStockItem[] {
  const low: LowStockItem[] = [];
  for (const { id, name, quantity, unit, minimum } of stock) {
    if (!Number.isFinite(quantity) || !Number.isFinite(minimum)) {
      addNote("invalid-stock-item");
    } else if (quantity < minimum) {
      low.push({ stockId: id, name, quantity, unit, minimum });
    }
  }
  return low.sort((a, b) => (a.stockId < b.stockId ? -1 : 1));
}

function wasteMetrics(
  records: readonly WasteRecord[],
  stock: readonly StockItem[],
  periods: Periods,
  addNote: AddNote,
) {
  const totals = {
    current: new Map<
      string,
      { name: string; quantity: number; records: number }
    >(),
    previous: new Map<
      string,
      { name: string; quantity: number; records: number }
    >(),
  };

  for (const record of records) {
    const time = parseInstant(record.createdAt);
    if (Number.isNaN(time)) {
      addNote("invalid-waste-date");
      continue;
    }
    const period = periodOf(time, periods);
    if (!period) continue;
    if (!isPositive(record.quantity)) {
      addNote("invalid-waste-quantity");
      continue;
    }
    const entry = totals[period].get(record.stockId) ?? {
      name: record.stockName,
      quantity: 0,
      records: 0,
    };
    entry.quantity += record.quantity;
    entry.records += 1;
    totals[period].set(record.stockId, entry);
  }

  const stockById = new Map(stock.map((item) => [item.id, item]));

  const summarise = (byStock: typeof totals.current): WastePeriod => {
    const items: WasteItem[] = [...byStock.keys()].sort().map((stockId) => {
      const { name, quantity, records } = byStock.get(stockId)!;
      const item = stockById.get(stockId);
      if (!item) {
        addNote("missing-waste-stock", records);
        return {
          stockId,
          name,
          quantity,
          currentUnit: null,
          estimatedCost: null,
        };
      }
      const costKnown = isPositive(item.value);
      if (!costKnown) addNote("missing-waste-cost", records);
      return {
        stockId,
        name: item.name,
        quantity,
        currentUnit: item.unit,
        estimatedCost: costKnown
          ? stockInventoryValue({ quantity, value: item.value })
          : null,
      };
    });

    const costs = items.flatMap((item) =>
      item.estimatedCost === null ? [] : [item.estimatedCost],
    );
    const noCostKnown = items.length > 0 && costs.length === 0;
    return {
      items,
      estimatedCost: noCostKnown
        ? null
        : costs.reduce((sum, cost) => sum + cost, 0),
    };
  };

  return {
    current: summarise(totals.current),
    previous: summarise(totals.previous),
  };
}

export function computeMetrics(input: InsightsInput): InsightsMetrics {
  const periods = getPeriods(input.now, input.timezone);
  const notes = createNotes();
  const { sales, currentOrders } = salesMetrics(
    input.orders,
    periods,
    notes.add,
  );
  const products = productMetrics(currentOrders, input, notes.add);
  const lowStock = lowStockItems(input.stock, notes.add);
  const waste = wasteMetrics(input.waste, input.stock, periods, notes.add);

  return {
    periods,
    sales,
    products,
    lowStock,
    waste,
    coverageNotes: notes.list(),
  };
}
