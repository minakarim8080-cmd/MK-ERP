"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import {
  ArrowLeftRight,
  CheckCircle2,
  FileSpreadsheet,
  PackageCheck,
  ReceiptText,
  RotateCcw,
} from "lucide-react";
import {
  convertQuotationToOrderAction,
  createAndConfirmSalesOrderAction,
  createInvoiceFromDeliveryAction,
  createSalesQuotationAction,
  postPartialSalesReturnAction,
  postSalesDeliveryNoteAction,
} from "@/app/actions/phase4-operations";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import { formatMoney } from "@/lib/accounting/format";
import type {
  AccountRecord,
  CustomerRecord,
  DeliveryNoteRecord,
  ItemRecord,
  SalesInvoiceRecord,
  SalesOrderRecord,
  SalesQuotationRecord,
  WarehouseRecord,
} from "@/types";

interface SalesTradeCycleWorkbenchProps {
  currencyCode: string;
  activeBranchId: string | null;
  quotations: SalesQuotationRecord[];
  orders: SalesOrderRecord[];
  deliveryNotes: DeliveryNoteRecord[];
  postedInvoices: SalesInvoiceRecord[];
  customers: CustomerRecord[];
  warehouses: WarehouseRecord[];
  items: ItemRecord[];
  accounts: AccountRecord[];
  canManageOrders: boolean;
  canPostSales: boolean;
  canReverseSales: boolean;
}

const SQ_STATUS_LABEL: Record<string, string> = {
  draft: "مسودة",
  sent: "مُرسل",
  accepted: "مقبول",
  rejected: "مرفوض",
  converted: "تم التحويل لأمر بيع",
  expired: "منتهي",
};

const SO_STATUS_LABEL: Record<string, string> = {
  draft: "مسودة",
  confirmed: "مؤكد",
  partially_delivered: "تسليم جزئي",
  delivered: "تم التسليم",
  invoiced: "مفوتر بالكامل",
  cancelled: "ملغى",
};

export function SalesTradeCycleWorkbench({
  currencyCode,
  activeBranchId,
  quotations,
  orders,
  deliveryNotes,
  postedInvoices,
  customers,
  warehouses,
  items,
  accounts,
  canManageOrders,
  canPostSales,
  canReverseSales,
}: SalesTradeCycleWorkbenchProps) {
  const { pushToast } = useUiPreferences();
  const [isPending, startTransition] = useTransition();
  const today = new Date().toISOString().slice(0, 10);

  const [tab, setTab] = useState<"quotations" | "orders" | "deliveries" | "returns">("orders");

  // Shared quick-entry state for Quotation / Order
  const [customerId, setCustomerId] = useState(customers[0]?.id ?? "");
  const [warehouseId, setWarehouseId] = useState(warehouses[0]?.id ?? "");
  const [itemId, setItemId] = useState(items[0]?.id ?? "");
  const [qty, setQty] = useState("1");
  const [unitPrice, setUnitPrice] = useState(
    String(items[0]?.default_sale_price ?? 0)
  );
  const [taxRate, setTaxRate] = useState(String(items[0]?.default_tax_rate ?? 14));
  const [docDate, setDocDate] = useState(today);
  const [notes, setNotes] = useState("");

  // Default GL mapping picked dynamically by account_type_code
  const assetAccounts = accounts.filter((a) => a.account_type_code === "asset");
  const revAccounts = accounts.filter((a) => a.account_type_code === "revenue");
  const liabAccounts = accounts.filter((a) => a.account_type_code === "liability");
  const cogsOrExpAccounts = accounts.filter((a) => a.account_type_code === "expense");

  const [arGl, setArGl] = useState(assetAccounts[0]?.id ?? "");
  const [invGl, setInvGl] = useState(assetAccounts[1]?.id ?? assetAccounts[0]?.id ?? "");
  const [salesGl, setSalesGl] = useState(revAccounts[0]?.id ?? "");
  const [taxGl, setTaxGl] = useState(liabAccounts[0]?.id ?? "");
  const [cogsGl, setCogsGl] = useState(cogsOrExpAccounts[0]?.id ?? "");

  // Partial return modal state
  const [returnTarget, setReturnTarget] = useState<DeliveryNoteRecord | null>(null);
  const [returnLineQtys, setReturnLineQtys] = useState<Record<string, string>>({});
  const [returnInvoiceId, setReturnInvoiceId] = useState<string>("");
  const [returnReason, setReturnReason] = useState("");

  const handleItemChange = (nextId: string) => {
    setItemId(nextId);
    const found = items.find((i) => i.id === nextId);
    if (found) {
      setUnitPrice(String(found.default_sale_price));
      setTaxRate(String(found.default_tax_rate));
    }
  };

  const handleCreateQuotation = () => {
    if (!customerId || !itemId || Number(qty) <= 0) {
      pushToast({ title: "بيانات ناقصة", description: "اختر العميل والصنف والكمية.", variant: "error" });
      return;
    }
    startTransition(async () => {
      const res = await createSalesQuotationAction({
        customerId,
        branchId: activeBranchId,
        quotationDate: docDate,
        validUntil: null,
        lines: [
          {
            item_id: itemId,
            qty: Number(qty),
            unit_price: Number(unitPrice) || 0,
            tax_rate: Number(taxRate) || 0,
          },
        ],
        notes,
      });
      pushToast({
        title: res.status === "success" ? "تم الإنشاء" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
    });
  };

  const handleCreateOrder = () => {
    if (!customerId || !warehouseId || !itemId || !arGl || !salesGl || !cogsGl || !invGl) {
      pushToast({
        title: "بيانات ناقصة",
        description: "تأكد من اختيار العميل والمستودع والصنف وحسابات الأستاذ العام.",
        variant: "error",
      });
      return;
    }
    startTransition(async () => {
      const res = await createAndConfirmSalesOrderAction({
        customerId,
        branchId: activeBranchId,
        warehouseId,
        orderDate: docDate,
        expectedDeliveryDate: null,
        receivableGlAccountId: arGl,
        salesGlAccountId: salesGl,
        taxGlAccountId: taxGl || null,
        cogsGlAccountId: cogsGl,
        inventoryGlAccountId: invGl,
        lines: [
          {
            item_id: itemId,
            qty: Number(qty),
            unit_price: Number(unitPrice) || 0,
            tax_rate: Number(taxRate) || 0,
          },
        ],
        notes,
      });
      pushToast({
        title: res.status === "success" ? "تم تأكيد الأمر" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
    });
  };

  const handleConvertQuotation = (quotationId: string) => {
    if (!warehouseId || !arGl || !salesGl || !cogsGl || !invGl) {
      pushToast({
        title: "إعدادات مطلوبة",
        description: "حدد المستودع وحسابات الأستاذ الافتراضية أعلاه قبل التحويل.",
        variant: "error",
      });
      return;
    }
    startTransition(async () => {
      const res = await convertQuotationToOrderAction({
        quotationId,
        warehouseId,
        receivableGlAccountId: arGl,
        salesGlAccountId: salesGl,
        taxGlAccountId: taxGl || null,
        cogsGlAccountId: cogsGl,
        inventoryGlAccountId: invGl,
      });
      pushToast({
        title: res.status === "success" ? "تم التحويل" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
      if (res.status === "success") setTab("orders");
    });
  };

  const handleDeliverFullRemaining = (order: SalesOrderRecord) => {
    const remainingLines = order.lines
      .map((l) => ({
        sales_order_line_id: l.id,
        qty: Math.max(0, l.qty - (l.qty_delivered ?? 0)),
      }))
      .filter((l) => l.qty > 0);

    if (remainingLines.length === 0) {
      pushToast({ title: "مكتمل", description: "تم تسليم كافة كميات الأمر مسبقًا.", variant: "warning" });
      return;
    }

    startTransition(async () => {
      const res = await postSalesDeliveryNoteAction({
        salesOrderId: order.id,
        warehouseId: order.warehouse_id || warehouseId,
        deliveryDate: today,
        lines: remainingLines,
        notes: `تسليم أمر ${order.order_number}`,
      });
      pushToast({
        title: res.status === "success" ? "تم التسليم" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
      if (res.status === "success") setTab("deliveries");
    });
  };

  const handleInvoiceDelivery = (dnId: string) => {
    startTransition(async () => {
      const res = await createInvoiceFromDeliveryAction({
        deliveryNoteId: dnId,
        invoiceDate: today,
        dueDate: today,
        paymentMode: "credit",
      });
      pushToast({
        title: res.status === "success" ? "تمت الفوترة" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
    });
  };

  const handleSubmitReturn = () => {
    if (!returnTarget) return;
    const lines = returnTarget.lines
      .map((l) => ({
        delivery_note_line_id: l.id,
        qty: Number(returnLineQtys[l.id] ?? 0),
      }))
      .filter((l) => l.qty > 0);

    if (lines.length === 0 || returnReason.trim().length < 3) {
      pushToast({
        title: "بيانات غير مكتملة",
        description: "أدخل كمية مرتجعة موجبة وسببًا واضحًا (3 أحرف على الأقل).",
        variant: "error",
      });
      return;
    }

    startTransition(async () => {
      const res = await postPartialSalesReturnAction({
        deliveryNoteId: returnTarget.id,
        salesInvoiceId: returnInvoiceId || null,
        returnDate: today,
        lines,
        reason: returnReason,
      });
      pushToast({
        title: res.status === "success" ? "تم المرتجع" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
      if (res.status === "success") {
        setReturnTarget(null);
        setReturnReason("");
        setReturnLineQtys({});
      }
    });
  };

  return (
    <div className="space-y-6">
      {/* KPI Overview */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
        <Card>
          <p className="text-xs text-slate-500">عروض الأسعار</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-slate-100">
            {quotations.length}
          </p>
        </Card>
        <Card>
          <p className="text-xs text-slate-500">أوامر البيع</p>
          <p className="mt-1 font-mono text-2xl font-bold text-brand-700 dark:text-brand-300">
            {orders.length}
          </p>
        </Card>
        <Card>
          <p className="text-xs text-slate-500">أذون التسليم المرحّلة</p>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-700 dark:text-emerald-400">
            {deliveryNotes.length}
          </p>
        </Card>
        <Card>
          <p className="text-xs text-slate-500">فواتير مرتبطة بأذون</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-slate-100">
            {postedInvoices.filter((i) => i.delivery_note_id).length}
          </p>
        </Card>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-white p-1.5 shadow-card dark:border-slate-800 dark:bg-slate-900">
        {(
          [
            { id: "quotations", label: `عروض الأسعار (${quotations.length})`, icon: FileSpreadsheet },
            { id: "orders", label: `أوامر البيع (${orders.length})`, icon: CheckCircle2 },
            { id: "deliveries", label: `أذون التسليم والفوترة (${deliveryNotes.length})`, icon: PackageCheck },
            { id: "returns", label: "المرتجعات وإشعارات الدائن", icon: RotateCcw },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
                tab === t.id
                  ? "bg-brand-700 text-white shadow-sm"
                  : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* Quick Create Form (visible when managing quotations/orders) */}
      {canManageOrders && (tab === "quotations" || tab === "orders") ? (
        <Card>
          <CardHeader
            title={
              tab === "quotations"
                ? "إنشاء عرض سعر جديد (Quotation)"
                : "إنشاء وتأكيد أمر بيع (Sales Order)"
            }
            subtitle="التحويل التسلسلي يحافظ على تتبع الكميات دون خصم مزدوج للمخزون عند الفوترة"
          />
          <div className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                العميل *
              </label>
              <select
                value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.name_ar}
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
                التاريخ
              </label>
              <input
                type="date"
                value={docDate}
                onChange={(e) => setDocDate(e.target.value)}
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
                  السعر
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={unitPrice}
                  onChange={(e) => setUnitPrice(e.target.value)}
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
                placeholder="ملاحظات اختيارية..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            {/* GL Routing */}
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                حساب الذمم المدينة (AR)
              </label>
              <select
                value={arGl}
                onChange={(e) => setArGl(e.target.value)}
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
                حساب إيرادات المبيعات + المخزون
              </label>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={salesGl}
                  onChange={(e) => setSalesGl(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  {revAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.account_code} — {a.account_name_ar}
                    </option>
                  ))}
                </select>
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
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                حساب COGS + ضريبة المخرجات
              </label>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={cogsGl}
                  onChange={(e) => setCogsGl(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  {cogsOrExpAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.account_code} — {a.account_name_ar}
                    </option>
                  ))}
                </select>
                <select
                  value={taxGl}
                  onChange={(e) => setTaxGl(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="">بدون ضريبة</option>
                  {liabAccounts.map((a) => (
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
                onClick={tab === "quotations" ? handleCreateQuotation : handleCreateOrder}
                className="rounded-lg bg-brand-700 px-5 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
              >
                {isPending
                  ? "جاري التنفيذ..."
                  : tab === "quotations"
                  ? "حفظ عرض السعر"
                  : "تأكيد أمر البيع"}
              </button>
            </div>
          </div>
        </Card>
      ) : null}

      {/* Quotations List */}
      {tab === "quotations" ? (
        <Card>
          <CardHeader title="عروض الأسعار" />
          <div className="overflow-x-auto p-4">
            <table className="w-full text-start text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                  <th className="py-2 text-start">رقم العرض</th>
                  <th className="py-2 text-start">العميل</th>
                  <th className="py-2 text-start">التاريخ</th>
                  <th className="py-2 text-end">الإجمالي</th>
                  <th className="py-2 text-center">الحالة</th>
                  <th className="py-2 text-end">تحويل</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {quotations.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-400">
                      لا توجد عروض أسعار مسجلة بعد.
                    </td>
                  </tr>
                ) : (
                  quotations.map((q) => (
                    <tr key={q.id}>
                      <td className="py-2.5 font-mono font-bold">{q.quotation_number}</td>
                      <td className="py-2.5">{q.customer_name_ar}</td>
                      <td className="py-2.5 font-mono">{q.quotation_date}</td>
                      <td className="py-2.5 text-end font-mono font-bold">
                        {formatMoney(q.grand_total, currencyCode)}
                      </td>
                      <td className="py-2.5 text-center">
                        <Badge variant={q.status === "converted" ? "emerald" : "brand"}>
                          {SQ_STATUS_LABEL[q.status] ?? q.status}
                        </Badge>
                      </td>
                      <td className="py-2.5 text-end">
                        {canManageOrders && q.status !== "converted" ? (
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => handleConvertQuotation(q.id)}
                            className="inline-flex items-center gap-1 rounded-lg bg-brand-50 px-2.5 py-1 text-[11px] font-semibold text-brand-800 hover:bg-brand-100"
                          >
                            <ArrowLeftRight className="h-3 w-3" />
                            <span>تحويل لأمر بيع</span>
                          </button>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}

      {/* Sales Orders List */}
      {tab === "orders" ? (
        <Card>
          <CardHeader title="أوامر البيع المؤكدة" />
          <div className="overflow-x-auto p-4">
            <table className="w-full text-start text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                  <th className="py-2 text-start">رقم الأمر</th>
                  <th className="py-2 text-start">العميل</th>
                  <th className="py-2 text-start">المستودع</th>
                  <th className="py-2 text-end">الإجمالي</th>
                  <th className="py-2 text-center">الحالة</th>
                  <th className="py-2 text-end">إذن تسليم</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {orders.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-400">
                      لا توجد أوامر بيع مسجلة بعد.
                    </td>
                  </tr>
                ) : (
                  orders.map((o) => {
                    const hasRemaining = o.lines.some((l) => l.qty > (l.qty_delivered ?? 0));
                    return (
                      <tr key={o.id}>
                        <td className="py-2.5 font-mono font-bold">{o.order_number}</td>
                        <td className="py-2.5">{o.customer_name_ar}</td>
                        <td className="py-2.5">{o.warehouse_name_ar}</td>
                        <td className="py-2.5 text-end font-mono font-bold">
                          {formatMoney(o.grand_total, currencyCode)}
                        </td>
                        <td className="py-2.5 text-center">
                          <Badge
                            variant={
                              o.status === "invoiced" || o.status === "delivered"
                                ? "emerald"
                                : "brand"
                            }
                          >
                            {SO_STATUS_LABEL[o.status] ?? o.status}
                          </Badge>
                        </td>
                        <td className="py-2.5 text-end">
                          {canManageOrders && hasRemaining ? (
                            <button
                              type="button"
                              disabled={isPending}
                              onClick={() => handleDeliverFullRemaining(o)}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1 text-[11px] font-semibold text-white hover:bg-emerald-800"
                            >
                              <PackageCheck className="h-3 w-3" />
                              <span>تسليم وصرف مخزون</span>
                            </button>
                          ) : (
                            <span className="text-slate-400">مسلّم</span>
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
      ) : null}

      {/* Delivery Notes & Invoice Creation */}
      {tab === "deliveries" || tab === "returns" ? (
        <Card>
          <CardHeader
            title={
              tab === "deliveries"
                ? "أذون التسليم المرحّلة وإصدار الفواتير المرتبطة"
                : "المرتجعات الجزئية وإشعارات الدائن"
            }
          />
          <div className="overflow-x-auto p-4">
            <table className="w-full text-start text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                  <th className="py-2 text-start">رقم الإذن</th>
                  <th className="py-2 text-start">أمر البيع</th>
                  <th className="py-2 text-start">العميل</th>
                  <th className="py-2 text-end">تكلفة COGS</th>
                  <th className="py-2 text-center">الحالة</th>
                  <th className="py-2 text-end">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {deliveryNotes.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-400">
                      لا توجد أذون تسليم مرحّلة بعد.
                    </td>
                  </tr>
                ) : (
                  deliveryNotes.map((dn) => {
                    const linkedInv = postedInvoices.find((i) => i.delivery_note_id === dn.id);
                    return (
                      <tr key={dn.id}>
                        <td className="py-2.5 font-mono font-bold">{dn.delivery_number}</td>
                        <td className="py-2.5 font-mono">{dn.sales_order_number ?? "—"}</td>
                        <td className="py-2.5">{dn.customer_name_ar}</td>
                        <td className="py-2.5 text-end font-mono">
                          {formatMoney(dn.total_cogs, currencyCode)}
                        </td>
                        <td className="py-2.5 text-center">
                          <Badge variant={dn.status === "posted" ? "emerald" : "amber"}>
                            {dn.status}
                          </Badge>
                        </td>
                        <td className="py-2.5 text-end">
                          <div className="inline-flex items-center gap-2">
                            {linkedInv ? (
                              <Badge variant="brand">{linkedInv.invoice_number}</Badge>
                            ) : canPostSales ? (
                              <button
                                type="button"
                                disabled={isPending}
                                onClick={() => handleInvoiceDelivery(dn.id)}
                                className="inline-flex items-center gap-1 rounded-lg bg-brand-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-brand-800"
                              >
                                <ReceiptText className="h-3 w-3" />
                                <span>إصدار فاتورة مبيعات</span>
                              </button>
                            ) : null}

                            {canReverseSales ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setReturnTarget(dn);
                                  setReturnInvoiceId(linkedInv?.id ?? "");
                                }}
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                              >
                                <RotateCcw className="h-3 w-3" />
                                <span>مرتجع جزئي</span>
                              </button>
                            ) : null}

                            {dn.journal_entry_id ? (
                              <Link
                                href={`/accounting/journals/${dn.journal_entry_id}`}
                                className="text-brand-700 hover:underline dark:text-brand-300"
                              >
                                القيد
                              </Link>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}

      {/* Partial Return Modal */}
      {returnTarget ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              مرتجع جزئي على إذن التسليم {returnTarget.delivery_number}
            </h3>
            <div className="space-y-2">
              {returnTarget.lines.map((l) => {
                const maxRet = Math.max(0, l.qty - l.qty_returned);
                return (
                  <div
                    key={l.id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-800"
                  >
                    <div>
                      <p className="font-semibold">{l.item_name_ar ?? l.item_id}</p>
                      <p className="text-[11px] text-slate-500">
                        المتاح للإرجاع: {maxRet} من أصل {l.qty}
                      </p>
                    </div>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      max={maxRet}
                      value={returnLineQtys[l.id] ?? ""}
                      onChange={(e) =>
                        setReturnLineQtys((prev) => ({ ...prev, [l.id]: e.target.value }))
                      }
                      placeholder="كمية المرتجع"
                      className="w-28 rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                );
              })}
            </div>
            <input
              value={returnReason}
              onChange={(e) => setReturnReason(e.target.value)}
              placeholder="سبب المرتجع وإشعار الدائن *"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReturnTarget(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={isPending}
                onClick={handleSubmitReturn}
                className="rounded-lg bg-rose-700 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-50"
              >
                {isPending ? "جاري الترحيل..." : "ترحيل المرتجع وإشعار الدائن"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
