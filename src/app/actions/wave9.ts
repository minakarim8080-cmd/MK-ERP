"use server";

import { revalidatePath } from "next/cache";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  AlertRuleCode,
  BiDashboardRecord,
  BiDashboardWidgetRecord,
  BiWidgetType,
  FieldRepProfileRecord,
  FieldRepVisitRecord,
  FieldTrackingSettingsRecord,
  SmartAlertEvaluationSummary,
  SmartReminderRecord,
  SmartReminderScope,
  TenantAlertRuleRecord,
  UserNotificationPreferenceRecord,
} from "@/types";

export interface Wave9ActionResult<T = undefined> {
  status: "success" | "error";
  message: string;
  data?: T;
}

// =============================================================================
// 1. BI Dashboards & Custom Widgets
// =============================================================================
export async function upsertBiDashboardAction(input: {
  dashboardId?: string | null;
  nameAr: string;
  nameEn?: string | null;
  descriptionAr?: string | null;
  defaultRange?: "7d" | "30d" | "90d" | "ytd" | "all";
  isShared?: boolean;
  isDefault?: boolean;
}): Promise<Wave9ActionResult<BiDashboardRecord>> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!ctx.isTenantWritable) {
    return { status: "error", message: "اشتراك الشركة غير قابل للكتابة حاليًا." };
  }
  if (!hasTenantPermission(ctx, "analytics.manage")) {
    return { status: "error", message: "ليست لديك صلاحية إدارة لوحات BI (analytics.manage)." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("upsert_bi_dashboard", {
    p_tenant_id: ctx.activeTenant.id,
    p_dashboard_id: input.dashboardId || null,
    p_name_ar: input.nameAr,
    p_name_en: input.nameEn || null,
    p_description_ar: input.descriptionAr || null,
    p_default_range: input.defaultRange || "ytd",
    p_is_shared: input.isShared ?? true,
    p_is_default: input.isDefault ?? false,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/analytics");
  return {
    status: "success",
    message: "تم حفظ لوحة BI المخصصة بنجاح.",
    data: data as BiDashboardRecord,
  };
}

export async function saveBiWidgetAction(input: {
  dashboardId: string;
  widgetId?: string | null;
  widgetType: BiWidgetType;
  titleOverrideAr?: string | null;
  colSpan: 4 | 6 | 12;
  positionIndex?: number | null;
}): Promise<Wave9ActionResult<BiDashboardWidgetRecord>> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!hasTenantPermission(ctx, "analytics.manage")) {
    return { status: "error", message: "ليست لديك صلاحية تعديل مؤشرات BI." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("save_bi_dashboard_widget", {
    p_tenant_id: ctx.activeTenant.id,
    p_dashboard_id: input.dashboardId,
    p_widget_id: input.widgetId || null,
    p_widget_type: input.widgetType,
    p_title_override_ar: input.titleOverrideAr || null,
    p_col_span: input.colSpan,
    p_position_index: input.positionIndex ?? null,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/analytics");
  return {
    status: "success",
    message: "تم تحديث مؤشر لوحة القيادة بنجاح.",
    data: data as BiDashboardWidgetRecord,
  };
}

export async function removeBiWidgetAction(
  widgetId: string
): Promise<Wave9ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!hasTenantPermission(ctx, "analytics.manage")) {
    return { status: "error", message: "ليست لديك صلاحية حذف المؤشرات." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("remove_bi_dashboard_widget", {
    p_widget_id: widgetId,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/analytics");
  return { status: "success", message: "تمت إزالة المؤشر من اللوحة." };
}

// =============================================================================
// 2. Smart Alerts Rules, Evaluation, Notifications & Reminders
// =============================================================================
export async function runSmartAlertsScanAction(): Promise<
  Wave9ActionResult<SmartAlertEvaluationSummary>
> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!hasTenantPermission(ctx, "alerts.read")) {
    return { status: "error", message: "ليست لديك صلاحية تشغيل فحص التنبيهات." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("evaluate_tenant_smart_alerts", {
    p_tenant_id: ctx.activeTenant.id,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  const summary = (data ?? {
    evaluated_rules: 0,
    generated_notifications: 0,
    due_reminders_promoted: 0,
  }) as SmartAlertEvaluationSummary;

  revalidatePath("/", "layout");
  revalidatePath("/alerts");
  return {
    status: "success",
    message: `تم فحص ${summary.evaluated_rules} قاعدة: توليد ${summary.generated_notifications} تنبيه وترقية ${summary.due_reminders_promoted} تذكير مستحق.`,
    data: summary,
  };
}

export async function updateTenantAlertRuleAction(input: {
  ruleCode: AlertRuleCode;
  isEnabled: boolean;
  severity: "info" | "success" | "warning" | "critical";
  thresholdValue: number;
  leadDays: number;
  cooldownHours: number;
  notifyChannels: string[];
}): Promise<Wave9ActionResult<TenantAlertRuleRecord>> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!ctx.isTenantWritable) {
    return { status: "error", message: "اشتراك الشركة غير قابل للكتابة حاليًا." };
  }
  if (!hasTenantPermission(ctx, "alerts.manage")) {
    return { status: "error", message: "ليست لديك صلاحية تعديل قواعد التنبيهات (alerts.manage)." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("update_tenant_alert_rule", {
    p_tenant_id: ctx.activeTenant.id,
    p_rule_code: input.ruleCode,
    p_is_enabled: input.isEnabled,
    p_severity: input.severity,
    p_threshold_value: input.thresholdValue,
    p_lead_days: input.leadDays,
    p_cooldown_hours: input.cooldownHours,
    p_notify_channels: input.notifyChannels.length > 0 ? input.notifyChannels : ["in_app"],
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/alerts");
  return {
    status: "success",
    message: "تم تحديث قاعدة التنبيه الذكي بنجاح.",
    data: data as TenantAlertRuleRecord,
  };
}

export async function saveUserNotificationPreferencesAction(input: {
  minSeverity: "all" | "warning_and_critical" | "critical_only";
  mutedCategories: string[];
  quietHoursEnabled: boolean;
  quietHoursStart: string;
  quietHoursEnd: string;
  browserPushEnabled: boolean;
  autoScanOnOpen: boolean;
}): Promise<Wave9ActionResult<UserNotificationPreferenceRecord>> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("save_user_notification_preferences", {
    p_tenant_id: ctx.activeTenant.id,
    p_min_severity: input.minSeverity,
    p_muted_categories: input.mutedCategories,
    p_quiet_hours_enabled: input.quietHoursEnabled,
    p_quiet_hours_start: input.quietHoursStart || "22:00",
    p_quiet_hours_end: input.quietHoursEnd || "07:00",
    p_browser_push_enabled: input.browserPushEnabled,
    p_auto_scan_on_open: input.autoScanOnOpen,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/alerts");
  return {
    status: "success",
    message: "تم حفظ تفضيلات التنبيهات وساعات الهدوء بنجاح.",
    data: data as UserNotificationPreferenceRecord,
  };
}

export async function upsertSmartReminderAction(input: {
  reminderId?: string | null;
  branchId?: string | null;
  assignedUserId?: string | null;
  titleAr: string;
  notes?: string | null;
  moduleScope: SmartReminderScope;
  priority: "low" | "normal" | "high" | "urgent";
  remindAt: string;
  recurrence: "none" | "daily" | "weekly" | "monthly";
  actionHref?: string | null;
}): Promise<Wave9ActionResult<SmartReminderRecord>> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!ctx.isTenantWritable) {
    return { status: "error", message: "اشتراك الشركة غير قابل للكتابة حاليًا." };
  }
  if (!hasTenantPermission(ctx, "alerts.read")) {
    return { status: "error", message: "ليست لديك صلاحية إنشاء التذكيرات." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("upsert_smart_reminder", {
    p_tenant_id: ctx.activeTenant.id,
    p_reminder_id: input.reminderId || null,
    p_branch_id: input.branchId || null,
    p_assigned_user_id: input.assignedUserId || null,
    p_title_ar: input.titleAr,
    p_notes: input.notes || null,
    p_module_scope: input.moduleScope,
    p_priority: input.priority,
    p_remind_at: input.remindAt,
    p_recurrence: input.recurrence,
    p_action_href: input.actionHref || null,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/alerts");
  return {
    status: "success",
    message: "تم جدولة التذكير الذكي بنجاح.",
    data: data as SmartReminderRecord,
  };
}

export async function actOnSmartReminderAction(
  reminderId: string,
  action: "complete" | "snooze" | "cancel" | "reopen",
  snoozeMinutes = 60
): Promise<Wave9ActionResult<SmartReminderRecord>> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("act_on_smart_reminder", {
    p_reminder_id: reminderId,
    p_action: action,
    p_snooze_minutes: snoozeMinutes,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/alerts");
  revalidatePath("/", "layout");
  return {
    status: "success",
    message:
      action === "complete"
        ? "تم تحديث التذكير كمكتمل."
        : action === "snooze"
        ? `تم تأجيل التذكير لمدة ${snoozeMinutes} دقيقة.`
        : "تم تحديث حالة التذكير.",
    data: data as SmartReminderRecord,
  };
}

export async function notificationAction(
  notificationId: string,
  action: "mark_read" | "snooze" | "delete",
  snoozeMinutes = 60
): Promise<Wave9ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("snooze_or_dismiss_notification", {
    p_notification_id: notificationId,
    p_action: action,
    p_snooze_minutes: snoozeMinutes,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/alerts");
  revalidatePath("/", "layout");
  return { status: "success", message: "تم تحديث حالة التنبيه." };
}

// =============================================================================
// 3. Field Representatives GPS Tracking, Visits & Settings
// =============================================================================
export async function saveFieldTrackingSettingsAction(
  input: Omit<FieldTrackingSettingsRecord, "tenant_id" | "updated_at">
): Promise<Wave9ActionResult<FieldTrackingSettingsRecord>> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!ctx.isTenantWritable) {
    return { status: "error", message: "اشتراك الشركة غير قابل للكتابة حاليًا." };
  }
  if (!hasTenantPermission(ctx, "field_ops.manage")) {
    return {
      status: "error",
      message: "ليست لديك صلاحية إدارة إعدادات التتبع الميداني (field_ops.manage).",
    };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("save_field_tracking_settings", {
    p_tenant_id: ctx.activeTenant.id,
    p_is_tracking_enabled: input.is_tracking_enabled,
    p_require_gps_for_check_in: input.require_gps_for_check_in,
    p_geofence_radius_meters: input.geofence_radius_meters,
    p_block_out_of_range_check_in: input.block_out_of_range_check_in,
    p_max_acceptable_accuracy_meters: input.max_acceptable_accuracy_meters,
    p_ping_interval_seconds: input.ping_interval_seconds,
    p_stale_offline_minutes: input.stale_offline_minutes,
    p_workday_start_time: input.workday_start_time,
    p_workday_end_time: input.workday_end_time,
    p_track_only_during_shift: input.track_only_during_shift,
    p_auto_alert_on_geofence_breach: input.auto_alert_on_geofence_breach,
    p_retain_ping_history_days: input.retain_ping_history_days,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/field-ops");
  revalidatePath("/settings/field-tracking");
  return {
    status: "success",
    message: "تم حفظ إعدادات التتبع الميداني والنطاق الجغرافي بنجاح.",
    data: data as FieldTrackingSettingsRecord,
  };
}

export async function upsertFieldRepProfileAction(input: {
  repId?: string | null;
  branchId?: string | null;
  userId?: string | null;
  employeeId?: string | null;
  repCode?: string | null;
  displayNameAr: string;
  phone?: string | null;
  vehicleType: "car" | "motorcycle" | "van" | "foot";
  plateNumber?: string | null;
  assignedRegionAr?: string | null;
  dailyVisitTarget: number;
  isActive?: boolean;
}): Promise<Wave9ActionResult<FieldRepProfileRecord>> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!ctx.isTenantWritable) {
    return { status: "error", message: "اشتراك الشركة غير قابل للكتابة حاليًا." };
  }
  if (!hasTenantPermission(ctx, "field_ops.manage")) {
    return { status: "error", message: "ليست لديك صلاحية إدارة ملفات المناديب." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("upsert_field_rep_profile", {
    p_tenant_id: ctx.activeTenant.id,
    p_rep_id: input.repId || null,
    p_branch_id: input.branchId || null,
    p_user_id: input.userId || null,
    p_employee_id: input.employeeId || null,
    p_rep_code: input.repCode || null,
    p_display_name_ar: input.displayNameAr,
    p_phone: input.phone || null,
    p_vehicle_type: input.vehicleType,
    p_plate_number: input.plateNumber || null,
    p_assigned_region_ar: input.assignedRegionAr || null,
    p_daily_visit_target: input.dailyVisitTarget,
    p_is_active: input.isActive ?? true,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/field-ops");
  return {
    status: "success",
    message: "تم حفظ ملف المندوب بنجاح.",
    data: data as FieldRepProfileRecord,
  };
}

export async function setCustomerGeoLocationAction(input: {
  customerId: string;
  latitude: number;
  longitude: number;
  geofenceRadiusOverrideM?: number | null;
}): Promise<Wave9ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (
    !hasTenantPermission(ctx, "field_ops.manage") &&
    !hasTenantPermission(ctx, "customers.manage")
  ) {
    return { status: "error", message: "ليست لديك صلاحية تعديل إحداثيات العملاء." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("set_customer_geo_location", {
    p_tenant_id: ctx.activeTenant.id,
    p_customer_id: input.customerId,
    p_latitude: input.latitude,
    p_longitude: input.longitude,
    p_geofence_radius_override_m: input.geofenceRadiusOverrideM ?? null,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/field-ops");
  return { status: "success", message: "تم تثبيت الموقع الجغرافي (GPS) للعميل بنجاح." };
}

export async function recordFieldRepGpsPingAction(input: {
  repId: string;
  eventType: "shift_start" | "live_ping" | "break" | "shift_end";
  latitude?: number | null;
  longitude?: number | null;
  accuracyM?: number | null;
  speedKmh?: number | null;
  headingDeg?: number | null;
  batteryPct?: number | null;
  gpsSource?: "browser_gps" | "manual_override";
  label?: string | null;
}): Promise<Wave9ActionResult<FieldRepProfileRecord>> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (
    !hasTenantPermission(ctx, "field_ops.checkin") &&
    !hasTenantPermission(ctx, "field_ops.manage")
  ) {
    return { status: "error", message: "ليست لديك صلاحية تسجيل إحداثيات المندوب." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("record_field_rep_gps_ping", {
    p_tenant_id: ctx.activeTenant.id,
    p_rep_id: input.repId,
    p_event_type: input.eventType,
    p_latitude: input.latitude ?? null,
    p_longitude: input.longitude ?? null,
    p_accuracy_m: input.accuracyM ?? null,
    p_speed_kmh: input.speedKmh ?? null,
    p_heading_deg: input.headingDeg ?? null,
    p_battery_pct: input.batteryPct ?? null,
    p_gps_source: input.gpsSource ?? "browser_gps",
    p_label: input.label || null,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/field-ops");
  return {
    status: "success",
    message: "تم تحديث الموقع الجغرافي وحالة الوردية بنجاح.",
    data: data as FieldRepProfileRecord,
  };
}

export async function createFieldRepVisitAction(input: {
  repId: string;
  customerId: string;
  plannedDate: string;
  visitPurpose: "sales_order" | "collection" | "merchandising" | "support" | "discovery";
  notes?: string | null;
}): Promise<Wave9ActionResult<FieldRepVisitRecord>> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!ctx.isTenantWritable) {
    return { status: "error", message: "اشتراك الشركة غير قابل للكتابة حاليًا." };
  }
  if (
    !hasTenantPermission(ctx, "field_ops.manage") &&
    !hasTenantPermission(ctx, "field_ops.checkin")
  ) {
    return { status: "error", message: "ليست لديك صلاحية جدولة الزيارات الميدانية." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("create_field_rep_visit", {
    p_tenant_id: ctx.activeTenant.id,
    p_rep_id: input.repId,
    p_customer_id: input.customerId,
    p_planned_date: input.plannedDate,
    p_visit_purpose: input.visitPurpose,
    p_notes: input.notes || null,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/field-ops");
  return {
    status: "success",
    message: "تمت جدولة الزيارة الميدانية بنجاح.",
    data: data as FieldRepVisitRecord,
  };
}

export async function checkInFieldVisitAction(input: {
  visitId?: string | null;
  repId?: string | null;
  customerId?: string | null;
  visitPurpose?: "sales_order" | "collection" | "merchandising" | "support" | "discovery";
  latitude?: number | null;
  longitude?: number | null;
  accuracyM?: number | null;
  gpsSource?: "browser_gps" | "manual_override";
  overrideReason?: string | null;
}): Promise<Wave9ActionResult<FieldRepVisitRecord>> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!ctx.isTenantWritable) {
    return { status: "error", message: "اشتراك الشركة غير قابل للكتابة حاليًا." };
  }
  if (
    !hasTenantPermission(ctx, "field_ops.checkin") &&
    !hasTenantPermission(ctx, "field_ops.manage")
  ) {
    return { status: "error", message: "ليست لديك صلاحية تسجيل الوصول الميداني." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("check_in_field_visit", {
    p_tenant_id: ctx.activeTenant.id,
    p_visit_id: input.visitId || null,
    p_rep_id: input.repId || null,
    p_customer_id: input.customerId || null,
    p_visit_purpose: input.visitPurpose || "sales_order",
    p_latitude: input.latitude ?? null,
    p_longitude: input.longitude ?? null,
    p_accuracy_m: input.accuracyM ?? null,
    p_gps_source: input.gpsSource ?? "browser_gps",
    p_override_reason: input.overrideReason || null,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/field-ops");
  revalidatePath("/alerts");
  revalidatePath("/", "layout");
  return {
    status: "success",
    message: "تم تسجيل وصول المندوب إلى موقع العميل والتحقق الجغرافي بنجاح.",
    data: data as FieldRepVisitRecord,
  };
}

export async function checkOutFieldVisitAction(input: {
  visitId: string;
  latitude?: number | null;
  longitude?: number | null;
  outcome: "order_placed" | "payment_collected" | "follow_up_needed" | "customer_absent" | "rejected";
  collectedAmount: number;
  linkedSalesInvoiceId?: string | null;
  outcomeNotes?: string | null;
}): Promise<Wave9ActionResult<FieldRepVisitRecord>> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("check_out_field_visit", {
    p_visit_id: input.visitId,
    p_latitude: input.latitude ?? null,
    p_longitude: input.longitude ?? null,
    p_outcome: input.outcome,
    p_collected_amount: input.collectedAmount,
    p_linked_sales_invoice_id: input.linkedSalesInvoiceId || null,
    p_outcome_notes: input.outcomeNotes || null,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/field-ops");
  revalidatePath("/analytics");
  return {
    status: "success",
    message: "تم إنهاء الزيارة وتسجيل نتيجتها ومبلغ التحصيل بنجاح.",
    data: data as FieldRepVisitRecord,
  };
}
