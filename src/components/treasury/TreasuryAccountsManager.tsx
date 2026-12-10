"use client";

import { useActionState, useState } from "react";
import { Landmark, Plus } from "lucide-react";
import {
  createTreasuryAccountAction,
  type TreasuryActionState,
} from "@/app/actions/treasury";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import type {
  AccountRecord,
  BranchRecord,
  TreasuryAccountKind,
  TreasuryAccountRecord,
} from "@/types";

const INITIAL_STATE: TreasuryActionState = { status: "idle", message: null };

interface TreasuryAccountsManagerProps {
  accounts: TreasuryAccountRecord[];
  glAccounts: AccountRecord[];
  branches: BranchRecord[];
  baseCurrency: string;
  canManage: boolean;
}

export function TreasuryAccountsManager({
  accounts,
  glAccounts,
  branches,
  baseCurrency,
  canManage,
}: TreasuryAccountsManagerProps) {
  const [state, formAction, isPending] = useActionState(
    createTreasuryAccountAction,
    INITIAL_STATE
  );
  const [kind, setKind] = useState<TreasuryAccountKind>("cashbox");

  const assetPostableGl = glAccounts.filter(
    (a) => a.is_active && a.is_postable && a.account_type_code === "asset"
  );

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
      <Card className="overflow-hidden xl:col-span-8">
        <CardHeader
          title="دليل الخزائن والحسابات البنكية"
          subtitle="كل خزينة أو بنك يرتبط مباشرة بحساب أصول فرعي في شجرة الحسابات"
          action={<Badge variant="brand">{accounts.length} حساب</Badge>}
        />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] border-collapse text-right text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-800/70">
                <th className="px-5 py-3">الكود</th>
                <th className="px-4 py-3">الاسم</th>
                <th className="px-4 py-3">النوع</th>
                <th className="px-4 py-3">الفرع</th>
                <th className="px-4 py-3">الحساب المحاسبي (GL)</th>
                <th className="px-5 py-3">الحالة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {accounts.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-10 text-center text-slate-500">
                    لم يتم تعريف أي خزينة أو حساب بنكي بعد.
                  </td>
                </tr>
              ) : (
                accounts.map((acc) => (
                  <tr key={acc.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-5 py-3 font-mono font-bold">{acc.code}</td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900 dark:text-slate-100">
                        {acc.name_ar}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        {acc.bank_name ? `${acc.bank_name} • ` : ""}
                        {acc.name_en}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={acc.account_kind === "cashbox" ? "emerald" : "brand"}>
                        {acc.account_kind === "cashbox" ? "خزينة نقدية" : "حساب بنكي"}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                      {acc.branch ? acc.branch.name_ar || acc.branch.name : "مركزي"}
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-700 dark:text-slate-300">
                      {acc.gl_account
                        ? `${acc.gl_account.account_code} — ${acc.gl_account.account_name_ar}`
                        : "—"}
                    </td>
                    <td className="px-5 py-3">
                      <Badge variant={acc.is_active ? "emerald" : "slate"}>
                        {acc.is_active ? "نشط" : "موقوف"}
                      </Badge>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Card className="h-fit xl:col-span-4">
        <CardHeader
          title="إضافة خزينة أو حساب بنكي"
          action={<Landmark className="h-4 w-4 text-brand-600" />}
        />

        {canManage ? (
          <form action={formAction} className="space-y-3.5 p-5">
            {state.message ? (
              <div
                className={
                  state.status === "success"
                    ? "rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800"
                    : "rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
                }
              >
                {state.message}
              </div>
            ) : null}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="ta-kind" className="mb-1 block text-xs font-semibold">
                  النوع
                </label>
                <select
                  id="ta-kind"
                  name="account_kind"
                  value={kind}
                  onChange={(e) => setKind(e.target.value as TreasuryAccountKind)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="cashbox">خزينة نقدية</option>
                  <option value="bank">حساب بنكي</option>
                </select>
              </div>
              <div>
                <label htmlFor="ta-code" className="mb-1 block text-xs font-semibold">
                  الكود
                </label>
                <input
                  id="ta-code"
                  name="code"
                  type="text"
                  required
                  dir="ltr"
                  placeholder={kind === "cashbox" ? "CSH-01" : "BNK-01"}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-left font-mono text-xs uppercase dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            </div>

            <div>
              <label htmlFor="ta-name-ar" className="mb-1 block text-xs font-semibold">
                الاسم بالعربية
              </label>
              <input
                id="ta-name-ar"
                name="name_ar"
                type="text"
                required
                placeholder={kind === "cashbox" ? "خزينة فرع روكسي" : "الحساب الجاري - CIB"}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <div>
              <label htmlFor="ta-name-en" className="mb-1 block text-xs font-semibold">
                الاسم بالإنجليزية
              </label>
              <input
                id="ta-name-en"
                name="name_en"
                type="text"
                required
                dir="ltr"
                placeholder={kind === "cashbox" ? "Roxy Cashbox" : "CIB Current Account"}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-left text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <div>
              <label htmlFor="ta-gl" className="mb-1 block text-xs font-semibold">
                الحساب المحاسبي المرتبط (أصول) *
              </label>
              <select
                id="ta-gl"
                name="gl_account_id"
                required
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="">اختر حساب أصول من شجرة الحسابات...</option>
                {assetPostableGl.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.account_code} — {a.account_name_ar}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="ta-branch" className="mb-1 block text-xs font-semibold">
                  الفرع (اختياري)
                </label>
                <select
                  id="ta-branch"
                  name="branch_id"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="">مركزي (كل الفروع)</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name_ar || b.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="ta-currency" className="mb-1 block text-xs font-semibold">
                  العملة
                </label>
                <input
                  id="ta-currency"
                  name="currency_code"
                  type="text"
                  maxLength={3}
                  dir="ltr"
                  defaultValue={baseCurrency}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-left font-mono text-xs uppercase dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            </div>

            {kind === "bank" ? (
              <div className="space-y-3 rounded-lg border border-slate-100 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-800/40">
                <input
                  name="bank_name"
                  type="text"
                  placeholder="اسم البنك (مثل: البنك التجاري الدولي)"
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
                <input
                  name="account_number"
                  type="text"
                  dir="ltr"
                  placeholder="Account Number"
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-left font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                />
                <input
                  name="iban"
                  type="text"
                  dir="ltr"
                  placeholder="IBAN (optional)"
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-left font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            ) : null}

            <button
              type="submit"
              disabled={isPending}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-brand-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              <span>{isPending ? "جاري الحفظ..." : "إضافة الحساب"}</span>
            </button>
          </form>
        ) : (
          <div className="p-5 text-xs text-slate-500">
            تتطلب إضافة الخزائن والبنوك صلاحية{" "}
            <code className="font-mono">treasury.accounts.manage</code>.
          </div>
        )}
      </Card>
    </div>
  );
}
