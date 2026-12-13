export type BiWidgetType =
  | "revenue_vs_expenses_trend"
  | "sales_by_customer_top10"
  | "sales_by_item_top10"
  | "ar_ap_aging_summary"
  | "inventory_health_by_warehouse"
  | "crm_pipeline_funnel"
  | "hr_payroll_attendance_summary"
  | "field_reps_performance"
  | "branch_profitability_matrix"
  | "cash_treasury_distribution"
  | "support_sla_compliance"
  | "subscriptions_mrr_arr";

export interface BiDashboardRecord {
  id: string;
  tenant_id: string;
  owner_user_id: string | null;
  code: string;
  name_ar: string;
  name_en: string | null;
  description_ar: string | null;
  default_range: "7d" | "30d" | "90d" | "ytd" | "all";
  is_shared: boolean;
  is_default: boolean;
  created_at: string;
  updated_at: string;
}

export interface BiDashboardWidgetRecord {
  id: string;
  tenant_id: string;
  dashboard_id: string;
  widget_type: BiWidgetType;
  title_override_ar: string | null;
  col_span: 4 | 6 | 12;
  position_index: number;
  is_visible: boolean;
  config: Record<string, unknown>;
  created_at: string;
}

export interface BiMonthlyTrendPoint {
  month: string;
  sales_total: number;
  collected_total: number;
  purchases_total: number;
  expenses_total: number;
}

export interface BiTopCustomerRow {
  customer_id: string;
  code: string;
  name_ar: string;
  invoices_count: number;
  billed_total: number;
  paid_total: number;
  balance_due: number;
}

export interface BiTopItemRow {
  item_id: string;
  sku: string;
  name_ar: string;
  qty_sold: number;
  revenue_total: number;
  cogs_total: number;
  gross_profit: number;
  margin_pct: number;
}

export interface BiOverdueInvoiceRow {
  kind: "sales" | "purchase";
  invoice_id: string;
  invoice_number: string;
  party_name_ar: string;
  due_date: string;
  days_overdue: number;
  balance_due: number;
  href: string;
}

export interface BiRepLeaderboardRow {
  rep_id: string;
  rep_code: string;
  display_name_ar: string;
  current_shift_status: "off_duty" | "active_shift" | "on_visit" | "break";
  daily_visit_target: number;
  total_visits: number;
  completed_visits: number;
  compliant_visits: number;
  breach_visits: number;
  collected_total: number;
}

export interface BiAnalyticsDataset {
  from_date: string;
  to_date: string;
  monthly_trend: BiMonthlyTrendPoint[];
  top_customers: BiTopCustomerRow[];
  top_items: BiTopItemRow[];
  overdue_summary: {
    ar_overdue_count: number;
    ar_overdue_total: number;
    ap_overdue_count: number;
    ap_overdue_total: number;
    items: BiOverdueInvoiceRow[];
  };
  crm_funnel: {
    total_leads: number;
    converted_leads: number;
    open_opportunities: number;
    pipeline_value: number;
    won_value: number;
    stages: Array<{
      stage_name_ar: string;
      opps_count: number;
      stage_value: number;
    }>;
  };
  hr_ops_summary: {
    active_employees: number;
    monthly_payroll_commitment: number;
    open_tickets: number;
    breached_tickets: number;
    active_subscriptions: number;
    mrr_total: number;
  };
  field_ops_summary: {
    total_reps: number;
    active_shift_reps: number;
    total_visits: number;
    completed_visits: number;
    geofence_compliant_visits: number;
    geofence_breach_visits: number;
    total_collected_amount: number;
    reps_leaderboard: BiRepLeaderboardRow[];
  };
}

export type AlertRuleCode =
  | "low_stock"
  | "overdue_receivables"
  | "overdue_payables"
  | "pending_approvals"
  | "subscription_renewal_due"
  | "maintenance_due"
  | "sla_breach"
  | "high_expense"
  | "rep_geofence_breach";

export interface TenantAlertRuleRecord {
  id: string;
  tenant_id: string;
  rule_code: AlertRuleCode;
  name_ar: string;
  description_ar: string | null;
  category: string;
  severity: "info" | "success" | "warning" | "critical";
  is_enabled: boolean;
  threshold_value: number;
  lead_days: number;
  cooldown_hours: number;
  notify_channels: string[];
  last_evaluated_at: string | null;
  last_triggered_count: number;
  updated_at: string;
}

export type SmartReminderScope =
  | "general"
  | "accounting"
  | "sales"
  | "purchases"
  | "inventory"
  | "crm"
  | "treasury"
  | "hr"
  | "projects"
  | "support"
  | "field_ops";

export interface SmartReminderRecord {
  id: string;
  tenant_id: string;
  branch_id: string | null;
  created_by: string | null;
  assigned_user_id: string | null;
  assigned_user_name?: string | null;
  title_ar: string;
  notes: string | null;
  module_scope: SmartReminderScope;
  priority: "low" | "normal" | "high" | "urgent";
  remind_at: string;
  recurrence: "none" | "daily" | "weekly" | "monthly";
  status: "pending" | "snoozed" | "completed" | "cancelled";
  snoozed_until: string | null;
  action_href: string | null;
  last_notified_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface UserNotificationPreferenceRecord {
  id?: string;
  tenant_id: string;
  user_id: string;
  min_severity: "all" | "warning_and_critical" | "critical_only";
  muted_categories: string[];
  quiet_hours_enabled: boolean;
  quiet_hours_start: string;
  quiet_hours_end: string;
  browser_push_enabled: boolean;
  auto_scan_on_open: boolean;
  updated_at?: string;
}

export interface SmartAlertEvaluationSummary {
  evaluated_rules: number;
  generated_notifications: number;
  due_reminders_promoted: number;
}

export interface FieldTrackingSettingsRecord {
  tenant_id: string;
  is_tracking_enabled: boolean;
  require_gps_for_check_in: boolean;
  geofence_radius_meters: number;
  block_out_of_range_check_in: boolean;
  max_acceptable_accuracy_meters: number;
  ping_interval_seconds: number;
  stale_offline_minutes: number;
  workday_start_time: string;
  workday_end_time: string;
  track_only_during_shift: boolean;
  auto_alert_on_geofence_breach: boolean;
  retain_ping_history_days: number;
  updated_at?: string;
}

export interface FieldRepProfileRecord {
  id: string;
  tenant_id: string;
  branch_id: string | null;
  branch_name?: string | null;
  user_id: string | null;
  employee_id: string | null;
  rep_code: string;
  display_name_ar: string;
  phone: string | null;
  vehicle_type: "car" | "motorcycle" | "van" | "foot";
  plate_number: string | null;
  assigned_region_ar: string | null;
  daily_visit_target: number;
  current_shift_status: "off_duty" | "active_shift" | "on_visit" | "break";
  shift_started_at: string | null;
  last_latitude: number | null;
  last_longitude: number | null;
  last_accuracy_m: number | null;
  last_speed_kmh: number | null;
  last_heading_deg: number | null;
  last_battery_pct: number | null;
  last_ping_at: string | null;
  last_known_label: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface FieldRepVisitRecord {
  id: string;
  tenant_id: string;
  branch_id: string | null;
  visit_number: string;
  rep_id: string;
  rep_code?: string | null;
  rep_name_ar?: string | null;
  customer_id: string;
  customer_code?: string | null;
  customer_name_ar?: string | null;
  customer_city?: string | null;
  planned_date: string;
  visit_purpose: "sales_order" | "collection" | "merchandising" | "support" | "discovery";
  status: "planned" | "in_progress" | "completed" | "missed" | "cancelled";
  target_latitude: number | null;
  target_longitude: number | null;
  allowed_radius_m: number | null;
  check_in_at: string | null;
  check_in_lat: number | null;
  check_in_lng: number | null;
  check_in_accuracy_m: number | null;
  check_in_distance_m: number | null;
  is_within_geofence: boolean | null;
  gps_source: "browser_gps" | "manual_override";
  geofence_override_reason: string | null;
  check_out_at: string | null;
  check_out_lat: number | null;
  check_out_lng: number | null;
  duration_minutes: number | null;
  outcome:
    | "order_placed"
    | "payment_collected"
    | "follow_up_needed"
    | "customer_absent"
    | "rejected"
    | null;
  collected_amount: number;
  linked_sales_invoice_id: string | null;
  notes: string | null;
  outcome_notes: string | null;
  created_at: string;
}

export interface FieldRepLocationPingRecord {
  id: string;
  tenant_id: string;
  branch_id: string | null;
  rep_id: string;
  visit_id: string | null;
  event_type: "shift_start" | "live_ping" | "visit_check_in" | "visit_check_out" | "shift_end";
  latitude: number;
  longitude: number;
  accuracy_m: number | null;
  speed_kmh: number | null;
  heading_deg: number | null;
  battery_pct: number | null;
  distance_from_target_m: number | null;
  is_within_geofence: boolean | null;
  gps_source: "browser_gps" | "manual_override";
  notes: string | null;
  recorded_at: string;
}

export interface CustomerGeoRecord {
  id: string;
  code: string;
  name_ar: string;
  phone: string | null;
  city: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  geofence_radius_override_m: number | null;
  geo_updated_at: string | null;
}

export interface TenantMemberOption {
  user_id: string;
  full_name: string;
  email: string;
}
