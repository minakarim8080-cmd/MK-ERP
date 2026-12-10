import "server-only";

import { getInventoryValuationReport } from "@/lib/inventory/queries";
import { getPartyAgingReport } from "@/lib/parties/queries";
import {
  getBranchComparisonReport,
  getExecutiveDashboardKpis,
} from "@/lib/reports/queries";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  AiDocumentExtractionRecord,
  AiInteractionRecord,
  AiRiskSignal,
} from "@/types";

export interface AiCenterData {
  interactions: AiInteractionRecord[];
  extractions: AiDocumentExtractionRecord[];
  riskSignals: AiRiskSignal[];
  providerConfigured: boolean;
}

export async function getAiCenterData(
  tenantId: string,
  currencyCode: string,
  branchId?: string | "all",
  canFinancialAnalyst = true
): Promise<AiCenterData> {
  const supabase = await createSupabaseServerClient();
  const branchParam = branchId && branchId !== "all" ? branchId : null;

  const [interactionsRes, extractionsRes, kpis, arAging, inventory, branches] =
    await Promise.all([
      supabase
        .from("ai_interactions")
        .select(
          "id, tenant_id, branch_id, user_id, intent, prompt_text, tools_executed, response_markdown, data_snapshot, provider_used, prompt_tokens, completion_tokens, created_at"
        )
        .eq("tenant_id", tenantId)
        .order("created_at", { ascending: false })
        .limit(25),
      supabase
        .from("ai_document_extractions")
        .select(
          "id, tenant_id, branch_id, document_type, source_filename, raw_text, extracted_data, suggested_journal, confidence_score, status, review_notes, created_by, reviewed_by, reviewed_at, created_at"
        )
        .eq("tenant_id", tenantId)
        .order("created_at", { ascending: false })
        .limit(30),
      canFinancialAnalyst
        ? getExecutiveDashboardKpis(tenantId, branchParam)
        : Promise.resolve(null),
      canFinancialAnalyst
        ? getPartyAgingReport(tenantId, "customer", null, branchParam)
        : Promise.resolve([]),
      canFinancialAnalyst
        ? getInventoryValuationReport(tenantId, null, branchParam)
        : Promise.resolve([]),
      canFinancialAnalyst
        ? getBranchComparisonReport(tenantId, null, null)
        : Promise.resolve([]),
    ]);

  const riskSignals: AiRiskSignal[] = [];

  if (canFinancialAnalyst && kpis) {
    const overdue60Plus = arAging.reduce(
      (sum, row) => sum + row.days_61_90 + row.days_over_90,
      0
    );
    const overLimitCount = arAging.filter(
      (r) => r.credit_limit > 0 && r.total_balance > r.credit_limit
    ).length;

    if (overdue60Plus > 0 || overLimitCount > 0) {
      riskSignals.push({
        id: "ar-overdue",
        severity: "critical",
        titleAr: "مخاطر تحصيل الذمم المدينة المتأخرة",
        detailAr: `يوجد ذمم متأخرة أكثر من 60 يومًا بقيمة إجمالية ${overdue60Plus.toFixed(2)} ${currencyCode} وعدد (${overLimitCount}) عميل متجاوز لحد الائتمان.`,
        metricValue: `${overdue60Plus.toLocaleString("en-US", { minimumFractionDigits: 2 })} ${currencyCode}`,
        href: "/parties/aging",
      });
    }

    if (kpis.low_stock_count > 0) {
      const lowItems = inventory
        .filter((i) => i.is_low_stock)
        .slice(0, 3)
        .map((i) => i.item_name_ar)
        .join("، ");
      riskSignals.push({
        id: "low-stock",
        severity: "warning",
        titleAr: "أصناف تحت حد إعادة الطلب",
        detailAr: `عدد (${kpis.low_stock_count}) صنف/مستودع عند أو أقل من الحد الأدنى للمخزون${lowItems ? `: ${lowItems}` : ""}.`,
        metricValue: `${kpis.low_stock_count} تنبيه`,
        href: "/inventory",
      });
    }

    if (kpis.pending_drafts_count > 0) {
      riskSignals.push({
        id: "pending-drafts",
        severity: "info",
        titleAr: "مسودات مالية بانتظار الاعتماد والترحيل",
        detailAr: `يوجد ${kpis.pending_drafts_count} مستند/قيد بحالة مسودة لم يُرحّل بعد إلى الأستاذ العام.`,
        metricValue: `${kpis.pending_drafts_count} مسودة`,
        href: "/approvals",
      });
    }

    if (kpis.cash_and_bank_balance < kpis.total_payables && kpis.total_payables > 0) {
      riskSignals.push({
        id: "liquidity-coverage",
        severity: "warning",
        titleAr: "مؤشر تغطية السيولة للموردين",
        detailAr: `رصيد النقدية والبنوك (${kpis.cash_and_bank_balance.toFixed(2)}) أقل من إجمالي الذمم الدائنة المستحقة (${kpis.total_payables.toFixed(2)}).`,
        metricValue: `${(kpis.cash_and_bank_balance - kpis.total_payables).toFixed(2)} ${currencyCode}`,
        href: "/treasury",
      });
    }

    const lossBranches = branches.filter((b) => b.net_profit < 0);
    if (lossBranches.length > 0) {
      riskSignals.push({
        id: "branch-loss",
        severity: "warning",
        titleAr: "فروع تحقق صافي خسارة تشغيلية",
        detailAr: `الفروع التالية تسجل صافي خسارة حاليًا: ${lossBranches.map((b) => b.branch_name_ar).join("، ")}.`,
        metricValue: `${lossBranches.length} فرع`,
        href: "/reports",
      });
    }
  }

  return {
    interactions: (interactionsRes.data ?? []) as AiInteractionRecord[],
    extractions: (extractionsRes.data ?? []) as AiDocumentExtractionRecord[],
    riskSignals,
    providerConfigured: Boolean(process.env.OPENAI_API_KEY),
  };
}
