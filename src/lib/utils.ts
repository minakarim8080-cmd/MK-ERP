/**
 * Joins conditional class names cleanly without external dependencies.
 */
export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(" ");
}

/**
 * Formats currency values in Egyptian Pounds (EGP) with Arabic locale and clear tabular layout.
 */
export function formatCurrency(amount: number): string {
  return `${new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount)} ج.م`;
}

/**
 * Formats integer counts consistently for accounting tables and KPI cards.
 */
export function formatNumber(value: number): string {
  return new Intl.NumberFormat("en-US").format(value);
}
