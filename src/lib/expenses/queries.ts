import "server-only";

import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  DepartmentRecord,
  EmployeeAdjustmentRecord,
  EmployeeRecord,
  ExpenseCategoryRecord,
  ExpenseVoucherRecord,
} from "@/types";

export async function getExpenseCategories(
  tenantId: string
): Promise<ExpenseCategoryRecord[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("expense_categories")
    .select("id, tenant_id, code, name_ar, name_en, default_gl_account_id, is_active")
    .eq("tenant_id", tenantId)
    .order("code", { ascending: true });

  return (data ?? []) as ExpenseCategoryRecord[];
}

export async function getExpenseVouchers(
  tenantId: string,
  branchId?: string | null,
  limit = 100
): Promise<ExpenseVoucherRecord[]> {
  const supabase = await createSupabaseServerClient();
  let query = supabase
    .from("expense_vouchers")
    .select(
      "id, tenant_id, voucher_number, voucher_date, category_id, expense_gl_account_id, treasury_account_id, branch_id, cost_center_id, payee_name, description, amount, is_recurring, recurrence_interval, status, journal_entry_id, reversal_journal_entry_id, created_at, expense_categories(name_ar), treasury_accounts(name_ar), branches(name, name_ar), cost_centers(name_ar)"
    )
    .eq("tenant_id", tenantId)
    .order("voucher_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(limit);

  if (branchId && branchId !== "all") {
    query = query.eq("branch_id", branchId);
  }

  const { data } = await query;

  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => {
    const cat = row.expense_categories as { name_ar?: string } | null;
    const ta = row.treasury_accounts as { name_ar?: string } | null;
    const br = row.branches as { name?: string; name_ar?: string } | null;
    const cc = row.cost_centers as { name_ar?: string } | null;
    return {
      ...(row as unknown as ExpenseVoucherRecord),
      category_name_ar: cat?.name_ar ?? null,
      treasury_name_ar: ta?.name_ar ?? null,
      branch_name: br?.name_ar || br?.name || null,
      cost_center_name_ar: cc?.name_ar ?? null,
      amount: Number(row.amount ?? 0),
    };
  });
}

export async function getDepartments(
  tenantId: string
): Promise<DepartmentRecord[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("departments")
    .select("id, tenant_id, branch_id, cost_center_id, code, name_ar, name_en, is_active, branches(name, name_ar)")
    .eq("tenant_id", tenantId)
    .order("code", { ascending: true });

  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => {
    const br = row.branches as { name?: string; name_ar?: string } | null;
    return {
      ...(row as unknown as DepartmentRecord),
      branch_name: br?.name_ar || br?.name || null,
    };
  });
}

export async function getEmployees(
  tenantId: string,
  branchId?: string | null
): Promise<EmployeeRecord[]> {
  const supabase = await createSupabaseServerClient();
  let query = supabase
    .from("employees")
    .select(
      "id, tenant_id, department_id, branch_id, employee_code, full_name_ar, full_name_en, job_title_ar, hire_date, base_salary, phone, email, status, departments(name_ar), branches(name, name_ar)"
    )
    .eq("tenant_id", tenantId)
    .order("employee_code", { ascending: true });

  if (branchId && branchId !== "all") {
    query = query.eq("branch_id", branchId);
  }

  const { data } = await query;

  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => {
    const dept = row.departments as { name_ar?: string } | null;
    const br = row.branches as { name?: string; name_ar?: string } | null;
    return {
      ...(row as unknown as EmployeeRecord),
      department_name_ar: dept?.name_ar ?? null,
      branch_name: br?.name_ar || br?.name || null,
      base_salary: Number(row.base_salary ?? 0),
    };
  });
}

export async function getEmployeeAdjustments(
  tenantId: string,
  limit = 60
): Promise<EmployeeAdjustmentRecord[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("employee_adjustments")
    .select(
      "id, tenant_id, employee_id, adjustment_type, adjustment_date, amount, status, notes, employees(full_name_ar)"
    )
    .eq("tenant_id", tenantId)
    .order("adjustment_date", { ascending: false })
    .limit(limit);

  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => {
    const emp = row.employees as { full_name_ar?: string } | null;
    return {
      ...(row as unknown as EmployeeAdjustmentRecord),
      employee_name_ar: emp?.full_name_ar ?? "—",
      amount: Number(row.amount ?? 0),
    };
  });
}
