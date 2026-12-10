"use server";

import { revalidatePath } from "next/cache";
import { runTenantAiAssistantTurn } from "@/lib/ai/analyst-engine";
import { recordAuditLog } from "@/lib/audit";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { AiAssistantTurnResult, AiDocumentType } from "@/types";

export async function askAiAssistantAction(
  prompt: string
): Promise<AiAssistantTurnResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant || !ctx.user) {
    return {
      interactionId: null,
      intent: "unauthorized",
      providerUsed: "mk_sql_analyst",
      toolsExecuted: [],
      answerMarkdown: "يرجى تسجيل الدخول أولاً.",
      metrics: [],
      blockedReason: "unauthenticated",
    };
  }

  if (!hasTenantPermission(ctx, "ai.access")) {
    return {
      interactionId: null,
      intent: "forbidden",
      providerUsed: "mk_governance_guard",
      toolsExecuted: [],
      answerMarkdown:
        "ليست لديك صلاحية الوصول إلى المساعد الذكي (ai.access).",
      metrics: [],
      blockedReason: "permission_denied",
    };
  }

  const result = await runTenantAiAssistantTurn(ctx, prompt);
  revalidatePath("/ai");
  return result;
}

export interface AiDocumentActionResult {
  status: "success" | "error";
  message: string;
}

function parseDocumentTextFields(
  rawText: string,
  currencyCode: string
): {
  vendor_or_party: string;
  document_number: string;
  document_date: string;
  subtotal: number;
  tax_amount: number;
  total_amount: number;
  currency_code: string;
  confidence: number;
} {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const invoiceMatch = rawText.match(/(?:INV|رقم|فاتورة|#)[:\s-]*([A-Z0-9-]{3,20})/i);
  const dateMatch = rawText.match(/(\d{4}-\d{2}-\d{2})/);
  const totalMatch = rawText.match(/(?:total|الإجمالي|الاجمالي|المبلغ)[:\s]*([0-9]+(?:\.[0-9]{1,2})?)/i);
  const taxMatch = rawText.match(/(?:vat|tax|ضريبة|القيمة المضافة)[:\s]*([0-9]+(?:\.[0-9]{1,2})?)/i);

  const totalAmount = totalMatch ? Number(totalMatch[1]) : 0;
  const taxAmount = taxMatch ? Number(taxMatch[1]) : 0;
  const subtotal = Math.max(0, Number((totalAmount - taxAmount).toFixed(2)));

  let score = 45;
  if (invoiceMatch) score += 15;
  if (dateMatch) score += 15;
  if (totalAmount > 0) score += 20;

  return {
    vendor_or_party: lines[0]?.slice(0, 80) || "غير محدد من النص",
    document_number: invoiceMatch?.[1] || "DRAFT-OCR",
    document_date: dateMatch?.[1] || new Date().toISOString().slice(0, 10),
    subtotal,
    tax_amount: taxAmount,
    total_amount: totalAmount,
    currency_code: currencyCode,
    confidence: Math.min(95, score),
  };
}

export async function stageAiDocumentAction(input: {
  document_type: AiDocumentType;
  source_filename: string;
  raw_text: string;
}): Promise<AiDocumentActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant || !ctx.user) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!hasTenantPermission(ctx, "ai.access")) {
    return { status: "error", message: "ليست لديك صلاحية ai.access." };
  }

  const rawText = input.raw_text.trim();
  if (rawText.length < 10) {
    return {
      status: "error",
      message: "يرجى إدخال نص المستند أو الفاتورة لاستخلاص البيانات.",
    };
  }

  const parsed = parseDocumentTextFields(
    rawText,
    ctx.activeTenant.currency_code
  );
  const isPurchaseOrExpense =
    input.document_type === "purchase_invoice" ||
    input.document_type === "expense_receipt";

  const suggestedJournal =
    parsed.total_amount > 0
      ? {
          balanced: true,
          lines: [
            {
              role: isPurchaseOrExpense ? "حساب المصروف / المخزون" : "حساب العميل / الصندوق",
              debit: isPurchaseOrExpense ? parsed.subtotal : parsed.total_amount,
              credit: 0,
              description: `${parsed.vendor_or_party} (${parsed.document_number})`,
            },
            ...(parsed.tax_amount > 0 && isPurchaseOrExpense
              ? [
                  {
                    role: "ضريبة القيمة المضافة - مدخلات",
                    debit: parsed.tax_amount,
                    credit: 0,
                    description: `ضريبة ${parsed.document_number}`,
                  },
                ]
              : []),
            {
              role: isPurchaseOrExpense ? "حساب المورد / الخزينة" : "إيراد المبيعات",
              debit: 0,
              credit: isPurchaseOrExpense ? parsed.total_amount : parsed.subtotal,
              description: `طرف مقابل ${parsed.document_number}`,
            },
            ...(parsed.tax_amount > 0 && !isPurchaseOrExpense
              ? [
                  {
                    role: "ضريبة القيمة المضافة - مخرجات",
                    debit: 0,
                    credit: parsed.tax_amount,
                    description: `ضريبة ${parsed.document_number}`,
                  },
                ]
              : []),
          ],
        }
      : { balanced: false, lines: [] };

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("ai_document_extractions")
    .insert({
      tenant_id: ctx.activeTenant.id,
      branch_id: ctx.activeBranchId !== "all" ? ctx.activeBranchId : null,
      document_type: input.document_type,
      source_filename: input.source_filename.trim() || "document.txt",
      raw_text: rawText,
      extracted_data: {
        vendor_or_party: parsed.vendor_or_party,
        document_number: parsed.document_number,
        document_date: parsed.document_date,
        subtotal: parsed.subtotal,
        tax_amount: parsed.tax_amount,
        total_amount: parsed.total_amount,
        currency_code: parsed.currency_code,
      },
      suggested_journal: suggestedJournal,
      confidence_score: parsed.confidence,
      status: "pending_review",
      created_by: ctx.user.id,
    })
    .select("id")
    .single();

  if (error) {
    return { status: "error", message: error.message };
  }

  await recordAuditLog({
    tenantId: ctx.activeTenant.id,
    actorUserId: ctx.user.id,
    actorScope: "tenant",
    action: "ai.document_staged_for_review",
    entityType: "ai_document_extraction",
    entityId: data?.id ?? null,
    metadata: {
      document_type: input.document_type,
      filename: input.source_filename,
      confidence: parsed.confidence,
    },
  });

  revalidatePath("/ai");
  return {
    status: "success",
    message:
      "تم استخلاص البيانات وإدراجها في قائمة انتظار الاعتماد البشري (لم يتم ترحيل أي قيد).",
  };
}

export async function reviewAiDocumentAction(
  extractionId: string,
  decision: "approved" | "rejected",
  notes?: string
): Promise<AiDocumentActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant || !ctx.user) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!hasTenantPermission(ctx, "ai.documents.review")) {
    return {
      status: "error",
      message: "ليست لديك صلاحية مراجعة واعتماد المستندات (ai.documents.review).",
    };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase
    .from("ai_document_extractions")
    .update({
      status: decision,
      review_notes: notes?.trim() || null,
      reviewed_by: ctx.user.id,
      reviewed_at: new Date().toISOString(),
    })
    .eq("id", extractionId)
    .eq("tenant_id", ctx.activeTenant.id)
    .eq("status", "pending_review");

  if (error) {
    return { status: "error", message: error.message };
  }

  await recordAuditLog({
    tenantId: ctx.activeTenant.id,
    actorUserId: ctx.user.id,
    actorScope: "tenant",
    action: `ai.document_${decision}`,
    entityType: "ai_document_extraction",
    entityId: extractionId,
    metadata: { decision, notes: notes ?? null },
  });

  revalidatePath("/ai");
  return {
    status: "success",
    message:
      decision === "approved"
        ? "تم اعتماد بيانات المستخلص (جاهز لإنشاء القيد اليدوي أو الفاتورة)."
        : "تم رفض المستخلص وتوثيق السبب.",
  };
}
