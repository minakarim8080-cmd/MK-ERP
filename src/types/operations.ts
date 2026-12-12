export type PosPaymentMethod = "cash" | "card" | "mixed" | "credit";
export type PosShiftStatus = "open" | "closed";
export type ExpenseVoucherStatus = "draft" | "approved" | "posted" | "reversed";
export type EmployeeStatus = "active" | "on_leave" | "terminated";
export type EmployeeAdjustmentType = "advance" | "deduction" | "bonus";

export interface PosTerminalRecord {
  id: string;
  tenant_id: string;
  branch_id: string;
  branch_name?: string | null;
  warehouse_id: string;
  warehouse_name_ar?: string | null;
  cash_treasury_account_id: string;
  bank_treasury_account_id: string | null;
  sales_gl_account_id: string;
  tax_gl_account_id: string | null;
  cogs_gl_account_id: string;
  inventory_gl_account_id: string;
  code: string;
  name_ar: string;
  name_en: string;
  max_discount_percent: number;
  is_active: boolean;
}

export interface PosShiftRecord {
  id: string;
  tenant_id: string;
  terminal_id: string;
  terminal_name_ar?: string;
  branch_id: string;
  cashier_user_id: string;
  shift_number: string;
  status: PosShiftStatus;
  opened_at: string;
  opening_cash: number;
  expected_cash: number | null;
  counted_cash: number | null;
  cash_variance: number | null;
  closed_at: string | null;
  closing_notes: string | null;
}

export interface PosOrderRecord {
  id: string;
  tenant_id: string;
  shift_id: string;
  terminal_id: string;
  order_number: string;
  order_date: string;
  payment_method: PosPaymentMethod;
  cash_paid: number;
  card_paid: number;
  credit_amount: number;
  subtotal: number;
  discount_total: number;
  tax_total: number;
  grand_total: number;
  total_cogs: number;
  status: "completed" | "voided" | "refunded";
  order_type?: "sale" | "refund";
  original_order_id?: string | null;
  refund_reason?: string | null;
  journal_entry_id: string | null;
  created_at: string;
}

export interface ExpenseCategoryRecord {
  id: string;
  tenant_id: string;
  code: string;
  name_ar: string;
  name_en: string;
  default_gl_account_id: string | null;
  is_active: boolean;
}

export interface ExpenseVoucherRecord {
  id: string;
  tenant_id: string;
  voucher_number: string | null;
  voucher_date: string;
  category_id: string | null;
  category_name_ar?: string | null;
  expense_gl_account_id: string;
  treasury_account_id: string;
  treasury_name_ar?: string | null;
  branch_id: string | null;
  branch_name?: string | null;
  cost_center_id: string | null;
  cost_center_name_ar?: string | null;
  payee_name: string | null;
  description: string;
  amount: number;
  is_recurring: boolean;
  recurrence_interval: "monthly" | "quarterly" | "yearly" | null;
  status: ExpenseVoucherStatus;
  journal_entry_id: string | null;
  reversal_journal_entry_id: string | null;
  created_at: string;
}

export interface DepartmentRecord {
  id: string;
  tenant_id: string;
  branch_id: string | null;
  branch_name?: string | null;
  cost_center_id: string | null;
  code: string;
  name_ar: string;
  name_en: string;
  is_active: boolean;
}

export interface EmployeeRecord {
  id: string;
  tenant_id: string;
  department_id: string | null;
  department_name_ar?: string | null;
  branch_id: string | null;
  branch_name?: string | null;
  cost_center_id?: string | null;
  employee_code: string;
  full_name_ar: string;
  full_name_en: string;
  job_title_ar: string;
  hire_date: string;
  base_salary: number;
  housing_allowance?: number;
  transport_allowance?: number;
  other_allowance?: number;
  social_insurance_employee_pct?: number;
  social_insurance_employer_pct?: number;
  income_tax_fixed?: number;
  payment_method?: "bank" | "cash";
  bank_account_iban?: string | null;
  annual_leave_quota_days?: number;
  phone: string | null;
  email: string | null;
  status: EmployeeStatus;
}

export interface EmployeeAdjustmentRecord {
  id: string;
  tenant_id: string;
  employee_id: string;
  employee_name_ar?: string;
  adjustment_type: EmployeeAdjustmentType;
  adjustment_date: string;
  amount: number;
  status: "draft" | "approved" | "settled";
  notes: string | null;
}

export interface IncomeStatementRow {
  account_id: string;
  account_code: string;
  account_name_ar: string;
  account_name_en: string;
  account_type_code: "revenue" | "expense";
  net_amount: number;
}

export interface BalanceSheetRow {
  section_code: "asset" | "liability" | "equity";
  account_code: string;
  account_name_ar: string;
  account_name_en: string;
  balance: number;
}

export interface CashFlowRow {
  activity_group: string;
  activity_label_ar: string;
  cash_inflow: number;
  cash_outflow: number;
  net_cash_flow: number;
}

export interface BranchComparisonRow {
  branch_id: string;
  branch_code: string;
  branch_name_ar: string;
  total_revenue: number;
  total_expenses: number;
  net_profit: number;
  inventory_value: number;
  posted_entries_count: number;
}

export interface ExecutiveDashboardKpis {
  total_revenue: number;
  total_expenses: number;
  net_profit: number;
  cash_and_bank_balance: number;
  total_receivables: number;
  total_payables: number;
  inventory_value: number;
  low_stock_count: number;
  pending_drafts_count: number;
}
