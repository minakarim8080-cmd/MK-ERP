"use client";

import Link from "next/link";
import { useActionState, useEffect, useMemo, useState, useTransition } from "react";
import {
  Barcode,
  CheckCircle2,
  CreditCard,
  MonitorSmartphone,
  Plus,
  Printer,
  RotateCcw,
  Trash2,
  Wallet,
  Wifi,
} from "lucide-react";
import {
  closePosShiftAction,
  createPosTerminalAction,
  openPosShiftAction,
  postPosSaleAction,
  type PosActionState,
} from "@/app/actions/pos";
import { refundPosOrderAction } from "@/app/actions/phase4-operations";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import { formatMoney } from "@/lib/accounting/format";
import type {
  AccountRecord,
  BranchRecord,
  CustomerRecord,
  ItemRecord,
  PosOrderRecord,
  PosPaymentMethod,
  PosShiftRecord,
  PosTerminalRecord,
  TreasuryAccountRecord,
  WarehouseRecord,
} from "@/types";

const INITIAL_STATE: PosActionState = { status: "idle", message: null };

interface CartItem {
  item: ItemRecord;
  qty: number;
  unit_price: number;
  discount_amount: number;
  tax_rate: number;
}

interface PosWorkbenchProps {
  currencyCode: string;
  terminals: PosTerminalRecord[];
  shifts: PosShiftRecord[];
  recentOrders: PosOrderRecord[];
  items: ItemRecord[];
  customers: CustomerRecord[];
  branches: BranchRecord[];
  warehouses: WarehouseRecord[];
  treasuryAccounts: TreasuryAccountRecord[];
  postableAccounts: AccountRecord[];
  canManageTerminals: boolean;
  canManageShifts: boolean;
  canCheckout: boolean;
  canVoid?: boolean;
}

export function PosWorkbench({
  currencyCode,
  terminals,
  shifts,
  recentOrders,
  items,
  customers,
  branches,
  warehouses,
  treasuryAccounts,
  postableAccounts,
  canManageTerminals,
  canManageShifts,
  canCheckout,
  canVoid = false,
}: PosWorkbenchProps) {
  const { pushToast } = useUiPreferences();
  const [isPending, startTransition] = useTransition();

  const [termState, termAction, termPending] = useActionState(
    createPosTerminalAction,
    INITIAL_STATE
  );
  const [showNewTerminal, setShowNewTerminal] = useState(false);

  const openShifts = useMemo(
    () => shifts.filter((s) => s.status === "open"),
    [shifts]
  );

  const [selectedTerminalId, setSelectedTerminalId] = useState(
    openShifts[0]?.terminal_id ?? terminals[0]?.id ?? ""
  );
  const activeShift = useMemo(
    () => openShifts.find((s) => s.terminal_id === selectedTerminalId) ?? null,
    [openShifts, selectedTerminalId]
  );

  const [openingCash, setOpeningCash] = useState("0");
  const [countedCash, setCountedCash] = useState("0");
  const [closingNotes, setClosingNotes] = useState("");
  const [showCloseShift, setShowCloseShift] = useState(false);
  const [refundOrderTarget, setRefundOrderTarget] = useState<PosOrderRecord | null>(null);
  const [refundReason, setRefundReason] = useState("");

  const handleRefundOrder = () => {
    if (!refundOrderTarget || !activeShift || refundReason.trim().length < 3) {
      pushToast({
        title: "بيانات غير مكتملة",
        description: "يتطلب المرتجع وجود وردية مفتوحة وسبب تدقيقي واضح (3 أحرف على الأقل).",
        variant: "error",
      });
      return;
    }
    startTransition(async () => {
      const res = await refundPosOrderAction({
        orderId: refundOrderTarget.id,
        activeShiftId: activeShift.id,
        refundDate: new Date().toISOString().slice(0, 10),
        reason: refundReason,
      });
      pushToast({
        title: res.status === "success" ? "تم المرتجع" : "تعذّر المرتجع",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
      if (res.status === "success") {
        setRefundOrderTarget(null);
        setRefundReason("");
      }
    });
  };

  const [searchTerm, setSearchTerm] = useState("");
  const [cart, setCart] = useState<CartItem[]>([]);
  const [paymentMethod, setPaymentMethod] = useState<PosPaymentMethod>("cash");
  const [cashPaid, setCashPaid] = useState("");
  const [cardPaid, setCardPaid] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [lastReceiptOrder, setLastReceiptOrder] = useState<string | null>(null);
  const [lastShiftReport, setLastShiftReport] = useState<{
    expectedCash: number;
    countedCash: number;
    cashVariance: number;
    notes: string;
    closedAt: string;
  } | null>(null);

  useEffect(() => {
    if (termState.status !== "idle" && termState.message) {
      pushToast({
        title: termState.status === "success" ? "تم الحفظ" : "خطأ",
        description: termState.message,
        variant: termState.status === "success" ? "success" : "error",
      });
      if (termState.status === "success") setShowNewTerminal(false);
    }
  }, [termState, pushToast]);

  const activeItems = useMemo(() => items.filter((i) => i.is_active), [items]);
  const filteredItems = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return activeItems.slice(0, 24);
    return activeItems
      .filter(
        (i) =>
          i.sku.toLowerCase().includes(q) ||
          (i.barcode ?? "").toLowerCase().includes(q) ||
          i.name_ar.toLowerCase().includes(q) ||
          i.name_en.toLowerCase().includes(q)
      )
      .slice(0, 24);
  }, [activeItems, searchTerm]);

  const addItemToCart = (item: ItemRecord) => {
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.item.id === item.id);
      if (idx >= 0) {
        return prev.map((c, i) => (i === idx ? { ...c, qty: c.qty + 1 } : c));
      }
      return [
        ...prev,
        {
          item,
          qty: 1,
          unit_price: item.default_sale_price,
          discount_amount: 0,
          tax_rate: item.default_tax_rate,
        },
      ];
    });
  };

  const handleBarcodeEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const q = searchTerm.trim().toLowerCase();
    if (!q) return;
    const exact = activeItems.find(
      (i) =>
        i.barcode?.toLowerCase() === q || i.sku.toLowerCase() === q
    );
    const hit = exact ?? filteredItems[0];
    if (hit) {
      addItemToCart(hit);
      setSearchTerm("");
    }
  };

  const totals = useMemo(() => {
    let subtotal = 0;
    let discount = 0;
    let tax = 0;
    for (const c of cart) {
      const gross = c.qty * c.unit_price;
      const net = Math.max(0, gross - c.discount_amount);
      const t = net * (c.tax_rate / 100);
      subtotal += net;
      discount += c.discount_amount;
      tax += t;
    }
    return { subtotal, discount, tax, grandTotal: subtotal + tax };
  }, [cart]);

  const handleOpenShift = () => {
    if (!selectedTerminalId) return;
    startTransition(async () => {
      const res = await openPosShiftAction(
        selectedTerminalId,
        Number(openingCash) || 0
      );
      pushToast({
        title: res.status === "success" ? "تم فتح الوردية" : "تعذّر فتح الوردية",
        description: res.message ?? undefined,
        variant: res.status === "success" ? "success" : "error",
      });
    });
  };

  const handleCloseShift = () => {
    if (!activeShift) return;
    startTransition(async () => {
      const res = await closePosShiftAction(
        activeShift.id,
        Number(countedCash) || 0,
        closingNotes
      );
      if (res.status === "success") {
        setShowCloseShift(false);
        if (res.shiftReport) setLastShiftReport(res.shiftReport);
      }
      pushToast({
        title: res.status === "success" ? "تم إقفال الوردية" : "تعذّر الإقفال",
        description: res.message ?? undefined,
        variant: res.status === "success" ? "success" : "error",
      });
    });
  };

  const handleCheckout = () => {
    if (!activeShift || cart.length === 0) return;

    const gt = Number(totals.grandTotal.toFixed(4));
    let finalCash = 0;
    let finalCard = 0;
    if (paymentMethod === "cash") {
      finalCash = gt;
    } else if (paymentMethod === "card") {
      finalCard = gt;
    } else if (paymentMethod === "mixed") {
      finalCash = Number(cashPaid) || 0;
      finalCard = Number(cardPaid) || 0;
    } else {
      finalCash = Number(cashPaid) || 0;
      finalCard = Number(cardPaid) || 0;
    }

    startTransition(async () => {
      const res = await postPosSaleAction({
        shiftId: activeShift.id,
        orderDate: new Date().toISOString().slice(0, 10),
        paymentMethod,
        cashPaid: finalCash,
        cardPaid: finalCard,
        customerId: customerId || null,
        lines: cart.map((c) => ({
          item_id: c.item.id,
          qty: c.qty,
          unit_price: c.unit_price,
          discount_amount: c.discount_amount,
          tax_rate: c.tax_rate,
        })),
      });

      pushToast({
        title: res.status === "success" ? "تم البيع والترحيل" : "تعذّر إتمام البيع",
        description: res.message ?? undefined,
        variant: res.status === "success" ? "success" : "error",
      });

      if (res.status === "success") {
        setLastReceiptOrder(res.orderNumber ?? null);
        setCart([]);
        setCashPaid("");
        setCardPaid("");
      }
    });
  };

  return (
    <div className="space-y-5">
      {/* Shift & Terminal Bar */}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <MonitorSmartphone className="h-5 w-5 text-brand-600" />
            <div>
              <label className="block text-[11px] font-medium text-slate-500">
                نقطة البيع (الفرع / المستودع)
              </label>
              <select
                value={selectedTerminalId}
                onChange={(e) => setSelectedTerminalId(e.target.value)}
                className="mt-0.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="">اختر نقطة البيع...</option>
                {terminals
                  .filter((t) => t.is_active)
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.code} — {t.name_ar} ({t.branch_name ?? ""})
                    </option>
                  ))}
              </select>
            </div>

            {activeShift ? (
              <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs dark:border-emerald-900 dark:bg-emerald-950/30">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                <div>
                  <p className="font-bold text-emerald-900 dark:text-emerald-200">
                    وردية مفتوحة: {activeShift.shift_number}
                  </p>
                  <p className="text-[11px] text-emerald-700 dark:text-emerald-400">
                    عهدة البداية: {formatMoney(activeShift.opening_cash, currencyCode)}
                  </p>
                </div>
              </div>
            ) : selectedTerminalId && canManageShifts ? (
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={openingCash}
                  onChange={(e) => setOpeningCash(e.target.value)}
                  placeholder="عهدة الدرج الافتتاحية"
                  className="w-36 rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                />
                <button
                  type="button"
                  disabled={isPending}
                  onClick={handleOpenShift}
                  className="rounded-lg bg-emerald-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                >
                  فتح وردية كاشير
                </button>
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={activeShift ? "emerald" : "amber"}>
              {activeShift
                ? `وردية مفتوحة: ${activeShift.shift_number}`
                : "لا توجد وردية مفتوحة"}
            </Badge>
            <Badge variant="emerald">
              <span className="inline-flex items-center gap-1">
                <Wifi className="h-3 w-3" />
                متصل مباشر بالخادم — Live Sync
              </span>
            </Badge>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>طباعة إيصال / ملخص</span>
            </button>
            {activeShift && canManageShifts ? (
              <button
                type="button"
                onClick={() => setShowCloseShift((p) => !p)}
                className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
              >
                جرد وإقفال الوردية
              </button>
            ) : null}

            {canManageTerminals ? (
              <button
                type="button"
                onClick={() => setShowNewTerminal((p) => !p)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>تعريف نقطة بيع</span>
              </button>
            ) : null}
          </div>
        </div>

        {showCloseShift && activeShift ? (
          <div className="mt-4 border-t border-slate-100 pt-4 dark:border-slate-800">
            <p className="mb-2 text-xs font-bold text-slate-800 dark:text-slate-200">
              إقفال الوردية {activeShift.shift_number} ومطابقة النقدية الفعلية بالدرج
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <input
                type="number"
                step="0.01"
                min="0"
                value={countedCash}
                onChange={(e) => setCountedCash(e.target.value)}
                placeholder="النقدية الفعلية المعدودة بالدرج *"
                className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
              />
              <input
                value={closingNotes}
                onChange={(e) => setClosingNotes(e.target.value)}
                placeholder="ملاحظات الإقفال..."
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
              <button
                type="button"
                disabled={isPending}
                onClick={handleCloseShift}
                className="rounded-lg bg-amber-700 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-800"
              >
                اعتماد الجرد وإغلاق الوردية
              </button>
            </div>
          </div>
        ) : null}

        {showNewTerminal ? (
          <form
            action={termAction}
            className="mt-4 grid grid-cols-1 gap-3 border-t border-slate-100 pt-4 dark:border-slate-800 sm:grid-cols-3"
          >
            <input
              name="code"
              required
              placeholder="كود نقطة البيع (POS-MAADI-1)"
              className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
            />
            <input
              name="name_ar"
              required
              placeholder="الاسم بالعربية (كاشير المعادي 1)"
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
              required
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="">الفرع *</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name_ar || b.name}
                </option>
              ))}
            </select>
            <select
              name="warehouse_id"
              required
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="">مستودع الصرف *</option>
              {warehouses
                .filter((w) => w.is_active)
                .map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} — {w.name_ar}
                  </option>
                ))}
            </select>
            <input
              name="max_discount_percent"
              type="number"
              step="0.5"
              defaultValue="10"
              placeholder="أقصى خصم مسموح %"
              className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
            />

            <select
              name="cash_treasury_account_id"
              required
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="">خزينة الكاشير النقدية *</option>
              {treasuryAccounts
                .filter((t) => t.is_active && t.account_kind === "cashbox")
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.code} — {t.name_ar}
                  </option>
                ))}
            </select>
            <select
              name="bank_treasury_account_id"
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="">حساب ماكينة البطاقات (اختياري)</option>
              {treasuryAccounts
                .filter((t) => t.is_active && t.account_kind === "bank")
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.code} — {t.name_ar}
                  </option>
                ))}
            </select>
            <select
              name="sales_gl_account_id"
              required
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="">حساب إيراد المبيعات (GL) *</option>
              {postableAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.account_code} — {a.account_name_ar}
                </option>
              ))}
            </select>

            <select
              name="tax_gl_account_id"
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="">حساب ضريبة المخرجات (GL)</option>
              {postableAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.account_code} — {a.account_name_ar}
                </option>
              ))}
            </select>
            <select
              name="cogs_gl_account_id"
              required
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="">حساب تكلفة البضاعة المباعة (COGS) *</option>
              {postableAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.account_code} — {a.account_name_ar}
                </option>
              ))}
            </select>
            <select
              name="inventory_gl_account_id"
              required
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="">حساب أصل المخزون (Inventory GL) *</option>
              {postableAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.account_code} — {a.account_name_ar}
                </option>
              ))}
            </select>

            <div className="flex justify-end sm:col-span-3">
              <button
                type="submit"
                disabled={termPending}
                className="rounded-lg bg-brand-700 px-5 py-2 text-xs font-semibold text-white hover:bg-brand-800"
              >
                {termPending ? "جاري الحفظ..." : "حفظ نقطة البيع"}
              </button>
            </div>
          </form>
        ) : null}
      </Card>

      {!activeShift ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50/90 px-4 py-3 text-xs text-amber-950 dark:border-amber-700/60 dark:bg-amber-950/35 dark:text-amber-100">
          <div className="space-y-0.5">
            <p className="font-bold">لا توجد وردية كاشير مفتوحة حاليًا</p>
            <p className="text-[11px] text-amber-800 dark:text-amber-300">
              {selectedTerminalId
                ? "افتح وردية جديدة مباشرة لتفعيل إضافة الأصناف وإتمام البيع."
                : "اختر نقطة بيع أولاً أو عرّف نقطة بيع جديدة ثم افتح وردية للبدء."}
            </p>
          </div>
          {selectedTerminalId && canManageShifts ? (
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="number"
                step="0.01"
                min="0"
                value={openingCash}
                onChange={(e) => setOpeningCash(e.target.value)}
                placeholder="عهدة البداية"
                className="h-9 w-32 rounded-lg border border-amber-300 bg-white px-2.5 font-mono text-xs text-slate-900 dark:border-amber-700 dark:bg-slate-900 dark:text-slate-100"
              />
              <button
                type="button"
                disabled={isPending}
                onClick={handleOpenShift}
                className="inline-flex h-9 items-center rounded-lg bg-emerald-700 px-4 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                فتح وردية الآن
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Main Split Cashier Grid */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* Product Catalog & Barcode Scanner */}
        <div className="space-y-4 xl:col-span-7">
          <Card>
            <div className="flex items-center gap-2.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:bg-slate-800">
              <Barcode className="h-4 w-4 text-brand-600" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                onKeyDown={handleBarcodeEnter}
                placeholder="امسح الباركود أو اكتب كود SKU أو اسم الصنف ثم اضغط Enter..."
                className="flex-1 bg-transparent text-xs focus:outline-none"
              />
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {filteredItems.length === 0 ? (
                <p className="col-span-3 py-8 text-center text-xs text-slate-500">
                  لا توجد أصناف مطابقة. أضف أصنافًا من دليل الأصناف أولًا.
                </p>
              ) : (
                filteredItems.map((it) => (
                  <button
                    key={it.id}
                    type="button"
                    disabled={!activeShift}
                    onClick={() => addItemToCart(it)}
                    className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-3 text-start transition-all hover:border-brand-400 hover:shadow-sm disabled:opacity-50 dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div>
                      <p className="font-mono text-[10px] text-slate-400">{it.sku}</p>
                      <p className="mt-0.5 line-clamp-2 text-xs font-bold text-slate-900 dark:text-slate-100">
                        {it.name_ar}
                      </p>
                    </div>
                    <div className="mt-2 flex items-center justify-between">
                      <span className="font-mono text-xs font-bold text-brand-700 dark:text-brand-300">
                        {formatMoney(it.default_sale_price, currencyCode)}
                      </span>
                      <Plus className="h-3.5 w-3.5 text-slate-400" />
                    </div>
                  </button>
                ))
              )}
            </div>
          </Card>

          {/* Recent POS Orders */}
          <Card>
            <h3 className="mb-3 text-sm font-bold text-slate-900 dark:text-slate-100">
              أحدث فواتير نقطة البيع
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-start text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                    <th className="py-2 text-start">رقم الفاتورة</th>
                    <th className="py-2 text-start">الدفع</th>
                    <th className="py-2 text-center">الحالة</th>
                    <th className="py-2 text-end">الإجمالي</th>
                    <th className="py-2 text-end">القيد / المرتجع</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {recentOrders.slice(0, 8).map((o) => {
                    const isRefundRow = o.order_type === "refund";
                    const canRefundThis =
                      canVoid &&
                      Boolean(activeShift) &&
                      !isRefundRow &&
                      o.status === "completed";
                    return (
                      <tr key={o.id}>
                        <td className="py-2 font-mono font-semibold">{o.order_number}</td>
                        <td className="py-2">
                          <Badge variant="slate">{o.payment_method}</Badge>
                        </td>
                        <td className="py-2 text-center">
                          {isRefundRow ? (
                            <Badge variant="amber">مرتجع</Badge>
                          ) : o.status === "refunded" ? (
                            <Badge variant="rose">تم رده</Badge>
                          ) : (
                            <Badge variant="emerald">مكتمل</Badge>
                          )}
                        </td>
                        <td className="py-2 text-end font-mono font-bold tabular-nums">
                          {isRefundRow ? "-" : ""}
                          {formatMoney(o.grand_total, currencyCode)}
                        </td>
                        <td className="py-2 text-end">
                          <div className="inline-flex items-center gap-2">
                            {canRefundThis ? (
                              <button
                                type="button"
                                onClick={() => setRefundOrderTarget(o)}
                                className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                              >
                                <RotateCcw className="h-3 w-3" />
                                <span>مرتجع</span>
                              </button>
                            ) : null}
                            {o.journal_entry_id ? (
                              <Link
                                href={`/accounting/journals/${o.journal_entry_id}`}
                                className="text-brand-700 hover:underline dark:text-brand-300"
                              >
                                عرض القيد
                              </Link>
                            ) : (
                              "—"
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </div>

        {/* Active Cart & Checkout Panel */}
        <div className="xl:col-span-5">
          <Card className="sticky top-20 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                سلة المبيعات الحالية ({cart.length})
              </h2>
              {lastReceiptOrder ? (
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>طباعة آخر إيصال ({lastReceiptOrder})</span>
                </button>
              ) : null}
            </div>

            {cart.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-400">
                {activeShift
                  ? "اضغط على أي صنف أو امسح الباركود لإضافته للسلة."
                  : "افتح وردية كاشير أولًا لتفعيل البيع."}
              </p>
            ) : (
              <div className="max-h-72 space-y-2 overflow-y-auto">
                {cart.map((c, idx) => (
                  <div
                    key={c.item.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/70 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-800/40"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold text-slate-900 dark:text-slate-100">
                        {c.item.name_ar}
                      </p>
                      <p className="font-mono text-[10px] text-slate-500">
                        {formatMoney(c.unit_price, currencyCode)} • ضريبة {c.tax_rate}%
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min="1"
                        step="1"
                        value={c.qty}
                        onChange={(e) => {
                          const qty = Math.max(1, Number(e.target.value) || 1);
                          setCart((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, qty } : x))
                          );
                        }}
                        className="w-14 rounded border border-slate-300 px-1.5 py-1 text-center font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setCart((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="rounded p-1 text-slate-400 hover:text-rose-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Payment Method */}
            <div className="space-y-2.5 border-t border-slate-100 pt-3 dark:border-slate-800">
              <div className="grid grid-cols-4 gap-1.5 text-xs">
                {(
                  [
                    { id: "cash", label: "نقدي", icon: Wallet },
                    { id: "card", label: "بطاقة", icon: CreditCard },
                    { id: "mixed", label: "مختلط", icon: MonitorSmartphone },
                    { id: "credit", label: "آجل", icon: CheckCircle2 },
                  ] as const
                ).map((pm) => {
                  const Icon = pm.icon;
                  return (
                    <button
                      key={pm.id}
                      type="button"
                      onClick={() => setPaymentMethod(pm.id)}
                      className={`flex flex-col items-center gap-1 rounded-lg border py-2 font-semibold transition-colors ${
                        paymentMethod === pm.id
                          ? "border-brand-600 bg-brand-50 text-brand-800 dark:bg-brand-950/40 dark:text-brand-200"
                          : "border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span>{pm.label}</span>
                    </button>
                  );
                })}
              </div>

              {(paymentMethod === "mixed" || paymentMethod === "credit") && (
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={cashPaid}
                    onChange={(e) => setCashPaid(e.target.value)}
                    placeholder="المدفوع نقدًا"
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={cardPaid}
                    onChange={(e) => setCardPaid(e.target.value)}
                    placeholder="المدفوع بالبطاقة"
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              )}

              {paymentMethod === "credit" ? (
                <select
                  value={customerId}
                  onChange={(e) => setCustomerId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="">اختر العميل للبيع الآجل *</option>
                  {customers
                    .filter((c) => c.is_active)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} — {c.name_ar}
                      </option>
                    ))}
                </select>
              ) : null}
            </div>

            {/* Totals & Checkout Button */}
            <div className="space-y-1.5 rounded-xl bg-slate-50 p-3 text-xs dark:bg-slate-800/60">
              <div className="flex justify-between text-slate-500">
                <span>الصافي:</span>
                <span className="font-mono tabular-nums">
                  {formatMoney(totals.subtotal, currencyCode)}
                </span>
              </div>
              <div className="flex justify-between text-slate-500">
                <span>الضريبة (VAT):</span>
                <span className="font-mono tabular-nums">
                  {formatMoney(totals.tax, currencyCode)}
                </span>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-1.5 text-sm font-bold dark:border-slate-700">
                <span>المطلوب تحصيله:</span>
                <span className="font-mono text-brand-700 dark:text-brand-300">
                  {formatMoney(totals.grandTotal, currencyCode)}
                </span>
              </div>
            </div>

            {canCheckout ? (
              <button
                type="button"
                disabled={!activeShift || cart.length === 0 || isPending}
                onClick={handleCheckout}
                className="w-full rounded-xl bg-brand-700 py-3 text-xs font-bold text-white shadow-sm hover:bg-brand-800 disabled:opacity-50"
              >
                {isPending
                  ? "جاري الإصدار والترحيل..."
                  : `إتمام البيع وترحيل القيد (${formatMoney(totals.grandTotal, currencyCode)})`}
              </button>
            ) : null}
          </Card>
        </div>
      </div>

      {lastShiftReport ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                تقرير إغلاق الوردية (Z-Report)
              </h3>
              <Badge
                variant={
                  lastShiftReport.cashVariance === 0
                    ? "emerald"
                    : lastShiftReport.cashVariance < 0
                      ? "rose"
                      : "amber"
                }
              >
                {lastShiftReport.cashVariance === 0 ? "متطابق" : "يوجد فرق"}
              </Badge>
            </div>
            <div className="space-y-2 rounded-xl bg-slate-50 p-3 text-xs dark:bg-slate-800/60">
              <div className="flex justify-between">
                <span className="text-slate-500">النقدية المتوقعة:</span>
                <span className="font-mono font-bold">
                  {formatMoney(lastShiftReport.expectedCash, currencyCode)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">النقدية المعدودة فعليًا:</span>
                <span className="font-mono font-bold">
                  {formatMoney(lastShiftReport.countedCash, currencyCode)}
                </span>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-2 dark:border-slate-700">
                <span className="font-semibold text-slate-700 dark:text-slate-300">
                  فرق النقدية (Variance):
                </span>
                <span
                  className={`font-mono font-bold ${
                    lastShiftReport.cashVariance < 0
                      ? "text-rose-600"
                      : lastShiftReport.cashVariance > 0
                        ? "text-amber-600"
                        : "text-emerald-600"
                  }`}
                >
                  {formatMoney(lastShiftReport.cashVariance, currencyCode)}
                </span>
              </div>
              {lastShiftReport.notes ? (
                <p className="pt-1 text-[11px] text-slate-500">
                  ملاحظات: {lastShiftReport.notes}
                </p>
              ) : null}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>طباعة</span>
              </button>
              <button
                type="button"
                onClick={() => setLastShiftReport(null)}
                className="rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {refundOrderTarget ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              مرتجع فاتورة نقطة البيع {refundOrderTarget.order_number}
            </h3>
            <p className="text-xs text-slate-500">
              سيتم رد إجمالي {formatMoney(refundOrderTarget.grand_total, currencyCode)} وعكس القيد المحاسبي وإرجاع الأصناف للمخزون.
            </p>
            <input
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
              placeholder="سبب المرتجع (مطلوب في سجل التدقيق) *"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setRefundOrderTarget(null);
                  setRefundReason("");
                }}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 dark:border-slate-700"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={isPending}
                onClick={handleRefundOrder}
                className="rounded-lg bg-rose-700 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-50"
              >
                {isPending ? "جاري التنفيذ..." : "تأكيد المرتجع"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
