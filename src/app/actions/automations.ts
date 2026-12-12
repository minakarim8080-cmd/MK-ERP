"use server";

import { revalidatePath } from "next/cache";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { RecurringFrequency, RecurringTemplateKind } from "@/types";

export interface Wave4ActionResult<T = undefined> {
  status: "success" | "error";
  message: string;
  data?: T;
}

export async function upsertRecurringTemplateAction(input: {
  templateId?: string | null;
  branchId: string;
  templateKind: RecurringTemplateKind;
  code: string;
  nameAr: string;
  nameEn?: string;
  frequency: RecurringFrequency;
  intervalCount: number;
  startDate: string;
  endDate?: string | null;
  autoPost: boolean;
  payload: Record<string, unknown>;
  notes?: string;
}): Promise<Wave4ActionResult<{ id: string }>> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولًا." };
  }
  if (!ctx.isTenantWritable) {
    return { status: "error", message: "الاشتراك في وضع القراءة فقط حاليًا." };
  }
  if (!hasTenantPermission(ctx, "automations.manage")) {
    return { status: "error", message: "ليست لديك صلاحية إدارة القوالب المتكررة." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("upsert_recurring_template", {
    p_tenant_id: ctx.activeTenant.id,
    p_template_id: input.templateId || null,
    p_branch_id: input.branchId,
    p_template_kind: input.templateKind,
    p_code: input.code,
    p_name_ar: input.nameAr,
    p_name_en: input.nameEn || input.nameAr,
    p_frequency: input.frequency,
    p_interval_count: input.intervalCount,
    p_start_date: input.startDate,
    p_end_date: input.endDate || null,
    p_auto_post: input.autoPost,
    p_payload: input.payload,
    p_notes: input.notes || null,
  });

  if (error) return { status: "error", message: error.message };

  revalidatePath("/automations");
  return {
    status: "success",
    message: "تم حفظ القالب المتكرر وتفعيل جدولته بنجاح.",
    data: { id: String((data as { id: string }).id) },
  };
}

export async function toggleRecurringTemplateStatusAction(
  templateId: string,
  nextStatus: "active" | "paused"
): Promise<Wave4ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولًا." };
  }
  if (!hasTenantPermission(ctx, "automations.manage")) {
    return { status: "error", message: "ليست لديك صلاحية تعديل القوالب المتكررة." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("toggle_recurring_template_status", {
    p_template_id: templateId,
    p_status: nextStatus,
  });

  if (error) return { status: "error", message: error.message };

  revalidatePath("/automations");
  return {
    status: "success",
    message: nextStatus === "active" ? "تم استئناف تشغيل القالب." : "تم إيقاف القالب مؤقتًا.",
  };
}

export async function executeDueRecurringTemplatesAction(input: {
  asOfDate: string;
  templateId?: string | null;
}): Promise<Wave4ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولًا." };
  }
  if (!ctx.isTenantWritable) {
    return { status: "error", message: "الاشتراك في وضع القراءة فقط حاليًا." };
  }
  if (!hasTenantPermission(ctx, "automations.manage")) {
    return { status: "error", message: "ليست لديك صلاحية تشغيل القوالب المتكررة." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("execute_due_recurring_templates", {
    p_tenant_id: ctx.activeTenant.id,
    p_as_of_date: input.asOfDate,
    p_template_id: input.templateId || null,
  });

  if (error) return { status: "error", message: error.message };

  const row = (Array.isArray(data) ? data[0] : data) as
    | {
        processed_count?: number;
        posted_count?: number;
        draft_count?: number;
        failed_count?: number;
      }
    | undefined;

  revalidatePath("/automations");
  revalidatePath("/accounting/journals");
  revalidatePath("/sales");
  revalidatePath("/approvals");
  revalidatePath("/");

  const proc = Number(row?.processed_count ?? 0);
  const post = Number(row?.posted_count ?? 0);
  const draft = Number(row?.draft_count ?? 0);
  const fail = Number(row?.failed_count ?? 0);

  if (proc === 0 && fail === 0) {
    return {
      status: "success",
      message: "لا توجد قوالب متكررة مستحقة التنفيذ حتى التاريخ المحدد.",
    };
  }

  return {
    status: fail > 0 && proc === 0 ? "error" : "success",
    message: `تم تنفيذ ${proc} قالب (${post} مرحّل تلقائيًا، ${draft} مسودة${
      fail > 0 ? `، ${fail} فشل` : ""
    }).`,
  };
}
