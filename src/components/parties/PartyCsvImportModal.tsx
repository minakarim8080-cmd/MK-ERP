"use client";

import { useState, useTransition } from "react";
import { AlertTriangle, CheckCircle2, FileSpreadsheet, Upload, X } from "lucide-react";
import { validateAndImportPartiesCsvAction } from "@/app/actions/phase4-operations";
import { Badge } from "@/components/ui/Badge";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import type {
  PartyCsvImportRow,
  PartyCsvImportValidationResult,
  PartyType,
} from "@/types";

interface PartyCsvImportModalProps {
  partyType: PartyType;
}

const SAMPLE_CSV =
  "code,name_ar,name_en,phone,tax_registration_number,credit_limit,payment_terms_days,opening_balance\n" +
  "NEW-001,شركة النور للتجارة,Al Noor Trading,01012345678,123456789,50000,30,0";

function parseCsvText(raw: string): PartyCsvImportRow[] {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const splitLine = (line: string) => {
    const out: string[] = [];
    let cur = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === "," && !inQuotes) {
        out.push(cur.trim());
        cur = "";
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  const headers = splitLine(lines[0]).map((h) => h.toLowerCase());
  const rows: PartyCsvImportRow[] = [];

  for (let idx = 1; idx < lines.length; idx++) {
    const cols = splitLine(lines[idx]);
    const rec: Record<string, string> = {};
    headers.forEach((h, cIdx) => {
      rec[h] = cols[cIdx] ?? "";
    });
    rows.push({
      row_number: idx + 1,
      code: rec.code ?? "",
      name_ar: rec.name_ar ?? "",
      name_en: rec.name_en ?? "",
      phone: rec.phone ?? "",
      email: rec.email ?? "",
      tax_registration_number: rec.tax_registration_number ?? rec.trn ?? "",
      credit_limit: rec.credit_limit ?? "0",
      payment_terms_days: rec.payment_terms_days ?? "30",
      opening_balance: rec.opening_balance ?? "0",
    });
  }
  return rows;
}

export function PartyCsvImportModal({ partyType }: PartyCsvImportModalProps) {
  const { pushToast } = useUiPreferences();
  const [open, setOpen] = useState(false);
  const [csvText, setCsvText] = useState(SAMPLE_CSV);
  const [preview, setPreview] = useState<PartyCsvImportValidationResult | null>(null);
  const [isPending, startTransition] = useTransition();

  const label = partyType === "customer" ? "العملاء" : "الموردين";

  const handleFileUpload = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setCsvText(String(reader.result ?? ""));
      setPreview(null);
    };
    reader.readAsText(file);
  };

  const runValidation = (dryRun: boolean) => {
    const rows = parseCsvText(csvText);
    if (rows.length === 0) {
      pushToast({
        title: "ملف غير مكتمل",
        description: "تأكد من وجود صف العناوين وصف بيانات واحد على الأقل.",
        variant: "error",
      });
      return;
    }

    startTransition(async () => {
      const res = await validateAndImportPartiesCsvAction({
        partyType,
        rows,
        dryRun,
      });
      if (res.status === "error") {
        pushToast({
          title: "تعذّر الفحص/الاستيراد",
          description: res.message,
          variant: "error",
        });
        return;
      }
      if (res.data) {
        setPreview(res.data);
      }
      pushToast({
        title: dryRun ? "نتيجة الفحص الأولي" : "تم الاستيراد بنجاح",
        description: res.message,
        variant: res.data && res.data.error_rows > 0 ? "warning" : "success",
      });
      if (!dryRun && res.data && res.data.error_rows === 0 && res.data.inserted_count > 0) {
        setOpen(false);
      }
    });
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
      >
        <Upload className="h-3.5 w-3.5" />
        <span>استيراد CSV</span>
      </button>

      {open ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-2xl rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="h-5 w-5 text-brand-700 dark:text-brand-300" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    استيراد {label} عبر CSV مع التحقق المحاسبي والضريبي
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    يفحص تكرار الرقم الضريبي (9 أرقام مصرية)، تكرار الكود، ويرفض أي رصيد افتتاحي غير مستندي.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200">
                  <Upload className="h-3.5 w-3.5" />
                  <span>اختر ملف CSV</span>
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    className="hidden"
                    onChange={(e) => handleFileUpload(e.target.files?.[0])}
                  />
                </label>
                <span className="font-mono text-[10px] text-slate-400" dir="ltr">
                  code,name_ar,name_en,phone,tax_registration_number,credit_limit,payment_terms_days,opening_balance
                </span>
              </div>

              <textarea
                rows={6}
                dir="ltr"
                value={csvText}
                onChange={(e) => {
                  setCsvText(e.target.value);
                  setPreview(null);
                }}
                className="w-full rounded-xl border border-slate-300 p-3 text-left font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
              />

              {preview ? (
                <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-800/50">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="brand">إجمالي: {preview.total_rows}</Badge>
                    <Badge variant="emerald">صالح: {preview.valid_rows}</Badge>
                    <Badge variant={preview.error_rows > 0 ? "rose" : "slate"}>
                      أخطاء: {preview.error_rows}
                    </Badge>
                  </div>

                  {preview.errors.length > 0 ? (
                    <div className="max-h-36 space-y-1 overflow-y-auto pt-1">
                      {preview.errors.map((err, i) => (
                        <div
                          key={`${err.row_number}-${i}`}
                          className="flex items-start gap-1.5 rounded-lg bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-800 dark:bg-rose-950/40 dark:text-rose-200"
                        >
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          <span>
                            صف {err.row_number} ({err.code || "—"}): {err.error}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300">
                      <CheckCircle2 className="h-4 w-4" />
                      <span>جميع الصفوف صالحة وجاهزة للحفظ النهائي.</span>
                    </div>
                  )}
                </div>
              ) : null}

              <div className="flex flex-wrap justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => runValidation(true)}
                  className="rounded-lg border border-brand-300 bg-brand-50 px-4 py-2 text-xs font-semibold text-brand-800 hover:bg-brand-100 disabled:opacity-50"
                >
                  {isPending ? "جاري الفحص..." : "فحص ومراجعة (Dry Run)"}
                </button>
                <button
                  type="button"
                  disabled={isPending || !preview || preview.valid_rows === 0 || preview.error_rows > 0}
                  onClick={() => runValidation(false)}
                  className="rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
                >
                  تأكيد وحفظ البيانات الصالحة
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
