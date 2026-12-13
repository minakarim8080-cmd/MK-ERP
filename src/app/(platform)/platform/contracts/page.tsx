import type { Metadata } from "next";
import { PlatformContractsStudio } from "@/components/platform-admin/PlatformContractsStudio";
import { getPlatformTenantUsage } from "@/lib/platform/queries";
import { isSupabaseConfigured } from "@/lib/supabase/client";
import { getPlatformContractsStudioData } from "@/lib/wave10/queries";

export const metadata: Metadata = {
  title: "استوديو العقود الرسمية وهوية MS.HUB | إدارة المنصة",
};

export default async function PlatformContractsPage({
  searchParams,
}: {
  searchParams: Promise<{ tenant?: string; contract?: string; tab?: string }>;
}) {
  if (!isSupabaseConfigured()) return null;
  const sp = await searchParams;

  const tenants = await getPlatformTenantUsage();
  const selectedTenantId = sp.tenant || tenants[0]?.tenant_id;
  const studio = await getPlatformContractsStudioData(selectedTenantId);

  const initialTab =
    sp.tab === "provider"
      ? "provider"
      : sp.tab === "contracts"
        ? "contracts"
        : "designer";

  return (
    <div className="space-y-6">
      <div className="no-print">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          استوديو العقود الرسمية وهوية المصمم (MS.HUB Digital)
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          صمّم عقود اشتراك رسمية A4 بين MS.HUB Digital والشركات المشتركة شاملة الشعار، البيانات الضريبية، الفروع، والموديولات المفعّلة.
        </p>
      </div>

      <PlatformContractsStudio
        key={`${selectedTenantId ?? "none"}-${sp.contract ?? "new"}`}
        initialTab={initialTab}
        provider={studio.provider}
        tenants={tenants}
        plans={studio.plans}
        contracts={studio.contracts}
        selectedCockpit={studio.selectedCockpit}
        initialContractId={sp.contract}
      />
    </div>
  );
}
