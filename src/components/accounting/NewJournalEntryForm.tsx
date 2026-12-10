"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Plus,
  Save,
  Send,
  Trash2,
} from "lucide-react";
import {
  createJournalEntryAction,
  type CreateJournalLineInput,
} from "@/app/actions/accounting";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import {
  formatMoney,
  fromScaledUnits,
  toScaledUnits,
} from "@/lib/accounting/format";
import type {
  AccountRecord,
  BranchRecord,
  CostCenterRecord,
  JournalSourceModule,
} from "@/types";

interface NewJournalEntryFormProps {
  accounts: AccountRecord[];
  branches: BranchRecord[];
  costCenters: CostCenterRecord[];
  baseCurrency: string;
  defaultBranchId: string | null;
  canPost: boolean;
}

interface DraftLine extends CreateJournalLineInput {
  key: string;
}

function makeEmptyLine(
  baseCurrency: string,
  defaultBranchId: string | null
): DraftLine {
  return {
    key: crypto.randomUUID(),
    accountId: "",
    branchId: defaultBranchId,
    costCenterId: null,
    description: "",
    currencyCode: baseCurrency,
    exchangeRate: "1",
    debit: "",
    credit: "",
  };
}

export function NewJournalEntryForm({
  accounts,
  branches,
  costCenters,
  baseCurrency,
  defaultBranchId,
  canPost,
}: NewJournalEntryFormProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const todayIso = new Date().toISOString().slice(0, 10);
  const [entryDate, setEntryDate] = useState(todayIso);
  const [description, setDescription] = useState("");
  const [referenceNumber, setReferenceNumber] = useState("");
  const [sourceModule, setSourceModule] = useState<
    Extract<JournalSourceModule, "manual" | "opening_balance">
  >("manual");
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [serverFeedback, setServerFeedback] = useState<{
    type: "error" | "success";
    message: string;
  } | null>(null);

  const [lines, setLines] = useState<DraftLine[]>(() => [
    makeEmptyLine(baseCurrency, defaultBranchId),
    makeEmptyLine(baseCurrency, defaultBranchId),
  ]);

  // Only show active, postable leaf accounts in the entry selector
  const postableAccounts = useMemo(() => {
    const parentIds = new Set(
      accounts.map((a) => a.parent_account_id).filter(Boolean)
    );
    return accounts.filter(
      (a) => a.is_active && a.is_postable && !parentIds.has(a.id)
    );
  }, [accounts]);

  const activeBranches = useMemo(
    () => branches.filter((b) => b.is_active),
    [branches]
  );

  const activeCostCenters = useMemo(
    () => costCenters.filter((cc) => cc.is_active),
    [costCenters]
  );

  const updateLine = (key: string, patch: Partial<DraftLine>) => {
    setLines((prev) =>
      prev.map((line) => (line.key === key ? { ...line, ...patch } : line))
    );
  };

  const addLine = () => {
    setLines((prev) => [...prev, makeEmptyLine(baseCurrency, defaultBranchId)]);
  };

  const removeLine = (key: string) => {
    setLines((prev) => (prev.length <= 2 ? prev : prev.filter((l) => l.key !== key)));
  };

  // Exact integer-scaled calculations (10^4 units) to avoid floating-point drift
  const validation = useMemo(() => {
    const errors: string[] = [];
    let totalDebitScaled = 0;
    let totalCreditScaled = 0;

    if (!entryDate) errors.push("يرجى تحديد تاريخ القيد.");
    if (!description.trim()) errors.push("يرجى إدخال البيان العام للقيد.");
    if (lines.length < 2) errors.push("يجب أن يحتوي القيد على سطرين على الأقل.");

    lines.forEach((line, idx) => {
      const rowNum = idx + 1;
      const d = Number(line.debit || 0);
      const c = Number(line.credit || 0);
      const r = Number(line.exchangeRate || 1);

      if (!line.accountId) {
        errors.push(`السطر ${rowNum}: يرجى اختيار الحساب.`);
      }
      if (!Number.isFinite(d) || !Number.isFinite(c) || d < 0 || c < 0) {
        errors.push(`السطر ${rowNum}: المبالغ السالبة مرفوضة.`);
      }
      if (d > 0 && c > 0) {
        errors.push(`السطر ${rowNum}: لا يمكن الجمع بين المدين والدائن في نفس السطر.`);
      }
      if (d === 0 && c === 0) {
        errors.push(`السطر ${rowNum}: أدخل قيمة مدين أو دائن أكبر من صفر.`);
      }
      if (!Number.isFinite(r) || r <= 0) {
        errors.push(`السطر ${rowNum}: سعر الصرف يجب أن يكون أكبر من صفر.`);
      }

      if (d > 0 && r > 0) {
        totalDebitScaled += toScaledUnits(d * r);
      }
      if (c > 0 && r > 0) {
        totalCreditScaled += toScaledUnits(c * r);
      }
    });

    const diffScaled = totalDebitScaled - totalCreditScaled;
    const isBalanced = totalDebitScaled > 0 && diffScaled === 0;

    if (totalDebitScaled > 0 && diffScaled !== 0) {
      errors.push("القيد غير متوازن: يجب أن يساوي إجمالي المدين إجمالي الدائن.");
    }

    return {
      totalDebit: fromScaledUnits(totalDebitScaled),
      totalCredit: fromScaledUnits(totalCreditScaled),
      difference: fromScaledUnits(Math.abs(diffScaled)),
      isBalanced,
      errors,
      canSubmitDraft:
        Boolean(entryDate && description.trim() && lines.length >= 2) &&
        errors.filter((e) => !e.includes("غير متوازن")).length === 0,
      canSubmitPost: errors.length === 0 && isBalanced,
    };
  }, [entryDate, description, lines]);

  const handleSubmit = (postImmediately: boolean) => {
    setServerFeedback(null);
    startTransition(async () => {
      const res = await createJournalEntryAction({
        entryDate,
        description,
        referenceNumber,
        sourceModule,
        postImmediately,
        idempotencyKey,
        lines: lines.map((line) => ({
          accountId: line.accountId,
          branchId: line.branchId,
          costCenterId: line.costCenterId,
          description: line.description,
          currencyCode: line.currencyCode,
          exchangeRate: line.exchangeRate,
          debit: line.debit,
          credit: line.credit,
        })),
      });

      if (!res.ok) {
        setServerFeedback({ type: "error", message: res.message });
        if (res.journalId) {
          router.push(`/accounting/journals/${res.journalId}`);
        }
        return;
      }

      router.push(
        res.journalId
          ? `/accounting/journals/${res.journalId}`
          : "/accounting/journals"
      );
    });
  };

  return (
    <div className="space-y-6">
      {serverFeedback ? (
        <div
          role="alert"
          className={
            serverFeedback.type === "error"
              ? "rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800"
              : "rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800"
          }
        >
          {serverFeedback.message}
        </div>
      ) : null}

      {/* Header Fields */}
      <Card>
        <CardHeader
          title="بيانات القيد الأساسية"
          subtitle="جميع المبالغ تُحوّل وتُقيَّد آليًا بعملة الأساس بدقة NUMERIC داخل PostgreSQL"
          action={<Badge variant="brand">{baseCurrency}</Badge>}
        />
        <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label
              htmlFor="je-date"
              className="mb-1 block text-xs font-semibold text-slate-700"
            >
              تاريخ القيد *
            </label>
            <input
              id="je-date"
              type="date"
              required
              value={entryDate}
              onChange={(e) => setEntryDate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-brand-600 focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="je-source"
              className="mb-1 block text-xs font-semibold text-slate-700"
            >
              نوع القيد
            </label>
            <select
              id="je-source"
              value={sourceModule}
              onChange={(e) =>
                setSourceModule(
                  e.target.value as Extract<
                    JournalSourceModule,
                    "manual" | "opening_balance"
                  >
                )
              }
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-brand-600 focus:outline-none"
            >
              <option value="manual">قيد يومية يدوي (Manual)</option>
              <option value="opening_balance">قيد رصيد افتتاحي (Opening Balance)</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="je-ref"
              className="mb-1 block text-xs font-semibold text-slate-700"
            >
              الرقم المرجعي (اختياري)
            </label>
            <input
              id="je-ref"
              type="text"
              dir="ltr"
              placeholder="DOC-2026-001"
              value={referenceNumber}
              onChange={(e) => setReferenceNumber(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-left font-mono text-xs text-slate-900 focus:border-brand-600 focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="je-desc"
              className="mb-1 block text-xs font-semibold text-slate-700"
            >
              البيان العام للقيد *
            </label>
            <input
              id="je-desc"
              type="text"
              required
              placeholder="شرح واضح ومختصر للقيد المحاسبي..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-brand-600 focus:outline-none"
            />
          </div>
        </div>
      </Card>

      {/* Multi-Line Entry Table */}
      <Card className="overflow-hidden">
        <CardHeader
          title="سطور القيد المحاسبي"
          subtitle="أضف سطرين أو أكثر مع تحديد الحساب، الفرع، ومركز التكلفة (اختياري)"
          action={
            <button
              type="button"
              onClick={addLine}
              className="inline-flex items-center gap-1.5 rounded-lg border border-brand-200 bg-brand-50 px-3 py-1.5 text-xs font-semibold text-brand-800 hover:bg-brand-100"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>إضافة سطر</span>
            </button>
          }
        />

        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] border-collapse text-right text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                <th className="w-10 px-3 py-3 text-center">#</th>
                <th className="w-56 px-2 py-3">الحساب *</th>
                <th className="w-40 px-2 py-3">الفرع</th>
                <th className="w-40 px-2 py-3">مركز التكلفة</th>
                <th className="px-2 py-3">البيان التفصيلي</th>
                <th className="w-20 px-2 py-3">العملة</th>
                <th className="w-24 px-2 py-3">سعر الصرف</th>
                <th className="w-32 px-2 py-3">مدين</th>
                <th className="w-32 px-2 py-3">دائن</th>
                <th className="w-12 px-2 py-3 text-center">حذف</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {lines.map((line, index) => (
                <tr key={line.key} className="align-top hover:bg-slate-50/50">
                  <td className="px-3 py-2.5 text-center font-mono font-semibold text-slate-500">
                    {index + 1}
                  </td>
                  <td className="px-2 py-2">
                    <select
                      aria-label={`الحساب في السطر ${index + 1}`}
                      value={line.accountId}
                      onChange={(e) =>
                        updateLine(line.key, { accountId: e.target.value })
                      }
                      className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 focus:border-brand-600 focus:outline-none"
                    >
                      <option value="">اختر حسابًا...</option>
                      {postableAccounts.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          {acc.account_code} — {acc.account_name_ar}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-2 py-2">
                    <select
                      aria-label={`الفرع في السطر ${index + 1}`}
                      value={line.branchId ?? ""}
                      onChange={(e) =>
                        updateLine(line.key, {
                          branchId: e.target.value || null,
                        })
                      }
                      className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-800"
                    >
                      <option value="">بدون فرع</option>
                      {activeBranches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name_ar || b.name}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-2 py-2">
                    <select
                      aria-label={`مركز التكلفة في السطر ${index + 1}`}
                      value={line.costCenterId ?? ""}
                      onChange={(e) =>
                        updateLine(line.key, {
                          costCenterId: e.target.value || null,
                        })
                      }
                      className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-800"
                    >
                      <option value="">بدون مركز تكلفة</option>
                      {activeCostCenters.map((cc) => (
                        <option key={cc.id} value={cc.id}>
                          {cc.code} — {cc.name_ar}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-2 py-2">
                    <input
                      type="text"
                      value={line.description}
                      onChange={(e) =>
                        updateLine(line.key, { description: e.target.value })
                      }
                      placeholder="بيان السطر..."
                      className="w-full rounded-md border border-slate-300 px-2 py-1.5 text-xs text-slate-800"
                    />
                  </td>
                  <td className="px-2 py-2">
                    <input
                      type="text"
                      dir="ltr"
                      maxLength={3}
                      value={line.currencyCode}
                      onChange={(e) =>
                        updateLine(line.key, {
                          currencyCode: e.target.value.toUpperCase(),
                        })
                      }
                      className="w-full rounded-md border border-slate-300 px-2 py-1.5 text-center font-mono text-xs uppercase text-slate-800"
                    />
                  </td>
                  <td className="px-2 py-2">
                    <input
                      type="number"
                      step="0.0001"
                      min="0.0001"
                      dir="ltr"
                      value={line.exchangeRate}
                      onChange={(e) =>
                        updateLine(line.key, { exchangeRate: e.target.value })
                      }
                      className="w-full rounded-md border border-slate-300 px-2 py-1.5 text-left font-mono text-xs text-slate-800"
                    />
                  </td>
                  <td className="px-2 py-2">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      dir="ltr"
                      placeholder="0.00"
                      value={line.debit}
                      onChange={(e) =>
                        updateLine(line.key, {
                          debit: e.target.value,
                          credit: Number(e.target.value) > 0 ? "" : line.credit,
                        })
                      }
                      className="w-full rounded-md border border-slate-300 px-2 py-1.5 text-left font-mono text-xs font-semibold text-slate-900 tabular-nums"
                    />
                  </td>
                  <td className="px-2 py-2">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      dir="ltr"
                      placeholder="0.00"
                      value={line.credit}
                      onChange={(e) =>
                        updateLine(line.key, {
                          credit: e.target.value,
                          debit: Number(e.target.value) > 0 ? "" : line.debit,
                        })
                      }
                      className="w-full rounded-md border border-slate-300 px-2 py-1.5 text-left font-mono text-xs font-semibold text-slate-900 tabular-nums"
                    />
                  </td>
                  <td className="px-2 py-2 text-center">
                    <button
                      type="button"
                      disabled={lines.length <= 2}
                      onClick={() => removeLine(line.key)}
                      aria-label={`حذف السطر ${index + 1}`}
                      className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Live Running Totals & Instant Balance Check */}
        <div className="grid grid-cols-1 gap-4 border-t border-slate-200 bg-slate-50/90 p-5 md:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-white p-3.5">
            <p className="text-[11px] font-medium text-slate-500">
              إجمالي المدين (عملة الأساس)
            </p>
            <p className="mt-1 text-lg font-bold text-slate-900 tabular-nums">
              {formatMoney(validation.totalDebit, baseCurrency)}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-3.5">
            <p className="text-[11px] font-medium text-slate-500">
              إجمالي الدائن (عملة الأساس)
            </p>
            <p className="mt-1 text-lg font-bold text-slate-900 tabular-nums">
              {formatMoney(validation.totalCredit, baseCurrency)}
            </p>
          </div>
          <div
            className={
              validation.isBalanced
                ? "rounded-xl border border-emerald-200 bg-emerald-50 p-3.5"
                : "rounded-xl border border-rose-200 bg-rose-50 p-3.5"
            }
          >
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-semibold text-slate-700">
                الفرق (التوازن)
              </p>
              {validation.isBalanced ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-700" />
              ) : (
                <AlertCircle className="h-4 w-4 text-rose-600" />
              )}
            </div>
            <p
              className={
                validation.isBalanced
                  ? "mt-1 text-lg font-bold text-emerald-800 tabular-nums"
                  : "mt-1 text-lg font-bold text-rose-700 tabular-nums"
              }
            >
              {formatMoney(validation.difference, baseCurrency)}
            </p>
          </div>
        </div>

        {/* Clear Validation Messages */}
        {validation.errors.length > 0 ? (
          <div className="border-t border-amber-200 bg-amber-50/70 px-5 py-3">
            <p className="text-xs font-semibold text-amber-900">
              ملاحظات التحقق قبل الترحيل:
            </p>
            <ul className="mt-1.5 list-disc space-y-1 pr-4 text-xs text-amber-800">
              {validation.errors.slice(0, 5).map((err) => (
                <li key={err}>{err}</li>
              ))}
            </ul>
          </div>
        ) : null}

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-200 bg-white px-5 py-4">
          <button
            type="button"
            disabled={isPending || !validation.canSubmitDraft}
            onClick={() => handleSubmit(false)}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            <span>{isPending ? "جاري الحفظ..." : "حفظ كمسودة"}</span>
          </button>

          {canPost ? (
            <button
              type="button"
              disabled={isPending || !validation.canSubmitPost}
              onClick={() => handleSubmit(true)}
              className="inline-flex items-center gap-2 rounded-lg bg-brand-700 px-5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
              <span>{isPending ? "جاري الترحيل..." : "حفظ وترحيل القيد ذريًا"}</span>
            </button>
          ) : null}
        </div>
      </Card>
    </div>
  );
}
