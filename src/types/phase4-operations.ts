import type { ItemTrackingMode } from "./commercial";

export type PartyType = "customer" | "supplier";

export interface PartyCsvImportRow {
  row_number?: number;
  code: string;
  name_ar: string;
  name_en?: string;
  phone?: string;
  email?: string;
  tax_registration_number?: string;
  credit_limit?: number | string;
  payment_terms_days?: number | string;
  opening_balance?: number | string;
}

export interface PartyCsvValidationError {
  row_number: number;
  code: string;
  error: string;
}

export interface PartyCsvImportValidationResult {
  dry_run: boolean;
  party_type: PartyType;
  total_rows: number;
  valid_rows: number;
  error_rows: number;
  inserted_count: number;
  errors: PartyCsvValidationError[];
}

export interface InventoryLotRecord {
  id: string;
  tenant_id: string;
  warehouse_id: string;
  warehouse_name_ar?: string | null;
  item_id: string;
  item_sku?: string | null;
  item_name_ar?: string | null;
  lot_number: string;
  serial_number: string | null;
  expiry_date: string | null;
  qty_on_hand: number;
  unit_cost: number;
  notes: string | null;
  created_at: string;
}

export type TransferOrderStatus = "draft" | "in_transit" | "received" | "cancelled";

export interface StockTransferOrderLineRecord {
  id: string;
  transfer_order_id: string;
  line_number: number;
  item_id: string;
  item_sku?: string | null;
  item_name_ar?: string | null;
  lot_id: string | null;
  qty: number;
  unit_cost: number;
  total_cost: number;
}

export interface StockTransferOrderRecord {
  id: string;
  tenant_id: string;
  transfer_number: string;
  transfer_date: string;
  received_date: string | null;
  source_warehouse_id: string;
  source_warehouse_name_ar?: string | null;
  destination_warehouse_id: string;
  destination_warehouse_name_ar?: string | null;
  in_transit_gl_account_id: string;
  status: TransferOrderStatus;
  dispatch_journal_entry_id: string | null;
  receipt_journal_entry_id: string | null;
  dispatched_at: string | null;
  received_at: string | null;
  notes: string | null;
  lines: StockTransferOrderLineRecord[];
}

export type StocktakeStatus = "draft" | "submitted" | "approved_posted" | "cancelled";

export interface StocktakeLineRecord {
  id: string;
  session_id: string;
  item_id: string;
  item_sku?: string | null;
  item_name_ar?: string | null;
  system_qty: number;
  counted_qty: number;
  variance_qty: number;
  unit_cost: number;
  notes: string | null;
}

export interface StocktakeSessionRecord {
  id: string;
  tenant_id: string;
  warehouse_id: string;
  warehouse_name_ar?: string | null;
  session_number: string;
  count_date: string;
  variance_gl_account_id: string;
  status: StocktakeStatus;
  journal_entry_id: string | null;
  approved_at: string | null;
  notes: string | null;
  lines: StocktakeLineRecord[];
}

export interface TradeOrderLineSummary {
  id: string;
  line_number: number;
  item_id: string;
  item_sku?: string | null;
  item_name_ar?: string | null;
  description?: string | null;
  qty: number;
  qty_delivered?: number;
  qty_received?: number;
  qty_invoiced?: number;
  qty_billed?: number;
  unit_price?: number;
  unit_cost?: number;
  discount_amount: number;
  tax_rate: number;
  line_total: number;
}

export interface SalesQuotationRecord {
  id: string;
  tenant_id: string;
  branch_id: string | null;
  customer_id: string;
  customer_name_ar?: string | null;
  quotation_number: string;
  quotation_date: string;
  valid_until: string | null;
  currency_code: string;
  grand_total: number;
  status: "draft" | "sent" | "accepted" | "rejected" | "converted" | "expired";
  converted_sales_order_id: string | null;
  notes: string | null;
  lines: TradeOrderLineSummary[];
}

export interface SalesOrderRecord {
  id: string;
  tenant_id: string;
  branch_id: string | null;
  warehouse_id: string | null;
  warehouse_name_ar?: string | null;
  customer_id: string;
  customer_name_ar?: string | null;
  order_number: string;
  order_date: string;
  expected_delivery_date: string | null;
  currency_code: string;
  grand_total: number;
  status: "draft" | "confirmed" | "partially_delivered" | "delivered" | "invoiced" | "cancelled";
  notes: string | null;
  lines: TradeOrderLineSummary[];
}

export interface DeliveryNoteRecord {
  id: string;
  tenant_id: string;
  sales_order_id: string;
  sales_order_number?: string | null;
  customer_id: string;
  customer_name_ar?: string | null;
  warehouse_id: string;
  delivery_number: string;
  delivery_date: string;
  total_cogs: number;
  status: "posted" | "partially_returned" | "returned";
  journal_entry_id: string | null;
  notes: string | null;
  lines: Array<{
    id: string;
    sales_order_line_id: string;
    item_id: string;
    item_name_ar?: string | null;
    qty: number;
    qty_returned: number;
    cogs_unit_cost: number;
    cogs_total: number;
  }>;
}

export interface PurchaseOrderRecord {
  id: string;
  tenant_id: string;
  branch_id: string | null;
  warehouse_id: string | null;
  warehouse_name_ar?: string | null;
  supplier_id: string;
  supplier_name_ar?: string | null;
  order_number: string;
  order_date: string;
  expected_receipt_date: string | null;
  currency_code: string;
  grand_total: number;
  status: "draft" | "confirmed" | "partially_received" | "received" | "billed" | "cancelled";
  notes: string | null;
  lines: TradeOrderLineSummary[];
}

export interface GoodsReceiptRecord {
  id: string;
  tenant_id: string;
  purchase_order_id: string;
  po_number?: string | null;
  supplier_id: string;
  supplier_name_ar?: string | null;
  warehouse_id: string;
  grn_number: string;
  receipt_date: string;
  total_cost: number;
  status: "posted" | "returned";
  journal_entry_id: string | null;
  notes: string | null;
  lines: Array<{
    id: string;
    purchase_order_line_id: string;
    item_id: string;
    item_name_ar?: string | null;
    lot_number?: string | null;
    serial_number?: string | null;
    expiry_date?: string | null;
    qty: number;
    unit_cost: number;
    total_cost: number;
  }>;
}

export type ExpenseClaimStatus = "submitted" | "approved" | "rejected" | "posted" | "reimbursed";

export interface ExpenseClaimRecord {
  id: string;
  tenant_id: string;
  branch_id: string | null;
  branch_name_ar?: string | null;
  cost_center_id: string | null;
  claim_number: string | null;
  claim_date: string;
  claimant_user_id: string;
  claimant_name?: string | null;
  category_id: string | null;
  category_name_ar?: string | null;
  expense_gl_account_id: string;
  liability_gl_account_id: string;
  tax_gl_account_id: string | null;
  description: string;
  net_amount: number;
  tax_rate: number;
  tax_amount: number;
  total_amount: number;
  receipt_reference: string | null;
  status: ExpenseClaimStatus;
  rejection_reason: string | null;
  accrual_journal_entry_id: string | null;
  reimbursement_journal_entry_id: string | null;
  created_at: string;
}

export interface ReportExportAuditRow {
  id: string;
  created_at: string;
  actor_user_id: string;
  actor_name: string;
  report_key: string;
  format: string;
  row_count: number;
  correlation_id: string | null;
}

export interface TenantOperationsHealthSummary {
  eta_failed_or_retry_count: number;
  unreconciled_bank_imports_count: number;
  in_transit_transfers_count: number;
  pending_expense_claims_count: number;
  open_pos_shifts_count: number;
  draft_stocktakes_count: number;
  recent_exports: ReportExportAuditRow[];
}

export type AccessNoticeVariant =
  | "permission_denied"
  | "read_only_subscription"
  | "closed_period"
  | "empty_module";

export type { ItemTrackingMode };
