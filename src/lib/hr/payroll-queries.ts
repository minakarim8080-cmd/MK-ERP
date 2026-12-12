import "server-only";

import { getEmployees } from "@/lib/expenses/queries";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  AccountRecord,
  BranchRecord,
  CostCenterRecord,
  EmployeeRecord,
  FiscalPeriodRecord,
  HrAttendanceLogRecord,
  HrLeaveRequestRecord,
  HrLeaveTypeRecord,
  PayrollRunLineRecord,
  PayrollRunRecord,
  TreasuryAccountRecord,
} from "@/types";

function unwrap<T>(val: T | T[] | null | undefined): T | null {
  if (!val) return null;
  return Array.isArray(val) ? (val[0] ?? null) : val;
}

export async function getHrAttendanceAndLeaveData(
  tenantId: string,
  branchId: string | "all" = "all"
): Promise<{
  employees: EmployeeRecord[];
  attendanceLogs: HrAttendanceLogRecord[];
  leaveTypes: HrLeaveTypeRecord[];
  leaveRequests: HrLeaveRequestRecord[];
}> {
  const supabase = await createSupabaseServerClient();

  let attQuery = supabase
    .from("hr_attendance_logs")
    .select(
      "id, tenant_id, employee_id, branch_id, work_date, check_in_time, check_out_time, worked_hours, overtime_hours, status, notes, employees(employee_code, full_name_ar), branches(name, name_ar)"
    )
    .eq("tenant_id", tenantId)
    .order("work_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(150);

  if (branchId !== "all") {
    attQuery = attQuery.eq("branch_id", branchId);
  }

  const [employees, attRes, typesRes, reqRes] = await Promise.all([
    getEmployees(tenantId, branchId),
    attQuery,
    supabase
      .from("hr_leave_types")
      .select(
        "id, tenant_id, code, name_ar, name_en, is_paid, annual_allowance_days, is_active"
      )
      .eq("tenant_id", tenantId)
      .eq("is_active", true)
      .order("code", { ascending: true }),
    supabase
      .from("hr_leave_requests")
      .select(
        "id, tenant_id, employee_id, leave_type_id, start_date, end_date, total_days, reason, status, rejection_reason, created_at, employees(employee_code, full_name_ar), hr_leave_types(name_ar, is_paid)"
      )
      .eq("tenant_id", tenantId)
      .order("created_at", { ascending: false })
      .limit(100),
  ]);

  const attendanceLogs = ((attRes.data ?? []) as Array<Record<string, unknown>>).map(
    (row) => {
      const emp = unwrap(
        row.employees as
          | { employee_code?: string; full_name_ar?: string }
          | { employee_code?: string; full_name_ar?: string }[]
          | null
      );
      const br = unwrap(
        row.branches as
          | { name?: string; name_ar?: string }
          | { name?: string; name_ar?: string }[]
          | null
      );
      return {
        ...(row as unknown as HrAttendanceLogRecord),
        employee_code: emp?.employee_code ?? null,
        employee_name_ar: emp?.full_name_ar ?? "—",
        branch_name: br?.name_ar || br?.name || null,
        worked_hours: Number(row.worked_hours ?? 0),
        overtime_hours: Number(row.overtime_hours ?? 0),
      };
    }
  );

  const leaveTypes = ((typesRes.data ?? []) as Array<Record<string, unknown>>).map(
    (row) => ({
      ...(row as unknown as HrLeaveTypeRecord),
      annual_allowance_days: Number(row.annual_allowance_days ?? 21),
    })
  );

  const leaveRequests = ((reqRes.data ?? []) as Array<Record<string, unknown>>).map(
    (row) => {
      const emp = unwrap(
        row.employees as
          | { employee_code?: string; full_name_ar?: string }
          | { employee_code?: string; full_name_ar?: string }[]
          | null
      );
      const lt = unwrap(
        row.hr_leave_types as
          | { name_ar?: string; is_paid?: boolean }
          | { name_ar?: string; is_paid?: boolean }[]
          | null
      );
      return {
        ...(row as unknown as HrLeaveRequestRecord),
        employee_code: emp?.employee_code ?? null,
        employee_name_ar: emp?.full_name_ar ?? "—",
        leave_type_name_ar: lt?.name_ar ?? "—",
        is_paid: lt?.is_paid ?? true,
        total_days: Number(row.total_days ?? 0),
      };
    }
  );

  return {
    employees,
    attendanceLogs,
    leaveTypes,
    leaveRequests,
  };
}

export async function getPayrollWorkbenchData(
  tenantId: string,
  branchId: string | "all" = "all"
): Promise<{
  runs: PayrollRunRecord[];
  linesByRunId: Record<string, PayrollRunLineRecord[]>;
  employees: EmployeeRecord[];
  openPeriods: FiscalPeriodRecord[];
  accounts: AccountRecord[];
  treasuryAccounts: TreasuryAccountRecord[];
  branches: BranchRecord[];
  costCenters: CostCenterRecord[];
}> {
  const supabase = await createSupabaseServerClient();

  let runsQuery = supabase
    .from("payroll_runs")
    .select(
      "id, tenant_id, branch_id, fiscal_period_id, run_number, period_month, pay_date, salary_expense_gl_account_id, employer_insurance_gl_account_id, payroll_payable_gl_account_id, deductions_payable_gl_account_id, advances_gl_account_id, payment_treasury_account_id, employees_count, total_gross, total_allowances, total_bonuses_overtime, total_deductions, total_advances_recovered, total_employer_insurance, total_net_pay, status, accrual_journal_entry_id, payment_journal_entry_id, reversal_journal_entry_id, notes, posted_at, paid_at, created_at, branches(name, name_ar), fiscal_periods(name_ar), treasury_accounts(name_ar)"
    )
    .eq("tenant_id", tenantId)
    .order("period_month", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(40);

  if (branchId !== "all") {
    runsQuery = runsQuery.or(`branch_id.is.null,branch_id.eq.${branchId}`);
  }

  const [
    employees,
    runsRes,
    periodsRes,
    accountsRes,
    treasuryRes,
    branchesRes,
    ccRes,
  ] = await Promise.all([
    getEmployees(tenantId, branchId),
    runsQuery,
    supabase
      .from("fiscal_periods")
      .select(
        "id, tenant_id, fiscal_year_id, period_number, name_ar, start_date, end_date, status, closed_at, reopened_at, reopen_reason"
      )
      .eq("tenant_id", tenantId)
      .eq("status", "open")
      .order("start_date", { ascending: true }),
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
      .from("treasury_accounts")
      .select(
        "id, tenant_id, branch_id, gl_account_id, account_kind, code, name_ar, name_en, bank_name, account_number, iban, currency_code, is_active"
      )
      .eq("tenant_id", tenantId)
      .eq("is_active", true)
      .order("code", { ascending: true }),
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
  ]);

  const runs: PayrollRunRecord[] = (
    (runsRes.data ?? []) as Array<Record<string, unknown>>
  ).map((row) => {
    const br = unwrap(
      row.branches as
        | { name?: string; name_ar?: string }
        | { name?: string; name_ar?: string }[]
        | null
    );
    const fp = unwrap(
      row.fiscal_periods as
        | { name_ar?: string }
        | { name_ar?: string }[]
        | null
    );
    const ta = unwrap(
      row.treasury_accounts as
        | { name_ar?: string }
        | { name_ar?: string }[]
        | null
    );
    return {
      ...(row as unknown as PayrollRunRecord),
      branch_name: br?.name_ar || br?.name || "كل الفروع",
      fiscal_period_name_ar: fp?.name_ar ?? "—",
      treasury_name_ar: ta?.name_ar ?? null,
      employees_count: Number(row.employees_count ?? 0),
      total_gross: Number(row.total_gross ?? 0),
      total_allowances: Number(row.total_allowances ?? 0),
      total_bonuses_overtime: Number(row.total_bonuses_overtime ?? 0),
      total_deductions: Number(row.total_deductions ?? 0),
      total_advances_recovered: Number(row.total_advances_recovered ?? 0),
      total_employer_insurance: Number(row.total_employer_insurance ?? 0),
      total_net_pay: Number(row.total_net_pay ?? 0),
    };
  });

  const runIds = runs.map((r) => r.id);
  const linesByRunId: Record<string, PayrollRunLineRecord[]> = {};

  if (runIds.length > 0) {
    const { data: linesData } = await supabase
      .from("payroll_run_lines")
      .select(
        "id, tenant_id, payroll_run_id, employee_id, branch_id, cost_center_id, department_name_ar, base_salary, housing_allowance, transport_allowance, other_allowance, overtime_hours, overtime_amount, bonuses_amount, gross_pay, absent_days, unpaid_leave_days, absence_deduction, manual_deductions, advances_deducted, social_insurance_employee, income_tax, total_deductions, net_pay, social_insurance_employer, notes, employees(employee_code, full_name_ar, job_title_ar), branches(name, name_ar)"
      )
      .in("payroll_run_id", runIds)
      .order("created_at", { ascending: true });

    for (const row of (linesData ?? []) as Array<Record<string, unknown>>) {
      const emp = unwrap(
        row.employees as
          | { employee_code?: string; full_name_ar?: string; job_title_ar?: string }
          | { employee_code?: string; full_name_ar?: string; job_title_ar?: string }[]
          | null
      );
      const br = unwrap(
        row.branches as
          | { name?: string; name_ar?: string }
          | { name?: string; name_ar?: string }[]
          | null
      );
      const runId = String(row.payroll_run_id);
      if (!linesByRunId[runId]) linesByRunId[runId] = [];
      linesByRunId[runId].push({
        ...(row as unknown as PayrollRunLineRecord),
        employee_code: emp?.employee_code ?? null,
        employee_name_ar: emp?.full_name_ar ?? "—",
        job_title_ar: emp?.job_title_ar ?? null,
        branch_name: br?.name_ar || br?.name || null,
        base_salary: Number(row.base_salary ?? 0),
        housing_allowance: Number(row.housing_allowance ?? 0),
        transport_allowance: Number(row.transport_allowance ?? 0),
        other_allowance: Number(row.other_allowance ?? 0),
        overtime_hours: Number(row.overtime_hours ?? 0),
        overtime_amount: Number(row.overtime_amount ?? 0),
        bonuses_amount: Number(row.bonuses_amount ?? 0),
        gross_pay: Number(row.gross_pay ?? 0),
        absent_days: Number(row.absent_days ?? 0),
        unpaid_leave_days: Number(row.unpaid_leave_days ?? 0),
        absence_deduction: Number(row.absence_deduction ?? 0),
        manual_deductions: Number(row.manual_deductions ?? 0),
        advances_deducted: Number(row.advances_deducted ?? 0),
        social_insurance_employee: Number(row.social_insurance_employee ?? 0),
        income_tax: Number(row.income_tax ?? 0),
        total_deductions: Number(row.total_deductions ?? 0),
        net_pay: Number(row.net_pay ?? 0),
        social_insurance_employer: Number(row.social_insurance_employer ?? 0),
      });
    }
  }

  return {
    runs,
    linesByRunId,
    employees,
    openPeriods: (periodsRes.data ?? []) as FiscalPeriodRecord[],
    accounts: (accountsRes.data ?? []) as AccountRecord[],
    treasuryAccounts: (treasuryRes.data ?? []) as TreasuryAccountRecord[],
    branches: (branchesRes.data ?? []) as BranchRecord[],
    costCenters: (ccRes.data ?? []) as CostCenterRecord[],
  };
}
