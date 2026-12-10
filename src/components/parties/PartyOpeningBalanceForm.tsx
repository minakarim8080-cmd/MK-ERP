"use client";

import { useActionState } from "react";
import { Send } from "lucide-react";
import {
  postPartyOpeningBalanceAction,
  type PartyActionState,
} from "@/app/actions/parties";
import { Card, CardHeader } from "@/components/ui/Card";
import type { AccountRecord, BranchRecord, PartyType } from "@/types";

const INITIAL_STATE: PartyActionState = { status: "idle", message: null };

interface PartyOpeningBalanceFormProps {
  partyType: PartyType;
  partyId: string;
  defaultPartyGlId: string | null;
  glAccounts: AccountRecord[];
  branches: BranchRecord[];
  currencyCode: string;
}

export function PartyOpeningBalanceForm({
  partyType,
  partyId,
  defaultPartyGlId,
  glAccounts,
  branches,
  currencyCode,
}: PartyOpeningBalanceFormProps) {
  const [state, formAction, isPending] = useActionState(
    postPartyOpeningBalanceAction,
    INITIAL_STATE
  );

  const postable = glAccounts.filter((a) => a.is_active && a.is_postable);
  const todayIso = new Date().toISOString().slice(0, 10);

  return (
    <Card>
      <CardHeader
        title="ترحيل رصيد افتتاحي (عبر قيد محاسبي متوازن)"
        subtitle="ينشئ قيدًا افتتاحيًا مرحّلًا في الأستاذ العام ويسجّله في كشف الحساب"
      />
      <form action={formAction} className="space-y-3 p-5">
        <input type="hidden" name="party_type" value={partyType} />
        <input type="hidden" name="party_id" value={partyId} />

        {state.message ? (
          <div
            className={
              state.status === "success"
                ? "rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800"
                : "rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700"
            }
          >
            {state.message}
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <input
            name="entry_date"
            type="date"
            required
            defaultValue={todayIso}
            className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
          />

          <input
            name="amount"
            type="number"
            step="0.01"
            min="0.01"
            required
            dir="ltr"
            placeholder={`المبلغ (${currencyCode})`}
            className="rounded-lg border border-slate-300 px-3 py-2 text-left font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
          />

          <select
            name="party_gl_account_id"
            required
            defaultValue={defaultPartyGlId ?? ""}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
          >
            <option value="">
              {partyType === "customer"
                ? "حساب ذمم العملاء (GL) *"
                : "حساب ذمم الموردين (GL) *"}
            </option>
            {postable.map((a) => (
              <option key={a.id} value={a.id}>
                {a.account_code} — {a.account_name_ar}
              </option>
            ))}
          </select>

          <select
            name="offset_gl_account_id"
            required
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
          >
            <option value="">الحساب المقابل (أرصدة افتتاحية) *</option>
            {postable.map((a) => (
              <option key={a.id} value={a.id}>
                {a.account_code} — {a.account_name_ar}
              </option>
            ))}
          </select>

          <select
            name="branch_id"
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
          >
            <option value="">الفرع (اختياري)</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name_ar || b.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <input
            name="description"
            type="text"
            defaultValue="رصيد افتتاحي أول المدة"
            className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
          />
          <button
            type="submit"
            disabled={isPending}
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            <span>{isPending ? "جاري الترحيل..." : "ترحيل الرصيد الافتتاحي"}</span>
          </button>
        </div>
      </form>
    </Card>
  );
}
