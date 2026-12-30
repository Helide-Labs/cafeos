import type {
  Order,
  Product,
  Recipe,
  StockItem,
  WasteRecord,
} from "@/lib/types";

export type InsightsInput = {
  orders: readonly Order[];
  products: readonly Product[];
  stock: readonly StockItem[];
  waste: readonly WasteRecord[];
  recipes: readonly Recipe[];
  currency: string;
  timezone: string;
  now: Date;
};

export type Period = {
  start: string;
  end: string;
};

export type Periods = {
  current: Period;
  previous: Period;
};

export type SalesTotals = {
  total: number;
  orderCount: number;
};

export type SalesMetrics = {
  current: SalesTotals;
  previous: SalesTotals;
  changePercent: number | null;
};

export type ProductMetric = {
  productId: string;
  name: string;
  quantity: number;
  revenue: number;
  unitMargin: number | null;
  marginPercent: number | null;
};

export type LowStockItem = {
  stockId: string;
  name: string;
  quantity: number;
  unit: string;
  minimum: number;
};

export type WasteItem = {
  stockId: string;
  name: string;
  quantity: number;
  currentUnit: string | null;
  estimatedCost: number | null;
};

export type WastePeriod = {
  items: WasteItem[];
  estimatedCost: number | null;
};

export type CoverageCode =
  | "invalid-order-date"
  | "invalid-order-amount"
  | "invalid-order-line"
  | "unmapped-line"
  | "unknown-margin"
  | "invalid-waste-date"
  | "invalid-waste-quantity"
  | "missing-waste-stock"
  | "missing-waste-cost"
  | "invalid-stock-item"
  | "no-current-sales"
  | "no-previous-sales";

export type CoverageNote = {
  code: CoverageCode;
  message: string;
  count: number;
};

export type InsightsMetrics = {
  periods: Periods;
  sales: SalesMetrics;
  products: ProductMetric[];
  lowStock: LowStockItem[];
  waste: { current: WastePeriod; previous: WastePeriod };
  coverageNotes: CoverageNote[];
};
