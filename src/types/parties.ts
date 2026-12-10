export type PartyType = "customer" | "supplier";

export interface PriceListRecord {
  id: string;
  tenant_id: string;
  code: string;
  name_ar: string;
  name_en: string;
  currency_code: string;
  default_discount_percent: number;
  is_default: boolean;
  is_active: boolean;
}

export interface CustomerRecord {
  id: string;
  tenant_id: string;
  branch_id: string | null;
  price_list_id: string | null;
  receivable_gl_account_id: string | null;
  code: string;
  name_ar: string;
  name_en: string;
  contact_name: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  city: string | null;
  tax_registration_number: string | null;
  commercial_register: string | null;
  credit_limit: number;
  payment_terms_days: number;
  currency_code: string;
  is_active: boolean;
  notes: string | null;
  current_balance?: number;
}

export interface SupplierRecord {
  id: string;
  tenant_id: string;
  payable_gl_account_id: string | null;
  code: string;
  name_ar: string;
  name_en: string;
  contact_name: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  city: string | null;
  tax_registration_number: string | null;
  commercial_register: string | null;
  payment_terms_days: number;
  currency_code: string;
  is_active: boolean;
  notes: string | null;
  current_balance?: number;
}

export interface PartyStatementRow {
  entry_id: string;
  entry_date: string;
  due_date: string;
  source_type: string;
  reference_number: string | null;
  description: string;
  journal_entry_id: string;
  debit: number;
  credit: number;
  running_balance: number;
}

export interface PartyAgingRow {
  party_id: string;
  party_code: string;
  party_name_ar: string;
  party_name_en: string;
  credit_limit: number;
  current_bucket: number;
  days_1_30: number;
  days_31_60: number;
  days_61_90: number;
  days_over_90: number;
  total_balance: number;
}
