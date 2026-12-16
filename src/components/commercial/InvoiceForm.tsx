"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import {
  ChevronDown,
  ChevronUp,
  Eye,
  Info,
  Plus,
  Save,
  Send,
  Trash2,
} from "lucide-react";
import {
  createPurchaseInvoiceAction,
  createSalesInvoiceAction,
  type InvoiceLineInput,
} from "@/app/actions/commercial";
import { Card } from "@/components/ui/Card";
import { PostingBlockersPanel } from "@/components/ui/PostingBlockersPanel";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import {
  formatAmountOnly,
  formatDate,
  formatMoney,
} from "@/lib/accounting/format";
import type { PostingBlocker } from "@/lib/errors/posting-errors";
import type {
  AccountRecord,
  BranchRecord,
  CostCenterRecord,
  CustomerRecord,
  FiscalPeriodRecord,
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

interface StockBalanceLite {
  warehouse_id: string;
  item_id: string;
  qty_on_hand: number;
  avg_unit_cost: number;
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
  openPeriods?: Array<
    Pick<FiscalPeriodRecord, "id" | "name_ar" | "start_date" | "end_date" | "status">
  >;
  stockBalances?: StockBalanceLite[];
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

function pickDefaultAccountId(
  accounts: AccountRecord[],
  preferredCodes: string[],
  accountType?: AccountRecord["account_type_code"],
  arabicKeywords: string[] = []
): string {
  for (const code of preferredCodes) {
    const match = accounts.find((a) => a.account_code === code);
    if (match) return match.id;
  }
  if (arabicKeywords.length > 0) {
    const kwMatch = accounts.find(
      (a) =>
        (!accountType || a.account_type_code === accountType) &&
        arabicKeywords.some((kw) => a.account_name_ar.includes(kw))
    );
    if (kwMatch) return kwMatch.id;
  }
  if (accountType) {
    const fallback = accounts.find((a) => a.account_type_code === accountType);
    if (fallback) return fallback.id;
  }
  return "";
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
  openPeriods = [],
  stockBalances = [],
  defaultBranchId,
  canPost,
}: InvoiceFormProps) {
  const router = useRouter();
  const { pushToast } = useUiPreferences();
  const [isPending, startTransition] = useTransition();

  const today = new Date().toISOString().slice(0, 10);
  const defaultTaxObj =
    taxRates.find((t) => t.is_active && t.is_default) ??
    taxRates.find((t) => t.is_active && Number(t.rate_percent) > 0) ??
    taxRates.find((t) => t.is_default);
  const defaultTaxRate = defaultTaxObj ? Number(defaultTaxObj.rate_percent) : 14;
  const firstActiveWarehouse = warehouses.find((w) => w.is_active);

  const [partyId, setPartyId] = useState("");
  const [paymentMode, setPaymentMode] = useState<InvoicePaymentMode>("credit");
  const [invoiceDate, setInvoiceDate] = useState(today);
  const [dueDate, setDueDate] = useState(today);
  const [branchId, setBranchId] = useState(defaultBranchId ?? "");
  const [warehouseId, setWarehouseId] = useState(firstActiveWarehouse?.id ?? "");
  const [referenceNumber, setReferenceNumber] = useState("");
  const [notes, setNotes] = useState("");
  const [showPreview, setShowPreview] = useState(false);
  const [serverErrorBlocker, setServerErrorBlocker] = useState<PostingBlocker | null>(
    null
  );
  const [hasAttemptedSubmit, setHasAttemptedSubmit] = useState(false);
  const [partyTouched, setPartyTouched] = useState(false);

  // Pre-default GL accounts so accountants don't hunt on every invoice
  const [partyGlId, setPartyGlId] = useState(() =>
    mode === "sales"
      ? pickDefaultAccountId(postableAccounts, ["122100", "1201"], "asset", ["عملاء", "ذمم"])
      : pickDefaultAccountId(postableAccounts, ["221100", "2101"], "liability", ["مورد", "دائن"])
  );
  const [primaryGlId, setPrimaryGlId] = useState(() =>
    mode === "sales"
      ? pickDefaultAccountId(postableAccounts, ["411100", "4101"], "revenue", ["مبيعات", "إيراد"])
      : firstActiveWarehouse?.inventory_gl_account_id ||
        pickDefaultAccountId(postableAccounts, ["123100", "1301"], "asset", ["مخزون"])
  );
  const [taxGlId, setTaxGlId] = useState(() =>
    mode === "sales"
      ? defaultTaxObj?.output_tax_gl_account_id ??
        pickDefaultAccountId(postableAccounts, ["223100", "2201"], "liability", ["مخرجات", "مضافة"])
      : defaultTaxObj?.input_tax_gl_account_id ??
        pickDefaultAccountId(postableAccounts, ["124100", "1401"], "asset", ["مدخلات", "مضافة"])
  );
  const [cogsGlId, setCogsGlId] = useState(() =>
    mode === "sales"
      ? pickDefaultAccountId(postableAccounts, ["312100", "5101"], "expense", ["تكلفة البضاعة", "تكلفة المبيعات"])
      : ""
  );
  const [inventoryGlId, setInventoryGlId] = useState(() =>
    mode === "sales"
      ? firstActiveWarehouse?.inventory_gl_account_id ||
        pickDefaultAccountId(postableAccounts, ["123100", "1301"], "asset", ["مخزون"])
      : ""
  );

  const [lines, setLines] = useState<DraftLine[]>([makeLine(defaultTaxRate)]);

  const activeItems = useMemo(() => items.filter((i) => i.is_active), [items]);
  const itemById = useMemo(
    () => new Map(activeItems.map((i) => [i.id, i])),
    [activeItems]
  );
  const accountById = useMemo(
    () => new Map(postableAccounts.map((a) => [a.id, a])),
    [postableAccounts]
  );
  const selectedWarehouse = useMemo(
    () => warehouses.find((w) => w.id === warehouseId) ?? null,
    [warehouses, warehouseId]
  );
  const stockMap = useMemo(() => {
    const map = new Map<string, StockBalanceLite>();
    for (const bal of stockBalances) {
      map.set(`${bal.warehouse_id}:${bal.item_id}`, bal);
    }
    return map;
  }, [stockBalances]);

  const handlePartyChange = (newId: string) => {
    setPartyId(newId);
    setServerErrorBlocker(null);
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
    setServerErrorBlocker(null);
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
          tax_rate: String(
            Number(it.default_tax_rate) > 0
              ? Number(it.default_tax_rate)
              : defaultTaxRate
          ),
        };
      })
    );

    if (it) {
      if (mode === "sales") {
        if (it.sales_gl_account_id && !primaryGlId) {
          setPrimaryGlId(it.sales_gl_account_id);
        }
        if (it.cogs_gl_account_id && !cogsGlId) setCogsGlId(it.cogs_gl_account_id);
        if (it.inventory_gl_account_id && !inventoryGlId) {
          setInventoryGlId(it.inventory_gl_account_id);
        }
      } else {
        if (it.inventory_gl_account_id && !primaryGlId) {
          setPrimaryGlId(it.inventory_gl_account_id);
        }
      }
    }
  };

  const updateLine = (key: string, patch: Partial<DraftLine>) => {
    setServerErrorBlocker(null);
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  };

  const removeLine = (key: string) => {
    setLines((prev) => (prev.length > 1 ? prev.filter((l) => l.key !== key) : prev));
  };

  const summary = useMemo(() => {
    let subtotal = 0;
    let discount = 0;
    let tax = 0;
    let estCogs = 0;
    let hasStockedItem = false;

    for (const l of lines) {
      const it = l.item_id ? itemById.get(l.item_id) : undefined;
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

      if (it?.item_type === "stocked") {
        hasStockedItem = true;
        const bal = warehouseId ? stockMap.get(`${warehouseId}:${it.id}`) : undefined;
        const wac = bal?.avg_unit_cost || it.default_purchase_cost || 0;
        estCogs += qty * wac;
      }
    }
    return {
      subtotal,
      discount,
      tax,
      grandTotal: subtotal + tax,
      estCogs,
      hasStockedItem,
    };
  }, [lines, itemById, warehouseId, stockMap]);

  // Live Preflight Posting Blockers
  const postingBlockers = useMemo<PostingBlocker[]>(() => {
    const blockers: PostingBlocker[] = [];

    if (!partyId) {
      blockers.push({
        code: "MISSING_PARTY",
        field: "party_id",
        titleAr: mode === "sales" ? "العميل مطلوب" : "المورد مطلوب",
        messageAr:
          mode === "sales"
            ? "اختر العميل قبل الحفظ أو الترحيل."
            : "اختر المورد قبل الحفظ أو الترحيل.",
      });
    }

    if (openPeriods.length === 0) {
      blockers.push({
        code: "NO_OPEN_PERIOD",
        field: "invoice_date",
        titleAr: "لا توجد فترة مالية مفتوحة",
        messageAr: "يجب فتح سنة مالية وفترات محاسبية قبل ترحيل أي فاتورة.",
        actionHref: "/accounting/fiscal-years",
        actionLabel: "السنوات المالية",
      });
    } else if (invoiceDate) {
      const inOpenPeriod = openPeriods.some(
        (p) => invoiceDate >= p.start_date && invoiceDate <= p.end_date
      );
      if (!inOpenPeriod) {
        blockers.push({
          code: "CLOSED_FISCAL_PERIOD",
          field: "invoice_date",
          titleAr: "تاريخ خارج الفترة المفتوحة",
          messageAr: `التاريخ ${formatDate(invoiceDate)} لا يقع ضمن فترة مالية مفتوحة.`,
          actionHref: "/accounting/fiscal-years",
          actionLabel: "إدارة الفترات المالية",
        });
      }
    }

    if (summary.hasStockedItem && !warehouseId) {
      blockers.push({
        code: "WAREHOUSE_REQUIRED",
        field: "warehouse_id",
        titleAr: "المستودع مطلوب",
        messageAr: "توجد أصناف مخزنية في الفاتورة، يجب تحديد المستودع قبل الترحيل.",
        actionHref: "/inventory/warehouses",
        actionLabel: "المستودعات",
      });
    }

    if (mode === "sales" && warehouseId && !selectedWarehouse?.allow_negative_stock) {
      lines.forEach((l, idx) => {
        if (!l.item_id) return;
        const it = itemById.get(l.item_id);
        const qty = Number(l.qty) || 0;
        if (!it || it.item_type !== "stocked" || qty <= 0) return;

        const avail = stockMap.get(`${warehouseId}:${it.id}`)?.qty_on_hand ?? 0;
        if (qty > avail) {
          blockers.push({
            code: "INSUFFICIENT_STOCK",
            lineNo: idx + 1,
            titleAr: `نقص رصيد (${it.name_ar})`,
            messageAr: `السطر ${idx + 1}: الكمية المطلوبة (${formatAmountOnly(qty)}) تتجاوز الرصيد المتاح في المستودع (${formatAmountOnly(avail)}).`,
            actionHref: `/inventory/warehouses?item=${it.id}&warehouse=${warehouseId}`,
            actionLabel: "إدخال رصيد مخزني",
          });
        }
      });
    }

    if (!partyGlId || !primaryGlId) {
      blockers.push({
        code: "MISSING_GL_ACCOUNT",
        titleAr: "حسابات الربط غير مكتملة",
        messageAr: "يرجى تحديد حسابات الربط المحاسبي (الذمم / الإيراد أو المخزون) في الترويسة.",
        actionHref: "/accounting/accounts",
        actionLabel: "شجرة الحسابات",
      });
    }

    if (summary.tax > 0 && !taxGlId) {
      blockers.push({
        code: "TAX_GL_REQUIRED",
        titleAr: "حساب الضريبة مطلوب",
        messageAr: "إجمالي الضريبة أكبر من صفر، يرجى اختيار حساب ضريبة القيمة المضافة.",
      });
    }

    if (serverErrorBlocker) {
      blockers.push(serverErrorBlocker);
    }

    return blockers;
  }, [
    partyId,
    mode,
    openPeriods,
    invoiceDate,
    summary.hasStockedItem,
    summary.tax,
    warehouseId,
    selectedWarehouse,
    lines,
    itemById,
    stockMap,
    partyGlId,
    primaryGlId,
    taxGlId,
    serverErrorBlocker,
  ]);

  const handleSubmit = (postImmediately: boolean) => {
    setHasAttemptedSubmit(true);
    setServerErrorBlocker(null);

    if (!partyId) {
      pushToast({
        title: mode === "sales" ? "العميل مطلوب" : "المورد مطلوب",
        description:
          mode === "sales"
            ? "يرجى اختيار العميل قبل حفظ المسودة أو الترحيل."
            : "يرجى اختيار المورد قبل حفظ المسودة أو الترحيل.",
        variant: "error",
      });
      return;
    }

    const validLines: InvoiceLineInput[] = lines
      .filter((l) => l.item_id && Number(l.qty) > 0 && Number(l.unit_amount) > 0)
      .map((l) => ({
        item_id: l.item_id,
        description: l.description,
        qty: Number(l.qty),
        unit_amount: Number(l.unit_amount) || 0,
        discount_amount: Number(l.discount_amount) || 0,
        tax_rate: Number(l.tax_rate) || 0,
        cost_center_id: l.cost_center_id || null,
      }));

    if (validLines.length === 0 || summary.grandTotal <= 0) {
      pushToast({
        title: "بيانات غير مكتملة",
        description:
          "يرجى إضافة صنف واحد على الأقل بكمية وسعر أكبر من صفر — لا يُسمح بحفظ فاتورة أو مسودة فارغة.",
        variant: "error",
      });
      return;
    }

    if (postImmediately && postingBlockers.length > 0) {
      pushToast({
        title: "يتطلب استيفاء متطلبات الترحيل",
        description: postingBlockers[0].messageAr,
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

      if (res.status === "error") {
        setServerErrorBlocker({
          code: "SERVER_ERROR",
          titleAr: "تعذّر الحفظ والترحيل",
          messageAr: res.message ?? "حدث خطأ غير متوقع.",
          actionHref: res.actionHref,
          actionLabel: res.actionLabel,
        });
      }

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

  const partyAccLabel = accountById.get(partyGlId);
  const primaryAccLabel = accountById.get(primaryGlId);
  const taxAccLabel = accountById.get(taxGlId);
  const cogsAccLabel = accountById.get(cogsGlId);
  const invAccLabel = accountById.get(inventoryGlId);

  const showBlockers =
    hasAttemptedSubmit || partyTouched || Boolean(serverErrorBlocker);

  return (
    <div className="space-y-5">
      {showBlockers ? (
        <PostingBlockersPanel blockers={postingBlockers} />
      ) : (
        <div className="flex items-center gap-2 rounded-xl border border-slate-200/90 bg-slate-50/80 px-4 py-2.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-300">
          <Info
            className="h-4 w-4 shrink-0 text-brand-600 dark:text-brand-400"
            aria-hidden="true"
          />
          <span>
            {mode === "sales"
              ? "اختار العميل والمستودع، وبعدها أضف الأصناف"
              : "اختار المورد والمستودع، وبعدها أضف الأصناف"}
          </span>
        </div>
      )}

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
              onBlur={() => setPartyTouched(true)}
              required
              className={`h-10 w-full rounded-lg border px-3 text-xs dark:bg-slate-800 ${
                showBlockers && !partyId
                  ? "border-amber-300 dark:border-amber-700"
                  : "border-slate-300 dark:border-slate-700"
              }`}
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
              className="h-10 w-full rounded-lg border border-slate-300 px-3 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="credit">
                آجل (يُرحل لكشف حساب {mode === "sales" ? "العميل" : "المورد"})
              </option>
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
              className="h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
            />
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                تاريخ الفاتورة *
              </label>
              <span className="font-mono text-[10px] text-slate-400">
                {formatDate(invoiceDate)}
              </span>
            </div>
            <input
              type="date"
              value={invoiceDate}
              onChange={(e) => setInvoiceDate(e.target.value)}
              required
              className="h-10 w-full rounded-lg border border-slate-300 px-3 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                تاريخ الاستحقاق *
              </label>
              <span className="font-mono text-[10px] text-slate-400">
                {formatDate(dueDate)}
              </span>
            </div>
            <input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              required
              className="h-10 w-full rounded-lg border border-slate-300 px-3 text-xs dark:border-slate-700 dark:bg-slate-800"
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
                className="h-10 w-full rounded-lg border border-slate-300 px-2 text-xs dark:border-slate-700 dark:bg-slate-800"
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
                className="h-10 w-full rounded-lg border border-slate-300 px-2 text-xs dark:border-slate-700 dark:bg-slate-800"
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
            حسابات الربط المحاسبي (محددة افتراضيًا ويمكن تخصيصها)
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
                className="h-10 w-full rounded-lg border border-slate-300 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-800"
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
                className="h-10 w-full rounded-lg border border-slate-300 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-800"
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
                className="h-10 w-full rounded-lg border border-slate-300 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-800"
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
                    className="h-10 w-full rounded-lg border border-slate-300 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-800"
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
                    className="h-10 w-full rounded-lg border border-slate-300 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-800"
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
            className="inline-flex h-9 items-center gap-1 rounded-lg border border-brand-200 bg-brand-50 px-3 text-xs font-semibold text-brand-800 hover:bg-brand-100 dark:border-brand-900 dark:bg-brand-950/40 dark:text-brand-200"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>إضافة سطر</span>
          </button>
        </div>

        <div className="overflow-x-auto overscroll-x-contain">
          <table className="w-full min-w-[820px] text-start text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                <th className="whitespace-nowrap py-2 pe-2 text-start">الصنف *</th>
                <th className="whitespace-nowrap py-2 px-2 text-start">الكمية / المتاح</th>
                <th className="whitespace-nowrap py-2 px-2 text-start">
                  {mode === "sales" ? "سعر الوحدة" : "تكلفة الوحدة"}
                </th>
                <th className="whitespace-nowrap py-2 px-2 text-start">خصم السطر</th>
                <th className="whitespace-nowrap py-2 px-2 text-start">الضريبة %</th>
                <th className="whitespace-nowrap py-2 px-2 text-start">مركز التكلفة</th>
                <th className="whitespace-nowrap py-2 px-2 text-end">إجمالي السطر</th>
                <th className="py-2 ps-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {lines.map((l) => {
                const it = l.item_id ? itemById.get(l.item_id) : undefined;
                const qty = Math.max(0, Number(l.qty) || 0);
                const unit = Math.max(0, Number(l.unit_amount) || 0);
                const disc = Math.max(0, Number(l.discount_amount) || 0);
                const rate = Math.max(0, Number(l.tax_rate) || 0);
                const net = Math.max(0, qty * unit - disc);
                const total = net + net * (rate / 100);

                const availQty =
                  it && it.item_type === "stocked" && warehouseId
                    ? (stockMap.get(`${warehouseId}:${it.id}`)?.qty_on_hand ?? 0)
                    : null;
                const isShort =
                  mode === "sales" &&
                  availQty !== null &&
                  !selectedWarehouse?.allow_negative_stock &&
                  qty > availQty;

                return (
                  <tr
                    key={l.key}
                    className={
                      isShort ? "bg-rose-50/50 dark:bg-rose-950/20" : undefined
                    }
                  >
                    <td className="py-2 pe-2">
                      <select
                        value={l.item_id}
                        onChange={(e) => handleItemChange(l.key, e.target.value)}
                        className="h-9 w-52 rounded-md border border-slate-300 px-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                      >
                        <option value="">اختر صنفًا...</option>
                        {activeItems.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.sku} — {item.name_ar}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2 px-2">
                      <div className="space-y-1">
                        <input
                          type="number"
                          step="0.01"
                          min="0.01"
                          value={l.qty}
                          onChange={(e) => updateLine(l.key, { qty: e.target.value })}
                          className={`h-9 w-24 rounded-md border px-2 font-mono text-xs dark:bg-slate-800 ${
                            isShort
                              ? "border-rose-400 text-rose-700 dark:border-rose-600 dark:text-rose-300"
                              : "border-slate-300 dark:border-slate-700"
                          }`}
                        />
                        {availQty !== null ? (
                          <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                            <span
                              className={
                                isShort
                                  ? "font-semibold text-rose-600 dark:text-rose-400"
                                  : "text-slate-500 dark:text-slate-400"
                              }
                            >
                              متاح: {formatAmountOnly(availQty)}
                            </span>
                            {isShort && it && warehouseId ? (
                              <Link
                                href={`/inventory/warehouses?item=${it.id}&warehouse=${warehouseId}`}
                                className="font-semibold text-brand-700 underline hover:text-brand-800 dark:text-brand-300"
                              >
                                + إدخال رصيد
                              </Link>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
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
                        className="h-9 w-24 rounded-md border border-slate-300 px-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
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
                        className="h-9 w-20 rounded-md border border-slate-300 px-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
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
                        className="h-9 w-16 rounded-md border border-slate-300 px-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                      />
                    </td>
                    <td className="py-2 px-2">
                      <select
                        value={l.cost_center_id}
                        onChange={(e) =>
                          updateLine(l.key, { cost_center_id: e.target.value })
                        }
                        className="h-9 w-32 rounded-md border border-slate-300 px-2 text-xs dark:border-slate-700 dark:bg-slate-800"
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

        {/* Collapsible Accounting & Stock Impact Preview */}
        <div className="mt-4 border-t border-slate-100 pt-4 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setShowPreview((p) => !p)}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-brand-700 hover:text-brand-800 dark:text-brand-300"
          >
            <Eye className="h-4 w-4" />
            <span>معاينة الأثر المحاسبي والمخزني قبل الترحيل</span>
            {showPreview ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>

          {showPreview ? (
            <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs dark:border-slate-800 dark:bg-slate-900/50">
              <p className="mb-2 font-semibold text-slate-700 dark:text-slate-300">
                تقدير القيد المزدوج التلقائي ({currencyCode}):
              </p>
              <div className="overflow-x-auto">
                <table className="w-full text-start text-[11px]">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-700">
                      <th className="py-1.5 text-start">الحساب</th>
                      <th className="py-1.5 text-end">مدين</th>
                      <th className="py-1.5 text-end">دائن</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {mode === "sales" ? (
                      <>
                        <tr>
                          <td className="py-1.5">
                            {partyAccLabel
                              ? `${partyAccLabel.account_code} — ${partyAccLabel.account_name_ar}`
                              : "حساب العملاء / النقدية"}
                          </td>
                          <td className="py-1.5 text-end font-mono tabular-nums">
                            {formatMoney(summary.grandTotal, currencyCode)}
                          </td>
                          <td className="py-1.5 text-end font-mono tabular-nums">—</td>
                        </tr>
                        <tr>
                          <td className="py-1.5">
                            {primaryAccLabel
                              ? `${primaryAccLabel.account_code} — ${primaryAccLabel.account_name_ar}`
                              : "إيرادات المبيعات"}
                          </td>
                          <td className="py-1.5 text-end font-mono tabular-nums">—</td>
                          <td className="py-1.5 text-end font-mono tabular-nums">
                            {formatMoney(summary.subtotal, currencyCode)}
                          </td>
                        </tr>
                        {summary.tax > 0 ? (
                          <tr>
                            <td className="py-1.5">
                              {taxAccLabel
                                ? `${taxAccLabel.account_code} — ${taxAccLabel.account_name_ar}`
                                : "ضريبة المخرجات"}
                            </td>
                            <td className="py-1.5 text-end font-mono tabular-nums">—</td>
                            <td className="py-1.5 text-end font-mono tabular-nums">
                              {formatMoney(summary.tax, currencyCode)}
                            </td>
                          </tr>
                        ) : null}
                        {summary.estCogs > 0 ? (
                          <>
                            <tr>
                              <td className="py-1.5">
                                {cogsAccLabel
                                  ? `${cogsAccLabel.account_code} — ${cogsAccLabel.account_name_ar}`
                                  : "تكلفة البضاعة المباعة (تقديري)"}
                              </td>
                              <td className="py-1.5 text-end font-mono tabular-nums">
                                {formatMoney(summary.estCogs, currencyCode)}
                              </td>
                              <td className="py-1.5 text-end font-mono tabular-nums">—</td>
                            </tr>
                            <tr>
                              <td className="py-1.5">
                                {invAccLabel
                                  ? `${invAccLabel.account_code} — ${invAccLabel.account_name_ar}`
                                  : "المخزون السلعي (تقديري)"}
                              </td>
                              <td className="py-1.5 text-end font-mono tabular-nums">—</td>
                              <td className="py-1.5 text-end font-mono tabular-nums">
                                {formatMoney(summary.estCogs, currencyCode)}
                              </td>
                            </tr>
                          </>
                        ) : null}
                      </>
                    ) : (
                      <>
                        <tr>
                          <td className="py-1.5">
                            {primaryAccLabel
                              ? `${primaryAccLabel.account_code} — ${primaryAccLabel.account_name_ar}`
                              : "أصل المخزون / المشتريات"}
                          </td>
                          <td className="py-1.5 text-end font-mono tabular-nums">
                            {formatMoney(summary.subtotal, currencyCode)}
                          </td>
                          <td className="py-1.5 text-end font-mono tabular-nums">—</td>
                        </tr>
                        {summary.tax > 0 ? (
                          <tr>
                            <td className="py-1.5">
                              {taxAccLabel
                                ? `${taxAccLabel.account_code} — ${taxAccLabel.account_name_ar}`
                                : "ضريبة المدخلات"}
                            </td>
                            <td className="py-1.5 text-end font-mono tabular-nums">
                              {formatMoney(summary.tax, currencyCode)}
                            </td>
                            <td className="py-1.5 text-end font-mono tabular-nums">—</td>
                          </tr>
                        ) : null}
                        <tr>
                          <td className="py-1.5">
                            {partyAccLabel
                              ? `${partyAccLabel.account_code} — ${partyAccLabel.account_name_ar}`
                              : "حساب الموردين / النقدية"}
                          </td>
                          <td className="py-1.5 text-end font-mono tabular-nums">—</td>
                          <td className="py-1.5 text-end font-mono tabular-nums">
                            {formatMoney(summary.grandTotal, currencyCode)}
                          </td>
                        </tr>
                      </>
                    )}
                  </tbody>
                </table>
              </div>
              {summary.hasStockedItem && selectedWarehouse ? (
                <p className="mt-2 text-[11px] text-slate-600 dark:text-slate-400">
                  الأثر المخزني على مستودع <strong>{selectedWarehouse.name_ar}</strong>:{" "}
                  {mode === "sales" ? "خصم الكميات المباعة وحساب التكلفة بمتوسط التكلفة المرجح (WAC)." : "إضافة الكميات المشتراة وتحديث متوسط التكلفة المرجح (WAC)."}
                </p>
              ) : null}
            </div>
          ) : null}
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

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
          <p className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            <Info className="h-3.5 w-3.5 shrink-0 text-brand-600 dark:text-brand-400" />
            <span>
              الترحيل يُنشئ قيد يومية وحركة مخزون ولا يمكن تعديله إلا بعكس محاسبي.
            </span>
          </p>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isPending}
              onClick={() => handleSubmit(false)}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <Save className="h-4 w-4" />
              <span>حفظ كمسودة</span>
            </button>
            {canPost ? (
              <button
                type="button"
                disabled={isPending}
                onClick={() => handleSubmit(true)}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-brand-700 px-5 text-xs font-semibold text-white hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Send className="h-4 w-4" />
                <span>{isPending ? "جاري الحفظ والترحيل..." : "حفظ وترحيل"}</span>
              </button>
            ) : null}
          </div>
        </div>
      </Card>
    </div>
  );
}
