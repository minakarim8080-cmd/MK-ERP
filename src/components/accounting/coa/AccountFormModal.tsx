"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
import { FolderTree, Plus, Save, Sparkles, X } from "lucide-react";
import {
  createAccountAction,
  updateAccountAction,
  type AccountingActionState,
} from "@/app/actions/accounting";
import { suggestNextAccountCode } from "@/lib/accounting/coa-validator";
import type {
  AccountRecord,
  AccountTypeCode,
  AccountTypeRecord,
  FinancialStatementType,
  NormalBalance,
} from "@/types";

const INITIAL_STATE: AccountingActionState = { status: "idle", message: null };

interface AccountFormModalProps {
  open: boolean;
  mode: "create" | "edit";
  initialParent: AccountRecord | null;
  editingAccount: AccountRecord | null;
  accounts: AccountRecord[];
  accountTypes: AccountTypeRecord[];
  onClose: () => void;
}

const DEFAULT_NATURE: Record<AccountTypeCode, NormalBalance> = {
  asset: "debit",
  expense: "debit",
  liability: "credit",
  equity: "credit",
  revenue: "credit",
};

const DEFAULT_STATEMENT: Record<AccountTypeCode, FinancialStatementType> = {
  asset: "balance_sheet",
  liability: "balance_sheet",
  equity: "balance_sheet",
  revenue: "income_statement",
  expense: "income_statement",
};

export function AccountFormModal({
  open,
  mode,
  initialParent,
  editingAccount,
  accounts,
  accountTypes,
  onClose,
}: AccountFormModalProps) {
  const actionFn = mode === "edit" ? updateAccountAction : createAccountAction;
  const [state, formAction, isPending] = useActionState(actionFn, INITIAL_STATE);

  const [parentId, setParentId] = useState<string>("");
  const [code, setCode] = useState<string>("");
  const [accountType, setAccountType] = useState<AccountTypeCode>("asset");
  const [normalBalance, setNormalBalance] = useState<NormalBalance>("debit");
  const [statement, setStatement] = useState<FinancialStatementType>("balance_sheet");
  const [isPostable, setIsPostable] = useState<boolean>(true);
  const [allowManual, setAllowManual] = useState<boolean>(true);
  const [isReconcilable, setIsReconcilable] = useState<boolean>(false);
  const [needsReview, setNeedsReview] = useState<boolean>(false);

  const accountById = useMemo(() => {
    const map = new Map<string, AccountRecord>();
    for (const a of accounts) map.set(a.id, a);
    return map;
  }, [accounts]);

  const selectableHeaders = useMemo(
    () =>
      accounts.filter(
        (a) => !a.is_postable && a.id !== editingAccount?.id
      ),
    [accounts, editingAccount]
  );

  useEffect(() => {
    if (!open) return;
    if (mode === "edit" && editingAccount) {
      setParentId(editingAccount.parent_account_id ?? "");
      setCode(editingAccount.account_code);
      setAccountType(editingAccount.account_type_code);
      setNormalBalance(editingAccount.normal_balance);
      setStatement(editingAccount.financial_statement);
      setIsPostable(editingAccount.is_postable);
      setAllowManual(editingAccount.allow_manual_entries);
      setIsReconcilable(editingAccount.is_reconcilable);
      setNeedsReview(editingAccount.needs_review);
    } else {
      const parent = initialParent;
      setParentId(parent?.id ?? "");
      setCode(suggestNextAccountCode(parent, accounts));
      const nextType = parent?.account_type_code ?? "asset";
      setAccountType(nextType);
      setNormalBalance(parent?.normal_balance ?? DEFAULT_NATURE[nextType]);
      setStatement(parent?.financial_statement ?? DEFAULT_STATEMENT[nextType]);
      setIsPostable(Boolean(parent));
      setAllowManual(Boolean(parent));
      setIsReconcilable(false);
      setNeedsReview(false);
    }
  }, [open, mode, initialParent, editingAccount, accounts]);

  useEffect(() => {
    if (state.status === "success" && open) {
      onClose();
    }
  }, [state.status, open, onClose]);

  if (!open) return null;

  const selectedParent = parentId ? accountById.get(parentId) ?? null : null;
  const computedLevel = selectedParent ? selectedParent.account_level + 1 : 1;

  const handleParentChange = (nextParentId: string) => {
    setParentId(nextParentId);
    const parent = nextParentId ? accountById.get(nextParentId) ?? null : null;
    if (mode === "create") {
      setCode(suggestNextAccountCode(parent, accounts));
      if (parent) {
        setAccountType(parent.account_type_code);
        setNormalBalance(parent.normal_balance);
        setStatement(parent.financial_statement);
      }
    }
  };

  const handleTypeChange = (nextType: AccountTypeCode) => {
    setAccountType(nextType);
    setNormalBalance(DEFAULT_NATURE[nextType]);
    setStatement(DEFAULT_STATEMENT[nextType]);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="coa-form-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div
        className="fixed inset-0 bg-slate-950/55 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />

      <div className="relative z-10 max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-50 text-brand-700 dark:bg-brand-900/40 dark:text-brand-300">
              <FolderTree className="h-4 w-4" />
            </span>
            <div>
              <h2
                id="coa-form-title"
                className="text-base font-bold text-slate-900 dark:text-slate-100"
              >
                {mode === "edit"
                  ? `تعديل الحساب: ${editingAccount?.account_code}`
                  : initialParent
                    ? `إضافة حساب فرعي تحت: ${initialParent.account_code} — ${initialParent.account_name_ar}`
                    : "إنشاء حساب جديد في شجرة الحسابات"}
              </h2>
              <p className="text-xs text-slate-500">
                المستوى المحسوب تلقائيًا: المستوى {computedLevel} • تمنع القيود
                الدائرية والحسابات الفرعية تحت حسابات الترحيل
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form action={formAction} className="space-y-4 p-6">
          {mode === "edit" && editingAccount ? (
            <input type="hidden" name="account_id" value={editingAccount.id} />
          ) : null}

          {state.message && state.status === "error" ? (
            <div
              role="alert"
              className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300"
            >
              {state.message}
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="coa-parent"
                className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                الحساب الأب (رئيسي فقط)
              </label>
              <select
                id="coa-parent"
                name="parent_account_id"
                value={parentId}
                onChange={(e) => handleParentChange(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-brand-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value="">بدون حساب أب (حساب جذر — مستوى 1)</option>
                {selectableHeaders.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.account_code} — {h.account_name_ar} (م{h.account_level})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label
                  htmlFor="coa-code"
                  className="text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  رقم / كود الحساب *
                </label>
                {mode === "create" ? (
                  <button
                    type="button"
                    onClick={() =>
                      setCode(suggestNextAccountCode(selectedParent, accounts))
                    }
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-brand-700 hover:underline dark:text-brand-300"
                  >
                    <Sparkles className="h-3 w-3" />
                    <span>اقتراح تلقائي</span>
                  </button>
                ) : null}
              </div>
              <input
                id="coa-code"
                name="account_code"
                type="text"
                required
                dir="ltr"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="121100"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-left font-mono text-sm text-slate-900 focus:border-brand-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="coa-name-ar"
                className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                اسم الحساب بالعربية *
              </label>
              <input
                id="coa-name-ar"
                name="account_name_ar"
                type="text"
                required
                defaultValue={editingAccount?.account_name_ar ?? ""}
                placeholder="مثال: النقدية بالصندوق (جنيه)"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-brand-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="coa-name-en"
                className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                اسم الحساب بالإنجليزية
              </label>
              <input
                id="coa-name-en"
                name="account_name_en"
                type="text"
                dir="ltr"
                defaultValue={editingAccount?.account_name_en ?? ""}
                placeholder="Main Cashbox (EGP)"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-left text-sm text-slate-900 focus:border-brand-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label
                htmlFor="coa-type"
                className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                التصنيف المحاسبي
              </label>
              <select
                id="coa-type"
                name="account_type_code"
                value={accountType}
                onChange={(e) => handleTypeChange(e.target.value as AccountTypeCode)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                {accountTypes.map((t) => (
                  <option key={t.code} value={t.code}>
                    {t.name_ar}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="coa-nature"
                className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                طبيعة الحساب
              </label>
              <select
                id="coa-nature"
                name="normal_balance"
                value={normalBalance}
                onChange={(e) => setNormalBalance(e.target.value as NormalBalance)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value="debit">مدين (Debit)</option>
                <option value="credit">دائن (Credit)</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="coa-statement"
                className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                القائمة المالية
              </label>
              <select
                id="coa-statement"
                name="financial_statement"
                value={statement}
                onChange={(e) =>
                  setStatement(e.target.value as FinancialStatementType)
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value="balance_sheet">المركز المالي (Balance Sheet)</option>
                <option value="income_statement">قائمة الدخل (Income Statement)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="coa-main-tab"
                className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                التبويب الرئيسي (Main Tab)
              </label>
              <input
                id="coa-main-tab"
                name="main_tab"
                type="text"
                defaultValue={editingAccount?.main_tab ?? selectedParent?.main_tab ?? ""}
                placeholder="مثال: الاصول المتداولة"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="coa-sub-tab"
                className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                التبويب بالقائمة (Sub Tab)
              </label>
              <input
                id="coa-sub-tab"
                name="sub_tab"
                type="text"
                defaultValue={editingAccount?.sub_tab ?? selectedParent?.account_name_ar ?? ""}
                placeholder="مثال: النقدية ومافي حكمها"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 rounded-xl border border-slate-100 bg-slate-50 p-3.5 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300 sm:grid-cols-2">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                name="is_postable"
                checked={isPostable}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setIsPostable(checked);
                  if (!checked) {
                    setAllowManual(false);
                    setIsReconcilable(false);
                  }
                }}
                className="h-4 w-4 rounded border-slate-300 text-brand-600"
              />
              <span>حساب فرعي قابل للترحيل (Posting)</span>
            </label>

            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                name="allow_manual_entries"
                checked={allowManual}
                disabled={!isPostable}
                onChange={(e) => setAllowManual(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-brand-600 disabled:opacity-40"
              />
              <span>السماح بالقيود اليومية اليدوية</span>
            </label>

            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                name="is_reconcilable"
                checked={isReconcilable}
                disabled={!isPostable}
                onChange={(e) => setIsReconcilable(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-brand-600 disabled:opacity-40"
              />
              <span>حساب قابل للتسوية / المطابقة (Reconcilable)</span>
            </label>

            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                name="needs_review"
                checked={needsReview}
                onChange={(e) => setNeedsReview(e.target.checked)}
                className="h-4 w-4 rounded border-amber-400 text-amber-600"
              />
              <span>يحتاج مراجعة محاسبية (Flag for Review)</span>
            </label>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="coa-review-note"
                className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                ملاحظة المراجعة (اختياري)
              </label>
              <input
                id="coa-review-note"
                name="review_note"
                type="text"
                defaultValue={editingAccount?.review_note ?? ""}
                placeholder="سبب علامة المراجعة إن وجدت"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <div>
              <label
                htmlFor="coa-notes"
                className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                ملاحظات إضافية
              </label>
              <input
                id="coa-notes"
                name="notes"
                type="text"
                defaultValue={editingAccount?.notes ?? ""}
                placeholder="وصف استخدام الحساب"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={isPending}
              className="inline-flex items-center gap-2 rounded-lg bg-brand-700 px-5 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
            >
              {mode === "edit" ? (
                <Save className="h-4 w-4" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
              <span>
                {isPending
                  ? "جاري الحفظ..."
                  : mode === "edit"
                    ? "حفظ التعديلات"
                    : "حفظ الحساب"}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
