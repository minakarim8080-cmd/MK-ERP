export type RecurringTemplateKind = "journal_entry" | "sales_invoice";
export type RecurringFrequency = "weekly" | "monthly" | "quarterly" | "yearly";
export type RecurringTemplateStatus = "active" | "paused" | "completed";
export type RecurringExecutionStatus = "generated_draft" | "auto_posted" | "failed";

export interface RecurringTemplateRecord {
  id: string;
  tenant_id: string;
  branch_id: string;
  branch_name?: string | null;
  template_kind: RecurringTemplateKind;
  code: string;
  name_ar: string;
  name_en: string;
  frequency: RecurringFrequency;
  interval_count: number;
  start_date: string;
  next_run_date: string;
  end_date: string | null;
  auto_post: boolean;
  payload: Record<string, unknown>;
  status: RecurringTemplateStatus;
  runs_count: number;
  last_run_at: string | null;
  notes: string | null;
  created_at: string;
}

export interface RecurringExecutionLogRecord {
  id: string;
  tenant_id: string;
  template_id: string;
  template_code?: string | null;
  template_name_ar?: string | null;
  scheduled_date: string;
  executed_at: string;
  generated_document_type: RecurringTemplateKind;
  generated_document_id: string | null;
  status: RecurringExecutionStatus;
  error_message: string | null;
}
