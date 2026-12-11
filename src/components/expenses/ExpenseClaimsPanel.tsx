"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { CheckCircle2, CreditCard, FilePlus2, Landmark, XCircle } from "lucide-react";
import {
  decideExpenseClaimAction,
  postApprovedExpenseClaimAction,
  reimburseExpenseClaimAction,
  submitExpenseClaimAction,
} from "@/app/actions/phase4-operations";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import { formatMoney } from "@/lib/accounting/format";
import type {
  AccountRecord,
  BranchRecord,
  CostCenterRecord,
  ExpenseCategoryRecord,
  ExpenseClaimRecord,
  TreasuryAccountRecord,
} from "@/types";

interface ExpenseClaimsPanelProps {
  currencyCode: string;
  claims: ExpenseClaimRecord[];
  categories: ExpenseCategoryRecord[];
  expenseAccounts: AccountRecord[];
  treasuryAccounts: TreasuryAccountRecord[];
  branches: BranchRecord[];
  costCenters: CostCenterRecord[];
  canSubmit: boolean;
  canApprove: boolean;
  canPost: boolean;
}

const CLAIM_STATUS_LABEL: Record<string, { label: string; variant: "amber" | "brand" | "rose" | "emerald" | "slate" }> = {
  submitted: { label: "بانتظار الاعتماد", variant: "amber" },
  approved: { label: "معتمد (جاهز للترحيل)", variant: "brand" },
  rejected: { label: "مرفوض", variant: "rose" },
  posted: { label: "مرحل (مستحق الصرف)", variant: "slate" },
  reimbursed: { label: "تم الصرف والتسوية", variant: "emerald" },
};

export function ExpenseClaimsPanel({
  currencyCode,
  claims,
  categories,
  expenseAccounts,
  treasuryAccounts,
  branches,
  costCenters,
  canSubmit,
  canApprove,
  canPost,
}: ExpenseClaimsPanelProps) {
  const { pushToast } = useUiPreferences();
  const [isPending, startTransition] = useTransition();
  const today = new Date().toISOString().slice(0, 10);

  const expList = expenseAccounts.filter((a) => a.account_type_code === "expense");
  const liabList = expenseAccounts.filter((a) => a.account_type_code === "liability");
  const assetList = expenseAccounts.filter((a) => a.account_type_code === "asset");

  const [showForm, setShowForm] = useState(false);
  const [branchId, setBranchId] = useState(branches[0]?.id ?? "");
  const [costCenterId, setCostCenterId] = useState("");
  const [categoryId, setCategoryId] = useState(categories[0]?.id ?? "");
  const [claimDate, setClaimDate] = useState(today);
  const [expGlId, setExpGlId] = useState(expList[0]?.id ?? expenseAccounts[0]?.id ?? "");
  const [liabGlId, setLiabGlId] = useState(liabList[0]?.id ?? expenseAccounts[0]?.id ?? "");
  const [taxGlId, setTaxGlId] = useState(assetList[0]?.id ?? "");
  const [netAmount, setNetAmount] = useState("");
  const [taxRate, setTaxRate] = useState("0");
  const [description, setDescription] = useState("");
  const [receiptRef, setReceiptRef] = useState("");
  const [reimburseTreasuryId, setReimburseTreasuryId] = useState(
    treasuryAccounts[0]?.id ?? ""
  );

  const handleSubmitClaim = () => {
    if (!expGlId || !liabGlId || !description.trim() || Number(netAmount) <= 0) {
      pushToast({
        title: "بيانات ناقصة",
        description: "أدخل الوصف والمبلغ الصافي وحساب المصروف والالتزام.",
        variant: "error",
      });
      return;
    }
    startTransition(async () => {
      const res = await submitExpenseClaimAction({
        branchId: branchId || null,
        costCenterId: costCenterId || null,
        claimDate,
        categoryId: categoryId || null,
        expenseGlAccountId: expGlId,
        liabilityGlAccountId: liabGlId,
        taxGlAccountId: Number(taxRate) > 0 && taxGlId ? taxGlId : null,
        description,
        netAmount: Number(netAmount),
        taxRate: Number(taxRate) || 0,
        receiptReference: receiptRef,
      });
      pushToast({
        title: res.status === "success" ? "تم الرفع" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
      if (res.status === "success") {
        setShowForm(false);
        setNetAmount("");
        setDescription("");
        setReceiptRef("");
      }
    });
  };

  const handleDecide = (claimId: string, decision: "approve" | "reject") => {
    const reason =
      decision === "reject"
        ? window.prompt("أدخل سبب الرفض (3 أحرف على الأقل):") ?? ""
        : undefined;
    if (decision === "reject" && (!reason || reason.trim().length < 3)) return;

    startTransition(async () => {
      const res = await decideExpenseClaimAction({ claimId, decision, reason });
      pushToast({
        title: res.status === "success" ? "تم التحديث" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
    });
  };

  const handlePost = (claimId: string) => {
    startTransition(async () => {
      const res = await postApprovedExpenseClaimAction(claimId);
      pushToast({
        title: res.status === "success" ? "تم الترحيل" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
    });
  };

  const handleReimburse = (claimId: string) => {
    if (!reimburseTreasuryId) {
      pushToast({ title: "اختر الخزينة/البنك", description: "حدد حساب الصرف أولًا.", variant: "error" });
      return;
    }
    startTransition(async () => {
      const res = await reimburseExpenseClaimAction({
        claimId,
        treasuryAccountId: reimburseTreasuryId,
        paymentDate: today,
      });
      pushToast({
        title: res.status === "success" ? "تم الصرف" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
    });
  };

  return (
    <Card>
      <CardHeader
        title="مطالبات الموظفين والعُهد (Employee Expense Claims)"
        subtitle="دورة رقابية كاملة: تقديم ← اعتماد مالي ← ترحيل قيد استحقاق ← صرف وتسوية لمرة واحدة دون تكرار"
        action={
          <div className="flex flex-wrap items-center gap-2">
            {treasuryAccounts.length > 0 ? (
              <select
                value={reimburseTreasuryId}
                onChange={(e) => setReimburseTreasuryId(e.target.value)}
                className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                {treasuryAccounts.map((t) => (
                  <option key={t.id} value={t.id}>
                    صرف عبر: {t.name_ar}
                  </option>
                ))}
              </select>
            ) : null}
            {canSubmit ? (
              <button
                type="button"
                onClick={() => setShowForm((p) => !p)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-brand-800"
              >
                <FilePlus2 className="h-3.5 w-3.5" />
                <span>تقديم مطالبة مصروف</span>
              </button>
            ) : null}
          </div>
        }
      />

      {showForm ? (
        <div className="grid grid-cols-1 gap-3 border-b border-slate-100 bg-slate-50/70 p-5 dark:border-slate-800 dark:bg-slate-900/40 sm:grid-cols-4">
          <input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="بيان المصروف *"
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 sm:col-span-2"
          />
          <input
            type="number"
            step="0.01"
            min="0.01"
            value={netAmount}
            onChange={(e) => setNetAmount(e.target.value)}
            placeholder={`المبلغ الصافي (${currencyCode}) *`}
            className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
          />
          <input
            type="date"
            value={claimDate}
            onChange={(e) => setClaimDate(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
          />

          <select
            value={expGlId}
            onChange={(e) => setExpGlId(e.target.value)}
            className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
          >
            {expenseAccounts.map((a) => (
              <option key={a.id} value={a.id}>
                مصروف: {a.account_code} — {a.account_name_ar}
              </option>
            ))}
          </select>
          <select
            value={liabGlId}
            onChange={(e) => setLiabGlId(e.target.value)}
            className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
          >
            {expenseAccounts.map((a) => (
              <option key={a.id} value={a.id}>
                التزام الموظف: {a.account_code} — {a.account_name_ar}
              </option>
            ))}
          </select>
          <select
            value={branchId}
            onChange={(e) => setBranchId(e.target.value)}
            className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
          >
            <option value="">بدون فرع محدد</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name_ar || b.name}
              </option>
            ))}
          </select>
          <select
            value={costCenterId}
            onChange={(e) => setCostCenterId(e.target.value)}
            className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
          >
            <option value="">بدون مركز تكلفة</option>
            {costCenters.map((cc) => (
              <option key={cc.id} value={cc.id}>
                {cc.code} — {cc.name_ar}
              </option>
            ))}
          </select>

          <select
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
          >
            <option value="">فئة عامة</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name_ar}
              </option>
            ))}
          </select>
          <input
            type="number"
            step="0.01"
            min="0"
            value={taxRate}
            onChange={(e) => setTaxRate(e.target.value)}
            placeholder="ضريبة مدخلات %"
            className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
          />
          <select
            value={taxGlId}
            onChange={(e) => setTaxGlId(e.target.value)}
            className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
          >
            <option value="">حساب ضريبة المدخلات (عند الضريبة)</option>
            {assetList.map((a) => (
              <option key={a.id} value={a.id}>
                {a.account_code} — {a.account_name_ar}
              </option>
            ))}
          </select>
          <input
            value={receiptRef}
            onChange={(e) => setReceiptRef(e.target.value)}
            placeholder="رقم الإيصال / المرجع"
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
          />

          <div className="flex justify-end gap-2 sm:col-span-4">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 dark:border-slate-700"
            >
              إلغاء
            </button>
            <button
              type="button"
              disabled={isPending}
              onClick={handleSubmitClaim}
              className="rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
            >
              {isPending ? "جاري الرفع..." : "إرسال للاعتماد"}
            </button>
          </div>
        </div>
      ) : null}

      <div className="overflow-x-auto p-4">
        <table className="w-full text-start text-xs">
          <thead>
            <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
              <th className="py-2 text-start">الرقم / التاريخ</th>
              <th className="py-2 text-start">البيان</th>
              <th className="py-2 text-start">الفرع</th>
              <th className="py-2 text-end">الإجمالي</th>
              <th className="py-2 text-center">الحالة</th>
              <th className="py-2 text-end">العمليات والقيود</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {claims.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-slate-400">
                  لا توجد مطالبات مصروفات مسجلة حتى الآن.
                </td>
              </tr>
            ) : (
              claims.map((c) => {
                const st = CLAIM_STATUS_LABEL[c.status] ?? {
                  label: c.status,
                  variant: "slate" as const,
                };
                return (
                  <tr key={c.id}>
                    <td className="py-2.5">
                      <p className="font-mono font-bold">{c.claim_number ?? "قيد المراجعة"}</p>
                      <p className="font-mono text-[10px] text-slate-400">{c.claim_date}</p>
                    </td>
                    <td className="py-2.5">
                      <p className="font-semibold">{c.description}</p>
                      {c.rejection_reason ? (
                        <p className="text-[11px] text-rose-600">سبب الرفض: {c.rejection_reason}</p>
                      ) : null}
                    </td>
                    <td className="py-2.5">{c.branch_name_ar ?? "عام"}</td>
                    <td className="py-2.5 text-end font-mono font-bold">
                      {formatMoney(c.total_amount, currencyCode)}
                    </td>
                    <td className="py-2.5 text-center">
                      <Badge variant={st.variant}>{st.label}</Badge>
                    </td>
                    <td className="py-2.5 text-end">
                      <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                        {c.status === "submitted" && canApprove ? (
                          <>
                            <button
                              type="button"
                              disabled={isPending}
                              onClick={() => handleDecide(c.id, "approve")}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-800"
                            >
                              <CheckCircle2 className="h-3 w-3" />
                              <span>اعتماد</span>
                            </button>
                            <button
                              type="button"
                              disabled={isPending}
                              onClick={() => handleDecide(c.id, "reject")}
                              className="inline-flex items-center gap-1 rounded-lg bg-rose-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-800"
                            >
                              <XCircle className="h-3 w-3" />
                              <span>رفض</span>
                            </button>
                          </>
                        ) : null}

                        {c.status === "approved" && canPost ? (
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => handlePost(c.id)}
                            className="inline-flex items-center gap-1 rounded-lg bg-brand-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-brand-800"
                          >
                            <CreditCard className="h-3 w-3" />
                            <span>ترحيل قيد الاستحقاق</span>
                          </button>
                        ) : null}

                        {c.status === "posted" && canPost ? (
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => handleReimburse(c.id)}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-800"
                          >
                            <Landmark className="h-3 w-3" />
                            <span>صرف من الخزينة</span>
                          </button>
                        ) : null}

                        {c.accrual_journal_entry_id ? (
                          <Link
                            href={`/accounting/journals/${c.accrual_journal_entry_id}`}
                            className="text-brand-700 hover:underline dark:text-brand-300"
                          >
                            قيد الاستحقاق
                          </Link>
                        ) : null}
                        {c.reimbursement_journal_entry_id ? (
                          <Link
                            href={`/accounting/journals/${c.reimbursement_journal_entry_id}`}
                            className="text-emerald-700 hover:underline dark:text-emerald-300"
                          >
                            قيد الصرف
                          </Link>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
