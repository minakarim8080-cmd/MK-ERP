interface BrandedPrintLetterheadProps {
  companyName: string;
  legalName?: string | null;
  documentTitle: string;
  documentNumber?: string | null;
  documentDate: string;
  statusLabel?: string | null;
  partyLabel?: string | null;
  branchLabel?: string | null;
}

export function BrandedPrintLetterhead({
  companyName,
  legalName,
  documentTitle,
  documentNumber,
  documentDate,
  statusLabel,
  partyLabel,
  branchLabel,
}: BrandedPrintLetterheadProps) {
  return (
    <div className="print-only print-break-avoid mb-5 rounded-xl border-2 border-slate-800 p-4 text-slate-900">
      <div className="flex items-start justify-between gap-4 border-b border-slate-300 pb-3">
        <div>
          <p className="text-lg font-extrabold tracking-tight">{companyName}</p>
          {legalName ? (
            <p className="text-xs text-slate-600">{legalName}</p>
          ) : null}
          {branchLabel ? (
            <p className="mt-0.5 text-xs text-slate-600">الفرع: {branchLabel}</p>
          ) : null}
        </div>
        <div className="text-end">
          <p className="text-base font-bold text-slate-900">{documentTitle}</p>
          <p className="mt-0.5 font-mono text-sm font-bold">
            {documentNumber || "مسودة غير مرحّلة"}
          </p>
          <p className="mt-0.5 text-xs text-slate-600">
            التاريخ: <span className="font-mono">{documentDate}</span>
            {statusLabel ? ` • الحالة: ${statusLabel}` : ""}
          </p>
        </div>
      </div>
      {partyLabel ? (
        <div className="mt-2.5 text-xs text-slate-700">
          <span className="font-semibold">الطرف / البيان:</span> {partyLabel}
        </div>
      ) : null}
    </div>
  );
}

export function BrandedPrintFooter({ companyName }: { companyName: string }) {
  return (
    <div className="print-only print-break-avoid mt-8 border-t border-slate-300 pt-4 text-xs text-slate-700">
      <div className="grid grid-cols-3 gap-6 text-center">
        <div>
          <p className="font-semibold">أُعد بواسطة</p>
          <div className="mt-8 border-b border-dashed border-slate-400" />
        </div>
        <div>
          <p className="font-semibold">المراجعة المالية</p>
          <div className="mt-8 border-b border-dashed border-slate-400" />
        </div>
        <div>
          <p className="font-semibold">الاعتماد والختم</p>
          <div className="mt-8 border-b border-dashed border-slate-400" />
        </div>
      </div>
      <p className="mt-4 text-center text-[10px] text-slate-500">
        صادر إلكترونيًا عبر منصة MK ERP — {companyName}
      </p>
    </div>
  );
}
