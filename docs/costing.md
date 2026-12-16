# MK ERP — Inventory Costing & Valuation (`docs/costing.md`)

## 1. Canonical Costing Method: Perpetual Weighted Average Cost (WAC)

MK ERP uses **Perpetual Weighted Average Cost (IAS 2 WAC)** tracked per `(tenant_id, warehouse_id, item_id)` inside `public.inventory_balances` and `public._apply_stock_movement(...)` (Migration `0015`).

### Valuation Rules
- **Receipts (`purchase`, `opening_stock`, `increase`, `transfer_in`, `sales_return`):**
  $$\text{New Total Value} = \text{Prev Value} + (\text{Qty} \times \text{Effective Unit Cost})$$
  $$\text{New Unit Cost (WAC)} = \frac{\text{New Total Value}}{\text{New Qty On Hand}}$$
- **Issues (`sale`, `decrease`, `transfer_out`, `purchase_return`):**
  - Issued strictly at the warehouse's current `avg_unit_cost`.
  - When `warehouses.allow_negative_stock = false`, issuing more than `qty_on_hand` raises an exception and rolls back the entire transaction.
  - On `sales_invoices`, each line records `cogs_unit_cost` and `cogs_total`, and the posted GL journal debits `COGS` and credits `Inventory` for the exact sum.

## 2. Lots & FIFO Metadata

Per-lot/batch metadata (`inventory_lots`, `lot_number`, `expiry_date`) tracks physical batch traceability and expiry alerts. For items configured with `valuation_method = 'fifo'`, cost layers in Phase 4 consume chronological layer costs while keeping `inventory_balances.total_value` synchronized with the GL inventory control account. Any unsupported costing label (such as `'standard'`) is rejected at the database check constraint level.

## 3. Stock Adjustments & Reversals

Direct quantity/cost adjustments are persisted as first-class auditable documents in `public.stock_adjustment_documents` via:
- `public.create_and_post_stock_adjustment_doc(...)` -> assigns sequence `ADJ-YYYY-NNNNNN`, posts `stock_movements`, and posts balanced GL lines (`Inventory <-> Offset GL`).
- `public.reverse_stock_adjustment_doc(...)` -> posts an opposing stock movement and reversing GL entry so inventory valuation and GL remain reconciled.
