"use client";

import { useActionState, useState } from "react";
import { CheckCircle2, Landmark, Wallet } from "lucide-react";
import {
  recordBankReconciliationAction,
  recordCashCountAction,
  type TreasuryActionState,
} from "@/app/actions/treasury";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { formatMoney } from "@/lib/accounting/format";
import type {
  BankReconciliationRecord,
  DailyCashPositionRow,
  TreasuryCashCountRecord,
} from "@/types";

const INITIAL_STATE: TreasuryActionState = { status: "idle", message: null };

interface ReconciliationManagerProps {
  positions: DailyCashPositionRow[];
  cashCounts: TreasuryCashCountRecord[];
  bankReconciliations: BankReconciliationRecord[];
  currencyCode: string;
  canReconcile: boolean;
}

export function ReconciliationManager({
  positions,
  cashCounts,
  bankReconciliations,
  currencyCode,
  canReconcile,
}: ReconciliationManagerProps) {
  const [countState, countAction, isCounting] = useActionState(
    recordCashCountAction,
    INITIAL_STATE
  );
  const [reconState, reconAction, isReconciling] = useActionState(
    recordBankReconciliationAction,
    INITIAL_STATE
  );

  const cashboxes = positions.filter((p) => p.account_kind === "cashbox");
  const banks = positions.filter((p) => p.account_kind === "bank");

  const [selectedCashId, setSelectedCashId] = useState(
    cashboxes[0]?.treasury_account_id ?? ""
  );
  const [selectedBankId, setSelectedBankId] = useState(
    banks[0]?.treasury_account_id ?? ""
  );

  const selectedCash = cashboxes.find(
    (c) => c.treasury_account_id === selectedCashId
  );
  const selectedBank = banks.find(
    (b) => b.treasury_account_id === selectedBankId
  );
  const todayIso = new Date().toISOString().slice(0, 10);

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      {/* Cashbox Physical Count */}
      <Card>
        <CardHeader
          title="جرد الخزينة النقدية (Cash Count)"
          subtitle="مقارنة الجرد الفعلي بالرصيد الدفتري المحسوب من الأستاذ العام"
          action={<Wallet className="h-4 w-4 text-emerald-600" />}
        />

        {canReconcile ? (
          <form
            action={countAction}
            className="space-y-3 border-b border-slate-100 p-5 dark:border-slate-800"
          >
            {countState.message ? (
              <div
                className={
                  countState.status === "success"
                    ? "rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800"
                    : "rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700"
                }
              >
                {countState.message}
              </div>
            ) : null}

            <div className="grid grid-cols-2 gap-3">
              <select
                name="treasury_account_id"
                required
                value={selectedCashId}
                onChange={(e) => setSelectedCashId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="">اختر خزينة...</option>
                {cashboxes.map((c) => (
                  <option key={c.treasury_account_id} value={c.treasury_account_id}>
                    {c.name_ar}
                  </option>
                ))}
              </select>

              <input
                name="count_date"
                type="date"
                required
                defaultValue={todayIso}
                className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <input
              type="hidden"
              name="expected_balance"
              value={selectedCash?.current_balance ?? 0}
            />

            <div className="rounded-lg bg-slate-50 px-3 py-2 text-xs dark:bg-slate-800/60">
              الرصيد الدفتري الحالي:{" "}
              <strong className="tabular-nums">
                {formatMoney(selectedCash?.current_balance ?? 0, currencyCode)}
              </strong>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <input
                name="counted_balance"
                type="number"
                step="0.01"
                min="0"
                required
                dir="ltr"
                placeholder="الجرد الفعلي"
                className="rounded-lg border border-slate-300 px-3 py-2 text-left font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
              />
              <input
                name="notes"
                type="text"
                placeholder="ملاحظات الجرد..."
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <button
              type="submit"
              disabled={isCounting || !selectedCashId}
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>تسجيل محضر الجرد</span>
            </button>
          </form>
        ) : null}

        <div className="divide-y divide-slate-100 p-4 text-xs dark:divide-slate-800">
          {cashCounts.length === 0 ? (
            <p className="py-4 text-center text-slate-500">لا توجد محاضر جرد بعد.</p>
          ) : (
            cashCounts.slice(0, 6).map((c) => (
              <div key={c.id} className="flex items-center justify-between py-2.5">
                <div>
                  <p className="font-semibold">{c.account_name_ar}</p>
                  <p className="text-[11px] text-slate-500 tabular-nums">{c.count_date}</p>
                </div>
                <div className="text-left">
                  <p className="font-bold tabular-nums">
                    {formatMoney(c.counted_balance, currencyCode)}
                  </p>
                  <Badge variant={c.variance === 0 ? "emerald" : "amber"}>
                    الفرق: {formatMoney(c.variance, currencyCode)}
                  </Badge>
                </div>
              </div>
            ))
          )}
        </div>
      </Card>

      {/* Bank Reconciliation */}
      <Card>
        <CardHeader
          title="التسوية البنكية (Bank Reconciliation)"
          subtitle="مطابقة رصيد كشف حساب البنك مع الرصيد الدفتري"
          action={<Landmark className="h-4 w-4 text-brand-600" />}
        />

        {canReconcile ? (
          <form
            action={reconAction}
            className="space-y-3 border-b border-slate-100 p-5 dark:border-slate-800"
          >
            {reconState.message ? (
              <div
                className={
                  reconState.status === "success"
                    ? "rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800"
                    : "rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700"
                }
              >
                {reconState.message}
              </div>
            ) : null}

            <div className="grid grid-cols-2 gap-3">
              <select
                name="treasury_account_id"
                required
                value={selectedBankId}
                onChange={(e) => setSelectedBankId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="">اختر حساب بنكي...</option>
                {banks.map((b) => (
                  <option key={b.treasury_account_id} value={b.treasury_account_id}>
                    {b.name_ar}
                  </option>
                ))}
              </select>

              <input
                name="statement_date"
                type="date"
                required
                defaultValue={todayIso}
                className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <input
              type="hidden"
              name="book_balance"
              value={selectedBank?.current_balance ?? 0}
            />

            <div className="rounded-lg bg-slate-50 px-3 py-2 text-xs dark:bg-slate-800/60">
              الرصيد الدفتري في الأستاذ العام:{" "}
              <strong className="tabular-nums">
                {formatMoney(selectedBank?.current_balance ?? 0, currencyCode)}
              </strong>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <input
                name="statement_balance"
                type="number"
                step="0.01"
                required
                dir="ltr"
                placeholder="رصيد كشف البنك"
                className="rounded-lg border border-slate-300 px-3 py-2 text-left font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
              />
              <input
                name="notes"
                type="text"
                placeholder="ملاحظات التسوية..."
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <button
              type="submit"
              disabled={isReconciling || !selectedBankId}
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>حفظ مذكرة التسوية</span>
            </button>
          </form>
        ) : null}

        <div className="divide-y divide-slate-100 p-4 text-xs dark:divide-slate-800">
          {bankReconciliations.length === 0 ? (
            <p className="py-4 text-center text-slate-500">
              لا توجد تسويات بنكية مسجلة بعد.
            </p>
          ) : (
            bankReconciliations.slice(0, 6).map((r) => (
              <div key={r.id} className="flex items-center justify-between py-2.5">
                <div>
                  <p className="font-semibold">{r.account_name_ar}</p>
                  <p className="text-[11px] text-slate-500 tabular-nums">
                    {r.statement_date}
                  </p>
                </div>
                <div className="text-left">
                  <p className="font-bold tabular-nums">
                    {formatMoney(r.statement_balance, currencyCode)}
                  </p>
                  <Badge variant={r.status === "reconciled" ? "emerald" : "amber"}>
                    {r.status === "reconciled"
                      ? "مطابق"
                      : `فرق: ${formatMoney(r.difference, currencyCode)}`}
                  </Badge>
                </div>
              </div>
            ))
          )}
        </div>
      </Card>
    </div>
  );
}
