export type UiLocale = "ar" | "en";

export const ROUTE_LABELS: Record<string, { ar: string; en: string }> = {
  "/": { ar: "لوحة التحكم", en: "Dashboard" },
  "/accounting": { ar: "المحاسبة المالية", en: "Accounting" },
  "/accounting/accounts": { ar: "شجرة الحسابات", en: "Chart of Accounts" },
  "/accounting/journals": { ar: "قيود اليومية", en: "Journal Entries" },
  "/accounting/journals/new": { ar: "قيد يومية جديد", en: "New Journal Entry" },
  "/accounting/general-ledger": { ar: "الأستاذ العام", en: "General Ledger" },
  "/accounting/trial-balance": { ar: "ميزان المراجعة", en: "Trial Balance" },
  "/accounting/fiscal-years": {
    ar: "السنوات والفترات المالية",
    en: "Fiscal Years & Periods",
  },
  "/accounting/currencies": {
    ar: "العملات وأسعار الصرف",
    en: "Currencies & FX",
  },
  "/accounting/fixed-assets": {
    ar: "الأصول الثابتة والإهلاك",
    en: "Fixed Assets & Depreciation",
  },
  "/accounting/budgets": {
    ar: "الموازنات والانحرافات",
    en: "Budgets & Variance",
  },
  "/cost-centers": { ar: "مراكز التكلفة", en: "Cost Centers" },
  "/treasury": { ar: "الخزائن والبنوك", en: "Treasury & Banking" },
  "/treasury/accounts": {
    ar: "الخزائن والحسابات البنكية",
    en: "Cashboxes & Banks",
  },
  "/treasury/vouchers": { ar: "السندات والتحويلات", en: "Vouchers & Transfers" },
  "/treasury/vouchers/new": { ar: "سند مالي جديد", en: "New Voucher" },
  "/treasury/reconciliation": {
    ar: "جرد الخزينة والتسوية البنكية",
    en: "Cash Counts & Reconciliation",
  },
  "/pos": { ar: "نقاط البيع السريعة (POS)", en: "Point of Sale (POS)" },
  "/expenses": { ar: "المصروفات التشغيلية", en: "Expense Vouchers" },
  "/hr": { ar: "الموارد البشرية والموظفون", en: "HR & Employees" },
  "/hr/attendance": { ar: "الحضور والانصراف والإجازات", en: "Attendance & Leave" },
  "/hr/payroll": { ar: "مسيرات الرواتب والأجور", en: "Payroll Runs" },
  "/sales": { ar: "المبيعات", en: "Sales" },
  "/sales/orders": { ar: "عروض الأسعار وأوامر البيع", en: "Sales Quotes & Orders" },
  "/sales/new": { ar: "فاتورة مبيعات جديدة", en: "New Sales Invoice" },
  "/purchases": { ar: "المشتريات", en: "Purchases" },
  "/purchases/orders": { ar: "أوامر الشراء والاستلام (GRN)", en: "Purchase Orders & GRN" },
  "/purchases/new": { ar: "فاتورة مشتريات جديدة", en: "New Purchase Invoice" },
  "/inventory": { ar: "تقييم المخزون (IAS 2)", en: "Inventory Valuation" },
  "/inventory/items": { ar: "دليل الأصناف والباركود", en: "Items & Barcodes" },
  "/inventory/warehouses": { ar: "المستودعات والجرد", en: "Warehouses & Stocktaking" },
  "/inventory/stocktaking": { ar: "الجرد الفعلي وبضاعة بالطريق", en: "Stocktaking, Lots & In-Transit" },
  "/inventory/transfers": { ar: "التحويلات وسجل الحركات", en: "Transfers & Movements" },
  "/manufacturing": { ar: "التصنيع وقوائم المواد وأوامر الإنتاج", en: "Manufacturing & BOM" },
  "/parties": { ar: "العملاء والموردون", en: "Customers & Suppliers" },
  "/parties/customers": { ar: "العملاء وقوائم الأسعار", en: "Customers & Price Lists" },
  "/parties/suppliers": { ar: "الموردون", en: "Suppliers" },
  "/parties/aging": { ar: "أعمار الذمم المدينة والدائنة", en: "AR / AP Aging" },
  "/approvals": { ar: "الاعتمادات وسير العمل", en: "Approvals & Workflows" },
  "/automations": { ar: "الأتمتة والفواتير والقيود المتكررة", en: "Recurring & Automations" },
  "/projects": { ar: "المشاريع وساعات العمل", en: "Projects & Timesheets" },
  "/support": { ar: "خدمة العملاء والدعم (SLA)", en: "Support & Helpdesk" },
  "/subscriptions": { ar: "الاشتراكات والعقود الدورية", en: "Subscriptions & Recurring" },
  "/documents": { ar: "المستندات والأرشيف الرقمي", en: "Documents & Digital Archive" },
  "/knowledge": { ar: "قاعدة المعرفة والأدلة", en: "Knowledge Base & SOPs" },
  "/esign": { ar: "التوقيع الإلكتروني", en: "Electronic Signatures" },
  "/maintenance": { ar: "الصيانة وإدارة المعدات", en: "Maintenance & Equipment" },
  "/quality": { ar: "إدارة الجودة والفحص", en: "Quality Management" },
  "/marketing": { ar: "التسويق وأتمتة الحملات", en: "Marketing & Campaigns" },
  "/reports": { ar: "التقارير والتحليلات", en: "Reports & Analytics" },
  "/analytics": { ar: "استوديو لوحات BI والتقارير المتكاملة", en: "BI Dashboards & Analytics" },
  "/alerts": { ar: "مركز التنبيهات والتذكيرات الذكية", en: "Smart Alerts & Reminders" },
  "/field-ops": { ar: "تتبع المناديب والزيارات الميدانية (GPS)", en: "Field Reps GPS Tracking" },
  "/settings/field-tracking": {
    ar: "إعدادات تتبع المناديب والنطاق الجغرافي",
    en: "Field Tracking & Geofence Settings",
  },
  "/audit-log": { ar: "سجل التدقيق والرقابة", en: "Audit Log" },
  "/settings": { ar: "الإعدادات", en: "Settings" },
  "/settings/company": { ar: "إعدادات الشركة", en: "Company Settings" },
  "/settings/billing": { ar: "الاشتراك والفوترة", en: "Subscription & Billing" },
  "/settings/tax-eta": {
    ar: "الضرائب والفاتورة الإلكترونية (ETA)",
    en: "Tax & ETA e-Invoicing",
  },
  "/settings/integrations": {
    ar: "بوابات الدفع والربط الخارجي",
    en: "External Integrations & Gateways",
  },
  "/settings/branches": { ar: "إدارة الفروع", en: "Branches" },
  "/settings/users": { ar: "المستخدمون والعضويات", en: "Users & Memberships" },
  "/settings/roles": { ar: "الأدوار والصلاحيات", en: "Roles & Permissions" },
  "/onboarding": { ar: "تأسيس شركة جديدة", en: "Company Onboarding" },
  "/about": { ar: "من نحن — MS.HUB Digital", en: "About MS.HUB Digital" },
  "/crm": { ar: "إدارة علاقات العملاء (CRM)", en: "CRM & Sales Pipeline" },
  "/ai": { ar: "مركز الذكاء الاصطناعي", en: "AI Intelligence Center" },
  "/settings/modules": { ar: "وحدات النظام المفعّلة", en: "Module Entitlements" },
  "/platform": { ar: "إدارة منصة MK ERP", en: "Platform Administration" },
  "/platform/tenants": { ar: "الشركات المشتركة", en: "Platform Tenants" },
  "/platform/plans": { ar: "الباقات والاشتراكات", en: "Subscription Plans" },
  "/platform/contracts": { ar: "العقود الرسمية وهوية المصمم", en: "Official Contracts Studio" },
  "/platform/audit": { ar: "سجل تدقيق المنصة", en: "Platform Audit Log" },
};

export const SHELL_STRINGS = {
  ar: {
    brandSubtitle: "منصة ERP سحابية متعددة الشركات",
    searchPlaceholder: "بحث سريع في MK ERP...",
    searchHint: "Ctrl+K",
    quickCreate: "إنشاء سريع",
    notifications: "الإشعارات والتنبيهات",
    noNotifications: "لا توجد تنبيهات جديدة حاليًا.",
    favorites: "المفضلة المثبتة",
    recent: "آخر الصفحات المفتوحة",
    collapseSidebar: "طي القائمة الجانبية",
    platformAdmin: "إدارة منصة MK ERP",
    activeCompany: "الشركة النشطة",
    allBranches: "جميع فروع الشركة",
    signOut: "تسجيل الخروج",
    signIn: "تسجيل الدخول",
    lightMode: "الوضع الفاتح",
    darkMode: "الوضع الداكن",
    switchLang: "English (LTR)",
    exportCsv: "تصدير Excel/CSV",
    print: "طباعة",
    columns: "الأعمدة",
    selectedCount: "تم تحديد",
    noResults: "لا توجد سجلات مطابقة.",
    pageOf: "صفحة",
    prev: "السابق",
    next: "التالي",
    searchTable: "بحث في الجدول...",
  },
  en: {
    brandSubtitle: "Cloud Multi-Tenant ERP Platform",
    searchPlaceholder: "Quick search MK ERP...",
    searchHint: "Ctrl+K",
    quickCreate: "Quick Create",
    notifications: "Notifications",
    noNotifications: "No new notifications.",
    favorites: "Pinned Favorites",
    recent: "Recently Visited",
    collapseSidebar: "Collapse Sidebar",
    platformAdmin: "MK ERP Platform Admin",
    activeCompany: "Active Company",
    allBranches: "All Company Branches",
    signOut: "Sign Out",
    signIn: "Sign In",
    lightMode: "Light Mode",
    darkMode: "Dark Mode",
    switchLang: "العربية (RTL)",
    exportCsv: "Export Excel/CSV",
    print: "Print",
    columns: "Columns",
    selectedCount: "Selected",
    noResults: "No matching records found.",
    pageOf: "Page",
    prev: "Prev",
    next: "Next",
    searchTable: "Search table...",
  },
} as const;

export function getRouteLabel(pathname: string, locale: UiLocale): string {
  if (ROUTE_LABELS[pathname]) {
    return ROUTE_LABELS[pathname][locale];
  }
  if (pathname.startsWith("/accounting/journals/")) {
    return locale === "ar" ? "تفاصيل قيد اليومية" : "Journal Entry Detail";
  }
  if (pathname.startsWith("/treasury/vouchers/")) {
    return locale === "ar" ? "تفاصيل السند المالي" : "Treasury Voucher Detail";
  }
  if (pathname.startsWith("/sales/")) {
    return locale === "ar" ? "تفاصيل فاتورة المبيعات" : "Sales Invoice Detail";
  }
  if (pathname.startsWith("/purchases/")) {
    return locale === "ar" ? "تفاصيل فاتورة المشتريات" : "Purchase Invoice Detail";
  }
  if (pathname.startsWith("/parties/customers/")) {
    return locale === "ar" ? "كشف حساب العميل" : "Customer Statement";
  }
  if (pathname.startsWith("/parties/suppliers/")) {
    return locale === "ar" ? "كشف حساب المورد" : "Supplier Statement";
  }
  if (pathname.startsWith("/invite/")) {
    return locale === "ar" ? "قبول دعوة الانضمام" : "Accept Invitation";
  }
  if (pathname.startsWith("/sign/")) {
    return locale === "ar" ? "بوابة التوقيع الإلكتروني" : "Public e-Signature Portal";
  }
  if (pathname.startsWith("/platform/tenants/")) {
    return locale === "ar" ? "لوحة التحكم 360° للشركة" : "Tenant 360° Control Cockpit";
  }
  return pathname;
}
