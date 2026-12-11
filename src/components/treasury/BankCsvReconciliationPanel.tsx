"use client";

import { useState, useTransition } from "react";
import { Check, FileSpreadsheet, Link2Off, Upload, XCircle } from "lucide-react";
import {
  importBankStatementCsvAction,
  matchBankLineAction,
} from "@/app/actions/phase3-finance";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { formatMoney } from "@/lib/accounting/format";
import type {
  BankStatementImportRecord,
  BankStatementLineRecord,
  CandidateBankJournalLine,
  DailyCashPositionRow,
} from "@/types";

interface BankCsvReconciliationPanelProps {
  banks: DailyCashPositionRow[];
  imports: BankStatementImportRecord[];
  lines: BankStatementLineRecord[];
  candidateJournalLines: CandidateBankJournalLine[];
  currencyCode: string;
  canReconcile: boolean;
}

const SAMPLE_CSV = `date,description,reference,debit,credit,balance
2026-12-01,تحصيل من العميل، فاتورة 101,REF-101,0,15000,115000
2026-12-03,رسوم حساب بنكي شهرية,FEE-12,120,0,114880`;

export function BankCsvReconciliationPanel({
  banks,
  imports,
  lines,
  candidateJournalLines,
  currencyCode,
  canReconcile,
}: BankCsvReconciliationPanelProps) {
  const [selectedBankId, setSelectedBankId] = useState(
    banks[0]?.treasury_account_id ?? ""
  );
  const [filename, setFilename] = useState("bank_statement.csv");
  const [csvText, setCsvText] = useState("");
  const [hasHeader, setHasHeader] = useState(true);
  const [dateCol, setDateCol] = useState(0);
  const [descCol, setDescCol] = useState(1);
  const [refCol, setRefCol] = useState(2);
  const [debitCol, setDebitCol] = useState(3);
  const [creditCol, setCreditCol] = useState(4);
  const [balanceCol, setBalanceCol] = useState(5);

  const [statusFilter, setStatusFilter] = useState<
    "all" | "unmatched" | "matched" | "excluded"
  >("all");
  const [selectedMatchTargets, setSelectedMatchTargets] = useState<
    Record<string, string>
  >({});
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [isPending, startTransition] = useTransition();

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFilename(file.name);
    const text = await file.text();
    setCsvText(text);
  };

  const handleImport = (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const res = await importBankStatementCsvAction({
        treasuryAccountId: selectedBankId,
        filename,
        csvText,
        hasHeader,
        colMap: {
          dateCol,
          descCol,
          refCol,
          debitCol,
          creditCol,
          balanceCol,
        },
      });
      setFeedback({ type: res.status, text: res.message });
      if (res.status === "success") {
        setCsvText("");
      }
    });
  };

  const handleLineAction = (
    lineId: string,
    action: "match" | "unmatch" | "exclude",
    journalLineId?: string,
    exclusionReason?: string
  ) => {
    setFeedback(null);
    startTransition(async () => {
      const res = await matchBankLineAction({
        lineId,
        action,
        journalLineId: journalLineId || null,
        exclusionReason,
      });
      setFeedback({ type: res.status, text: res.message });
    });
  };

  const filteredLines = lines.filter((l) =>
    statusFilter === "all" ? true : l.match_status === statusFilter
  );

  return (
    <Card>
      <CardHeader
        title="استيراد كشوف الحسابات البنكية CSV والمطابقة التفصيلية"
        subtitle="فحص التكرار التلقائي على مستوى الملف والسطر مع مطابقة حركات البنك بسطور الأستاذ العام"
        action={<FileSpreadsheet className="h-4 w-4 text-brand-600" />}
      />

      <div className="space-y-6 p-5">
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

        {canReconcile ? (
          <form
            onSubmit={handleImport}
            className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/50"
          >
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  الحساب البنكي المستهدف
                </label>
                <select
                  required
                  value={selectedBankId}
                  onChange={(e) => setSelectedBankId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="">اختر حسابًا بنكيًا...</option>
                  {banks.map((b) => (
                    <option
                      key={b.treasury_account_id}
                      value={b.treasury_account_id}
                    >
                      {b.name_ar} ({b.gl_account_code})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  رفع ملف CSV
                </label>
                <input
                  type="file"
                  accept=".csv,text/csv"
                  onChange={handleFileUpload}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div className="flex items-end gap-3">
                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={hasHeader}
                    onChange={(e) => setHasHeader(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span>السطر الأول عناوين</span>
                </label>
                <button
                  type="button"
                  onClick={() => setCsvText(SAMPLE_CSV)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                >
                  تعبئة مثال تجريبي
                </button>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
              {[
                { label: "عمود التاريخ", val: dateCol, set: setDateCol },
                { label: "عمود البيان", val: descCol, set: setDescCol },
                { label: "عمود المرجع", val: refCol, set: setRefCol },
                { label: "سحب (مدين)", val: debitCol, set: setDebitCol },
                { label: "إيداع (دائن)", val: creditCol, set: setCreditCol },
                { label: "الرصيد", val: balanceCol, set: setBalanceCol },
              ].map((m) => (
                <div key={m.label}>
                  <label className="mb-1 block text-[10px] font-semibold text-slate-500">
                    {m.label} (0-indexed)
                  </label>
                  <input
                    type="number"
                    min={-1}
                    max={20}
                    value={m.val}
                    onChange={(e) => m.set(Number(e.target.value))}
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-center font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              ))}
            </div>

            <textarea
              rows={4}
              dir="ltr"
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              placeholder="date,description,reference,debit,credit,balance"
              className="w-full rounded-lg border border-slate-300 bg-white p-2.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
            />

            <button
              type="submit"
              disabled={isPending || !selectedBankId || !csvText.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
            >
              <Upload className="h-4 w-4" />
              <span>استيراد وفحص التكرار</span>
            </button>
          </form>
        ) : null}

        {/* Import History Pills */}
        {imports.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {imports.slice(0, 6).map((imp) => (
              <div
                key={imp.id}
                className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-1.5 text-xs dark:border-slate-700"
              >
                <span className="font-semibold">{imp.bank_account_name ?? imp.filename}</span>
                <span className="font-mono text-[11px] text-slate-500">
                  ({imp.matched_lines}/{imp.total_lines})
                </span>
                <Badge
                  variant={
                    imp.status === "reconciled"
                      ? "emerald"
                      : imp.status === "in_progress"
                        ? "amber"
                        : "slate"
                  }
                >
                  {imp.status === "reconciled"
                    ? "تمت المطابقة"
                    : imp.status === "in_progress"
                      ? "قيد المطابقة"
                      : "مستورد"}
                </Badge>
              </div>
            ))}
          </div>
        ) : null}

        {/* Filter & Lines Table */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
            حركات كشف الحساب البنكي ({filteredLines.length})
          </p>
          <div className="flex gap-1.5 text-xs">
            {(["all", "unmatched", "matched", "excluded"] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={
                  statusFilter === st
                    ? "rounded-lg bg-brand-700 px-3 py-1 font-semibold text-white"
                    : "rounded-lg border border-slate-200 px-3 py-1 text-slate-600 hover:bg-slate-50 dark:border-slate-700"
                }
              >
                {st === "all"
                  ? "الكل"
                  : st === "unmatched"
                    ? "غير مطابقة"
                    : st === "matched"
                      ? "مطابقة"
                      : "مستبعدة"}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          {filteredLines.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">
              لا توجد حركات بنكية مستوردة لعرضها.
            </p>
          ) : (
            <table className="w-full text-start text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                  <th className="py-2 text-start">التاريخ</th>
                  <th className="py-2 text-start">البيان والمرجع</th>
                  <th className="py-2 text-end">سحب (مدين البنك)</th>
                  <th className="py-2 text-end">إيداع (دائن البنك)</th>
                  <th className="py-2 text-start">الحالة</th>
                  <th className="py-2 text-start">المطابقة مع الدفتر</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredLines.map((line) => (
                  <tr key={line.id}>
                    <td className="py-2.5 font-mono text-slate-600">
                      {line.transaction_date}
                    </td>
                    <td className="py-2.5">
                      <p className="font-medium text-slate-900 dark:text-slate-100">
                        {line.description}
                      </p>
                      {line.reference ? (
                        <p className="font-mono text-[10px] text-slate-500">
                          {line.reference}
                        </p>
                      ) : null}
                      {line.exclusion_reason ? (
                        <p className="text-[10px] text-amber-700">
                          سبب الاستبعاد: {line.exclusion_reason}
                        </p>
                      ) : null}
                    </td>
                    <td className="py-2.5 text-end font-mono tabular-nums text-rose-700">
                      {line.debit > 0 ? formatMoney(line.debit, currencyCode) : "—"}
                    </td>
                    <td className="py-2.5 text-end font-mono tabular-nums text-emerald-700">
                      {line.credit > 0 ? formatMoney(line.credit, currencyCode) : "—"}
                    </td>
                    <td className="py-2.5">
                      <Badge
                        variant={
                          line.match_status === "matched"
                            ? "emerald"
                            : line.match_status === "excluded"
                              ? "amber"
                              : "slate"
                        }
                      >
                        {line.match_status === "matched"
                          ? "مطابق"
                          : line.match_status === "excluded"
                            ? "مستبعد"
                            : "معلّق"}
                      </Badge>
                    </td>
                    <td className="py-2.5">
                      {canReconcile ? (
                        line.match_status === "unmatched" ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <select
                              value={selectedMatchTargets[line.id] ?? ""}
                              onChange={(e) =>
                                setSelectedMatchTargets((prev) => ({
                                  ...prev,
                                  [line.id]: e.target.value,
                                }))
                              }
                              className="max-w-[220px] rounded border border-slate-300 bg-white px-2 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-800"
                            >
                              <option value="">اختر سطر قيد دفتر...</option>
                              {candidateJournalLines.map((jl) => (
                                <option key={jl.id} value={jl.id}>
                                  {jl.entry_number ?? jl.entry_date} |{" "}
                                  {jl.base_debit > 0
                                    ? `+${jl.base_debit}`
                                    : `-${jl.base_credit}`}{" "}
                                  ({jl.description ?? "قيد"})
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              disabled={
                                isPending || !selectedMatchTargets[line.id]
                              }
                              onClick={() =>
                                handleLineAction(
                                  line.id,
                                  "match",
                                  selectedMatchTargets[line.id]
                                )
                              }
                              className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
                            >
                              <Check className="h-3 w-3" />
                              <span>مطابقة</span>
                            </button>
                            <button
                              type="button"
                              disabled={isPending}
                              onClick={() =>
                                handleLineAction(
                                  line.id,
                                  "exclude",
                                  undefined,
                                  "بند تسوية أو رسوم بنكية معلّقة"
                                )
                              }
                              className="inline-flex items-center gap-1 rounded border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] text-amber-800 hover:bg-amber-100"
                            >
                              <XCircle className="h-3 w-3" />
                              <span>استبعاد</span>
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => handleLineAction(line.id, "unmatch")}
                            className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-50"
                          >
                            <Link2Off className="h-3 w-3" />
                            <span>فك الربط</span>
                          </button>
                        )
                      ) : (
                        <span className="text-[11px] text-slate-400">عرض فقط</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </Card>
  );
}
