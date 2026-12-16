"use client";

import { useActionState, useEffect, useState } from "react";
import { Plus, SlidersHorizontal } from "lucide-react";
import {
  createWarehouseAction,
  postStockAdjustmentAction,
  type InventoryActionState,
} from "@/app/actions/inventory";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import type {
  AccountRecord,
  BranchRecord,
  ItemRecord,
  WarehouseRecord,
} from "@/types";

const INITIAL_STATE: InventoryActionState = { status: "idle", message: null };

interface WarehousesManagerProps {
  warehouses: WarehouseRecord[];
  branches: BranchRecord[];
  items: ItemRecord[];
  postableAccounts: AccountRecord[];
  canManageWarehouses: boolean;
  canPostMovements: boolean;
  initialItemId?: string;
  initialWarehouseId?: string;
}

export function WarehousesManager({
  warehouses,
  branches,
  items,
  postableAccounts,
  canManageWarehouses,
  canPostMovements,
  initialItemId,
  initialWarehouseId,
}: WarehousesManagerProps) {
  const { pushToast } = useUiPreferences();
  const [panel, setPanel] = useState<"warehouse" | "adjustment" | null>(
    (initialItemId || initialWarehouseId) && canPostMovements
      ? "adjustment"
      : null
  );
  const today = new Date().toISOString().slice(0, 10);

  const defaultOffsetGl =
    postableAccounts.find(
      (a) => a.account_code === "311100" || a.account_code === "3101"
    )?.id ??
    postableAccounts.find((a) => a.account_type_code === "equity")?.id ??
    "";

  const [whState, whAction, whPending] = useActionState(
    createWarehouseAction,
    INITIAL_STATE
  );
  const [adjState, adjAction, adjPending] = useActionState(
    postStockAdjustmentAction,
    INITIAL_STATE
  );

  useEffect(() => {
    if (whState.status !== "idle" && whState.message) {
      pushToast({
        title: whState.status === "success" ? "تم الإنشاء" : "خطأ",
        description: whState.message,
        variant: whState.status === "success" ? "success" : "error",
      });
      if (whState.status === "success") setPanel(null);
    }
  }, [whState, pushToast]);

  useEffect(() => {
    if (adjState.status !== "idle" && adjState.message) {
      pushToast({
        title: adjState.status === "success" ? "تم الترحيل" : "تعذّر الترحيل",
        description: adjState.message,
        variant: adjState.status === "success" ? "success" : "error",
      });
      if (adjState.status === "success") setPanel(null);
    }
  }, [adjState, pushToast]);

  const stockedItems = items.filter((i) => i.is_active && i.item_type === "stocked");

  const columns: DataTableColumn<WarehouseRecord>[] = [
    {
      id: "code",
      header: "الكود",
      accessor: (r) => r.code,
      sortable: true,
      render: (r) => <span className="font-mono text-xs font-semibold">{r.code}</span>,
    },
    {
      id: "name",
      header: "المستودع",
      accessor: (r) => r.name_ar,
      sortable: true,
      render: (r) => (
        <div>
          <p className="font-medium text-slate-900 dark:text-slate-100">{r.name_ar}</p>
          <p className="text-[11px] text-slate-500">{r.name_en}</p>
        </div>
      ),
    },
    {
      id: "branch",
      header: "الفرع التابع له",
      accessor: (r) => r.branch_name ?? "مركزي",
      render: (r) => (
        <span className="text-xs text-slate-700 dark:text-slate-300">
          {r.branch_name ?? "مستودع مركزي"}
        </span>
      ),
    },
    {
      id: "location",
      header: "الموقع",
      accessor: (r) => r.location ?? "—",
    },
    {
      id: "status",
      header: "الحالة",
      accessor: (r) => (r.is_active ? "نشط" : "متوقف"),
      render: (r) => (
        <Badge variant={r.is_active ? "emerald" : "slate"}>
          {r.is_active ? "نشط" : "متوقف"}
        </Badge>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        {canManageWarehouses ? (
          <button
            type="button"
            onClick={() => setPanel(panel === "warehouse" ? null : "warehouse")}
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-brand-800"
          >
            <Plus className="h-4 w-4" />
            <span>إضافة مستودع جديد</span>
          </button>
        ) : null}

        {canPostMovements ? (
          <button
            type="button"
            onClick={() => setPanel(panel === "adjustment" ? null : "adjustment")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-brand-200 bg-brand-50 px-3.5 py-2 text-xs font-semibold text-brand-800 hover:bg-brand-100 dark:border-brand-900 dark:bg-brand-950/40 dark:text-brand-200"
          >
            <SlidersHorizontal className="h-4 w-4" />
            <span>رصيد افتتاحي / تسوية جردية</span>
          </button>
        ) : null}
      </div>

      {panel === "warehouse" ? (
        <Card>
          <h3 className="mb-4 text-sm font-bold text-slate-900 dark:text-slate-100">
            إنشاء مستودع جديد
          </h3>
          <form action={whAction} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <input
              name="code"
              required
              placeholder="كود المستودع (مثال: WH-ROXY)"
              className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
            />
            <input
              name="name_ar"
              required
              placeholder="الاسم بالعربية"
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
            <input
              name="name_en"
              required
              placeholder="Name (English)"
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
            <select
              name="branch_id"
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="">مستودع مركزي (كل الفروع)</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name_ar || b.name}
                </option>
              ))}
            </select>
            <select
              name="inventory_gl_account_id"
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="">حساب أصل المخزون (GL)</option>
              {postableAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.account_code} — {a.account_name_ar}
                </option>
              ))}
            </select>
            <input
              name="location"
              placeholder="العنوان / الموقع (اختياري)"
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
            <div className="flex justify-end gap-2 sm:col-span-3">
              <button
                type="submit"
                disabled={whPending}
                className="rounded-lg bg-brand-700 px-5 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
              >
                {whPending ? "جاري الحفظ..." : "حفظ المستودع"}
              </button>
            </div>
          </form>
        </Card>
      ) : null}

      {panel === "adjustment" ? (
        <Card>
          <h3 className="mb-1 text-sm font-bold text-slate-900 dark:text-slate-100">
            ترحيل رصيد افتتاحي أو تسوية جردية (قيد مزدوج ذري في الأستاذ العام)
          </h3>
          <p className="mb-4 text-xs text-slate-500">
            يُحدث رصيد الصنف ومتوسط التكلفة المرجح (IAS 2) ويُنشئ قيدًا محاسبيًا متوازنًا فورًا.
          </p>
          <form action={adjAction} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <select
              name="direction"
              defaultValue="opening_stock"
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="opening_stock">رصيد مخزون افتتاحي (إضافة)</option>
              <option value="adjustment_in">تسوية جردية بالزيادة (+)</option>
              <option value="adjustment_out">تسوية جردية بالعجز (-)</option>
            </select>

            <select
              name="warehouse_id"
              defaultValue={initialWarehouseId ?? warehouses.find((w) => w.is_active)?.id ?? ""}
              required
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="">اختر المستودع *</option>
              {warehouses
                .filter((w) => w.is_active)
                .map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} — {w.name_ar}
                  </option>
                ))}
            </select>

            <select
              name="item_id"
              defaultValue={initialItemId ?? ""}
              required
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="">اختر الصنف المخزني *</option>
              {stockedItems.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.sku} — {i.name_ar}
                </option>
              ))}
            </select>

            <select
              name="reason_code"
              defaultValue={initialItemId ? "opening_balance" : "count_variance"}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="opening_balance">سبب: رصيد افتتاحي</option>
              <option value="count_variance">سبب: فروق جرد دوري</option>
              <option value="damage">سبب: تالف / هالك</option>
              <option value="revaluation">سبب: إعادة تقييم</option>
              <option value="other">سبب: تسوية أخرى</option>
            </select>

            <input
              name="movement_date"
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
              placeholder="الكمية *"
              className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
            />
            <input
              name="unit_cost"
              type="number"
              step="0.0001"
              min="0"
              required
              placeholder="تكلفة الوحدة (للإضافة/الافتتاحي)"
              className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
            />

            <select
              name="offset_gl_account_id"
              defaultValue={defaultOffsetGl}
              required
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="">
                حساب المقابل المحاسبي (مثال: أرصدة افتتاحية / فروق الجرد) *
              </option>
              {postableAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.account_code} — {a.account_name_ar}
                </option>
              ))}
            </select>

            <input
              name="notes"
              placeholder="ملاحظات الجرد..."
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            />

            <div className="flex justify-end gap-2 sm:col-span-3">
              <button
                type="submit"
                disabled={adjPending}
                className="rounded-lg bg-brand-700 px-5 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
              >
                {adjPending ? "جاري الترحيل..." : "ترحيل الحركة والقيد المحاسبي"}
              </button>
            </div>
          </form>
        </Card>
      ) : null}

      <Card>
        <DataTable
          rows={warehouses}
          columns={columns}
          getRowId={(r) => r.id}
          exportFilename="mk-erp-warehouses"
          emptyMessage="لم يتم إنشاء مستودعات بعد."
        />
      </Card>
    </div>
  );
}
