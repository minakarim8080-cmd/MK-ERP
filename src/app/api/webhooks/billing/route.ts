import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import {
  createSupabaseAdminClient,
  isSupabaseAdminConfigured,
} from "@/lib/supabase/admin";

export const runtime = "nodejs";

const FORBIDDEN_CARD_KEYS = new Set([
  "pan",
  "card_number",
  "cvv",
  "cvc",
  "full_number",
  "full_card_number",
]);

function verifyHmacSignature(
  rawBody: string,
  headerValue: string | null,
  secret: string | undefined
): boolean {
  if (!secret || !headerValue) return false;
  const normalized = headerValue.trim().replace(/^sha256=/i, "").toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(normalized)) return false;

  const expectedHex = crypto
    .createHmac("sha256", secret)
    .update(rawBody, "utf8")
    .digest("hex");

  const actualBuf = Buffer.from(normalized, "hex");
  const expectedBuf = Buffer.from(expectedHex, "hex");
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

function containsForbiddenCardField(obj: unknown): boolean {
  if (!obj || typeof obj !== "object") return false;
  if (Array.isArray(obj)) {
    return obj.some((item) => containsForbiddenCardField(item));
  }
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (FORBIDDEN_CARD_KEYS.has(k.toLowerCase())) return true;
    if (v && typeof v === "object" && containsForbiddenCardField(v)) return true;
  }
  return false;
}

export async function POST(request: NextRequest) {
  if (!isSupabaseAdminConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Supabase admin credentials are not configured." },
      { status: 503 }
    );
  }

  const rawBody = await request.text();
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON webhook payload." },
      { status: 400 }
    );
  }

  if (containsForbiddenCardField(parsed)) {
    return NextResponse.json(
      { ok: false, error: "Raw card PAN/CVV fields are prohibited." },
      { status: 400 }
    );
  }

  const signatureHeader = request.headers.get("x-mk-webhook-signature");
  const secret = process.env.BILLING_WEBHOOK_SECRET;
  const signatureValid = verifyHmacSignature(rawBody, signatureHeader, secret);

  const provider = String(parsed.provider ?? "sandbox").trim() || "sandbox";
  const eventId = String(parsed.event_id ?? "").trim();
  const eventType = String(parsed.event_type ?? "payment_succeeded").trim();

  if (!eventId || eventId.length < 3) {
    return NextResponse.json(
      { ok: false, error: "Missing event_id in webhook payload." },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.rpc("process_platform_payment_webhook", {
    p_provider: provider,
    p_provider_event_id: eventId,
    p_event_type: eventType,
    p_signature_valid: signatureValid,
    p_checkout_session_id:
      typeof parsed.checkout_session_id === "string"
        ? parsed.checkout_session_id
        : null,
    p_invoice_id: typeof parsed.invoice_id === "string" ? parsed.invoice_id : null,
    p_tenant_id: typeof parsed.tenant_id === "string" ? parsed.tenant_id : null,
    p_provider_ref:
      typeof parsed.provider_reference === "string"
        ? parsed.provider_reference
        : null,
    p_masked_card:
      parsed.masked_card && typeof parsed.masked_card === "object"
        ? parsed.masked_card
        : null,
    p_occurred_at:
      typeof parsed.occurred_at === "string"
        ? parsed.occurred_at
        : new Date().toISOString(),
    p_raw_summary: {
      provider,
      event_type: eventType,
      received_via: "api/webhooks/billing",
    },
  });

  if (error) {
    return NextResponse.json(
      { ok: false, error: error.message },
      { status: 400 }
    );
  }

  if (!signatureValid) {
    return NextResponse.json(
      { ok: false, result: data },
      { status: 401 }
    );
  }

  return NextResponse.json({ ok: true, result: data }, { status: 200 });
}
