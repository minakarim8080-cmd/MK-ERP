"use server";

import { createHash } from "crypto";
import { revalidatePath } from "next/cache";
import { recordAuditLog } from "@/lib/audit";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import {
  decryptVaultSecret,
  encryptVaultSecret,
  maskCredentialId,
} from "@/lib/security/vault-crypto";
import {
  createSupabaseAdminClient,
  isSupabaseAdminConfigured,
} from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  EtaEnvironment,
  EtaValidationResult,
  PeriodCloseChecklistResult,
} from "@/types";

export interface Phase3ActionResult<T = undefined> {
  status: "success" | "error";
  message: string;
  data?: T;
}

function parseCsvRow(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      cells.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function normalizeCsvDate(raw: string): string | null {
  const s = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const slashMatch = s.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/);
  if (slashMatch) {
    const [, d, m, y] = slashMatch;
    return `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
  }
  return null;
}

// =============================================================================
// 1. Multi-Currency & FX Actions
// =============================================================================

export async function upsertCurrencyAction(input: {
  code: string;
  nameAr: string;
  nameEn: string;
  symbol: string;
  decimalPlaces?: number;
  isActive: boolean;
}): Promise<Phase3ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant || !ctx.user) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!ctx.isTenantWritable) {
    return { status: "error", message: "اشتراك الشركة موقوف أو منتهي حاليًا." };
  }
  if (!hasTenantPermission(ctx, "accounting.fx.manage")) {
    return {
      status: "error",
      message: "ليست لديك صلاحية إدارة العملات (accounting.fx.manage).",
    };
  }

  const code = input.code.trim().toUpperCase().slice(0, 3);
  if (code.length !== 3 || !input.nameAr.trim()) {
    return {
      status: "error",
      message: "رمز العملة (3 أحرف مثل USD) والاسم العربي مطلوبان.",
    };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("currencies").upsert(
    {
      tenant_id: ctx.activeTenant.id,
      code,
      name_ar: input.nameAr.trim(),
      name_en: input.nameEn.trim() || code,
      symbol: input.symbol.trim() || code,
      decimal_places: input.decimalPlaces ?? 2,
      is_active: input.isActive,
    },
    { onConflict: "tenant_id,code" }
  );

  if (error) {
    return { status: "error", message: error.message };
  }

  await recordAuditLog({
    tenantId: ctx.activeTenant.id,
    actorUserId: ctx.user.id,
    actorScope: "tenant",
    action: "accounting.currency_upserted",
    entityType: "currency",
    metadata: { code, is_active: input.isActive },
  });

  revalidatePath("/accounting/currencies");
  return { status: "success", message: `تم حفظ العملة (${code}) بنجاح.` };
}

export async function recordExchangeRateAction(input: {
  fromCurrency: string;
  toCurrency: string;
  rate: number;
  effectiveDate: string;
  source: "manual" | "cbe" | "ecb" | "api";
  notes?: string;
}): Promise<Phase3ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant || !ctx.user) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!ctx.isTenantWritable) {
    return { status: "error", message: "اشتراك الشركة موقوف أو منتهي حاليًا." };
  }
  if (!hasTenantPermission(ctx, "accounting.fx.manage")) {
    return {
      status: "error",
      message: "ليست لديك صلاحية تسجيل أسعار الصرف (accounting.fx.manage).",
    };
  }

  const fromCurr = input.fromCurrency.trim().toUpperCase().slice(0, 3);
  const toCurr = input.toCurrency.trim().toUpperCase().slice(0, 3);
  if (fromCurr.length !== 3 || toCurr.length !== 3 || fromCurr === toCurr) {
    return { status: "error", message: "يرجى اختيار عملتين مختلفتين." };
  }
  if (!Number.isFinite(input.rate) || input.rate <= 0) {
    return { status: "error", message: "سعر الصرف يجب أن يكون أكبر من صفر." };
  }
  if (!input.effectiveDate) {
    return { status: "error", message: "تاريخ السريان مطلوب." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("exchange_rates").upsert(
    {
      tenant_id: ctx.activeTenant.id,
      from_currency: fromCurr,
      to_currency: toCurr,
      rate: input.rate,
      effective_date: input.effectiveDate,
      source: input.source,
      notes: input.notes?.trim() || null,
      created_by: ctx.user.id,
    },
    { onConflict: "tenant_id,from_currency,to_currency,effective_date" }
  );

  if (error) {
    return { status: "error", message: error.message };
  }

  await recordAuditLog({
    tenantId: ctx.activeTenant.id,
    actorUserId: ctx.user.id,
    actorScope: "tenant",
    action: "accounting.exchange_rate_recorded",
    entityType: "exchange_rate",
    metadata: {
      pair: `${fromCurr}/${toCurr}`,
      rate: input.rate,
      effective_date: input.effectiveDate,
      source: input.source,
    },
  });

  revalidatePath("/accounting/currencies");
  return {
    status: "success",
    message: `تم تسجيل سعر صرف ${fromCurr}/${toCurr} = ${input.rate} بتاريخ ${input.effectiveDate}.`,
  };
}

export async function postFxRevaluationAction(input: {
  asOfDate: string;
  currencyCode: string;
  closingRate: number;
  monetaryGlAccountId: string;
  fxGainGlAccountId: string;
  fxLossGlAccountId: string;
  branchId?: string | null;
  notes?: string;
}): Promise<Phase3ActionResult<{ journalEntryId: string; netDiff: number }>> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!ctx.isTenantWritable) {
    return { status: "error", message: "اشتراك الشركة موقوف أو منتهي حاليًا." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("post_fx_revaluation_entry", {
    p_tenant_id: ctx.activeTenant.id,
    p_as_of_date: input.asOfDate,
    p_currency_code: input.currencyCode.trim().toUpperCase(),
    p_closing_rate: input.closingRate,
    p_monetary_gl_account_id: input.monetaryGlAccountId,
    p_fx_gain_gl_account_id: input.fxGainGlAccountId,
    p_fx_loss_gl_account_id: input.fxLossGlAccountId,
    p_branch_id:
      input.branchId && input.branchId !== "all" ? input.branchId : null,
    p_notes: input.notes?.trim() || null,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  const row = Array.isArray(data)
    ? (data[0] as
        | { out_journal_entry_id?: string; net_fx_difference?: number }
        | undefined)
    : undefined;

  revalidatePath("/accounting/currencies");
  revalidatePath("/accounting/journals");
  revalidatePath("/accounting/trial-balance");
  return {
    status: "success",
    message: `تم ترحيل قيد إعادة التقييم بنجاح (صافي الفرق: ${Number(row?.net_fx_difference ?? 0).toFixed(2)}).`,
    data: {
      journalEntryId: String(row?.out_journal_entry_id ?? ""),
      netDiff: Number(row?.net_fx_difference ?? 0),
    },
  };
}

// =============================================================================
// 2. Period Close Readiness Checklist Action
// =============================================================================

export async function fetchPeriodCloseChecklistAction(
  periodId: string
): Promise<Phase3ActionResult<PeriodCloseChecklistResult>> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("get_period_close_checklist", {
    p_period_id: periodId,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  const row = Array.isArray(data)
    ? (data[0] as Record<string, unknown> | undefined)
    : undefined;
  if (!row) {
    return { status: "error", message: "تعذر قراءة قائمة فحص الفترة." };
  }

  return {
    status: "success",
    message: "تم فحص جاهزية إقفال الفترة.",
    data: {
      out_period_id: String(row.out_period_id),
      period_name_ar: String(row.period_name_ar),
      period_status: String(row.period_status),
      draft_journals_count: Number(row.draft_journals_count ?? 0),
      draft_sales_count: Number(row.draft_sales_count ?? 0),
      draft_purchases_count: Number(row.draft_purchases_count ?? 0),
      draft_vouchers_count: Number(row.draft_vouchers_count ?? 0),
      unreconciled_bank_lines_count: Number(
        row.unreconciled_bank_lines_count ?? 0
      ),
      trial_balance_debit: Number(row.trial_balance_debit ?? 0),
      trial_balance_credit: Number(row.trial_balance_credit ?? 0),
      is_balanced: Boolean(row.is_balanced),
      is_ready_to_close: Boolean(row.is_ready_to_close),
    },
  };
}

// =============================================================================
// 3. Bank Statement CSV Import & Line Matching Actions
// =============================================================================

export async function importBankStatementCsvAction(input: {
  treasuryAccountId: string;
  filename: string;
  csvText: string;
  hasHeader: boolean;
  colMap: {
    dateCol: number;
    descCol: number;
    refCol: number;
    debitCol: number;
    creditCol: number;
    balanceCol: number;
  };
}): Promise<
  Phase3ActionResult<{ insertedCount: number; skippedDuplicates: number }>
> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!ctx.isTenantWritable) {
    return { status: "error", message: "اشتراك الشركة موقوف أو منتهي حاليًا." };
  }
  if (!hasTenantPermission(ctx, "treasury.reconcile")) {
    return {
      status: "error",
      message: "ليست لديك صلاحية استيراد كشوف البنك (treasury.reconcile).",
    };
  }

  const cleaned = input.csvText.replace(/^\uFEFF/, "").trim();
  if (!cleaned) {
    return { status: "error", message: "ملف CSV فارغ." };
  }

  const rawLines = cleaned
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const dataRows = input.hasHeader ? rawLines.slice(1) : rawLines;
  if (dataRows.length === 0) {
    return {
      status: "error",
      message: "لا توجد صفوف حركات بعد سطر العناوين.",
    };
  }

  const parsedLines: Array<{
    transaction_date: string;
    description: string;
    reference: string | null;
    debit: number;
    credit: number;
    running_balance: number | null;
  }> = [];

  for (let i = 0; i < dataRows.length; i++) {
    const cols = parseCsvRow(dataRows[i]);
    const rawDate = cols[input.colMap.dateCol] ?? "";
    const isoDate = normalizeCsvDate(rawDate);
    if (!isoDate) {
      return {
        status: "error",
        message: `صيغة تاريخ غير صالحة في السطر ${i + 1}: "${rawDate}". استخدم YYYY-MM-DD أو DD/MM/YYYY.`,
      };
    }

    const debitRaw = (cols[input.colMap.debitCol] ?? "0").replace(/,/g, "");
    const creditRaw = (cols[input.colMap.creditCol] ?? "0").replace(/,/g, "");
    const balRaw =
      input.colMap.balanceCol >= 0
        ? (cols[input.colMap.balanceCol] ?? "").replace(/,/g, "")
        : "";

    const debit = Number(debitRaw || 0);
    const credit = Number(creditRaw || 0);
    const runningBalance = balRaw !== "" ? Number(balRaw) : null;

    if (
      !Number.isFinite(debit) ||
      !Number.isFinite(credit) ||
      debit < 0 ||
      credit < 0 ||
      (debit > 0 && credit > 0)
    ) {
      return {
        status: "error",
        message: `قيم مدين/دائن غير صالحة في السطر ${i + 1}.`,
      };
    }

    parsedLines.push({
      transaction_date: isoDate,
      description: cols[input.colMap.descCol] || "حركة بنكية",
      reference:
        input.colMap.refCol >= 0 ? cols[input.colMap.refCol] || null : null,
      debit,
      credit,
      running_balance:
        runningBalance !== null && Number.isFinite(runningBalance)
          ? runningBalance
          : null,
    });
  }

  const fileHash = createHash("sha256").update(cleaned).digest("hex");

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("import_bank_statement_lines", {
    p_tenant_id: ctx.activeTenant.id,
    p_treasury_account_id: input.treasuryAccountId,
    p_filename: input.filename.trim() || "statement.csv",
    p_file_hash: fileHash,
    p_mapping_config: input.colMap,
    p_lines: parsedLines,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  const row = Array.isArray(data)
    ? (data[0] as
        | { inserted_count?: number; skipped_duplicates?: number }
        | undefined)
    : undefined;
  const insertedCount = Number(row?.inserted_count ?? 0);
  const skippedDuplicates = Number(row?.skipped_duplicates ?? 0);

  revalidatePath("/treasury/reconciliation");
  return {
    status: "success",
    message: `تم استيراد ${insertedCount} حركة بنكية بنجاح${skippedDuplicates > 0 ? ` (تم تخطي ${skippedDuplicates} حركة مكررة)` : ""}.`,
    data: { insertedCount, skippedDuplicates },
  };
}

export async function matchBankLineAction(input: {
  lineId: string;
  action: "match" | "unmatch" | "exclude";
  journalLineId?: string | null;
  voucherId?: string | null;
  exclusionReason?: string;
}): Promise<Phase3ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!ctx.isTenantWritable) {
    return { status: "error", message: "اشتراك الشركة موقوف أو منتهي حاليًا." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("match_bank_statement_line", {
    p_line_id: input.lineId,
    p_action: input.action,
    p_journal_line_id: input.journalLineId || null,
    p_voucher_id: input.voucherId || null,
    p_exclusion_reason: input.exclusionReason?.trim() || null,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/treasury/reconciliation");
  return { status: "success", message: "تم تحديث حالة مطابقة السطر البنكي." };
}

// =============================================================================
// 4. Egyptian Localization, Tax Rules & ETA Readiness Actions
// =============================================================================

export async function saveEtaConfigurationAction(input: {
  environment: EtaEnvironment;
  legalEntityId?: string | null;
  isEnabled: boolean;
  taxRegistrationNumber: string;
  commercialRegister?: string;
  activityCode: string;
  branchCode: string;
  issuerNameAr: string;
  governorate: string;
  street: string;
  buildingNumber: string;
  clientIdPlain?: string;
  clientSecretPlain?: string;
  tokenPinPlain?: string;
  hasSigningCert?: boolean;
}): Promise<Phase3ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant || !ctx.user) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!ctx.isTenantWritable) {
    return { status: "error", message: "اشتراك الشركة موقوف أو منتهي حاليًا." };
  }
  if (!hasTenantPermission(ctx, "eta.manage")) {
    return {
      status: "error",
      message: "ليست لديك صلاحية إدارة إعدادات الفاتورة الإلكترونية (eta.manage).",
    };
  }

  const trn = input.taxRegistrationNumber.trim();
  if (input.isEnabled && !/^\d{9}$/.test(trn)) {
    return {
      status: "error",
      message: "لتفعيل ETA يجب إدخال رقم تسجيل ضريبي صحيح من 9 أرقام.",
    };
  }

  if (
    input.isEnabled &&
    (!input.activityCode.trim() ||
      !input.issuerNameAr.trim() ||
      !input.governorate.trim() ||
      !input.street.trim() ||
      !input.buildingNumber.trim())
  ) {
    return {
      status: "error",
      message:
        "لتفعيل ETA يجب استكمال كود النشاط والاسم القانوني والعنوان الكامل للمُصدِر.",
    };
  }

  const hasNewSecrets =
    Boolean(input.clientIdPlain?.trim()) ||
    Boolean(input.clientSecretPlain?.trim()) ||
    Boolean(input.tokenPinPlain?.trim());

  if (hasNewSecrets && !isSupabaseAdminConfigured()) {
    return {
      status: "error",
      message:
        "يلزم توفر SUPABASE_SERVICE_ROLE_KEY على الخادم لتخزين مفاتيح ETA في الخزنة المشفّرة.",
    };
  }

  const supabase = await createSupabaseServerClient();

  const { data: existingCfg } = await supabase
    .from("eta_configurations")
    .select("client_id_masked, has_client_secret")
    .eq("tenant_id", ctx.activeTenant.id)
    .eq("environment", input.environment)
    .maybeSingle();

  const maskedId = input.clientIdPlain?.trim()
    ? maskCredentialId(input.clientIdPlain)
    : (existingCfg?.client_id_masked ?? null);
  const hasSecret =
    Boolean(input.clientSecretPlain?.trim()) ||
    Boolean(existingCfg?.has_client_secret);

  const { error: cfgErr } = await supabase.from("eta_configurations").upsert(
    {
      tenant_id: ctx.activeTenant.id,
      legal_entity_id: input.legalEntityId || null,
      environment: input.environment,
      is_enabled: input.isEnabled,
      tax_registration_number: trn,
      commercial_register: input.commercialRegister?.trim() || null,
      activity_code: input.activityCode.trim(),
      branch_code: input.branchCode.trim() || "0",
      issuer_name_ar: input.issuerNameAr.trim(),
      governorate: input.governorate.trim(),
      street: input.street.trim(),
      building_number: input.buildingNumber.trim(),
      client_id_masked: maskedId,
      has_client_secret: hasSecret,
      has_signing_cert: Boolean(input.hasSigningCert),
      last_connection_status: hasSecret ? "needs_setup" : "not_configured",
      updated_by: ctx.user.id,
    },
    { onConflict: "tenant_id,environment" }
  );

  if (cfgErr) {
    return { status: "error", message: cfgErr.message };
  }

  if (hasNewSecrets) {
    const admin = createSupabaseAdminClient();
    const { data: existingVault } = await admin
      .from("eta_credentials_vault")
      .select("client_id_encrypted, client_secret_encrypted, token_pin_encrypted")
      .eq("tenant_id", ctx.activeTenant.id)
      .eq("environment", input.environment)
      .maybeSingle();

    const { error: vaultErr } = await admin
      .from("eta_credentials_vault")
      .upsert(
        {
          tenant_id: ctx.activeTenant.id,
          environment: input.environment,
          client_id_encrypted: input.clientIdPlain?.trim()
            ? encryptVaultSecret(input.clientIdPlain.trim())
            : (existingVault?.client_id_encrypted ?? null),
          client_secret_encrypted: input.clientSecretPlain?.trim()
            ? encryptVaultSecret(input.clientSecretPlain.trim())
            : (existingVault?.client_secret_encrypted ?? null),
          token_pin_encrypted: input.tokenPinPlain?.trim()
            ? encryptVaultSecret(input.tokenPinPlain.trim())
            : (existingVault?.token_pin_encrypted ?? null),
          updated_by: ctx.user.id,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "tenant_id,environment" }
      );

    if (vaultErr) {
      return { status: "error", message: vaultErr.message };
    }
  }

  await recordAuditLog({
    tenantId: ctx.activeTenant.id,
    actorUserId: ctx.user.id,
    actorScope: "tenant",
    action: "eta.configuration_saved",
    entityType: "eta_configuration",
    metadata: {
      environment: input.environment,
      is_enabled: input.isEnabled,
      has_client_secret: hasSecret,
    },
  });

  revalidatePath("/settings/tax-eta");
  return {
    status: "success",
    message: `تم حفظ إعدادات الضرائب وETA (${input.environment}) بأمان في الخزنة المشفّرة.`,
  };
}

export async function testEtaConnectionAction(
  environment: EtaEnvironment
): Promise<Phase3ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant || !ctx.user) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!hasTenantPermission(ctx, "eta.manage")) {
    return { status: "error", message: "ليست لديك صلاحية eta.manage." };
  }

  const supabase = await createSupabaseServerClient();
  const { data: cfg } = await supabase
    .from("eta_configurations")
    .select("tax_registration_number, has_client_secret")
    .eq("tenant_id", ctx.activeTenant.id)
    .eq("environment", environment)
    .maybeSingle();

  if (!cfg || !/^\d{9}$/.test(cfg.tax_registration_number ?? "")) {
    return {
      status: "error",
      message: "رقم التسجيل الضريبي (9 أرقام) غير مكتمل لهذه البيئة.",
    };
  }

  if (!cfg.has_client_secret || !isSupabaseAdminConfigured()) {
    await supabase
      .from("eta_configurations")
      .update({
        last_connection_status: "needs_setup",
        last_tested_at: new Date().toISOString(),
        last_error_message:
          "بيانات اعتماد ETA (Client ID / Client Secret) غير محفوظة بعد.",
      })
      .eq("tenant_id", ctx.activeTenant.id)
      .eq("environment", environment);

    revalidatePath("/settings/tax-eta");
    return {
      status: "error",
      message:
        "الحالة: يحتاج إعداد — لا توجد مفاتيح Client ID / Client Secret محفوظة في الخزنة.",
    };
  }

  const admin = createSupabaseAdminClient();
  const { data: vault } = await admin
    .from("eta_credentials_vault")
    .select("client_id_encrypted, client_secret_encrypted")
    .eq("tenant_id", ctx.activeTenant.id)
    .eq("environment", environment)
    .maybeSingle();

  if (!vault?.client_id_encrypted || !vault?.client_secret_encrypted) {
    return {
      status: "error",
      message: "مفاتيح ETA غير مكتملة في الخزنة المشفّرة.",
    };
  }

  let nextStatus: "connected" | "failed" = "failed";
  let nextMessage = "";

  try {
    const clientId = decryptVaultSecret(vault.client_id_encrypted);
    const clientSecret = decryptVaultSecret(vault.client_secret_encrypted);
    const tokenUrl =
      environment === "production"
        ? "https://id.eta.gov.eg/connect/token"
        : "https://id.preprod.eta.gov.eg/connect/token";

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const body = new URLSearchParams({
      grant_type: "client_credentials",
      client_id: clientId,
      client_secret: clientSecret,
      scope: "InvoicingAPI",
    });

    const res = await fetch(tokenUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (res.ok) {
      nextStatus = "connected";
      nextMessage = `تم التحقق من الاتصال بخادم المصادقة الرسمي (${environment}) بنجاح.`;
    } else {
      nextStatus = "failed";
      nextMessage = `رفض خادم ETA المصادقة (HTTP ${res.status}). تأكد من صحة المفاتيح للبيئة المختارة.`;
    }
  } catch (err) {
    nextStatus = "failed";
    nextMessage =
      err instanceof Error
        ? `تعذر الوصول إلى خادم ETA: ${err.name === "AbortError" ? "انتهت مهلة الاتصال" : err.message}`
        : "تعذر الوصول إلى خادم ETA.";
  }

  await supabase
    .from("eta_configurations")
    .update({
      last_connection_status: nextStatus,
      last_tested_at: new Date().toISOString(),
      last_error_message: nextStatus === "connected" ? null : nextMessage,
    })
    .eq("tenant_id", ctx.activeTenant.id)
    .eq("environment", environment);

  await recordAuditLog({
    tenantId: ctx.activeTenant.id,
    actorUserId: ctx.user.id,
    actorScope: "tenant",
    action: "eta.connection_tested",
    entityType: "eta_configuration",
    metadata: { environment, status: nextStatus },
  });

  revalidatePath("/settings/tax-eta");
  return {
    status: nextStatus === "connected" ? "success" : "error",
    message: nextMessage,
  };
}

export async function createDatedTaxRateAction(input: {
  code: string;
  nameAr: string;
  nameEn: string;
  ratePercent: number;
  taxTypeCode: string;
  taxSubtypeCode: string;
  isExempt: boolean;
  exemptionReasonCode?: string;
  exemptionReasonAr?: string;
  effectiveFrom: string;
  effectiveTo?: string;
  appliesTo: "sales" | "purchases" | "both";
  roundingMode: "line" | "invoice";
  outputTaxGlAccountId?: string | null;
  inputTaxGlAccountId?: string | null;
}): Promise<Phase3ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant || !ctx.user) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!ctx.isTenantWritable) {
    return { status: "error", message: "اشتراك الشركة موقوف أو منتهي حاليًا." };
  }
  if (!hasTenantPermission(ctx, "taxes.manage")) {
    return { status: "error", message: "ليست لديك صلاحية taxes.manage." };
  }

  const code = input.code.trim().toUpperCase();
  if (!code || !input.nameAr.trim()) {
    return { status: "error", message: "كود الضريبة والاسم العربي مطلوبان." };
  }
  if (!input.isExempt && !input.outputTaxGlAccountId && !input.inputTaxGlAccountId) {
    return {
      status: "error",
      message: "لا يمكن تفعيل ضريبة خاضعة بدون ربط حساب أستاذ عام واحد على الأقل (مخرجات/مدخلات).",
    };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("tax_rates").insert({
    tenant_id: ctx.activeTenant.id,
    code,
    name_ar: input.nameAr.trim(),
    name_en: input.nameEn.trim() || code,
    rate_percent: input.isExempt ? 0 : input.ratePercent,
    tax_type_code: input.taxTypeCode.trim().toUpperCase() || "T1",
    tax_subtype_code: input.taxSubtypeCode.trim().toUpperCase() || "V009",
    is_exempt: input.isExempt,
    exemption_reason_code: input.isExempt
      ? input.exemptionReasonCode?.trim() || "V001"
      : null,
    exemption_reason_ar: input.isExempt
      ? input.exemptionReasonAr?.trim() || null
      : null,
    effective_from: input.effectiveFrom || "2020-01-01",
    effective_to: input.effectiveTo || null,
    applies_to: input.appliesTo,
    rounding_mode: input.roundingMode,
    output_tax_gl_account_id: input.outputTaxGlAccountId || null,
    input_tax_gl_account_id: input.inputTaxGlAccountId || null,
    is_active: true,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  await recordAuditLog({
    tenantId: ctx.activeTenant.id,
    actorUserId: ctx.user.id,
    actorScope: "tenant",
    action: "tax.rate_created",
    entityType: "tax_rate",
    metadata: {
      code,
      rate_percent: input.ratePercent,
      tax_type_code: input.taxTypeCode,
      effective_from: input.effectiveFrom,
    },
  });

  revalidatePath("/settings/tax-eta");
  revalidatePath("/settings/company");
  return { status: "success", message: `تمت إضافة القاعدة الضريبية (${code}) بنجاح.` };
}

export async function validateSalesInvoiceForEtaAction(
  invoiceId: string,
  environment: EtaEnvironment = "preprod"
): Promise<Phase3ActionResult<EtaValidationResult>> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("validate_sales_invoice_for_eta", {
    p_invoice_id: invoiceId,
    p_environment: environment,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  const parsed = data as unknown as EtaValidationResult;
  return {
    status: parsed.is_valid ? "success" : "error",
    message: parsed.is_valid
      ? "جميع حقول الفاتورة الإلكترونية صالحة ومتوافقة مع مخطط ETA v1.0."
      : `توجد ${parsed.errors.length} ملاحظات يجب استكمالها قبل الإرسال.`,
    data: parsed,
  };
}

export async function prepareEtaSubmissionAction(
  invoiceId: string,
  environment: EtaEnvironment = "preprod"
): Promise<
  Phase3ActionResult<{ submissionId: string; status: string; isDuplicate: boolean }>
> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!ctx.isTenantWritable) {
    return { status: "error", message: "اشتراك الشركة موقوف أو منتهي حاليًا." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("prepare_eta_submission", {
    p_invoice_id: invoiceId,
    p_environment: environment,
    p_idempotency_key: null,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  const row = Array.isArray(data)
    ? (data[0] as
        | {
            out_submission_id?: string;
            out_status?: string;
            out_is_duplicate?: boolean;
          }
        | undefined)
    : undefined;

  revalidatePath("/settings/tax-eta");
  revalidatePath(`/sales/${invoiceId}`);
  return {
    status: "success",
    message: row?.out_is_duplicate
      ? "تم العثور على تجهيز سابق بنفس مفتاح عدم التكرار (Idempotent)."
      : "تم فحص الفاتورة وتجهيز مستند ETA JSON v1.0 بنجاح.",
    data: {
      submissionId: String(row?.out_submission_id ?? ""),
      status: String(row?.out_status ?? "ready"),
      isDuplicate: Boolean(row?.out_is_duplicate),
    },
  };
}

export async function recordEtaOutcomeAction(input: {
  submissionId: string;
  invoiceId: string;
  status: "submitted" | "accepted" | "rejected" | "retry_pending" | "cancelled";
  etaDocumentUuid?: string;
  rejectionReason?: string;
}): Promise<Phase3ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!ctx.isTenantWritable) {
    return { status: "error", message: "اشتراك الشركة موقوف أو منتهي حاليًا." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("record_eta_submission_outcome", {
    p_submission_id: input.submissionId,
    p_status: input.status,
    p_eta_document_uuid: input.etaDocumentUuid?.trim() || null,
    p_eta_submission_uid: null,
    p_eta_long_id: null,
    p_rejection_reason: input.rejectionReason?.trim() || null,
    p_response_summary: { updated_via: "manual_operator_sync" },
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/settings/tax-eta");
  revalidatePath(`/sales/${input.invoiceId}`);
  return { status: "success", message: `تم تحديث حالة المستند في سجل ETA إلى (${input.status}).` };
}
