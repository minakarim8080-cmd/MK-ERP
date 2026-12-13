export type BillingInterval = "monthly" | "quarterly" | "annual";

export type CustomerSubscriptionStatus =
  | "draft"
  | "active"
  | "paused"
  | "cancelled"
  | "expired";

export interface CustomerSubscriptionPlanRecord {
  id: string;
  tenant_id: string;
  code: string;
  name_ar: string;
  name_en: string | null;
  billing_interval: BillingInterval;
  unit_price: number;
  currency_code: string;
  tax_rate: number;
  service_item_id: string | null;
  revenue_gl_account_id: string | null;
  is_active: boolean;
  created_at: string;
}

export interface CustomerSubscriptionRecord {
  id: string;
  tenant_id: string;
  branch_id: string | null;
  branch_name?: string | null;
  subscription_number: string;
  customer_id: string;
  customer_name_ar?: string | null;
  plan_id: string | null;
  plan_name_ar?: string | null;
  title_ar: string;
  billing_interval: BillingInterval;
  qty: number;
  unit_price: number;
  tax_rate: number;
  currency_code: string;
  receivable_gl_account_id: string | null;
  revenue_gl_account_id: string | null;
  service_item_id: string | null;
  start_date: string;
  next_billing_date: string;
  end_date: string | null;
  auto_renew: boolean;
  status: CustomerSubscriptionStatus;
  last_billed_at: string | null;
  last_sales_invoice_id: string | null;
  total_invoiced_count: number;
  notes: string | null;
  created_at: string;
}

export interface ErpDocumentFolderRecord {
  id: string;
  tenant_id: string;
  name_ar: string;
  name_en: string | null;
  color: string;
  description: string | null;
  created_at: string;
}

export interface ErpDocumentRecord {
  id: string;
  tenant_id: string;
  branch_id: string | null;
  branch_name?: string | null;
  folder_id: string | null;
  folder_name_ar?: string | null;
  document_code: string;
  title_ar: string;
  file_name: string;
  mime_type: string;
  file_size_bytes: number;
  external_url: string | null;
  tags: string[];
  status: "active" | "archived";
  notes: string | null;
  created_at: string;
}

export type KnowledgeCategory =
  | "sop"
  | "finance_policy"
  | "hr_guide"
  | "sales_playbook"
  | "it_manual"
  | "general";

export interface KnowledgeArticleRecord {
  id: string;
  tenant_id: string;
  article_code: string;
  title_ar: string;
  category: KnowledgeCategory;
  summary: string | null;
  content_md: string;
  is_pinned: boolean;
  is_published: boolean;
  created_at: string;
  updated_at: string;
}

export type EsignStatus =
  | "pending"
  | "signed"
  | "declined"
  | "expired"
  | "cancelled";

export interface EsignRequestRecord {
  id: string;
  tenant_id: string;
  branch_id: string | null;
  request_number: string;
  document_title: string;
  document_body: string;
  document_url: string | null;
  linked_document_id: string | null;
  customer_id: string | null;
  customer_name_ar?: string | null;
  signer_name: string;
  signer_email: string | null;
  signer_phone: string | null;
  signer_role_title: string | null;
  public_token: string;
  status: EsignStatus;
  expires_at: string;
  signed_at: string | null;
  signature_typed_name: string | null;
  signature_svg_data: string | null;
  verification_hash: string | null;
  decline_reason: string | null;
  created_at: string;
}

export interface PublicEsignEnvelope {
  request_id: string;
  request_number: string;
  tenant_name: string;
  document_title: string;
  document_body: string;
  document_url: string | null;
  signer_name: string;
  signer_role_title: string | null;
  status: EsignStatus;
  expires_at: string;
  signed_at: string | null;
  signature_typed_name: string | null;
  signature_svg_data: string | null;
  verification_hash: string | null;
}

export type MaintenanceEquipmentCategory =
  | "production_line"
  | "vehicle"
  | "hvac_power"
  | "it_hardware"
  | "other";

export interface MaintenanceEquipmentRecord {
  id: string;
  tenant_id: string;
  branch_id: string | null;
  branch_name?: string | null;
  equipment_code: string;
  name_ar: string;
  category: MaintenanceEquipmentCategory;
  serial_number: string | null;
  fixed_asset_id: string | null;
  asset_name_ar?: string | null;
  work_center_id: string | null;
  work_center_name_ar?: string | null;
  maintenance_interval_days: number;
  last_maintenance_date: string | null;
  next_maintenance_date: string | null;
  status: "operational" | "under_maintenance" | "out_of_service";
  notes: string | null;
  created_at: string;
}

export interface MaintenanceRequestRecord {
  id: string;
  tenant_id: string;
  branch_id: string | null;
  branch_name?: string | null;
  request_number: string;
  equipment_id: string;
  equipment_code?: string | null;
  equipment_name_ar?: string | null;
  maintenance_type: "preventive" | "corrective" | "emergency";
  priority: "low" | "medium" | "high" | "critical";
  subject: string;
  description: string | null;
  assigned_employee_id: string | null;
  assigned_employee_name?: string | null;
  scheduled_date: string;
  completed_at: string | null;
  downtime_hours: number;
  spare_parts_cost: number;
  status: "new" | "in_progress" | "repaired" | "scrap";
  resolution_notes: string | null;
  created_at: string;
}

export interface QualityCheckRecord {
  id: string;
  tenant_id: string;
  branch_id: string | null;
  branch_name?: string | null;
  check_number: string;
  check_stage:
    | "incoming_shipment"
    | "in_process_mfg"
    | "final_product"
    | "return_inspection";
  item_id: string | null;
  item_name_ar?: string | null;
  item_sku?: string | null;
  warehouse_id: string | null;
  warehouse_name_ar?: string | null;
  reference_doc: string | null;
  sample_size: number;
  passed_qty: number;
  failed_qty: number;
  result: "pending" | "pass" | "conditional" | "fail";
  defect_category: string | null;
  corrective_action: string | null;
  inspector_employee_id: string | null;
  inspector_name_ar?: string | null;
  inspected_at: string | null;
  created_at: string;
}

export interface MarketingCampaignRecord {
  id: string;
  tenant_id: string;
  branch_id: string | null;
  branch_name?: string | null;
  campaign_code: string;
  name_ar: string;
  channel: "email" | "whatsapp" | "sms" | "social";
  target_segment:
    | "all_customers"
    | "vip_customers"
    | "crm_leads"
    | "inactive_customers";
  subject_or_headline: string | null;
  message_template: string;
  budget_amount: number;
  spent_amount: number;
  audience_count: number;
  sent_count: number;
  conversions_count: number;
  attributed_revenue: number;
  status: "draft" | "scheduled" | "running" | "completed" | "paused";
  launched_at: string | null;
  created_at: string;
}
