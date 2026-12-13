import "server-only";

import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  AccountRecord,
  BranchRecord,
  CustomerRecord,
  CustomerSubscriptionPlanRecord,
  CustomerSubscriptionRecord,
  DocumentAttachmentRecord,
  EmployeeRecord,
  ErpDocumentFolderRecord,
  ErpDocumentRecord,
  EsignRequestRecord,
  ItemRecord,
  KnowledgeArticleRecord,
  MaintenanceEquipmentRecord,
  MaintenanceRequestRecord,
  MarketingCampaignRecord,
  PublicEsignEnvelope,
  QualityCheckRecord,
  WarehouseRecord,
} from "@/types";

function unwrap<T>(val: T | T[] | null | undefined): T | null {
  if (!val) return null;
  return Array.isArray(val) ? (val[0] ?? null) : val;
}

function isMissingWave7Schema(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    error.message?.includes("does not exist") === true ||
    error.message?.includes("Could not find the table") === true
  );
}

// =============================================================================
// 1. Subscriptions & Recurring Contracts
// =============================================================================
export async function getSubscriptionsWorkbenchData(
  tenantId: string,
  branchId: string | "all" = "all"
): Promise<{
  migrationReady: boolean;
  plans: CustomerSubscriptionPlanRecord[];
  subscriptions: CustomerSubscriptionRecord[];
  customers: CustomerRecord[];
  branches: BranchRecord[];
  accounts: AccountRecord[];
  serviceItems: ItemRecord[];
}> {
  const supabase = await createSupabaseServerClient();

  let subQuery = supabase
    .from("customer_subscriptions")
    .select(
      "id, tenant_id, branch_id, subscription_number, customer_id, plan_id, title_ar, billing_interval, qty, unit_price, tax_rate, currency_code, receivable_gl_account_id, revenue_gl_account_id, service_item_id, start_date, next_billing_date, end_date, auto_renew, status, last_billed_at, last_sales_invoice_id, total_invoiced_count, notes, created_at, branches(name, name_ar), customers(name_ar), customer_subscription_plans(name_ar)"
    )
    .eq("tenant_id", tenantId)
    .order("next_billing_date", { ascending: true })
    .order("created_at", { ascending: false })
    .limit(200);

  if (branchId !== "all") {
    subQuery = subQuery.or(`branch_id.eq.${branchId},branch_id.is.null`);
  }

  const [plansRes, subsRes, custRes, brRes, accRes, itemRes] = await Promise.all([
    supabase
      .from("customer_subscription_plans")
      .select("*")
      .eq("tenant_id", tenantId)
      .order("code", { ascending: true }),
    subQuery,
    supabase
      .from("customers")
      .select(
        "id, tenant_id, branch_id, price_list_id, receivable_gl_account_id, code, name_ar, name_en, contact_name, phone, email, address, city, tax_registration_number, commercial_register, credit_limit, payment_terms_days, currency_code, is_active, notes"
      )
      .eq("tenant_id", tenantId)
      .eq("is_active", true)
      .order("code", { ascending: true }),
    supabase
      .from("branches")
      .select("id, tenant_id, legal_entity_id, code, name, name_ar, location, phone, is_headquarters, is_active, created_at")
      .eq("tenant_id", tenantId)
      .eq("is_active", true)
      .order("is_headquarters", { ascending: false }),
    supabase
      .from("accounts")
      .select("id, tenant_id, account_type_code, category_id, parent_account_id, account_code, account_name_ar, account_name_en, normal_balance, financial_statement, account_level, is_postable, allow_manual_entries, is_reconcilable, is_system_account, is_active, needs_review, review_note, main_tab, sub_tab, source_reference, notes")
      .eq("tenant_id", tenantId)
      .eq("is_active", true)
      .eq("is_postable", true)
      .order("account_code", { ascending: true }),
    supabase
      .from("items")
      .select("id, tenant_id, category_id, base_uom_id, sku, barcode, name_ar, name_en, item_type, valuation_method, default_sale_price, default_purchase_cost, default_tax_rate, min_stock_level, inventory_gl_account_id, cogs_gl_account_id, sales_gl_account_id, is_active, notes")
      .eq("tenant_id", tenantId)
      .eq("is_active", true)
      .eq("item_type", "service")
      .order("sku", { ascending: true }),
  ]);

  if (isMissingWave7Schema(plansRes.error) || isMissingWave7Schema(subsRes.error)) {
    return {
      migrationReady: false,
      plans: [],
      subscriptions: [],
      customers: (custRes.data ?? []) as CustomerRecord[],
      branches: (brRes.data ?? []) as BranchRecord[],
      accounts: (accRes.data ?? []) as AccountRecord[],
      serviceItems: (itemRes.data ?? []) as ItemRecord[],
    };
  }

  const plans = ((plansRes.data ?? []) as Array<Record<string, unknown>>).map((r) => ({
    ...(r as unknown as CustomerSubscriptionPlanRecord),
    unit_price: Number(r.unit_price ?? 0),
    tax_rate: Number(r.tax_rate ?? 14),
  }));

  const subscriptions = ((subsRes.data ?? []) as Array<Record<string, unknown>>).map((r) => {
    const br = unwrap(r.branches as { name?: string; name_ar?: string } | null);
    const cu = unwrap(r.customers as { name_ar?: string } | null);
    const pl = unwrap(r.customer_subscription_plans as { name_ar?: string } | null);
    return {
      ...(r as unknown as CustomerSubscriptionRecord),
      branch_name: br?.name_ar || br?.name || null,
      customer_name_ar: cu?.name_ar ?? "—",
      plan_name_ar: pl?.name_ar ?? null,
      qty: Number(r.qty ?? 1),
      unit_price: Number(r.unit_price ?? 0),
      tax_rate: Number(r.tax_rate ?? 14),
      total_invoiced_count: Number(r.total_invoiced_count ?? 0),
    };
  });

  return {
    migrationReady: true,
    plans,
    subscriptions,
    customers: (custRes.data ?? []) as CustomerRecord[],
    branches: (brRes.data ?? []) as BranchRecord[],
    accounts: (accRes.data ?? []) as AccountRecord[],
    serviceItems: (itemRes.data ?? []) as ItemRecord[],
  };
}

// =============================================================================
// 2. Documents & Digital Archive
// =============================================================================
export async function getDocumentsWorkbenchData(
  tenantId: string,
  branchId: string | "all" = "all"
): Promise<{
  migrationReady: boolean;
  folders: ErpDocumentFolderRecord[];
  documents: ErpDocumentRecord[];
  attachments: DocumentAttachmentRecord[];
  branches: BranchRecord[];
}> {
  const supabase = await createSupabaseServerClient();

  let docQuery = supabase
    .from("erp_documents")
    .select(
      "id, tenant_id, branch_id, folder_id, document_code, title_ar, file_name, mime_type, file_size_bytes, external_url, tags, status, notes, created_at, branches(name, name_ar), erp_document_folders(name_ar)"
    )
    .eq("tenant_id", tenantId)
    .order("created_at", { ascending: false })
    .limit(250);

  if (branchId !== "all") {
    docQuery = docQuery.or(`branch_id.eq.${branchId},branch_id.is.null`);
  }

  const [fldRes, docRes, attRes, brRes] = await Promise.all([
    supabase
      .from("erp_document_folders")
      .select("id, tenant_id, name_ar, name_en, color, description, created_at")
      .eq("tenant_id", tenantId)
      .order("name_ar", { ascending: true }),
    docQuery,
    supabase
      .from("document_attachments")
      .select(
        "id, tenant_id, entity_type, entity_id, file_name, mime_type, file_size_bytes, storage_provider, storage_path, external_url, notes, created_at"
      )
      .eq("tenant_id", tenantId)
      .order("created_at", { ascending: false })
      .limit(80),
    supabase
      .from("branches")
      .select("id, tenant_id, legal_entity_id, code, name, name_ar, location, phone, is_headquarters, is_active, created_at")
      .eq("tenant_id", tenantId)
      .eq("is_active", true)
      .order("is_headquarters", { ascending: false }),
  ]);

  if (isMissingWave7Schema(fldRes.error) || isMissingWave7Schema(docRes.error)) {
    return {
      migrationReady: false,
      folders: [],
      documents: [],
      attachments: attRes.error ? [] : ((attRes.data ?? []) as DocumentAttachmentRecord[]),
      branches: (brRes.data ?? []) as BranchRecord[],
    };
  }

  const documents = ((docRes.data ?? []) as Array<Record<string, unknown>>).map((r) => {
    const br = unwrap(r.branches as { name?: string; name_ar?: string } | null);
    const fl = unwrap(r.erp_document_folders as { name_ar?: string } | null);
    return {
      ...(r as unknown as ErpDocumentRecord),
      branch_name: br?.name_ar || br?.name || null,
      folder_name_ar: fl?.name_ar ?? "بدون مجلد",
      file_size_bytes: Number(r.file_size_bytes ?? 0),
      tags: Array.isArray(r.tags) ? (r.tags as string[]) : [],
    };
  });

  return {
    migrationReady: true,
    folders: (fldRes.data ?? []) as ErpDocumentFolderRecord[],
    documents,
    attachments: attRes.error ? [] : ((attRes.data ?? []) as DocumentAttachmentRecord[]),
    branches: (brRes.data ?? []) as BranchRecord[],
  };
}

// =============================================================================
// 3. Knowledge Base
// =============================================================================
export async function getKnowledgeWorkbenchData(tenantId: string): Promise<{
  migrationReady: boolean;
  articles: KnowledgeArticleRecord[];
}> {
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase
    .from("knowledge_articles")
    .select(
      "id, tenant_id, article_code, title_ar, category, summary, content_md, is_pinned, is_published, created_at, updated_at"
    )
    .eq("tenant_id", tenantId)
    .order("is_pinned", { ascending: false })
    .order("updated_at", { ascending: false })
    .limit(200);

  if (isMissingWave7Schema(error)) {
    return { migrationReady: false, articles: [] };
  }

  return {
    migrationReady: true,
    articles: (data ?? []) as KnowledgeArticleRecord[],
  };
}

// =============================================================================
// 4. Electronic Signatures + Public Portal
// =============================================================================
export async function getEsignWorkbenchData(
  tenantId: string,
  branchId: string | "all" = "all"
): Promise<{
  migrationReady: boolean;
  requests: EsignRequestRecord[];
  customers: CustomerRecord[];
  documents: Array<{ id: string; document_code: string; title_ar: string; external_url: string | null }>;
  branches: BranchRecord[];
}> {
  const supabase = await createSupabaseServerClient();

  let reqQuery = supabase
    .from("esign_requests")
    .select(
      "id, tenant_id, branch_id, request_number, document_title, document_body, document_url, linked_document_id, customer_id, signer_name, signer_email, signer_phone, signer_role_title, public_token, status, expires_at, signed_at, signature_typed_name, signature_svg_data, verification_hash, decline_reason, created_at, customers(name_ar)"
    )
    .eq("tenant_id", tenantId)
    .order("created_at", { ascending: false })
    .limit(200);

  if (branchId !== "all") {
    reqQuery = reqQuery.or(`branch_id.eq.${branchId},branch_id.is.null`);
  }

  const [reqRes, custRes, docRes, brRes] = await Promise.all([
    reqQuery,
    supabase
      .from("customers")
      .select(
        "id, tenant_id, branch_id, price_list_id, receivable_gl_account_id, code, name_ar, name_en, contact_name, phone, email, address, city, tax_registration_number, commercial_register, credit_limit, payment_terms_days, currency_code, is_active, notes"
      )
      .eq("tenant_id", tenantId)
      .eq("is_active", true)
      .order("code", { ascending: true }),
    supabase
      .from("erp_documents")
      .select("id, document_code, title_ar, external_url")
      .eq("tenant_id", tenantId)
      .eq("status", "active")
      .order("created_at", { ascending: false })
      .limit(100),
    supabase
      .from("branches")
      .select("id, tenant_id, legal_entity_id, code, name, name_ar, location, phone, is_headquarters, is_active, created_at")
      .eq("tenant_id", tenantId)
      .eq("is_active", true)
      .order("is_headquarters", { ascending: false }),
  ]);

  if (isMissingWave7Schema(reqRes.error)) {
    return {
      migrationReady: false,
      requests: [],
      customers: (custRes.data ?? []) as CustomerRecord[],
      documents: [],
      branches: (brRes.data ?? []) as BranchRecord[],
    };
  }

  const requests = ((reqRes.data ?? []) as Array<Record<string, unknown>>).map((r) => {
    const cu = unwrap(r.customers as { name_ar?: string } | null);
    return {
      ...(r as unknown as EsignRequestRecord),
      customer_name_ar: cu?.name_ar ?? null,
    };
  });

  return {
    migrationReady: true,
    requests,
    customers: (custRes.data ?? []) as CustomerRecord[],
    documents: docRes.error
      ? []
      : ((docRes.data ?? []) as Array<{ id: string; document_code: string; title_ar: string; external_url: string | null }>),
    branches: (brRes.data ?? []) as BranchRecord[],
  };
}

export async function getPublicEsignByToken(
  token: string
): Promise<PublicEsignEnvelope | null> {
  const clean = token.trim();
  if (!clean) return null;

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("get_public_esign_request", {
    p_public_token: clean,
  });

  if (error || !data) return null;
  const rows = Array.isArray(data) ? data : [data];
  const first = rows[0] as PublicEsignEnvelope | undefined;
  return first ?? null;
}

// =============================================================================
// 5. Maintenance & Equipment
// =============================================================================
export async function getMaintenanceWorkbenchData(
  tenantId: string,
  branchId: string | "all" = "all"
): Promise<{
  migrationReady: boolean;
  equipment: MaintenanceEquipmentRecord[];
  requests: MaintenanceRequestRecord[];
  employees: EmployeeRecord[];
  branches: BranchRecord[];
  assets: Array<{ id: string; asset_code: string; name_ar: string }>;
  workCenters: Array<{ id: string; code: string; name_ar: string }>;
}> {
  const supabase = await createSupabaseServerClient();

  let eqQuery = supabase
    .from("maintenance_equipment")
    .select(
      "id, tenant_id, branch_id, equipment_code, name_ar, category, serial_number, fixed_asset_id, work_center_id, maintenance_interval_days, last_maintenance_date, next_maintenance_date, status, notes, created_at, branches(name, name_ar), fixed_assets(name_ar), mrp_work_centers(name_ar)"
    )
    .eq("tenant_id", tenantId)
    .order("equipment_code", { ascending: true });

  let reqQuery = supabase
    .from("maintenance_requests")
    .select(
      "id, tenant_id, branch_id, request_number, equipment_id, maintenance_type, priority, subject, description, assigned_employee_id, scheduled_date, completed_at, downtime_hours, spare_parts_cost, status, resolution_notes, created_at, branches(name, name_ar), maintenance_equipment(equipment_code, name_ar), employees(full_name_ar)"
    )
    .eq("tenant_id", tenantId)
    .order("created_at", { ascending: false })
    .limit(200);

  if (branchId !== "all") {
    eqQuery = eqQuery.or(`branch_id.eq.${branchId},branch_id.is.null`);
    reqQuery = reqQuery.or(`branch_id.eq.${branchId},branch_id.is.null`);
  }

  const [eqRes, reqRes, empRes, brRes, assetRes, wcRes] = await Promise.all([
    eqQuery,
    reqQuery,
    supabase
      .from("employees")
      .select("id, tenant_id, department_id, branch_id, cost_center_id, employee_code, full_name_ar, full_name_en, job_title_ar, hire_date, base_salary, phone, email, status")
      .eq("tenant_id", tenantId)
      .eq("status", "active")
      .order("employee_code", { ascending: true }),
    supabase
      .from("branches")
      .select("id, tenant_id, legal_entity_id, code, name, name_ar, location, phone, is_headquarters, is_active, created_at")
      .eq("tenant_id", tenantId)
      .eq("is_active", true)
      .order("is_headquarters", { ascending: false }),
    supabase
      .from("fixed_assets")
      .select("id, asset_code, name_ar")
      .eq("tenant_id", tenantId)
      .order("asset_code", { ascending: true })
      .limit(150),
    supabase
      .from("mrp_work_centers")
      .select("id, code, name_ar")
      .eq("tenant_id", tenantId)
      .eq("is_active", true)
      .order("code", { ascending: true }),
  ]);

  if (isMissingWave7Schema(eqRes.error) || isMissingWave7Schema(reqRes.error)) {
    return {
      migrationReady: false,
      equipment: [],
      requests: [],
      employees: ((empRes.data ?? []) as Array<Record<string, unknown>>).map((r) => ({
        ...(r as unknown as EmployeeRecord),
        base_salary: Number(r.base_salary ?? 0),
      })),
      branches: (brRes.data ?? []) as BranchRecord[],
      assets: [],
      workCenters: [],
    };
  }

  const equipment = ((eqRes.data ?? []) as Array<Record<string, unknown>>).map((r) => {
    const br = unwrap(r.branches as { name?: string; name_ar?: string } | null);
    const fa = unwrap(r.fixed_assets as { name_ar?: string } | null);
    const wc = unwrap(r.mrp_work_centers as { name_ar?: string } | null);
    return {
      ...(r as unknown as MaintenanceEquipmentRecord),
      branch_name: br?.name_ar || br?.name || null,
      asset_name_ar: fa?.name_ar ?? null,
      work_center_name_ar: wc?.name_ar ?? null,
      maintenance_interval_days: Number(r.maintenance_interval_days ?? 90),
    };
  });

  const requests = ((reqRes.data ?? []) as Array<Record<string, unknown>>).map((r) => {
    const br = unwrap(r.branches as { name?: string; name_ar?: string } | null);
    const eq = unwrap(r.maintenance_equipment as { equipment_code?: string; name_ar?: string } | null);
    const em = unwrap(r.employees as { full_name_ar?: string } | null);
    return {
      ...(r as unknown as MaintenanceRequestRecord),
      branch_name: br?.name_ar || br?.name || null,
      equipment_code: eq?.equipment_code ?? null,
      equipment_name_ar: eq?.name_ar ?? "—",
      assigned_employee_name: em?.full_name_ar ?? null,
      downtime_hours: Number(r.downtime_hours ?? 0),
      spare_parts_cost: Number(r.spare_parts_cost ?? 0),
    };
  });

  return {
    migrationReady: true,
    equipment,
    requests,
    employees: ((empRes.data ?? []) as Array<Record<string, unknown>>).map((r) => ({
      ...(r as unknown as EmployeeRecord),
      base_salary: Number(r.base_salary ?? 0),
    })),
    branches: (brRes.data ?? []) as BranchRecord[],
    assets: assetRes.error ? [] : ((assetRes.data ?? []) as Array<{ id: string; asset_code: string; name_ar: string }>),
    workCenters: wcRes.error ? [] : ((wcRes.data ?? []) as Array<{ id: string; code: string; name_ar: string }>),
  };
}

// =============================================================================
// 6. Quality Management
// =============================================================================
export async function getQualityWorkbenchData(
  tenantId: string,
  branchId: string | "all" = "all"
): Promise<{
  migrationReady: boolean;
  checks: QualityCheckRecord[];
  items: ItemRecord[];
  warehouses: WarehouseRecord[];
  employees: EmployeeRecord[];
  branches: BranchRecord[];
}> {
  const supabase = await createSupabaseServerClient();

  let qcQuery = supabase
    .from("quality_checks")
    .select(
      "id, tenant_id, branch_id, check_number, check_stage, item_id, warehouse_id, reference_doc, sample_size, passed_qty, failed_qty, result, defect_category, corrective_action, inspector_employee_id, inspected_at, created_at, branches(name, name_ar), items(sku, name_ar), warehouses(name_ar), employees(full_name_ar)"
    )
    .eq("tenant_id", tenantId)
    .order("created_at", { ascending: false })
    .limit(200);

  if (branchId !== "all") {
    qcQuery = qcQuery.or(`branch_id.eq.${branchId},branch_id.is.null`);
  }

  const [qcRes, itemRes, whRes, empRes, brRes] = await Promise.all([
    qcQuery,
    supabase
      .from("items")
      .select("id, tenant_id, category_id, base_uom_id, sku, barcode, name_ar, name_en, item_type, valuation_method, default_sale_price, default_purchase_cost, default_tax_rate, min_stock_level, inventory_gl_account_id, cogs_gl_account_id, sales_gl_account_id, is_active, notes")
      .eq("tenant_id", tenantId)
      .eq("is_active", true)
      .order("sku", { ascending: true }),
    supabase
      .from("warehouses")
      .select("id, tenant_id, branch_id, code, name_ar, name_en, location, inventory_gl_account_id, allow_negative_stock, is_active")
      .eq("tenant_id", tenantId)
      .eq("is_active", true)
      .order("code", { ascending: true }),
    supabase
      .from("employees")
      .select("id, tenant_id, department_id, branch_id, cost_center_id, employee_code, full_name_ar, full_name_en, job_title_ar, hire_date, base_salary, phone, email, status")
      .eq("tenant_id", tenantId)
      .eq("status", "active")
      .order("employee_code", { ascending: true }),
    supabase
      .from("branches")
      .select("id, tenant_id, legal_entity_id, code, name, name_ar, location, phone, is_headquarters, is_active, created_at")
      .eq("tenant_id", tenantId)
      .eq("is_active", true)
      .order("is_headquarters", { ascending: false }),
  ]);

  if (isMissingWave7Schema(qcRes.error)) {
    return {
      migrationReady: false,
      checks: [],
      items: (itemRes.data ?? []) as ItemRecord[],
      warehouses: (whRes.data ?? []) as WarehouseRecord[],
      employees: ((empRes.data ?? []) as Array<Record<string, unknown>>).map((r) => ({
        ...(r as unknown as EmployeeRecord),
        base_salary: Number(r.base_salary ?? 0),
      })),
      branches: (brRes.data ?? []) as BranchRecord[],
    };
  }

  const checks = ((qcRes.data ?? []) as Array<Record<string, unknown>>).map((r) => {
    const br = unwrap(r.branches as { name?: string; name_ar?: string } | null);
    const it = unwrap(r.items as { sku?: string; name_ar?: string } | null);
    const wh = unwrap(r.warehouses as { name_ar?: string } | null);
    const em = unwrap(r.employees as { full_name_ar?: string } | null);
    return {
      ...(r as unknown as QualityCheckRecord),
      branch_name: br?.name_ar || br?.name || null,
      item_sku: it?.sku ?? null,
      item_name_ar: it?.name_ar ?? null,
      warehouse_name_ar: wh?.name_ar ?? null,
      inspector_name_ar: em?.full_name_ar ?? null,
      sample_size: Number(r.sample_size ?? 1),
      passed_qty: Number(r.passed_qty ?? 0),
      failed_qty: Number(r.failed_qty ?? 0),
    };
  });

  return {
    migrationReady: true,
    checks,
    items: (itemRes.data ?? []) as ItemRecord[],
    warehouses: (whRes.data ?? []) as WarehouseRecord[],
    employees: ((empRes.data ?? []) as Array<Record<string, unknown>>).map((r) => ({
      ...(r as unknown as EmployeeRecord),
      base_salary: Number(r.base_salary ?? 0),
    })),
    branches: (brRes.data ?? []) as BranchRecord[],
  };
}

// =============================================================================
// 7. Marketing Campaigns
// =============================================================================
export async function getMarketingWorkbenchData(
  tenantId: string,
  branchId: string | "all" = "all"
): Promise<{
  migrationReady: boolean;
  campaigns: MarketingCampaignRecord[];
  branches: BranchRecord[];
  customersCount: number;
  leadsCount: number;
}> {
  const supabase = await createSupabaseServerClient();

  let cmpQuery = supabase
    .from("marketing_campaigns")
    .select(
      "id, tenant_id, branch_id, campaign_code, name_ar, channel, target_segment, subject_or_headline, message_template, budget_amount, spent_amount, audience_count, sent_count, conversions_count, attributed_revenue, status, launched_at, created_at, branches(name, name_ar)"
    )
    .eq("tenant_id", tenantId)
    .order("created_at", { ascending: false })
    .limit(200);

  if (branchId !== "all") {
    cmpQuery = cmpQuery.or(`branch_id.eq.${branchId},branch_id.is.null`);
  }

  const [cmpRes, brRes, custCntRes, leadCntRes] = await Promise.all([
    cmpQuery,
    supabase
      .from("branches")
      .select("id, tenant_id, legal_entity_id, code, name, name_ar, location, phone, is_headquarters, is_active, created_at")
      .eq("tenant_id", tenantId)
      .eq("is_active", true)
      .order("is_headquarters", { ascending: false }),
    supabase
      .from("customers")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenantId)
      .eq("is_active", true),
    supabase
      .from("crm_leads")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenantId),
  ]);

  if (isMissingWave7Schema(cmpRes.error)) {
    return {
      migrationReady: false,
      campaigns: [],
      branches: (brRes.data ?? []) as BranchRecord[],
      customersCount: custCntRes.count ?? 0,
      leadsCount: leadCntRes.count ?? 0,
    };
  }

  const campaigns = ((cmpRes.data ?? []) as Array<Record<string, unknown>>).map((r) => {
    const br = unwrap(r.branches as { name?: string; name_ar?: string } | null);
    return {
      ...(r as unknown as MarketingCampaignRecord),
      branch_name: br?.name_ar || br?.name || null,
      budget_amount: Number(r.budget_amount ?? 0),
      spent_amount: Number(r.spent_amount ?? 0),
      audience_count: Number(r.audience_count ?? 0),
      sent_count: Number(r.sent_count ?? 0),
      conversions_count: Number(r.conversions_count ?? 0),
      attributed_revenue: Number(r.attributed_revenue ?? 0),
    };
  });

  return {
    migrationReady: true,
    campaigns,
    branches: (brRes.data ?? []) as BranchRecord[],
    customersCount: custCntRes.count ?? 0,
    leadsCount: leadCntRes.count ?? 0,
  };
}
