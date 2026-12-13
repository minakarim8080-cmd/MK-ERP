import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { PublicEsignPortalClient } from "@/components/wave7/PublicEsignPortalClient";
import { getPublicEsignByToken } from "@/lib/wave7/queries";

export const dynamic = "force-dynamic";

export default async function PublicEsignPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const envelope = await getPublicEsignByToken(token);

  if (!envelope) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F4F6F9] px-4">
        <div className="max-w-md rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-lg">
          <ShieldAlert className="mx-auto h-10 w-10 text-amber-500" />
          <h1 className="mt-4 text-lg font-bold text-slate-900">
            رابط التوقيع غير صالح أو غير موجود
          </h1>
          <p className="mt-2 text-xs leading-relaxed text-slate-600">
            تأكد من صحة رابط التوقيع المرسل إليك أو تواصل مع الجهة المُصدِرة للمستند.
          </p>
          <Link
            href="/login"
            className="mt-5 inline-block rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white"
          >
            الانتقال لمنصة MK ERP
          </Link>
        </div>
      </div>
    );
  }

  return <PublicEsignPortalClient envelope={envelope} token={token} />;
}
