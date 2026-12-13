"use server";

import { revalidatePath } from "next/cache";
import {
  getSessionContext,
  hasTenantPermission,
} from "@/lib/auth/session-context";
import {
  createSupabaseAdminClient,
  isSupabaseAdminConfigured,
} from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  DocumentAttachmentRecord,
  IntegrationCategory,
  IntegrationEnvironment,
  InvoicePaymentLinkRecord,
  TenantIntegrationRecord,
} from "@/types";

export interface IntegrationActionResult<T = undefined> {
  status: "success" | "error";
  message: string;
  data?: T;
}

async function readIntegrationVaultSecret(
  integrationId: string,
  tenantId: string
): Promise<{ apiKey: string | null; webhookSecret: string | null }> {
  if (!isSupabaseAdminConfigured()) {
    return { apiKey: null, webhookSecret: null };
  }
  const admin = createSupabaseAdminClient();
  const { data } = await admin
    .from("tenant_integration_secrets")
    .select("api_key, webhook_secret")
    .eq("integration_id", integrationId)
    .eq("tenant_id", tenantId)
    .maybeSingle();

  return {
    apiKey: data?.api_key ? String(data.api_key) : null,
    webhookSecret: data?.webhook_secret ? String(data.webhook_secret) : null,
  };
}

export async function saveTenantIntegrationAction(input: {
  category: IntegrationCategory;
  provider: string;
  isEnabled: boolean;
  environment: IntegrationEnvironment;
  publicConfig: Record<string, unknown>;
  apiKey?: string | null;
  webhookSecret?: string | null;
  clearSecrets?: boolean;
}): Promise<IntegrationActionResult<TenantIntegrationRecord>> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!ctx.isTenantWritable) {
    return { status: "error", message: "اشتراك الشركة غير قابل للكتابة حاليًا." };
  }
  if (!hasTenantPermission(ctx, "integrations.manage")) {
    return {
      status: "error",
      message: "ليست لديك صلاحية إدارة إعدادات بوابات الربط الخارجي.",
    };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("upsert_tenant_integration", {
    p_tenant_id: ctx.activeTenant.id,
    p_category: input.category,
    p_provider: input.provider,
    p_is_enabled: input.isEnabled,
    p_environment: input.environment,
    p_public_config: input.publicConfig ?? {},
    p_api_key: input.apiKey?.trim() || null,
    p_webhook_secret: input.webhookSecret?.trim() || null,
    p_clear_secrets: Boolean(input.clearSecrets),
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath("/settings/integrations");
  revalidatePath("/sales");
  revalidatePath("/purchases");

  return {
    status: "success",
    message: input.isEnabled
      ? "تم حفظ وتفعيل بوابة الربط بنجاح."
      : "تم حفظ الإعدادات مع إبقاء البوابة في وضع الإيقاف (اختياري).",
    data: data as TenantIntegrationRecord,
  };
}

export async function testTenantIntegrationAction(
  category: IntegrationCategory
): Promise<IntegrationActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!hasTenantPermission(ctx, "integrations.manage")) {
    return { status: "error", message: "صلاحية integrations.manage مطلوبة لاختبار الاتصال." };
  }

  const supabase = await createSupabaseServerClient();
  const { data: integ, error } = await supabase
    .from("tenant_integrations")
    .select("*")
    .eq("tenant_id", ctx.activeTenant.id)
    .eq("category", category)
    .maybeSingle();

  if (error || !integ) {
    return {
      status: "error",
      message: "يرجى حفظ إعدادات البوابة أولاً قبل اختبار الاتصال.",
    };
  }

  const record = integ as TenantIntegrationRecord;
  let testStatus: "ok" | "failed" = "ok";
  let summaryMsg = "تم اجتياز فحص الاتصال في بيئة التجربة (Sandbox) بنجاح.";

  if (record.environment === "live") {
    const secrets = await readIntegrationVaultSecret(record.id, ctx.activeTenant.id);
    if (category === "cloud_storage" && record.provider === "supabase_storage") {
      if (!isSupabaseAdminConfigured()) {
        testStatus = "failed";
        summaryMsg = "متغير SUPABASE_SERVICE_ROLE_KEY غير متوفر على الخادم.";
      } else {
        const admin = createSupabaseAdminClient();
        const { error: listErr } = await admin.storage.listBuckets();
        if (listErr) {
          testStatus = "failed";
          summaryMsg = `تعذر الوصول إلى Supabase Storage: ${listErr.message}`;
        } else {
          summaryMsg = "تم التحقق من الاتصال الفعلي بـ Supabase Storage بنجاح.";
        }
      }
    } else if (!secrets.apiKey) {
      testStatus = "failed";
      summaryMsg = "وضع الإنتاج (Live) يتطلب إدخال مفتاح API Secret داخل الخزنة الآمنة.";
    } else if (category === "email_service" && record.provider === "resend") {
      try {
        const res = await fetch("https://api.resend.com/domains", {
          headers: { Authorization: `Bearer ${secrets.apiKey}` },
          cache: "no-store",
        });
        if (!res.ok) {
          testStatus = "failed";
          summaryMsg = `رفض مزود Resend مفتاح API برمز HTTP ${res.status}.`;
        } else {
          summaryMsg = "تم التحقق من مفتاح Resend Live API بنجاح.";
        }
      } catch (err) {
        testStatus = "failed";
        summaryMsg = err instanceof Error ? err.message : "فشل الاتصال بخادم Resend.";
      }
    } else if (category === "whatsapp_business" && record.provider === "meta_cloud") {
      const phoneNumberId = String(record.public_config?.phone_number_id ?? "").trim();
      if (!phoneNumberId) {
        testStatus = "failed";
        summaryMsg = "يرجى إدخال Phone Number ID الخاص بواتساب للأعمال.";
      } else {
        try {
          const res = await fetch(
            `https://graph.facebook.com/v20.0/${encodeURIComponent(phoneNumberId)}?fields=display_phone_number`,
            {
              headers: { Authorization: `Bearer ${secrets.apiKey}` },
              cache: "no-store",
            }
          );
          if (!res.ok) {
            testStatus = "failed";
            summaryMsg = `فشل التحقق من Meta WhatsApp Cloud API (HTTP ${res.status}).`;
          } else {
            summaryMsg = "تم التحقق من حساب Meta WhatsApp Cloud API بنجاح.";
          }
        } catch (err) {
          testStatus = "failed";
          summaryMsg = err instanceof Error ? err.message : "تعذر الاتصال بـ Meta Graph API.";
        }
      }
    } else {
      summaryMsg = "تم التحقق من جاهزية المفاتيح المشفرة لوضع Live بنجاح.";
    }
  }

  await supabase.rpc("record_integration_dispatch_event", {
    p_tenant_id: ctx.activeTenant.id,
    p_category: category,
    p_provider: record.provider,
    p_environment: record.environment,
    p_recipient: "connection-test",
    p_subject: `فحص اتصال ${category}`,
    p_entity_type: "tenant_integration",
    p_entity_id: record.id,
    p_status: testStatus === "ok" ? (record.environment === "live" ? "delivered" : "simulated") : "failed",
    p_response_summary: { message: summaryMsg },
    p_is_connection_test: true,
  });

  revalidatePath("/settings/integrations");
  return {
    status: testStatus === "ok" ? "success" : "error",
    message: summaryMsg,
  };
}

export async function createInvoicePaymentLinkAction(input: {
  salesInvoiceId: string;
  treasuryAccountId?: string | null;
  expiresInDays?: number;
}): Promise<IntegrationActionResult<InvoicePaymentLinkRecord>> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!ctx.isTenantWritable) {
    return { status: "error", message: "اشتراك الشركة غير قابل للكتابة." };
  }
  if (
    !hasTenantPermission(ctx, "integrations.dispatch") &&
    !hasTenantPermission(ctx, "sales.create")
  ) {
    return { status: "error", message: "ليست لديك صلاحية إنشاء روابط الدفع." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("create_invoice_payment_link", {
    p_tenant_id: ctx.activeTenant.id,
    p_sales_invoice_id: input.salesInvoiceId,
    p_treasury_account_id: input.treasuryAccountId || null,
    p_expires_in_days: input.expiresInDays ?? 7,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath(`/sales/${input.salesInvoiceId}`);
  revalidatePath("/settings/integrations");

  return {
    status: "success",
    message: "تم توليد رابط الدفع الإلكتروني الآمن للفاتورة بنجاح.",
    data: data as InvoicePaymentLinkRecord,
  };
}

export async function sendInvoiceNotificationAction(input: {
  salesInvoiceId: string;
  invoiceNumber: string;
  grandTotalFormatted: string;
  channel: "email" | "whatsapp";
  recipient: string;
  paymentLinkUrl?: string | null;
  customMessage?: string | null;
}): Promise<IntegrationActionResult<{ whatsappDirectUrl?: string }>> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (
    !hasTenantPermission(ctx, "integrations.dispatch") &&
    !hasTenantPermission(ctx, "sales.read")
  ) {
    return { status: "error", message: "ليست لديك صلاحية إرسال إشعارات الفواتير." };
  }

  const recipient = input.recipient.trim();
  if (!recipient) {
    return {
      status: "error",
      message:
        input.channel === "email"
          ? "يرجى إدخال البريد الإلكتروني للعميل."
          : "يرجى إدخال رقم هاتف واتساب بصيغة دولية (مثال: 2010XXXXXXXX).",
    };
  }

  const category: IntegrationCategory =
    input.channel === "email" ? "email_service" : "whatsapp_business";

  const supabase = await createSupabaseServerClient();
  const { data: integ } = await supabase
    .from("tenant_integrations")
    .select("*")
    .eq("tenant_id", ctx.activeTenant.id)
    .eq("category", category)
    .maybeSingle();

  const record = integ as TenantIntegrationRecord | null;
  if (!record || !record.is_enabled) {
    return {
      status: "error",
      message: `خيار الإرسال عبر ${
        input.channel === "email" ? "البريد الإلكتروني" : "واتساب"
      } غير مفعّل حاليًا — يمكنك تفعيله من إعدادات الربط الخارجي (/settings/integrations).`,
    };
  }

  const paySnippet = input.paymentLinkUrl
    ? `\nرابط الدفع الإلكتروني المباشر:\n${input.paymentLinkUrl}`
    : "";
  const messageText =
    input.customMessage?.trim() ||
    `مرحبًا، مرفق تفاصيل الفاتورة رقم ${input.invoiceNumber} من شركة ${ctx.activeTenant.name} بمبلغ ${input.grandTotalFormatted}.${paySnippet}`;

  let dispatchStatus: "sent" | "simulated" | "failed" = "simulated";
  let resultMsg = `تم تسجيل الإرسال في وضع التجربة (Sandbox — ${record.provider}).`;
  let whatsappDirectUrl: string | undefined;

  if (input.channel === "whatsapp") {
    const cleanPhone = recipient.replace(/[^\d]/g, "");
    whatsappDirectUrl = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(messageText)}`;
  }

  if (record.environment === "live") {
    const secrets = await readIntegrationVaultSecret(record.id, ctx.activeTenant.id);
    if (input.channel === "email" && record.provider === "resend" && secrets.apiKey) {
      try {
        const fromEmail =
          String(record.public_config?.from_email ?? "").trim() ||
          "MK ERP <onboarding@resend.dev>";
        const res = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${secrets.apiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            from: fromEmail,
            to: [recipient],
            subject: `فاتورة رقم ${input.invoiceNumber} — ${ctx.activeTenant.name}`,
            text: messageText,
          }),
        });
        if (res.ok) {
          dispatchStatus = "sent";
          resultMsg = `تم إرسال البريد الإلكتروني فعليًا عبر Resend إلى ${recipient}.`;
        } else {
          const errBody = await res.text();
          dispatchStatus = "failed";
          resultMsg = `فشل إرسال Resend (${res.status}): ${errBody.slice(0, 140)}`;
        }
      } catch (err) {
        dispatchStatus = "failed";
        resultMsg = err instanceof Error ? err.message : "خطأ أثناء الاتصال بـ Resend.";
      }
    } else if (
      input.channel === "whatsapp" &&
      record.provider === "meta_cloud" &&
      secrets.apiKey
    ) {
      const phoneNumberId = String(record.public_config?.phone_number_id ?? "").trim();
      const cleanPhone = recipient.replace(/[^\d]/g, "");
      if (!phoneNumberId || !cleanPhone) {
        dispatchStatus = "failed";
        resultMsg = "يرجى التأكد من Phone Number ID ورقم العميل الدولي.";
      } else {
        try {
          const res = await fetch(
            `https://graph.facebook.com/v20.0/${encodeURIComponent(phoneNumberId)}/messages`,
            {
              method: "POST",
              headers: {
                Authorization: `Bearer ${secrets.apiKey}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                messaging_product: "whatsapp",
                to: cleanPhone,
                type: "text",
                text: { body: messageText },
              }),
            }
          );
          if (res.ok) {
            dispatchStatus = "sent";
            resultMsg = `تم إرسال رسالة واتساب فعليًا عبر Meta Cloud API إلى ${recipient}.`;
          } else {
            const errBody = await res.text();
            dispatchStatus = "failed";
            resultMsg = `فشل Meta WhatsApp API (${res.status}): ${errBody.slice(0, 140)}`;
          }
        } catch (err) {
          dispatchStatus = "failed";
          resultMsg = err instanceof Error ? err.message : "خطأ أثناء الاتصال بـ WhatsApp API.";
        }
      }
    } else if (input.channel === "whatsapp" && record.provider === "whatsapp_direct") {
      dispatchStatus = "sent";
      resultMsg = "تم تجهيز رسالة واتساب المباشرة — سيتم فتح محادثة العميل فورًا.";
    } else {
      dispatchStatus = "failed";
      resultMsg = "وضع Live يتطلب استكمال بيانات الربط والمفاتيح في الخزنة الآمنة.";
    }
  } else if (input.channel === "whatsapp") {
    resultMsg =
      "تم تسجيل الإرسال التجريبي، ويمكنك أيضًا فتح رابط واتساب المباشر للإرسال الفوري.";
  }

  await supabase.rpc("record_integration_dispatch_event", {
    p_tenant_id: ctx.activeTenant.id,
    p_category: category,
    p_provider: record.provider,
    p_environment: record.environment,
    p_recipient: recipient,
    p_subject: `فاتورة ${input.invoiceNumber}`,
    p_entity_type: "sales_invoice",
    p_entity_id: input.salesInvoiceId,
    p_status: dispatchStatus,
    p_response_summary: { message: resultMsg },
    p_is_connection_test: false,
  });

  revalidatePath(`/sales/${input.salesInvoiceId}`);
  revalidatePath("/settings/integrations");

  return {
    status: dispatchStatus === "failed" ? "error" : "success",
    message: resultMsg,
    data: { whatsappDirectUrl },
  };
}

export async function uploadOrLinkAttachmentAction(
  formData: FormData
): Promise<IntegrationActionResult<DocumentAttachmentRecord>> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }
  if (!ctx.isTenantWritable) {
    return { status: "error", message: "اشتراك الشركة غير قابل للكتابة." };
  }

  const entityType = String(formData.get("entity_type") ?? "").trim();
  const entityId = String(formData.get("entity_id") ?? "").trim();
  const externalUrl = String(formData.get("external_url") ?? "").trim();
  const notes = String(formData.get("notes") ?? "").trim();
  const file = formData.get("file");

  if (!entityType || !entityId) {
    return { status: "error", message: "بيانات المستند غير مكتملة." };
  }

  const supabase = await createSupabaseServerClient();
  let fileName = String(formData.get("file_name") ?? "").trim();
  let mimeType = "application/pdf";
  let fileSize = 0;
  let storageProvider = "external_url";
  let storagePath: string | null = null;
  let finalUrl: string | null = externalUrl || null;

  if (file instanceof File && file.size > 0) {
    if (file.size > 10 * 1024 * 1024) {
      return { status: "error", message: "الحد الأقصى لحجم المرفق 10 ميجابايت." };
    }
    if (!isSupabaseAdminConfigured()) {
      return {
        status: "error",
        message:
          "رفع الملفات المباشر يتطلب SUPABASE_SERVICE_ROLE_KEY، ويمكنك استخدام خيار ربط رابط مستند سحابي.",
      };
    }

    const { data: storageInteg } = await supabase
      .from("tenant_integrations")
      .select("is_enabled, public_config")
      .eq("tenant_id", ctx.activeTenant.id)
      .eq("category", "cloud_storage")
      .maybeSingle();

    if (storageInteg && !storageInteg.is_enabled) {
      return {
        status: "error",
        message: "خيار التخزين السحابي موقوف حاليًا — يمكنك تفعيله من /settings/integrations.",
      };
    }

    const bucketName =
      String((storageInteg?.public_config as Record<string, unknown> | undefined)?.bucket_name ?? "").trim() ||
      "mk-erp-documents";
    const safeName = file.name.replace(/[^\w.\-]+/g, "_");
    const objectPath = `${ctx.activeTenant.id}/${entityType}/${entityId}/${Date.now()}-${safeName}`;

    const admin = createSupabaseAdminClient();
    const { data: buckets } = await admin.storage.listBuckets();
    if (!buckets?.some((b) => b.name === bucketName)) {
      await admin.storage.createBucket(bucketName, { public: false });
    }

    const arrayBuffer = await file.arrayBuffer();
    const { error: upErr } = await admin.storage
      .from(bucketName)
      .upload(objectPath, arrayBuffer, {
        contentType: file.type || "application/octet-stream",
        upsert: false,
      });

    if (upErr) {
      return { status: "error", message: `تعذر رفع الملف سحابيًا: ${upErr.message}` };
    }

    fileName = fileName || file.name;
    mimeType = file.type || "application/octet-stream";
    fileSize = file.size;
    storageProvider = "supabase_storage";
    storagePath = objectPath;
    finalUrl = null;
  } else {
    if (!finalUrl) {
      return {
        status: "error",
        message: "يرجى اختيار ملف للرفع أو إدخال رابط المستند الخارجي.",
      };
    }
    fileName = fileName || finalUrl.split("/").pop() || "مرفق مستند";
  }

  const { data, error } = await supabase.rpc("add_document_attachment", {
    p_tenant_id: ctx.activeTenant.id,
    p_entity_type: entityType,
    p_entity_id: entityId,
    p_file_name: fileName,
    p_mime_type: mimeType,
    p_file_size_bytes: fileSize,
    p_storage_provider: storageProvider,
    p_storage_path: storagePath,
    p_external_url: finalUrl,
    p_notes: notes || null,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath(
    entityType === "sales_invoice" ? `/sales/${entityId}` : `/purchases/${entityId}`
  );
  return {
    status: "success",
    message: "تم إرفاق المستند بنجاح.",
    data: data as DocumentAttachmentRecord,
  };
}

export async function deleteAttachmentAction(
  attachmentId: string,
  revalidateTarget: string
): Promise<IntegrationActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAuthenticated || !ctx.activeTenant) {
    return { status: "error", message: "يرجى تسجيل الدخول أولاً." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("delete_document_attachment", {
    p_tenant_id: ctx.activeTenant.id,
    p_attachment_id: attachmentId,
  });

  if (error || !data) {
    return { status: "error", message: error?.message ?? "تعذر حذف المرفق." };
  }

  revalidatePath(revalidateTarget);
  return { status: "success", message: "تم حذف المرفق." };
}

export async function completeSandboxPaymentLinkAction(
  token: string,
  paymentMethod: string
): Promise<IntegrationActionResult> {
  if (!isSupabaseAdminConfigured()) {
    return {
      status: "error",
      message: "مفتاح الخادم غير مهيأ لإتمام الدفع التجريبي.",
    };
  }

  const admin = createSupabaseAdminClient();
  const { data: lookup, error: lookupErr } = await admin.rpc(
    "get_public_invoice_payment_link",
    { p_token: token.trim() }
  );

  if (lookupErr || !Array.isArray(lookup) || lookup.length === 0) {
    return { status: "error", message: "رابط الدفع غير موجود أو منتهي الصلاحية." };
  }

  const row = lookup[0] as { environment?: string; status?: string };
  if (row.environment !== "sandbox") {
    return {
      status: "error",
      message:
        "هذا الرابط في وضع الإنتاج (Live) ويتم تأكيد سداده حصريًا عبر Webhook الموقع رقميًا من بوابة الدفع.",
    };
  }
  if (row.status !== "active") {
    return { status: "error", message: "رابط الدفع لم يعد متاحًا للسداد." };
  }

  const { error } = await admin.rpc("settle_invoice_payment_link_service", {
    p_token: token.trim(),
    p_payment_method: paymentMethod || "card",
    p_provider_reference: `SBX-${Date.now()}`,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  revalidatePath(`/pay/${token}`);
  revalidatePath("/sales");
  revalidatePath("/treasury");
  return {
    status: "success",
    message: "تم سداد الفاتورة وترحيل سند القبض والقيد المحاسبي بنجاح!",
  };
}
