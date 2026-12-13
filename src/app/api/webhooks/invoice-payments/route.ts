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

function containsForbiddenCardField(obj: unknown): boolean {
  if (!obj || typeof obj !== "object") return false;
  if (Array.isArray(obj)) return obj.some((item) => containsForbiddenCardField(item));
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (FORBIDDEN_CARD_KEYS.has(k.toLowerCase())) return true;
    if (v && typeof v === "object" && containsForbiddenCardField(v)) return true;
  }
  return false;
}

function verifyHmacSignature(
  rawBody: string,
  headerValue: string | null,
  secret: string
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

  const publicToken = String(parsed.public_token ?? parsed.token ?? "").trim();
  if (!publicToken) {
    return NextResponse.json(
      { ok: false, error: "Missing public_token in webhook payload." },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();

  const { data: linkRow, error: linkErr } = await admin
    .from("invoice_payment_links")
    .select("id, tenant_id, provider, environment")
    .eq("public_token", publicToken)
    .maybeSingle();

  if (linkErr || !linkRow) {
    return NextResponse.json(
      { ok: false, error: "Payment link not found." },
      { status: 404 }
    );
  }

  const { data: integRow } = await admin
    .from("tenant_integrations")
    .select("id, is_enabled")
    .eq("tenant_id", linkRow.tenant_id)
    .eq("category", "payment_gateway")
    .maybeSingle();

  if (!integRow || !integRow.is_enabled) {
    return NextResponse.json(
      { ok: false, error: "Payment gateway integration is disabled for this tenant." },
      { status: 403 }
    );
  }

  const { data: secretRow } = await admin
    .from("tenant_integration_secrets")
    .select("webhook_secret")
    .eq("integration_id", integRow.id)
    .eq("tenant_id", linkRow.tenant_id)
    .maybeSingle();

  const secret = secretRow?.webhook_secret
    ? String(secretRow.webhook_secret)
    : process.env.BILLING_WEBHOOK_SECRET || "";

  const signature =
    request.headers.get("x-mk-payment-signature") ||
    request.headers.get("x-mk-webhook-signature");

  if (!verifyHmacSignature(rawBody, signature, secret)) {
    return NextResponse.json(
      { ok: false, error: "Invalid HMAC webhook signature." },
      { status: 401 }
    );
  }

  const paymentMethod = String(parsed.payment_method ?? "card").trim() || "card";
  const providerRef =
    typeof parsed.provider_reference === "string"
      ? parsed.provider_reference
      : null;

  const { data, error } = await admin.rpc("settle_invoice_payment_link_service", {
    p_token: publicToken,
    p_payment_method: paymentMethod,
    p_provider_reference: providerRef,
  });

  if (error) {
    return NextResponse.json(
      { ok: false, error: error.message },
      { status: 400 }
    );
  }

  return NextResponse.json({ ok: true, result: data }, { status: 200 });
}
