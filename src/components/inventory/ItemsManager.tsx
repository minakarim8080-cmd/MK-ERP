"use client";

import { useActionState, useEffect, useState } from "react";
import { Plus } from "lucide-react";
import {
  createCategoryAction,
  createItemAction,
  createUomAction,
  type InventoryActionState,
} from "@/app/actions/inventory";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import { formatAmountOnly, formatMoney } from "@/lib/accounting/format";
import type {
  AccountRecord,
  ItemCategoryRecord,
  ItemRecord,
  ItemType,
  UomRecord,
  WarehouseRecord,
} from "@/types";

const INITIAL_STATE: InventoryActionState = { status: "idle", message: null };

interface ItemsManagerProps {
  items: ItemRecord[];
  categories: ItemCategoryRecord[];
  uoms: UomRecord[];
  warehouses?: WarehouseRecord[];
  postableAccounts: AccountRecord[];
  currencyCode: string;
  canManage: boolean;
  canPostMovements?: boolean;
}

const ITEM_TYPE_LABEL: Record<string, string> = {
  stocked: "صنف مخزني",
  service: "خدمة",
  non_stock: "غير مخزني",
};

export function ItemsManager({
  items,
  categories,
  uoms,
  warehouses = [],
  postableAccounts,
  currencyCode,
  canManage,
  canPostMovements = false,
}: ItemsManagerProps) {
  const { pushToast } = useUiPreferences();
  const [activeForm, setActiveForm] = useState<"item" | "category" | "uom" | null>(
    null
  );
  const [newItemType, setNewItemType] = useState<ItemType>("stocked");

  const defaultOpeningOffsetGl =
    postableAccounts.find(
      (a) => a.account_code === "311100" || a.account_code === "3101"
    )?.id ??
    postableAccounts.find((a) => a.account_type_code === "equity")?.id ??
    "";
  const activeWarehouses = warehouses.filter((w) => w.is_active);
  const defaultWarehouseId = activeWarehouses[0]?.id ?? "";

  const [itemState, itemAction, itemPending] = useActionState(
    createItemAction,
    INITIAL_STATE
  );
  const [catState, catAction, catPending] = useActionState(
    createCategoryAction,
    INITIAL_STATE
  );
  const [uomState, uomAction, uomPending] = useActionState(
    createUomAction,
    INITIAL_STATE
  );

  useEffect(() => {
    if (itemState.status !== "idle" && itemState.message) {
      pushToast({
        title: itemState.status === "success" ? "تم الحفظ" : "تعذّر الحفظ",
        description: itemState.message,
        variant: itemState.status === "success" ? "success" : "error",
      });
      if (itemState.status === "success") setActiveForm(null);
    }
  }, [itemState, pushToast]);

  useEffect(() => {
    if (catState.status !== "idle" && catState.message) {
      pushToast({
        title: catState.status === "success" ? "تم الحفظ" : "تعذّر الحفظ",
        description: catState.message,
        variant: catState.status === "success" ? "success" : "error",
      });
      if (catState.status === "success") setActiveForm(null);
    }
  }, [catState, pushToast]);

  useEffect(() => {
    if (uomState.status !== "idle" && uomState.message) {
      pushToast({
        title: uomState.status === "success" ? "تم الحفظ" : "تعذّر الحفظ",
        description: uomState.message,
        variant: uomState.status === "success" ? "success" : "error",
      });
      if (uomState.status === "success") setActiveForm(null);
    }
  }, [uomState, pushToast]);

  const columns: DataTableColumn<ItemRecord>[] = [
    {
      id: "sku",
      header: "SKU / الباركود",
      accessor: (r) => `${r.sku} ${r.barcode ?? ""}`,
      sortable: true,
      render: (r) => (
        <div>
          <p className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
            {r.sku}
          </p>
          {r.barcode ? (
            <p className="font-mono text-[10px] text-slate-500">{r.barcode}</p>
          ) : null}
        </div>
      ),
    },
    {
      id: "name",
      header: "اسم الصنف",
      accessor: (r) => r.name_ar,
      sortable: true,
      render: (r) => (
        <div>
          <p className="font-medium text-slate-900 dark:text-slate-100">
            {r.name_ar}
          </p>
          <p className="text-[11px] text-slate-500">{r.name_en}</p>
        </div>
      ),
    },
    {
      id: "category",
      header: "التصنيف / الوحدة",
      accessor: (r) => `${r.category_name_ar ?? ""} ${r.uom_name_ar ?? ""}`,
      render: (r) => (
        <span className="text-xs text-slate-600 dark:text-slate-300">
          {r.category_name_ar ?? "—"} {r.uom_name_ar ? `• ${r.uom_name_ar}` : ""}
        </span>
      ),
    },
    {
      id: "item_type",
      header: "النوع",
      accessor: (r) => ITEM_TYPE_LABEL[r.item_type] ?? r.item_type,
      render: (r) => (
        <div className="flex flex-wrap items-center gap-1">
          <Badge variant={r.item_type === "stocked" ? "brand" : "slate"}>
            {ITEM_TYPE_LABEL[r.item_type] ?? r.item_type}
          </Badge>
          <Badge variant={r.valuation_method === "fifo" ? "amber" : "slate"}>
            {r.valuation_method === "fifo" ? "FIFO" : "WAC"}
          </Badge>
          {r.tracking_mode && r.tracking_mode !== "none" ? (
            <Badge variant="emerald">
              {r.tracking_mode === "lot" ? "تشغيلة" : "سيريال"}
            </Badge>
          ) : null}
        </div>
      ),
    },
    {
      id: "default_sale_price",
      header: "سعر البيع الافتراضي",
      accessor: (r) => r.default_sale_price,
      sortable: true,
      align: "end",
      render: (r) => (
        <span className="font-mono text-xs font-semibold tabular-nums">
          {formatMoney(r.default_sale_price, currencyCode)}
        </span>
      ),
    },
    {
      id: "default_purchase_cost",
      header: "تكلفة الشراء الافتراضية",
      accessor: (r) => r.default_purchase_cost,
      sortable: true,
      align: "end",
      render: (r) => (
        <span className="font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">
          {formatMoney(r.default_purchase_cost, currencyCode)}
        </span>
      ),
    },
    {
      id: "min_stock",
      header: "الحد الأدنى",
      accessor: (r) => r.min_stock_level,
      align: "end",
      render: (r) => (
        <span className="font-mono text-xs tabular-nums">
          {formatAmountOnly(r.min_stock_level)}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      {canManage ? (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveForm(activeForm === "item" ? null : "item")}
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-brand-800"
          >
            <Plus className="h-4 w-4" />
            <span>إضافة صنف جديد</span>
          </button>
          <button
            type="button"
            onClick={() =>
              setActiveForm(activeForm === "category" ? null : "category")
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <Plus className="h-4 w-4" />
            <span>تصنيف جديد ({categories.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveForm(activeForm === "uom" ? null : "uom")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <Plus className="h-4 w-4" />
            <span>وحدة قياس جديدة ({uoms.length})</span>
          </button>
        </div>
      ) : null}

      {activeForm === "category" ? (
        <Card>
          <h3 className="mb-3 text-sm font-bold text-slate-900 dark:text-slate-100">
            إنشاء تصنيف أصناف جديد
          </h3>
          <form action={catAction} className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <input
              name="code"
              required
              placeholder="الكود (مثال: CAT-01)"
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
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
            <button
              type="submit"
              disabled={catPending}
              className="rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
            >
              {catPending ? "جاري الحفظ..." : "حفظ التصنيف"}
            </button>
          </form>
        </Card>
      ) : null}

      {activeForm === "uom" ? (
        <Card>
          <h3 className="mb-3 text-sm font-bold text-slate-900 dark:text-slate-100">
            إنشاء وحدة قياس جديدة (قطعة / دستة / كرتونة / متر...)
          </h3>
          <form action={uomAction} className="grid grid-cols-1 gap-3 sm:grid-cols-5">
            <input
              name="code"
              required
              placeholder="الكود (PCS / DOZ)"
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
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
            <input
              name="conversion_factor"
              type="number"
              step="0.0001"
              defaultValue="1"
              required
              placeholder="معامل التحويل"
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
            <button
              type="submit"
              disabled={uomPending}
              className="rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
            >
              {uomPending ? "جاري الحفظ..." : "حفظ الوحدة"}
            </button>
          </form>
        </Card>
      ) : null}

      {activeForm === "item" ? (
        <Card>
          <h3 className="mb-4 text-sm font-bold text-slate-900 dark:text-slate-100">
            تسجيل صنف جديد (دعم SKU والباركود والربط المحاسبي)
          </h3>
          <form action={itemAction} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                كود الصنف (SKU) *
              </label>
              <input
                name="sku"
                required
                placeholder="مثال: ITM-1001"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                الباركود (اختياري)
              </label>
              <input
                name="barcode"
                placeholder="6220000123456"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                نوع الصنف
              </label>
              <select
                name="item_type"
                value={newItemType}
                onChange={(e) => setNewItemType(e.target.value as ItemType)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="stocked">صنف مخزني (جرد مستمر IAS 2)</option>
                <option value="service">خدمة</option>
                <option value="non_stock">غير مخزني</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                الاسم بالعربية *
              </label>
              <input
                name="name_ar"
                required
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                الاسم بالإنجليزية *
              </label>
              <input
                name="name_en"
                required
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                  التصنيف
                </label>
                <select
                  name="category_id"
                  className="w-full rounded-lg border border-slate-300 px-2 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="">بدون تصنيف</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name_ar}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                  وحدة القياس
                </label>
                <select
                  name="base_uom_id"
                  className="w-full rounded-lg border border-slate-300 px-2 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="">افتراضي</option>
                  {uoms.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name_ar}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                طريقة التقييم المحاسبي (IAS 2)
              </label>
              <select
                name="valuation_method"
                defaultValue="weighted_average"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="weighted_average">المتوسط المرجح (Weighted Average)</option>
                <option value="fifo">الوارد أولًا يُصرف أولًا (FIFO)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                تتبع المخزون (Lot / Serial)
              </label>
              <select
                name="tracking_mode"
                defaultValue="none"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="none">بدون تتبع دفعات</option>
                <option value="lot">رقم تشغيلة / دفعة (Lot)</option>
                <option value="serial">رقم تسلسلي (Serial)</option>
              </select>
            </div>
            <label className="flex items-center gap-2 self-end rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200">
              <input type="checkbox" name="has_expiry" value="true" />
              <span>يتطلب تاريخ صلاحية عند الاستلام (Expiry)</span>
            </label>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                سعر البيع الافتراضي ({currencyCode})
              </label>
              <input
                name="default_sale_price"
                type="number"
                step="0.01"
                min="0"
                defaultValue="0"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                تكلفة الشراء الافتراضية ({currencyCode})
              </label>
              <input
                name="default_purchase_cost"
                type="number"
                step="0.01"
                min="0"
                defaultValue="0"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                  ضريبة افتراضية %
                </label>
                <input
                  name="default_tax_rate"
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  defaultValue="0"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                  حد إعادة الطلب
                </label>
                <input
                  name="min_stock_level"
                  type="number"
                  step="0.01"
                  min="0"
                  defaultValue="0"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                حساب أصل المخزون (اختياري)
              </label>
              <select
                name="inventory_gl_account_id"
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="">يُحدد من المستودع / الفاتورة</option>
                {postableAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.account_code} — {a.account_name_ar}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                حساب تكلفة البضاعة المباعة (COGS)
              </label>
              <select
                name="cogs_gl_account_id"
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="">يُحدد من الفاتورة</option>
                {postableAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.account_code} — {a.account_name_ar}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                حساب إيرادات المبيعات
              </label>
              <select
                name="sales_gl_account_id"
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="">يُحدد من الفاتورة</option>
                {postableAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.account_code} — {a.account_name_ar}
                  </option>
                ))}
              </select>
            </div>

            {newItemType === "stocked" && canPostMovements && activeWarehouses.length > 0 ? (
              <div className="rounded-xl border border-brand-200/80 bg-brand-50/40 p-3 dark:border-brand-900/50 dark:bg-brand-950/20 sm:col-span-3">
                <p className="mb-2 text-xs font-bold text-brand-900 dark:text-brand-200">
                  رصيد افتتاحي عند الإنشاء (اختياري — يُرحّل قيد افتتاحي تلقائيًا)
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      الكمية الافتتاحية
                    </label>
                    <input
                      name="opening_qty"
                      type="number"
                      step="0.0001"
                      min="0"
                      defaultValue="0"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      تكلفة الوحدة ({currencyCode})
                    </label>
                    <input
                      name="opening_unit_cost"
                      type="number"
                      step="0.0001"
                      min="0"
                      defaultValue="0"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      المستودع
                    </label>
                    <select
                      name="opening_warehouse_id"
                      defaultValue={defaultWarehouseId}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                    >
                      {activeWarehouses.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.code} — {w.name_ar}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      حساب المقابل (أرصدة افتتاحية)
                    </label>
                    <select
                      name="opening_offset_gl_account_id"
                      defaultValue={defaultOpeningOffsetGl}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                    >
                      <option value="">اختر الحساب...</option>
                      {postableAccounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.account_code} — {a.account_name_ar}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            ) : null}

            <div className="flex justify-end gap-2 pt-2 sm:col-span-3">
              <button
                type="button"
                onClick={() => setActiveForm(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={itemPending}
                className="rounded-lg bg-brand-700 px-5 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
              >
                {itemPending ? "جاري الحفظ..." : "حفظ الصنف"}
              </button>
            </div>
          </form>
        </Card>
      ) : null}

      <Card>
        <DataTable
          rows={items}
          columns={columns}
          getRowId={(r) => r.id}
          exportFilename="mk-erp-items-catalog"
          emptyMessage="لا توجد أصناف مسجلة بعد داخل هذه الشركة."
        />
      </Card>
    </div>
  );
}
