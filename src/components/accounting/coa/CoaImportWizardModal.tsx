"use client";

import { useMemo, useState, useTransition } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
  X,
  XCircle,
} from "lucide-react";
import { importCoaBatchAction } from "@/app/actions/accounting";
import { Badge } from "@/components/ui/Badge";
import { COA_IMAGE_SOURCE_ROWS } from "@/lib/accounting/coa-source-dataset";
import {
  buildValidationErrorReportCsv,
  parseCoaCsvText,
  validateCoaImportRows,
} from "@/lib/accounting/coa-validator";
import type {
  AccountRecord,
  CoaValidationReport,
  RawCoaImportRow,
  ValidatedCoaRow,
} from "@/types";

interface CoaImportWizardModalProps {
  open: boolean;
  existingAccounts: AccountRecord[];
  onClose: () => void;
}

type WizardStep = "source" | "map" | "preview" | "summary";
type RowFilter = "all" | "valid" | "warning" | "error" | "exists";

const TARGET_FIELDS = [
  { key: "account_code", label: "كود الحساب *", required: true },
  { key: "account_name_ar", label: "الاسم بالعربية *", required: true },
  { key: "account_name_en", label: "الاسم بالإنجليزية", required: false },
  { key: "raw_nature", label: "الطبيعة (مدين/دائن)", required: false },
  { key: "raw_statement", label: "القائمة المالية", required: false },
  { key: "raw_level", label: "المستوى", required: false },
  { key: "raw_type", label: "النوع (رئيسي/فرعي)", required: false },
  { key: "parent_code", label: "كود الحساب الأب", required: false },
  { key: "main_tab", label: "التبويب الرئيسي", required: false },
  { key: "sub_tab", label: "التبويب بالقائمة", required: false },
] as const;

export function CoaImportWizardModal({
  open,
  existingAccounts,
  onClose,
}: CoaImportWizardModalProps) {
  const [step, setStep] = useState<WizardStep>("source");
  const [sourceLabel, setSourceLabel] = useState("coa_images_8pages");
  const [csvHeaders, setCsvHeaders] = useState<string[]>([]);
  const [csvRecords, setCsvRecords] = useState<Array<Record<string, string>>>([]);
  const [colMap, setColMap] = useState<Record<string, string>>({});

  const [rawRows, setRawRows] = useState<RawCoaImportRow[]>([]);
  const [excludedIds, setExcludedIds] = useState<Set<string>>(new Set());
  const [rowFilter, setRowFilter] = useState<RowFilter>("all");
  const [page, setPage] = useState(1);

  const [isImporting, startImport] = useTransition();
  const [importSummary, setImportSummary] = useState<{
    status: "success" | "error";
    message: string;
    insertedCount: number;
    skippedCount: number;
    errorCount: number;
    errors: Array<{ account_code: string; error: string }>;
  } | null>(null);

  const existingCodes = useMemo(
    () => new Set(existingAccounts.map((a) => a.account_code.trim())),
    [existingAccounts]
  );

  const report: CoaValidationReport | null = useMemo(() => {
    if (rawRows.length === 0) return null;
    const base = validateCoaImportRows(rawRows, existingCodes);
    return {
      ...base,
      rows: base.rows.map((r) => ({
        ...r,
        excluded: excludedIds.has(r.row_id),
      })),
    };
  }, [rawRows, existingCodes, excludedIds]);

  if (!open) return null;

  const loadEightImageDataset = () => {
    setSourceLabel("coa_images_8pages");
    const cloned = COA_IMAGE_SOURCE_ROWS.map((r) => ({ ...r }));
    const initialReport = validateCoaImportRows(cloned, existingCodes);
    // Exclude error rows automatically by default so valid rows aren't blocked
    const autoExcluded = new Set(
      initialReport.rows.filter((r) => r.severity === "error").map((r) => r.row_id)
    );
    setRawRows(cloned);
    setExcludedIds(autoExcluded);
    setRowFilter("all");
    setPage(1);
    setImportSummary(null);
    setStep("preview");
  };

  const handleFileChange = async (file: File | null) => {
    if (!file) return;
    const text = await file.text();
    const parsed = parseCoaCsvText(text);
    setSourceLabel(file.name);
    setCsvHeaders(parsed.headers);
    setCsvRecords(parsed.records);

    // Best-effort auto mapping
    const autoMap: Record<string, string> = {};
    for (const field of TARGET_FIELDS) {
      const match = parsed.headers.find((h) => {
        const lower = h.toLowerCase();
        if (field.key === "account_code") {
          return lower.includes("code") || lower.includes("رقم") || lower.includes("كود");
        }
        if (field.key === "account_name_ar") {
          return lower.includes("name_ar") || lower.includes("اسم الحساب");
        }
        if (field.key === "account_name_en") {
          return lower.includes("name_en") || lower.includes("english");
        }
        if (field.key === "raw_nature") {
          return lower.includes("nature") || lower.includes("طبيعة");
        }
        if (field.key === "raw_statement") {
          return lower.includes("statement") || lower.includes("قائمة");
        }
        if (field.key === "raw_level") {
          return lower.includes("level") || lower.includes("مستوي") || lower.includes("مستوى");
        }
        if (field.key === "raw_type") {
          return lower.includes("type") || lower.includes("نوع");
        }
        if (field.key === "parent_code") {
          return lower.includes("parent") || lower.includes("اب") || lower.includes("أب");
        }
        if (field.key === "main_tab") {
          return lower.includes("main_tab") || lower.includes("التبويب الرئيسي");
        }
        if (field.key === "sub_tab") {
          return lower.includes("sub_tab") || lower.includes("التبويب بالقائمة");
        }
        return false;
      });
      if (match) autoMap[field.key] = match;
    }
    setColMap(autoMap);
    setStep("map");
  };

  const applyMappingAndValidate = () => {
    const mapped: RawCoaImportRow[] = csvRecords.map((rec, idx) => ({
      row_id: `csv-r${idx + 1}`,
      account_code: colMap.account_code ? rec[colMap.account_code] ?? "" : "",
      account_name_ar: colMap.account_name_ar ? rec[colMap.account_name_ar] ?? "" : "",
      account_name_en: colMap.account_name_en ? rec[colMap.account_name_en] ?? "" : "",
      raw_nature: colMap.raw_nature ? rec[colMap.raw_nature] ?? "" : "",
      raw_statement: colMap.raw_statement ? rec[colMap.raw_statement] ?? "" : "",
      raw_level: colMap.raw_level ? rec[colMap.raw_level] ?? "1" : "1",
      raw_type: colMap.raw_type ? rec[colMap.raw_type] ?? "" : "",
      parent_code: colMap.parent_code ? rec[colMap.parent_code] || null : null,
      main_tab: colMap.main_tab ? rec[colMap.main_tab] ?? "" : "",
      sub_tab: colMap.sub_tab ? rec[colMap.sub_tab] ?? "" : "",
      source_page: 1,
      source_row: idx + 1,
    }));

    const initialReport = validateCoaImportRows(mapped, existingCodes, []);
    const autoExcluded = new Set(
      initialReport.rows.filter((r) => r.severity === "error").map((r) => r.row_id)
    );
    setRawRows(mapped);
    setExcludedIds(autoExcluded);
    setRowFilter("all");
    setPage(1);
    setImportSummary(null);
    setStep("preview");
  };

  const updateRawCell = (
    rowId: string,
    field: keyof RawCoaImportRow,
    value: string
  ) => {
    setRawRows((prev) =>
      prev.map((r) =>
        r.row_id === rowId
          ? {
              ...r,
              [field]: field === "parent_code" ? value.trim() || null : value,
            }
          : r
      )
    );
  };

  const toggleExcluded = (rowId: string) => {
    setExcludedIds((prev) => {
      const next = new Set(prev);
      if (next.has(rowId)) next.delete(rowId);
      else next.add(rowId);
      return next;
    });
  };

  const downloadValidationReport = () => {
    if (!report) return;
    const csv = buildValidationErrorReportCsv(report);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "mk-erp-coa-validation-report.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const filteredRows: ValidatedCoaRow[] = report
    ? report.rows.filter((r) => {
        if (rowFilter === "valid") return r.severity === "valid";
        if (rowFilter === "warning") return r.severity === "warning" || r.is_uncertain;
        if (rowFilter === "error") return r.severity === "error" || r.is_duplicate;
        if (rowFilter === "exists") return r.already_exists;
        return true;
      })
    : [];

  const pageSize = 20;
  const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageRows = filteredRows.slice(
    (safePage - 1) * pageSize,
    safePage * pageSize
  );

  const readyRows = report
    ? report.rows.filter((r) => !r.excluded && r.severity !== "error")
    : [];
  const blockingIncludedErrors = report
    ? report.rows.filter((r) => !r.excluded && r.severity === "error").length
    : 0;

  const handleConfirmImport = () => {
    if (!report || readyRows.length === 0 || blockingIncludedErrors > 0) return;
    startImport(async () => {
      const res = await importCoaBatchAction(
        report.rows.filter((r) => !r.excluded),
        sourceLabel
      );
      setImportSummary(res);
      setStep("summary");
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="coa-import-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div
        className="fixed inset-0 bg-slate-950/60 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />

      <div className="relative z-10 flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
              <FileSpreadsheet className="h-4 w-4" />
            </span>
            <div>
              <h2
                id="coa-import-title"
                className="text-base font-bold text-slate-900 dark:text-slate-100"
              >
                معالج استيراد وتدقيق شجرة الحسابات (COA Import Wizard)
              </h2>
              <p className="text-xs text-slate-500">
                فحص التكرارات والتعارضات والصفوف غير المؤكدة قبل الحفظ — قابل
                للتكرار دون إنشاء حسابات مكررة
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-6">
          {step === "source" ? (
            <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
              <div className="rounded-2xl border border-indigo-200 bg-indigo-50/40 p-6 dark:border-indigo-900 dark:bg-indigo-950/20">
                <Badge variant="brand">المصدر المرفق (8 صفحات)</Badge>
                <h3 className="mt-3 text-base font-bold text-slate-900 dark:text-slate-100">
                  استيراد الدليل المحاسبي المستخرج من الصور الثماني
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  يحتوي على جميع الحسابات المستخرجة حرفيًا من الصفحات 1 إلى 8
                  ({COA_IMAGE_SOURCE_ROWS.length} سجلًا) مع فحص فوري للأكواد
                  المكررة والصفوف الناقصة والتصنيفات قبل السماح بالحفظ.
                </p>
                <button
                  type="button"
                  onClick={loadEightImageDataset}
                  className="mt-5 inline-flex items-center gap-2 rounded-lg bg-indigo-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-indigo-800"
                >
                  <FileSpreadsheet className="h-4 w-4" />
                  <span>تحميل وفحص دليل الصور (8 صفحات)</span>
                </button>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-slate-50/50 p-6 dark:border-slate-800 dark:bg-slate-800/30">
                <Badge variant="slate">ملف CSV / Excel CSV</Badge>
                <h3 className="mt-3 text-base font-bold text-slate-900 dark:text-slate-100">
                  رفع ملف CSV مخصص وربط الأعمدة
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  ارفع ملف CSV بترميز UTF-8 يحتوي على شجرة حساباتك، ثم طابق
                  أعمدة الملف مع حقول MK ERP وافحصها قبل الاستيراد.
                </p>
                <label className="mt-5 inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                  <Upload className="h-4 w-4" />
                  <span>اختيار ملف CSV</span>
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    className="hidden"
                    onChange={(e) =>
                      handleFileChange(e.target.files?.[0] ?? null)
                    }
                  />
                </label>
              </div>
            </div>
          ) : null}

          {step === "map" ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    مطابقة أعمدة الملف ({sourceLabel}) — {csvRecords.length} سطر
                  </h3>
                  <p className="text-xs text-slate-500">
                    اختر العمود المقابل لكل حقل من حقول شجرة حسابات MK ERP
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setStep("source")}
                  className="text-xs font-semibold text-slate-600 hover:underline"
                >
                  تغيير المصدر
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {TARGET_FIELDS.map((field) => (
                  <div
                    key={field.key}
                    className="rounded-xl border border-slate-200 p-3 dark:border-slate-800"
                  >
                    <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      {field.label}
                    </label>
                    <select
                      value={colMap[field.key] ?? ""}
                      onChange={(e) =>
                        setColMap((prev) => ({
                          ...prev,
                          [field.key]: e.target.value,
                        }))
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                    >
                      <option value="">— تجاهل —</option>
                      {csvHeaders.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={applyMappingAndValidate}
                  className="rounded-lg bg-brand-700 px-5 py-2 text-xs font-semibold text-white hover:bg-brand-800"
                >
                  معاينة والتحقق من الصحة
                </button>
              </div>
            </div>
          ) : null}

          {step === "preview" && report ? (
            <div className="space-y-4">
              {/* Validation KPI Strip */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                  <p className="text-[11px] text-slate-500">إجمالي المستخرج</p>
                  <p className="mt-1 text-lg font-bold tabular-nums">
                    {report.totalExtracted}
                  </p>
                </div>
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 dark:border-emerald-900 dark:bg-emerald-950/20">
                  <p className="text-[11px] text-emerald-700">صالح للاستيراد</p>
                  <p className="mt-1 text-lg font-bold text-emerald-800 tabular-nums dark:text-emerald-300">
                    {readyRows.length}
                  </p>
                </div>
                <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-3 dark:border-rose-900 dark:bg-rose-950/20">
                  <p className="text-[11px] text-rose-700">أكواد متصادمة (مكررة)</p>
                  <p className="mt-1 text-lg font-bold text-rose-800 tabular-nums dark:text-rose-300">
                    {report.duplicateCodeCount}
                  </p>
                </div>
                <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3 dark:border-amber-900 dark:bg-amber-950/20">
                  <p className="text-[11px] text-amber-700">تحتاج مراجعة/غير مؤكدة</p>
                  <p className="mt-1 text-lg font-bold text-amber-800 tabular-nums dark:text-amber-300">
                    {report.uncertainCount}
                  </p>
                </div>
                <div className="rounded-xl border border-rose-200 p-3 dark:border-rose-900">
                  <p className="text-[11px] text-slate-500">إجمالي الصفوف بأخطاء</p>
                  <p className="mt-1 text-lg font-bold text-rose-700 tabular-nums">
                    {report.errorCount}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                  <p className="text-[11px] text-slate-500">موجود مسبقًا</p>
                  <p className="mt-1 text-lg font-bold tabular-nums">
                    {report.alreadyExistsCount}
                  </p>
                </div>
              </div>

              {report.missingSections.length > 0 ? (
                <details className="rounded-xl border border-amber-200 bg-amber-50/60 p-3.5 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/25 dark:text-amber-200">
                  <summary className="cursor-pointer font-bold">
                    تقرير الفجوات والتعارضات الهيكلية المكتشفة في المصدر (
                    {report.missingSections.length} ملاحظات)
                  </summary>
                  <ul className="mt-2 list-disc space-y-1 pr-5 text-[11px]">
                    {report.missingSections.map((m, idx) => (
                      <li key={idx}>{m}</li>
                    ))}
                  </ul>
                </details>
              ) : null}

              {/* Filter & Report Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { key: "all", label: `الكل (${report.totalExtracted})` },
                      { key: "valid", label: `سليم (${report.validCount})` },
                      { key: "warning", label: `تحذيرات (${report.warningCount})` },
                      { key: "error", label: `أخطاء وتكرارات (${report.errorCount})` },
                      { key: "exists", label: `موجود (${report.alreadyExistsCount})` },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => {
                        setRowFilter(tab.key);
                        setPage(1);
                      }}
                      className={
                        rowFilter === tab.key
                          ? "rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white"
                          : "rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      }
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={downloadValidationReport}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>تنزيل تقرير الأخطاء (CSV)</span>
                </button>
              </div>

              {/* Editable Preview Table */}
              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                <table className="w-full min-w-[920px] border-collapse text-right text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
                      <th className="px-3 py-2.5">استبعاد</th>
                      <th className="px-3 py-2.5">المصدر</th>
                      <th className="px-3 py-2.5">الحالة</th>
                      <th className="px-3 py-2.5">الكود (نصي)</th>
                      <th className="px-3 py-2.5">الأب</th>
                      <th className="px-3 py-2.5">اسم الحساب</th>
                      <th className="px-3 py-2.5">النوع</th>
                      <th className="px-3 py-2.5">الطبيعة</th>
                      <th className="px-3 py-2.5">ملاحظات التدقيق</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {pageRows.map((row) => (
                      <tr
                        key={row.row_id}
                        className={
                          row.excluded
                            ? "bg-slate-50/70 opacity-60 dark:bg-slate-900"
                            : row.severity === "error"
                              ? "bg-rose-50/50 dark:bg-rose-950/20"
                              : row.severity === "warning"
                                ? "bg-amber-50/40 dark:bg-amber-950/15"
                                : ""
                        }
                      >
                        <td className="px-3 py-2">
                          <input
                            type="checkbox"
                            aria-label={`استبعاد ${row.account_code}`}
                            checked={row.excluded}
                            onChange={() => toggleExcluded(row.row_id)}
                            className="h-4 w-4 rounded border-slate-300"
                          />
                        </td>
                        <td className="px-3 py-2 font-mono text-[11px] text-slate-500">
                          {row.source_reference}
                        </td>
                        <td className="px-3 py-2">
                          {row.severity === "error" ? (
                            <Badge variant="rose">خطأ</Badge>
                          ) : row.severity === "warning" ? (
                            <Badge variant="amber">مراجعة</Badge>
                          ) : (
                            <Badge variant="emerald">سليم</Badge>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          <input
                            type="text"
                            dir="ltr"
                            value={row.account_code}
                            onChange={(e) =>
                              updateRawCell(row.row_id, "account_code", e.target.value)
                            }
                            className="w-24 rounded border border-slate-300 bg-white px-2 py-1 text-left font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                          />
                        </td>
                        <td className="px-3 py-2">
                          <input
                            type="text"
                            dir="ltr"
                            value={row.parent_code ?? ""}
                            onChange={(e) =>
                              updateRawCell(row.row_id, "parent_code", e.target.value)
                            }
                            className="w-20 rounded border border-slate-300 bg-white px-2 py-1 text-left font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                          />
                        </td>
                        <td className="px-3 py-2">
                          <input
                            type="text"
                            value={row.account_name_ar}
                            onChange={(e) =>
                              updateRawCell(row.row_id, "account_name_ar", e.target.value)
                            }
                            className="w-48 rounded border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-800"
                          />
                        </td>
                        <td className="px-3 py-2">
                          <select
                            value={row.is_postable ? "فرعي" : "رئيسي"}
                            onChange={(e) =>
                              updateRawCell(row.row_id, "raw_type", e.target.value)
                            }
                            className="rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-800"
                          >
                            <option value="رئيسي">رئيسي</option>
                            <option value="فرعي">فرعي</option>
                          </select>
                        </td>
                        <td className="px-3 py-2">
                          <select
                            value={row.normal_balance === "debit" ? "مدين" : "دائن"}
                            onChange={(e) =>
                              updateRawCell(row.row_id, "raw_nature", e.target.value)
                            }
                            className="rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-800"
                          >
                            <option value="مدين">مدين</option>
                            <option value="دائن">دائن</option>
                          </select>
                        </td>
                        <td className="max-w-xs px-3 py-2 text-[11px] text-slate-600 dark:text-slate-300">
                          {row.issues.length > 0 ? row.issues.join(" • ") : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Pagination */}
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span>
                  صفحة {safePage} من {totalPages} ({filteredRows.length} سجل)
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="rounded-lg border border-slate-200 px-3 py-1 disabled:opacity-40"
                  >
                    السابق
                  </button>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="rounded-lg border border-slate-200 px-3 py-1 disabled:opacity-40"
                  >
                    التالي
                  </button>
                </div>
              </div>
            </div>
          ) : null}

          {step === "summary" && importSummary ? (
            <div className="mx-auto max-w-xl space-y-4 py-6 text-center">
              {importSummary.status === "success" ? (
                <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" />
              ) : (
                <XCircle className="mx-auto h-12 w-12 text-rose-600" />
              )}
              <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                {importSummary.status === "success"
                  ? "ملخص عملية استيراد شجرة الحسابات"
                  : "تعذّر إتمام الاستيراد"}
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                {importSummary.message}
              </p>

              <div className="grid grid-cols-3 gap-3 text-center">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
                  <p className="text-xs text-emerald-700">تم استيراده</p>
                  <p className="mt-1 text-xl font-bold text-emerald-900">
                    {importSummary.insertedCount}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p className="text-xs text-slate-600">موجود وتخطي</p>
                  <p className="mt-1 text-xl font-bold text-slate-900">
                    {importSummary.skippedCount}
                  </p>
                </div>
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-3">
                  <p className="text-xs text-rose-700">أخطاء</p>
                  <p className="mt-1 text-xl font-bold text-rose-900">
                    {importSummary.errorCount}
                  </p>
                </div>
              </div>

              {importSummary.errors.length > 0 ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-right text-xs text-rose-800">
                  <p className="mb-1 font-bold">تفاصيل الأخطاء:</p>
                  <ul className="space-y-1 font-mono text-[11px]">
                    {importSummary.errors.map((e, i) => (
                      <li key={i}>
                        {e.account_code}: {e.error}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        {/* Modal Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-6 py-4 dark:border-slate-800">
          {step === "preview" ? (
            <>
              <div className="flex items-center gap-2 text-xs">
                {blockingIncludedErrors > 0 ? (
                  <span className="flex items-center gap-1.5 font-semibold text-rose-600">
                    <AlertTriangle className="h-4 w-4" />
                    يوجد {blockingIncludedErrors} صف خطأ غير مستبعد — صحّحه أو استبعده
                    للمتابعة
                  </span>
                ) : (
                  <span className="text-slate-600 dark:text-slate-300">
                    جاهز لاستيراد <strong>{readyRows.length}</strong> حساب دون
                    السماح بتكرار الأكواد
                  </span>
                )}
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setStep("source")}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
                >
                  رجوع
                </button>
                <button
                  type="button"
                  disabled={
                    isImporting ||
                    readyRows.length === 0 ||
                    blockingIncludedErrors > 0
                  }
                  onClick={handleConfirmImport}
                  className="rounded-lg bg-emerald-700 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                >
                  {isImporting
                    ? "جاري الحفظ والتدقيق..."
                    : `تأكيد واستيراد (${readyRows.length}) حساب`}
                </button>
              </div>
            </>
          ) : (
            <div className="flex w-full justify-end">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white dark:bg-brand-700"
              >
                إغلاق
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
