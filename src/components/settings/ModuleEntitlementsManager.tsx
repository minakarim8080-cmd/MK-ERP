"use client";

import { useState, useTransition } from "react";
import { CheckCircle2, Lock, SlidersHorizontal } from "lucide-react";
import { toggleModuleEntitlementAction } from "@/app/actions/enterprise";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import type { TenantModuleEntitlementRecord } from "@/types";

export interface ModuleCatalogItem {
  key: string;
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  tier: "core" | "standard" | "enterprise_optional";
  locked?: boolean;
}

export const MODULE_CATALOG: ModuleCatalogItem[] = [
  {
    key: "overview",
    titleAr: "لوحة التحكم التنفيذية",
    titleEn: "Executive Overview",
    descriptionAr: "مؤشرات الأداء الفورية ومراقبة الشركات والفروع.",
    tier: "core",
    locked: true,
  },
  {
    key: "accounting",
    titleAr: "المحاسبة المالية والأستاذ العام",
    titleEn: "Core Accounting",
    descriptionAr: "شجرة الحسابات، قيود اليومية، ميزان المراجعة، الفترات المالية، ومراكز التكلفة.",
    tier: "core",
    locked: true,
  },
  {
    key: "treasury",
    titleAr: "الخزائن والبنوك",
    titleEn: "Treasury & Banking",
    descriptionAr: "سندات القبض والصرف والتحويلات وجرد الخزائن والتسوية البنكية.",
    tier: "standard",
  },
  {
    key: "crm",
    titleAr: "إدارة علاقات العملاء (CRM)",
    titleEn: "CRM & Sales Pipeline",
    descriptionAr: "العملاء المحتملون، الفرص البيعية (Kanban)، الأنشطة، والتحويل الآلي لعملاء.",
    tier: "standard",
  },
  {
    key: "sales",
    titleAr: "المبيعات والفواتير",
    titleEn: "Sales & Invoicing",
    descriptionAr: "فواتير البيع النقدي والآجل، المرتجعات، وإشعارات الدائن.",
    tier: "standard",
  },
  {
    key: "purchases",
    titleAr: "المشتريات والموردون",
    titleEn: "Purchases & Procurement",
    descriptionAr: "فواتير الشراء والمرتجعات وتحديث متوسط التكلفة المرجح.",
    tier: "standard",
  },
  {
    key: "inventory",
    titleAr: "المخزون والمستودعات (IAS 2)",
    titleEn: "Inventory & Warehouses",
    descriptionAr: "دليل الأصناف، الجرد المستمر، والتحويلات المخزنية بين الفروع.",
    tier: "standard",
  },
  {
    key: "pos",
    titleAr: "نقاط البيع السريعة (POS)",
    titleEn: "Point of Sale",
    descriptionAr: "نقاط البيع، الورديات، فروق النقدية، والدفع النقدي والبطاقات.",
    tier: "standard",
  },
  {
    key: "expenses",
    titleAr: "سندات المصروفات",
    titleEn: "Expense Management",
    descriptionAr: "دورة اعتماد وترحيل وعكس سندات المصروفات التشغيلية.",
    tier: "standard",
  },
  {
    key: "hr",
    titleAr: "الموارد البشرية والهيكل التنظيمي",
    titleEn: "HR & Employees",
    descriptionAr: "ملفات الموظفين، الأقسام، والسلف والمكافآت والخصومات.",
    tier: "standard",
  },
  {
    key: "reports",
    titleAr: "مركز التقارير المالية (IFRS)",
    titleEn: "IFRS Reporting",
    descriptionAr: "قائمة الدخل، المركز المالي، التدفقات النقدية، ومقارنة الفروع.",
    tier: "standard",
  },
  {
    key: "approvals",
    titleAr: "مركز الاعتمادات الموحد",
    titleEn: "Approvals Inbox",
    descriptionAr: "اعتماد وترحيل المستندات المحاسبية والتجارية من مكان واحد.",
    tier: "standard",
  },
  {
    key: "ai_center",
    titleAr: "مركز الذكاء الاصطناعي (AI Center)",
    titleEn: "AI Intelligence Center",
    descriptionAr: "المساعد التنفيذي المعتمد على SQL، إشارات المخاطر، ومستخلصات الفواتير.",
    tier: "standard",
  },
  {
    key: "payroll",
    titleAr: "مسيرات الرواتب والحضور والإجازات (IAS 19)",
    titleEn: "Payroll, Attendance & Leave",
    descriptionAr: "هيكل الأجور والبدلات، الحضور والإضافي، الإجازات، احتساب المسيرات، الترحيل المحاسبي، والصرف من الخزينة.",
    tier: "standard",
  },
  {
    key: "marketing",
    titleAr: "مركز التسويق وأتمتة الحملات",
    titleEn: "Marketing Campaigns & ROI",
    descriptionAr: "حملات البريد والرسائل النصية وواتساب، استهداف شرائح العملاء والـ Leads، وقياس العائد على الإنفاق.",
    tier: "standard",
  },
  {
    key: "subscriptions",
    titleAr: "الاشتراكات والعقود الدورية",
    titleEn: "Subscriptions & Recurring Contracts",
    descriptionAr: "خطط الاشتراك الشهرية والسنوية، تتبع MRR/ARR، وإصدار فواتير المبيعات الدورية آليًا.",
    tier: "standard",
  },
  {
    key: "documents",
    titleAr: "المستندات والأرشيف الرقمي",
    titleEn: "Documents & Digital Archive",
    descriptionAr: "مجلدات مركزية لتنظيم العقود والملفات الإدارية والمالية والربط المباشر بالتوقيع الإلكتروني.",
    tier: "standard",
  },
  {
    key: "knowledge",
    titleAr: "قاعدة المعرفة والأدلة التشغيلية",
    titleEn: "Knowledge Base & SOPs",
    descriptionAr: "موسوعة الشركة الداخلية للسياسات المالية وإجراءات التشغيل الموحدة SOPs وأدلة الفرق.",
    tier: "standard",
  },
  {
    key: "esign",
    titleAr: "التوقيع الإلكتروني للعقود",
    titleEn: "Electronic Signatures",
    descriptionAr: "إصدار روابط توقيع عامة للعملاء بتوقيع خطي حي وبصمة تحقق رقمية SHA-256.",
    tier: "standard",
  },
  {
    key: "maintenance",
    titleAr: "الصيانة وإدارة المعدات",
    titleEn: "Maintenance & Equipment",
    descriptionAr: "سجل الماكينات والمعدات، جدولة الصيانة الوقائية والطارئة، وحساب ساعات التوقف وتكلفة الغيار.",
    tier: "standard",
  },
  {
    key: "quality",
    titleAr: "إدارة الجودة والفحص (CAPA)",
    titleEn: "Quality Management & CAPA",
    descriptionAr: "نقاط فحص الجودة عند الاستلام والتصنيع والمنتج النهائي وتوثيق الإجراءات التصحيحية.",
    tier: "standard",
  },
  {
    key: "projects",
    titleAr: "إدارة المشاريع وساعات العمل والفوترة",
    titleEn: "Projects & Billable Timesheets",
    descriptionAr: "إدارة المشاريع والمهام، تسجيل ساعات العمل القابلة للفوترة وتحويلها مباشرة إلى فواتير مبيعات.",
    tier: "standard",
  },
  {
    key: "manufacturing",
    titleAr: "التصنيع وقوائم المواد وأوامر الإنتاج (MRP)",
    titleEn: "Manufacturing, BOM & WIP",
    descriptionAr: "مراكز العمل، قوائم المواد ونسب الهالك، صرف الخامات لحساب WIP، واستلام المنتج التام محاسبيًا.",
    tier: "standard",
  },
  {
    key: "assets",
    titleAr: "الأصول الثابتة والإهلاك الآلي (IAS 16)",
    titleEn: "Fixed Assets & Depreciation",
    descriptionAr: "سجل الأصول الثابتة، القسط الثابت والمتناقص، قيد الإهلاك الشهري، والاستبعاد.",
    tier: "standard",
  },
  {
    key: "support",
    titleAr: "خدمة العملاء والتذاكر (SLA)",
    titleEn: "Customer Support Desk & SLA",
    descriptionAr: "تذاكر الدعم الفني المرتبطة بالعملاء والمشاريع مع تتبع مواعيد SLA وحالات الإغلاق.",
    tier: "standard",
  },
  {
    key: "automations",
    titleAr: "الأتمتة والفواتير والقيود المتكررة",
    titleEn: "Recurring & Automations",
    descriptionAr: "جدولة الفواتير الدورية والقيود الشهرية التلقائية مع منع التكرار وسجل التشغيل.",
    tier: "standard",
  },
  {
    key: "analytics",
    titleAr: "استوديو لوحات BI والتقارير المتكاملة",
    titleEn: "BI Dashboards & Multi-Domain Analytics",
    descriptionAr: "بناء لوحات قياس تفاعلية مخصصة، تقارير كبار العملاء والأصناف، والذمم المتأخرة وربحية القطاعات.",
    tier: "standard",
  },
  {
    key: "alerts",
    titleAr: "نظام التنبيهات والتذكيرات الذكية",
    titleEn: "Smart Alerts & Reminders",
    descriptionAr: "قواعد إنذار مبكر مخصصة بنوافذ تهدئة، تذكيرات متكررة للفرق، وتفضيلات إشعارات المستخدمين.",
    tier: "standard",
  },
  {
    key: "field_ops",
    titleAr: "تتبع المناديب والزيارات الميدانية (GPS)",
    titleEn: "Field Reps GPS & Geofence Tracking",
    descriptionAr: "رادار وخريطة حية للمناديب، مسارات GPS، زيارات العملاء بالتحقق الجغرافي، وسياسات التتبع.",
    tier: "standard",
  },
  {
    key: "trade_orders",
    titleAr: "عروض الأسعار وأوامر البيع والشراء والجرد",
    titleEn: "Sales/Purchase Orders, GRN & Stocktaking",
    descriptionAr: "عروض الأسعار، أوامر البيع والتوريد، سندات الاستلام (GRN)، وجلسات الجرد الفعلي.",
    tier: "standard",
  },
];

interface ModuleEntitlementsManagerProps {
  entitlements: TenantModuleEntitlementRecord[];
  canManage: boolean;
}

export function ModuleEntitlementsManager({
  entitlements,
  canManage,
}: ModuleEntitlementsManagerProps) {
  const { pushToast } = useUiPreferences();
  const [isPending, startTransition] = useTransition();
  const [localState, setLocalState] = useState<Record<string, boolean>>(() => {
    const map: Record<string, boolean> = {};
    for (const row of entitlements) {
      map[row.module_key] = row.is_enabled;
    }
    return map;
  });

  const handleToggle = (item: ModuleCatalogItem) => {
    if (!canManage || item.locked) return;
    const nextVal = !(localState[item.key] ?? item.tier !== "enterprise_optional");

    startTransition(async () => {
      const res = await toggleModuleEntitlementAction(item.key, nextVal);
      if (res.status === "success") {
        setLocalState((prev) => ({ ...prev, [item.key]: nextVal }));
        pushToast({
          title: "تم تحديث وحدات الشركة",
          description: res.message,
          variant: "success",
        });
      } else {
        pushToast({
          title: "تعذّر التحديث",
          description: res.message,
          variant: "error",
        });
      }
    });
  };

  return (
    <Card>
      <CardHeader
        title="تخصيص وحدات النظام للشركة (Module Entitlements)"
        subtitle="تفعيل أو إيقاف وحدات MK ERP ديناميكيًا وفق نشاط الشركة — دون أي تعديل في الكود الأساسي."
        action={
          <Badge variant="brand">
            <SlidersHorizontal className="me-1 inline h-3.5 w-3.5" />
            <span>
              {Object.values(localState).filter(Boolean).length} /{" "}
              {MODULE_CATALOG.length} مفعّلة
            </span>
          </Badge>
        }
      />

      <div className="grid grid-cols-1 gap-4 p-5 md:grid-cols-2 xl:grid-cols-3">
        {MODULE_CATALOG.map((item) => {
          const enabled =
            localState[item.key] ?? item.tier !== "enterprise_optional";

          return (
            <div
              key={item.key}
              className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-900/60"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      {item.titleAr}
                    </h3>
                    <p className="font-mono text-[11px] text-slate-400">
                      {item.titleEn}
                    </p>
                  </div>
                  <Badge
                    variant={
                      item.locked
                        ? "slate"
                        : enabled
                          ? "emerald"
                          : "amber"
                    }
                  >
                    {item.locked
                      ? "أساسي دائم"
                      : enabled
                        ? "مفعّل"
                        : "موقوف"}
                  </Badge>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  {item.descriptionAr}
                </p>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-slate-200/70 pt-3 dark:border-slate-800">
                <span className="font-mono text-[11px] text-slate-400">
                  {item.key}
                </span>
                {item.locked ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500">
                    <Lock className="h-3.5 w-3.5" />
                    <span>مطلوب للنظام</span>
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={!canManage || isPending}
                    onClick={() => handleToggle(item)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 ${
                      enabled
                        ? "border border-rose-200 bg-white text-rose-700 hover:bg-rose-50 dark:border-rose-900/60 dark:bg-slate-900 dark:text-rose-300"
                        : "bg-brand-700 text-white hover:bg-brand-800"
                    }`}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>{enabled ? "إيقاف الوحدة" : "تفعيل الوحدة"}</span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}
