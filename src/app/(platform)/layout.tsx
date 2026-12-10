import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { ShieldAlert } from "lucide-react";
import { PlatformShell } from "@/components/platform-admin/PlatformShell";
import { Card } from "@/components/ui/Card";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import { getSessionContext } from "@/lib/auth/session-context";

export const dynamic = "force-dynamic";

export default async function PlatformAdminLayout({
  children,
}: {
  children: ReactNode;
}) {
  const session = await getSessionContext();

  if (!session.isConfigured) {
    return (
      <div className="mx-auto max-w-3xl space-y-6 p-6 sm:p-10">
        <h1 className="text-2xl font-bold text-slate-900">
          MK ERP — إدارة المنصة (Platform Administration)
        </h1>
        <SetupNoticeBanner isConfigured={false} />
        <Link
          href="/"
          className="inline-block text-sm font-semibold text-brand-700 underline"
        >
          العودة إلى الصفحة الرئيسية
        </Link>
      </div>
    );
  }

  if (!session.isAuthenticated || !session.user) {
    redirect("/login?redirectTo=/platform");
  }

  if (!session.isPlatformAdmin || !session.platformAdminRole) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <Card className="max-w-md p-8 text-center">
          <ShieldAlert className="mx-auto h-10 w-10 text-rose-600" />
          <h1 className="mt-4 text-xl font-bold text-slate-900">
            غير مصرح بالوصول (403)
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            لوحة إدارة منصة <strong>MK ERP</strong> منفصلة تمامًا عن إدارة
            الشركات، ومقصورة فقط على الحسابات المعتمدة داخل جدول{" "}
            <code className="font-mono text-xs">platform_admins</code>.
          </p>
          <div className="mt-6">
            <Link
              href="/"
              className="inline-flex items-center rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-brand-800"
            >
              العودة إلى مساحة شركتك
            </Link>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <PlatformShell
      adminName={session.user.full_name}
      adminRole={session.platformAdminRole}
    >
      {children}
    </PlatformShell>
  );
}
