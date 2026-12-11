"use client";

import { useActionState, useState } from "react";
import { Building2, Plus, Settings2, X } from "lucide-react";
import {
  createTenantAction,
  manageTenantSubscriptionAction,
  type PlatformActionState,
} from "@/app/actions/platform-admin";
import { Badge, type BadgeVariant } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import type {
  PlatformTenantUsageRow,
  SubscriptionPlanRecord,
  SubscriptionStatus,
} from "@/types";

const INITIAL_STATE: PlatformActionState = { status: "idle", message: null };

interface TenantsManagerProps {
  tenants: PlatformTenantUsageRow[];
  plans: SubscriptionPlanRecord[];
}

const SUBSCRIPTION_META: Record<
  SubscriptionStatus,
  { label: string; variant: BadgeVariant }
> = {
  trial: { label: "تجريبي", variant: "amber" },
  active: { label: "نشط", variant: "emerald" },
  past_due: { label: "متأخر السداد", variant: "rose" },
  grace_period: { label: "مهلة سماح", variant: "amber" },
  suspended: { label: "موقوف", variant: "rose" },
  canceled: { label: "ملغى", variant: "rose" },
  archived: { label: "مؤرشف", variant: "slate" },
};

function QuotaMeter({ used, max }: { used: number; max: number }) {
  const pct = max > 0 ? Math.min(100, Math.round((used / max) * 100)) : 0;
  const barColor =
    pct >= 90 ? "bg-rose-500" : pct >= 70 ? "bg-amber-500" : "bg-brand-600";

  return (
    <div className="min-w-[84px]">
      <div className="flex items-center justify-between text-[11px] tabular-nums">
        <span className="font-bold text-slate-900 dark:text-slate-100">
          {used} / {max}
        </span>
        <span className="text-slate-400">{pct}%</span>
      </div>
      <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
        <div
          className={`h-full rounded-full transition-all ${barColor}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export function TenantsManager({ tenants, plans }: TenantsManagerProps) {
  const [createState, createAction, isCreating] = useActionState(
    createTenantAction,
    INITIAL_STATE
  );
  const [manageState, manageAction, isManaging] = useActionState(
    manageTenantSubscriptionAction,
    INITIAL_STATE
  );
  const [editingTenant, setEditingTenant] =
    useState<PlatformTenantUsageRow | null>(null);
  const [selectedPlanId, setSelectedPlanId] = useState<string>("");
  const [selectedMaxBranches, setSelectedMaxBranches] = useState<number>(3);
  const [selectedMaxUsers, setSelectedMaxUsers] = useState<number>(15);

  const openManageModal = (row: PlatformTenantUsageRow) => {
    setEditingTenant(row);
    setSelectedPlanId(row.plan_id ?? plans[0]?.id ?? "");
    setSelectedMaxBranches(row.max_branches);
    setSelectedMaxUsers(row.max_users);
  };

  const handlePlanSelectChange = (planId: string) => {
    setSelectedPlanId(planId);
    const matched = plans.find((p) => p.id === planId);
    if (matched) {
      setSelectedMaxBranches(matched.max_branches);
      setSelectedMaxUsers(matched.max_users);
    }
  };

  const columns: DataTableColumn<PlatformTenantUsageRow>[] = [
    {
      id: "company",
      header: "الشركة (Tenant)",
      accessor: (r) => `${r.name} ${r.slug}`,
      sortable: true,
      render: (r) => (
        <div>
          <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
            {r.name}
          </p>
          <p className="font-mono text-[11px] text-slate-500">
            {r.slug} • {r.currency_code}
          </p>
        </div>
      ),
    },
    {
      id: "plan",
      header: "الباقة والحالة",
      accessor: (r) => `${r.plan_name_ar ?? ""} ${r.subscription_status}`,
      sortable: true,
      render: (r) => {
        const meta = SUBSCRIPTION_META[r.subscription_status] ?? {
          label: r.subscription_status,
          variant: "slate" as BadgeVariant,
        };
        return (
          <div className="space-y-1">
            <Badge variant={meta.variant}>{meta.label}</Badge>
            <p className="text-[11px] text-slate-600 dark:text-slate-400">
              {r.plan_name_ar ?? "مخصصة"}
            </p>
          </div>
        );
      },
    },
    {
      id: "branches",
      header: "الفروع",
      accessor: (r) => r.branches_count,
      sortable: true,
      render: (r) => <QuotaMeter used={r.branches_count} max={r.max_branches} />,
    },
    {
      id: "users",
      header: "المستخدمون",
      accessor: (r) => r.active_users_count,
      sortable: true,
      render: (r) => <QuotaMeter used={r.active_users_count} max={r.max_users} />,
    },
    {
      id: "volume",
      header: "النشاط التشغيلي",
      accessor: (r) => r.journals_count + r.sales_invoices_count + r.purchase_invoices_count,
      sortable: true,
      render: (r) => (
        <div className="space-y-0.5 text-[11px] text-slate-600 tabular-nums dark:text-slate-400">
          <p>
            قيود: <strong className="text-slate-900 dark:text-slate-100">{r.journals_count}</strong>{" "}
            • أصناف: <strong className="text-slate-900 dark:text-slate-100">{r.items_count}</strong>
          </p>
          <p>
            فواتير بيع/شراء:{" "}
            <strong className="text-slate-900 dark:text-slate-100">
              {r.sales_invoices_count + r.purchase_invoices_count}
            </strong>
          </p>
        </div>
      ),
    },
    {
      id: "actions",
      header: "إدارة",
      accessor: (r) => r.tenant_id,
      render: (r) => (
        <button
          type="button"
          onClick={() => openManageModal(r)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-800 transition-colors hover:bg-indigo-100 dark:border-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-200"
        >
          <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>الاشتراك والحدود</span>
        </button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      {/* Subscription & Quota Management Drawer/Panel */}
      {editingTenant ? (
        <Card className="border-indigo-200 dark:border-indigo-900">
          <CardHeader
            title={`إدارة اشتراك وحدود: ${editingTenant.name}`}
            subtitle={`المعرّف: ${editingTenant.slug} — تُحفظ التغييرات في subscription_events وaudit_logs`}
            action={
              <button
                type="button"
                onClick={() => setEditingTenant(null)}
                aria-label="إغلاق لوحة إدارة الاشتراك"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            }
          />
          <form action={manageAction} className="space-y-4 p-5">
            <input type="hidden" name="tenant_id" value={editingTenant.tenant_id} />

            {manageState.message ? (
              <div
                role="status"
                className={
                  manageState.status === "success"
                    ? "rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800"
                    : "rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700"
                }
              >
                {manageState.message}
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
              <div>
                <label
                  htmlFor="manage-plan"
                  className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  الباقة
                </label>
                <select
                  id="manage-plan"
                  name="plan_id"
                  value={selectedPlanId}
                  onChange={(e) => handlePlanSelectChange(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  {plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name_ar}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="manage-status"
                  className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  حالة الاشتراك
                </label>
                <select
                  id="manage-status"
                  name="subscription_status"
                  defaultValue={editingTenant.subscription_status}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <option value="trial">تجريبي (trial)</option>
                  <option value="active">نشط (active)</option>
                  <option value="past_due">متأخر السداد (past_due)</option>
                  <option value="grace_period">مهلة سماح (grace_period)</option>
                  <option value="suspended">موقوف (suspended)</option>
                  <option value="canceled">ملغى (canceled)</option>
                  <option value="archived">مؤرشف (archived)</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="manage-branches"
                  className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  الحد الأقصى للفروع
                </label>
                <input
                  id="manage-branches"
                  name="max_branches"
                  type="number"
                  min={Math.max(1, editingTenant.branches_count)}
                  value={selectedMaxBranches}
                  onChange={(e) => setSelectedMaxBranches(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>

              <div>
                <label
                  htmlFor="manage-users"
                  className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  الحد الأقصى للمستخدمين
                </label>
                <input
                  id="manage-users"
                  name="max_users"
                  type="number"
                  min={Math.max(1, editingTenant.active_users_count)}
                  value={selectedMaxUsers}
                  onChange={(e) => setSelectedMaxUsers(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>

              <div>
                <label
                  htmlFor="manage-trial"
                  className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  نهاية الفترة التجريبية
                </label>
                <input
                  id="manage-trial"
                  name="trial_ends_at"
                  type="date"
                  defaultValue={
                    editingTenant.trial_ends_at
                      ? editingTenant.trial_ends_at.slice(0, 10)
                      : ""
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="flex-1">
                <label
                  htmlFor="manage-notes"
                  className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  ملاحظات التغيير (تُسجل في سجل الأحداث)
                </label>
                <input
                  id="manage-notes"
                  name="notes"
                  type="text"
                  placeholder="مثال: ترقية إلى باقة الأعمال وتفعيل الاشتراك السنوي"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
              <button
                type="submit"
                disabled={isManaging}
                className="inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-indigo-700 px-5 text-xs font-semibold text-white hover:bg-indigo-800 disabled:opacity-50"
              >
                <span>{isManaging ? "جاري الحفظ..." : "اعتماد التحديث"}</span>
              </button>
            </div>
          </form>
        </Card>
      ) : null}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Tenants Directory with Usage Metrics */}
        <Card className="overflow-hidden xl:col-span-8">
          <CardHeader
            title="الشركات المشتركة ومؤشرات الاستخدام"
            subtitle="إحصائيات حقيقية من قاعدة البيانات لحجم الاستخدام وحدود الباقة"
            action={<Badge variant="brand">{tenants.length} شركة</Badge>}
          />
          <div className="p-4">
            <DataTable
              rows={tenants}
              columns={columns}
              getRowId={(r) => r.tenant_id}
              exportFilename="mk-erp-platform-tenants"
              emptyMessage="لا توجد شركات مسجلة حتى الآن."
            />
          </div>
        </Card>

        {/* Dynamic Tenant Provisioning Form */}
        <Card className="xl:col-span-4">
          <CardHeader
            title="تأسيس شركة جديدة (Platform Provision)"
            subtitle="ينشئ الشركة والأدوار القياسية والفروع ديناميكيًا"
            action={
              <Building2 className="h-4 w-4 text-indigo-600" aria-hidden="true" />
            }
          />

          <form action={createAction} className="space-y-4 p-5">
            {createState.message ? (
              <div
                role="status"
                className={
                  createState.status === "success"
                    ? "rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800"
                    : "rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700"
                }
              >
                {createState.message}
              </div>
            ) : null}

            <div>
              <label
                htmlFor="tenant-name"
                className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                اسم الشركة
              </label>
              <input
                id="tenant-name"
                name="name"
                type="text"
                required
                placeholder="مثال: شركة النور للأزياء"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="tenant-legal"
                className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                الاسم القانوني (اختياري)
              </label>
              <input
                id="tenant-legal"
                name="legal_name"
                type="text"
                placeholder="الاسم المسجل بالسجل التجاري"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="tenant-slug"
                className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                المعرّف الفريد (Slug — إنجليزي)
              </label>
              <input
                id="tenant-slug"
                name="slug"
                type="text"
                required
                dir="ltr"
                placeholder="alnoor-fashion"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-left font-mono text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="plan-code"
                  className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  الباقة
                </label>
                <select
                  id="plan-code"
                  name="plan_code"
                  defaultValue="business"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  {plans.map((plan) => (
                    <option key={plan.id} value={plan.code}>
                      {plan.name_ar}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="sub-status"
                  className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  حالة الاشتراك
                </label>
                <select
                  id="sub-status"
                  name="subscription_status"
                  defaultValue="trial"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <option value="trial">تجريبي (trial)</option>
                  <option value="active">نشط (active)</option>
                </select>
              </div>
            </div>

            <div>
              <label
                htmlFor="initial-branches"
                className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                الفروع الأولية (افصل بفاصلة)
              </label>
              <textarea
                id="initial-branches"
                name="initial_branches"
                rows={2}
                placeholder="Main Branch, Maadi, Heliopolis"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>

            <button
              type="submit"
              disabled={isCreating}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-700 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-indigo-800 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>{isCreating ? "جاري التأسيس..." : "إنشاء الشركة والفروع"}</span>
            </button>
          </form>
        </Card>
      </div>
    </div>
  );
}
