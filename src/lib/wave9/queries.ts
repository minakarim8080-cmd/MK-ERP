import "server-only";

import { getEmployees } from "@/lib/expenses/queries";
import { getInventoryValuationReport } from "@/lib/inventory/queries";
import {
  getBranchComparisonReport,
  getExecutiveDashboardKpis,
} from "@/lib/reports/queries";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getDailyCashPosition } from "@/lib/treasury/queries";
import type {
  BiAnalyticsDataset,
  BiDashboardRecord,
  BiDashboardWidgetRecord,
  BranchComparisonRow,
  BranchRecord,
  CustomerGeoRecord,
  DailyCashPositionRow,
  EmployeeRecord,
  ExecutiveDashboardKpis,
  FieldRepLocationPingRecord,
  FieldRepProfileRecord,
  FieldRepVisitRecord,
  FieldTrackingSettingsRecord,
  InventoryValuationRow,
  NotificationRecord,
  SalesInvoiceRecord,
  SmartReminderRecord,
  TenantAlertRuleRecord,
  TenantMemberOption,
  UserNotificationPreferenceRecord,
} from "@/types";

function unwrap<T>(val: T | T[] | null | undefined): T | null {
  if (!val) return null;
  return Array.isArray(val) ? (val[0] ?? null) : val;
}

function isMissingWave9Schema(
  error: { code?: string; message?: string } | null | undefined
): boolean {
  if (!error) return false;
  return (
    error.code === "42P01" ||
    error.code === "42883" ||
    error.code === "42703" ||
    error.code === "PGRST205" ||
    error.code === "PGRST202" ||
    error.message?.includes("does not exist") === true ||
    error.message?.includes("Could not find") === true
  );
}

const EMPTY_BI_DATASET: BiAnalyticsDataset = {
  from_date: "",
  to_date: "",
  monthly_trend: [],
  top_customers: [],
  top_items: [],
  overdue_summary: {
    ar_overdue_count: 0,
    ar_overdue_total: 0,
    ap_overdue_count: 0,
    ap_overdue_total: 0,
    items: [],
  },
  crm_funnel: {
    total_leads: 0,
    converted_leads: 0,
    open_opportunities: 0,
    pipeline_value: 0,
    won_value: 0,
    stages: [],
  },
  hr_ops_summary: {
    active_employees: 0,
    monthly_payroll_commitment: 0,
    open_tickets: 0,
    breached_tickets: 0,
    active_subscriptions: 0,
    mrr_total: 0,
  },
  field_ops_summary: {
    total_reps: 0,
    active_shift_reps: 0,
    total_visits: 0,
    completed_visits: 0,
    geofence_compliant_visits: 0,
    geofence_breach_visits: 0,
    total_collected_amount: 0,
    reps_leaderboard: [],
  },
};

export async function getBiAnalyticsWorkbenchData(
  tenantId: string,
  fromDate: string,
  toDate: string,
  branchId: string | "all" = "all"
): Promise<{
  migrationReady: boolean;
  dashboards: BiDashboardRecord[];
  widgets: BiDashboardWidgetRecord[];
  dataset: BiAnalyticsDataset;
  kpis: ExecutiveDashboardKpis;
  branchesComparison: BranchComparisonRow[];
  cashPosition: DailyCashPositionRow[];
  inventoryValuation: InventoryValuationRow[];
}> {
  const supabase = await createSupabaseServerClient();
  const branchParam = branchId !== "all" ? branchId : null;

  const [
    dashRes,
    widgetsRes,
    datasetRes,
    kpis,
    branchesComparison,
    cashPosition,
    inventoryValuation,
  ] = await Promise.all([
    supabase
      .from("bi_dashboards")
      .select("*")
      .eq("tenant_id", tenantId)
      .order("is_default", { ascending: false })
      .order("created_at", { ascending: true }),
    supabase
      .from("bi_dashboard_widgets")
      .select("*")
      .eq("tenant_id", tenantId)
      .eq("is_visible", true)
      .order("position_index", { ascending: true }),
    supabase.rpc("get_bi_analytics_dataset", {
      p_tenant_id: tenantId,
      p_from_date: fromDate,
      p_to_date: toDate,
      p_branch_id: branchParam,
    }),
    getExecutiveDashboardKpis(tenantId, branchId),
    getBranchComparisonReport(tenantId, fromDate, toDate),
    getDailyCashPosition(tenantId, { branchId: branchParam }),
    getInventoryValuationReport(tenantId, null, branchId),
  ]);

  if (isMissingWave9Schema(dashRes.error) || isMissingWave9Schema(datasetRes.error)) {
    return {
      migrationReady: false,
      dashboards: [],
      widgets: [],
      dataset: { ...EMPTY_BI_DATASET, from_date: fromDate, to_date: toDate },
      kpis,
      branchesComparison,
      cashPosition,
      inventoryValuation,
    };
  }

  const rawDataset = (datasetRes.data as BiAnalyticsDataset | null) ?? EMPTY_BI_DATASET;

  return {
    migrationReady: true,
    dashboards: (dashRes.data ?? []) as BiDashboardRecord[],
    widgets: (widgetsRes.data ?? []) as BiDashboardWidgetRecord[],
    dataset: {
      ...EMPTY_BI_DATASET,
      ...rawDataset,
      from_date: rawDataset.from_date || fromDate,
      to_date: rawDataset.to_date || toDate,
    },
    kpis,
    branchesComparison,
    cashPosition,
    inventoryValuation,
  };
}

export async function getAlertsRemindersWorkbenchData(
  tenantId: string,
  userId: string
): Promise<{
  migrationReady: boolean;
  notifications: NotificationRecord[];
  rules: TenantAlertRuleRecord[];
  reminders: SmartReminderRecord[];
  preferences: UserNotificationPreferenceRecord;
  members: TenantMemberOption[];
}> {
  const supabase = await createSupabaseServerClient();

  const [notifRes, rulesRes, remRes, prefRes, memRes] = await Promise.all([
    supabase
      .from("notifications")
      .select(
        "id, tenant_id, recipient_user_id, branch_id, category, severity, title_ar, title_en, body_ar, body_en, action_href, dedup_key, snoozed_until, rule_code, is_read, read_at, created_at"
      )
      .eq("tenant_id", tenantId)
      .order("created_at", { ascending: false })
      .limit(120),
    supabase
      .from("tenant_alert_rules")
      .select("*")
      .eq("tenant_id", tenantId)
      .order("rule_code", { ascending: true }),
    supabase
      .from("smart_reminders")
      .select("*")
      .eq("tenant_id", tenantId)
      .order("remind_at", { ascending: true })
      .limit(150),
    supabase
      .from("user_notification_preferences")
      .select("*")
      .eq("tenant_id", tenantId)
      .eq("user_id", userId)
      .maybeSingle(),
    supabase
      .from("memberships")
      .select("user_id, profiles(full_name, email)")
      .eq("tenant_id", tenantId)
      .eq("status", "active"),
  ]);

  const defaultPref: UserNotificationPreferenceRecord = {
    tenant_id: tenantId,
    user_id: userId,
    min_severity: "all",
    muted_categories: [],
    quiet_hours_enabled: false,
    quiet_hours_start: "22:00",
    quiet_hours_end: "07:00",
    browser_push_enabled: false,
    auto_scan_on_open: true,
  };

  if (
    isMissingWave9Schema(rulesRes.error) ||
    isMissingWave9Schema(remRes.error) ||
    isMissingWave9Schema(notifRes.error)
  ) {
    return {
      migrationReady: false,
      notifications: [],
      rules: [],
      reminders: [],
      preferences: defaultPref,
      members: [],
    };
  }

  const members: TenantMemberOption[] = (
    (memRes.data ?? []) as Array<Record<string, unknown>>
  ).map((row) => {
    const p = unwrap(
      row.profiles as
        | { full_name?: string; email?: string }
        | Array<{ full_name?: string; email?: string }>
        | null
    );
    return {
      user_id: String(row.user_id),
      full_name: p?.full_name || p?.email || "عضو",
      email: p?.email || "",
    };
  });

  const memberMap = new Map(members.map((m) => [m.user_id, m.full_name]));

  const rules: TenantAlertRuleRecord[] = (
    (rulesRes.data ?? []) as Array<Record<string, unknown>>
  ).map((r) => ({
    ...(r as unknown as TenantAlertRuleRecord),
    threshold_value: Number(r.threshold_value ?? 0),
    lead_days: Number(r.lead_days ?? 0),
    cooldown_hours: Number(r.cooldown_hours ?? 24),
    last_triggered_count: Number(r.last_triggered_count ?? 0),
    notify_channels: Array.isArray(r.notify_channels)
      ? (r.notify_channels as string[])
      : ["in_app"],
  }));

  const reminders: SmartReminderRecord[] = (
    (remRes.data ?? []) as Array<Record<string, unknown>>
  ).map((r) => ({
    ...(r as unknown as SmartReminderRecord),
    assigned_user_name: r.assigned_user_id
      ? (memberMap.get(String(r.assigned_user_id)) ?? null)
      : null,
  }));

  return {
    migrationReady: true,
    notifications: (notifRes.data ?? []) as NotificationRecord[],
    rules,
    reminders,
    preferences: (prefRes.data as UserNotificationPreferenceRecord | null) ?? defaultPref,
    members,
  };
}

export async function getFieldOpsWorkbenchData(
  tenantId: string,
  branchId: string | "all" = "all"
): Promise<{
  migrationReady: boolean;
  settings: FieldTrackingSettingsRecord;
  reps: FieldRepProfileRecord[];
  visits: FieldRepVisitRecord[];
  pings: FieldRepLocationPingRecord[];
  customers: CustomerGeoRecord[];
  employees: EmployeeRecord[];
  branches: BranchRecord[];
  members: TenantMemberOption[];
  recentSalesInvoices: Array<Pick<SalesInvoiceRecord, "id" | "invoice_number" | "customer_id" | "grand_total">>;
}> {
  const supabase = await createSupabaseServerClient();

  const defaultSettings: FieldTrackingSettingsRecord = {
    tenant_id: tenantId,
    is_tracking_enabled: true,
    require_gps_for_check_in: true,
    geofence_radius_meters: 250,
    block_out_of_range_check_in: false,
    max_acceptable_accuracy_meters: 150,
    ping_interval_seconds: 60,
    stale_offline_minutes: 30,
    workday_start_time: "08:30",
    workday_end_time: "18:00",
    track_only_during_shift: true,
    auto_alert_on_geofence_breach: true,
    retain_ping_history_days: 90,
  };

  let repsQuery = supabase
    .from("field_rep_profiles")
    .select("*, branches(name, name_ar)")
    .eq("tenant_id", tenantId)
    .order("rep_code", { ascending: true });

  let visitsQuery = supabase
    .from("field_rep_visits")
    .select(
      "*, field_rep_profiles(rep_code, display_name_ar), customers(code, name_ar, city)"
    )
    .eq("tenant_id", tenantId)
    .order("planned_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(200);

  if (branchId !== "all") {
    repsQuery = repsQuery.or(`branch_id.eq.${branchId},branch_id.is.null`);
    visitsQuery = visitsQuery.or(`branch_id.eq.${branchId},branch_id.is.null`);
  }

  const [
    settingsRes,
    repsRes,
    visitsRes,
    pingsRes,
    custRes,
    employees,
    branchesRes,
    memRes,
    invRes,
  ] = await Promise.all([
    supabase
      .from("field_tracking_settings")
      .select("*")
      .eq("tenant_id", tenantId)
      .maybeSingle(),
    repsQuery,
    visitsQuery,
    supabase
      .from("field_rep_location_pings")
      .select("*")
      .eq("tenant_id", tenantId)
      .order("recorded_at", { ascending: false })
      .limit(250),
    supabase
      .from("customers")
      .select(
        "id, code, name_ar, phone, city, address, latitude, longitude, geofence_radius_override_m, geo_updated_at"
      )
      .eq("tenant_id", tenantId)
      .eq("is_active", true)
      .order("code", { ascending: true }),
    getEmployees(tenantId, branchId),
    supabase
      .from("branches")
      .select("id, tenant_id, legal_entity_id, code, name, name_ar, location, phone, is_headquarters, is_active, created_at")
      .eq("tenant_id", tenantId)
      .eq("is_active", true)
      .order("is_headquarters", { ascending: false }),
    supabase
      .from("memberships")
      .select("user_id, profiles(full_name, email)")
      .eq("tenant_id", tenantId)
      .eq("status", "active"),
    supabase
      .from("sales_invoices")
      .select("id, invoice_number, customer_id, grand_total")
      .eq("tenant_id", tenantId)
      .eq("status", "posted")
      .eq("document_type", "invoice")
      .order("invoice_date", { ascending: false })
      .limit(80),
  ]);

  if (
    isMissingWave9Schema(settingsRes.error) ||
    isMissingWave9Schema(repsRes.error) ||
    isMissingWave9Schema(custRes.error)
  ) {
    return {
      migrationReady: false,
      settings: defaultSettings,
      reps: [],
      visits: [],
      pings: [],
      customers: [],
      employees: [],
      branches: [],
      members: [],
      recentSalesInvoices: [],
    };
  }

  const reps: FieldRepProfileRecord[] = (
    (repsRes.data ?? []) as Array<Record<string, unknown>>
  ).map((row) => {
    const br = unwrap(
      row.branches as
        | { name?: string; name_ar?: string }
        | Array<{ name?: string; name_ar?: string }>
        | null
    );
    return {
      ...(row as unknown as FieldRepProfileRecord),
      branch_name: br?.name_ar || br?.name || null,
      daily_visit_target: Number(row.daily_visit_target ?? 8),
      last_latitude: row.last_latitude != null ? Number(row.last_latitude) : null,
      last_longitude: row.last_longitude != null ? Number(row.last_longitude) : null,
      last_accuracy_m: row.last_accuracy_m != null ? Number(row.last_accuracy_m) : null,
      last_speed_kmh: row.last_speed_kmh != null ? Number(row.last_speed_kmh) : null,
      last_heading_deg: row.last_heading_deg != null ? Number(row.last_heading_deg) : null,
      last_battery_pct: row.last_battery_pct != null ? Number(row.last_battery_pct) : null,
    };
  });

  const visits: FieldRepVisitRecord[] = (
    (visitsRes.data ?? []) as Array<Record<string, unknown>>
  ).map((row) => {
    const rep = unwrap(
      row.field_rep_profiles as
        | { rep_code?: string; display_name_ar?: string }
        | Array<{ rep_code?: string; display_name_ar?: string }>
        | null
    );
    const cust = unwrap(
      row.customers as
        | { code?: string; name_ar?: string; city?: string }
        | Array<{ code?: string; name_ar?: string; city?: string }>
        | null
    );
    return {
      ...(row as unknown as FieldRepVisitRecord),
      rep_code: rep?.rep_code ?? null,
      rep_name_ar: rep?.display_name_ar ?? "—",
      customer_code: cust?.code ?? null,
      customer_name_ar: cust?.name_ar ?? "—",
      customer_city: cust?.city ?? null,
      target_latitude: row.target_latitude != null ? Number(row.target_latitude) : null,
      target_longitude: row.target_longitude != null ? Number(row.target_longitude) : null,
      allowed_radius_m: row.allowed_radius_m != null ? Number(row.allowed_radius_m) : null,
      check_in_lat: row.check_in_lat != null ? Number(row.check_in_lat) : null,
      check_in_lng: row.check_in_lng != null ? Number(row.check_in_lng) : null,
      check_in_accuracy_m: row.check_in_accuracy_m != null ? Number(row.check_in_accuracy_m) : null,
      check_in_distance_m: row.check_in_distance_m != null ? Number(row.check_in_distance_m) : null,
      check_out_lat: row.check_out_lat != null ? Number(row.check_out_lat) : null,
      check_out_lng: row.check_out_lng != null ? Number(row.check_out_lng) : null,
      duration_minutes: row.duration_minutes != null ? Number(row.duration_minutes) : null,
      collected_amount: Number(row.collected_amount ?? 0),
    };
  });

  const pings: FieldRepLocationPingRecord[] = (
    (pingsRes.data ?? []) as Array<Record<string, unknown>>
  ).map((row) => ({
    ...(row as unknown as FieldRepLocationPingRecord),
    latitude: Number(row.latitude),
    longitude: Number(row.longitude),
    accuracy_m: row.accuracy_m != null ? Number(row.accuracy_m) : null,
    speed_kmh: row.speed_kmh != null ? Number(row.speed_kmh) : null,
    heading_deg: row.heading_deg != null ? Number(row.heading_deg) : null,
    battery_pct: row.battery_pct != null ? Number(row.battery_pct) : null,
    distance_from_target_m:
      row.distance_from_target_m != null ? Number(row.distance_from_target_m) : null,
  }));

  const customers: CustomerGeoRecord[] = (
    (custRes.data ?? []) as Array<Record<string, unknown>>
  ).map((row) => ({
    id: String(row.id),
    code: String(row.code),
    name_ar: String(row.name_ar),
    phone: row.phone ? String(row.phone) : null,
    city: row.city ? String(row.city) : null,
    address: row.address ? String(row.address) : null,
    latitude: row.latitude != null ? Number(row.latitude) : null,
    longitude: row.longitude != null ? Number(row.longitude) : null,
    geofence_radius_override_m:
      row.geofence_radius_override_m != null
        ? Number(row.geofence_radius_override_m)
        : null,
    geo_updated_at: row.geo_updated_at ? String(row.geo_updated_at) : null,
  }));

  const members: TenantMemberOption[] = (
    (memRes.data ?? []) as Array<Record<string, unknown>>
  ).map((row) => {
    const p = unwrap(
      row.profiles as
        | { full_name?: string; email?: string }
        | Array<{ full_name?: string; email?: string }>
        | null
    );
    return {
      user_id: String(row.user_id),
      full_name: p?.full_name || p?.email || "عضو",
      email: p?.email || "",
    };
  });

  const s = (settingsRes.data as Record<string, unknown> | null) ?? null;
  const settings: FieldTrackingSettingsRecord = s
    ? {
        tenant_id: String(s.tenant_id),
        is_tracking_enabled: Boolean(s.is_tracking_enabled),
        require_gps_for_check_in: Boolean(s.require_gps_for_check_in),
        geofence_radius_meters: Number(s.geofence_radius_meters ?? 250),
        block_out_of_range_check_in: Boolean(s.block_out_of_range_check_in),
        max_acceptable_accuracy_meters: Number(s.max_acceptable_accuracy_meters ?? 150),
        ping_interval_seconds: Number(s.ping_interval_seconds ?? 60),
        stale_offline_minutes: Number(s.stale_offline_minutes ?? 30),
        workday_start_time: String(s.workday_start_time ?? "08:30").slice(0, 5),
        workday_end_time: String(s.workday_end_time ?? "18:00").slice(0, 5),
        track_only_during_shift: Boolean(s.track_only_during_shift),
        auto_alert_on_geofence_breach: Boolean(s.auto_alert_on_geofence_breach),
        retain_ping_history_days: Number(s.retain_ping_history_days ?? 90),
        updated_at: s.updated_at ? String(s.updated_at) : undefined,
      }
    : defaultSettings;

  return {
    migrationReady: true,
    settings,
    reps,
    visits,
    pings,
    customers,
    employees,
    branches: (branchesRes.data ?? []) as BranchRecord[],
    members,
    recentSalesInvoices: (
      (invRes.data ?? []) as Array<Record<string, unknown>>
    ).map((i) => ({
      id: String(i.id),
      invoice_number: i.invoice_number ? String(i.invoice_number) : null,
      customer_id: String(i.customer_id),
      grand_total: Number(i.grand_total ?? 0),
    })),
  };
}
