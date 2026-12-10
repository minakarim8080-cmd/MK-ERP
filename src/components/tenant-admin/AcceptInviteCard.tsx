"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { CheckCircle2, KeyRound } from "lucide-react";
import { acceptInvitationAction } from "@/app/actions/users-roles";
import { Card } from "@/components/ui/Card";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";

export function AcceptInviteCard({
  rawToken,
  userEmail,
}: {
  rawToken: string;
  userEmail: string;
}) {
  const router = useRouter();
  const { pushToast } = useUiPreferences();
  const [isPending, startTransition] = useTransition();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleAccept = () => {
    setErrorMsg(null);
    startTransition(async () => {
      const res = await acceptInvitationAction(rawToken);
      if (res.status === "success") {
        pushToast({
          title: "تم قبول الدعوة",
          description: res.message,
          variant: "success",
        });
        router.push("/");
        router.refresh();
      } else {
        setErrorMsg(res.message);
      }
    });
  };

  return (
    <Card className="mx-auto max-w-md p-6 text-center">
      <KeyRound className="mx-auto h-10 w-10 text-brand-600" />
      <h1 className="mt-4 text-xl font-bold text-slate-900 dark:text-slate-100">
        قبول دعوة الانضمام إلى MK ERP
      </h1>
      <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
        سيتم ربط حسابك الحالي (<strong className="font-mono">{userEmail}</strong>)
        بالشركة والدور الوظيفي المحددين في هذه الدعوة بعد التحقق على الخادم.
      </p>

      {errorMsg ? (
        <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-700">
          {errorMsg}
        </div>
      ) : null}

      <button
        type="button"
        disabled={isPending}
        onClick={handleAccept}
        className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
      >
        <CheckCircle2 className="h-4 w-4" />
        <span>{isPending ? "جارٍ التفعيل..." : "تأكيد وقبول الدعوة"}</span>
      </button>
    </Card>
  );
}
