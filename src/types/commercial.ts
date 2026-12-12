export type ItemType = "stocked" | "service" | "non_stock";
export type ValuationMethod = "weighted_average" | "fifo";
export type ItemTrackingMode = "none" | "lot" | "serial";
export type InventoryMovementType =
  | "opening_stock"
  | "purchase_receipt"
  | "sales_issue"
  | "sales_return"
  | "purchase_return"
  | "transfer_out"
  | "transfer_in"
  | "adjustment_in"
  | "adjustment_out";

export type InvoiceDocumentType = "invoice" | "return";
export type InvoicePaymentMode = "credit" | "cash";
export type InvoiceStatus = "draft" | "posted" | "reversed";
export type InvoicePaymentStatus = "unpaid" | "partial" | "paid";
export type EInvoiceStatus =
  | "not_submitted"
  | "draft"
  | "ready"
  | "submitted"
  | "accepted"
  | "rejected"
  | "retry_pending"
  | "cancelled";

export interface ItemCategoryRecord {
  id: string;
  tenant_id: string;
  code: string;
  name_ar: string;
  name_en: string;
  is_active: boolean;
}

export interface UomRecord {
  id: string;
  tenant_id: string;
  code: string;
  name_ar: string;
  name_en: string;
  conversion_factor: number;
  is_active: boolean;
}

export interface ItemRecord {
  id: string;
  tenant_id: string;
  category_id: string | null;
  category_name_ar?: string | null;
  base_uom_id: string | null;
  uom_name_ar?: string | null;
  sku: string;
  barcode: string | null;
  name_ar: string;
  name_en: string;
  item_type: ItemType;
  valuation_method: ValuationMethod;
  tracking_mode?: ItemTrackingMode;
  has_expiry?: boolean;
  default_sale_price: number;
  default_purchase_cost: number;
  default_tax_rate: number;
  min_stock_level: number;
  inventory_gl_account_id: string | null;
  cogs_gl_account_id: string | null;
  sales_gl_account_id: string | null;
  is_active: boolean;
  notes: string | null;
}

export interface WarehouseRecord {
  id: string;
  tenant_id: string;
  branch_id: string | null;
  branch_name?: string | null;
  code: string;
  name_ar: string;
  name_en: string;
  location: string | null;
  inventory_gl_account_id: string | null;
  allow_negative_stock: boolean;
  is_active: boolean;
}

export interface InventoryValuationRow {
  item_id: string;
  sku: string;
  barcode: string | null;
  item_name_ar: string;
  item_name_en: string;
  warehouse_id: string;
  warehouse_code: string;
  warehouse_name_ar: string;
  branch_name: string | null;
  qty_on_hand: number;
  min_stock_level: number;
  is_low_stock: boolean;
  avg_unit_cost: number;
  total_value: number;
}

export interface InventoryMovementRecord {
  id: string;
  movement_number: string;
  movement_date: string;
  movement_type: InventoryMovementType;
  warehouse_id: string;
  warehouse_name_ar: string;
  item_id: string;
  item_sku: string;
  item_name_ar: string;
  qty_in: number;
  qty_out: number;
  unit_cost: number;
  total_cost: number;
  balance_qty_after: number;
  avg_cost_after: number;
  source_module: string;
  journal_entry_id: string | null;
  reference_number: string | null;
  notes: string | null;
  created_at: string;
}

export interface TaxRateRecord {
  id: string;
  tenant_id: string;
  code: string;
  name_ar: string;
  name_en: string;
  rate_percent: number;
  output_tax_gl_account_id: string | null;
  input_tax_gl_account_id: string | null;
  is_default: boolean;
  is_active: boolean;
  tax_type_code?: string;
  tax_subtype_code?: string;
  is_exempt?: boolean;
  exemption_reason_code?: string | null;
  exemption_reason_ar?: string | null;
  effective_from?: string;
  effective_to?: string | null;
  applies_to?: "sales" | "purchases" | "both";
  rounding_mode?: "line" | "invoice";
}

export interface SalesInvoiceRecord {
  id: string;
  tenant_id: string;
  invoice_number: string | null;
  document_type: InvoiceDocumentType;
  payment_mode: InvoicePaymentMode;
  invoice_date: string;
  due_date: string;
  customer_id: string;
  customer_code?: string;
  customer_name_ar?: string;
  branch_id: string | null;
  branch_name?: string | null;
  warehouse_id: string | null;
  warehouse_name_ar?: string | null;
  receivable_gl_account_id: string;
  sales_gl_account_id: string;
  tax_gl_account_id: string | null;
  cogs_gl_account_id: string | null;
  inventory_gl_account_id: string | null;
  currency_code: string;
  exchange_rate: number;
  purchase_order_id?: string | null;
  goods_receipt_id?: string | null;
  stock_received_via_grn?: boolean;
  subtotal: number;
  discount_total: number;
  tax_total: number;
  grand_total: number;
  total_cogs: number;
  paid_amount?: number;
  payment_status?: InvoicePaymentStatus;
  status: InvoiceStatus;
  e_invoice_status: EInvoiceStatus;
  e_invoice_uuid: string | null;
  sales_order_id?: string | null;
  delivery_note_id?: string | null;
  stock_fulfilled_via_delivery?: boolean;
  original_invoice_id?: string | null;
  reference_number: string | null;
  notes: string | null;
  journal_entry_id: string | null;
  reversal_journal_entry_id: string | null;
  reversal_reason: string | null;
  posted_at: string | null;
  reversed_at: string | null;
  created_at: string;
}

export interface SalesInvoiceLineRecord {
  id: string;
  line_number: number;
  item_id: string;
  item_sku?: string;
  item_name_ar?: string;
  description: string | null;
  qty: number;
  unit_price: number;
  discount_amount: number;
  tax_rate: number;
  line_subtotal: number;
  line_tax: number;
  line_total: number;
  cogs_unit_cost: number;
  cogs_total: number;
  cost_center_id: string | null;
}

export interface PurchaseInvoiceRecord {
  id: string;
  tenant_id: string;
  invoice_number: string | null;
  supplier_invoice_number: string | null;
  document_type: InvoiceDocumentType;
  payment_mode: InvoicePaymentMode;
  invoice_date: string;
  due_date: string;
  supplier_id: string;
  supplier_code?: string;
  supplier_name_ar?: string;
  branch_id: string | null;
  branch_name?: string | null;
  warehouse_id: string | null;
  warehouse_name_ar?: string | null;
  payable_gl_account_id: string;
  inventory_gl_account_id: string;
  tax_gl_account_id: string | null;
  currency_code: string;
  exchange_rate: number;
  purchase_order_id?: string | null;
  goods_receipt_id?: string | null;
  stock_received_via_grn?: boolean;
  subtotal: number;
  discount_total: number;
  tax_total: number;
  grand_total: number;
  paid_amount?: number;
  payment_status?: InvoicePaymentStatus;
  status: InvoiceStatus;
  notes: string | null;
  journal_entry_id: string | null;
  reversal_journal_entry_id: string | null;
  reversal_reason: string | null;
  posted_at: string | null;
  reversed_at: string | null;
  created_at: string;
}

export interface PurchaseInvoiceLineRecord {
  id: string;
  line_number: number;
  item_id: string;
  item_sku?: string;
  item_name_ar?: string;
  description: string | null;
  qty: number;
  unit_cost: number;
  discount_amount: number;
  tax_rate: number;
  line_subtotal: number;
  line_tax: number;
  line_total: number;
  cost_center_id: string | null;
}
