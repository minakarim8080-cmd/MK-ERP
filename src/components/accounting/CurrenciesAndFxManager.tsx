"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { ArrowLeftRight, Coins, ExternalLink, Plus, RefreshCw } from "lucide-react";
import {
  postFxRevaluationAction,
  recordExchangeRateAction,
  upsertCurrencyAction,
} from "@/app/actions/phase3-finance";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { formatMoney } from "@/lib/accounting/format";
import type {
  AccountRecord,
  BranchRecord,
  CurrencyRecord,
  ExchangeRateRecord,
  FxRevaluationRunRecord,
} from "@/types";

interface CurrenciesAndFxManagerProps {
  baseCurrencyCode: string;
  currencies: CurrencyRecord[];
  exchangeRates: ExchangeRateRecord[];
  revaluationRuns: FxRevaluationRunRecord[];
  postableAccounts: AccountRecord[];
  branches: BranchRecord[];
  canManageFx: boolean;
  canPostJournal: boolean;
}

export function CurrenciesAndFxManager({
  baseCurrencyCode,
  currencies,
  exchangeRates,
  revaluationRuns,
  postableAccounts,
  branches,
  canManageFx,
  canPostJournal,
}: CurrenciesAndFxManagerProps) {
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [isPending, startTransition] = useTransition();

  // Currency form
  const [cCode, setCCode] = useState("");
  const [cNameAr, setCNameAr] = useState("");
  const [cNameEn, setCNameEn] = useState("");
  const [cSymbol, setCSymbol] = useState("");

  // Rate form
  const foreignCurrencies = currencies.filter((c) => !c.is_base && c.is_active);
  const [fromCurr, setFromCurr] = useState(foreignCurrencies[0]?.code ?? "USD");
  const [toCurr, setToCurr] = useState(baseCurrencyCode);
  const [rateVal, setRateVal] = useState("49.50");
  const [effectiveDate, setEffectiveDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [rateSource, setRateSource] = useState<"manual" | "cbe" | "ecb" | "api">("cbe");
  const [rateNotes, setRateNotes] = useState("");

  // Revaluation form
  const [revDate, setRevDate] = useState(new Date().toISOString().slice(0, 10));
  const [revCurr, setRevCurr] = useState(foreignCurrencies[0]?.code ?? "USD");
  const [revRate, setRevRate] = useState("50.00");
  const [monetaryAccId, setMonetaryAccId] = useState("");
  const [gainAccId, setGainAccId] = useState("");
  const [lossAccId, setLossAccId] = useState("");
  const [revBranchId, setRevBranchId] = useState("all");
  const [revNotes, setRevNotes] = useState("");

  const handleSaveCurrency = (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const res = await upsertCurrencyAction({
        code: cCode,
        nameAr: cNameAr,
        nameEn: cNameEn,
        symbol: cSymbol,
        isActive: true,
      });
      setFeedback({ type: res.status, text: res.message });
      if (res.status === "success") {
        setCCode("");
        setCNameAr("");
        setCNameEn("");
        setCSymbol("");
      }
    });
  };

  const handleToggleCurrency = (curr: CurrencyRecord) => {
    if (curr.is_base) return;
    setFeedback(null);
    startTransition(async () => {
      const res = await upsertCurrencyAction({
        code: curr.code,
        nameAr: curr.name_ar,
        nameEn: curr.name_en,
        symbol: curr.symbol,
        decimalPlaces: curr.decimal_places,
        isActive: !curr.is_active,
      });
      setFeedback({ type: res.status, text: res.message });
    });
  };

  const handleSaveRate = (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const res = await recordExchangeRateAction({
        fromCurrency: fromCurr,
        toCurrency: toCurr,
        rate: Number(rateVal),
        effectiveDate,
        source: rateSource,
        notes: rateNotes,
      });
      setFeedback({ type: res.status, text: res.message });
      if (res.status === "success") setRateNotes("");
    });
  };

  const handleRunRevaluation = (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const res = await postFxRevaluationAction({
        asOfDate: revDate,
        currencyCode: revCurr,
        closingRate: Number(revRate),
        monetaryGlAccountId: monetaryAccId,
        fxGainGlAccountId: gainAccId,
        fxLossGlAccountId: lossAccId,
        branchId: revBranchId,
        notes: revNotes,
      });
      setFeedback({ type: res.status, text: res.message });
      if (res.status === "success") setRevNotes("");
    });
  };

  return (
    <div className="space-y-6">
      {feedback ? (
        <div
          role="status"
          className={
            feedback.type === "success"
              ? "rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800"
              : "rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700"
          }
        >
          {feedback.text}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Currencies Table + Add */}
        <Card className="lg:col-span-5">
          <CardHeader
            title="العملات المعتمدة للشركة"
            subtitle={`العملة الوظيفية الأساسية: ${baseCurrencyCode}`}
            action={<Coins className="h-4 w-4 text-brand-600" />}
          />
          <div className="divide-y divide-slate-100 px-5 py-2 text-xs dark:divide-slate-800">
            {currencies.map((c) => (
              <div key={c.id} className="flex items-center justify-between py-2.5">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                      {c.code}
                    </span>
                    <span className="text-slate-700 dark:text-slate-300">
                      {c.name_ar}
                    </span>
                    {c.is_base ? <Badge variant="brand">الأساسية</Badge> : null}
                  </div>
                  <p className="text-[11px] text-slate-500">
                    {c.name_en} ({c.symbol})
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={c.is_active ? "emerald" : "slate"}>
                    {c.is_active ? "نشطة" : "معطلة"}
                  </Badge>
                  {canManageFx && !c.is_base ? (
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => handleToggleCurrency(c)}
                      className="rounded border border-slate-200 px-2 py-1 text-[11px] hover:bg-slate-50 dark:border-slate-700"
                    >
                      {c.is_active ? "تعطيل" : "تفعيل"}
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>

          {canManageFx ? (
            <form
              onSubmit={handleSaveCurrency}
              className="space-y-3 border-t border-slate-100 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/50"
            >
              <p className="text-xs font-bold text-slate-700 dark:text-slate-300">
                إضافة أو تحديث عملة
              </p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <input
                  value={cCode}
                  onChange={(e) => setCCode(e.target.value.toUpperCase())}
                  placeholder="GBP"
                  maxLength={3}
                  dir="ltr"
                  required
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                />
                <input
                  value={cNameAr}
                  onChange={(e) => setCNameAr(e.target.value)}
                  placeholder="جنيه إسترليني"
                  required
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
                <input
                  value={cNameEn}
                  onChange={(e) => setCNameEn(e.target.value)}
                  placeholder="British Pound"
                  dir="ltr"
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
                <input
                  value={cSymbol}
                  onChange={(e) => setCSymbol(e.target.value)}
                  placeholder="£"
                  dir="ltr"
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <button
                type="submit"
                disabled={isPending}
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>حفظ العملة</span>
              </button>
            </form>
          ) : null}
        </Card>

        {/* Dated Exchange Rates */}
        <Card className="lg:col-span-7">
          <CardHeader
            title="أسعار الصرف المؤرّخة (Exchange Rates)"
            subtitle="تحفظ كل معاملة أجنبية سعر تاريخها دون أن تتأثر المستندات المرحّلة لاحقًا"
            action={<ArrowLeftRight className="h-4 w-4 text-brand-600" />}
          />

          {canManageFx ? (
            <form
              onSubmit={handleSaveRate}
              className="grid grid-cols-2 gap-3 border-b border-slate-100 p-4 sm:grid-cols-6 dark:border-slate-800"
            >
              <select
                value={fromCurr}
                onChange={(e) => setFromCurr(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                {currencies
                  .filter((c) => c.is_active)
                  .map((c) => (
                    <option key={c.id} value={c.code}>
                      من {c.code}
                    </option>
                  ))}
              </select>
              <select
                value={toCurr}
                onChange={(e) => setToCurr(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                {currencies
                  .filter((c) => c.is_active)
                  .map((c) => (
                    <option key={c.id} value={c.code}>
                      إلى {c.code}
                    </option>
                  ))}
              </select>
              <input
                type="number"
                step="0.000001"
                min="0.000001"
                dir="ltr"
                required
                value={rateVal}
                onChange={(e) => setRateVal(e.target.value)}
                placeholder="السعر"
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
              />
              <input
                type="date"
                required
                value={effectiveDate}
                onChange={(e) => setEffectiveDate(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
              <select
                value={rateSource}
                onChange={(e) =>
                  setRateSource(e.target.value as "manual" | "cbe" | "ecb" | "api")
                }
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="cbe">البنك المركزي المصري (CBE)</option>
                <option value="manual">إدخال يدوي</option>
                <option value="ecb">البنك المركزي الأوروبي</option>
                <option value="api">تحديث آلي</option>
              </select>
              <button
                type="submit"
                disabled={isPending}
                className="rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
              >
                تسجيل السعر
              </button>
              <input
                type="text"
                value={rateNotes}
                onChange={(e) => setRateNotes(e.target.value)}
                placeholder="ملاحظة مرجعية (اختياري)..."
                className="col-span-2 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs sm:col-span-6 dark:border-slate-700 dark:bg-slate-800"
              />
            </form>
          ) : null}

          <div className="max-h-72 overflow-y-auto px-4 py-2">
            {exchangeRates.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                لا توجد أسعار صرف مسجلة بعد.
              </p>
            ) : (
              <table className="w-full text-start text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                    <th className="py-2 text-start">الزوج</th>
                    <th className="py-2 text-start">السعر</th>
                    <th className="py-2 text-start">تاريخ السريان</th>
                    <th className="py-2 text-start">المصدر</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {exchangeRates.map((er) => (
                    <tr key={er.id}>
                      <td className="py-2 font-mono font-semibold">
                        1 {er.from_currency} = {er.to_currency}
                      </td>
                      <td className="py-2 font-mono font-bold text-brand-700 dark:text-brand-300">
                        {er.rate}
                      </td>
                      <td className="py-2 font-mono text-slate-600">
                        {er.effective_date}
                      </td>
                      <td className="py-2">
                        <Badge variant="slate">{er.source.toUpperCase()}</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </Card>
      </div>

      {/* Unrealized FX Revaluation Engine */}
      <Card>
        <CardHeader
          title="محرك إعادة تقييم فروق العملة غير المحققة (IAS 21 Unrealized FX Revaluation)"
          subtitle="يحسب تلقائيًا فرق القيمة الدفترية مقابل سعر الإقفال للحسابات النقدية ويرحّل قيدًا مزدوجًا متوازنًا"
          action={<RefreshCw className="h-4 w-4 text-brand-600" />}
        />

        {canManageFx && canPostJournal ? (
          <form
            onSubmit={handleRunRevaluation}
            className="grid grid-cols-1 gap-3 border-b border-slate-100 p-5 md:grid-cols-4 dark:border-slate-800"
          >
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                تاريخ التقييم
              </label>
              <input
                type="date"
                required
                value={revDate}
                onChange={(e) => setRevDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                العملة الأجنبية
              </label>
              <select
                value={revCurr}
                onChange={(e) => setRevCurr(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                {foreignCurrencies.map((c) => (
                  <option key={c.id} value={c.code}>
                    {c.code} — {c.name_ar}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                سعر الإقفال المعتمد
              </label>
              <input
                type="number"
                step="0.000001"
                min="0.000001"
                dir="ltr"
                required
                value={revRate}
                onChange={(e) => setRevRate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                الفرع (اختياري)
              </label>
              <select
                value={revBranchId}
                onChange={(e) => setRevBranchId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="all">على مستوى الشركة</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name_ar || b.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                الحساب النقدي بالعملة الأجنبية
              </label>
              <select
                required
                value={monetaryAccId}
                onChange={(e) => setMonetaryAccId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="">اختر حسابًا (بنك / عملاء / موردون)...</option>
                {postableAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.account_code} - {a.account_name_ar}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                حساب أرباح فروق العملة
              </label>
              <select
                required
                value={gainAccId}
                onChange={(e) => setGainAccId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="">اختر حساب أرباح العملة...</option>
                {postableAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.account_code} - {a.account_name_ar}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                حساب خسائر فروق العملة
              </label>
              <select
                required
                value={lossAccId}
                onChange={(e) => setLossAccId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="">اختر حساب خسائر العملة...</option>
                {postableAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.account_code} - {a.account_name_ar}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-end">
              <button
                type="submit"
                disabled={isPending || foreignCurrencies.length === 0}
                className="w-full rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
              >
                تنفيذ وترحيل إعادة التقييم
              </button>
            </div>
          </form>
        ) : (
          <div className="border-b border-slate-100 p-4 text-xs text-slate-500">
            يتطلب تشغيل التقييم صلاحيتي `accounting.fx.manage` و`accounting.journals.post`.
          </div>
        )}

        <div className="overflow-x-auto p-4">
          {revaluationRuns.length === 0 ? (
            <p className="py-4 text-center text-xs text-slate-500">
              لم يتم تنفيذ عمليات إعادة تقييم عملة بعد.
            </p>
          ) : (
            <table className="w-full text-start text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                  <th className="py-2 text-start">التاريخ</th>
                  <th className="py-2 text-start">الحساب</th>
                  <th className="py-2 text-start">العملة / السعر</th>
                  <th className="py-2 text-end">الرصيد الأجنبي</th>
                  <th className="py-2 text-end">الدفتري</th>
                  <th className="py-2 text-end">بعد التقييم</th>
                  <th className="py-2 text-end">صافي الفرق</th>
                  <th className="py-2 text-start">القيد</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {revaluationRuns.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2 font-mono">{r.as_of_date}</td>
                    <td className="py-2">{r.monetary_account_label ?? "—"}</td>
                    <td className="py-2 font-mono">
                      {r.currency_code} @ {r.closing_rate}
                    </td>
                    <td className="py-2 text-end font-mono tabular-nums">
                      {r.foreign_balance.toFixed(2)} {r.currency_code}
                    </td>
                    <td className="py-2 text-end font-mono tabular-nums">
                      {formatMoney(r.book_base_balance, baseCurrencyCode)}
                    </td>
                    <td className="py-2 text-end font-mono tabular-nums">
                      {formatMoney(r.revalued_base_balance, baseCurrencyCode)}
                    </td>
                    <td className="py-2 text-end">
                      <Badge variant={r.net_fx_difference >= 0 ? "emerald" : "rose"}>
                        {formatMoney(r.net_fx_difference, baseCurrencyCode)}
                      </Badge>
                    </td>
                    <td className="py-2">
                      {r.journal_entry_id ? (
                        <Link
                          href={`/accounting/journals/${r.journal_entry_id}`}
                          className="inline-flex items-center gap-1 text-brand-700 hover:underline"
                        >
                          <span>عرض القيد</span>
                          <ExternalLink className="h-3 w-3" />
                        </Link>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </Card>
    </div>
  );
}
