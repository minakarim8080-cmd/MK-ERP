"use server";

import { revalidatePath } from "next/cache";
import { recordAuditLog } from "@/lib/audit";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { CrmActivityType, CrmLeadSource, CrmLeadStatus } from "@/types";

export interface CrmActionResult {
  status: "success" | "error";
  message: string;
}

export async function createLeadAction(input: {
  full_name: string;
  company_name?: string;
  phone?: string;
  email?: string;
  source: CrmLeadSource;
  score?: number;
  expected_value?: number;
  branch_id?: string | null;
  notes?: string;
}): Promise<CrmActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant || !ctx.user) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!hasTenantPermission(ctx, "crm.manage")) {
    return {
      status: "error",
      message: "ليست لديك صلاحية إدارة العملاء المحتملين (crm.manage).",
    };
  }

  const fullName = input.full_name.trim();
  if (fullName.length < 2) {
    return { status: "error", message: "اسم جهة الاتصال مطلوب." };
  }

  const expectedVal = Math.max(0, Number(input.expected_value ?? 0) || 0);
  const score = Math.max(0, Math.min(100, Math.round(Number(input.score ?? 50) || 50)));
  const leadCode = `LD-${Date.now().toString().slice(-6)}`;
  const branchId =
    input.branch_id && input.branch_id !== "all"
      ? input.branch_id
      : ctx.activeBranchId !== "all"
        ? ctx.activeBranchId
        : null;

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("crm_leads")
    .insert({
      tenant_id: ctx.activeTenant.id,
      branch_id: branchId,
      lead_code: leadCode,
      full_name: fullName,
      company_name: input.company_name?.trim() || null,
      phone: input.phone?.trim() || null,
      email: input.email?.trim() || null,
      source: input.source,
      score,
      status: "new",
      expected_value: expectedVal,
      assigned_to: ctx.user.id,
      notes: input.notes?.trim() || null,
      created_by: ctx.user.id,
    })
    .select("id")
    .single();

  if (error) {
    return { status: "error", message: error.message };
  }

  await recordAuditLog({
    tenantId: ctx.activeTenant.id,
    branchId,
    actorUserId: ctx.user.id,
    actorScope: "tenant",
    action: "crm.lead_created",
    entityType: "crm_lead",
    entityId: data?.id ?? null,
    metadata: { lead_code: leadCode, full_name: fullName },
  });

  revalidatePath("/crm");
  return { status: "success", message: `تم تسجيل العميل المحتمل (${leadCode}).` };
}

export async function updateLeadStatusAction(
  leadId: string,
  nextStatus: CrmLeadStatus
): Promise<CrmActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant || !ctx.user) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!hasTenantPermission(ctx, "crm.manage")) {
    return { status: "error", message: "ليست لديك صلاحية تعديل حالة العميل المحتمل." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase
    .from("crm_leads")
    .update({ status: nextStatus })
    .eq("id", leadId)
    .eq("tenant_id", ctx.activeTenant.id);

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/crm");
  return { status: "success", message: "تم تحديث حالة العميل المحتمل." };
}

export async function convertLeadAction(input: {
  leadId: string;
  createCustomer: boolean;
  createOpportunity: boolean;
  expectedRevenue?: number;
}): Promise<CrmActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant || !ctx.user) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!hasTenantPermission(ctx, "crm.convert")) {
    return {
      status: "error",
      message: "ليست لديك صلاحية تحويل العملاء المحتملين (crm.convert).",
    };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("convert_crm_lead", {
    p_lead_id: input.leadId,
    p_create_customer: input.createCustomer,
    p_create_opportunity: input.createOpportunity,
    p_expected_revenue:
      typeof input.expectedRevenue === "number" ? input.expectedRevenue : null,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/crm");
  revalidatePath("/parties/customers");
  revalidatePath("/", "layout");
  return {
    status: "success",
    message: "تم تحويل العميل المحتمل بنجاح وإنشاء السجلات المرتبطة.",
  };
}

export async function createOpportunityAction(input: {
  title: string;
  pipelineId: string;
  stageId: string;
  expectedRevenue: number;
  expectedCloseDate?: string;
  customerId?: string | null;
  branchId?: string | null;
  notes?: string;
}): Promise<CrmActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant || !ctx.user) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!hasTenantPermission(ctx, "crm.manage")) {
    return { status: "error", message: "ليست لديك صلاحية إدارة الفرص البيعية." };
  }

  const title = input.title.trim();
  if (title.length < 2) {
    return { status: "error", message: "عنوان الفرصة البيعية مطلوب." };
  }

  const supabase = await createSupabaseServerClient();
  const { data: stage } = await supabase
    .from("crm_stages")
    .select("win_probability, is_won, is_lost")
    .eq("id", input.stageId)
    .eq("tenant_id", ctx.activeTenant.id)
    .maybeSingle();

  const status = stage?.is_won ? "won" : stage?.is_lost ? "lost" : "open";
  const branchId =
    input.branchId && input.branchId !== "all"
      ? input.branchId
      : ctx.activeBranchId !== "all"
        ? ctx.activeBranchId
        : null;

  const { data, error } = await supabase
    .from("crm_opportunities")
    .insert({
      tenant_id: ctx.activeTenant.id,
      branch_id: branchId,
      pipeline_id: input.pipelineId,
      stage_id: input.stageId,
      customer_id: input.customerId || null,
      title,
      expected_revenue: Math.max(0, Number(input.expectedRevenue) || 0),
      probability: Number(stage?.win_probability ?? 25),
      expected_close_date: input.expectedCloseDate || null,
      owner_user_id: ctx.user.id,
      status,
      notes: input.notes?.trim() || null,
      created_by: ctx.user.id,
    })
    .select("id")
    .single();

  if (error) {
    return { status: "error", message: error.message };
  }

  await recordAuditLog({
    tenantId: ctx.activeTenant.id,
    branchId,
    actorUserId: ctx.user.id,
    actorScope: "tenant",
    action: "crm.opportunity_created",
    entityType: "crm_opportunity",
    entityId: data?.id ?? null,
    metadata: { title, expected_revenue: input.expectedRevenue },
  });

  revalidatePath("/crm");
  return { status: "success", message: "تمت إضافة الفرصة البيعية بنجاح." };
}

export async function moveOpportunityStageAction(
  opportunityId: string,
  stageId: string,
  lostReason?: string
): Promise<CrmActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant || !ctx.user) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!hasTenantPermission(ctx, "crm.manage")) {
    return { status: "error", message: "ليست لديك صلاحية تعديل مراحل الفرص." };
  }

  const supabase = await createSupabaseServerClient();
  const { data: stage } = await supabase
    .from("crm_stages")
    .select("win_probability, is_won, is_lost, name_ar")
    .eq("id", stageId)
    .eq("tenant_id", ctx.activeTenant.id)
    .maybeSingle();

  if (!stage) {
    return { status: "error", message: "المرحلة المحددة غير موجودة." };
  }

  const status = stage.is_won ? "won" : stage.is_lost ? "lost" : "open";
  const { error } = await supabase
    .from("crm_opportunities")
    .update({
      stage_id: stageId,
      probability: stage.win_probability,
      status,
      lost_reason: stage.is_lost ? lostReason?.trim() || "غير محدد" : null,
    })
    .eq("id", opportunityId)
    .eq("tenant_id", ctx.activeTenant.id);

  if (error) {
    return { status: "error", message: error.message };
  }

  await recordAuditLog({
    tenantId: ctx.activeTenant.id,
    actorUserId: ctx.user.id,
    actorScope: "tenant",
    action: "crm.opportunity_stage_changed",
    entityType: "crm_opportunity",
    entityId: opportunityId,
    metadata: { stage_id: stageId, stage_name_ar: stage.name_ar, status },
  });

  revalidatePath("/crm");
  return {
    status: "success",
    message: `تم نقل الفرصة إلى مرحلة (${stage.name_ar}).`,
  };
}

export async function createCrmActivityAction(input: {
  activity_type: CrmActivityType;
  subject: string;
  description?: string;
  due_date?: string;
  lead_id?: string | null;
  opportunity_id?: string | null;
}): Promise<CrmActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant || !ctx.user) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!hasTenantPermission(ctx, "crm.manage")) {
    return { status: "error", message: "ليست لديك صلاحية تسجيل أنشطة المتابعة." };
  }

  const subject = input.subject.trim();
  if (subject.length < 2) {
    return { status: "error", message: "عنوان النشاط مطلوب." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("crm_activities").insert({
    tenant_id: ctx.activeTenant.id,
    branch_id: ctx.activeBranchId !== "all" ? ctx.activeBranchId : null,
    activity_type: input.activity_type,
    subject,
    description: input.description?.trim() || null,
    due_date: input.due_date || null,
    status: "open",
    lead_id: input.lead_id || null,
    opportunity_id: input.opportunity_id || null,
    assigned_to: ctx.user.id,
    created_by: ctx.user.id,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/crm");
  return { status: "success", message: "تمت جدولة نشاط المتابعة بنجاح." };
}

export async function completeCrmActivityAction(
  activityId: string
): Promise<CrmActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant || !ctx.user) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!hasTenantPermission(ctx, "crm.manage")) {
    return { status: "error", message: "ليست لديك صلاحية إغلاق الأنشطة." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase
    .from("crm_activities")
    .update({ status: "done", completed_at: new Date().toISOString() })
    .eq("id", activityId)
    .eq("tenant_id", ctx.activeTenant.id);

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/crm");
  return { status: "success", message: "تم إتمام النشاط." };
}
