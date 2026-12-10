/**
 * Formats monetary amounts consistently with 2 decimal places and tabular alignment.
 * Authoritative financial calculations are always executed in PostgreSQL NUMERIC(18,4).
 */
export function formatMoney(
  value: number | string | null | undefined,
  currencyCode = "EGP"
): string {
  const num = typeof value === "string" ? Number(value) : (value ?? 0);
  const safe = Number.isFinite(num) ? num : 0;
  return `${new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe)} ${currencyCode}`;
}

export function formatAmountOnly(value: number | string | null | undefined): string {
  const num = typeof value === "string" ? Number(value) : (value ?? 0);
  const safe = Number.isFinite(num) ? num : 0;
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe);
}

/**
 * Scales a decimal string/number to integer ten-thousandths (10^4)
 * for exact client-side running debit/credit comparison without float drift.
 */
export function toScaledUnits(value: string | number): number {
  const num = typeof value === "number" ? value : Number(String(value).trim());
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.round(num * 10000);
}

export function fromScaledUnits(scaled: number): number {
  return scaled / 10000;
}

export const ACCOUNT_TYPE_LABELS: Record<string, string> = {
  asset: "الأصول",
  liability: "الالتزامات",
  equity: "حقوق الملكية",
  revenue: "الإيرادات",
  expense: "المصروفات",
};

export const JOURNAL_STATUS_LABELS: Record<
  string,
  { label: string; variant: "slate" | "emerald" | "amber" | "rose" }
> = {
  draft: { label: "مسودة", variant: "slate" },
  posted: { label: "مرحّل", variant: "emerald" },
  reversed: { label: "معكوس", variant: "amber" },
};

export const FISCAL_STATUS_LABELS: Record<
  string,
  { label: string; variant: "emerald" | "amber" | "rose" }
> = {
  open: { label: "مفتوحة", variant: "emerald" },
  closed: { label: "مغلقة", variant: "amber" },
  locked: { label: "مقفلة نهائيًا", variant: "rose" },
};
