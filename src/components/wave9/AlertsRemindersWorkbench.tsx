"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import {
  AlarmClock,
  Bell,
  BellOff,
  Check,
  CheckCheck,
  Clock,
  Plus,
  RefreshCw,
  Settings2,
  ShieldAlert,
  Sparkles,
  Trash2,
} from "lucide-react";
import { markAllNotificationsReadAction } from "@/app/actions/enterprise";
import {
  actOnSmartReminderAction,
  notificationAction,
  runSmartAlertsScanAction,
  saveUserNotificationPreferencesAction,
  updateTenantAlertRuleAction,
  upsertSmartReminderAction,
} from "@/app/actions/wave9";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import { cn } from "@/lib/utils";
import type {
  NotificationRecord,
  SmartReminderRecord,
  SmartReminderScope,
  TenantAlertRuleRecord,
  TenantMemberOption,
  UserNotificationPreferenceRecord,
} from "@/types";

interface AlertsRemindersWorkbenchProps {
  initialNotifications: NotificationRecord[];
  initialRules: TenantAlertRuleRecord[];
  initialReminders: SmartReminderRecord[];
  initialPreferences: UserNotificationPreferenceRecord;
  members: TenantMemberOption[];
  canManageRules: boolean;
}

const CATEGORY_LABELS: Record<string, string> = {
  inventory: "المخزون",
  sales: "المبيعات",
  purchases: "المشتريات",
  approvals: "الاعتمادات",
  subscriptions: "الاشتراكات",
  maintenance: "الصيانة",
  support: "خدمة العملاء",
  accounting: "المحاسبة",
  field_ops: "تتبع المناديب",
  reminders: "التذكيرات",
  system: "النظام",
  treasury: "الخزينة",
  crm: "CRM",
};

const SCOPE_OPTIONS: Array<{ value: SmartReminderScope; label: string }> = [
  { value: "general", label: "عام" },
  { value: "sales", label: "المبيعات والتحصيل" },
  { value: "purchases", label: "المشتريات والموردون" },
  { value: "accounting", label: "المحاسبة والقيود" },
  { value: "treasury", label: "الخزينة والبنوك" },
  { value: "inventory", label: "المخزون والمستودعات" },
  { value: "crm", label: "العملاء المحتملون CRM" },
  { value: "hr", label: "الموارد البشرية" },
  { value: "projects", label: "المشاريع" },
  { value: "support", label: "خدمة العملاء" },
  { value: "field_ops", label: "زيارات المناديب (GPS)" },
];

export function AlertsRemindersWorkbench({
  initialNotifications,
  initialRules,
  initialReminders,
  initialPreferences,
  members,
  canManageRules,
}: AlertsRemindersWorkbenchProps) {
  const { pushToast } = useUiPreferences();
  const [isPending, startTransition] = useTransition();

  const [tab, setTab] = useState<"inbox" | "reminders" | "rules" | "preferences">("inbox");
  const [notifications, setNotifications] = useState(initialNotifications);
  const [rules, setRules] = useState(initialRules);
  const [reminders, setReminders] = useState(initialReminders);
  const [prefs, setPrefs] = useState(initialPreferences);

  // Inbox filters
  const [inboxFilter, setInboxFilter] = useState<"all" | "unread" | "critical">("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");

  // New Reminder Form State
  const [remTitle, setRemTitle] = useState("");
  const [remNotes, setRemNotes] = useState("");
  const [remScope, setRemScope] = useState<SmartReminderScope>("sales");
  const [remPriority, setRemPriority] = useState<"low" | "normal" | "high" | "urgent">("normal");
  const [remAt, setRemAt] = useState(() => {
    const d = new Date(Date.now() + 3600 * 1000);
    return d.toISOString().slice(0, 16);
  });
  const [remRecurrence, setRemRecurrence] = useState<"none" | "daily" | "weekly" | "monthly">("none");
  const [remAssignee, setRemAssignee] = useState("");
  const [remHref, setRemHref] = useState("");

  const nowMs = Date.now();
  const visibleNotifications = useMemo(() => {
    return notifications.filter((n) => {
      if (n.snoozed_until && new Date(n.snoozed_until).getTime() > nowMs) return false;
      if (inboxFilter === "unread" && n.is_read) return false;
      if (inboxFilter === "critical" && n.severity !== "critical" && n.severity !== "warning") {
        return false;
      }
      if (categoryFilter !== "all" && n.category !== categoryFilter) return false;
      return true;
    });
  }, [notifications, inboxFilter, categoryFilter, nowMs]);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.is_read).length,
    [notifications]
  );
  const criticalCount = useMemo(
    () => notifications.filter((n) => !n.is_read && n.severity === "critical").length,
    [notifications]
  );
  const dueRemindersCount = useMemo(
    () =>
      reminders.filter(
        (r) =>
          (r.status === "pending" || r.status === "snoozed") &&
          new Date(r.snoozed_until || r.remind_at).getTime() <= nowMs
      ).length,
    [reminders, nowMs]
  );

  const handleRunSmartScan = () => {
    startTransition(async () => {
      const res = await runSmartAlertsScanAction();
      if (res.status === "success") {
        pushToast({
          title: "اكتمل الفحص الذكي للشركة",
          description: res.message,
          variant: "success",
        });
        window.location.reload();
      } else {
        pushToast({ title: "تعذّر الفحص", description: res.message, variant: "error" });
      }
    });
  };

  const handleNotifAction = (
    id: string,
    action: "mark_read" | "snooze" | "delete",
    snoozeMins = 60
  ) => {
    startTransition(async () => {
      const res = await notificationAction(id, action, snoozeMins);
      if (res.status === "success") {
        if (action === "delete") {
          setNotifications((prev) => prev.filter((n) => n.id !== id));
        } else if (action === "mark_read") {
          setNotifications((prev) =>
            prev.map((n) => (n.id === id ? { ...n, is_read: true } : n))
          );
        } else if (action === "snooze") {
          const until = new Date(Date.now() + snoozeMins * 60_000).toISOString();
          setNotifications((prev) =>
            prev.map((n) => (n.id === id ? { ...n, snoozed_until: until } : n))
          );
        }
        pushToast({ title: "تم التحديث", description: res.message, variant: "info" });
      } else {
        pushToast({ title: "خطأ", description: res.message, variant: "error" });
      }
    });
  };

  const handleCreateReminder = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await upsertSmartReminderAction({
        titleAr: remTitle,
        notes: remNotes,
        moduleScope: remScope,
        priority: remPriority,
        remindAt: new Date(remAt).toISOString(),
        recurrence: remRecurrence,
        assignedUserId: remAssignee || null,
        actionHref: remHref || null,
      });
      if (res.status === "success" && res.data) {
        setReminders((prev) => [res.data!, ...prev]);
        setRemTitle("");
        setRemNotes("");
        setRemHref("");
        pushToast({ title: "تمت الجدولة", description: res.message, variant: "success" });
      } else {
        pushToast({ title: "تعذّر الحفظ", description: res.message, variant: "error" });
      }
    });
  };

  const handleReminderAct = (
    id: string,
    action: "complete" | "snooze" | "cancel" | "reopen",
    snoozeMins = 60
  ) => {
    startTransition(async () => {
      const res = await actOnSmartReminderAction(id, action, snoozeMins);
      if (res.status === "success" && res.data) {
        setReminders((prev) => prev.map((r) => (r.id === id ? res.data! : r)));
        pushToast({ title: "تم التحديث", description: res.message, variant: "success" });
      } else {
        pushToast({ title: "خطأ", description: res.message, variant: "error" });
      }
    });
  };

  const handleSaveRule = (rule: TenantAlertRuleRecord) => {
    startTransition(async () => {
      const res = await updateTenantAlertRuleAction({
        ruleCode: rule.rule_code,
        isEnabled: rule.is_enabled,
        severity: rule.severity,
        thresholdValue: rule.threshold_value,
        leadDays: rule.lead_days,
        cooldownHours: rule.cooldown_hours,
        notifyChannels: rule.notify_channels,
      });
      if (res.status === "success" && res.data) {
        setRules((prev) =>
          prev.map((r) => (r.rule_code === rule.rule_code ? res.data! : r))
        );
        pushToast({ title: "تم حفظ القاعدة", description: res.message, variant: "success" });
      } else {
        pushToast({ title: "تعذّر الحفظ", description: res.message, variant: "error" });
      }
    });
  };

  const handleSavePreferences = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await saveUserNotificationPreferencesAction({
        minSeverity: prefs.min_severity,
        mutedCategories: prefs.muted_categories,
        quietHoursEnabled: prefs.quiet_hours_enabled,
        quietHoursStart: prefs.quiet_hours_start,
        quietHoursEnd: prefs.quiet_hours_end,
        browserPushEnabled: prefs.browser_push_enabled,
        autoScanOnOpen: prefs.auto_scan_on_open,
      });
      if (res.status === "success" && res.data) {
        setPrefs(res.data);
        pushToast({ title: "تم الحفظ", description: res.message, variant: "success" });
      } else {
        pushToast({ title: "خطأ", description: res.message, variant: "error" });
      }
    });
  };

  const requestDesktopNotifications = async () => {
    if (typeof window === "undefined" || !("Notification" in window)) {
      pushToast({
        title: "غير مدعوم",
        description: "متصفحك الحالي لا يدعم إشعارات سطح المكتب.",
        variant: "error",
      });
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm === "granted") {
      setPrefs((p) => ({ ...p, browser_push_enabled: true }));
      new Notification("MK ERP — التنبيهات الذكية مفعّلة", {
        body: "ستصلك التنبيهات الحرجة والتذكيرات مباشرة.",
      });
      pushToast({
        title: "تم التفعيل",
        description: "تم منح صلاحية إشعارات المتصفح بنجاح — احفظ التفضيلات لتثبيتها.",
        variant: "success",
      });
    } else {
      pushToast({
        title: "تم الرفض",
        description: "يرجى السماح بالإشعارات من إعدادات المتصفح.",
        variant: "info",
      });
    }
  };

  return (
    <div className="space-y-6">
      {/* KPI & Smart Scan Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Card className="p-4">
          <p className="text-xs text-slate-500">تنبيهات غير مقروءة</p>
          <p className="mt-1 font-mono text-2xl font-extrabold text-brand-700 dark:text-brand-300">
            {unreadCount}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">تنبيهات حرجة (Critical)</p>
          <p className="mt-1 font-mono text-2xl font-extrabold text-rose-600">
            {criticalCount}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">تذكيرات مستحقة الآن</p>
          <p className="mt-1 font-mono text-2xl font-extrabold text-amber-600">
            {dueRemindersCount}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">قواعد إنذار مفعّلة</p>
          <p className="mt-1 font-mono text-2xl font-extrabold text-emerald-700 dark:text-emerald-400">
            {rules.filter((r) => r.is_enabled).length} / {rules.length}
          </p>
        </Card>
        <Card className="flex flex-col justify-center p-4">
          <button
            type="button"
            disabled={isPending}
            onClick={handleRunSmartScan}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-l from-brand-700 via-brand-600 to-indigo-600 px-3 py-2.5 text-xs font-bold text-white shadow-sm hover:brightness-110 disabled:opacity-50"
          >
            <RefreshCw className={cn("h-4 w-4", isPending && "animate-spin")} />
            <span>فحص وتوليد التنبيهات الآن</span>
          </button>
        </Card>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-1.5 rounded-2xl border border-white/95 bg-white/90 p-1.5 shadow-card ring-1 ring-slate-200/80 dark:border-slate-800 dark:bg-slate-900 dark:ring-slate-800">
        {(
          [
            { id: "inbox", label: `صندوق التنبيهات (${visibleNotifications.length})`, icon: Bell },
            { id: "reminders", label: `التذكيرات الذكية (${reminders.length})`, icon: AlarmClock },
            { id: "rules", label: "قواعد وحدود التنبيه المخصصة", icon: ShieldAlert },
            { id: "preferences", label: "تفضيلات الإشعارات وساعات الهدوء", icon: Settings2 },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={cn(
                "inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold transition-all",
                tab === item.id
                  ? "bg-gradient-to-l from-brand-700 to-brand-600 text-white shadow-sm"
                  : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: Smart Alerts Inbox */}
      {tab === "inbox" ? (
        <Card>
          <CardHeader
            title="صندوق التنبيهات الذكية المتعددة الوحدات"
            subtitle="تنبيهات مولّدة تلقائيًا من قواعد الشركة، تذكيرات مجدولة، ومخالفات النطاق الجغرافي"
            action={
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={inboxFilter}
                  onChange={(e) => setInboxFilter(e.target.value as "all" | "unread" | "critical")}
                  className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="all">الكل</option>
                  <option value="unread">غير مقروءة فقط</option>
                  <option value="critical">تحذيرات وحرجة</option>
                </select>
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="all">كل الأقسام</option>
                  {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
                {unreadCount > 0 ? (
                  <button
                    type="button"
                    onClick={async () => {
                      await markAllNotificationsReadAction();
                      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
                      pushToast({ title: "تم", description: "تم تحديد جميع التنبيهات كمقروءة.", variant: "success" });
                    }}
                    className="inline-flex items-center gap-1 rounded-xl border border-brand-200 bg-brand-50 px-3 py-1.5 text-xs font-bold text-brand-700 dark:border-brand-800 dark:bg-brand-950/40 dark:text-brand-300"
                  >
                    <CheckCheck className="h-3.5 w-3.5" />
                    <span>تحديد الكل كمقروء</span>
                  </button>
                ) : null}
              </div>
            }
          />

          <div className="divide-y divide-slate-100 p-5 dark:divide-slate-800">
            {visibleNotifications.length === 0 ? (
              <p className="py-10 text-center text-xs text-slate-400">
                لا توجد تنبيهات مطابقة حاليًا. اضغط &quot;فحص وتوليد التنبيهات الآن&quot; لتقييم جميع القواعد.
              </p>
            ) : (
              visibleNotifications.map((n) => (
                <div
                  key={n.id}
                  className={cn(
                    "flex flex-wrap items-start justify-between gap-3 rounded-xl px-3 py-3.5 transition-colors",
                    !n.is_read && "bg-brand-50/45 dark:bg-brand-950/20"
                  )}
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge
                        variant={
                          n.severity === "critical"
                            ? "rose"
                            : n.severity === "warning"
                            ? "amber"
                            : n.severity === "success"
                            ? "emerald"
                            : "brand"
                        }
                      >
                        {n.severity === "critical"
                          ? "حرج"
                          : n.severity === "warning"
                          ? "تنبيه"
                          : n.severity === "success"
                          ? "إنجاز"
                          : "معلومة"}
                      </Badge>
                      <Badge variant="slate">{CATEGORY_LABELS[n.category] ?? n.category}</Badge>
                      <span className="font-mono text-[10px] text-slate-400">
                        {n.created_at.slice(0, 16).replace("T", " ")}
                      </span>
                    </div>
                    <p className="text-sm font-bold text-slate-900 dark:text-white">{n.title_ar}</p>
                    {n.body_ar ? (
                      <p className="text-xs text-slate-600 dark:text-slate-400">{n.body_ar}</p>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {n.action_href ? (
                      <Link
                        href={n.action_href}
                        onClick={() => !n.is_read && handleNotifAction(n.id, "mark_read")}
                        className="rounded-xl bg-brand-700 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-brand-800"
                      >
                        فتح السجل ←
                      </Link>
                    ) : null}
                    {!n.is_read ? (
                      <button
                        type="button"
                        onClick={() => handleNotifAction(n.id, "mark_read")}
                        title="تمييز كمقروء"
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>مقروء</span>
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => handleNotifAction(n.id, "snooze", 60)}
                      title="تأجيل لمدة ساعة"
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
                    >
                      <Clock className="h-3.5 w-3.5" />
                      <span>غفوة 1س</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleNotifAction(n.id, "delete")}
                      title="حذف"
                      className="rounded-xl p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>
      ) : null}

      {/* TAB 2: Smart Personal & Team Reminders */}
      {tab === "reminders" ? (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          <Card className="p-5 xl:col-span-4">
            <h3 className="flex items-center gap-2 text-sm font-extrabold text-slate-900 dark:text-white">
              <Plus className="h-4 w-4 text-brand-600" />
              <span>إضافة تذكير ذكي مجدول</span>
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              تذكيرات فردية أو موجهة لأحد أعضاء الفريق بتكرار تلقائي
            </p>

            <form onSubmit={handleCreateReminder} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="mb-1 block font-bold text-slate-600 dark:text-slate-300">عنوان التذكير</label>
                <input
                  type="text"
                  required
                  value={remTitle}
                  onChange={(e) => setRemTitle(e.target.value)}
                  placeholder="مثال: متابعة تحصيل شيك عميل المتحدة"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block font-bold text-slate-600 dark:text-slate-300">تفاصيل / ملاحظات</label>
                <textarea
                  rows={2}
                  value={remNotes}
                  onChange={(e) => setRemNotes(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block font-bold text-slate-600 dark:text-slate-300">القسم</label>
                  <select
                    value={remScope}
                    onChange={(e) => setRemScope(e.target.value as SmartReminderScope)}
                    className="w-full rounded-xl border border-slate-200 px-2.5 py-2 dark:border-slate-700 dark:bg-slate-800"
                  >
                    {SCOPE_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-bold text-slate-600 dark:text-slate-300">الأولوية</label>
                  <select
                    value={remPriority}
                    onChange={(e) =>
                      setRemPriority(e.target.value as "low" | "normal" | "high" | "urgent")
                    }
                    className="w-full rounded-xl border border-slate-200 px-2.5 py-2 dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="low">منخفضة</option>
                    <option value="normal">عادية</option>
                    <option value="high">مرتفعة</option>
                    <option value="urgent">عاجل جدًا</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block font-bold text-slate-600 dark:text-slate-300">تاريخ ووقت التنبيه</label>
                  <input
                    type="datetime-local"
                    required
                    value={remAt}
                    onChange={(e) => setRemAt(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-2.5 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-bold text-slate-600 dark:text-slate-300">التكرار</label>
                  <select
                    value={remRecurrence}
                    onChange={(e) =>
                      setRemRecurrence(e.target.value as "none" | "daily" | "weekly" | "monthly")
                    }
                    className="w-full rounded-xl border border-slate-200 px-2.5 py-2 dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="none">مرة واحدة</option>
                    <option value="daily">يوميًا</option>
                    <option value="weekly">أسبوعيًا</option>
                    <option value="monthly">شهريًا</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="mb-1 block font-bold text-slate-600 dark:text-slate-300">تعيين لمستخدم (اختياري)</label>
                <select
                  value={remAssignee}
                  onChange={(e) => setRemAssignee(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-2.5 py-2 dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="">نفسي (المنشئ الحالي)</option>
                  {members.map((m) => (
                    <option key={m.user_id} value={m.user_id}>
                      {m.full_name} ({m.email})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block font-bold text-slate-600 dark:text-slate-300">رابط مباشر لشاشة العمل (اختياري)</label>
                <input
                  type="text"
                  value={remHref}
                  onChange={(e) => setRemHref(e.target.value)}
                  placeholder="/parties/aging أو /sales"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <button
                type="submit"
                disabled={isPending}
                className="w-full rounded-xl bg-gradient-to-l from-brand-700 to-brand-600 py-2.5 font-bold text-white shadow-sm hover:brightness-110 disabled:opacity-50"
              >
                حفظ التذكير الذكي
              </button>
            </form>
          </Card>

          <Card className="p-5 xl:col-span-8">
            <CardHeader
              title="قائمة التذكيرات المجدولة والمتكررة"
              subtitle="أكمل التذكير لتحديث موعد التكرار التالي تلقائيًا أو قم بتأجيله"
            />
            <div className="space-y-3 pt-4">
              {reminders.length === 0 ? (
                <p className="py-10 text-center text-xs text-slate-400">
                  لا توجد تذكيرات مسجلة بعد.
                </p>
              ) : (
                reminders.map((r) => {
                  const effectiveAt = new Date(r.snoozed_until || r.remind_at).getTime();
                  const isDue =
                    (r.status === "pending" || r.status === "snoozed") && effectiveAt <= nowMs;
                  return (
                    <div
                      key={r.id}
                      className={cn(
                        "flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4",
                        isDue
                          ? "border-rose-200 bg-rose-50/60 dark:border-rose-900 dark:bg-rose-950/20"
                          : r.status === "completed"
                          ? "border-slate-100 bg-slate-50/50 opacity-70 dark:border-slate-800 dark:bg-slate-900/50"
                          : "border-slate-200/80 bg-white dark:border-slate-800 dark:bg-slate-900"
                      )}
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge
                            variant={
                              r.status === "completed"
                                ? "emerald"
                                : isDue
                                ? "rose"
                                : r.priority === "urgent"
                                ? "rose"
                                : r.priority === "high"
                                ? "amber"
                                : "brand"
                            }
                          >
                            {r.status === "completed"
                              ? "مكتمل"
                              : isDue
                              ? "مستحق الآن"
                              : r.status === "snoozed"
                              ? "مؤجل"
                              : "مجدول"}
                          </Badge>
                          <Badge variant="slate">{r.module_scope}</Badge>
                          {r.recurrence !== "none" ? (
                            <Badge variant="brand">تكرار: {r.recurrence}</Badge>
                          ) : null}
                          <span className="font-mono text-[11px] text-slate-500">
                            {(r.snoozed_until || r.remind_at).slice(0, 16).replace("T", " ")}
                          </span>
                          {r.assigned_user_name ? (
                            <span className="text-[11px] font-semibold text-slate-500">
                              ← {r.assigned_user_name}
                            </span>
                          ) : null}
                        </div>
                        <p className="text-sm font-bold text-slate-900 dark:text-white">{r.title_ar}</p>
                        {r.notes ? <p className="text-xs text-slate-500">{r.notes}</p> : null}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        {r.status !== "completed" && r.status !== "cancelled" ? (
                          <>
                            <button
                              type="button"
                              onClick={() => handleReminderAct(r.id, "complete")}
                              className="rounded-xl bg-emerald-600 px-3 py-1.5 font-bold text-white hover:bg-emerald-700"
                            >
                              إتمام ✓
                            </button>
                            <button
                              type="button"
                              onClick={() => handleReminderAct(r.id, "snooze", 60)}
                              className="rounded-xl border border-slate-200 px-2.5 py-1.5 font-semibold hover:bg-slate-100 dark:border-slate-700"
                            >
                              +1 ساعة
                            </button>
                            <button
                              type="button"
                              onClick={() => handleReminderAct(r.id, "snooze", 1440)}
                              className="rounded-xl border border-slate-200 px-2.5 py-1.5 font-semibold hover:bg-slate-100 dark:border-slate-700"
                            >
                              غدًا
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleReminderAct(r.id, "reopen")}
                            className="rounded-xl border border-slate-200 px-3 py-1.5 font-semibold hover:bg-slate-100 dark:border-slate-700"
                          >
                            إعادة فتح
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </Card>
        </div>
      ) : null}

      {/* TAB 3: Customizable Tenant Alert Rules */}
      {tab === "rules" ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {rules.map((rule) => (
            <Card key={rule.id} className="flex flex-col justify-between p-5">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <Badge variant="slate">{CATEGORY_LABELS[rule.category] ?? rule.category}</Badge>
                    <h3 className="mt-2 text-sm font-extrabold text-slate-900 dark:text-white">
                      {rule.name_ar}
                    </h3>
                  </div>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-bold">
                    <input
                      type="checkbox"
                      disabled={!canManageRules}
                      checked={rule.is_enabled}
                      onChange={(e) =>
                        setRules((prev) =>
                          prev.map((r) =>
                            r.id === rule.id ? { ...r, is_enabled: e.target.checked } : r
                          )
                        )
                      }
                    />
                    <span>{rule.is_enabled ? "مفعّلة" : "معطّلة"}</span>
                  </label>
                </div>
                {rule.description_ar ? (
                  <p className="mt-1.5 text-xs text-slate-500">{rule.description_ar}</p>
                ) : null}

                <div className="mt-4 grid grid-cols-2 gap-2.5 text-xs">
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-slate-500">الأهمية</label>
                    <select
                      disabled={!canManageRules}
                      value={rule.severity}
                      onChange={(e) =>
                        setRules((prev) =>
                          prev.map((r) =>
                            r.id === rule.id
                              ? { ...r, severity: e.target.value as TenantAlertRuleRecord["severity"] }
                              : r
                          )
                        )
                      }
                      className="w-full rounded-xl border border-slate-200 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800"
                    >
                      <option value="info">معلومة</option>
                      <option value="warning">تحذير</option>
                      <option value="critical">حرج</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-slate-500">قيمة العتبة / السقف</label>
                    <input
                      type="number"
                      min={0}
                      disabled={!canManageRules}
                      value={rule.threshold_value}
                      onChange={(e) =>
                        setRules((prev) =>
                          prev.map((r) =>
                            r.id === rule.id
                              ? { ...r, threshold_value: Number(e.target.value || 0) }
                              : r
                          )
                        )
                      }
                      className="w-full rounded-xl border border-slate-200 px-2.5 py-1.5 font-mono dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-slate-500">نافذة الأيام (Lead Days)</label>
                    <input
                      type="number"
                      min={0}
                      max={365}
                      disabled={!canManageRules}
                      value={rule.lead_days}
                      onChange={(e) =>
                        setRules((prev) =>
                          prev.map((r) =>
                            r.id === rule.id
                              ? { ...r, lead_days: Number(e.target.value || 0) }
                              : r
                          )
                        )
                      }
                      className="w-full rounded-xl border border-slate-200 px-2.5 py-1.5 font-mono dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-slate-500">منع التكرار (ساعات)</label>
                    <input
                      type="number"
                      min={1}
                      max={720}
                      disabled={!canManageRules}
                      value={rule.cooldown_hours}
                      onChange={(e) =>
                        setRules((prev) =>
                          prev.map((r) =>
                            r.id === rule.id
                              ? { ...r, cooldown_hours: Number(e.target.value || 24) }
                              : r
                          )
                        )
                      }
                      className="w-full rounded-xl border border-slate-200 px-2.5 py-1.5 font-mono dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                </div>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-[11px] dark:border-slate-800">
                <span className="text-slate-400">
                  آخر رصد: {rule.last_triggered_count} حالة
                </span>
                {canManageRules ? (
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => handleSaveRule(rule)}
                    className="rounded-xl bg-brand-700 px-3 py-1.5 font-bold text-white hover:bg-brand-800 disabled:opacity-50"
                  >
                    حفظ القاعدة
                  </button>
                ) : null}
              </div>
            </Card>
          ))}
        </div>
      ) : null}

      {/* TAB 4: User Preferences & Quiet Hours */}
      {tab === "preferences" ? (
        <Card className="p-6">
          <CardHeader
            title="تخصيص تفضيلاتك الشخصية للإشعارات وساعات الهدوء"
            subtitle="تحكم في مستوى التنبيهات، الأقسام المكتومة، وساعات التوقف الليلي وإشعارات المتصفح"
          />

          <form onSubmit={handleSavePreferences} className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="space-y-4 text-xs">
              <div>
                <label className="mb-1.5 block font-bold text-slate-700 dark:text-slate-200">
                  الحد الأدنى للأهمية الظاهرة لك
                </label>
                <select
                  value={prefs.min_severity}
                  onChange={(e) =>
                    setPrefs((p) => ({
                      ...p,
                      min_severity: e.target.value as UserNotificationPreferenceRecord["min_severity"],
                    }))
                  }
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="all">عرض جميع التنبيهات (معلومات + تحذيرات + حرجة)</option>
                  <option value="warning_and_critical">التحذيرات والحرجة فقط</option>
                  <option value="critical_only">التنبيهات الحرجة فقط</option>
                </select>
              </div>

              <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40">
                <label className="flex items-center justify-between font-bold text-slate-800 dark:text-slate-100">
                  <span className="flex items-center gap-2">
                    <BellOff className="h-4 w-4 text-brand-600" />
                    <span>تفعيل ساعات الهدوء (Quiet Hours)</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={prefs.quiet_hours_enabled}
                    onChange={(e) =>
                      setPrefs((p) => ({ ...p, quiet_hours_enabled: e.target.checked }))
                    }
                  />
                </label>
                <div className="mt-3 grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-500">من الساعة</label>
                    <input
                      type="time"
                      value={prefs.quiet_hours_start}
                      onChange={(e) =>
                        setPrefs((p) => ({ ...p, quiet_hours_start: e.target.value }))
                      }
                      className="w-full rounded-xl border border-slate-200 px-2.5 py-1.5 font-mono dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-500">إلى الساعة</label>
                    <input
                      type="time"
                      value={prefs.quiet_hours_end}
                      onChange={(e) =>
                        setPrefs((p) => ({ ...p, quiet_hours_end: e.target.value }))
                      }
                      className="w-full rounded-xl border border-slate-200 px-2.5 py-1.5 font-mono dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand-200/80 bg-brand-50/60 p-4 dark:border-brand-900 dark:bg-brand-950/30">
                <div>
                  <p className="font-bold text-brand-900 dark:text-brand-200">إشعارات سطح المكتب والمتصفح</p>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400">
                    تلقي إشعار فوري من المتصفح عند ظهور تنبيه حرج
                  </p>
                </div>
                <button
                  type="button"
                  onClick={requestDesktopNotifications}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-brand-700 px-3 py-2 font-bold text-white hover:bg-brand-800"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>تفعيل إشعارات المتصفح</span>
                </button>
              </div>
            </div>

            <div className="space-y-4 text-xs">
              <div>
                <p className="mb-2 font-bold text-slate-700 dark:text-slate-200">
                  كتم إشعارات أقسام معيّنة (اختياري)
                </p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {Object.entries(CATEGORY_LABELS).map(([catKey, label]) => {
                    const muted = prefs.muted_categories.includes(catKey);
                    return (
                      <label
                        key={catKey}
                        className={cn(
                          "flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 transition-colors",
                          muted
                            ? "border-rose-200 bg-rose-50/70 text-rose-700 dark:border-rose-900 dark:bg-rose-950/30"
                            : "border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800"
                        )}
                      >
                        <input
                          type="checkbox"
                          checked={muted}
                          onChange={(e) =>
                            setPrefs((p) => ({
                              ...p,
                              muted_categories: e.target.checked
                                ? [...p.muted_categories, catKey]
                                : p.muted_categories.filter((c) => c !== catKey),
                            }))
                          }
                        />
                        <span className="font-semibold">{label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="submit"
                  disabled={isPending}
                  className="rounded-xl bg-gradient-to-l from-brand-700 to-brand-600 px-6 py-2.5 font-bold text-white shadow-sm hover:brightness-110 disabled:opacity-50"
                >
                  حفظ تفضيلات التنبيهات
                </button>
              </div>
            </div>
          </form>
        </Card>
      ) : null}
    </div>
  );
}
