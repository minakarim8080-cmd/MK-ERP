"use client";

import { useActionState, useMemo, useState, useTransition } from "react";
import { FolderTree, Plus, Power, Search } from "lucide-react";
import {
  createAccountAction,
  toggleAccountStatusAction,
  type AccountingActionState,
} from "@/app/actions/accounting";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { ACCOUNT_TYPE_LABELS } from "@/lib/accounting/format";
import type { AccountRecord, AccountTypeRecord } from "@/types";

const INITIAL_STATE: AccountingActionState = { status: "idle", message: null };

interface ChartOfAccountsManagerProps {
  accounts: AccountRecord[];
  accountTypes: AccountTypeRecord[];
  canManage: boolean;
}

export function ChartOfAccountsManager({
  accounts,
  accountTypes,
  canManage,
}: ChartOfAccountsManagerProps) {
  const [state, formAction, isCreating] = useActionState(
    createAccountAction,
    INITIAL_STATE
  );
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [isToggling, startToggle] = useTransition();

  const parentCodes = useMemo(() => {
    const map = new Map<string, AccountRecord>();
    for (const acc of accounts) {
      map.set(acc.id, acc);
    }
    return map;
  }, [accounts]);

  const depthById = useMemo(() => {
    const depths = new Map<string, number>();
    const compute = (id: string, seen = new Set<string>()): number => {
      if (depths.has(id)) return depths.get(id)!;
      const acc = parentCodes.get(id);
      if (!acc || !acc.parent_account_id || seen.has(id)) {
        depths.set(id, 0);
        return 0;
      }
      seen.add(id);
      const d = compute(acc.parent_account_id, seen) + 1;
      depths.set(id, d);
      return d;
    };
    for (const acc of accounts) compute(acc.id);
    return depths;
  }, [accounts, parentCodes]);

  const filteredAccounts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return accounts.filter((acc) => {
      if (typeFilter !== "all" && acc.account_type_code !== typeFilter) {
        return false;
      }
      if (!q) return true;
      return (
        acc.account_code.toLowerCase().includes(q) ||
        acc.account_name_ar.toLowerCase().includes(q) ||
        acc.account_name_en.toLowerCase().includes(q)
      );
    });
  }, [accounts, typeFilter, searchQuery]);

  const handleToggle = (id: string, nextActive: boolean) => {
    setFeedback(null);
    startToggle(async () => {
      const res = await toggleAccountStatusAction(id, nextActive);
      setFeedback(res.message);
    });
  };

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
      <Card className="overflow-hidden xl:col-span-8">
        <CardHeader
          title="شجرة الحسابات (Chart of Accounts)"
          subtitle="شجرة هرمية مستقلة للشركة — الأرصدة الافتتاحية تُسجل عبر قيود افتتاحية متوازنة"
          action={<Badge variant="brand">{accounts.length} حساب</Badge>}
        />

        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 bg-slate-50/60 px-5 py-3">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="بحث بالكود أو الاسم العربي أو الإنجليزي..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-3 pr-9 text-xs text-slate-800 focus:border-brand-600 focus:outline-none"
            />
          </div>
          <select
            aria-label="تصفية حسب نوع الحساب"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 focus:border-brand-600 focus:outline-none"
          >
            <option value="all">جميع التصنيفات</option>
            {accountTypes.map((t) => (
              <option key={t.code} value={t.code}>
                {t.name_ar}
              </option>
            ))}
          </select>
        </div>

        {feedback ? (
          <div className="border-b border-slate-100 bg-slate-50 px-5 py-2 text-xs text-slate-700">
            {feedback}
          </div>
        ) : null}

        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] border-collapse text-right text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-5 py-3">الكود</th>
                <th className="px-4 py-3">اسم الحساب</th>
                <th className="px-4 py-3">النوع</th>
                <th className="px-4 py-3">الطبيعة</th>
                <th className="px-4 py-3">الترحيل</th>
                <th className="px-4 py-3">الحالة</th>
                {canManage ? <th className="px-5 py-3">إجراء</th> : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredAccounts.length === 0 ? (
                <tr>
                  <td
                    colSpan={canManage ? 7 : 6}
                    className="px-5 py-10 text-center text-xs text-slate-500"
                  >
                    لا توجد حسابات مسجّلة حتى الآن. أضف حسابات شجرة الحسابات من
                    النموذج الجانبي.
                  </td>
                </tr>
              ) : (
                filteredAccounts.map((acc) => {
                  const depth = depthById.get(acc.id) ?? 0;
                  return (
                    <tr key={acc.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3 font-mono text-xs font-bold text-slate-800">
                        {acc.account_code}
                      </td>
                      <td className="px-4 py-3">
                        <div
                          style={{ paddingRight: `${Math.min(depth, 4) * 16}px` }}
                        >
                          <p
                            className={
                              acc.is_postable
                                ? "text-xs font-medium text-slate-900"
                                : "text-xs font-bold text-slate-950"
                            }
                          >
                            {depth > 0 ? "↳ " : ""}
                            {acc.account_name_ar}
                          </p>
                          <p className="text-[11px] text-slate-400">
                            {acc.account_name_en}
                          </p>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        {ACCOUNT_TYPE_LABELS[acc.account_type_code] ??
                          acc.account_type_code}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {acc.normal_balance === "debit" ? "مدين" : "دائن"}
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant={acc.is_postable ? "brand" : "slate"}>
                          {acc.is_postable ? "قابل للترحيل" : "حساب رئيسي (أب)"}
                        </Badge>
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant={acc.is_active ? "emerald" : "rose"}>
                          {acc.is_active ? "نشط" : "موقوف"}
                        </Badge>
                      </td>
                      {canManage ? (
                        <td className="px-5 py-3">
                          <button
                            type="button"
                            disabled={isToggling}
                            onClick={() => handleToggle(acc.id, !acc.is_active)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-xs text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                          >
                            <Power className="h-3.5 w-3.5" />
                            <span>{acc.is_active ? "إيقاف" : "تفعيل"}</span>
                          </button>
                        </td>
                      ) : null}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Card className="xl:col-span-4">
        <CardHeader
          title="إضافة حساب جديد"
          subtitle="يُضاف إلى شجرة الحسابات الخاصة بالشركة فقط"
          action={<FolderTree className="h-4 w-4 text-brand-600" />}
        />

        {canManage ? (
          <form action={formAction} className="space-y-4 p-5">
            {state.message ? (
              <div
                role="status"
                className={
                  state.status === "success"
                    ? "rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800"
                    : "rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700"
                }
              >
                {state.message}
              </div>
            ) : null}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="account_code"
                  className="mb-1 block text-xs font-semibold text-slate-700"
                >
                  كود الحساب
                </label>
                <input
                  id="account_code"
                  name="account_code"
                  type="text"
                  required
                  dir="ltr"
                  placeholder="1101"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-left font-mono text-sm text-slate-900 focus:border-brand-600 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="account_type_code"
                  className="mb-1 block text-xs font-semibold text-slate-700"
                >
                  نوع الحساب
                </label>
                <select
                  id="account_type_code"
                  name="account_type_code"
                  defaultValue="asset"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-brand-600 focus:outline-none"
                >
                  {accountTypes.map((t) => (
                    <option key={t.code} value={t.code}>
                      {t.name_ar}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label
                htmlFor="account_name_ar"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                اسم الحساب (عربي)
              </label>
              <input
                id="account_name_ar"
                name="account_name_ar"
                type="text"
                required
                placeholder="الخزينة الرئيسية"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-brand-600 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="account_name_en"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                اسم الحساب (إنجليزي)
              </label>
              <input
                id="account_name_en"
                name="account_name_en"
                type="text"
                required
                dir="ltr"
                placeholder="Main Cash"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-left text-sm text-slate-900 focus:border-brand-600 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="parent_account_id"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                الحساب الأب (اختياري)
              </label>
              <select
                id="parent_account_id"
                name="parent_account_id"
                defaultValue=""
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-brand-600 focus:outline-none"
              >
                <option value="">بدون حساب أب (مستوى رئيسي)</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.account_code} — {a.account_name_ar}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2 rounded-lg border border-slate-100 bg-slate-50 p-3 text-xs text-slate-700">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  name="is_postable"
                  defaultChecked
                  className="h-4 w-4 rounded border-slate-300 text-brand-600"
                />
                <span>حساب فرعي قابل للترحيل (Postable)</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  name="allow_manual_entries"
                  defaultChecked
                  className="h-4 w-4 rounded border-slate-300 text-brand-600"
                />
                <span>السماح بالقيود اليدوية على هذا الحساب</span>
              </label>
            </div>

            <button
              type="submit"
              disabled={isCreating}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-brand-700 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-brand-800 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              <span>{isCreating ? "جاري الحفظ..." : "إضافة الحساب"}</span>
            </button>
          </form>
        ) : (
          <div className="p-5 text-xs text-slate-500">
            تتطلب إضافة الحسابات صلاحية{" "}
            <code className="font-mono">accounting.coa.manage</code>.
          </div>
        )}
      </Card>
    </div>
  );
}
