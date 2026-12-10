"use client";

import { useMemo, useState, useTransition } from "react";
import {
  AlertTriangle,
  ChevronDown,
  ChevronLeft,
  ChevronsDownUp,
  ChevronsUpDown,
  Download,
  FileSpreadsheet,
  Folder,
  FolderOpen,
  FolderTree,
  ListTree,
  Plus,
  Printer,
  Search,
  Sparkles,
  Table2,
  Upload,
} from "lucide-react";
import {
  applyCoaTemplateAction,
  toggleAccountStatusAction,
} from "@/app/actions/accounting";
import { AccountDetailsPanel } from "@/components/accounting/coa/AccountDetailsPanel";
import { AccountFormModal } from "@/components/accounting/coa/AccountFormModal";
import { CoaImportWizardModal } from "@/components/accounting/coa/CoaImportWizardModal";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import { ACCOUNT_TYPE_LABELS } from "@/lib/accounting/format";
import { cn } from "@/lib/utils";
import type {
  AccountRecord,
  AccountTypeRecord,
  AuditLogRecord,
  CoaTemplateRecord,
} from "@/types";

interface CoaWorkbenchProps {
  accounts: AccountRecord[];
  accountTypes: AccountTypeRecord[];
  templates: CoaTemplateRecord[];
  auditLogs: AuditLogRecord[];
  currencyCode: string;
  canManage: boolean;
  canImport: boolean;
  canExport: boolean;
}

export function CoaWorkbench({
  accounts,
  accountTypes,
  templates,
  auditLogs,
  currencyCode,
  canManage,
  canImport,
  canExport,
}: CoaWorkbenchProps) {
  const { pushToast } = useUiPreferences();
  const [isPending, startTransition] = useTransition();

  const [viewMode, setViewMode] = useState<"tree" | "table">("tree");
  const [search, setSearch] = useState("");
  const [natureFilter, setNatureFilter] = useState<string>("all");
  const [statementFilter, setStatementFilter] = useState<string>("all");
  const [levelFilter, setLevelFilter] = useState<string>("all");
  const [kindFilter, setKindFilter] = useState<string>("all");
  const [typeFilter, setTypeFilter] = useState<string>("all");

  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(new Set());
  const [selectedId, setSelectedId] = useState<string | null>(
    accounts[0]?.id ?? null
  );

  const [formState, setFormState] = useState<{
    open: boolean;
    mode: "create" | "edit";
    parent: AccountRecord | null;
    editing: AccountRecord | null;
  }>({ open: false, mode: "create", parent: null, editing: null });

  const [importOpen, setImportOpen] = useState(false);
  const [templateConfirmOpen, setTemplateConfirmOpen] = useState(false);

  const accountById = useMemo(() => {
    const map = new Map<string, AccountRecord>();
    for (const acc of accounts) map.set(acc.id, acc);
    return map;
  }, [accounts]);

  const childrenMap = useMemo(() => {
    const map = new Map<string, AccountRecord[]>();
    for (const acc of accounts) {
      const key = acc.parent_account_id ?? "__root__";
      const list = map.get(key) ?? [];
      list.push(acc);
      map.set(key, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.account_code.localeCompare(b.account_code));
    }
    return map;
  }, [accounts]);

  const stats = useMemo(() => {
    const total = accounts.length;
    const headers = accounts.filter((a) => !a.is_postable).length;
    const posting = accounts.filter((a) => a.is_postable).length;
    const active = accounts.filter((a) => a.is_active).length;
    const inactive = total - active;
    const needsReview = accounts.filter((a) => a.needs_review).length;
    return { total, headers, posting, active, inactive, needsReview };
  }, [accounts]);

  const availableLevels = useMemo(() => {
    const set = new Set<number>();
    for (const a of accounts) set.add(a.account_level);
    return Array.from(set).sort((a, b) => a - b);
  }, [accounts]);

  const hasActiveFilter =
    search.trim().length > 0 ||
    natureFilter !== "all" ||
    statementFilter !== "all" ||
    levelFilter !== "all" ||
    kindFilter !== "all" ||
    typeFilter !== "all";

  const visibleIdSet = useMemo(() => {
    const matches = new Set<string>();
    const q = search.trim().toLowerCase();

    for (const acc of accounts) {
      if (natureFilter !== "all" && acc.normal_balance !== natureFilter) continue;
      if (statementFilter !== "all" && acc.financial_statement !== statementFilter)
        continue;
      if (levelFilter !== "all" && String(acc.account_level) !== levelFilter)
        continue;
      if (kindFilter === "header" && acc.is_postable) continue;
      if (kindFilter === "posting" && !acc.is_postable) continue;
      if (kindFilter === "active" && !acc.is_active) continue;
      if (kindFilter === "inactive" && acc.is_active) continue;
      if (kindFilter === "review" && !acc.needs_review) continue;
      if (typeFilter !== "all" && acc.account_type_code !== typeFilter) continue;

      if (q) {
        const hit =
          acc.account_code.toLowerCase().includes(q) ||
          acc.account_name_ar.toLowerCase().includes(q) ||
          acc.account_name_en.toLowerCase().includes(q);
        if (!hit) continue;
      }

      matches.add(acc.id);
    }

    // Preserve ancestors of matching rows so the tree stays coherent
    if (hasActiveFilter) {
      const withAncestors = new Set(matches);
      for (const id of matches) {
        let curr = accountById.get(id)?.parent_account_id ?? null;
        let hops = 0;
        while (curr && hops < 12) {
          withAncestors.add(curr);
          curr = accountById.get(curr)?.parent_account_id ?? null;
          hops++;
        }
      }
      return withAncestors;
    }

    return matches;
  }, [
    accounts,
    search,
    natureFilter,
    statementFilter,
    levelFilter,
    kindFilter,
    typeFilter,
    hasActiveFilter,
    accountById,
  ]);

  // Flatten visible tree rows in DFS order
  const flattenedTree = useMemo(() => {
    const result: Array<{ account: AccountRecord; hasChildren: boolean }> = [];
    const visit = (parentId: string) => {
      const list = childrenMap.get(parentId) ?? [];
      for (const acc of list) {
        if (!visibleIdSet.has(acc.id)) continue;
        const kids = (childrenMap.get(acc.id) ?? []).filter((k) =>
          visibleIdSet.has(k.id)
        );
        const hasChildren = kids.length > 0;
        result.push({ account: acc, hasChildren });
        if (hasChildren && (hasActiveFilter || !collapsedIds.has(acc.id))) {
          visit(acc.id);
        }
      }
    };
    visit("__root__");
    return result;
  }, [childrenMap, visibleIdSet, collapsedIds, hasActiveFilter]);

  const tableRows = useMemo(
    () => accounts.filter((a) => visibleIdSet.has(a.id)),
    [accounts, visibleIdSet]
  );

  const selectedAccount =
    (selectedId ? accountById.get(selectedId) : null) ?? accounts[0] ?? null;
  const selectedParent =
    selectedAccount?.parent_account_id
      ? accountById.get(selectedAccount.parent_account_id) ?? null
      : null;

  const expandAll = () => setCollapsedIds(new Set());
  const collapseAll = () => {
    const headers = accounts.filter((a) => !a.is_postable).map((a) => a.id);
    setCollapsedIds(new Set(headers));
  };

  const toggleExpand = (id: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleToggleStatus = (acc: AccountRecord) => {
    startTransition(async () => {
      const res = await toggleAccountStatusAction(acc.id, !acc.is_active);
      pushToast({
        title: res.status === "success" ? "تم تحديث الحساب" : "تعذّر التحديث",
        description: res.message ?? "",
        variant: res.status === "success" ? "success" : "error",
      });
    });
  };

  const handleApplyTemplate = () => {
    const defaultCode =
      templates.find((t) => t.is_default)?.code ?? "mk_standard_ar_eg";
    startTransition(async () => {
      const res = await applyCoaTemplateAction(defaultCode);
      setTemplateConfirmOpen(false);
      pushToast({
        title:
          res.status === "success" ? "تم تطبيق القالب القياسي" : "تعذّر التطبيق",
        description: res.message ?? "",
        variant: res.status === "success" ? "success" : "error",
      });
    });
  };

  const exportFullCsv = () => {
    const headers = [
      "account_code",
      "account_name_ar",
      "account_name_en",
      "account_level",
      "type",
      "normal_balance",
      "financial_statement",
      "parent_code",
      "main_tab",
      "sub_tab",
      "is_reconcilable",
      "is_active",
    ];
    const escape = (v: unknown) => {
      const raw = String(v ?? "");
      const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
      return /[",\n']/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
    };
    const lines = [
      headers.join(","),
      ...tableRows.map((a) =>
        [
          a.account_code,
          a.account_name_ar,
          a.account_name_en,
          a.account_level,
          a.is_postable ? "فرعي" : "رئيسي",
          a.normal_balance === "debit" ? "مدين" : "دائن",
          a.financial_statement === "balance_sheet"
            ? "المركز المالي"
            : "قائمة الدخل",
          a.parent_account_id
            ? accountById.get(a.parent_account_id)?.account_code ?? ""
            : "",
          a.main_tab ?? "",
          a.sub_tab ?? "",
          a.is_reconcilable ? "نعم" : "لا",
          a.is_active ? "نشط" : "موقوف",
        ]
          .map(escape)
          .join(",")
      ),
    ];
    const blob = new Blob([`\uFEFF${lines.join("\n")}`], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "mk-erp-chart-of-accounts.csv";
    link.click();
    URL.revokeObjectURL(url);
  };

  const tableColumns: DataTableColumn<AccountRecord>[] = [
    {
      id: "code",
      header: "الكود",
      accessor: (a) => a.account_code,
      sortable: true,
      render: (a) => (
        <span className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
          {a.account_code}
        </span>
      ),
    },
    {
      id: "name",
      header: "اسم الحساب",
      accessor: (a) => `${a.account_name_ar} ${a.account_name_en}`,
      sortable: true,
      render: (a) => (
        <button
          type="button"
          onClick={() => setSelectedId(a.id)}
          className="text-start hover:text-brand-700"
        >
          <p className={a.is_postable ? "text-xs font-medium" : "text-xs font-bold"}>
            {a.account_name_ar}
          </p>
          <p className="text-[11px] text-slate-400">{a.account_name_en}</p>
        </button>
      ),
    },
    {
      id: "level",
      header: "المستوى",
      accessor: (a) => a.account_level,
      sortable: true,
      align: "center",
    },
    {
      id: "type",
      header: "النوع",
      accessor: (a) => (a.is_postable ? "فرعي" : "رئيسي"),
      sortable: true,
      render: (a) => (
        <Badge variant={a.is_postable ? "brand" : "slate"}>
          {a.is_postable ? "فرعي (ترحيل)" : "رئيسي"}
        </Badge>
      ),
    },
    {
      id: "nature",
      header: "الطبيعة",
      accessor: (a) => a.normal_balance,
      sortable: true,
      render: (a) => (
        <span className="text-xs">
          {a.normal_balance === "debit" ? "مدين" : "دائن"}
        </span>
      ),
    },
    {
      id: "statement",
      header: "القائمة",
      accessor: (a) => a.financial_statement,
      sortable: true,
      render: (a) => (
        <span className="text-xs text-slate-600 dark:text-slate-300">
          {a.financial_statement === "balance_sheet"
            ? "المركز المالي"
            : "قائمة الدخل"}
        </span>
      ),
    },
    {
      id: "status",
      header: "الحالة",
      accessor: (a) => (a.is_active ? "نشط" : "موقوف"),
      render: (a) => (
        <Badge variant={a.is_active ? "emerald" : "rose"}>
          {a.is_active ? "نشط" : "موقوف"}
        </Badge>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      {/* Main COA KPI Dashboard */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Card className="p-4">
          <p className="text-xs text-slate-500">إجمالي الحسابات</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {stats.total}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">حسابات رئيسية (أب)</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-indigo-700 dark:text-indigo-300">
            {stats.headers}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">حسابات فرعية (ترحيل)</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-brand-700 dark:text-brand-300">
            {stats.posting}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">حسابات نشطة</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-300">
            {stats.active}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">حسابات موقوفة</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-rose-700 dark:text-rose-300">
            {stats.inactive}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">تحتاج مراجعة</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-amber-600 dark:text-amber-300">
            {stats.needsReview}
          </p>
        </Card>
      </div>

      {/* Action & Filter Toolbar */}
      <Card className="no-print p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {canManage ? (
              <button
                type="button"
                onClick={() =>
                  setFormState({
                    open: true,
                    mode: "create",
                    parent: null,
                    editing: null,
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-brand-800"
              >
                <Plus className="h-4 w-4" />
                <span>حساب جديد</span>
              </button>
            ) : null}

            {canImport || canManage ? (
              <>
                <button
                  type="button"
                  onClick={() => setImportOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 dark:border-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-200"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>معالج الاستيراد والتدقيق</span>
                </button>

                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => setTemplateConfirmOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                  <span>تطبيق الدليل القياسي (MK ERP)</span>
                </button>
              </>
            ) : null}

            {canExport ? (
              <>
                <button
                  type="button"
                  onClick={exportFullCsv}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>تصدير CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>طباعة</span>
                </button>
              </>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setViewMode("tree")}
              className={cn(
                "inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold",
                viewMode === "tree"
                  ? "bg-slate-900 text-white dark:bg-brand-700"
                  : "border border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              )}
            >
              <ListTree className="h-3.5 w-3.5" />
              <span>الشجرة الهرمية</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode("table")}
              className={cn(
                "inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold",
                viewMode === "table"
                  ? "bg-slate-900 text-white dark:bg-brand-700"
                  : "border border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              )}
            >
              <Table2 className="h-3.5 w-3.5" />
              <span>عرض جدولي</span>
            </button>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-2.5 border-t border-slate-100 pt-3 dark:border-slate-800 sm:grid-cols-2 lg:grid-cols-6">
          <div className="relative lg:col-span-2">
            <Search className="pointer-events-none absolute start-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث برقم الحساب أو الاسم..."
              className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pe-3 ps-8 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
          </div>

          <select
            aria-label="طبيعة الحساب"
            value={natureFilter}
            onChange={(e) => setNatureFilter(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
          >
            <option value="all">كل الطبائع (مدين/دائن)</option>
            <option value="debit">مدين</option>
            <option value="credit">دائن</option>
          </select>

          <select
            aria-label="القائمة المالية"
            value={statementFilter}
            onChange={(e) => setStatementFilter(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
          >
            <option value="all">كل القوائم المالية</option>
            <option value="balance_sheet">المركز المالي</option>
            <option value="income_statement">قائمة الدخل</option>
          </select>

          <select
            aria-label="المستوى"
            value={levelFilter}
            onChange={(e) => setLevelFilter(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
          >
            <option value="all">كل المستويات</option>
            {availableLevels.map((lvl) => (
              <option key={lvl} value={String(lvl)}>
                المستوى {lvl}
              </option>
            ))}
          </select>

          <div className="grid grid-cols-2 gap-2">
            <select
              aria-label="النوع والحالة"
              value={kindFilter}
              onChange={(e) => setKindFilter(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="all">رئيسي وفرعي</option>
              <option value="header">رئيسي فقط</option>
              <option value="posting">فرعي فقط</option>
              <option value="active">نشط فقط</option>
              <option value="inactive">موقوف فقط</option>
              <option value="review">يحتاج مراجعة</option>
            </select>

            <select
              aria-label="التصنيف"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="all">كل التصنيفات</option>
              {accountTypes.map((t) => (
                <option key={t.code} value={t.code}>
                  {t.name_ar}
                </option>
              ))}
            </select>
          </div>
        </div>
      </Card>

      {/* Master-Detail Split Workspace */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left / Start: Account Tree or DataTable */}
        <Card className="overflow-hidden xl:col-span-7">
          <CardHeader
            title={
              viewMode === "tree"
                ? "شجرة الحسابات الهرمية"
                : "جدول دليل الحسابات"
            }
            subtitle="اضغط على أي حساب لعرض تفاصيله وأرصدته وسجل التدقيق"
            action={
              viewMode === "tree" ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={expandAll}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                  >
                    <ChevronsUpDown className="h-3.5 w-3.5" />
                    <span>توسيع الكل</span>
                  </button>
                  <button
                    type="button"
                    onClick={collapseAll}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                  >
                    <ChevronsDownUp className="h-3.5 w-3.5" />
                    <span>طي الكل</span>
                  </button>
                </div>
              ) : (
                <Badge variant="brand">{tableRows.length} حساب</Badge>
              )
            }
          />

          {viewMode === "tree" ? (
            flattenedTree.length === 0 ? (
              <div className="p-10 text-center">
                <FolderTree className="mx-auto h-10 w-10 text-slate-300" />
                <p className="mt-3 text-sm font-semibold text-slate-700 dark:text-slate-300">
                  لا توجد حسابات مطابقة أو لم يتم تأسيس الدليل بعد
                </p>
                {canManage && accounts.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => setTemplateConfirmOpen(true)}
                    className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>تطبيق الدليل القياسي الآن</span>
                  </button>
                ) : null}
              </div>
            ) : (
              <div className="max-h-[720px] divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
                {flattenedTree.map(({ account: acc, hasChildren }) => {
                  const isExpanded =
                    hasActiveFilter || !collapsedIds.has(acc.id);
                  const isSelected = selectedAccount?.id === acc.id;
                  const indentPx = Math.max(0, acc.account_level - 1) * 18;

                  return (
                    <div
                      key={acc.id}
                      onClick={() => setSelectedId(acc.id)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setSelectedId(acc.id);
                        }
                      }}
                      className={cn(
                        "flex cursor-pointer items-center justify-between gap-2 px-4 py-2.5 text-xs transition-colors",
                        isSelected
                          ? "bg-brand-50/90 dark:bg-brand-900/30"
                          : "hover:bg-slate-50 dark:hover:bg-slate-800/50"
                      )}
                    >
                      <div
                        className="flex min-w-0 items-center gap-2"
                        style={{ paddingInlineStart: `${indentPx}px` }}
                      >
                        {hasChildren ? (
                          <button
                            type="button"
                            aria-label={isExpanded ? "طي" : "توسيع"}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleExpand(acc.id);
                            }}
                            className="flex h-5 w-5 shrink-0 items-center justify-center rounded hover:bg-slate-200/70 dark:hover:bg-slate-700"
                          >
                            {isExpanded ? (
                              <ChevronDown className="h-3.5 w-3.5 text-slate-500" />
                            ) : (
                              <ChevronLeft className="h-3.5 w-3.5 text-slate-500" />
                            )}
                          </button>
                        ) : (
                          <span className="inline-block h-5 w-5 shrink-0" />
                        )}

                        {!acc.is_postable ? (
                          isExpanded ? (
                            <FolderOpen className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                          ) : (
                            <Folder className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                          )
                        ) : (
                          <FileSpreadsheet className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                        )}

                        <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-bold text-slate-800 dark:bg-slate-800 dark:text-slate-200">
                          {acc.account_code}
                        </span>

                        <span
                          className={cn(
                            "truncate",
                            !acc.is_postable
                              ? "font-bold text-slate-950 dark:text-white"
                              : "font-medium text-slate-800 dark:text-slate-200",
                            !acc.is_active && "line-through opacity-50"
                          )}
                        >
                          {acc.account_name_ar}
                        </span>

                        {acc.needs_review ? (
                          <AlertTriangle
                            className="h-3.5 w-3.5 shrink-0 text-amber-500"
                            aria-label="يحتاج مراجعة"
                          />
                        ) : null}
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <span className="hidden text-[10px] text-slate-400 sm:inline">
                          {ACCOUNT_TYPE_LABELS[acc.account_type_code] ??
                            acc.account_type_code}
                        </span>
                        <Badge
                          variant={
                            acc.normal_balance === "debit" ? "slate" : "amber"
                          }
                        >
                          {acc.normal_balance === "debit" ? "مدين" : "دائن"}
                        </Badge>
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : (
            <div className="p-4">
              <DataTable
                rows={tableRows}
                columns={tableColumns}
                getRowId={(r) => r.id}
                exportFilename="mk-erp-coa"
                emptyMessage="لا توجد حسابات مطابقة."
              />
            </div>
          )}
        </Card>

        {/* Right / End: Inspector Panel */}
        <div className="xl:col-span-5">
          <AccountDetailsPanel
            account={selectedAccount}
            parentAccount={selectedParent}
            currencyCode={currencyCode}
            canManage={canManage}
            isToggling={isPending}
            onEdit={(acc) =>
              setFormState({
                open: true,
                mode: "edit",
                parent: null,
                editing: acc,
              })
            }
            onAddChild={(parent) =>
              setFormState({
                open: true,
                mode: "create",
                parent,
                editing: null,
              })
            }
            onToggleStatus={handleToggleStatus}
          />
        </div>
      </div>

      {/* Recent Tenant COA Audit History */}
      {auditLogs.length > 0 ? (
        <Card className="no-print">
          <CardHeader
            title="آخر تغييرات سجل التدقيق على شجرة الحسابات"
            subtitle="تغييرات محمية غير قابلة للحذف"
          />
          <div className="divide-y divide-slate-100 px-5 py-2 text-xs dark:divide-slate-800">
            {auditLogs.slice(0, 8).map((log) => (
              <div
                key={log.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2"
              >
                <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                  {log.action}
                </span>
                <span className="font-mono text-[11px] text-slate-400">
                  {new Date(log.created_at).toLocaleString("ar-EG")}
                </span>
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      <AccountFormModal
        open={formState.open}
        mode={formState.mode}
        initialParent={formState.parent}
        editingAccount={formState.editing}
        accounts={accounts}
        accountTypes={accountTypes}
        onClose={() =>
          setFormState((prev) => ({ ...prev, open: false }))
        }
      />

      <CoaImportWizardModal
        open={importOpen}
        existingAccounts={accounts}
        onClose={() => setImportOpen(false)}
      />

      <ConfirmDialog
        open={templateConfirmOpen}
        destructive={false}
        isLoading={isPending}
        title="تطبيق الدليل المحاسبي القياسي (MK ERP Template)"
        description="سيتم نسخ الحسابات القياسية (الاصول، الالتزامات وحقوق الملكية، المصروفات، والايرادات) إلى شجرة شركتك بشكل مستقل تمامًا، مع تخطي أي أكواد موجودة مسبقًا دون تعديلها أو تكرارها."
        confirmLabel="تطبيق الدليل القياسي"
        onConfirm={handleApplyTemplate}
        onCancel={() => setTemplateConfirmOpen(false)}
      />
    </div>
  );
}
