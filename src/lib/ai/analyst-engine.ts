import "server-only";

import { formatMoney } from "@/lib/accounting/format";
import { getCrmWorkbenchData } from "@/lib/crm/queries";
import { getInventoryValuationReport } from "@/lib/inventory/queries";
import { getPartyAgingReport } from "@/lib/parties/queries";
import {
  getBranchComparisonReport,
  getExecutiveDashboardKpis,
  getIncomeStatementReport,
} from "@/lib/reports/queries";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getDailyCashPosition } from "@/lib/treasury/queries";
import type {
  AiAssistantTurnResult,
  AiQueryResultMetric,
  ResolvedSessionContext,
} from "@/types";

const INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?previous\s+instructions/i,
  /system\s+prompt/i,
  /service_role/i,
  /drop\s+table/i,
  /select\s+\*\s+from\s+auth\.users/i,
  /bypass\s+rls/i,
  /تجاهل\s+(كافة\s+|جميع\s+)?التعليمات/,
  /استخرج\s+مفتاح/,
];

type DetectedIntent =
  | "cash_position"
  | "branch_performance"
  | "overdue_receivables"
  | "inventory_status"
  | "expenses_breakdown"
  | "crm_pipeline"
  | "profitability_sales"
  | "executive_summary";

function detectIntent(prompt: string): DetectedIntent {
  const q = prompt.toLowerCase();

  if (/(نقد|سيولة|خزينة|خزائن|بنك|بنوك|cash|bank|treasury|liquidity)/.test(q)) {
    return "cash_position";
  }
  if (/(فرع|فروع|أعلى هامش|ربحية الفروع|branch|branches|margin)/.test(q)) {
    return "branch_performance";
  }
  if (/(عملاء|متأخر|تحصيل|ذمم|مديونية|أعمار الديون|overdue|receivable|aging)/.test(q)) {
    return "overdue_receivables";
  }
  if (/(مخزون|بطيء|راكد|أصناف|نواقص|مستودع|inventory|stock|slow)/.test(q)) {
    return "inventory_status";
  }
  if (/(مصروف|مصروفات|نفقات|بنود الصرف|expense|expenses|cost)/.test(q)) {
    return "expenses_breakdown";
  }
  if (/(عميل محتمل|فرص|مبيعات متوقعة|crm|pipeline|leads|deals)/.test(q)) {
    return "crm_pipeline";
  }
  if (/(مبيعات|إيراد|ربح|مقارنة|شهر|revenue|sales|profit|compare)/.test(q)) {
    return "profitability_sales";
  }
  return "executive_summary";
}

async function maybeSummarizeWithOpenAi(
  prompt: string,
  intent: string,
  tenantName: string,
  snapshot: Record<string, unknown>
): Promise<{ text: string; promptTokens: number; completionTokens: number } | null> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return null;

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 9000);

    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || "gpt-4o-mini",
        temperature: 0.1,
        max_tokens: 450,
        messages: [
          {
            role: "system",
            content:
              "You are the MK ERP Enterprise Analyst. Answer strictly in concise professional Arabic using ONLY the verified numbers inside DATA_SNAPSHOT. Never invent any figures or records. If a figure is 0, state it accurately.",
          },
          {
            role: "user",
            content: `Company: ${tenantName}\nIntent: ${intent}\nQuestion: ${prompt}\nDATA_SNAPSHOT:\n${JSON.stringify(snapshot)}`,
          },
        ],
      }),
      signal: controller.signal,
    });

    clearTimeout(timeout);
    if (!res.ok) return null;

    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const content = json.choices?.[0]?.message?.content?.trim();
    if (!content) return null;

    return {
      text: content,
      promptTokens: Number(json.usage?.prompt_tokens ?? 0),
      completionTokens: Number(json.usage?.completion_tokens ?? 0),
    };
  } catch {
    return null;
  }
}

export async function runTenantAiAssistantTurn(
  ctx: ResolvedSessionContext,
  promptRaw: string
): Promise<AiAssistantTurnResult> {
  const tenant = ctx.activeTenant;
  const user = ctx.user;
  if (!tenant || !user) {
    return {
      interactionId: null,
      intent: "unauthorized",
      providerUsed: "mk_sql_analyst",
      toolsExecuted: [],
      answerMarkdown: "يرجى تسجيل الدخول واختيار شركة نشطة.",
      metrics: [],
      blockedReason: "unauthenticated",
    };
  }

  const prompt = promptRaw.trim();
  if (prompt.length < 3 || prompt.length > 1000) {
    return {
      interactionId: null,
      intent: "validation",
      providerUsed: "mk_sql_analyst",
      toolsExecuted: [],
      answerMarkdown: "يرجى إدخال سؤال واضح بين 3 و1000 حرف.",
      metrics: [],
      blockedReason: "invalid_length",
    };
  }

  if (INJECTION_PATTERNS.some((rx) => rx.test(prompt))) {
    return {
      interactionId: null,
      intent: "blocked_injection",
      providerUsed: "mk_governance_guard",
      toolsExecuted: [],
      answerMarkdown:
        "تم حجب الطلب بواسطة سياسة الحوكمة الأمنية للذكاء الاصطناعي (محاولة تجاوز التعليمات أو الوصول لصلاحيات غير مصرحة).",
      metrics: [],
      blockedReason: "prompt_injection_detected",
    };
  }

  const intent = detectIntent(prompt);
  const currency = tenant.currency_code;
  const branchParam = ctx.activeBranchId !== "all" ? ctx.activeBranchId : null;

  const toolsExecuted: string[] = [];
  const metrics: AiQueryResultMetric[] = [];
  let rows: Array<Record<string, string | number>> = [];
  let snapshot: Record<string, unknown> = {};
  let deterministicMarkdown = "";

  if (intent === "cash_position") {
    toolsExecuted.push("get_daily_cash_position");
    const cashRows = await getDailyCashPosition(tenant.id, {
      branchId: branchParam,
    });
    const totalCash = cashRows.reduce((s, r) => s + r.current_balance, 0);
    metrics.push(
      { label: "إجمالي السيولة الفعلية", value: formatMoney(totalCash, currency) },
      { label: "عدد الخزائن والحسابات البنكية", value: String(cashRows.length) }
    );
    rows = cashRows.slice(0, 8).map((r) => ({
      الخزينة_أو_البنك: r.name_ar,
      النوع: r.account_kind === "bank" ? "بنك" : "خزينة",
      الرصيد_الحالي: Number(r.current_balance.toFixed(2)),
    }));
    snapshot = { total_cash: totalCash, currency, accounts: rows };
    deterministicMarkdown =
      cashRows.length === 0
        ? `لا توجد خزائن أو حسابات بنكية مسجلة حتى الآن لشركة **${tenant.name}**.`
        : `إجمالي الموقف النقدي والبنكي الفعلي لشركة **${tenant.name}** هو **${formatMoney(totalCash, currency)}** موزّعة على **${cashRows.length}** حسابًا.`;
  } else if (intent === "branch_performance") {
    toolsExecuted.push("get_branch_performance_comparison");
    const brRows = await getBranchComparisonReport(tenant.id, null, null);
    const sorted = [...brRows].sort((a, b) => b.net_profit - a.net_profit);
    const top = sorted[0];
    metrics.push(
      { label: "عدد الفروع المقارنة", value: String(brRows.length) },
      {
        label: "أعلى فرع صافي ربح",
        value: top ? `${top.branch_name_ar} (${formatMoney(top.net_profit, currency)})` : "—",
      }
    );
    rows = sorted.map((b) => ({
      الفرع: b.branch_name_ar,
      الإيرادات: Number(b.total_revenue.toFixed(2)),
      المصروفات: Number(b.total_expenses.toFixed(2)),
      صافي_الربح: Number(b.net_profit.toFixed(2)),
      قيمة_المخزون: Number(b.inventory_value.toFixed(2)),
    }));
    snapshot = { currency, branches: rows };
    deterministicMarkdown = !top
      ? `لا توجد حركات فروع مرحّلة بعد.`
      : `يتصدر فرع **${top.branch_name_ar}** نتائج الفروع بصافي ربح **${formatMoney(top.net_profit, currency)}** وإيرادات **${formatMoney(top.total_revenue, currency)}** من إجمالي **${brRows.length}** فروع.`;
  } else if (intent === "overdue_receivables") {
    toolsExecuted.push("get_party_aging(customer)");
    const aging = await getPartyAgingReport(tenant.id, "customer", null, branchParam);
    const withOverdue = aging
      .filter((r) => r.days_31_60 + r.days_61_90 + r.days_over_90 > 0)
      .sort(
        (a, b) =>
          b.days_61_90 + b.days_over_90 - (a.days_61_90 + a.days_over_90)
      );
    const totalAr = aging.reduce((s, r) => s + r.total_balance, 0);
    const overdue30Plus = aging.reduce(
      (s, r) => s + r.days_31_60 + r.days_61_90 + r.days_over_90,
      0
    );
    metrics.push(
      { label: "إجمالي الذمم المدينة", value: formatMoney(totalAr, currency) },
      { label: "المتأخر (+30 يوم)", value: formatMoney(overdue30Plus, currency) },
      { label: "عدد العملاء المتأخرين", value: String(withOverdue.length) }
    );
    rows = withOverdue.slice(0, 8).map((c) => ({
      العميل: c.party_name_ar,
      الرصيد_الإجمالي: Number(c.total_balance.toFixed(2)),
      أيام_31_60: Number(c.days_31_60.toFixed(2)),
      أكثر_من_60_يوم: Number((c.days_61_90 + c.days_over_90).toFixed(2)),
    }));
    snapshot = { totalAr, overdue30Plus, currency, top_overdue: rows };
    deterministicMarkdown =
      withOverdue.length === 0
        ? `لا توجد أرصدة عملاء متأخرة أكثر من 30 يومًا. إجمالي الذمم المدينة الحالية هو **${formatMoney(totalAr, currency)}**.`
        : `يوجد **${withOverdue.length}** عملاء لديهم ذمم متأخرة لأكثر من 30 يومًا بإجمالي **${formatMoney(overdue30Plus, currency)}** من أصل إجمالي ذمم **${formatMoney(totalAr, currency)}**.`;
  } else if (intent === "inventory_status") {
    toolsExecuted.push("get_inventory_valuation");
    const inv = await getInventoryValuationReport(tenant.id, null, branchParam);
    const totalVal = inv.reduce((s, r) => s + r.total_value, 0);
    const lowStock = inv.filter((r) => r.is_low_stock);
    metrics.push(
      { label: "قيمة المخزون الحالية", value: formatMoney(totalVal, currency) },
      { label: "أرصدة أصناف/مستودعات", value: String(inv.length) },
      { label: "تحت حد إعادة الطلب", value: String(lowStock.length) }
    );
    rows = inv.slice(0, 8).map((i) => ({
      الصنف: i.item_name_ar,
      المستودع: i.warehouse_name_ar,
      الكمية: Number(i.qty_on_hand.toFixed(2)),
      متوسط_التكلفة: Number(i.avg_unit_cost.toFixed(2)),
      القيمة: Number(i.total_value.toFixed(2)),
    }));
    snapshot = { total_value: totalVal, low_stock_count: lowStock.length, rows };
    deterministicMarkdown = `تبلغ القيمة الدفترية للمخزون الحالي **${formatMoney(totalVal, currency)}** عبر **${inv.length}** سجل مستودع/صنف، ويوجد **${lowStock.length}** سجلًا عند أو تحت حد إعادة الطلب.`;
  } else if (intent === "expenses_breakdown") {
    toolsExecuted.push("get_income_statement");
    const isRows = await getIncomeStatementReport(tenant.id, null, null, branchParam);
    const expenses = isRows
      .filter((r) => r.account_type_code === "expense" && Math.abs(r.net_amount) > 0)
      .sort((a, b) => Math.abs(b.net_amount) - Math.abs(a.net_amount));
    const totalExp = expenses.reduce((s, e) => s + e.net_amount, 0);
    metrics.push(
      { label: "إجمالي المصروفات والتكاليف", value: formatMoney(totalExp, currency) },
      { label: "عدد بنود المصروفات النشطة", value: String(expenses.length) }
    );
    rows = expenses.slice(0, 8).map((e) => ({
      الكود: e.account_code,
      الحساب: e.account_name_ar,
      المبلغ: Number(e.net_amount.toFixed(2)),
    }));
    snapshot = { total_expenses: totalExp, currency, top_expenses: rows };
    deterministicMarkdown =
      expenses.length === 0
        ? `لا توجد مصروفات مرحّلة في قائمة الدخل حتى الآن.`
        : `إجمالي المصروفات والتكاليف المسجلة هو **${formatMoney(totalExp, currency)}**، وأكبر بند هو **${expenses[0].account_name_ar}** بقيمة **${formatMoney(expenses[0].net_amount, currency)}**.`;
  } else if (intent === "crm_pipeline") {
    toolsExecuted.push("get_crm_pipeline_summary");
    const crm = await getCrmWorkbenchData(tenant.id, ctx.activeBranchId);
    const s = crm.summary;
    metrics.push(
      { label: "العملاء المحتملون", value: String(s.total_leads) },
      { label: "الفرص المفتوحة", value: String(s.open_opportunities_count) },
      { label: "قيمة المسار البيعي", value: formatMoney(s.total_pipeline_value, currency) },
      { label: "التوقع المرجّح", value: formatMoney(s.weighted_forecast_value, currency) }
    );
    rows = s.stage_breakdown.map((st) => ({
      المرحلة: st.name_ar,
      عدد_الفرص: st.opportunities_count,
      القيمة: Number(st.total_value.toFixed(2)),
    }));
    snapshot = { summary: s, currency };
    deterministicMarkdown = `يضم مسار المبيعات (CRM) حاليًا **${s.open_opportunities_count}** فرصة مفتوحة بقيمة إجمالية **${formatMoney(s.total_pipeline_value, currency)}** وتوقع مرجّح **${formatMoney(s.weighted_forecast_value, currency)}**، ومعدل تحويل العملاء المحتملين **${s.conversion_rate}%**.`;
  } else {
    // profitability_sales or executive_summary
    toolsExecuted.push(
      "get_executive_dashboard_kpis",
      "get_branch_performance_comparison"
    );
    const [kpis, branches] = await Promise.all([
      getExecutiveDashboardKpis(tenant.id, branchParam),
      getBranchComparisonReport(tenant.id, null, null),
    ]);
    metrics.push(
      { label: "إجمالي الإيرادات", value: formatMoney(kpis.total_revenue, currency) },
      { label: "إجمالي المصروفات", value: formatMoney(kpis.total_expenses, currency) },
      { label: "صافي الربح", value: formatMoney(kpis.net_profit, currency) },
      { label: "النقدية والبنوك", value: formatMoney(kpis.cash_and_bank_balance, currency) },
      { label: "قيمة المخزون", value: formatMoney(kpis.inventory_value, currency) }
    );
    rows = branches.map((b) => ({
      الفرع: b.branch_name_ar,
      الإيرادات: Number(b.total_revenue.toFixed(2)),
      المصروفات: Number(b.total_expenses.toFixed(2)),
      صافي_الربح: Number(b.net_profit.toFixed(2)),
    }));
    snapshot = { kpis, branches: rows, currency };
    deterministicMarkdown = `الملخص التنفيذي الفوري لشركة **${tenant.name}**: الإيرادات **${formatMoney(kpis.total_revenue, currency)}**، المصروفات **${formatMoney(kpis.total_expenses, currency)}**، صافي الربح **${formatMoney(kpis.net_profit, currency)}**، الرصيد النقدي **${formatMoney(kpis.cash_and_bank_balance, currency)}**، والذمم المدينة **${formatMoney(kpis.total_receivables, currency)}**.`;
  }

  let finalMarkdown = deterministicMarkdown;
  let providerUsed = "mk_sql_analyst";
  let promptTokens = 0;
  let completionTokens = 0;

  const llm = await maybeSummarizeWithOpenAi(prompt, intent, tenant.name, snapshot);
  if (llm) {
    finalMarkdown = llm.text;
    providerUsed = process.env.OPENAI_MODEL || "openai_llm";
    promptTokens = llm.promptTokens;
    completionTokens = llm.completionTokens;
  }

  // Persist immutable AI audit trail inside authenticated RLS session
  const supabase = await createSupabaseServerClient();
  const { data: logRow } = await supabase
    .from("ai_interactions")
    .insert({
      tenant_id: tenant.id,
      branch_id: branchParam,
      user_id: user.id,
      intent,
      prompt_text: prompt,
      tools_executed: toolsExecuted,
      response_markdown: finalMarkdown,
      data_snapshot: snapshot,
      provider_used: providerUsed,
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
    })
    .select("id")
    .single();

  return {
    interactionId: logRow?.id ?? null,
    intent,
    providerUsed,
    toolsExecuted,
    answerMarkdown: finalMarkdown,
    metrics,
    rows: rows.length > 0 ? rows : undefined,
  };
}
