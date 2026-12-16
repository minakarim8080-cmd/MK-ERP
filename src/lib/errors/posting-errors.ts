export interface PostingBlocker {
  code: string;
  field?: string;
  lineNo?: number;
  titleAr: string;
  messageAr: string;
  actionHref?: string;
  actionLabel?: string;
}

export interface MappedPostingError {
  code: string;
  titleAr: string;
  messageAr: string;
  field?: string;
  actionHref?: string;
  actionLabel?: string;
}

/**
 * Translates raw PostgreSQL / Supabase RPC exceptions into clear, actionable Arabic
 * ERP messages so internal English SQL errors never leak to end users.
 */
export function mapPostingError(
  rawError: unknown,
  fallbackMessage = "تعذّر إتمام الترحيل المحاسبي. يرجى مراجعة البيانات والمحاولة مرة أخرى."
): MappedPostingError {
  const errObj =
    rawError && typeof rawError === "object"
      ? (rawError as { message?: string; code?: string; details?: string; hint?: string })
      : null;

  const rawText = [
    typeof rawError === "string" ? rawError : "",
    errObj?.message ?? "",
    errObj?.details ?? "",
    errObj?.hint ?? "",
  ]
    .filter(Boolean)
    .join(" ")
    .trim();

  const lower = rawText.toLowerCase();

  if (lower.includes("not in an open fiscal period") || lower.includes("closed fiscal period") || lower.includes("within an open fiscal period")) {
    return {
      code: "CLOSED_FISCAL_PERIOD",
      titleAr: "الفترة المالية مغلقة أو غير معرفة",
      messageAr: "تاريخ المستند لا يقع داخل فترة مالية مفتوحة. افتح الفترة أو أنشئ السنة المالية أولاً.",
      field: "invoice_date",
      actionHref: "/accounting/fiscal-years",
      actionLabel: "إدارة السنوات والفترات المالية",
    };
  }

  if (
    lower.includes("insufficient stock") ||
    lower.includes("available") && lower.includes("requested") ||
    lower.includes("negative stock") ||
    lower.includes("on hand") ||
    lower.includes("الرصيد المتاح") ||
    lower.includes("لا يكفي")
  ) {
    return {
      code: "INSUFFICIENT_STOCK",
      titleAr: "الرصيد المخزني غير كافٍ",
      messageAr: "الكمية المتوفرة في المستودع أقل من الكمية المطلوبة. أضف رصيدًا افتتاحيًا أو تسوية مخزنية قبل الترحيل.",
      field: "lines",
      actionHref: "/inventory/warehouses",
      actionLabel: "إدخال رصيد / تسوية مخزنية",
    };
  }

  if (lower.includes("warehouse is required") || lower.includes("target warehouse is required")) {
    return {
      code: "WAREHOUSE_REQUIRED",
      titleAr: "المستودع مطلوب",
      messageAr: "تحتوي الفاتورة على أصناف مخزنية، لذا يجب تحديد المستودع قبل الترحيل.",
      field: "warehouse_id",
      actionHref: "/inventory/warehouses",
      actionLabel: "إدارة المستودعات",
    };
  }

  if (lower.includes("group account") || lower.includes("non-postable") || lower.includes("is_postable = true") || lower.includes("allow_manual_entries")) {
    return {
      code: "NON_POSTABLE_ACCOUNT",
      titleAr: "حساب رئيسي غير قابل للترحيل",
      messageAr: "لا يمكن الترحيل على حساب تجميعي رئيسي أو موقوف. اختر حسابًا فرعيًا نشطًا من شجرة الحسابات.",
      actionHref: "/accounting/accounts",
      actionLabel: "شجرة الحسابات",
    };
  }

  if (lower.includes("not balanced") || lower.includes("debit") && lower.includes("credit")) {
    return {
      code: "UNBALANCED_ENTRY",
      titleAr: "القيد المحاسبي غير متوازن",
      messageAr: "مجموع المدين لا يساوي مجموع الدائن. تأكد من صحة الأسطر وحسابات الربط قبل الترحيل.",
    };
  }

  if (lower.includes("credit limit exceeded")) {
    return {
      code: "CREDIT_LIMIT_EXCEEDED",
      titleAr: "تجاوز الحد الائتماني للعميل",
      messageAr: "رصيد العميل مع قيمة هذه الفاتورة يتجاوز الحد الائتماني المسموح به.",
      actionHref: "/parties/customers",
      actionLabel: "مراجعة ملف العميل",
    };
  }

  if (lower.includes("already posted") || lower.includes("duplicate posting")) {
    return {
      code: "ALREADY_POSTED",
      titleAr: "المستند مرحّل مسبقًا",
      messageAr: "تم ترحيل هذا المستند بالفعل ولا يمكن إعادة ترحيله. استخدم العكس المحاسبي للتعديل.",
    };
  }

  if (lower.includes("immutable")) {
    return {
      code: "IMMUTABLE_DOCUMENT",
      titleAr: "مستند مرحّل محمي ضد التعديل",
      messageAr: "المستندات المرحّلة محمية محاسبيًا؛ لإلغائها أو تعديلها استخدم خيار العكس / الإشعار الدائن.",
    };
  }

  if (lower.includes("unauthorized") || lower.includes("permission is required") || errObj?.code === "42501") {
    return {
      code: "PERMISSION_DENIED",
      titleAr: "صلاحية غير كافية",
      messageAr: "ليست لديك الصلاحية الكافية لتنفيذ هذا الترحيل. تواصل مع مدير الشركة.",
    };
  }

  if (lower.includes("read-only") || lower.includes("subscription")) {
    return {
      code: "READ_ONLY_SUBSCRIPTION",
      titleAr: "الاشتراك في وضع القراءة فقط",
      messageAr: "حالة الاشتراك الحالية لا تسمح بالترحيل. يرجى مراجعة باقة الاشتراك.",
      actionHref: "/settings/billing",
      actionLabel: "الاشتراك والفوترة",
    };
  }

  if (lower.includes("tax_gl_account_id") || lower.includes("vat gl account")) {
    return {
      code: "TAX_GL_REQUIRED",
      titleAr: "حساب ضريبة القيمة المضافة مطلوب",
      messageAr: "توجد ضريبة على الأسطر لذا يجب اختيار حساب ضريبة القيمة المضافة للربط المحاسبي.",
    };
  }

  if (lower.includes("at least one positive line")) {
    return {
      code: "EMPTY_LINES",
      titleAr: "أسطر المستند غير مكتملة",
      messageAr: "يجب أن يحتوي المستند على سطر واحد صالح بقيمة موجبة على الأقل.",
    };
  }

  // If the message is already primarily Arabic, preserve it cleanly
  if (/[\u0600-\u06FF]/.test(rawText) && !rawText.includes("PL/pgSQL")) {
    return {
      code: errObj?.code ?? "POSTING_ERROR",
      titleAr: "تعذّر إتمام العملية",
      messageAr: rawText,
    };
  }

  return {
    code: errObj?.code ?? "POSTING_ERROR",
    titleAr: "تعذّر إتمام الترحيل",
    messageAr: fallbackMessage,
  };
}
