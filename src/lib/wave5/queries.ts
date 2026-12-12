import "server-only";

import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  AccountRecord,
  BranchRecord,
  CostCenterRecord,
  CustomerRecord,
  EmployeeRecord,
  ErpProjectRecord,
  ErpProjectTaskRecord,
  ErpProjectTimesheetRecord,
  InvoicePaymentAllocationRecord,
  InvoicePaymentStatus,
  InvoiceSettlementSummary,
  ItemRecord,
  SupportTicketRecord,
} from "@/types";

function unwrap<T>(val: T | T[] | null | undefined): T | null {
  if (!val) return null;
  return Array.isArray(val) ? (val[0] ?? null) : val;
}

export async function getInvoiceSettlementSummary(
  tenantId: string,
  kind: "sales" | "purchase",
  invoiceId: string,
  fallbackPaidForCash: number,
  grandTotal: number
): Promise<InvoiceSettlementSummary> {
  const supabase = await createSupabaseServerClient();
  const table = kind === "sales" ? "sales_invoices" : "purchase_invoices";
  const fkCol = kind === "sales" ? "sales_invoice_id" : "purchase_invoice_id";

  let paidAmount = fallbackPaidForCash;
  let paymentStatus: InvoicePaymentStatus =
    fallbackPaidForCash >= grandTotal && grandTotal > 0
      ? "paid"
      : fallbackPaidForCash > 0
      ? "partial"
      : "unpaid";

  try {
    const [invRes, allocRes] = await Promise.all([
      supabase
        .from(table)
        .select("paid_amount, payment_status, grand_total")
        .eq("tenant_id", tenantId)
        .eq("id", invoiceId)
        .maybeSingle(),
      supabase
        .from("invoice_payment_allocations")
        .select(
          "id, tenant_id, invoice_kind, sales_invoice_id, purchase_invoice_id, treasury_voucher_id, allocated_amount, allocation_date, notes, created_at, treasury_vouchers(voucher_number, status, journal_entry_id, treasury_accounts!treasury_vouchers_treasury_account_id_fkey(name_ar))"
        )
        .eq("tenant_id", tenantId)
        .eq(fkCol, invoiceId)
        .order("allocation_date", { ascending: false })
        .order("created_at", { ascending: false }),
    ]);

    if (!invRes.error && invRes.data) {
      const row = invRes.data as Record<string, unknown>;
      paidAmount = Number(row.paid_amount ?? fallbackPaidForCash);
      const st = String(row.payment_status ?? paymentStatus);
      if (st === "unpaid" || st === "partial" || st === "paid") {
        paymentStatus = st;
      }
    }

    const allocations: InvoicePaymentAllocationRecord[] = allocRes.error
      ? []
      : ((allocRes.data ?? []) as Array<Record<string, unknown>>).map((row) => {
          const tv = unwrap(
            row.treasury_vouchers as
              | {
                  voucher_number?: string | null;
                  status?: string | null;
                  journal_entry_id?: string | null;
                  treasury_accounts?:
                    | { name_ar?: string | null }
                    | { name_ar?: string | null }[]
                    | null;
                }
              | null
          );
          const ta = unwrap(tv?.treasury_accounts);
          return {
            id: String(row.id),
            tenant_id: String(row.tenant_id),
            invoice_kind: row.invoice_kind as "sales" | "purchase",
            sales_invoice_id: row.sales_invoice_id ? String(row.sales_invoice_id) : null,
            purchase_invoice_id: row.purchase_invoice_id
              ? String(row.purchase_invoice_id)
              : null,
            treasury_voucher_id: String(row.treasury_voucher_id),
            allocated_amount: Number(row.allocated_amount ?? 0),
            allocation_date: String(row.allocation_date),
            notes: row.notes ? String(row.notes) : null,
            created_at: String(row.created_at),
            voucher_number: tv?.voucher_number ?? null,
            voucher_status: tv?.status ?? null,
            journal_entry_id: tv?.journal_entry_id ?? null,
            treasury_account_name: ta?.name_ar ?? null,
          };
        });

    return {
      paid_amount: paidAmount,
      balance_due: Math.max(0, Number((grandTotal - paidAmount).toFixed(4))),
      payment_status: paymentStatus,
      allocations,
    };
  } catch {
    return {
      paid_amount: paidAmount,
      balance_due: Math.max(0, Number((grandTotal - paidAmount).toFixed(4))),
      payment_status: paymentStatus,
      allocations: [],
    };
  }
}

export async function getFiscalYearClosingContext(tenantId: string): Promise<{
  closingMap: Record<
    string,
    { closing_journal_entry_id: string | null; retained_earnings_account_id: string | null }
  >;
  equityAccounts: AccountRecord[];
}> {
  const supabase = await createSupabaseServerClient();
  const [fyRes, eqRes] = await Promise.all([
    supabase
      .from("fiscal_years")
      .select("id, closing_journal_entry_id, retained_earnings_account_id")
      .eq("tenant_id", tenantId),
    supabase
      .from("accounts")
      .select(
        "id, tenant_id, account_type_code, category_id, parent_account_id, account_code, account_name_ar, account_name_en, normal_balance, financial_statement, account_level, is_postable, allow_manual_entries, is_reconcilable, is_system_account, is_active, needs_review, review_note, main_tab, sub_tab, source_reference, notes"
      )
      .eq("tenant_id", tenantId)
      .eq("account_type_code", "equity")
      .eq("is_active", true)
      .eq("is_postable", true)
      .order("account_code", { ascending: true }),
  ]);

  const closingMap: Record<
    string,
    { closing_journal_entry_id: string | null; retained_earnings_account_id: string | null }
  > = {};

  if (!fyRes.error && fyRes.data) {
    for (const row of fyRes.data as Array<Record<string, unknown>>) {
      closingMap[String(row.id)] = {
        closing_journal_entry_id: row.closing_journal_entry_id
          ? String(row.closing_journal_entry_id)
          : null,
        retained_earnings_account_id: row.retained_earnings_account_id
          ? String(row.retained_earnings_account_id)
          : null,
      };
    }
  }

  return {
    closingMap,
    equityAccounts: (eqRes.data ?? []) as AccountRecord[],
  };
}

export async function getProjectsWorkbenchData(
  tenantId: string,
  branchId: string | "all" = "all"
): Promise<{
  projects: ErpProjectRecord[];
  tasks: ErpProjectTaskRecord[];
  timesheets: ErpProjectTimesheetRecord[];
  customers: CustomerRecord[];
  employees: EmployeeRecord[];
  branches: BranchRecord[];
  costCenters: CostCenterRecord[];
  accounts: AccountRecord[];
  serviceItems: ItemRecord[];
}> {
  const supabase = await createSupabaseServerClient();

  let projQuery = supabase
    .from("erp_projects")
    .select(
      "id, tenant_id, branch_id, customer_id, cost_center_id, manager_employee_id, code, name_ar, name_en, billing_mode, budget_amount, hourly_bill_rate, start_date, end_date, status, notes, created_at, branches(name, name_ar), customers(name_ar), cost_centers(name_ar), employees(full_name_ar)"
    )
    .eq("tenant_id", tenantId)
    .order("start_date", { ascending: false })
    .order("code", { ascending: true });

  if (branchId !== "all") {
    projQuery = projQuery.eq("branch_id", branchId);
  }

  const [
    projRes,
    tasksRes,
    tsRes,
    custRes,
    empRes,
    brRes,
    ccRes,
    accRes,
    itemRes,
  ] = await Promise.all([
    projQuery,
    supabase
      .from("erp_project_tasks")
      .select(
        "id, tenant_id, project_id, assigned_employee_id, title_ar, title_en, stage, priority, estimated_hours, due_date, created_at, erp_projects(code, name_ar), employees(full_name_ar)"
      )
      .eq("tenant_id", tenantId)
      .order("created_at", { ascending: false })
      .limit(200),
    supabase
      .from("erp_project_timesheets")
      .select(
        "id, tenant_id, project_id, task_id, employee_id, work_date, hours, hourly_cost_rate, hourly_bill_rate, is_billable, billed_sales_invoice_id, notes, created_at, erp_projects(code, name_ar), erp_project_tasks(title_ar), employees(full_name_ar)"
      )
      .eq("tenant_id", tenantId)
      .order("work_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(250),
    supabase
      .from("customers")
      .select(
        "id, tenant_id, branch_id, price_list_id, receivable_gl_account_id, code, name_ar, name_en, contact_name, phone, email, address, city, tax_registration_number, commercial_register, credit_limit, payment_terms_days, currency_code, is_active, notes"
      )
      .eq("tenant_id", tenantId)
      .eq("is_active", true)
      .order("code", { ascending: true }),
    supabase
      .from("employees")
      .select(
        "id, tenant_id, department_id, branch_id, cost_center_id, employee_code, full_name_ar, full_name_en, job_title_ar, hire_date, base_salary, phone, email, status"
      )
      .eq("tenant_id", tenantId)
      .eq("status", "active")
      .order("employee_code", { ascending: true }),
    supabase
      .from("branches")
      .select(
        "id, tenant_id, legal_entity_id, code, name, name_ar, location, phone, is_headquarters, is_active, created_at"
      )
      .eq("tenant_id", tenantId)
      .eq("is_active", true)
      .order("is_headquarters", { ascending: false }),
    supabase
      .from("cost_centers")
      .select(
        "id, tenant_id, parent_cost_center_id, code, name_ar, name_en, description, is_active"
      )
      .eq("tenant_id", tenantId)
      .eq("is_active", true)
      .order("code", { ascending: true }),
    supabase
      .from("accounts")
      .select(
        "id, tenant_id, account_type_code, category_id, parent_account_id, account_code, account_name_ar, account_name_en, normal_balance, financial_statement, account_level, is_postable, allow_manual_entries, is_reconcilable, is_system_account, is_active, needs_review, review_note, main_tab, sub_tab, source_reference, notes"
      )
      .eq("tenant_id", tenantId)
      .eq("is_active", true)
      .eq("is_postable", true)
      .order("account_code", { ascending: true }),
    supabase
      .from("items")
      .select(
        "id, tenant_id, category_id, base_uom_id, sku, barcode, name_ar, name_en, item_type, valuation_method, default_sale_price, default_purchase_cost, default_tax_rate, min_stock_level, inventory_gl_account_id, cogs_gl_account_id, sales_gl_account_id, is_active, notes"
      )
      .eq("tenant_id", tenantId)
      .eq("is_active", true)
      .eq("item_type", "service")
      .order("sku", { ascending: true }),
  ]);

  const timesheets: ErpProjectTimesheetRecord[] = tsRes.error
    ? []
    : ((tsRes.data ?? []) as Array<Record<string, unknown>>).map((row) => {
        const pr = unwrap(
          row.erp_projects as { code?: string; name_ar?: string } | null
        );
        const tk = unwrap(
          row.erp_project_tasks as { title_ar?: string } | null
        );
        const emp = unwrap(row.employees as { full_name_ar?: string } | null);
        return {
          ...(row as unknown as ErpProjectTimesheetRecord),
          project_code: pr?.code ?? null,
          project_name_ar: pr?.name_ar ?? null,
          task_title_ar: tk?.title_ar ?? null,
          employee_name_ar: emp?.full_name_ar ?? "—",
          hours: Number(row.hours ?? 0),
          hourly_cost_rate: Number(row.hourly_cost_rate ?? 0),
          hourly_bill_rate: Number(row.hourly_bill_rate ?? 0),
          is_billable: Boolean(row.is_billable),
        };
      });

  const projMetrics = new Map<
    string,
    { hours: number; unbilledHours: number; cost: number; unbilledAmount: number }
  >();
  for (const t of timesheets) {
    const prev = projMetrics.get(t.project_id) ?? {
      hours: 0,
      unbilledHours: 0,
      cost: 0,
      unbilledAmount: 0,
    };
    prev.hours += t.hours;
    prev.cost += t.hours * t.hourly_cost_rate;
    if (t.is_billable && !t.billed_sales_invoice_id) {
      prev.unbilledHours += t.hours;
      prev.unbilledAmount += t.hours * t.hourly_bill_rate;
    }
    projMetrics.set(t.project_id, prev);
  }

  const projects: ErpProjectRecord[] = projRes.error
    ? []
    : ((projRes.data ?? []) as Array<Record<string, unknown>>).map((row) => {
        const id = String(row.id);
        const br = unwrap(row.branches as { name?: string; name_ar?: string } | null);
        const cu = unwrap(row.customers as { name_ar?: string } | null);
        const cc = unwrap(row.cost_centers as { name_ar?: string } | null);
        const em = unwrap(row.employees as { full_name_ar?: string } | null);
        const m = projMetrics.get(id) ?? {
          hours: 0,
          unbilledHours: 0,
          cost: 0,
          unbilledAmount: 0,
        };
        return {
          ...(row as unknown as ErpProjectRecord),
          branch_name: br?.name_ar || br?.name || null,
          customer_name_ar: cu?.name_ar ?? null,
          cost_center_name_ar: cc?.name_ar ?? null,
          manager_name_ar: em?.full_name_ar ?? null,
          budget_amount: Number(row.budget_amount ?? 0),
          hourly_bill_rate: Number(row.hourly_bill_rate ?? 0),
          total_hours_logged: Number(m.hours.toFixed(2)),
          unbilled_billable_hours: Number(m.unbilledHours.toFixed(2)),
          total_labor_cost: Number(m.cost.toFixed(2)),
          unbilled_billable_amount: Number(m.unbilledAmount.toFixed(2)),
        };
      });

  const tasks: ErpProjectTaskRecord[] = tasksRes.error
    ? []
    : ((tasksRes.data ?? []) as Array<Record<string, unknown>>).map((row) => {
        const pr = unwrap(
          row.erp_projects as { code?: string; name_ar?: string } | null
        );
        const em = unwrap(row.employees as { full_name_ar?: string } | null);
        return {
          ...(row as unknown as ErpProjectTaskRecord),
          project_code: pr?.code ?? null,
          project_name_ar: pr?.name_ar ?? null,
          assigned_employee_name: em?.full_name_ar ?? null,
          estimated_hours: Number(row.estimated_hours ?? 0),
        };
      });

  return {
    projects,
    tasks,
    timesheets,
    customers: (custRes.data ?? []) as CustomerRecord[],
    employees: ((empRes.data ?? []) as Array<Record<string, unknown>>).map((r) => ({
      ...(r as unknown as EmployeeRecord),
      base_salary: Number(r.base_salary ?? 0),
    })),
    branches: (brRes.data ?? []) as BranchRecord[],
    costCenters: (ccRes.data ?? []) as CostCenterRecord[],
    accounts: (accRes.data ?? []) as AccountRecord[],
    serviceItems: ((itemRes.data ?? []) as Array<Record<string, unknown>>).map((r) => ({
      ...(r as unknown as ItemRecord),
      default_sale_price: Number(r.default_sale_price ?? 0),
      default_purchase_cost: Number(r.default_purchase_cost ?? 0),
      default_tax_rate: Number(r.default_tax_rate ?? 0),
      min_stock_level: Number(r.min_stock_level ?? 0),
    })),
  };
}

export async function getSupportHelpdeskData(
  tenantId: string,
  branchId: string | "all" = "all"
): Promise<{
  tickets: SupportTicketRecord[];
  customers: CustomerRecord[];
  projects: Array<{ id: string; code: string; name_ar: string }>;
  employees: EmployeeRecord[];
  branches: BranchRecord[];
}> {
  const supabase = await createSupabaseServerClient();

  let tktQuery = supabase
    .from("support_tickets")
    .select(
      "id, tenant_id, branch_id, customer_id, project_id, assigned_employee_id, ticket_number, subject, description, category, priority, status, sla_due_at, resolved_at, resolution_notes, created_at, branches(name, name_ar), customers(name_ar), erp_projects(name_ar), employees(full_name_ar)"
    )
    .eq("tenant_id", tenantId)
    .order("created_at", { ascending: false })
    .limit(200);

  if (branchId !== "all") {
    tktQuery = tktQuery.or(`branch_id.eq.${branchId},branch_id.is.null`);
  }

  const [tktRes, custRes, projRes, empRes, brRes] = await Promise.all([
    tktQuery,
    supabase
      .from("customers")
      .select(
        "id, tenant_id, branch_id, price_list_id, receivable_gl_account_id, code, name_ar, name_en, contact_name, phone, email, address, city, tax_registration_number, commercial_register, credit_limit, payment_terms_days, currency_code, is_active, notes"
      )
      .eq("tenant_id", tenantId)
      .eq("is_active", true)
      .order("code", { ascending: true }),
    supabase
      .from("erp_projects")
      .select("id, code, name_ar")
      .eq("tenant_id", tenantId)
      .order("code", { ascending: true }),
    supabase
      .from("employees")
      .select(
        "id, tenant_id, department_id, branch_id, cost_center_id, employee_code, full_name_ar, full_name_en, job_title_ar, hire_date, base_salary, phone, email, status"
      )
      .eq("tenant_id", tenantId)
      .eq("status", "active")
      .order("employee_code", { ascending: true }),
    supabase
      .from("branches")
      .select(
        "id, tenant_id, legal_entity_id, code, name, name_ar, location, phone, is_headquarters, is_active, created_at"
      )
      .eq("tenant_id", tenantId)
      .eq("is_active", true)
      .order("is_headquarters", { ascending: false }),
  ]);

  const nowMs = Date.now();
  const tickets: SupportTicketRecord[] = tktRes.error
    ? []
    : ((tktRes.data ?? []) as Array<Record<string, unknown>>).map((row) => {
        const br = unwrap(row.branches as { name?: string; name_ar?: string } | null);
        const cu = unwrap(row.customers as { name_ar?: string } | null);
        const pr = unwrap(row.erp_projects as { name_ar?: string } | null);
        const em = unwrap(row.employees as { full_name_ar?: string } | null);
        const status = String(row.status) as SupportTicketRecord["status"];
        const slaMs = Date.parse(String(row.sla_due_at));
        const isClosed = status === "resolved" || status === "closed";
        return {
          ...(row as unknown as SupportTicketRecord),
          branch_name: br?.name_ar || br?.name || null,
          customer_name_ar: cu?.name_ar ?? null,
          project_name_ar: pr?.name_ar ?? null,
          assigned_employee_name: em?.full_name_ar ?? null,
          is_sla_breached: !isClosed && Number.isFinite(slaMs) && slaMs < nowMs,
        };
      });

  return {
    tickets,
    customers: (custRes.data ?? []) as CustomerRecord[],
    projects: projRes.error
      ? []
      : ((projRes.data ?? []) as Array<{ id: string; code: string; name_ar: string }>),
    employees: ((empRes.data ?? []) as Array<Record<string, unknown>>).map((r) => ({
      ...(r as unknown as EmployeeRecord),
      base_salary: Number(r.base_salary ?? 0),
    })),
    branches: (brRes.data ?? []) as BranchRecord[],
  };
}
