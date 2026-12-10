export type NavIconName =
  | "LayoutDashboard"
  | "Calculator"
  | "BookOpen"
  | "ShoppingCart"
  | "ShoppingBag"
  | "Truck"
  | "Warehouse"
  | "Boxes"
  | "Users"
  | "Wallet"
  | "Landmark"
  | "PieChart"
  | "ShieldCheck"
  | "ChartNoAxesCombined"
  | "BarChart3"
  | "FileSearch"
  | "Building2"
  | "GitBranch"
  | "UserRound"
  | "UserCog"
  | "KeyRound"
  | "Settings"
  | "Crown"
  | "CreditCard"
  | "Activity"
  | "FolderTree"
  | "FileSpreadsheet"
  | "Scale"
  | "CalendarRange"
  | "ReceiptText"
  | "ScaleIcon"
  | "MonitorSmartphone"
  | "Receipt"
  | "Briefcase";

export interface NavItem {
  id: string;
  label: string;
  labelEn?: string;
  href: string;
  icon: NavIconName;
  badge?: string;
  requiredPermission?: string;
}

export interface NavSection {
  id: string;
  title: string;
  titleEn?: string;
  defaultOpen?: boolean;
  items: NavItem[];
}

export interface ModulePlaceholderMeta {
  slug: string;
  title: string;
  subtitle: string;
  description: string;
  phaseLabel: string;
  plannedCapabilities: string[];
  multiTenantNote: string;
}
