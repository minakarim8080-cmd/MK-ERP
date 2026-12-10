"use server";

import { revalidatePath } from "next/cache";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { GlobalSearchHit, NotificationRecord } from "@/types";

export interface EnterpriseActionResult {
  status: "success" | "error";
  message: string;
}

export async function toggleModuleEntitlementAction(
  moduleKey: string,
  isEnabled: boolean
): Promise<EnterpriseActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }

  if (!hasTenantPermission(ctx, "modules.manage") && !ctx.isPlatformAdmin) {
    return {
      status: "error",
      message: "ليست لديك صلاحية إدارة وحدات النظام (modules.manage).",
    };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("toggle_tenant_module_entitlement", {
    p_tenant_id: ctx.activeTenant.id,
    p_module_key: moduleKey,
    p_is_enabled: isEnabled,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/", "layout");
  revalidatePath("/settings/modules");
  return {
    status: "success",
    message: isEnabled
      ? `تم تفعيل وحدة (${moduleKey}) للشركة.`
      : `تم إيقاف وحدة (${moduleKey}) للشركة.`,
  };
}

export async function getNotificationsAction(): Promise<NotificationRecord[]> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) return [];

  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("notifications")
    .select(
      "id, tenant_id, recipient_user_id, branch_id, category, severity, title_ar, title_en, body_ar, body_en, action_href, is_read, read_at, created_at"
    )
    .eq("tenant_id", ctx.activeTenant.id)
    .order("created_at", { ascending: false })
    .limit(15);

  return (data ?? []) as NotificationRecord[];
}

export async function markNotificationReadAction(
  notificationId: string
): Promise<void> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) return;

  const supabase = await createSupabaseServerClient();
  await supabase.rpc("mark_notification_read", {
    p_notification_id: notificationId,
  });
  revalidatePath("/", "layout");
}

export async function markAllNotificationsReadAction(): Promise<void> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) return;

  const supabase = await createSupabaseServerClient();
  await supabase.rpc("mark_all_notifications_read", {
    p_tenant_id: ctx.activeTenant.id,
  });
  revalidatePath("/", "layout");
}

export async function globalSearchRecordsAction(
  query: string
): Promise<GlobalSearchHit[]> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) return [];

  const clean = query.trim();
  if (clean.length < 2) return [];

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("global_search_records", {
    p_tenant_id: ctx.activeTenant.id,
    p_query: clean,
    p_limit: 12,
  });

  if (error) {
    return [];
  }

  return (data ?? []) as GlobalSearchHit[];
}
