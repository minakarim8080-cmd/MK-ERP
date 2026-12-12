export type HrAttendanceStatus =
  | "present"
  | "late"
  | "half_day"
  | "absent"
  | "remote"
  | "on_leave";

export type HrLeaveRequestStatus = "pending" | "approved" | "rejected" | "cancelled";

export type PayrollRunStatus = "draft" | "approved" | "posted" | "paid" | "reversed";

export interface HrAttendanceLogRecord {
  id: string;
  tenant_id: string;
  employee_id: string;
  employee_code?: string | null;
  employee_name_ar?: string | null;
  branch_id: string | null;
  branch_name?: string | null;
  work_date: string;
  check_in_time: string | null;
  check_out_time: string | null;
  worked_hours: number;
  overtime_hours: number;
  status: HrAttendanceStatus;
  notes: string | null;
}

export interface HrLeaveTypeRecord {
  id: string;
  tenant_id: string;
  code: string;
  name_ar: string;
  name_en: string;
  is_paid: boolean;
  annual_allowance_days: number;
  is_active: boolean;
}

export interface HrLeaveRequestRecord {
  id: string;
  tenant_id: string;
  employee_id: string;
  employee_code?: string | null;
  employee_name_ar?: string | null;
  leave_type_id: string;
  leave_type_name_ar?: string | null;
  is_paid?: boolean;
  start_date: string;
  end_date: string;
  total_days: number;
  reason: string | null;
  status: HrLeaveRequestStatus;
  rejection_reason: string | null;
  created_at: string;
}

export interface PayrollRunLineRecord {
  id: string;
  tenant_id: string;
  payroll_run_id: string;
  employee_id: string;
  employee_code?: string | null;
  employee_name_ar?: string | null;
  job_title_ar?: string | null;
  branch_id: string | null;
  branch_name?: string | null;
  cost_center_id: string | null;
  department_name_ar: string | null;
  base_salary: number;
  housing_allowance: number;
  transport_allowance: number;
  other_allowance: number;
  overtime_hours: number;
  overtime_amount: number;
  bonuses_amount: number;
  gross_pay: number;
  absent_days: number;
  unpaid_leave_days: number;
  absence_deduction: number;
  manual_deductions: number;
  advances_deducted: number;
  social_insurance_employee: number;
  income_tax: number;
  total_deductions: number;
  net_pay: number;
  social_insurance_employer: number;
  notes: string | null;
}

export interface PayrollRunRecord {
  id: string;
  tenant_id: string;
  branch_id: string | null;
  branch_name?: string | null;
  fiscal_period_id: string;
  fiscal_period_name_ar?: string | null;
  run_number: string;
  period_month: string;
  pay_date: string;
  salary_expense_gl_account_id: string;
  employer_insurance_gl_account_id: string | null;
  payroll_payable_gl_account_id: string;
  deductions_payable_gl_account_id: string | null;
  advances_gl_account_id: string | null;
  payment_treasury_account_id: string | null;
  treasury_name_ar?: string | null;
  employees_count: number;
  total_gross: number;
  total_allowances: number;
  total_bonuses_overtime: number;
  total_deductions: number;
  total_advances_recovered: number;
  total_employer_insurance: number;
  total_net_pay: number;
  status: PayrollRunStatus;
  accrual_journal_entry_id: string | null;
  payment_journal_entry_id: string | null;
  reversal_journal_entry_id: string | null;
  notes: string | null;
  posted_at: string | null;
  paid_at: string | null;
  created_at: string;
  lines?: PayrollRunLineRecord[];
}
