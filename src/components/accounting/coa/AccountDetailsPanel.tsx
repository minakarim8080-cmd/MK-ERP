"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  Edit3,
  FileSpreadsheet,
  FolderPlus,
  History,
  Power,
  ShieldAlert,
} from "lucide-react";
import { fetchAccountActivityAction } from "@/app/actions/accounting";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { ACCOUNT_TYPE_LABELS, formatMoney } from "@/lib/accounting/format";
import type {
  AccountActivitySummary,
  AccountRecord,
  AuditLogRecord,
} from "@/types";

interface AccountDetailsPanelProps {
  account: AccountRecord | null;
  parentAccount: AccountRecord | null;
  currencyCode: string;
  canManage: boolean;
  isToggling: boolean;
  onEdit: (acc: AccountRecord) => void;
  onAddChild: (parent: AccountRecord) => void;
  onToggleStatus: (acc: AccountRecord) => void;
}

export function AccountDetailsPanel({
  account,
  parentAccount,
  currencyCode,
  canManage,
  isToggling,
  onEdit,
  onAddChild,
  onToggleStatus,
}: AccountDetailsPanelProps) {
  const [loading, setLoading] = useState(false);
  const [summary, setSummary] = useState<AccountActivitySummary | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);

  useEffect(() => {
    if (!account) {
      setSummary(null);
      setAuditLogs([]);
      return;
    }

    let cancelled = false;
    setLoading(true);
    fetchAccountActivityAction(account.id)
      .then((res) => {
        if (!cancelled) {
          setSummary(res.summary);
          setAuditLogs(res.auditLogs);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [account]);

  if (!account) {
    return (
      <Card className="p-8 text-center">
        <BookOpen className="mx-auto h-9 w-9 text-slate-300 dark:text-slate-600" />
        <h3 className="mt-3 text-sm font-bold text-slate-800 dark:text-slate-200">
          اختر حسابًا من الشجرة لعرض تفاصيله
        </h3>
        <p className="mt-1 text-xs text-slate-500">
          ستظهر هنا التصنيفات المحاسبية، حالة الترحيل والتسوية، حركة الحساب
          الفعلية، وسجل التدقيق.
        </p>
      </Card>
    );
  }

  return (
    <Card className="overflow-hidden">
      <CardHeader
        title={`${account.account_code} — ${account.account_name_ar}`}
        subtitle={account.account_name_en}
        action={
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant={account.is_active ? "emerald" : "rose"}>
              {account.is_active ? "نشط" : "موقوف"}
            </Badge>
            <Badge variant={account.is_postable ? "brand" : "slate"}>
              {account.is_postable ? "فرعي (ترحيل)" : "رئيسي (تجميعي)"}
            </Badge>
          </div>
        }
      />

      <div className="space-y-5 p-5">
        {account.needs_review ? (
          <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <div>
              <p className="font-bold">حساب مُعلَّم للمراجعة المحاسبية</p>
              <p className="mt-0.5 text-[11px]">
                {account.review_note ??
                  "ورد هذا الحساب بملاحظة عند الاستيراد ويُنصح بمراجعته."}
              </p>
            </div>
          </div>
        ) : null}

        {/* Action Toolbar */}
        <div className="flex flex-wrap gap-2">
          {canManage ? (
            <>
              <button
                type="button"
                onClick={() => onEdit(account)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <Edit3 className="h-3.5 w-3.5" />
                <span>تعديل الحساب</span>
              </button>

              {!account.is_postable ? (
                <button
                  type="button"
                  onClick={() => onAddChild(account)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800"
                >
                  <FolderPlus className="h-3.5 w-3.5" />
                  <span>إضافة حساب فرعي</span>
                </button>
              ) : null}

              <button
                type="button"
                disabled={isToggling}
                onClick={() => onToggleStatus(account)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <Power className="h-3.5 w-3.5" />
                <span>{account.is_active ? "إيقاف منضبط" : "إعادة تفعيل"}</span>
              </button>
            </>
          ) : null}

          <Link
            href={`/accounting/general-ledger?accountId=${account.id}`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 dark:border-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-200"
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span>حركة الحساب (الأستاذ العام)</span>
          </Link>

          <Link
            href="/accounting/journals"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            <span>قيود اليومية</span>
          </Link>
        </div>

        {/* Live Activity Summary */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40">
          <div className="mb-2.5 flex items-center justify-between">
            <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
              ملخص النشاط والأرصدة الفعلية (من القيود المرحّلة فقط)
            </p>
            {loading ? (
              <span className="text-[11px] text-slate-400">جاري التحديث...</span>
            ) : null}
          </div>
          <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3">
            <div>
              <p className="text-[11px] text-slate-500">الرصيد الصافي</p>
              <p className="mt-0.5 font-mono font-bold text-slate-900 tabular-nums dark:text-slate-100">
                {formatMoney(summary?.net_balance ?? 0, currencyCode)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500">إجمالي مدين / دائن</p>
              <p className="mt-0.5 font-mono text-[11px] font-semibold text-slate-700 tabular-nums dark:text-slate-300">
                {formatMoney(summary?.total_debit ?? 0)} /{" "}
                {formatMoney(summary?.total_credit ?? 0)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500">سطور مرحلة / مسودات</p>
              <p className="mt-0.5 font-mono font-bold text-slate-800 dark:text-slate-200">
                {summary?.posted_lines_count ?? 0} /{" "}
                {summary?.draft_lines_count ?? 0}
              </p>
            </div>
          </div>
        </div>

        {/* Full Metadata Grid */}
        <dl className="divide-y divide-slate-100 rounded-xl border border-slate-200 px-4 text-xs dark:divide-slate-800 dark:border-slate-800">
          <div className="flex justify-between py-2.5">
            <dt className="text-slate-500">الحساب الأب</dt>
            <dd className="font-semibold text-slate-900 dark:text-slate-100">
              {parentAccount
                ? `${parentAccount.account_code} — ${parentAccount.account_name_ar}`
                : "حساب جذر (بدون أب)"}
            </dd>
          </div>
          <div className="flex justify-between py-2.5">
            <dt className="text-slate-500">المستوى والتصنيف</dt>
            <dd className="font-semibold text-slate-900 dark:text-slate-100">
              المستوى {account.account_level} •{" "}
              {ACCOUNT_TYPE_LABELS[account.account_type_code] ??
                account.account_type_code}
            </dd>
          </div>
          <div className="flex justify-between py-2.5">
            <dt className="text-slate-500">الطبيعة والقائمة المالية</dt>
            <dd className="font-semibold text-slate-900 dark:text-slate-100">
              {account.normal_balance === "debit" ? "مدين" : "دائن"} •{" "}
              {account.financial_statement === "balance_sheet"
                ? "المركز المالي"
                : "قائمة الدخل"}
            </dd>
          </div>
          <div className="flex justify-between py-2.5">
            <dt className="text-slate-500">التبويب الرئيسي / بالقائمة</dt>
            <dd className="text-slate-800 dark:text-slate-200">
              {account.main_tab || "—"} / {account.sub_tab || "—"}
            </dd>
          </div>
          <div className="flex justify-between py-2.5">
            <dt className="text-slate-500">صلاحيات الترحيل والتسوية</dt>
            <dd className="flex items-center gap-1.5">
              <Badge variant={account.allow_manual_entries ? "emerald" : "slate"}>
                {account.allow_manual_entries ? "يسمح بالقيود اليدوية" : "ترحيل آلي/ممنوع"}
              </Badge>
              {account.is_reconcilable ? (
                <Badge variant="brand">قابل للتسوية</Badge>
              ) : null}
            </dd>
          </div>
          <div className="flex justify-between py-2.5">
            <dt className="text-slate-500">المرجع وتاريخ الإنشاء</dt>
            <dd className="font-mono text-[11px] text-slate-600 dark:text-slate-400">
              {account.source_reference ?? "—"} •{" "}
              {account.created_at
                ? new Date(account.created_at).toLocaleDateString("ar-EG")
                : "—"}
            </dd>
          </div>
        </dl>

        {(summary?.posted_lines_count ?? 0) > 0 ? (
          <p className="flex items-center gap-1.5 text-[11px] text-slate-500">
            <ShieldAlert className="h-3.5 w-3.5 text-amber-600" />
            <span>
              هذا الحساب مرتبط بقيود محاسبية ولا يمكن حذفه أو تغيير كوده؛ يمكن
              إيقافه فقط.
            </span>
          </p>
        ) : null}

        {/* Account Audit History */}
        <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
          <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-200">
            <History className="h-3.5 w-3.5 text-brand-600" />
            <span>سجل التدقيق لهذا الحساب</span>
          </div>
          {auditLogs.length === 0 ? (
            <p className="text-[11px] text-slate-500">
              لا توجد تغييرات مسجلة بعد في سجل التدقيق لهذا الحساب.
            </p>
          ) : (
            <ul className="space-y-1.5 text-[11px]">
              {auditLogs.map((log) => (
                <li
                  key={log.id}
                  className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-1.5 dark:bg-slate-800/60"
                >
                  <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                    {log.action}
                  </span>
                  <span className="font-mono text-slate-400">
                    {new Date(log.created_at).toLocaleString("ar-EG")}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Card>
  );
}
