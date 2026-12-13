"use server";

import { revalidatePath } from "next/cache";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  BillingInterval,
  CustomerSubscriptionStatus,
  KnowledgeCategory,
} from "@/types";

export interface Wave7ActionResult<T = undefined> {
  status: "success" | "error";
  message: string;
  data?: T;
}

// =============================================================================
// 1. Subscriptions & Recurring Contracts
// =============================================================================
export async function upsertSubscriptionPlanAction(input: {
  planId?: string | null;
  code?: string | null;
  nameAr: string;
  nameEn?: string | null;
  billingInterval: BillingInterval;
  unitPrice: number;
  taxRate: number;
  serviceItemId?: string | null;
  revenueGlAccountId?: string | null;
  isActive?: boolean;
}): Promise<Wave7ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!ctx.isTenantWritable) {
    return { status: "error", message: "اشتراك الشركة غير قابل للكتابة حاليًا." };
  }
  if (!hasTenantPermission(ctx, "subscriptions.manage")) {
    return { status: "error", message: "ليست لديك صلاحية إدارة باقات الاشتراكات." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("upsert_customer_subscription_plan", {
    p_tenant_id: ctx.activeTenant.id,
    p_plan_id: input.planId || null,
    p_code: input.code || null,
    p_name_ar: input.nameAr,
    p_name_en: input.nameEn || null,
    p_billing_interval: input.billingInterval,
    p_unit_price: input.unitPrice,
    p_tax_rate: input.taxRate,
    p_service_item_id: input.serviceItemId || null,
    p_revenue_gl_account_id: input.revenueGlAccountId || null,
    p_is_active: input.isActive ?? true,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/subscriptions");
  return { status: "success", message: "تم حفظ باقة الاشتراك بنجاح." };
}

export async function upsertCustomerSubscriptionAction(input: {
  subscriptionId?: string | null;
  customerId: string;
  planId?: string | null;
  branchId?: string | null;
  titleAr: string;
  billingInterval: BillingInterval;
  qty: number;
  unitPrice: number;
  taxRate: number;
  receivableGlAccountId?: string | null;
  revenueGlAccountId?: string | null;
  serviceItemId?: string | null;
  startDate: string;
  nextBillingDate: string;
  autoRenew?: boolean;
  notes?: string | null;
}): Promise<Wave7ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!ctx.isTenantWritable) {
    return { status: "error", message: "اشتراك الشركة غير قابل للكتابة حاليًا." };
  }
  if (!hasTenantPermission(ctx, "subscriptions.manage")) {
    return { status: "error", message: "ليست لديك صلاحية إدارة عقود الاشتراكات." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("upsert_customer_subscription", {
    p_tenant_id: ctx.activeTenant.id,
    p_subscription_id: input.subscriptionId || null,
    p_customer_id: input.customerId,
    p_plan_id: input.planId || null,
    p_branch_id: input.branchId || null,
    p_title_ar: input.titleAr,
    p_billing_interval: input.billingInterval,
    p_qty: input.qty,
    p_unit_price: input.unitPrice,
    p_tax_rate: input.taxRate,
    p_receivable_gl_account_id: input.receivableGlAccountId || null,
    p_revenue_gl_account_id: input.revenueGlAccountId || null,
    p_service_item_id: input.serviceItemId || null,
    p_start_date: input.startDate,
    p_next_billing_date: input.nextBillingDate,
    p_auto_renew: input.autoRenew ?? true,
    p_notes: input.notes || null,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/subscriptions");
  return { status: "success", message: "تم حفظ عقد الاشتراك الدوري بنجاح." };
}

export async function updateCustomerSubscriptionStatusAction(
  subscriptionId: string,
  status: CustomerSubscriptionStatus
): Promise<Wave7ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!hasTenantPermission(ctx, "subscriptions.manage")) {
    return { status: "error", message: "ليست لديك صلاحية تعديل حالة الاشتراك." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("update_customer_subscription_status", {
    p_subscription_id: subscriptionId,
    p_status: status,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/subscriptions");
  return { status: "success", message: "تم تحديث حالة الاشتراك." };
}

export async function generateSubscriptionInvoiceAction(
  subscriptionId: string,
  invoiceDate?: string
): Promise<Wave7ActionResult<{ salesInvoiceId: string }>> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!ctx.isTenantWritable) {
    return { status: "error", message: "اشتراك الشركة غير قابل للكتابة حاليًا." };
  }
  if (
    !hasTenantPermission(ctx, "subscriptions.bill") ||
    !hasTenantPermission(ctx, "sales.create")
  ) {
    return {
      status: "error",
      message: "تحتاج صلاحية subscriptions.bill و sales.create لإصدار الفاتورة.",
    };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc(
    "generate_customer_subscription_invoice",
    {
      p_subscription_id: subscriptionId,
      p_invoice_date: invoiceDate || new Date().toISOString().slice(0, 10),
    }
  );

  if (error || !data) {
    return {
      status: "error",
      message: error?.message ?? "تعذر توليد فاتورة الاشتراك.",
    };
  }

  revalidatePath("/subscriptions");
  revalidatePath("/sales");
  return {
    status: "success",
    message: "تم إصدار مسودة فاتورة المبيعات الدورية وتحديث موعد الفوترة القادم.",
    data: { salesInvoiceId: String(data) },
  };
}

// =============================================================================
// 2. Documents & Archive
// =============================================================================
export async function upsertDocumentFolderAction(input: {
  nameAr: string;
  color?: string;
  description?: string | null;
}): Promise<Wave7ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!hasTenantPermission(ctx, "documents.manage")) {
    return { status: "error", message: "ليست لديك صلاحية إدارة المجلدات." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("upsert_erp_document_folder", {
    p_tenant_id: ctx.activeTenant.id,
    p_name_ar: input.nameAr,
    p_color: input.color || "teal",
    p_description: input.description || null,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/documents");
  return { status: "success", message: "تم حفظ المجلد بنجاح." };
}

export async function createErpDocumentAction(input: {
  folderId?: string | null;
  branchId?: string | null;
  titleAr: string;
  fileName: string;
  mimeType?: string;
  fileSizeBytes?: number;
  externalUrl?: string | null;
  tags?: string[];
  notes?: string | null;
}): Promise<Wave7ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!ctx.isTenantWritable) {
    return { status: "error", message: "اشتراك الشركة غير قابل للكتابة حاليًا." };
  }
  if (!hasTenantPermission(ctx, "documents.manage")) {
    return { status: "error", message: "ليست لديك صلاحية إضافة مستندات." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("create_erp_document", {
    p_tenant_id: ctx.activeTenant.id,
    p_folder_id: input.folderId || null,
    p_branch_id: input.branchId || null,
    p_title_ar: input.titleAr,
    p_file_name: input.fileName,
    p_mime_type: input.mimeType || "application/pdf",
    p_file_size_bytes: input.fileSizeBytes ?? 0,
    p_external_url: input.externalUrl || null,
    p_tags: input.tags ?? [],
    p_notes: input.notes || null,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/documents");
  return { status: "success", message: "تم حفظ المستند في الأرشيف الرقمي." };
}

export async function archiveErpDocumentAction(
  documentId: string
): Promise<Wave7ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!hasTenantPermission(ctx, "documents.manage")) {
    return { status: "error", message: "ليست لديك صلاحية أرشفة المستندات." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("archive_erp_document", {
    p_document_id: documentId,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/documents");
  return { status: "success", message: "تم تحديث حالة أرشفة المستند." };
}

// =============================================================================
// 3. Knowledge Base
// =============================================================================
export async function upsertKnowledgeArticleAction(input: {
  articleId?: string | null;
  titleAr: string;
  category: KnowledgeCategory;
  summary?: string | null;
  contentMd: string;
  isPinned?: boolean;
  isPublished?: boolean;
}): Promise<Wave7ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!hasTenantPermission(ctx, "knowledge.manage")) {
    return { status: "error", message: "ليست لديك صلاحية إدارة قاعدة المعرفة." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("upsert_knowledge_article", {
    p_tenant_id: ctx.activeTenant.id,
    p_article_id: input.articleId || null,
    p_title_ar: input.titleAr,
    p_category: input.category,
    p_summary: input.summary || null,
    p_content_md: input.contentMd,
    p_is_pinned: input.isPinned ?? false,
    p_is_published: input.isPublished ?? true,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/knowledge");
  return { status: "success", message: "تم حفظ المقال في قاعدة المعرفة." };
}

export async function deleteKnowledgeArticleAction(
  articleId: string
): Promise<Wave7ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!hasTenantPermission(ctx, "knowledge.manage")) {
    return { status: "error", message: "ليست لديك صلاحية حذف المقالات." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("delete_knowledge_article", {
    p_article_id: articleId,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/knowledge");
  return { status: "success", message: "تم حذف المقال." };
}

// =============================================================================
// 4. Electronic Signatures + Public Portal
// =============================================================================
export async function createEsignRequestAction(input: {
  branchId?: string | null;
  documentTitle: string;
  documentBody: string;
  documentUrl?: string | null;
  linkedDocumentId?: string | null;
  customerId?: string | null;
  signerName: string;
  signerEmail?: string | null;
  signerPhone?: string | null;
  signerRoleTitle?: string | null;
  expiresInDays?: number;
}): Promise<Wave7ActionResult<{ publicToken: string }>> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!ctx.isTenantWritable) {
    return { status: "error", message: "اشتراك الشركة غير قابل للكتابة حاليًا." };
  }
  if (!hasTenantPermission(ctx, "esign.manage")) {
    return { status: "error", message: "ليست لديك صلاحية إنشاء طلبات التوقيع." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("create_esign_request", {
    p_tenant_id: ctx.activeTenant.id,
    p_branch_id: input.branchId || null,
    p_document_title: input.documentTitle,
    p_document_body: input.documentBody,
    p_document_url: input.documentUrl || null,
    p_linked_document_id: input.linkedDocumentId || null,
    p_customer_id: input.customerId || null,
    p_signer_name: input.signerName,
    p_signer_email: input.signerEmail || null,
    p_signer_phone: input.signerPhone || null,
    p_signer_role_title: input.signerRoleTitle || null,
    p_expires_in_days: input.expiresInDays ?? 14,
  });

  if (error || !data) {
    return { status: "error", message: error?.message ?? "تعذر إنشاء طلب التوقيع." };
  }

  const row = data as { public_token: string };
  revalidatePath("/esign");
  return {
    status: "success",
    message: "تم إصدار رابط التوقيع الإلكتروني بنجاح.",
    data: { publicToken: row.public_token },
  };
}

export async function submitPublicEsignAction(input: {
  token: string;
  typedName: string;
  signatureSvg?: string | null;
  decision: "sign" | "decline";
  declineReason?: string | null;
}): Promise<
  Wave7ActionResult<{
    status: string;
    verificationHash?: string;
    signedAt?: string;
  }>
> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("submit_public_esign_signature", {
    p_public_token: input.token.trim(),
    p_typed_name: input.typedName || null,
    p_signature_svg: input.signatureSvg || null,
    p_decision: input.decision,
    p_decline_reason: input.declineReason || null,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  const payload = (data ?? {}) as {
    status?: string;
    verification_hash?: string;
    signed_at?: string;
  };

  revalidatePath(`/sign/${input.token}`);
  revalidatePath("/esign");
  return {
    status: "success",
    message:
      input.decision === "sign"
        ? "تم اعتماد التوقيع الإلكتروني وتوثيق الشهادة الرقمية بنجاح."
        : "تم تسجيل رفض التوقيع على المستند.",
    data: {
      status: payload.status ?? input.decision,
      verificationHash: payload.verification_hash,
      signedAt: payload.signed_at,
    },
  };
}

// =============================================================================
// 5. Maintenance & Equipment
// =============================================================================
export async function upsertMaintenanceEquipmentAction(input: {
  equipmentId?: string | null;
  branchId?: string | null;
  code?: string | null;
  nameAr: string;
  category: string;
  serialNumber?: string | null;
  fixedAssetId?: string | null;
  workCenterId?: string | null;
  intervalDays?: number;
  notes?: string | null;
}): Promise<Wave7ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!hasTenantPermission(ctx, "maintenance.manage")) {
    return { status: "error", message: "ليست لديك صلاحية إدارة سجل المعدات." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("upsert_maintenance_equipment", {
    p_tenant_id: ctx.activeTenant.id,
    p_equipment_id: input.equipmentId || null,
    p_branch_id: input.branchId || null,
    p_code: input.code || null,
    p_name_ar: input.nameAr,
    p_category: input.category,
    p_serial_number: input.serialNumber || null,
    p_fixed_asset_id: input.fixedAssetId || null,
    p_work_center_id: input.workCenterId || null,
    p_interval_days: input.intervalDays ?? 90,
    p_notes: input.notes || null,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/maintenance");
  return { status: "success", message: "تم تسجيل بيانات المعدة/الماكينة بنجاح." };
}

export async function createMaintenanceRequestAction(input: {
  equipmentId: string;
  branchId?: string | null;
  maintenanceType: "preventive" | "corrective" | "emergency";
  priority: "low" | "medium" | "high" | "critical";
  subject: string;
  description?: string | null;
  assignedEmployeeId?: string | null;
  scheduledDate?: string;
}): Promise<Wave7ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!hasTenantPermission(ctx, "maintenance.manage")) {
    return { status: "error", message: "ليست لديك صلاحية إنشاء طلبات الصيانة." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("create_maintenance_request", {
    p_tenant_id: ctx.activeTenant.id,
    p_equipment_id: input.equipmentId,
    p_branch_id: input.branchId || null,
    p_maintenance_type: input.maintenanceType,
    p_priority: input.priority,
    p_subject: input.subject,
    p_description: input.description || null,
    p_assigned_employee_id: input.assignedEmployeeId || null,
    p_scheduled_date: input.scheduledDate || new Date().toISOString().slice(0, 10),
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/maintenance");
  return { status: "success", message: "تم تسجيل أمر الصيانة بنجاح." };
}

export async function updateMaintenanceRequestStatusAction(input: {
  requestId: string;
  status: "new" | "in_progress" | "repaired" | "scrap";
  downtimeHours?: number;
  sparePartsCost?: number;
  resolutionNotes?: string | null;
}): Promise<Wave7ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!hasTenantPermission(ctx, "maintenance.manage")) {
    return { status: "error", message: "ليست لديك صلاحية تحديث أوامر الصيانة." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("update_maintenance_request_status", {
    p_request_id: input.requestId,
    p_status: input.status,
    p_downtime_hours: input.downtimeHours ?? 0,
    p_spare_parts_cost: input.sparePartsCost ?? 0,
    p_resolution_notes: input.resolutionNotes || null,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/maintenance");
  return { status: "success", message: "تم تحديث حالة الصيانة وسجل المعدة." };
}

// =============================================================================
// 6. Quality Management
// =============================================================================
export async function createQualityCheckAction(input: {
  branchId?: string | null;
  checkStage: "incoming_shipment" | "in_process_mfg" | "final_product" | "return_inspection";
  itemId?: string | null;
  warehouseId?: string | null;
  referenceDoc?: string | null;
  sampleSize: number;
  inspectorEmployeeId?: string | null;
}): Promise<Wave7ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!hasTenantPermission(ctx, "quality.manage")) {
    return { status: "error", message: "ليست لديك صلاحية إنشاء فحوصات الجودة." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("create_quality_check", {
    p_tenant_id: ctx.activeTenant.id,
    p_branch_id: input.branchId || null,
    p_check_stage: input.checkStage,
    p_item_id: input.itemId || null,
    p_warehouse_id: input.warehouseId || null,
    p_reference_doc: input.referenceDoc || null,
    p_sample_size: input.sampleSize,
    p_inspector_employee_id: input.inspectorEmployeeId || null,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/quality");
  return { status: "success", message: "تم فتح طلب فحص الجودة بنجاح." };
}

export async function evaluateQualityCheckAction(input: {
  checkId: string;
  passedQty: number;
  failedQty: number;
  result: "pending" | "pass" | "conditional" | "fail";
  defectCategory?: string | null;
  correctiveAction?: string | null;
}): Promise<Wave7ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!hasTenantPermission(ctx, "quality.manage")) {
    return { status: "error", message: "ليست لديك صلاحية اعتماد فحوصات الجودة." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("evaluate_quality_check", {
    p_check_id: input.checkId,
    p_passed_qty: input.passedQty,
    p_failed_qty: input.failedQty,
    p_result: input.result,
    p_defect_category: input.defectCategory || null,
    p_corrective_action: input.correctiveAction || null,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/quality");
  return { status: "success", message: "تم حفظ نتيجة فحص الجودة والإجراء التصحيحي." };
}

// =============================================================================
// 7. Marketing Campaigns
// =============================================================================
export async function upsertMarketingCampaignAction(input: {
  campaignId?: string | null;
  branchId?: string | null;
  nameAr: string;
  channel: "email" | "whatsapp" | "sms" | "social";
  targetSegment: "all_customers" | "vip_customers" | "crm_leads" | "inactive_customers";
  subjectOrHeadline?: string | null;
  messageTemplate: string;
  budgetAmount: number;
}): Promise<Wave7ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!hasTenantPermission(ctx, "marketing.manage")) {
    return { status: "error", message: "ليست لديك صلاحية إدارة الحملات التسويقية." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("upsert_marketing_campaign", {
    p_tenant_id: ctx.activeTenant.id,
    p_campaign_id: input.campaignId || null,
    p_branch_id: input.branchId || null,
    p_name_ar: input.nameAr,
    p_channel: input.channel,
    p_target_segment: input.targetSegment,
    p_subject_or_headline: input.subjectOrHeadline || null,
    p_message_template: input.messageTemplate,
    p_budget_amount: input.budgetAmount,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/marketing");
  return { status: "success", message: "تم حفظ الحملة التسويقية وحساب الجمهور المستهدف." };
}

export async function launchMarketingCampaignAction(
  campaignId: string
): Promise<Wave7ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!hasTenantPermission(ctx, "marketing.manage")) {
    return { status: "error", message: "ليست لديك صلاحية إطلاق الحملات التسويقية." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("launch_marketing_campaign", {
    p_campaign_id: campaignId,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/marketing");
  revalidatePath("/settings/integrations");
  return {
    status: "success",
    message: "تم إطلاق الحملة وتسجيل الإرسال في سجل القنوات بنجاح.",
  };
}

export async function recordMarketingMetricsAction(input: {
  campaignId: string;
  spentAmount: number;
  conversionsCount: number;
  attributedRevenue: number;
  status: "draft" | "scheduled" | "running" | "completed" | "paused";
}): Promise<Wave7ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!hasTenantPermission(ctx, "marketing.manage")) {
    return { status: "error", message: "ليست لديك صلاحية تحديث مؤشرات الحملة." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("record_marketing_campaign_metrics", {
    p_campaign_id: input.campaignId,
    p_spent_amount: input.spentAmount,
    p_conversions_count: input.conversionsCount,
    p_attributed_revenue: input.attributedRevenue,
    p_status: input.status,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/marketing");
  return { status: "success", message: "تم تحديث نتائج وعائد الحملة التسويقية." };
}
