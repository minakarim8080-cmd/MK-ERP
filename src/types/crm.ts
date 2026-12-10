export type CrmLeadSource =
  | "direct"
  | "website"
  | "referral"
  | "social"
  | "campaign"
  | "whatsapp"
  | "exhibition"
  | "other";

export type CrmLeadStatus =
  | "new"
  | "contacted"
  | "qualified"
  | "converted"
  | "disqualified";

export type CrmOpportunityStatus = "open" | "won" | "lost";

export type CrmActivityType =
  | "call"
  | "meeting"
  | "task"
  | "email"
  | "follow_up"
  | "note";

export type CrmActivityStatus = "open" | "done" | "cancelled";

export interface CrmPipelineRecord {
  id: string;
  tenant_id: string;
  name_ar: string;
  name_en: string;
  is_default: boolean;
  is_active: boolean;
  created_at: string;
}

export interface CrmStageRecord {
  id: string;
  tenant_id: string;
  pipeline_id: string;
  code: string;
  name_ar: string;
  name_en: string;
  sort_order: number;
  win_probability: number;
  is_won: boolean;
  is_lost: boolean;
  color_token: string;
}

export interface CrmLeadRecord {
  id: string;
  tenant_id: string;
  branch_id: string | null;
  lead_code: string;
  full_name: string;
  company_name: string | null;
  email: string | null;
  phone: string | null;
  source: CrmLeadSource;
  score: number;
  status: CrmLeadStatus;
  expected_value: number;
  assigned_to: string | null;
  notes: string | null;
  tags: string[];
  converted_customer_id: string | null;
  converted_opportunity_id: string | null;
  converted_at: string | null;
  created_at: string;
}

export interface CrmOpportunityRecord {
  id: string;
  tenant_id: string;
  branch_id: string | null;
  pipeline_id: string;
  stage_id: string;
  customer_id: string | null;
  lead_id: string | null;
  title: string;
  expected_revenue: number;
  probability: number;
  expected_close_date: string | null;
  owner_user_id: string | null;
  status: CrmOpportunityStatus;
  lost_reason: string | null;
  notes: string | null;
  created_at: string;
  stage_name_ar?: string | null;
  customer_name_ar?: string | null;
  branch_name_ar?: string | null;
}

export interface CrmActivityRecord {
  id: string;
  tenant_id: string;
  branch_id: string | null;
  activity_type: CrmActivityType;
  subject: string;
  description: string | null;
  due_date: string | null;
  status: CrmActivityStatus;
  lead_id: string | null;
  opportunity_id: string | null;
  customer_id: string | null;
  completed_at: string | null;
  created_at: string;
}

export interface CrmPipelineSummary {
  total_leads: number;
  qualified_leads: number;
  converted_leads: number;
  open_opportunities_count: number;
  total_pipeline_value: number;
  weighted_forecast_value: number;
  won_value: number;
  won_count: number;
  lost_count: number;
  conversion_rate: number;
  overdue_activities_count: number;
  stage_breakdown: Array<{
    stage_id: string;
    code: string;
    name_ar: string;
    name_en: string;
    sort_order: number;
    win_probability: number;
    opportunities_count: number;
    total_value: number;
  }>;
}
