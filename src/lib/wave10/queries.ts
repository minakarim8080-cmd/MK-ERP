import "server-only";

import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  PlatformProviderProfile,
  PlatformSubscriptionContractRecord,
  PlatformTenantCockpitData,
  SubscriptionPlanRecord,
} from "@/types";

export const DEFAULT_MSHUB_PROVIDER_PROFILE: PlatformProviderProfile = {
  id: 1,
  company_name_ar: "MS.HUB Digital — للحلول الرقمية ونظم المؤسسات",
  company_name_en: "MS.HUB Digital",
  tagline_ar:
    "شريكك الاستراتيجي في التحول الرقمي وبناء أنظمة ERP الذكية والحلول المالية المتكاملة",
  website_url: "https://mshubdigital.com",
  designer_name_ar: "مينا بهاء — فريق هندسة النظم بـ MS.HUB Digital",
  designer_title_ar: "مؤسس ومصمم معمارية نظم ERP والذكاء الاصطناعي",
  support_email: "minakarim8080@gmail.com",
  support_phone: "+20 100 000 0000",
  address_ar: "القاهرة، جمهورية مصر العربية",
  tax_registration_number: null,
  commercial_register: null,
  logo_url: null,
  stamp_label_ar: "الختم الرسمي المعتمد — MS.HUB Digital",
  bank_payment_details: null,
  about_summary_ar:
    "MS.HUB Digital بيت خبرة مصري وإقليمي متخصص في بناء وتطوير أنظمة تخطيط موارد المؤسسات السحابية (MK ERP)، أتمتة الأعمال بالذكاء الاصطناعي، الاستشارات المالية والمحاسبية وفق معايير IFRS/IAS، وتصميم التطبيقات والمواقع والمنصات التجارية عالية الأداء.",
  services_json: [
    {
      id: "erp-finance",
      title_ar: "نظم ERP والخدمات المالية والمحاسبية",
      description_ar:
        "تصميم وتطبيق أنظمة MK ERP، تأسيس شجرة الحسابات، القوائم المالية IFRS، التوافق الضريبي والرقابة الداخلية.",
    },
    {
      id: "ai-bi",
      title_ar: "الأتمتة بالذكاء الاصطناعي ولوحات BI",
      description_ar:
        "مساعدات ذكية متصلة ببيانات الشركة الحية، تنبيهات مبكرة للمخاطر، ولوحات قياس تفاعلية لصناع القرار.",
    },
    {
      id: "web-apps",
      title_ar: "تطوير المنصات السحابية وتطبيقات الويب والجوال",
      description_ar:
        "بناء منصات SaaS متعددة الشركات، متاجر إلكترونية، وبوابات عملاء بأعلى معايير الأمان والأداء.",
    },
    {
      id: "growth-ops",
      title_ar: "التسويق الرقمي وتطوير العمليات التشغيلية",
      description_ar:
        "إدارة حملات النمو، تكامل واتساب والبريد وبوابات الدفع، ودعم تشغيلي وتدريب مستمر لفرق العمل.",
    },
  ],
};

function normalizeProviderProfile(
  raw: Record<string, unknown> | null | undefined
): PlatformProviderProfile {
  if (!raw) return DEFAULT_MSHUB_PROVIDER_PROFILE;
  const servicesRaw = Array.isArray(raw.services_json) ? raw.services_json : null;
  return {
    id: 1,
    company_name_ar:
      String(raw.company_name_ar ?? "") || DEFAULT_MSHUB_PROVIDER_PROFILE.company_name_ar,
    company_name_en:
      String(raw.company_name_en ?? "") || DEFAULT_MSHUB_PROVIDER_PROFILE.company_name_en,
    tagline_ar:
      String(raw.tagline_ar ?? "") || DEFAULT_MSHUB_PROVIDER_PROFILE.tagline_ar,
    website_url:
      String(raw.website_url ?? "") || DEFAULT_MSHUB_PROVIDER_PROFILE.website_url,
    designer_name_ar:
      String(raw.designer_name_ar ?? "") || DEFAULT_MSHUB_PROVIDER_PROFILE.designer_name_ar,
    designer_title_ar:
      String(raw.designer_title_ar ?? "") || DEFAULT_MSHUB_PROVIDER_PROFILE.designer_title_ar,
    support_email:
      String(raw.support_email ?? "") || DEFAULT_MSHUB_PROVIDER_PROFILE.support_email,
    support_phone:
      String(raw.support_phone ?? "") || DEFAULT_MSHUB_PROVIDER_PROFILE.support_phone,
    address_ar:
      String(raw.address_ar ?? "") || DEFAULT_MSHUB_PROVIDER_PROFILE.address_ar,
    tax_registration_number: raw.tax_registration_number
      ? String(raw.tax_registration_number)
      : null,
    commercial_register: raw.commercial_register
      ? String(raw.commercial_register)
      : null,
    logo_url: raw.logo_url ? String(raw.logo_url) : null,
    stamp_label_ar:
      String(raw.stamp_label_ar ?? "") || DEFAULT_MSHUB_PROVIDER_PROFILE.stamp_label_ar,
    bank_payment_details: raw.bank_payment_details
      ? String(raw.bank_payment_details)
      : null,
    about_summary_ar:
      String(raw.about_summary_ar ?? "") || DEFAULT_MSHUB_PROVIDER_PROFILE.about_summary_ar,
    services_json: servicesRaw
      ? (servicesRaw as PlatformProviderProfile["services_json"])
      : DEFAULT_MSHUB_PROVIDER_PROFILE.services_json,
    updated_at: raw.updated_at ? String(raw.updated_at) : undefined,
  };
}

export async function getPlatformProviderProfile(): Promise<PlatformProviderProfile> {
  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase
      .from("platform_provider_profile")
      .select("*")
      .eq("id", 1)
      .maybeSingle();

    if (error || !data) {
      return DEFAULT_MSHUB_PROVIDER_PROFILE;
    }
    return normalizeProviderProfile(data as Record<string, unknown>);
  } catch {
    return DEFAULT_MSHUB_PROVIDER_PROFILE;
  }
}

export async function getPlatformTenantCockpitData(
  tenantId: string
): Promise<PlatformTenantCockpitData | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("platform_get_tenant_cockpit", {
    p_tenant_id: tenantId,
  });

  if (error || !data || typeof data !== "object") {
    return null;
  }

  const payload = data as Record<string, unknown>;
  return {
    tenant: payload.tenant as PlatformTenantCockpitData["tenant"],
    legal_entities: (payload.legal_entities ?? []) as PlatformTenantCockpitData["legal_entities"],
    branches: (payload.branches ?? []) as PlatformTenantCockpitData["branches"],
    entitlements: (payload.entitlements ?? []) as PlatformTenantCockpitData["entitlements"],
    members: (payload.members ?? []) as PlatformTenantCockpitData["members"],
    invitations: (payload.invitations ?? []) as PlatformTenantCockpitData["invitations"],
    roles: (payload.roles ?? []) as PlatformTenantCockpitData["roles"],
    all_permissions: (payload.all_permissions ?? []) as PlatformTenantCockpitData["all_permissions"],
    contracts: ((payload.contracts ?? []) as Array<Record<string, unknown>>).map((c) => ({
      ...(c as unknown as PlatformSubscriptionContractRecord),
      setup_fee: Number(c.setup_fee ?? 0),
      recurring_amount: Number(c.recurring_amount ?? 0),
      discount_amount: Number(c.discount_amount ?? 0),
      tax_rate: Number(c.tax_rate ?? 0.14),
      tax_amount: Number(c.tax_amount ?? 0),
      total_amount: Number(c.total_amount ?? 0),
      clauses: Array.isArray(c.clauses)
        ? (c.clauses as PlatformSubscriptionContractRecord["clauses"])
        : [],
    })),
    subscription_events: (payload.subscription_events ??
      []) as PlatformTenantCockpitData["subscription_events"],
    provider_profile: normalizeProviderProfile(
      payload.provider_profile as Record<string, unknown> | null | undefined
    ),
  };
}

export async function getPlatformContractsStudioData(selectedTenantId?: string): Promise<{
  provider: PlatformProviderProfile;
  plans: SubscriptionPlanRecord[];
  contracts: PlatformSubscriptionContractRecord[];
  selectedCockpit: PlatformTenantCockpitData | null;
}> {
  const supabase = await createSupabaseServerClient();

  const [provider, plansRes, contractsRes, selectedCockpit] = await Promise.all([
    getPlatformProviderProfile(),
    supabase
      .from("subscription_plans")
      .select(
        "id, code, name, name_ar, description_ar, max_branches, max_users, trial_days, monthly_price_egp, annual_price_egp, setup_fee_egp, currency_code, billing_interval, grace_period_days, allowed_modules, version_number, features, is_active"
      )
      .order("max_branches", { ascending: true }),
    supabase
      .from("platform_subscription_contracts")
      .select("*, tenants(name)")
      .order("created_at", { ascending: false })
      .limit(100),
    selectedTenantId ? getPlatformTenantCockpitData(selectedTenantId) : Promise.resolve(null),
  ]);

  const contracts: PlatformSubscriptionContractRecord[] = (
    (contractsRes.data ?? []) as Array<Record<string, unknown>>
  ).map((c) => {
    const tRef = c.tenants as { name?: string } | null;
    return {
      ...(c as unknown as PlatformSubscriptionContractRecord),
      setup_fee: Number(c.setup_fee ?? 0),
      recurring_amount: Number(c.recurring_amount ?? 0),
      discount_amount: Number(c.discount_amount ?? 0),
      tax_rate: Number(c.tax_rate ?? 0.14),
      tax_amount: Number(c.tax_amount ?? 0),
      total_amount: Number(c.total_amount ?? 0),
      clauses: Array.isArray(c.clauses)
        ? (c.clauses as PlatformSubscriptionContractRecord["clauses"])
        : [],
      tenant_name: tRef?.name ?? undefined,
    };
  });

  return {
    provider,
    plans: (plansRes.data ?? []) as SubscriptionPlanRecord[],
    contracts,
    selectedCockpit,
  };
}

export async function getTenantOfficialContracts(
  tenantId: string
): Promise<{
  provider: PlatformProviderProfile;
  contracts: PlatformSubscriptionContractRecord[];
}> {
  try {
    const supabase = await createSupabaseServerClient();
    const [provider, contractsRes] = await Promise.all([
      getPlatformProviderProfile(),
      supabase
        .from("platform_subscription_contracts")
        .select("*")
        .eq("tenant_id", tenantId)
        .in("status", ["issued", "signed"])
        .order("created_at", { ascending: false }),
    ]);

    const contracts: PlatformSubscriptionContractRecord[] = (
      (contractsRes.data ?? []) as Array<Record<string, unknown>>
    ).map((c) => ({
      ...(c as unknown as PlatformSubscriptionContractRecord),
      setup_fee: Number(c.setup_fee ?? 0),
      recurring_amount: Number(c.recurring_amount ?? 0),
      discount_amount: Number(c.discount_amount ?? 0),
      tax_rate: Number(c.tax_rate ?? 0.14),
      tax_amount: Number(c.tax_amount ?? 0),
      total_amount: Number(c.total_amount ?? 0),
      clauses: Array.isArray(c.clauses)
        ? (c.clauses as PlatformSubscriptionContractRecord["clauses"])
        : [],
    }));

    return { provider, contracts };
  } catch {
    return { provider: DEFAULT_MSHUB_PROVIDER_PROFILE, contracts: [] };
  }
}
