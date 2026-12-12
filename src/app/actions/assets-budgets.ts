"use server";

import { revalidatePath } from "next/cache";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { DepreciationMethod } from "@/types";

export interface Wave1ActionResult<T = undefined> {
  status: "success" | "error";
  message: string;
  data?: T;
}

export async function upsertFixedAssetCategoryAction(input: {
  categoryId?: string | null;
  code: string;
  nameAr: string;
  nameEn?: string;
  depreciationMethod: DepreciationMethod;
  usefulLifeMonths: number;
  decliningRatePct: number;
  assetGlAccountId: string;
  accumDeprGlAccountId: string;
  deprExpenseGlAccountId: string;
  disposalGainLossGlAccountId?: string | null;
  isActive?: boolean;
}): Promise<Wave1ActionResult<{ id: string }>> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولًا." };
  }
  if (!ctx.isTenantWritable) {
    return {
      status: "error",
      message: "الاشتراك في وضع القراءة فقط حاليًا.",
    };
  }
  if (!hasTenantPermission(ctx, "accounting.assets.manage")) {
    return {
      status: "error",
      message: "ليست لديك صلاحية إدارة فئات الأصول الثابتة.",
    };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("upsert_fixed_asset_category", {
    p_tenant_id: ctx.activeTenant.id,
    p_category_id: input.categoryId || null,
    p_code: input.code,
    p_name_ar: input.nameAr,
    p_name_en: input.nameEn || input.nameAr,
    p_depreciation_method: input.depreciationMethod,
    p_useful_life_months: Math.max(1, Math.floor(input.usefulLifeMonths)),
    p_declining_rate_pct: input.decliningRatePct,
    p_asset_gl_account_id: input.assetGlAccountId,
    p_accum_depr_gl_account_id: input.accumDeprGlAccountId,
    p_depr_expense_gl_account_id: input.deprExpenseGlAccountId,
    p_disposal_gain_loss_gl_account_id:
      input.disposalGainLossGlAccountId || null,
    p_is_active: input.isActive ?? true,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/accounting/fixed-assets");
  return {
    status: "success",
    message: "تم حفظ فئة الأصل الثابت وربط الحسابات المحاسبية بنجاح.",
    data: { id: String((data as { id: string }).id) },
  };
}

export async function createFixedAssetAction(input: {
  categoryId: string;
  branchId: string;
  costCenterId?: string | null;
  assetCode: string;
  nameAr: string;
  nameEn?: string;
  serialNumber?: string;
  locationDetails?: string;
  acquisitionDate: string;
  inServiceDate: string;
  purchaseCost: number;
  salvageValue: number;
  openingAccumDepreciation: number;
  depreciationMethod?: DepreciationMethod;
  usefulLifeMonths?: number;
  decliningRatePct?: number;
  postAcquisitionEntry: boolean;
  fundingGlAccountId?: string | null;
  notes?: string;
}): Promise<Wave1ActionResult<{ id: string }>> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولًا." };
  }
  if (!ctx.isTenantWritable) {
    return {
      status: "error",
      message: "الاشتراك في وضع القراءة فقط حاليًا.",
    };
  }
  if (!hasTenantPermission(ctx, "accounting.assets.manage")) {
    return {
      status: "error",
      message: "ليست لديك صلاحية تسجيل الأصول الثابتة.",
    };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("create_or_activate_fixed_asset", {
    p_tenant_id: ctx.activeTenant.id,
    p_category_id: input.categoryId,
    p_branch_id: input.branchId,
    p_cost_center_id: input.costCenterId || null,
    p_asset_code: input.assetCode,
    p_name_ar: input.nameAr,
    p_name_en: input.nameEn || input.nameAr,
    p_serial_number: input.serialNumber || null,
    p_location_details: input.locationDetails || null,
    p_acquisition_date: input.acquisitionDate,
    p_in_service_date: input.inServiceDate,
    p_purchase_cost: input.purchaseCost,
    p_salvage_value: input.salvageValue,
    p_opening_accum_depreciation: input.openingAccumDepreciation,
    p_depreciation_method: input.depreciationMethod || null,
    p_useful_life_months: input.usefulLifeMonths
      ? Math.max(1, Math.floor(input.usefulLifeMonths))
      : null,
    p_declining_rate_pct: input.decliningRatePct || null,
    p_post_acquisition_entry: input.postAcquisitionEntry,
    p_funding_gl_account_id: input.fundingGlAccountId || null,
    p_notes: input.notes || null,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/accounting");
  revalidatePath("/accounting/fixed-assets");
  revalidatePath("/accounting/journals");
  revalidatePath("/accounting/trial-balance");
  return {
    status: "success",
    message: input.postAcquisitionEntry
      ? "تم تسجيل الأصل الثابت وترحيل قيد الرسملة إلى الأستاذ العام بنجاح."
      : "تم تسجيل الأصل الثابت في السجل بنجاح.",
    data: { id: String((data as { id: string }).id) },
  };
}

export async function runPeriodDepreciationAction(input: {
  fiscalPeriodId: string;
  branchId?: string | null;
}): Promise<
  Wave1ActionResult<{
    processed_assets_count: number;
    total_depreciation: number;
    journal_entry_id: string | null;
  }>
> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولًا." };
  }
  if (!ctx.isTenantWritable) {
    return {
      status: "error",
      message: "الاشتراك في وضع القراءة فقط حاليًا.",
    };
  }
  if (
    !hasTenantPermission(ctx, "accounting.assets.depreciate") ||
    !hasTenantPermission(ctx, "accounting.journals.post")
  ) {
    return {
      status: "error",
      message:
        "يلزم توافر صلاحيتي تشغيل الإهلاك (accounting.assets.depreciate) والترحيل (accounting.journals.post).",
    };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("run_period_depreciation", {
    p_tenant_id: ctx.activeTenant.id,
    p_fiscal_period_id: input.fiscalPeriodId,
    p_branch_id: input.branchId || null,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  const row = Array.isArray(data)
    ? (data[0] as Record<string, unknown> | undefined)
    : undefined;
  const count = Number(row?.processed_assets_count ?? 0);
  const total = Number(row?.total_depreciation ?? 0);
  const jeId = row?.out_journal_entry_id
    ? String(row.out_journal_entry_id)
    : null;

  revalidatePath("/accounting");
  revalidatePath("/accounting/fixed-assets");
  revalidatePath("/accounting/journals");
  revalidatePath("/accounting/trial-balance");
  revalidatePath("/reports");

  return {
    status: "success",
    message:
      count > 0
        ? `تم احتساب وترحيل إهلاك ${count} أصلًا بإجمالي ${total.toFixed(2)} في قيد واحد متوازن.`
        : "لا توجد أصول مستحقة للإهلاك في هذه الفترة (أو تم إهلاكها مسبقًا).",
    data: {
      processed_assets_count: count,
      total_depreciation: total,
      journal_entry_id: jeId,
    },
  };
}

export async function disposeFixedAssetAction(input: {
  assetId: string;
  disposalDate: string;
  proceedsAmount: number;
  proceedsGlAccountId?: string | null;
  gainLossGlAccountId?: string | null;
  notes?: string;
}): Promise<
  Wave1ActionResult<{ journal_entry_id: string; net_gain_loss: number }>
> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولًا." };
  }
  if (!ctx.isTenantWritable) {
    return {
      status: "error",
      message: "الاشتراك في وضع القراءة فقط حاليًا.",
    };
  }
  if (
    !hasTenantPermission(ctx, "accounting.assets.depreciate") ||
    !hasTenantPermission(ctx, "accounting.journals.post")
  ) {
    return {
      status: "error",
      message: "ليست لديك صلاحية استبعاد الأصول وترحيل القيود.",
    };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("dispose_fixed_asset", {
    p_asset_id: input.assetId,
    p_disposal_date: input.disposalDate,
    p_proceeds_amount: input.proceedsAmount,
    p_proceeds_gl_account_id: input.proceedsGlAccountId || null,
    p_gain_loss_gl_account_id: input.gainLossGlAccountId || null,
    p_notes: input.notes || null,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  const row = Array.isArray(data)
    ? (data[0] as Record<string, unknown> | undefined)
    : undefined;
  const gainLoss = Number(row?.net_gain_loss ?? 0);

  revalidatePath("/accounting");
  revalidatePath("/accounting/fixed-assets");
  revalidatePath("/accounting/journals");
  revalidatePath("/accounting/trial-balance");
  revalidatePath("/reports");

  return {
    status: "success",
    message: `تم استبعاد الأصل وإقفال تكلفته ومجمع إهلاكه وترحيل صافي الأثر (${gainLoss >= 0 ? "ربح" : "خسارة"} ${Math.abs(gainLoss).toFixed(2)}).`,
    data: {
      journal_entry_id: String(row?.out_journal_entry_id ?? ""),
      net_gain_loss: gainLoss,
    },
  };
}

export async function upsertFinancialBudgetAction(input: {
  budgetId?: string | null;
  fiscalYearId: string;
  code: string;
  nameAr: string;
  nameEn?: string;
  branchId?: string | null;
  costCenterId?: string | null;
  alertThresholdPct: number;
  status: "draft" | "active" | "archived";
  notes?: string;
  lines: Array<{
    account_id: string;
    target_amount: number;
    fiscal_period_id?: string | null;
    distribute_evenly?: boolean;
    notes?: string;
  }>;
}): Promise<Wave1ActionResult<{ id: string }>> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولًا." };
  }
  if (!ctx.isTenantWritable) {
    return {
      status: "error",
      message: "الاشتراك في وضع القراءة فقط حاليًا.",
    };
  }
  if (!hasTenantPermission(ctx, "accounting.budgets.manage")) {
    return {
      status: "error",
      message: "ليست لديك صلاحية إعداد واعتماد الموازنات التقديرية.",
    };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc(
    "upsert_financial_budget_with_lines",
    {
      p_tenant_id: ctx.activeTenant.id,
      p_budget_id: input.budgetId || null,
      p_fiscal_year_id: input.fiscalYearId,
      p_code: input.code,
      p_name_ar: input.nameAr,
      p_name_en: input.nameEn || input.nameAr,
      p_branch_id: input.branchId || null,
      p_cost_center_id: input.costCenterId || null,
      p_alert_threshold_pct: input.alertThresholdPct,
      p_status: input.status,
      p_notes: input.notes || null,
      p_lines: input.lines,
    }
  );

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/accounting/budgets");
  revalidatePath("/reports");
  return {
    status: "success",
    message: "تم حفظ الموازنة التقديرية وتحديث بنود الرقابة بنجاح.",
    data: { id: String(data) },
  };
}
