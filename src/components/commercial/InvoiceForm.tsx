"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { Plus, Save, Send, Trash2 } from "lucide-react";
import {
  createPurchaseInvoiceAction,
  createSalesInvoiceAction,
  type InvoiceLineInput,
} from "@/app/actions/commercial";
import { Card } from "@/components/ui/Card";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import { formatMoney } from "@/lib/accounting/format";
import type {
  AccountRecord,
  BranchRecord,
  CostCenterRecord,
  CustomerRecord,
  InvoicePaymentMode,
  ItemRecord,
  SupplierRecord,
  TaxRateRecord,
  WarehouseRecord,
} from "@/types";

interface DraftLine {
  key: string;
  item_id: string;
  description: string;
  qty: string;
  unit_amount: string;
  discount_amount: string;
  tax_rate: string;
  cost_center_id: string;
}

interface InvoiceFormProps {
  mode: "sales" | "purchases";
  currencyCode: string;
  customers?: CustomerRecord[];
  suppliers?: SupplierRecord[];
  branches: BranchRecord[];
  warehouses: WarehouseRecord[];
  items: ItemRecord[];
  postableAccounts: AccountRecord[];
  costCenters: CostCenterRecord[];
  taxRates: TaxRateRecord[];
  defaultBranchId: string | null;
  canPost: boolean;
}

function makeLine(defaultTax = 0): DraftLine {
  return {
    key: Math.random().toString(36).slice(2),
    item_id: "",
    description: "",
    qty: "1",
    unit_amount: "0",
    discount_amount: "0",
    tax_rate: String(defaultTax),
    cost_center_id: "",
  };
}

export function InvoiceForm({
  mode,
  currencyCode,
  customers = [],
  suppliers = [],
  branches,
  warehouses,
  items,
  postableAccounts,
  costCenters,
  taxRates,
  defaultBranchId,
  canPost,
}: InvoiceFormProps) {
  const router = useRouter();
  const { pushToast } = useUiPreferences();
  const [isPending, startTransition] = useTransition();

  const today = new Date().toISOString().slice(0, 10);
  const defaultTaxRate = taxRates.find((t) => t.is_default)?.rate_percent ?? 0;

  const [partyId, setPartyId] = useState("");
  const [paymentMode, setPaymentMode] = useState<InvoicePaymentMode>("credit");
  const [invoiceDate, setInvoiceDate] = useState(today);
  const [dueDate, setDueDate] = useState(today);
  const [branchId, setBranchId] = useState(defaultBranchId ?? "");
  const [warehouseId, setWarehouseId] = useState(
    warehouses.find((w) => w.is_active)?.id ?? ""
  );
  const [referenceNumber, setReferenceNumber] = useState("");
  const [notes, setNotes] = useState("");

  // GL Mapping Accounts
  const [partyGlId, setPartyGlId] = useState("");
  const [primaryGlId, setPrimaryGlId] = useState(""); // Sales Revenue (sales) or Inventory/Purchases (purchases)
  const [taxGlId, setTaxGlId] = useState(
    mode === "sales"
      ? (taxRates.find((t) => t.is_default)?.output_tax_gl_account_id ?? "")
      : (taxRates.find((t) => t.is_default)?.input_tax_gl_account_id ?? "")
  );
  const [cogsGlId, setCogsGlId] = useState("");
  const [inventoryGlId, setInventoryGlId] = useState("");

  const [lines, setLines] = useState<DraftLine[]>([makeLine(defaultTaxRate)]);

  const activeItems = useMemo(() => items.filter((i) => i.is_active), [items]);
  const itemById = useMemo(
    () => new Map(activeItems.map((i) => [i.id, i])),
    [activeItems]
  );

  const handlePartyChange = (newId: string) => {
    setPartyId(newId);
    if (mode === "sales") {
      const c = customers.find((x) => x.id === newId);
      if (c) {
        if (c.receivable_gl_account_id) setPartyGlId(c.receivable_gl_account_id);
        if (c.payment_terms_days > 0) {
          const d = new Date(invoiceDate);
          d.setDate(d.getDate() + c.payment_terms_days);
          setDueDate(d.toISOString().slice(0, 10));
        }
      }
    } else {
      const s = suppliers.find((x) => x.id === newId);
      if (s) {
        if (s.payable_gl_account_id) setPartyGlId(s.payable_gl_account_id);
        if (s.payment_terms_days > 0) {
          const d = new Date(invoiceDate);
          d.setDate(d.getDate() + s.payment_terms_days);
          setDueDate(d.toISOString().slice(0, 10));
        }
      }
    }
  };

  const handleItemChange = (key: string, itemId: string) => {
    const it = itemById.get(itemId);
    setLines((prev) =>
      prev.map((l) => {
        if (l.key !== key) return l;
        if (!it) return { ...l, item_id: itemId };
        return {
          ...l,
          item_id: itemId,
          description: it.name_ar,
          unit_amount: String(
            mode === "sales" ? it.default_sale_price : it.default_purchase_cost
          ),
          tax_rate: String(it.default_tax_rate || defaultTaxRate),
        };
      })
    );

    if (it) {
      if (mode === "sales") {
        if (!primaryGlId && it.sales_gl_account_id)
          setPrimaryGlId(it.sales_gl_account_id);
        if (!cogsGlId && it.cogs_gl_account_id) setCogsGlId(it.cogs_gl_account_id);
        if (!inventoryGlId && it.inventory_gl_account_id)
          setInventoryGlId(it.inventory_gl_account_id);
      } else {
        if (!primaryGlId && it.inventory_gl_account_id)
          setPrimaryGlId(it.inventory_gl_account_id);
      }
    }
  };

  const updateLine = (key: string, patch: Partial<DraftLine>) => {
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  };

  const removeLine = (key: string) => {
    setLines((prev) => (prev.length > 1 ? prev.filter((l) => l.key !== key) : prev));
  };

  const summary = useMemo(() => {
    let subtotal = 0;
    let discount = 0;
    let tax = 0;
    for (const l of lines) {
      const qty = Math.max(0, Number(l.qty) || 0);
      const unit = Math.max(0, Number(l.unit_amount) || 0);
      const disc = Math.max(0, Number(l.discount_amount) || 0);
      const rate = Math.max(0, Number(l.tax_rate) || 0);
      const gross = qty * unit;
      const net = Math.max(0, gross - disc);
      const lineTax = net * (rate / 100);
      subtotal += net;
      discount += disc;
      tax += lineTax;
    }
    return { subtotal, discount, tax, grandTotal: subtotal + tax };
  }, [lines]);

  const handleSubmit = (postImmediately: boolean) => {
    const validLines: InvoiceLineInput[] = lines
      .filter((l) => l.item_id && Number(l.qty) > 0)
      .map((l) => ({
        item_id: l.item_id,
        description: l.description,
        qty: Number(l.qty),
        unit_amount: Number(l.unit_amount) || 0,
        discount_amount: Number(l.discount_amount) || 0,
        tax_rate: Number(l.tax_rate) || 0,
        cost_center_id: l.cost_center_id || null,
      }));

    if (validLines.length === 0) {
      pushToast({
        title: "بيانات غير مكتملة",
        description: "يرجى إضافة صنف واحد على الأقل بكمية موجبة.",
        variant: "error",
      });
      return;
    }

    startTransition(async () => {
      const res =
        mode === "sales"
          ? await createSalesInvoiceAction({
              payment_mode: paymentMode,
              invoice_date: invoiceDate,
              due_date: dueDate,
              customer_id: partyId,
              branch_id: branchId || null,
              warehouse_id: warehouseId || null,
              receivable_gl_account_id: partyGlId,
              sales_gl_account_id: primaryGlId,
              tax_gl_account_id: taxGlId || null,
              cogs_gl_account_id: cogsGlId || null,
              inventory_gl_account_id: inventoryGlId || null,
              reference_number: referenceNumber || null,
              notes: notes || null,
              lines: validLines,
              postImmediately,
            })
          : await createPurchaseInvoiceAction({
              payment_mode: paymentMode,
              invoice_date: invoiceDate,
              due_date: dueDate,
              supplier_id: partyId,
              supplier_invoice_number: referenceNumber || null,
              branch_id: branchId || null,
              warehouse_id: warehouseId || null,
              payable_gl_account_id: partyGlId,
              inventory_gl_account_id: primaryGlId,
              tax_gl_account_id: taxGlId || null,
              notes: notes || null,
              lines: validLines,
              postImmediately,
            });

      pushToast({
        title: res.status === "success" ? "تم التنفيذ بنجاح" : "تعذّر التنفيذ",
        description: res.message ?? undefined,
        variant: res.status === "success" ? "success" : "error",
      });

      if (res.invoiceId) {
        router.push(`/${mode}/${res.invoiceId}`);
      }
    });
  };

  return (
    <div className="space-y-5">
      <Card>
        <h2 className="mb-4 text-sm font-bold text-slate-900 dark:text-slate-100">
          {mode === "sales"
            ? "البيانات الأساسية لفاتورة المبيعات (IFRS 15 + IAS 2)"
            : "البيانات الأساسية لفاتورة المشتريات (IAS 2 + AP)"}
        </h2>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
              {mode === "sales" ? "العميل *" : "المورد *"}
            </label>
            <select
              value={partyId}
              onChange={(e) => handlePartyChange(e.target.value)}
              required
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="">
                {mode === "sales" ? "اختر العميل..." : "اختر المورد..."}
              </option>
              {mode === "sales"
                ? customers
                    .filter((c) => c.is_active)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} — {c.name_ar}
                      </option>
                    ))
                : suppliers
                    .filter((s) => s.is_active)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.code} — {s.name_ar}
                      </option>
                    ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
              طريقة السداد
            </label>
            <select
              value={paymentMode}
              onChange={(e) => setPaymentMode(e.target.value as InvoicePaymentMode)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="credit">آجل (يُرحل لكشف حساب {mode === "sales" ? "العميل" : "المورد"})</option>
              <option value="cash">نقدي (مباشر على حساب النقدية)</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
              {mode === "sales" ? "رقم المرجع / أمر البيع" : "رقم فاتورة المورد"}
            </label>
            <input
              value={referenceNumber}
              onChange={(e) => setReferenceNumber(e.target.value)}
              placeholder="اختياري"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
              تاريخ الفاتورة *
            </label>
            <input
              type="date"
              value={invoiceDate}
              onChange={(e) => setInvoiceDate(e.target.value)}
              required
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
              تاريخ الاستحقاق *
            </label>
            <input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              required
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                الفرع
              </label>
              <select
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-2 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="">بدون فرع</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name_ar || b.name}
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
                className="w-full rounded-lg border border-slate-300 px-2 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="">اختر مستودع...</option>
                {warehouses
                  .filter((w) => w.is_active)
                  .map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.code} — {w.name_ar}
                    </option>
                  ))}
              </select>
            </div>
          </div>
        </div>

        {/* GL Accounts Binding */}
        <div className="mt-4 border-t border-slate-100 pt-4 dark:border-slate-800">
          <p className="mb-2.5 text-xs font-bold text-slate-700 dark:text-slate-300">
            حسابات الربط المحاسبي (تُستخدم لتوليد القيد المزدوج ذريًا عند الترحيل)
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-500">
                {mode === "sales"
                  ? "حساب العملاء / النقدية (مدين) *"
                  : "حساب الموردين / النقدية (دائن) *"}
              </label>
              <select
                value={partyGlId}
                onChange={(e) => setPartyGlId(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="">اختر الحساب...</option>
                {postableAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.account_code} — {a.account_name_ar}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-500">
                {mode === "sales"
                  ? "حساب إيرادات المبيعات (دائن) *"
                  : "حساب أصل المخزون / المشتريات (مدين) *"}
              </label>
              <select
                value={primaryGlId}
                onChange={(e) => setPrimaryGlId(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="">اختر الحساب...</option>
                {postableAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.account_code} — {a.account_name_ar}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-500">
                {mode === "sales"
                  ? "حساب ضريبة المخرجات (VAT Output)"
                  : "حساب ضريبة المدخلات (VAT Input)"}
              </label>
              <select
                value={taxGlId}
                onChange={(e) => setTaxGlId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="">بدون ضريبة</option>
                {postableAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.account_code} — {a.account_name_ar}
                  </option>
                ))}
              </select>
            </div>

            {mode === "sales" ? (
              <>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-500">
                    حساب تكلفة البضاعة المباعة (COGS — مدين)
                  </label>
                  <select
                    value={cogsGlId}
                    onChange={(e) => setCogsGlId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="">مطلوب للأصناف المخزنية...</option>
                    {postableAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.account_code} — {a.account_name_ar}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-500">
                    حساب أصل المخزون (دائن عند الصرف)
                  </label>
                  <select
                    value={inventoryGlId}
                    onChange={(e) => setInventoryGlId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="">مطلوب للأصناف المخزنية...</option>
                    {postableAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.account_code} — {a.account_name_ar}
                      </option>
                    ))}
                  </select>
                </div>
              </>
            ) : null}
          </div>
        </div>
      </Card>

      {/* Invoice Lines Table */}
      <Card>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            بنود وأصناف الفاتورة
          </h2>
          <button
            type="button"
            onClick={() => setLines((prev) => [...prev, makeLine(defaultTaxRate)])}
            className="inline-flex items-center gap-1 rounded-lg border border-brand-200 bg-brand-50 px-3 py-1.5 text-xs font-semibold text-brand-800 hover:bg-brand-100 dark:border-brand-900 dark:bg-brand-950/40 dark:text-brand-200"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>إضافة سطر</span>
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] text-start text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                <th className="py-2 pe-2 text-start">الصنف *</th>
                <th className="py-2 px-2 text-start">الكمية</th>
                <th className="py-2 px-2 text-start">
                  {mode === "sales" ? "سعر الوحدة" : "تكلفة الوحدة"}
                </th>
                <th className="py-2 px-2 text-start">خصم السطر</th>
                <th className="py-2 px-2 text-start">الضريبة %</th>
                <th className="py-2 px-2 text-start">مركز التكلفة</th>
                <th className="py-2 px-2 text-end">إجمالي السطر</th>
                <th className="py-2 ps-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {lines.map((l) => {
                const qty = Math.max(0, Number(l.qty) || 0);
                const unit = Math.max(0, Number(l.unit_amount) || 0);
                const disc = Math.max(0, Number(l.discount_amount) || 0);
                const rate = Math.max(0, Number(l.tax_rate) || 0);
                const net = Math.max(0, qty * unit - disc);
                const total = net + net * (rate / 100);

                return (
                  <tr key={l.key}>
                    <td className="py-2 pe-2">
                      <select
                        value={l.item_id}
                        onChange={(e) => handleItemChange(l.key, e.target.value)}
                        className="w-52 rounded-md border border-slate-300 px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                      >
                        <option value="">اختر صنفًا...</option>
                        {activeItems.map((it) => (
                          <option key={it.id} value={it.id}>
                            {it.sku} — {it.name_ar}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2 px-2">
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        value={l.qty}
                        onChange={(e) => updateLine(l.key, { qty: e.target.value })}
                        className="w-20 rounded-md border border-slate-300 px-2 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                      />
                    </td>
                    <td className="py-2 px-2">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={l.unit_amount}
                        onChange={(e) =>
                          updateLine(l.key, { unit_amount: e.target.value })
                        }
                        className="w-24 rounded-md border border-slate-300 px-2 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                      />
                    </td>
                    <td className="py-2 px-2">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={l.discount_amount}
                        onChange={(e) =>
                          updateLine(l.key, { discount_amount: e.target.value })
                        }
                        className="w-20 rounded-md border border-slate-300 px-2 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                      />
                    </td>
                    <td className="py-2 px-2">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        max="100"
                        value={l.tax_rate}
                        onChange={(e) =>
                          updateLine(l.key, { tax_rate: e.target.value })
                        }
                        className="w-16 rounded-md border border-slate-300 px-2 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                      />
                    </td>
                    <td className="py-2 px-2">
                      <select
                        value={l.cost_center_id}
                        onChange={(e) =>
                          updateLine(l.key, { cost_center_id: e.target.value })
                        }
                        className="w-32 rounded-md border border-slate-300 px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                      >
                        <option value="">بدون</option>
                        {costCenters
                          .filter((cc) => cc.is_active)
                          .map((cc) => (
                            <option key={cc.id} value={cc.id}>
                              {cc.code} — {cc.name_ar}
                            </option>
                          ))}
                      </select>
                    </td>
                    <td className="py-2 px-2 text-end font-mono font-semibold tabular-nums">
                      {formatMoney(total, currencyCode)}
                    </td>
                    <td className="py-2 ps-2 text-end">
                      <button
                        type="button"
                        onClick={() => removeLine(l.key)}
                        className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        aria-label="حذف السطر"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Totals & Notes */}
        <div className="mt-5 grid grid-cols-1 gap-4 border-t border-slate-100 pt-4 dark:border-slate-800 md:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
              ملاحظات الفاتورة
            </label>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="شروط التسليم أو ملاحظات إضافية..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
          </div>

          <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50/80 p-4 text-xs dark:border-slate-800 dark:bg-slate-800/50">
            <div className="flex justify-between">
              <span className="text-slate-500">الصافي قبل الضريبة:</span>
              <span className="font-mono font-semibold tabular-nums">
                {formatMoney(summary.subtotal, currencyCode)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">إجمالي الخصم:</span>
              <span className="font-mono tabular-nums text-amber-700 dark:text-amber-400">
                {formatMoney(summary.discount, currencyCode)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">إجمالي الضريبة (VAT):</span>
              <span className="font-mono tabular-nums">
                {formatMoney(summary.tax, currencyCode)}
              </span>
            </div>
            <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-bold dark:border-slate-700">
              <span>الإجمالي النهائي:</span>
              <span className="font-mono tabular-nums text-brand-700 dark:text-brand-300">
                {formatMoney(summary.grandTotal, currencyCode)}
              </span>
            </div>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            disabled={isPending}
            onClick={() => handleSubmit(false)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <Save className="h-4 w-4" />
            <span>حفظ كمسودة</span>
          </button>
          {canPost ? (
            <button
              type="button"
              disabled={isPending || summary.grandTotal <= 0}
              onClick={() => handleSubmit(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-5 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
              <span>
                {isPending
                  ? "جاري الترحيل..."
                  : "حفظ وترحيل ذري (مخزون + أستاذ عام)"}
              </span>
            </button>
          ) : null}
        </div>
      </Card>
    </div>
  );
}
