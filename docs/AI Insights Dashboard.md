# AI Insights Dashboard

Developer guide for building the Caflix AI Insights Dashboard. This is a proposed feature specification. The dashboard and API described here do not exist yet.

## 1. Purpose

Help café owners and managers understand recent performance and decide what to do next. Show a short daily summary and evidence-backed cards for sales, menu performance, stock and waste. Every number must come from application data. An optional language model can improve the wording of summaries; calculations remain deterministic.

### First release

- Add an **AI Insights** workspace view for Owner and Manager roles.
- Compare the last 7 complete café-local days with the preceding 7 complete days.
- Produce a summary and up to 8 ranked insight cards with supporting metrics and links to existing modules.
- Cover sales changes, product performance, low stock and recorded waste.
- Work without an external AI provider. Show data gaps and empty states explicitly.
- Provide manual refresh. Calculate on request in the first release.

Forecasts, automatic purchasing, price changes, chat, notifications and cross-branch comparisons are later work. Recommendations never change business records automatically.

## 2. Project orientation

The app uses Next.js 16.3.5 App Router, React 19 and TypeScript. It is a modular monolith with a local file-backed development store and a Firestore backend. The product plan in `docs/product-plan.md` describes longer-term ambitions; use the current source as the authority for what exists today.

| Location | Why it matters |
| --- | --- |
| `src/lib/types.ts` | `AppState`, `Order`, `Product`, `StockItem`, `Recipe`, `WasteRecord` and settings types |
| `src/lib/money.ts` | Existing rounding and cost helpers |
| `src/lib/data/repo.ts` | Backend-independent repository facade |
| `src/lib/data/memory-repo.ts` | Local data implementation |
| `src/lib/firestore/repo.ts` | Firestore data implementation |
| `src/app/api/bootstrap/route.ts` | Example of an authenticated, role-filtered response |
| `src/components/modules/overview.tsx` | Existing cards, panels and navigation patterns |
| `src/components/ui/prototype-ui.tsx` | Shared UI components |
| `src/components/app/cafe-app.tsx` | Workspace navigation and module rendering |
| `src/lib/roles.ts` | Module access profiles |

Before changing Next.js code, read the relevant guides in `node_modules/next/dist/docs/`, particularly Route Handlers and Fetching Data. Follow the repository's `AGENTS.md` instructions.

## 3. User experience

Place **AI Insights** beside Reports in the workspace navigation. Use the existing panel, button and typography styles. On mobile, stack cards vertically. Keep the existing Overview unchanged in the first release.

The page contains a period label, last updated time, Refresh button, daily summary and insight cards. Each card shows a category, severity, concise finding, metric and comparison where applicable, explanation, suggested action and a link to the relevant existing module. Use text labels alongside colors. Make buttons keyboard accessible and announce refresh status to assistive technology.

Example card using illustrative data

> **Sales increased 12%**  
> Completed-order sales were LKR 112,000 versus LKR 100,000 in the previous 7 days.  
> Review the product mix in Reports to see what changed.

Show a loading state on first fetch, retain the previous result during refresh, and display a retry action if the request fails. For a new café, explain what data is needed. Show “No notable changes” when data exists but no rules trigger. Clearly label estimates and missing comparisons.

## 4. Data and metric definitions

Use the current café context and its configured `settings.timezone` and `settings.currency`. Existing repositories resolve the active tenant and branch; verify the actual scope in the implementation before introducing any new data access. The current README describes a default branch installation, so do not imply branch switching already exists.

| Source | Fields | Use |
| --- | --- | --- |
| Orders | `status`, `placedAtIso`, `subtotal`, `discount`, `lines` | Sales and product mix |
| Products | `id`, `name`, `price`, `cost` | Current menu context and estimated unit margin |
| Stock | `id`, `name`, `quantity`, `unit`, `minimum`, `value` | Current low-stock alerts and estimated waste value |
| Waste | `stockId`, `quantity`, `createdAt`, `reason` | Recorded waste by period |
| Recipes | `productId`, `lines` | Future ingredient demand estimates |

Use `placedAtIso` for order filtering and `createdAt` for waste. Treat invalid timestamps as missing and report skipped records. Store interval boundaries as ISO instants and display them in the café timezone. Build local calendar-day boundaries using timezone-aware utilities, including daylight-saving transitions. Exclude the current partial day from both windows. Use half-open intervals with inclusive start and exclusive end.

### Sales

For this feature, include only orders with status `Completed`. Define merchandise sales as `max(0, subtotal - discount)` per order. This excludes tax, service charge and tips. Do not label this metric as the existing Overview's net sales, which currently sums `order.total` for non-refunded orders. Document the distinction in the UI and tests. Exclude refunded and in-progress orders from both periods. Full refund amounts and timing are not represented in the current `Order` type, so this is a current-status comparison and can change after a later refund.

Compute percentage change as `(current - previous) / previous * 100`. If the previous value is zero, return no percentage and describe the new activity or absence of sales. Round for display only. Follow the project's existing monetary rounding conventions and format using the configured currency.

### Product mix and margin

Group completed order lines by non-null `productId` and sum positive quantities. Skip unmapped lines for product rankings and report coverage. Use line price times quantity for gross line revenue before order-level discounts. Modifier prices may already be reflected in line prices; check order creation behavior before interpreting them. Do not allocate order discounts without an explicit policy.

Current unit margin is `product.price - product.cost`; margin percentage is that difference divided by price when price is positive. This is an estimate based on current menu costs, not historical realized profit. Exclude unknown or incomplete costs from margin insights. A numeric zero alone may mean missing setup, so check recipe and cost completeness before reporting a margin. Show a setup hint where appropriate.

### Inventory and waste

Flag stock when `quantity < minimum`, matching the Overview. Include zero stock as higher priority when the minimum is positive. Do not forecast depletion from current stock alone.

Aggregate recorded waste by stock ID and unit. Never add quantities with different units. Estimated waste cost is recorded quantity multiplied by the current `StockItem.value`, which is unit cost in `money.ts`. Label this as an estimate because historical unit costs are not stored on `WasteRecord`. Skip missing stock items for cost totals while retaining their recorded quantity where the unit can be established. Avoid counting ledger waste and waste records twice.

## 5. Insight rules

Implement pure functions with an injected `now` so tests are repeatable. Keep thresholds in one configuration file. Suggested starting defaults below are product choices to tune with pilot feedback.

| Rule | Trigger | Suggested action |
| --- | --- | --- |
| Sales change | Both periods have completed orders and absolute change is at least 10% | Review Reports for changes in demand |
| New sales activity | Previous sales zero and current sales positive | Review recent orders |
| Low stock | Quantity below minimum | Open Inventory to review replenishment |
| Popular low-margin item | At least 5 units in the current period, in the top quarter by units, with a known margin below 30% | Review recipe cost and menu price |
| Waste increase | Estimated current waste cost exceeds previous by at least 20%, with positive previous cost and at least 3 current waste records | Review waste reasons in Inventory |

For a single product, avoid treating a trivial rank as meaningful. Require at least four products with sales for the top-quarter rule. Skip rules with insufficient data and expose the reason in coverage notes. For zero previous waste cost, show recorded waste as a factual note only if a separate rule is added.

Assign `high`, `medium` or `info` severity using documented thresholds. Initially use `high` for out-of-stock items with a positive minimum, `medium` for other low stock and waste increases, and `info` for remaining findings. Sort by severity, then absolute impact within the same category, then stable ID. Use category ordering as a tie-break across incompatible units. Limit to 8 cards and use stable IDs derived from rule and entity IDs to avoid duplicates.

## 6. Proposed implementation

Suggested files, to be created during implementation

```text
src/lib/insights/types.ts          Response and evidence types
src/lib/insights/periods.ts        Café-local comparison windows
src/lib/insights/metrics.ts        Aggregation and coverage
src/lib/insights/rules.ts          Pure rule evaluation and ranking
src/lib/insights/summary.ts        Deterministic summary and optional wording adapter
src/lib/insights/build.ts          Orchestrates the pipeline
src/app/api/insights/route.ts      GET handler
src/components/modules/insights.tsx
```

The server loads the current café data through the repository facade, computes metrics, evaluates rules and returns a compact response. Start with `getBootstrap()` if its data volume is manageable. For larger installations, add bounded date-range repository methods to both backends and keep current stock and product lookups separate. Avoid returning the entire business dataset to the new view.

Follow existing workspace patterns when adding the module ID to `types.ts`, role profiles to `roles.ts`, and navigation and rendering to `cafe-app.tsx`. Grant the view to Owner and Manager only. Apply the same role policy to the server response using the existing account context. Keep this independent of client-side navigation.

### API contract

Proposed `GET /api/insights` returns a fresh, non-shared response. No request parameters are needed for the first release. Use the existing authenticated route conventions and return a consistent error response on failure. Do not expose raw customer or employee records.

Illustrative response shape

```json
{
  "version": 1,
  "generatedAt": "2026-01-15T04:00:00.000Z",
  "timezone": "Asia/Colombo",
  "currency": "LKR",
  "periods": {
    "current": { "start": "2026-01-07T18:30:00.000Z", "end": "2026-01-14T18:30:00.000Z" },
    "previous": { "start": "2025-12-31T18:30:00.000Z", "end": "2026-01-07T18:30:00.000Z" }
  },
  "summary": "Merchandise sales increased 12% compared with the previous week.",
  "insights": [{
    "id": "sales-change",
    "category": "sales",
    "severity": "info",
    "title": "Sales increased 12%",
    "description": "Completed-order merchandise sales rose from LKR 100,000 to LKR 112,000.",
    "action": "Review product performance",
    "module": "reports",
    "evidence": { "current": 112000, "previous": 100000, "changePercent": 12, "unit": "LKR" }
  }],
  "coverageNotes": [],
  "summarySource": "rules"
}
```

Define typed evidence variants for money, quantities and counts. Use `null` for unavailable comparisons. Restrict `module` to existing `ModuleId` values and navigate through the existing workspace function. Validate the response shape before rendering optional model output. Keep an explicit schema version for future changes.

## 7. Optional AI wording

Ship the deterministic summary first. If a provider is later enabled, use a server-side adapter that receives only computed metrics, rule IDs and approved action labels. Request a short summary grounded in those facts. Do not send customer names, contact details, free-text feedback or raw orders. The model must not invent causes, numbers or actions. Prefer rendering numbers directly from computed evidence and keep the model's role limited to phrasing.

Validate output length and structure. On timeout, invalid output or provider failure, use the deterministic summary and set `summarySource` to `rules`. Never block the dashboard on model availability. Choose a provider and its environment configuration during implementation; no provider or API key is required for the first release. Avoid logging business payloads. Track request latency and fallback counts without recording raw content.

## 8. Local development

From the repository root, follow the main README for setup. Typical commands are

```sh
npm install
npm run db:seed
npm run dev
```

Open `http://localhost:3000/app` and complete the existing setup flow. The seed creates the default tenant and branch only. Add products, recipes, stock and completed orders through the workspace, or create an isolated test fixture. Record waste and compare two periods to exercise the rules. Do not assume sample dashboard values are real data.

The default local backend is file-backed. For Firestore emulator development, follow the main README and run `npm run db:up` in a separate terminal. Test both backends when adding repository methods.

## 9. Testing and acceptance

Add unit tests using the existing TypeScript test approach (`tsx --test`). Cover period boundaries, timezone changes, zero baselines, missing timestamps, refunded and open orders, missing product IDs, incomplete costs, mixed stock units, threshold boundaries, stable sorting and empty data. Use fixed timestamps and small fixtures with hand-calculated expectations.

Add route and component checks for role visibility, café context, loading, refresh, failures, empty states, navigation and narrow screens. Verify that optional wording failures leave the deterministic dashboard usable. Test representative data through both repository backends if repository behavior changes.

```sh
npm run typecheck
npm run lint
npx tsx --test src/lib/insights/*.test.ts
npm run build
```

The test command assumes the proposed test files have been added. On Windows shells that do not expand globs, pass individual test filenames.

The feature is ready when owners and managers can open the view, see correct evidence for each triggered rule, navigate to the relevant module and refresh successfully. Other roles do not receive the insights view or response. A new café sees useful setup guidance. The page works without a model provider and existing workspace views continue to work.

## 10. Delivery sequence

1. Implement period and metric helpers with fixed fixtures and tests.
2. Add rules, coverage notes, ranking and deterministic summary.
3. Add the server route and response contract.
4. Integrate navigation and responsive UI with loading and error states.
5. Verify calculations against a small café dataset and run the quality checks.
6. Evaluate optional model wording only after the first release is stable.

## 11. Known limitations and future work

Current product costs are not historical cost snapshots. Waste records do not capture historical unit cost or unit labels. Orders do not expose a complete refund event history. These gaps limit profit and trend accuracy. Introduce historical snapshots and explicit refund events before claiming realized historical profit.

Future forecasting should use sufficient historical completed sales and account for missing days, closures and seasonality. Evaluate predictions against held-out periods before showing confidence ranges. Ingredient forecasts also need consistent recipe units and reliable consumption records. Add scheduled aggregation or short-lived caching only after measuring request latency and defining refresh behavior.
