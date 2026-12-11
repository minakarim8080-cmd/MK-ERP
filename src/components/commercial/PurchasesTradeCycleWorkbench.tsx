"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { ClipboardCheck, PackagePlus, ReceiptText } from "lucide-react";
import {
  createAndConfirmPurchaseOrderAction,
  createBillFromGrnAction,
  postPurchaseGoodsReceiptAction,
} from "@/app/actions/phase4-operations";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import { formatMoney } from "@/lib/accounting/format";
import type {
  AccountRecord,
  GoodsReceiptRecord,
  ItemRecord,
  PurchaseOrderRecord,
  SupplierRecord,
  WarehouseRecord,
} from "@/types";

interface PurchasesTradeCycleWorkbenchProps {
  currencyCode: string;
  activeBranchId: string | null;
  orders: PurchaseOrderRecord[];
  goodsReceipts: GoodsReceiptRecord[];
  suppliers: SupplierRecord[];
  warehouses: WarehouseRecord[];
  items: ItemRecord[];
  accounts: AccountRecord[];
  canManageOrders: boolean;
  canPostPurchases: boolean;
}

export function PurchasesTradeCycleWorkbench({
  currencyCode,
  activeBranchId,
  orders,
  goodsReceipts,
  suppliers,
  warehouses,
  items,
  accounts,
  canManageOrders,
  canPostPurchases,
}: PurchasesTradeCycleWorkbenchProps) {
  const { pushToast } = useUiPreferences();
  const [isPending, startTransition] = useTransition();
  const today = new Date().toISOString().slice(0, 10);

  const [supplierId, setSupplierId] = useState(suppliers[0]?.id ?? "");
  const [warehouseId, setWarehouseId] = useState(warehouses[0]?.id ?? "");
  const [itemId, setItemId] = useState(items[0]?.id ?? "");
  const [qty, setQty] = useState("1");
  const [unitCost, setUnitCost] = useState(String(items[0]?.default_purchase_cost ?? 0));
  const [taxRate, setTaxRate] = useState(String(items[0]?.default_tax_rate ?? 14));
  const [orderDate, setOrderDate] = useState(today);
  const [notes, setNotes] = useState("");

  const assetAccounts = accounts.filter((a) => a.account_type_code === "asset");
  const liabAccounts = accounts.filter((a) => a.account_type_code === "liability");

  const [apGl, setApGl] = useState(liabAccounts[0]?.id ?? "");
  const [grniGl, setGrniGl] = useState(liabAccounts[1]?.id ?? liabAccounts[0]?.id ?? "");
  const [invGl, setInvGl] = useState(assetAccounts[0]?.id ?? "");
  const [taxGl, setTaxGl] = useState(assetAccounts[1]?.id ?? assetAccounts[0]?.id ?? "");

  // GRN modal for tracked/lot items
  const [grnOrder, setGrnOrder] = useState<PurchaseOrderRecord | null>(null);
  const [lotInputs, setLotInputs] = useState<
    Record<string, { lot_number: string; expiry_date: string }>
  >({});

  const handleItemChange = (nextId: string) => {
    setItemId(nextId);
    const found = items.find((i) => i.id === nextId);
    if (found) {
      setUnitCost(String(found.default_purchase_cost));
      setTaxRate(String(found.default_tax_rate));
    }
  };

  const handleCreatePo = () => {
    if (!supplierId || !warehouseId || !itemId || !apGl || !grniGl || !invGl) {
      pushToast({
        title: "بيانات ناقصة",
        description: "تأكد من تحديد المورد والمستودع والصنف وحسابات المخزون والموردين وGRNI.",
        variant: "error",
      });
      return;
    }

    startTransition(async () => {
      const res = await createAndConfirmPurchaseOrderAction({
        supplierId,
        branchId: activeBranchId,
        warehouseId,
        orderDate,
        expectedReceiptDate: null,
        payableGlAccountId: apGl,
        inventoryGlAccountId: invGl,
        grniGlAccountId: grniGl,
        taxGlAccountId: taxGl || null,
        lines: [
          {
            item_id: itemId,
            qty: Number(qty),
            unit_cost: Number(unitCost) || 0,
            tax_rate: Number(taxRate) || 0,
          },
        ],
        notes,
      });
      pushToast({
        title: res.status === "success" ? "تم تأكيد أمر الشراء" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
    });
  };

  const handlePostGrn = (po: PurchaseOrderRecord) => {
    const lines = po.lines
      .map((l) => {
        const rem = Math.max(0, l.qty - (l.qty_received ?? 0));
        const lotData = lotInputs[l.id];
        return {
          purchase_order_line_id: l.id,
          qty: rem,
          lot_number: lotData?.lot_number || undefined,
          expiry_date: lotData?.expiry_date || undefined,
        };
      })
      .filter((l) => l.qty > 0);

    if (lines.length === 0) {
      pushToast({ title: "مكتمل", description: "تم استلام كامل أمر الشراء بالفعل.", variant: "warning" });
      return;
    }

    startTransition(async () => {
      const res = await postPurchaseGoodsReceiptAction({
        purchaseOrderId: po.id,
        warehouseId: po.warehouse_id || warehouseId,
        receiptDate: today,
        lines,
        notes: `استلام مخزني ${po.order_number}`,
      });
      pushToast({
        title: res.status === "success" ? "تم الاستلام" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
      if (res.status === "success") {
        setGrnOrder(null);
      }
    });
  };

  const handleCreateBill = (grnId: string) => {
    startTransition(async () => {
      const res = await createBillFromGrnAction({
        goodsReceiptId: grnId,
        invoiceDate: today,
        dueDate: today,
        paymentMode: "credit",
      });
      pushToast({
        title: res.status === "success" ? "تم ترحيل الفاتورة" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
    });
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card>
          <p className="text-xs text-slate-500">أوامر الشراء</p>
          <p className="mt-1 font-mono text-2xl font-bold text-brand-700 dark:text-brand-300">
            {orders.length}
          </p>
        </Card>
        <Card>
          <p className="text-xs text-slate-500">إيصالات الاستلام (GRN)</p>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-700 dark:text-emerald-400">
            {goodsReceipts.length}
          </p>
        </Card>
        <Card>
          <p className="text-xs text-slate-500">ضبط GRNI</p>
          <p className="mt-1 text-xs font-semibold text-slate-700 dark:text-slate-300">
            الاستلام يورد المخزون مقابل GRNI، والفاتورة تقفل GRNI وتثبت المورد دون تكرار كمية.
          </p>
        </Card>
      </div>

      {canManageOrders ? (
        <Card>
          <CardHeader
            title="إنشاء وتأكيد أمر شراء (Purchase Order)"
            subtitle="يدعم الاستلام الكامل أو الجزئي وتسجيل أرقام التشغيلات وتواريخ الصلاحية"
          />
          <div className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                المورد *
              </label>
              <select
                value={supplierId}
                onChange={(e) => setSupplierId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} — {s.name_ar}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                المستودع *
              </label>
              <select
                value={warehouseId}
                onChange={(e) => setWarehouseId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name_ar}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                تاريخ الأمر
              </label>
              <input
                type="date"
                value={orderDate}
                onChange={(e) => setOrderDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                الصنف *
              </label>
              <select
                value={itemId}
                onChange={(e) => handleItemChange(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                {items.map((it) => (
                  <option key={it.id} value={it.id}>
                    {it.sku} — {it.name_ar}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                  الكمية
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={qty}
                  onChange={(e) => setQty(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                  التكلفة
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={unitCost}
                  onChange={(e) => setUnitCost(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                  ضريبة %
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={taxRate}
                  onChange={(e) => setTaxRate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                ملاحظات
              </label>
              <input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                حساب الموردين (AP)
              </label>
              <select
                value={apGl}
                onChange={(e) => setApGl(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-2 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                {liabAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.account_code} — {a.account_name_ar}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                حساب GRNI (بضاعة مستلمة غير مفوترة)
              </label>
              <select
                value={grniGl}
                onChange={(e) => setGrniGl(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-2 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                {liabAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.account_code} — {a.account_name_ar}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                  المخزون
                </label>
                <select
                  value={invGl}
                  onChange={(e) => setInvGl(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  {assetAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.account_code} — {a.account_name_ar}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                  ضريبة المدخلات
                </label>
                <select
                  value={taxGl}
                  onChange={(e) => setTaxGl(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="">بدون ضريبة</option>
                  {assetAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.account_code} — {a.account_name_ar}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex justify-end pt-2 sm:col-span-3">
              <button
                type="button"
                disabled={isPending}
                onClick={handleCreatePo}
                className="rounded-lg bg-brand-700 px-5 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
              >
                {isPending ? "جاري التأكيد..." : "تأكيد أمر الشراء"}
              </button>
            </div>
          </div>
        </Card>
      ) : null}

      {/* Purchase Orders */}
      <Card>
        <CardHeader title="أوامر الشراء (PO)" />
        <div className="overflow-x-auto p-4">
          <table className="w-full text-start text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                <th className="py-2 text-start">رقم الأمر</th>
                <th className="py-2 text-start">المورد</th>
                <th className="py-2 text-start">المستودع</th>
                <th className="py-2 text-end">الإجمالي</th>
                <th className="py-2 text-center">الحالة</th>
                <th className="py-2 text-end">استلام GRN</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {orders.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-slate-400">
                    لا توجد أوامر شراء مسجلة بعد.
                  </td>
                </tr>
              ) : (
                orders.map((po) => {
                  const hasRemaining = po.lines.some((l) => l.qty > (l.qty_received ?? 0));
                  return (
                    <tr key={po.id}>
                      <td className="py-2.5 font-mono font-bold">{po.order_number}</td>
                      <td className="py-2.5">{po.supplier_name_ar}</td>
                      <td className="py-2.5">{po.warehouse_name_ar}</td>
                      <td className="py-2.5 text-end font-mono font-bold">
                        {formatMoney(po.grand_total, currencyCode)}
                      </td>
                      <td className="py-2.5 text-center">
                        <Badge variant={po.status === "billed" ? "emerald" : "brand"}>
                          {po.status}
                        </Badge>
                      </td>
                      <td className="py-2.5 text-end">
                        {canManageOrders && hasRemaining ? (
                          <button
                            type="button"
                            onClick={() => setGrnOrder(po)}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1 text-[11px] font-semibold text-white hover:bg-emerald-800"
                          >
                            <PackagePlus className="h-3 w-3" />
                            <span>تسجيل استلام GRN</span>
                          </button>
                        ) : (
                          <span className="text-slate-400">مستلم بالكامل</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Goods Receipts */}
      <Card>
        <CardHeader title="إيصالات الاستلام المخزني (GRN) وإصدار فاتورة المورد" />
        <div className="overflow-x-auto p-4">
          <table className="w-full text-start text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                <th className="py-2 text-start">رقم GRN</th>
                <th className="py-2 text-start">أمر الشراء</th>
                <th className="py-2 text-start">المورد</th>
                <th className="py-2 text-end">التكلفة</th>
                <th className="py-2 text-end">فوترة المورد / القيد</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {goodsReceipts.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-slate-400">
                    لا توجد إيصالات استلام مسجلة بعد.
                  </td>
                </tr>
              ) : (
                goodsReceipts.map((g) => (
                  <tr key={g.id}>
                    <td className="py-2.5 font-mono font-bold">{g.grn_number}</td>
                    <td className="py-2.5 font-mono">{g.po_number ?? "—"}</td>
                    <td className="py-2.5">{g.supplier_name_ar}</td>
                    <td className="py-2.5 text-end font-mono font-bold">
                      {formatMoney(g.total_cost, currencyCode)}
                    </td>
                    <td className="py-2.5 text-end">
                      <div className="inline-flex items-center gap-2">
                        {canPostPurchases ? (
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => handleCreateBill(g.id)}
                            className="inline-flex items-center gap-1 rounded-lg bg-brand-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-brand-800"
                          >
                            <ReceiptText className="h-3 w-3" />
                            <span>اعتماد فاتورة المورد (إقفال GRNI)</span>
                          </button>
                        ) : null}
                        {g.journal_entry_id ? (
                          <Link
                            href={`/accounting/journals/${g.journal_entry_id}`}
                            className="inline-flex items-center gap-1 text-brand-700 hover:underline dark:text-brand-300"
                          >
                            <ClipboardCheck className="h-3 w-3" />
                            <span>القيد</span>
                          </Link>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* GRN Lot / Expiry Modal */}
      {grnOrder ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <h3 className="text-sm font-bold">
              استلام مخزني (GRN) لأمر الشراء {grnOrder.order_number}
            </h3>
            <div className="space-y-2">
              {grnOrder.lines.map((l) => (
                <div
                  key={l.id}
                  className="grid grid-cols-1 gap-2 rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800 sm:grid-cols-3"
                >
                  <div>
                    <p className="font-semibold">{l.item_name_ar}</p>
                    <p className="text-[11px] text-slate-500">
                      المتبقي للاستلام: {l.qty - (l.qty_received ?? 0)}
                    </p>
                  </div>
                  <input
                    placeholder="رقم التشغيلة / Lot (اختياري)"
                    value={lotInputs[l.id]?.lot_number ?? ""}
                    onChange={(e) =>
                      setLotInputs((p) => ({
                        ...p,
                        [l.id]: {
                          lot_number: e.target.value,
                          expiry_date: p[l.id]?.expiry_date ?? "",
                        },
                      }))
                    }
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                  <input
                    type="date"
                    value={lotInputs[l.id]?.expiry_date ?? ""}
                    onChange={(e) =>
                      setLotInputs((p) => ({
                        ...p,
                        [l.id]: {
                          lot_number: p[l.id]?.lot_number ?? "",
                          expiry_date: e.target.value,
                        },
                      }))
                    }
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setGrnOrder(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 dark:border-slate-700"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={isPending}
                onClick={() => handlePostGrn(grnOrder)}
                className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                {isPending ? "جاري الاستلام..." : "اعتماد الاستلام وتوريد المخزون"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
