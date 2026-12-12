import type { InvoicePaymentStatus } from "./commercial";

export interface InvoicePaymentAllocationRecord {
  id: string;
  tenant_id: string;
  invoice_kind: "sales" | "purchase";
  sales_invoice_id: string | null;
  purchase_invoice_id: string | null;
  treasury_voucher_id: string;
  allocated_amount: number;
  allocation_date: string;
  notes: string | null;
  created_at: string;
  voucher_number: string | null;
  voucher_status: string | null;
  journal_entry_id: string | null;
  treasury_account_name: string | null;
}

export interface InvoiceSettlementSummary {
  paid_amount: number;
  balance_due: number;
  payment_status: InvoicePaymentStatus;
  allocations: InvoicePaymentAllocationRecord[];
}

export type ErpProjectStatus =
  | "planning"
  | "active"
  | "on_hold"
  | "completed"
  | "cancelled";

export type ErpProjectBillingMode =
  | "fixed_fee"
  | "time_and_materials"
  | "internal";

export interface ErpProjectRecord {
  id: string;
  tenant_id: string;
  branch_id: string;
  branch_name: string | null;
  customer_id: string | null;
  customer_name_ar: string | null;
  cost_center_id: string | null;
  cost_center_name_ar: string | null;
  manager_employee_id: string | null;
  manager_name_ar: string | null;
  code: string;
  name_ar: string;
  name_en: string;
  billing_mode: ErpProjectBillingMode;
  budget_amount: number;
  hourly_bill_rate: number;
  start_date: string;
  end_date: string | null;
  status: ErpProjectStatus;
  notes: string | null;
  total_hours_logged: number;
  unbilled_billable_hours: number;
  total_labor_cost: number;
  unbilled_billable_amount: number;
  created_at: string;
}

export type ErpProjectTaskStage = "todo" | "in_progress" | "review" | "done";
export type ErpTaskPriority = "low" | "medium" | "high" | "urgent";

export interface ErpProjectTaskRecord {
  id: string;
  tenant_id: string;
  project_id: string;
  project_code: string | null;
  project_name_ar: string | null;
  assigned_employee_id: string | null;
  assigned_employee_name: string | null;
  title_ar: string;
  title_en: string;
  stage: ErpProjectTaskStage;
  priority: ErpTaskPriority;
  estimated_hours: number;
  due_date: string | null;
  created_at: string;
}

export interface ErpProjectTimesheetRecord {
  id: string;
  tenant_id: string;
  project_id: string;
  project_code: string | null;
  project_name_ar: string | null;
  task_id: string | null;
  task_title_ar: string | null;
  employee_id: string;
  employee_name_ar: string | null;
  work_date: string;
  hours: number;
  hourly_cost_rate: number;
  hourly_bill_rate: number;
  is_billable: boolean;
  billed_sales_invoice_id: string | null;
  notes: string | null;
  created_at: string;
}

export type SupportTicketCategory =
  | "technical"
  | "billing"
  | "delivery"
  | "inquiry"
  | "complaint";

export type SupportTicketPriority = "low" | "medium" | "high" | "urgent";

export type SupportTicketStatus =
  | "open"
  | "in_progress"
  | "waiting_customer"
  | "resolved"
  | "closed";

export interface SupportTicketRecord {
  id: string;
  tenant_id: string;
  branch_id: string | null;
  branch_name: string | null;
  customer_id: string | null;
  customer_name_ar: string | null;
  project_id: string | null;
  project_name_ar: string | null;
  assigned_employee_id: string | null;
  assigned_employee_name: string | null;
  ticket_number: string;
  subject: string;
  description: string | null;
  category: SupportTicketCategory;
  priority: SupportTicketPriority;
  status: SupportTicketStatus;
  sla_due_at: string;
  resolved_at: string | null;
  resolution_notes: string | null;
  is_sla_breached: boolean;
  created_at: string;
}
