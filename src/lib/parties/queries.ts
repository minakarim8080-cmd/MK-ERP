import "server-only";

import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  CustomerRecord,
  PartyAgingRow,
  PartyStatementRow,
  PartyType,
  PriceListRecord,
  SupplierRecord,
} from "@/types";

export async function getPriceLists(tenantId: string): Promise<PriceListRecord[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("price_lists")
    .select(
      "id, tenant_id, code, name_ar, name_en, currency_code, default_discount_percent, is_default, is_active"
    )
    .eq("tenant_id", tenantId)
    .order("is_default", { ascending: false })
    .order("code", { ascending: true });

  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
    ...(row as unknown as PriceListRecord),
    default_discount_percent: Number(row.default_discount_percent ?? 0),
  }));
}

export async function getCustomersWithBalances(
  tenantId: string,
  branchId?: string | null
): Promise<CustomerRecord[]> {
  const supabase = await createSupabaseServerClient();
  const [custRes, aging] = await Promise.all([
    supabase
      .from("customers")
      .select(
        "id, tenant_id, branch_id, price_list_id, receivable_gl_account_id, code, name_ar, name_en, contact_name, phone, email, address, city, tax_registration_number, commercial_register, credit_limit, payment_terms_days, currency_code, is_active, notes"
      )
      .eq("tenant_id", tenantId)
      .order("code", { ascending: true }),
    getPartyAgingReport(tenantId, "customer", null, branchId ?? null),
  ]);

  const balById = new Map(aging.map((a) => [a.party_id, a.total_balance]));

  return ((custRes.data ?? []) as Array<Record<string, unknown>>).map((row) => {
    const id = String(row.id);
    return {
      ...(row as unknown as CustomerRecord),
      credit_limit: Number(row.credit_limit ?? 0),
      payment_terms_days: Number(row.payment_terms_days ?? 0),
      current_balance: balById.get(id) ?? 0,
    };
  });
}

export async function getSuppliersWithBalances(
  tenantId: string,
  branchId?: string | null
): Promise<SupplierRecord[]> {
  const supabase = await createSupabaseServerClient();
  const [suppRes, aging] = await Promise.all([
    supabase
      .from("suppliers")
      .select(
        "id, tenant_id, payable_gl_account_id, code, name_ar, name_en, contact_name, phone, email, address, city, tax_registration_number, commercial_register, payment_terms_days, currency_code, is_active, notes"
      )
      .eq("tenant_id", tenantId)
      .order("code", { ascending: true }),
    getPartyAgingReport(tenantId, "supplier", null, branchId ?? null),
  ]);

  const balById = new Map(aging.map((a) => [a.party_id, a.total_balance]));

  return ((suppRes.data ?? []) as Array<Record<string, unknown>>).map((row) => {
    const id = String(row.id);
    return {
      ...(row as unknown as SupplierRecord),
      payment_terms_days: Number(row.payment_terms_days ?? 0),
      current_balance: balById.get(id) ?? 0,
    };
  });
}

export async function getCustomerById(
  tenantId: string,
  customerId: string
): Promise<CustomerRecord | null> {
  const all = await getCustomersWithBalances(tenantId);
  return all.find((c) => c.id === customerId) ?? null;
}

export async function getSupplierById(
  tenantId: string,
  supplierId: string
): Promise<SupplierRecord | null> {
  const all = await getSuppliersWithBalances(tenantId);
  return all.find((s) => s.id === supplierId) ?? null;
}

export async function getPartyStatementReport(
  tenantId: string,
  partyType: PartyType,
  partyId: string,
  fromDate?: string | null,
  toDate?: string | null
): Promise<PartyStatementRow[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.rpc("get_party_statement", {
    p_tenant_id: tenantId,
    p_party_type: partyType,
    p_party_id: partyId,
    p_from_date: fromDate || null,
    p_to_date: toDate || null,
  });

  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
    entry_id: String(row.entry_id),
    entry_date: String(row.entry_date),
    due_date: String(row.due_date),
    source_type: String(row.source_type),
    reference_number: row.reference_number ? String(row.reference_number) : null,
    description: String(row.description ?? ""),
    journal_entry_id: String(row.journal_entry_id),
    debit: Number(row.debit ?? 0),
    credit: Number(row.credit ?? 0),
    running_balance: Number(row.running_balance ?? 0),
  }));
}

export async function getPartyAgingReport(
  tenantId: string,
  partyType: PartyType,
  asOfDate?: string | null,
  branchId?: string | null
): Promise<PartyAgingRow[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.rpc("get_party_aging", {
    p_tenant_id: tenantId,
    p_party_type: partyType,
    p_as_of_date: asOfDate || null,
    p_branch_id: branchId || null,
  });

  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
    party_id: String(row.party_id),
    party_code: String(row.party_code),
    party_name_ar: String(row.party_name_ar),
    party_name_en: String(row.party_name_en),
    credit_limit: Number(row.credit_limit ?? 0),
    current_bucket: Number(row.current_bucket ?? 0),
    days_1_30: Number(row.days_1_30 ?? 0),
    days_31_60: Number(row.days_31_60 ?? 0),
    days_61_90: Number(row.days_61_90 ?? 0),
    days_over_90: Number(row.days_over_90 ?? 0),
    total_balance: Number(row.total_balance ?? 0),
  }));
}
