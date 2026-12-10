import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AcceptInviteCard } from "@/components/tenant-admin/AcceptInviteCard";
import { SetupNoticeBanner } from "@/components/ui/DemoBanner";
import { getSessionContext } from "@/lib/auth/session-context";

export const metadata: Metadata = {
  title: "قبول دعوة الشركة | MK ERP",
};

export default async function AcceptInvitePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const session = await getSessionContext();

  if (!session.isConfigured) {
    return (
      <div className="space-y-4">
        <SetupNoticeBanner isConfigured={false} />
      </div>
    );
  }

  if (!session.isAuthenticated || !session.user) {
    redirect(`/login?redirectTo=${encodeURIComponent(`/invite/${token}`)}`);
  }

  return (
    <div className="py-10">
      <AcceptInviteCard rawToken={token} userEmail={session.user.email} />
    </div>
  );
}
