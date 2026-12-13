import type { ErpAppKey } from "@/components/ui/ErpAppIcon";

export interface AppGridItem {
  id: string;
  labelAr: string;
  labelEn: string;
  href: string;
  app: ErpAppKey;
  moduleKey?: string;
  requiredPermission?: string;
}

export interface MegaMenuCategory {
  id: string;
  titleAr: string;
  titleEn: string;
  titleColorClass: string;
  borderClass: string;
  items: Array<{
    labelAr: string;
    labelEn: string;
    href: string;
    app: ErpAppKey;
    moduleKey?: string;
    requiredPermission?: string;
  }>;
}

export const ERP_APP_GRID_ITEMS: AppGridItem[] = [
  {
    id: "accounting",
    labelAr: "المحاسبة",
    labelEn: "Accounting",
    href: "/accounting",
    app: "accounting",
    moduleKey: "accounting",
    requiredPermission: "accounting.journals.read",
  },
  {
    id: "knowledge",
    labelAr: "المعرفة",
    labelEn: "Knowledge",
    href: "/knowledge",
    app: "knowledge",
    moduleKey: "knowledge",
    requiredPermission: "knowledge.read",
  },
  {
    id: "esign",
    labelAr: "التوقيع الإلكتروني",
    labelEn: "e-Sign",
    href: "/esign",
    app: "esign",
    moduleKey: "esign",
    requiredPermission: "esign.read",
  },
  {
    id: "crm",
    labelAr: "إدارة علاقات العملاء",
    labelEn: "CRM",
    href: "/crm",
    app: "crm",
    moduleKey: "crm",
    requiredPermission: "crm.read",
  },
  {
    id: "maintenance",
    labelAr: "الصيانة",
    labelEn: "Maintenance",
    href: "/maintenance",
    app: "maintenance",
    moduleKey: "maintenance",
    requiredPermission: "maintenance.read",
  },
  {
    id: "subscriptions",
    labelAr: "الاشتراكات",
    labelEn: "Subscriptions",
    href: "/subscriptions",
    app: "subscriptions",
    moduleKey: "subscriptions",
    requiredPermission: "subscriptions.read",
  },
  {
    id: "ai",
    labelAr: "الذكاء الاصطناعي",
    labelEn: "AI Center",
    href: "/ai",
    app: "ai",
    moduleKey: "ai_center",
    requiredPermission: "ai.access",
  },
  {
    id: "pos",
    labelAr: "نقطة البيع",
    labelEn: "Point of Sale",
    href: "/pos",
    app: "pos",
    moduleKey: "pos",
    requiredPermission: "pos.access",
  },
  {
    id: "documents",
    labelAr: "المستندات",
    labelEn: "Documents",
    href: "/documents",
    app: "documents",
    moduleKey: "documents",
    requiredPermission: "documents.read",
  },
  {
    id: "projects",
    labelAr: "المشاريع",
    labelEn: "Projects",
    href: "/projects",
    app: "projects",
    moduleKey: "projects",
    requiredPermission: "projects.read",
  },
  {
    id: "invoicing",
    labelAr: "الفوترة والمبيعات",
    labelEn: "Sales & Invoicing",
    href: "/sales",
    app: "invoicing",
    moduleKey: "sales",
    requiredPermission: "sales.read",
  },
  {
    id: "automations",
    labelAr: "الأتمتة والتكرار",
    labelEn: "Automations",
    href: "/automations",
    app: "automations",
    moduleKey: "automations",
    requiredPermission: "automations.read",
  },
  {
    id: "support",
    labelAr: "مكتب المساعدة",
    labelEn: "Helpdesk",
    href: "/support",
    app: "support",
    moduleKey: "support",
    requiredPermission: "support.read",
  },
  {
    id: "marketing",
    labelAr: "التسويق والحملات",
    labelEn: "Marketing",
    href: "/marketing",
    app: "marketing",
    moduleKey: "marketing",
    requiredPermission: "marketing.read",
  },
  {
    id: "purchases",
    labelAr: "المشتريات",
    labelEn: "Purchases",
    href: "/purchases",
    app: "purchases",
    moduleKey: "purchases",
    requiredPermission: "purchases.read",
  },
  {
    id: "inventory",
    labelAr: "المستودعات",
    labelEn: "Inventory",
    href: "/inventory",
    app: "inventory",
    moduleKey: "inventory",
    requiredPermission: "inventory.read",
  },
  {
    id: "manufacturing",
    labelAr: "التصنيع",
    labelEn: "Manufacturing",
    href: "/manufacturing",
    app: "manufacturing",
    moduleKey: "manufacturing",
    requiredPermission: "manufacturing.read",
  },
  {
    id: "quality",
    labelAr: "الجودة",
    labelEn: "Quality",
    href: "/quality",
    app: "quality",
    moduleKey: "quality",
    requiredPermission: "quality.read",
  },
  {
    id: "treasury",
    labelAr: "الخزائن والبنوك",
    labelEn: "Treasury",
    href: "/treasury",
    app: "treasury",
    moduleKey: "treasury",
    requiredPermission: "treasury.read",
  },
  {
    id: "expenses",
    labelAr: "النفقات",
    labelEn: "Expenses",
    href: "/expenses",
    app: "expenses",
    moduleKey: "expenses",
    requiredPermission: "expenses.read",
  },
  {
    id: "assets",
    labelAr: "الأصول والموازنات",
    labelEn: "Fixed Assets",
    href: "/accounting/fixed-assets",
    app: "assets",
    moduleKey: "assets",
    requiredPermission: "accounting.assets.read",
  },
  {
    id: "hr",
    labelAr: "الموظفون",
    labelEn: "Employees",
    href: "/hr",
    app: "hr",
    moduleKey: "hr",
    requiredPermission: "hr.read",
  },
  {
    id: "payroll",
    labelAr: "كشف الرواتب",
    labelEn: "Payroll",
    href: "/hr/payroll",
    app: "payroll",
    moduleKey: "payroll",
    requiredPermission: "hr.payroll.read",
  },
  {
    id: "reports",
    labelAr: "التقارير المالية",
    labelEn: "Reports",
    href: "/reports",
    app: "reports",
    moduleKey: "reports",
    requiredPermission: "accounting.reports.read",
  },
  {
    id: "timesheets",
    labelAr: "الحضور والإجازات",
    labelEn: "Attendance",
    href: "/hr/attendance",
    app: "timesheets",
    moduleKey: "hr",
    requiredPermission: "hr.attendance.read",
  },
  {
    id: "settings",
    labelAr: "الربط والإعدادات",
    labelEn: "Integrations",
    href: "/settings/integrations",
    app: "settings",
    requiredPermission: "integrations.read",
  },
];

export const ERP_MEGA_MENU_CATEGORIES: MegaMenuCategory[] = [
  {
    id: "finance",
    titleAr: "المالية",
    titleEn: "Finance",
    titleColorClass: "text-[#00A09D] dark:text-teal-400",
    borderClass: "border-teal-200/80 dark:border-teal-900/60",
    items: [
      { labelAr: "المحاسبة", labelEn: "Accounting", href: "/accounting", app: "accounting", requiredPermission: "accounting.journals.read" },
      { labelAr: "فوترة المبيعات", labelEn: "Invoicing", href: "/sales", app: "invoicing", moduleKey: "sales", requiredPermission: "sales.read" },
      { labelAr: "النفقات", labelEn: "Expenses", href: "/expenses", app: "expenses", moduleKey: "expenses", requiredPermission: "expenses.read" },
      { labelAr: "توقيع إلكتروني", labelEn: "e-Sign", href: "/esign", app: "esign", moduleKey: "esign", requiredPermission: "esign.read" },
      { labelAr: "الخزائن والبنوك", labelEn: "Treasury", href: "/treasury", app: "treasury", moduleKey: "treasury", requiredPermission: "treasury.read" },
      { labelAr: "الأصول والموازنات", labelEn: "Assets & Budgets", href: "/accounting/fixed-assets", app: "assets", moduleKey: "assets", requiredPermission: "accounting.assets.read" },
    ],
  },
  {
    id: "sales",
    titleAr: "المبيعات",
    titleEn: "Sales",
    titleColorClass: "text-rose-500 dark:text-rose-400",
    borderClass: "border-rose-200/80 dark:border-rose-900/60",
    items: [
      { labelAr: "إدارة علاقات العملاء", labelEn: "CRM", href: "/crm", app: "crm", moduleKey: "crm", requiredPermission: "crm.read" },
      { labelAr: "المبيعات وعروض الأسعار", labelEn: "Sales Orders", href: "/sales/orders", app: "invoicing", moduleKey: "sales", requiredPermission: "sales.read" },
      { labelAr: "الاشتراكات", labelEn: "Subscriptions", href: "/subscriptions", app: "subscriptions", moduleKey: "subscriptions", requiredPermission: "subscriptions.read" },
      { labelAr: "نقطة البيع السريعة (POS)", labelEn: "Point of Sale", href: "/pos", app: "pos", moduleKey: "pos", requiredPermission: "pos.access" },
      { labelAr: "العملاء وقوائم الأسعار", labelEn: "Customers", href: "/parties/customers", app: "crm", requiredPermission: "customers.read" },
      { labelAr: "أعمار الذمم", labelEn: "AR / AP Aging", href: "/parties/aging", app: "reports", requiredPermission: "customers.read" },
    ],
  },
  {
    id: "supply-chain",
    titleAr: "سلسلة التوريد",
    titleEn: "Supply Chain",
    titleColorClass: "text-violet-600 dark:text-violet-400",
    borderClass: "border-violet-200/80 dark:border-violet-900/60",
    items: [
      { labelAr: "المستودعات والمخزون", labelEn: "Inventory", href: "/inventory", app: "inventory", moduleKey: "inventory", requiredPermission: "inventory.read" },
      { labelAr: "التصنيع وقوائم المواد", labelEn: "Manufacturing", href: "/manufacturing", app: "manufacturing", moduleKey: "manufacturing", requiredPermission: "manufacturing.read" },
      { labelAr: "الصيانة والمعدات", labelEn: "Maintenance", href: "/maintenance", app: "maintenance", moduleKey: "maintenance", requiredPermission: "maintenance.read" },
      { labelAr: "إدارة الجودة", labelEn: "Quality Control", href: "/quality", app: "quality", moduleKey: "quality", requiredPermission: "quality.read" },
      { labelAr: "المشتريات والاستلام", labelEn: "Purchases", href: "/purchases", app: "purchases", moduleKey: "purchases", requiredPermission: "purchases.read" },
      { labelAr: "التحويلات والجرد الفعلي", labelEn: "Stock Transfers", href: "/inventory/transfers", app: "inventory", moduleKey: "inventory", requiredPermission: "inventory.read" },
    ],
  },
  {
    id: "hr",
    titleAr: "الموارد البشرية",
    titleEn: "Human Resources",
    titleColorClass: "text-slate-600 dark:text-slate-300",
    borderClass: "border-slate-200 dark:border-slate-700",
    items: [
      { labelAr: "موظفون", labelEn: "Employees", href: "/hr", app: "hr", moduleKey: "hr", requiredPermission: "hr.read" },
      { labelAr: "كشف الرواتب", labelEn: "Payroll", href: "/hr/payroll", app: "payroll", moduleKey: "payroll", requiredPermission: "hr.payroll.read" },
      { labelAr: "الحضور والإجازات", labelEn: "Attendance & Leave", href: "/hr/attendance", app: "timesheets", moduleKey: "hr", requiredPermission: "hr.attendance.read" },
      { labelAr: "سلف وعهد الموظفين", labelEn: "Claims & Advances", href: "/expenses", app: "expenses", moduleKey: "expenses", requiredPermission: "expenses.read" },
    ],
  },
  {
    id: "marketing",
    titleAr: "التسويق",
    titleEn: "Marketing",
    titleColorClass: "text-orange-500 dark:text-orange-400",
    borderClass: "border-orange-200/80 dark:border-orange-900/60",
    items: [
      { labelAr: "مركز الحملات التسويقية", labelEn: "Campaigns Hub", href: "/marketing", app: "marketing", moduleKey: "marketing", requiredPermission: "marketing.read" },
      { labelAr: "التسويق عبر البريد وSMS", labelEn: "Email & SMS Marketing", href: "/marketing?tab=email_sms", app: "marketing", moduleKey: "marketing", requiredPermission: "marketing.read" },
      { labelAr: "حملات WhatsApp", labelEn: "WhatsApp Campaigns", href: "/marketing?tab=whatsapp", app: "marketing", moduleKey: "marketing", requiredPermission: "marketing.read" },
      { labelAr: "عائد الاستثمار والجمهور (ROI)", labelEn: "ROI & Segments", href: "/marketing?tab=roi", app: "reports", moduleKey: "marketing", requiredPermission: "marketing.read" },
    ],
  },
  {
    id: "services",
    titleAr: "الخدمات",
    titleEn: "Services",
    titleColorClass: "text-amber-600 dark:text-amber-400",
    borderClass: "border-amber-200/80 dark:border-amber-900/60",
    items: [
      { labelAr: "المشاريع", labelEn: "Projects", href: "/projects", app: "projects", moduleKey: "projects", requiredPermission: "projects.read" },
      { labelAr: "الجداول الزمنية والفوترة", labelEn: "Timesheets", href: "/projects", app: "timesheets", moduleKey: "projects", requiredPermission: "projects.read" },
      { labelAr: "مكتب المساعدة (SLA)", labelEn: "Helpdesk", href: "/support", app: "support", moduleKey: "support", requiredPermission: "support.read" },
      { labelAr: "الاعتمادات الموحدة", labelEn: "Approvals", href: "/approvals", app: "projects", moduleKey: "approvals" },
    ],
  },
  {
    id: "productivity",
    titleAr: "الإنتاجية",
    titleEn: "Productivity",
    titleColorClass: "text-[#714B67] dark:text-fuchsia-400",
    borderClass: "border-fuchsia-200/80 dark:border-fuchsia-900/60",
    items: [
      { labelAr: "الذكاء الاصطناعي (AI)", labelEn: "AI Assistant", href: "/ai", app: "ai", moduleKey: "ai_center", requiredPermission: "ai.access" },
      { labelAr: "المستندات والأرشيف", labelEn: "Documents", href: "/documents", app: "documents", moduleKey: "documents", requiredPermission: "documents.read" },
      { labelAr: "المعرفة والأدلة", labelEn: "Knowledge Base", href: "/knowledge", app: "knowledge", moduleKey: "knowledge", requiredPermission: "knowledge.read" },
      { labelAr: "الأتمتة والفواتير المتكررة", labelEn: "Automations", href: "/automations", app: "automations", moduleKey: "automations", requiredPermission: "automations.read" },
      { labelAr: "مركز التقارير (IFRS)", labelEn: "IFRS Analytics", href: "/reports", app: "reports", moduleKey: "reports", requiredPermission: "accounting.reports.read" },
    ],
  },
  {
    id: "platform",
    titleAr: "المنصة والربط",
    titleEn: "Integrations & Setup",
    titleColorClass: "text-sky-600 dark:text-sky-400",
    borderClass: "border-sky-200/80 dark:border-sky-900/60",
    items: [
      { labelAr: "بوابات الدفع والربط الخارجي", labelEn: "External Integrations", href: "/settings/integrations", app: "settings", requiredPermission: "integrations.read" },
      { labelAr: "الفاتورة الإلكترونية (ETA)", labelEn: "Tax & ETA", href: "/settings/tax-eta", app: "settings", requiredPermission: "accounting.reports.read" },
      { labelAr: "وحدات النظام المفعّلة", labelEn: "Modules", href: "/settings/modules", app: "settings", requiredPermission: "modules.manage" },
      { labelAr: "إعدادات الشركة والفروع", labelEn: "Company & Branches", href: "/settings/company", app: "settings", requiredPermission: "tenant.read" },
      { labelAr: "سجل التدقيق والرقابة", labelEn: "Audit Trail", href: "/audit-log", app: "reports", requiredPermission: "audit_logs.read" },
    ],
  },
];
