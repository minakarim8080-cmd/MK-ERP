import "server-only";

import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  CrmActivityRecord,
  CrmLeadRecord,
  CrmOpportunityRecord,
  CrmPipelineRecord,
  CrmPipelineSummary,
  CrmStageRecord,
} from "@/types";

const EMPTY_SUMMARY: CrmPipelineSummary = {
  total_leads: 0,
  qualified_leads: 0,
  converted_leads: 0,
  open_opportunities_count: 0,
  total_pipeline_value: 0,
  weighted_forecast_value: 0,
  won_value: 0,
  won_count: 0,
  lost_count: 0,
  conversion_rate: 0,
  overdue_activities_count: 0,
  stage_breakdown: [],
};

export interface CrmWorkbenchData {
  pipelines: CrmPipelineRecord[];
  stages: CrmStageRecord[];
  leads: CrmLeadRecord[];
  opportunities: CrmOpportunityRecord[];
  activities: CrmActivityRecord[];
  summary: CrmPipelineSummary;
}

export async function getCrmWorkbenchData(
  tenantId: string,
  branchId?: string | "all"
): Promise<CrmWorkbenchData> {
  const supabase = await createSupabaseServerClient();
  const branchUuid = branchId && branchId !== "all" ? branchId : null;

  let leadsQuery = supabase
    .from("crm_leads")
    .select(
      "id, tenant_id, branch_id, lead_code, full_name, company_name, email, phone, source, score, status, expected_value, assigned_to, notes, tags, converted_customer_id, converted_opportunity_id, converted_at, created_at"
    )
    .eq("tenant_id", tenantId)
    .order("created_at", { ascending: false })
    .limit(120);

  let oppsQuery = supabase
    .from("crm_opportunities")
    .select(
      `
      id, tenant_id, branch_id, pipeline_id, stage_id, customer_id, lead_id,
      title, expected_revenue, probability, expected_close_date, owner_user_id,
      status, lost_reason, notes, created_at,
      crm_stages ( name_ar ),
      customers ( name_ar ),
      branches ( name_ar, name )
    `
    )
    .eq("tenant_id", tenantId)
    .order("created_at", { ascending: false })
    .limit(120);

  let activitiesQuery = supabase
    .from("crm_activities")
    .select(
      "id, tenant_id, branch_id, activity_type, subject, description, due_date, status, lead_id, opportunity_id, customer_id, completed_at, created_at"
    )
    .eq("tenant_id", tenantId)
    .order("due_date", { ascending: true, nullsFirst: false })
    .limit(100);

  if (branchUuid) {
    leadsQuery = leadsQuery.or(`branch_id.eq.${branchUuid},branch_id.is.null`);
    oppsQuery = oppsQuery.or(`branch_id.eq.${branchUuid},branch_id.is.null`);
    activitiesQuery = activitiesQuery.or(
      `branch_id.eq.${branchUuid},branch_id.is.null`
    );
  }

  const [pipelinesRes, stagesRes, leadsRes, oppsRes, activitiesRes, summaryRes] =
    await Promise.all([
      supabase
        .from("crm_pipelines")
        .select("id, tenant_id, name_ar, name_en, is_default, is_active, created_at")
        .eq("tenant_id", tenantId)
        .eq("is_active", true)
        .order("is_default", { ascending: false }),
      supabase
        .from("crm_stages")
        .select(
          "id, tenant_id, pipeline_id, code, name_ar, name_en, sort_order, win_probability, is_won, is_lost, color_token"
        )
        .eq("tenant_id", tenantId)
        .order("sort_order", { ascending: true }),
      leadsQuery,
      oppsQuery,
      activitiesQuery,
      supabase.rpc("get_crm_pipeline_summary", {
        p_tenant_id: tenantId,
        p_branch_id: branchUuid,
      }),
    ]);

  const rawSummary = Array.isArray(summaryRes.data)
    ? summaryRes.data[0]
    : summaryRes.data;

  const summary: CrmPipelineSummary = rawSummary
    ? {
        total_leads: Number(rawSummary.total_leads ?? 0),
        qualified_leads: Number(rawSummary.qualified_leads ?? 0),
        converted_leads: Number(rawSummary.converted_leads ?? 0),
        open_opportunities_count: Number(rawSummary.open_opportunities_count ?? 0),
        total_pipeline_value: Number(rawSummary.total_pipeline_value ?? 0),
        weighted_forecast_value: Number(rawSummary.weighted_forecast_value ?? 0),
        won_value: Number(rawSummary.won_value ?? 0),
        won_count: Number(rawSummary.won_count ?? 0),
        lost_count: Number(rawSummary.lost_count ?? 0),
        conversion_rate: Number(rawSummary.conversion_rate ?? 0),
        overdue_activities_count: Number(rawSummary.overdue_activities_count ?? 0),
        stage_breakdown: Array.isArray(rawSummary.stage_breakdown)
          ? rawSummary.stage_breakdown
          : [],
      }
    : EMPTY_SUMMARY;

  interface RawOppRow {
    id: string;
    tenant_id: string;
    branch_id: string | null;
    pipeline_id: string;
    stage_id: string;
    customer_id: string | null;
    lead_id: string | null;
    title: string;
    expected_revenue: number;
    probability: number;
    expected_close_date: string | null;
    owner_user_id: string | null;
    status: "open" | "won" | "lost";
    lost_reason: string | null;
    notes: string | null;
    created_at: string;
    crm_stages: { name_ar: string } | Array<{ name_ar: string }> | null;
    customers: { name_ar: string } | Array<{ name_ar: string }> | null;
    branches:
      | { name_ar: string | null; name: string }
      | Array<{ name_ar: string | null; name: string }>
      | null;
  }

  const pickOne = <T,>(v: T | T[] | null): T | null =>
    !v ? null : Array.isArray(v) ? (v[0] ?? null) : v;

  const opportunities: CrmOpportunityRecord[] = (
    (oppsRes.data ?? []) as unknown as RawOppRow[]
  ).map((o) => {
    const st = pickOne(o.crm_stages);
    const cu = pickOne(o.customers);
    const br = pickOne(o.branches);
    return {
      id: o.id,
      tenant_id: o.tenant_id,
      branch_id: o.branch_id,
      pipeline_id: o.pipeline_id,
      stage_id: o.stage_id,
      customer_id: o.customer_id,
      lead_id: o.lead_id,
      title: o.title,
      expected_revenue: Number(o.expected_revenue ?? 0),
      probability: Number(o.probability ?? 0),
      expected_close_date: o.expected_close_date,
      owner_user_id: o.owner_user_id,
      status: o.status,
      lost_reason: o.lost_reason,
      notes: o.notes,
      created_at: o.created_at,
      stage_name_ar: st?.name_ar ?? null,
      customer_name_ar: cu?.name_ar ?? null,
      branch_name_ar: br?.name_ar || br?.name || null,
    };
  });

  const leads: CrmLeadRecord[] = ((leadsRes.data ?? []) as CrmLeadRecord[]).map(
    (l) => ({
      ...l,
      score: Number(l.score ?? 0),
      expected_value: Number(l.expected_value ?? 0),
      tags: Array.isArray(l.tags) ? l.tags : [],
    })
  );

  return {
    pipelines: (pipelinesRes.data ?? []) as CrmPipelineRecord[],
    stages: (stagesRes.data ?? []) as CrmStageRecord[],
    leads,
    opportunities,
    activities: (activitiesRes.data ?? []) as CrmActivityRecord[],
    summary,
  };
}
