"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { ArrowRightLeft, CheckCircle2, ClipboardCheck, Layers } from "lucide-react";
import {
  approveAndPostStocktakeSessionAction,
  createAndDispatchTransferOrderAction,
  createStocktakeSessionAction,
  receiveTransferOrderAction,
  updateStocktakeCountsAction,
} from "@/app/actions/phase4-operations";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import { formatMoney } from "@/lib/accounting/format";
import type {
  AccountRecord,
  InventoryLotRecord,
  ItemRecord,
  StockTransferOrderRecord,
  StocktakeSessionRecord,
  WarehouseRecord,
} from "@/types";

interface StocktakingAndLotsWorkbenchProps {
  currencyCode: string;
  transferOrders: StockTransferOrderRecord[];
  stocktakeSessions: StocktakeSessionRecord[];
  lots: InventoryLotRecord[];
  warehouses: WarehouseRecord[];
  items: ItemRecord[];
  accounts: AccountRecord[];
  canPostMovements: boolean;
  canApproveStocktake: boolean;
}

export function StocktakingAndLotsWorkbench({
  currencyCode,
  transferOrders,
  stocktakeSessions,
  lots,
  warehouses,
  items,
  accounts,
  canPostMovements,
  canApproveStocktake,
}: StocktakingAndLotsWorkbenchProps) {
  const { pushToast } = useUiPreferences();
  const [isPending, startTransition] = useTransition();
  const today = new Date().toISOString().slice(0, 10);

  const [tab, setTab] = useState<"stocktakes" | "transfers" | "lots">("stocktakes");

  // Stocktake create
  const [stkWhId, setStkWhId] = useState(warehouses[0]?.id ?? "");
  const [stkDate, setStkDate] = useState(today);
  const [stkVarGl, setStkVarGl] = useState(
    accounts.find((a) => a.account_type_code === "expense")?.id ?? accounts[0]?.id ?? ""
  );
  const [stkNotes, setStkNotes] = useState("");
  const [activeSession, setActiveSession] = useState<StocktakeSessionRecord | null>(
    stocktakeSessions[0] ?? null
  );
  const [countsMap, setCountsMap] = useState<Record<string, string>>({});

  // In-transit transfer create
  const [srcWhId, setSrcWhId] = useState(warehouses[0]?.id ?? "");
  const [dstWhId, setDstWhId] = useState(warehouses[1]?.id ?? warehouses[0]?.id ?? "");
  const [transitGlId, setTransitGlId] = useState(
    accounts.find((a) => a.account_type_code === "asset")?.id ?? accounts[0]?.id ?? ""
  );
  const [trfItemId, setTrfItemId] = useState(
    items.find((i) => i.item_type === "stocked")?.id ?? items[0]?.id ?? ""
  );
  const [trfQty, setTrfQty] = useState("1");
  const [trfDate, setTrfDate] = useState(today);

  const handleCreateStocktake = () => {
    if (!stkWhId || !stkVarGl) {
      pushToast({
        title: "بيانات ناقصة",
        description: "اختر المستودع وحساب فروقات الجرد.",
        variant: "error",
      });
      return;
    }
    startTransition(async () => {
      const res = await createStocktakeSessionAction({
        warehouseId: stkWhId,
        countDate: stkDate,
        varianceGlAccountId: stkVarGl,
        notes: stkNotes,
      });
      pushToast({
        title: res.status === "success" ? "تم فتح الجلسة" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
    });
  };

  const handleSaveCounts = (session: StocktakeSessionRecord, submit: boolean) => {
    const counts = session.lines.map((l) => ({
      item_id: l.item_id,
      counted_qty:
        countsMap[`${session.id}:${l.item_id}`] !== undefined
          ? Number(countsMap[`${session.id}:${l.item_id}`])
          : l.counted_qty,
    }));

    startTransition(async () => {
      const res = await updateStocktakeCountsAction({
        sessionId: session.id,
        counts,
        submit,
      });
      pushToast({
        title: res.status === "success" ? "تم الحفظ" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
    });
  };

  const handleApproveStocktake = (sessionId: string) => {
    startTransition(async () => {
      const res = await approveAndPostStocktakeSessionAction(sessionId);
      pushToast({
        title: res.status === "success" ? "تم الترحيل" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
    });
  };

  const handleDispatchTransfer = () => {
    if (!srcWhId || !dstWhId || srcWhId === dstWhId || !transitGlId || !trfItemId || Number(trfQty) <= 0) {
      pushToast({
        title: "بيانات غير صالحة",
        description: "تأكد من اختلاف مستودعي المصدر والوجهة وصلاحية الحساب والكمية.",
        variant: "error",
      });
      return;
    }
    startTransition(async () => {
      const res = await createAndDispatchTransferOrderAction({
        sourceWarehouseId: srcWhId,
        destinationWarehouseId: dstWhId,
        inTransitGlAccountId: transitGlId,
        transferDate: trfDate,
        lines: [{ item_id: trfItemId, qty: Number(trfQty) }],
      });
      pushToast({
        title: res.status === "success" ? "تم الشحن" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
    });
  };

  const handleReceiveTransfer = (transferId: string) => {
    startTransition(async () => {
      const res = await receiveTransferOrderAction({
        transferOrderId: transferId,
        receiveDate: today,
      });
      pushToast({
        title: res.status === "success" ? "تم الاستلام" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
    });
  };

  return (
    <div className="space-y-6">
      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-white p-1.5 shadow-card dark:border-slate-800 dark:bg-slate-900">
        {(
          [
            { id: "stocktakes", label: `الجرد الفعلي والفروقات (${stocktakeSessions.length})`, icon: ClipboardCheck },
            { id: "transfers", label: `تحويلات بضاعة بالطريق (${transferOrders.length})`, icon: ArrowRightLeft },
            { id: "lots", label: `سجل التشغيلات والصلاحية (${lots.length})`, icon: Layers },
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

      {/* Physical Stocktaking */}
      {tab === "stocktakes" ? (
        <div className="space-y-6">
          {canPostMovements ? (
            <Card>
              <CardHeader
                title="فتح جلسة جرد فعلي للمستودع"
                subtitle="تحمّل الجلسة أرصدة النظام الحالية وتتيح تعديل العد الفعلي ثم الاعتماد المحاسبي للفروقات"
              />
              <div className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-4">
                <select
                  value={stkWhId}
                  onChange={(e) => setStkWhId(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name_ar}
                    </option>
                  ))}
                </select>
                <input
                  type="date"
                  value={stkDate}
                  onChange={(e) => setStkDate(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
                <select
                  value={stkVarGl}
                  onChange={(e) => setStkVarGl(e.target.value)}
                  className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.account_code} — {a.account_name_ar}
                    </option>
                  ))}
                </select>
                <div className="flex gap-2">
                  <input
                    value={stkNotes}
                    onChange={(e) => setStkNotes(e.target.value)}
                    placeholder="ملاحظات الجرد..."
                    className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={handleCreateStocktake}
                    className="rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
                  >
                    فتح جلسة
                  </button>
                </div>
              </div>
            </Card>
          ) : null}

          <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
            <Card className="xl:col-span-5">
              <CardHeader title="جلسات الجرد الفعلي" />
              <div className="divide-y divide-slate-100 p-4 dark:divide-slate-800">
                {stocktakeSessions.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-400">لا توجد جلسات جرد.</p>
                ) : (
                  stocktakeSessions.map((s) => (
                    <div
                      key={s.id}
                      onClick={() => setActiveSession(s)}
                      className={`cursor-pointer rounded-xl p-3 transition-colors ${
                        activeSession?.id === s.id
                          ? "bg-brand-50 dark:bg-brand-950/30"
                          : "hover:bg-slate-50 dark:hover:bg-slate-800/50"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-xs font-bold">{s.session_number}</span>
                        <Badge variant={s.status === "approved_posted" ? "emerald" : "amber"}>
                          {s.status}
                        </Badge>
                      </div>
                      <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                        {s.warehouse_name_ar} • {s.count_date} • ({s.lines.length} صنف)
                      </p>
                    </div>
                  ))
                )}
              </div>
            </Card>

            <Card className="xl:col-span-7">
              <CardHeader
                title={
                  activeSession
                    ? `تفاصيل الجرد: ${activeSession.session_number}`
                    : "اختر جلسة جرد"
                }
                action={
                  activeSession && activeSession.journal_entry_id ? (
                    <Link
                      href={`/accounting/journals/${activeSession.journal_entry_id}`}
                      className="text-xs font-semibold text-brand-700 hover:underline dark:text-brand-300"
                    >
                      عرض قيد التسوية
                    </Link>
                  ) : null
                }
              />
              {activeSession ? (
                <div className="space-y-4 p-4">
                  <div className="overflow-x-auto">
                    <table className="w-full text-start text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                          <th className="py-2 text-start">الصنف</th>
                          <th className="py-2 text-end">رصيد النظام</th>
                          <th className="py-2 text-end">الكمية الفعلية</th>
                          <th className="py-2 text-end">الفرق</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {activeSession.lines.map((l) => {
                          const key = `${activeSession.id}:${l.item_id}`;
                          const val = countsMap[key] ?? String(l.counted_qty);
                          const diff = Number(val || 0) - l.system_qty;
                          const editable =
                            canPostMovements &&
                            (activeSession.status === "draft" ||
                              activeSession.status === "submitted");
                          return (
                            <tr key={l.id}>
                              <td className="py-2 font-semibold">{l.item_name_ar}</td>
                              <td className="py-2 text-end font-mono">{l.system_qty}</td>
                              <td className="py-2 text-end">
                                {editable ? (
                                  <input
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    value={val}
                                    onChange={(e) =>
                                      setCountsMap((p) => ({ ...p, [key]: e.target.value }))
                                    }
                                    className="w-24 rounded border border-slate-300 px-2 py-1 text-end font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                                  />
                                ) : (
                                  <span className="font-mono">{l.counted_qty}</span>
                                )}
                              </td>
                              <td
                                className={`py-2 text-end font-mono font-bold ${
                                  diff < 0
                                    ? "text-rose-600"
                                    : diff > 0
                                    ? "text-emerald-600"
                                    : "text-slate-400"
                                }`}
                              >
                                {diff > 0 ? `+${diff}` : diff}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {activeSession.status === "draft" || activeSession.status === "submitted" ? (
                    <div className="flex flex-wrap justify-end gap-2">
                      {canPostMovements ? (
                        <>
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => handleSaveCounts(activeSession, false)}
                            className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                          >
                            حفظ مسودة العد
                          </button>
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => handleSaveCounts(activeSession, true)}
                            className="rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-700"
                          >
                            إرسال للاعتماد
                          </button>
                        </>
                      ) : null}
                      {canApproveStocktake ? (
                        <button
                          type="button"
                          disabled={isPending}
                          onClick={() => handleApproveStocktake(activeSession.id)}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>اعتماد وترحيل الفروقات المخزنية والمحاسبية</span>
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </Card>
          </div>
        </div>
      ) : null}

      {/* Two-step In-Transit Transfers */}
      {tab === "transfers" ? (
        <div className="space-y-6">
          {canPostMovements ? (
            <Card>
              <CardHeader
                title="أمر تحويل بضاعة على مرحلتين (In-Transit Control)"
                subtitle="الشحن يخصم المستودع المرسل ويثبت حساب بضاعة بالطريق، والاستلام يورد للمستودع الوجهة ويقفل الحساب الوسيط"
              />
              <div className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-3">
                <select
                  value={srcWhId}
                  onChange={(e) => setSrcWhId(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      من: {w.name_ar}
                    </option>
                  ))}
                </select>
                <select
                  value={dstWhId}
                  onChange={(e) => setDstWhId(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      إلى: {w.name_ar}
                    </option>
                  ))}
                </select>
                <select
                  value={transitGlId}
                  onChange={(e) => setTransitGlId(e.target.value)}
                  className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      وسيط: {a.account_code} — {a.account_name_ar}
                    </option>
                  ))}
                </select>

                <select
                  value={trfItemId}
                  onChange={(e) => setTrfItemId(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  {items
                    .filter((i) => i.item_type === "stocked")
                    .map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.sku} — {i.name_ar}
                      </option>
                    ))}
                </select>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={trfQty}
                  onChange={(e) => setTrfQty(e.target.value)}
                  placeholder="الكمية"
                  className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                />
                <div className="flex gap-2">
                  <input
                    type="date"
                    value={trfDate}
                    onChange={(e) => setTrfDate(e.target.value)}
                    className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={handleDispatchTransfer}
                    className="rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
                  >
                    شحن قيد النقل
                  </button>
                </div>
              </div>
            </Card>
          ) : null}

          <Card>
            <CardHeader title="سجل أوامر التحويل بين المستودعات" />
            <div className="overflow-x-auto p-4">
              <table className="w-full text-start text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                    <th className="py-2 text-start">رقم التحويل</th>
                    <th className="py-2 text-start">من مستودع</th>
                    <th className="py-2 text-start">إلى مستودع</th>
                    <th className="py-2 text-center">الحالة</th>
                    <th className="py-2 text-end">إجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {transferOrders.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-slate-400">
                        لا توجد أوامر تحويل مسجلة.
                      </td>
                    </tr>
                  ) : (
                    transferOrders.map((t) => (
                      <tr key={t.id}>
                        <td className="py-2.5 font-mono font-bold">{t.transfer_number}</td>
                        <td className="py-2.5">{t.source_warehouse_name_ar}</td>
                        <td className="py-2.5">{t.destination_warehouse_name_ar}</td>
                        <td className="py-2.5 text-center">
                          <Badge variant={t.status === "received" ? "emerald" : "amber"}>
                            {t.status === "in_transit" ? "بضاعة بالطريق" : "تم الاستلام"}
                          </Badge>
                        </td>
                        <td className="py-2.5 text-end">
                          {canPostMovements && t.status === "in_transit" ? (
                            <button
                              type="button"
                              disabled={isPending}
                              onClick={() => handleReceiveTransfer(t.id)}
                              className="rounded-lg bg-emerald-700 px-3 py-1 text-[11px] font-semibold text-white hover:bg-emerald-800"
                            >
                              تأكيد الاستلام بالمستودع الوجهة
                            </button>
                          ) : t.receipt_journal_entry_id ? (
                            <Link
                              href={`/accounting/journals/${t.receipt_journal_entry_id}`}
                              className="text-brand-700 hover:underline dark:text-brand-300"
                            >
                              قيد الاستلام
                            </Link>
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
        </div>
      ) : null}

      {/* Lots & Expiry Registry */}
      {tab === "lots" ? (
        <Card>
          <CardHeader title="سجل التشغيلات والأرقام التسلسلية وتواريخ الصلاحية (Lots / Expiry)" />
          <div className="overflow-x-auto p-4">
            <table className="w-full text-start text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                  <th className="py-2 text-start">رقم التشغيلة</th>
                  <th className="py-2 text-start">الصنف</th>
                  <th className="py-2 text-start">المستودع</th>
                  <th className="py-2 text-start">تاريخ الصلاحية</th>
                  <th className="py-2 text-end">الرصيد المتاح</th>
                  <th className="py-2 text-end">تكلفة الوحدة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {lots.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-6 text-center text-slate-400">
                      لا توجد دفعات تشغيل مسجلة حتى الآن.
                    </td>
                  </tr>
                ) : (
                  lots.map((l) => (
                    <tr key={l.id}>
                      <td className="py-2 font-mono font-bold">{l.lot_number}</td>
                      <td className="py-2">{l.item_name_ar}</td>
                      <td className="py-2">{l.warehouse_name_ar}</td>
                      <td className="py-2 font-mono">{l.expiry_date ?? "—"}</td>
                      <td className="py-2 text-end font-mono font-bold">{l.qty_on_hand}</td>
                      <td className="py-2 text-end font-mono">
                        {formatMoney(l.unit_cost, currencyCode)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}
    </div>
  );
}
