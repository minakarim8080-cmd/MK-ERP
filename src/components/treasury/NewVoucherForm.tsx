"use client";

import { useActionState, useState } from "react";
import { Save, Send } from "lucide-react";
import {
  createTreasuryVoucherAction,
  type TreasuryActionState,
} from "@/app/actions/treasury";
import { Card, CardHeader } from "@/components/ui/Card";
import {
  VOUCHER_TYPE_LABELS,
  type AccountRecord,
  type BranchRecord,
  type CostCenterRecord,
  type CustomerRecord,
  type SupplierRecord,
  type TreasuryAccountRecord,
  type TreasuryVoucherType,
} from "@/types";

const INITIAL_STATE: TreasuryActionState = { status: "idle", message: null };

interface NewVoucherFormProps {
  treasuryAccounts: TreasuryAccountRecord[];
  glAccounts: AccountRecord[];
  branches: BranchRecord[];
  costCenters: CostCenterRecord[];
  customers: CustomerRecord[];
  suppliers: SupplierRecord[];
  baseCurrency: string;
  defaultBranchId: string | null;
  canPost: boolean;
}

export function NewVoucherForm({
  treasuryAccounts,
  glAccounts,
  branches,
  costCenters,
  customers,
  suppliers,
  baseCurrency,
  defaultBranchId,
  canPost,
}: NewVoucherFormProps) {
  const [state, formAction, isPending] = useActionState(
    createTreasuryVoucherAction,
    INITIAL_STATE
  );
  const [voucherType, setVoucherType] = useState<TreasuryVoucherType>("receipt");
  const [idempotencyKey] = useState(() => crypto.randomUUID());

  const isTransfer =
    voucherType === "internal_transfer" ||
    voucherType === "cash_deposit" ||
    voucherType === "bank_withdrawal";

  const activeTreasury = treasuryAccounts.filter((t) => t.is_active);
  const postableGl = glAccounts.filter((a) => a.is_active && a.is_postable);
  const todayIso = new Date().toISOString().slice(0, 10);

  return (
    <Card>
      <CardHeader
        title="إنشاء سند مالي جديد"
        subtitle="عند الترحيل يتم إنشاء قيد محاسبي مزدوج متوازن تلقائيًا في الأستاذ العام"
      />
      <form action={formAction} className="space-y-4 p-5">
        <input type="hidden" name="idempotency_key" value={idempotencyKey} />

        {state.message ? (
          <div
            role="alert"
            className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700"
          >
            {state.message}
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label htmlFor="v-type" className="mb-1 block text-xs font-semibold">
              نوع السند *
            </label>
            <select
              id="v-type"
              name="voucher_type"
              value={voucherType}
              onChange={(e) => setVoucherType(e.target.value as TreasuryVoucherType)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              {(Object.keys(VOUCHER_TYPE_LABELS) as TreasuryVoucherType[]).map(
                (key) => (
                  <option key={key} value={key}>
                    {VOUCHER_TYPE_LABELS[key].ar}
                  </option>
                )
              )}
            </select>
          </div>

          <div>
            <label htmlFor="v-date" className="mb-1 block text-xs font-semibold">
              تاريخ السند *
            </label>
            <input
              id="v-date"
              name="voucher_date"
              type="date"
              required
              defaultValue={todayIso}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
          </div>

          <div>
            <label htmlFor="v-amount" className="mb-1 block text-xs font-semibold">
              المبلغ ({baseCurrency}) *
            </label>
            <input
              id="v-amount"
              name="amount"
              type="number"
              step="0.01"
              min="0.01"
              required
              dir="ltr"
              placeholder="0.00"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-left font-mono text-sm font-bold dark:border-slate-700 dark:bg-slate-800"
            />
          </div>

          <div>
            <label htmlFor="v-src" className="mb-1 block text-xs font-semibold">
              {isTransfer ? "من خزينة / بنك *" : "الخزينة / البنك *"}
            </label>
            <select
              id="v-src"
              name="treasury_account_id"
              required
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="">اختر الخزينة أو البنك...</option>
              {activeTreasury.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.code} — {t.name_ar}
                </option>
              ))}
            </select>
          </div>

          {isTransfer ? (
            <div>
              <label htmlFor="v-dst" className="mb-1 block text-xs font-semibold">
                إلى خزينة / بنك *
              </label>
              <select
                id="v-dst"
                name="destination_treasury_account_id"
                required
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="">اختر الحساب المحوَّل إليه...</option>
                {activeTreasury.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.code} — {t.name_ar}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div>
              <label htmlFor="v-cp" className="mb-1 block text-xs font-semibold">
                الحساب المحاسبي المقابل (GL) *
              </label>
              <select
                id="v-cp"
                name="counterparty_gl_account_id"
                required
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="">اختر الحساب المقابل...</option>
                {postableGl.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.account_code} — {a.account_name_ar}
                  </option>
                ))}
              </select>
            </div>
          )}

          {voucherType === "receipt" ? (
            <div>
              <label htmlFor="v-cust" className="mb-1 block text-xs font-semibold">
                العميل (اختياري — يخصم من رصيده تلقائيًا)
              </label>
              <select
                id="v-cust"
                name="customer_id"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="">تحصيل عام بدون عميل محدد</option>
                {customers
                  .filter((c) => c.is_active)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} — {c.name_ar}
                    </option>
                  ))}
              </select>
            </div>
          ) : voucherType === "payment" ? (
            <div>
              <label htmlFor="v-supp" className="mb-1 block text-xs font-semibold">
                المورد (اختياري — يخصم من مستحقاته تلقائيًا)
              </label>
              <select
                id="v-supp"
                name="supplier_id"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="">صرف عام بدون مورد محدد</option>
                {suppliers
                  .filter((s) => s.is_active)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.code} — {s.name_ar}
                    </option>
                  ))}
              </select>
            </div>
          ) : (
            <div>
              <label htmlFor="v-party" className="mb-1 block text-xs font-semibold">
                المستفيد / الدافع (اختياري)
              </label>
              <input
                id="v-party"
                name="party_name"
                type="text"
                placeholder="اسم الجهة أو الموظف..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
          )}

          <div>
            <label htmlFor="v-branch" className="mb-1 block text-xs font-semibold">
              الفرع
            </label>
            <select
              id="v-branch"
              name="branch_id"
              defaultValue={defaultBranchId ?? ""}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="">حسب الخزينة / مركزي</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name_ar || b.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="v-cc" className="mb-1 block text-xs font-semibold">
              مركز التكلفة (اختياري)
            </label>
            <select
              id="v-cc"
              name="cost_center_id"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="">بدون مركز تكلفة</option>
              {costCenters
                .filter((c) => c.is_active)
                .map((cc) => (
                  <option key={cc.id} value={cc.id}>
                    {cc.code} — {cc.name_ar}
                  </option>
                ))}
            </select>
          </div>

          <div>
            <label htmlFor="v-ref" className="mb-1 block text-xs font-semibold">
              الرقم المرجعي / الشيك (اختياري)
            </label>
            <input
              id="v-ref"
              name="reference_number"
              type="text"
              dir="ltr"
              placeholder="CHK-1004"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-left font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
            />
          </div>
        </div>

        <input type="hidden" name="currency_code" value={baseCurrency} />
        <input type="hidden" name="exchange_rate" value="1" />

        <div>
          <label htmlFor="v-desc" className="mb-1 block text-xs font-semibold">
            البيان *
          </label>
          <textarea
            id="v-desc"
            name="description"
            required
            rows={2}
            placeholder="وصف واضح للحركة النقدية أو البنكية..."
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
          />
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
          <button
            type="submit"
            name="intent"
            value="draft"
            disabled={isPending}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          >
            <Save className="h-4 w-4" />
            <span>حفظ كمسودة</span>
          </button>

          {canPost ? (
            <button
              type="submit"
              name="intent"
              value="post"
              disabled={isPending}
              className="inline-flex items-center gap-2 rounded-lg bg-brand-700 px-5 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
              <span>{isPending ? "جاري الترحيل..." : "حفظ وترحيل للأستاذ العام"}</span>
            </button>
          ) : null}
        </div>
      </form>
    </Card>
  );
}
