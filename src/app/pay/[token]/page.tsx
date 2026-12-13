import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { PublicPaymentCheckoutClient } from "@/components/commercial/PublicPaymentCheckoutClient";
import { getPublicPaymentLinkByToken } from "@/lib/integrations/queries";

export const dynamic = "force-dynamic";

export default async function PublicInvoicePaymentPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const checkout = await getPublicPaymentLinkByToken(token);

  if (!checkout) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="max-w-md rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-lg">
          <ShieldAlert className="mx-auto h-10 w-10 text-amber-500" />
          <h1 className="mt-4 text-lg font-bold text-slate-900">
            رابط الدفع غير صالح أو غير موجود
          </h1>
          <p className="mt-2 text-xs leading-relaxed text-slate-600">
            تأكد من صحة الرابط المرسل لك أو تواصل مع الجهة المُصدِرة للفاتورة.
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

  return <PublicPaymentCheckoutClient checkout={checkout} token={token} />;
}
