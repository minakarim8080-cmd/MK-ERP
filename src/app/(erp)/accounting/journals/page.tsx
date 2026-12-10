import type { Metadata } from "next";
import Link from "next/link";
import { Plus, Search } from "lucide-react";
import { AccountingSubNav } from "@/components/accounting/AccountingSubNav";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import {
  formatMoney,
  JOURNAL_STATUS_LABELS,
} from "@/lib/accounting/format";
import { getJournalEntries } from "@/lib/accounting/queries";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";

export const metadata: Metadata = {
  title: "قيود اليومية",
};

interface JournalsPageProps {
  searchParams: Promise<{
    status?: string;
    fromDate?: string;
    toDate?: string;
    search?: string;
  }>;
}

export default async function JournalsRegisterPage({
  searchParams,
}: JournalsPageProps) {
  const session = await getSessionContext();

  if (!session.isConfigured || !session.activeTenant) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-slate-900">قيود اليومية</h1>
        <SetupNoticeBanner isConfigured={session.isConfigured} />
      </div>
    );
  }

  const params = await searchParams;
  const tenant = session.activeTenant;
  const canCreate = hasTenantPermission(session, "accounting.journals.create");
  const journals = await getJournalEntries(tenant.id, params);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            سجل قيود اليومية — {tenant.name}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            استعراض المسودات والقيود المرحّلة والقيود العكسية مع التصفية حسب
            الحالة والفترة الزمنية.
          </p>
        </div>

        {canCreate ? (
          <Link
            href="/accounting/journals/new"
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-brand-800"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>إنشاء قيد يومية جديد</span>
          </Link>
        ) : null}
      </div>

      <AccountingSubNav />

      <Card className="overflow-hidden">
        <CardHeader
          title="القيود المحاسبية (Journal Register)"
          subtitle="كل قيد مرحّل غير قابل للتعديل أو الحذف ويحمل رقمًا تسلسليًا فريدًا"
          action={<Badge variant="brand">{journals.length} قيد</Badge>}
        />

        {/* Server-side filter form */}
        <form
          method="get"
          className="grid grid-cols-1 gap-3 border-b border-slate-100 bg-slate-50/70 px-5 py-3 sm:grid-cols-2 lg:grid-cols-5"
        >
          <div className="relative">
            <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              name="search"
              type="text"
              defaultValue={params.search ?? ""}
              placeholder="رقم القيد / المرجع / البيان..."
              className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-3 pr-9 text-xs text-slate-800"
            />
          </div>

          <select
            name="status"
            defaultValue={params.status ?? ""}
            aria-label="الحالة"
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700"
          >
            <option value="">جميع الحالات</option>
            <option value="draft">مسودة (draft)</option>
            <option value="posted">مرحّل (posted)</option>
            <option value="reversed">معكوس (reversed)</option>
          </select>

          <input
            name="fromDate"
            type="date"
            defaultValue={params.fromDate ?? ""}
            aria-label="من تاريخ"
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700"
          />

          <input
            name="toDate"
            type="date"
            defaultValue={params.toDate ?? ""}
            aria-label="إلى تاريخ"
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700"
          />

          <div className="flex items-center gap-2">
            <button
              type="submit"
              className="flex-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
            >
              تطبيق التصفية
            </button>
            <Link
              href="/accounting/journals"
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              مسح
            </Link>
          </div>
        </form>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-right text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-5 py-3">رقم القيد</th>
                <th className="px-4 py-3">التاريخ</th>
                <th className="px-4 py-3">المرجع</th>
                <th className="px-4 py-3">البيان</th>
                <th className="px-4 py-3">المصدر</th>
                <th className="px-4 py-3">إجمالي المدين</th>
                <th className="px-4 py-3">الحالة</th>
                <th className="px-5 py-3">التفاصيل</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {journals.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="px-5 py-10 text-center text-xs text-slate-500"
                  >
                    لا توجد قيود يومية مطابقة لمعايير البحث.
                  </td>
                </tr>
              ) : (
                journals.map((je) => {
                  const st = JOURNAL_STATUS_LABELS[je.status] ?? {
                    label: je.status,
                    variant: "slate" as const,
                  };
                  return (
                    <tr key={je.id} className="hover:bg-slate-50/80">
                      <td className="px-5 py-3.5 font-mono text-xs font-bold text-slate-900">
                        {je.entry_number ?? "مسودة غير مرقّمة"}
                      </td>
                      <td className="px-4 py-3.5 text-xs tabular-nums text-slate-600">
                        {je.entry_date}
                      </td>
                      <td className="px-4 py-3.5 font-mono text-xs text-slate-500">
                        {je.reference_number ?? "—"}
                      </td>
                      <td className="max-w-[260px] truncate px-4 py-3.5 text-xs text-slate-800">
                        {je.description}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-600">
                        {je.source_module === "opening_balance"
                          ? "رصيد افتتاحي"
                          : je.source_module === "reversal"
                            ? "قيد عكسي"
                            : "قيد يدوي"}
                      </td>
                      <td className="px-4 py-3.5 text-xs font-bold tabular-nums text-slate-900">
                        {formatMoney(je.total_debit, tenant.currency_code)}
                      </td>
                      <td className="px-4 py-3.5">
                        <Badge variant={st.variant}>{st.label}</Badge>
                      </td>
                      <td className="px-5 py-3.5">
                        <Link
                          href={`/accounting/journals/${je.id}`}
                          className="text-xs font-semibold text-brand-700 hover:underline"
                        >
                          عرض
                        </Link>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
