import "server-only";

import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  PosOrderRecord,
  PosShiftRecord,
  PosTerminalRecord,
} from "@/types";

export async function getPosTerminals(
  tenantId: string,
  branchId?: string | null
): Promise<PosTerminalRecord[]> {
  const supabase = await createSupabaseServerClient();
  let query = supabase
    .from("pos_terminals")
    .select(
      "id, tenant_id, branch_id, warehouse_id, cash_treasury_account_id, bank_treasury_account_id, sales_gl_account_id, tax_gl_account_id, cogs_gl_account_id, inventory_gl_account_id, code, name_ar, name_en, max_discount_percent, is_active, branches(name, name_ar), warehouses(name_ar)"
    )
    .eq("tenant_id", tenantId)
    .order("code", { ascending: true });

  if (branchId && branchId !== "all") {
    query = query.eq("branch_id", branchId);
  }

  const { data } = await query;

  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => {
    const br = row.branches as { name?: string; name_ar?: string } | null;
    const wh = row.warehouses as { name_ar?: string } | null;
    return {
      ...(row as unknown as PosTerminalRecord),
      branch_name: br?.name_ar || br?.name || null,
      warehouse_name_ar: wh?.name_ar ?? null,
      max_discount_percent: Number(row.max_discount_percent ?? 10),
    };
  });
}

export async function getPosShifts(
  tenantId: string,
  limit = 40
): Promise<PosShiftRecord[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("pos_shifts")
    .select(
      "id, tenant_id, terminal_id, branch_id, cashier_user_id, shift_number, status, opened_at, opening_cash, expected_cash, counted_cash, cash_variance, closed_at, closing_notes, pos_terminals(name_ar)"
    )
    .eq("tenant_id", tenantId)
    .order("opened_at", { ascending: false })
    .limit(limit);

  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => {
    const term = row.pos_terminals as { name_ar?: string } | null;
    return {
      ...(row as unknown as PosShiftRecord),
      terminal_name_ar: term?.name_ar ?? "—",
      opening_cash: Number(row.opening_cash ?? 0),
      expected_cash: row.expected_cash !== null ? Number(row.expected_cash) : null,
      counted_cash: row.counted_cash !== null ? Number(row.counted_cash) : null,
      cash_variance: row.cash_variance !== null ? Number(row.cash_variance) : null,
    };
  });
}

export async function getRecentPosOrders(
  tenantId: string,
  limit = 40
): Promise<PosOrderRecord[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("pos_orders")
    .select(
      "id, tenant_id, shift_id, terminal_id, order_number, order_date, payment_method, cash_paid, card_paid, credit_amount, subtotal, discount_total, tax_total, grand_total, total_cogs, status, order_type, original_order_id, refund_reason, journal_entry_id, created_at"
    )
    .eq("tenant_id", tenantId)
    .order("created_at", { ascending: false })
    .limit(limit);

  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
    ...(row as unknown as PosOrderRecord),
    cash_paid: Number(row.cash_paid ?? 0),
    card_paid: Number(row.card_paid ?? 0),
    credit_amount: Number(row.credit_amount ?? 0),
    subtotal: Number(row.subtotal ?? 0),
    discount_total: Number(row.discount_total ?? 0),
    tax_total: Number(row.tax_total ?? 0),
    grand_total: Number(row.grand_total ?? 0),
    total_cogs: Number(row.total_cogs ?? 0),
  }));
}
