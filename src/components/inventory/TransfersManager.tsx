"use client";

import Link from "next/link";
import { useActionState, useEffect } from "react";
import { ArrowLeftRight } from "lucide-react";
import {
  postStockTransferAction,
  type InventoryActionState,
} from "@/app/actions/inventory";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import { formatAmountOnly, formatMoney } from "@/lib/accounting/format";
import type {
  InventoryMovementRecord,
  ItemRecord,
  WarehouseRecord,
} from "@/types";

const INITIAL_STATE: InventoryActionState = { status: "idle", message: null };

const MOVEMENT_LABELS: Record<
  string,
  { label: string; variant: "emerald" | "rose" | "brand" | "amber" | "slate" }
> = {
  opening_stock: { label: "رصيد افتتاحي", variant: "brand" },
  purchase_receipt: { label: "استلام مشتريات", variant: "emerald" },
  sales_issue: { label: "صرف مبيعات", variant: "rose" },
  sales_return: { label: "مرتجع مبيعات", variant: "emerald" },
  purchase_return: { label: "مرتجع مشتريات", variant: "amber" },
  transfer_out: { label: "تحويل صادر", variant: "amber" },
  transfer_in: { label: "تحويل وارد", variant: "brand" },
  adjustment_in: { label: "تسوية زيادة", variant: "emerald" },
  adjustment_out: { label: "تسوية عجز", variant: "rose" },
};

interface TransfersManagerProps {
  warehouses: WarehouseRecord[];
  items: ItemRecord[];
  movements: InventoryMovementRecord[];
  currencyCode: string;
  canPostMovements: boolean;
}

export function TransfersManager({
  warehouses,
  items,
  movements,
  currencyCode,
  canPostMovements,
}: TransfersManagerProps) {
  const { pushToast } = useUiPreferences();
  const [state, action, pending] = useActionState(
    postStockTransferAction,
    INITIAL_STATE
  );
  const today = new Date().toISOString().slice(0, 10);

  useEffect(() => {
    if (state.status !== "idle" && state.message) {
      pushToast({
        title: state.status === "success" ? "تم التحويل المخزني" : "تعذّر التحويل",
        description: state.message,
        variant: state.status === "success" ? "success" : "error",
      });
    }
  }, [state, pushToast]);

  const stockedItems = items.filter((i) => i.is_active && i.item_type === "stocked");
  const activeWarehouses = warehouses.filter((w) => w.is_active);

  const columns: DataTableColumn<InventoryMovementRecord>[] = [
    {
      id: "date",
      header: "التاريخ / الرقم",
      accessor: (r) => `${r.movement_date} ${r.movement_number}`,
      sortable: true,
      render: (r) => (
        <div>
          <p className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
            {r.movement_date}
          </p>
          <p className="font-mono text-[10px] text-slate-500">{r.movement_number}</p>
        </div>
      ),
    },
    {
      id: "type",
      header: "نوع الحركة",
      accessor: (r) => MOVEMENT_LABELS[r.movement_type]?.label ?? r.movement_type,
      render: (r) => {
        const meta = MOVEMENT_LABELS[r.movement_type] ?? {
          label: r.movement_type,
          variant: "slate" as const,
        };
        return <Badge variant={meta.variant}>{meta.label}</Badge>;
      },
    },
    {
      id: "item",
      header: "الصنف",
      accessor: (r) => `${r.item_sku} ${r.item_name_ar}`,
      sortable: true,
      render: (r) => (
        <div>
          <p className="text-xs font-medium text-slate-900 dark:text-slate-100">
            {r.item_name_ar}
          </p>
          <p className="font-mono text-[10px] text-slate-500">{r.item_sku}</p>
        </div>
      ),
    },
    {
      id: "warehouse",
      header: "المستودع",
      accessor: (r) => r.warehouse_name_ar,
      sortable: true,
    },
    {
      id: "qty",
      header: "وارد / منصرف",
      accessor: (r) => r.qty_in - r.qty_out,
      align: "end",
      render: (r) =>
        r.qty_in > 0 ? (
          <span className="font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400">
            +{formatAmountOnly(r.qty_in)}
          </span>
        ) : (
          <span className="font-mono text-xs font-semibold text-rose-700 dark:text-rose-400">
            -{formatAmountOnly(r.qty_out)}
          </span>
        ),
    },
    {
      id: "unit_cost",
      header: "تكلفة الوحدة (WAC)",
      accessor: (r) => r.unit_cost,
      align: "end",
      render: (r) => (
        <span className="font-mono text-xs tabular-nums">
          {formatMoney(r.unit_cost, currencyCode)}
        </span>
      ),
    },
    {
      id: "balance_after",
      header: "الرصيد بعد الحركة",
      accessor: (r) => r.balance_qty_after,
      align: "end",
      render: (r) => (
        <span className="font-mono text-xs font-semibold tabular-nums">
          {formatAmountOnly(r.balance_qty_after)}
        </span>
      ),
    },
    {
      id: "journal",
      header: "القيد",
      accessor: (r) => r.journal_entry_id ?? "",
      render: (r) =>
        r.journal_entry_id ? (
          <Link
            href={`/accounting/journals/${r.journal_entry_id}`}
            className="text-xs font-semibold text-brand-700 hover:underline dark:text-brand-300"
          >
            عرض القيد
          </Link>
        ) : (
          <span className="text-xs text-slate-400">—</span>
        ),
    },
  ];

  return (
    <div className="space-y-6">
      {canPostMovements ? (
        <Card>
          <div className="mb-4 flex items-center gap-2">
            <ArrowLeftRight className="h-4 w-4 text-brand-600" />
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                تحويل مخزني بين المستودعات / الفروع
              </h2>
              <p className="text-xs text-slate-500">
                يُصرف الصنف بتكلفته المرجحة الحالية ويُستلم في المستودع الوجهة مع قيد إعادة تصنيف محاسبي تلقائي عند اختلاف الفرع.
              </p>
            </div>
          </div>

          <form action={action} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <select
              name="source_warehouse_id"
              required
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="">من مستودع (المصدر) *</option>
              {activeWarehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.code} — {w.name_ar}
                </option>
              ))}
            </select>

            <select
              name="destination_warehouse_id"
              required
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="">إلى مستودع (الوجهة) *</option>
              {activeWarehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.code} — {w.name_ar}
                </option>
              ))}
            </select>

            <select
              name="item_id"
              required
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="">اختر الصنف *</option>
              {stockedItems.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.sku} — {i.name_ar}
                </option>
              ))}
            </select>

            <input
              name="transfer_date"
              type="date"
              defaultValue={today}
              required
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            />

            <input
              name="qty"
              type="number"
              step="0.0001"
              min="0.0001"
              required
              placeholder="الكمية المحولة *"
              className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
            />

            <input
              name="notes"
              placeholder="ملاحظات التحويل..."
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            />

            <div className="flex justify-end sm:col-span-3">
              <button
                type="submit"
                disabled={pending}
                className="rounded-lg bg-brand-700 px-5 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
              >
                {pending ? "جاري التنفيذ..." : "تنفيذ التحويل المخزني"}
              </button>
            </div>
          </form>
        </Card>
      ) : null}

      <Card>
        <div className="mb-4">
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            كارت الصنف وسجل حركات المخزون (Append-Only Immutable Ledger)
          </h2>
        </div>
        <DataTable
          rows={movements}
          columns={columns}
          getRowId={(r) => r.id}
          exportFilename="mk-erp-inventory-movements"
          emptyMessage="لا توجد حركات مخزنية مسجلة بعد."
        />
      </Card>
    </div>
  );
}
