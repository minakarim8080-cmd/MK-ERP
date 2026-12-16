"use client";

import { useActionState } from "react";
import { Save } from "lucide-react";
import {
  updateCompanyProfileAction,
  type TenantActionState,
} from "@/app/actions/tenant-admin";
import type { TenantRecord } from "@/types";

const INITIAL_STATE: TenantActionState = { status: "idle", message: null };

interface CompanyProfileFormProps {
  tenant: TenantRecord;
  canEdit: boolean;
}

export function CompanyProfileForm({
  tenant,
  canEdit,
}: CompanyProfileFormProps) {
  const [state, formAction, isPending] = useActionState(
    updateCompanyProfileAction,
    INITIAL_STATE
  );

  return (
    <form action={formAction} className="space-y-4 p-5">
      {state.message ? (
        <div
          role="status"
          className={
            state.status === "success"
              ? "rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
              : "rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200"
          }
        >
          {state.message}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label
            htmlFor="name"
            className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
          >
            اسم الشركة التجاري
          </label>
          <input
            id="name"
            name="name"
            type="text"
            required
            disabled={!canEdit}
            defaultValue={tenant.name}
            className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/15 disabled:bg-slate-50 disabled:text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:disabled:bg-slate-800/70 dark:disabled:text-slate-400"
          />
        </div>

        <div>
          <label
            htmlFor="legal_name"
            className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
          >
            الاسم القانوني (اختياري)
          </label>
          <input
            id="legal_name"
            name="legal_name"
            type="text"
            disabled={!canEdit}
            defaultValue={tenant.legal_name ?? ""}
            className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/15 disabled:bg-slate-50 disabled:text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:disabled:bg-slate-800/70 dark:disabled:text-slate-400"
          />
        </div>

        <div>
          <label
            htmlFor="currency_code"
            className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
          >
            العملة الافتراضية (ISO 3)
          </label>
          <input
            id="currency_code"
            name="currency_code"
            type="text"
            maxLength={3}
            dir="ltr"
            disabled={!canEdit}
            defaultValue={tenant.currency_code}
            className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-left font-mono text-sm uppercase text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/15 disabled:bg-slate-50 disabled:text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:disabled:bg-slate-800/70 dark:disabled:text-slate-400"
          />
        </div>

        <div>
          <label
            htmlFor="timezone"
            className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
          >
            المنطقة الزمنية
          </label>
          <input
            id="timezone"
            name="timezone"
            type="text"
            dir="ltr"
            disabled={!canEdit}
            defaultValue={tenant.timezone}
            className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-left font-mono text-sm text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/15 disabled:bg-slate-50 disabled:text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:disabled:bg-slate-800/70 dark:disabled:text-slate-400"
          />
        </div>
      </div>

      {canEdit ? (
        <div className="flex justify-end border-t border-slate-100 pt-4 dark:border-slate-800">
          <button
            type="submit"
            disabled={isPending}
            className="inline-flex items-center gap-2 rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-brand-800 disabled:opacity-60"
          >
            <Save className="h-4 w-4" aria-hidden="true" />
            <span>{isPending ? "جاري الحفظ..." : "حفظ إعدادات الشركة"}</span>
          </button>
        </div>
      ) : (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          عرض للقراءة فقط — يتطلب التعديل صلاحية{" "}
          <code className="font-mono">tenant.settings.manage</code>.
        </p>
      )}
    </form>
  );
}
