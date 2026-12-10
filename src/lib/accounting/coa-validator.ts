import { COA_SOURCE_MISSING_SECTIONS } from "@/lib/accounting/coa-source-dataset";
import type {
  AccountRecord,
  AccountTypeCode,
  CoaValidationReport,
  FinancialStatementType,
  NormalBalance,
  RawCoaImportRow,
  ValidatedCoaRow,
} from "@/types";

function normalizeArabicDigits(input: string): string {
  return input.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
}

function inferNormalBalance(
  rawNature: string,
  accountType: AccountTypeCode
): { balance: NormalBalance | null; rawValid: boolean } {
  const clean = rawNature.trim().toLowerCase();
  if (clean === "مدين" || clean === "debit") {
    return { balance: "debit", rawValid: true };
  }
  if (clean === "دائن" || clean === "credit") {
    return { balance: "credit", rawValid: true };
  }
  if (!clean) {
    return { balance: null, rawValid: false };
  }
  return {
    balance: accountType === "asset" || accountType === "expense" ? "debit" : "credit",
    rawValid: false,
  };
}

function inferStatement(
  rawStatement: string,
  accountType: AccountTypeCode
): { statement: FinancialStatementType; rawValid: boolean } {
  const clean = rawStatement.trim().toLowerCase();
  if (clean.includes("المركز") || clean === "balance_sheet" || clean === "bs") {
    return { statement: "balance_sheet", rawValid: true };
  }
  if (clean.includes("الدخل") || clean === "income_statement" || clean === "is" || clean === "pl") {
    return { statement: "income_statement", rawValid: true };
  }
  if (!clean) {
    return {
      statement:
        accountType === "revenue" || accountType === "expense"
          ? "income_statement"
          : "balance_sheet",
      rawValid: false,
    };
  }
  return { statement: "balance_sheet", rawValid: false };
}

function inferAccountType(row: RawCoaImportRow): AccountTypeCode {
  const code = normalizeArabicDigits(row.account_code.trim());
  const ctx = `${row.main_tab} ${row.sub_tab} ${row.account_name_ar}`.trim();

  if (code.startsWith("1")) return "asset";
  if (code.startsWith("2")) {
    if (
      ctx.includes("حقوق الملكية") ||
      ctx.includes("راس المال") ||
      ctx.includes("رأس المال") ||
      ctx.includes("الاحتياط") ||
      ctx.includes("ارباح") ||
      ctx.includes("أرباح") ||
      ctx.includes("الدخل الشامل") ||
      ctx.includes("اسهم خزانة") ||
      (code.startsWith("21") &&
        !ctx.includes("الالتزامات") &&
        !ctx.includes("مخصص") &&
        !ctx.includes("قرض") &&
        !ctx.includes("قروض") &&
        !ctx.includes("ضريبة"))
    ) {
      return "equity";
    }
    return "liability";
  }
  if (code.startsWith("3")) return "expense";
  if (code.startsWith("4")) return "revenue";

  const st = row.raw_statement.trim();
  if (st.includes("الدخل")) {
    return row.raw_nature.trim() === "دائن" ? "revenue" : "expense";
  }
  return row.raw_nature.trim() === "دائن" ? "liability" : "asset";
}

function inferReconcilable(code: string, nameAr: string, isPostable: boolean): boolean {
  if (!isPostable) return false;
  if (
    code.startsWith("121") ||
    code.startsWith("122") ||
    code.startsWith("1241") ||
    code.startsWith("1242") ||
    code.startsWith("1246") ||
    code.startsWith("1247") ||
    code.startsWith("1248") ||
    code.startsWith("2211") ||
    code.startsWith("2221") ||
    code.startsWith("223100") ||
    code.startsWith("223109")
  ) {
    return true;
  }
  return /بنك|صندوق|عميل|عملاء|مورد|ضريبة|عهدة|سلفة/.test(nameAr);
}

function hasPlaceholderPattern(nameAr: string): boolean {
  return (
    /\.{3,}/.test(nameAr) ||
    /\(\s*[سص]\s*\)/.test(nameAr) ||
    /\b(بنك س|بنك ص|00|01|02|123|124|125)\b/.test(nameAr) ||
    /^(العميل حسين|العميل محمد|المورد 1|المورد 2)$/.test(nameAr.trim())
  );
}

export function validateCoaImportRows(
  rawRows: RawCoaImportRow[],
  existingCodes: Set<string> = new Set(),
  missingSections: string[] = COA_SOURCE_MISSING_SECTIONS
): CoaValidationReport {
  const codeCount = new Map<string, number>();
  for (const r of rawRows) {
    const cleanCode = normalizeArabicDigits(r.account_code.trim());
    if (cleanCode) {
      codeCount.set(cleanCode, (codeCount.get(cleanCode) ?? 0) + 1);
    }
  }

  // First pass: map unique non-duplicate codes to their header/posting status for parent check
  const firstByCode = new Map<string, { isPostable: boolean; level: number }>();
  for (const r of rawRows) {
    const cleanCode = normalizeArabicDigits(r.account_code.trim());
    if (!cleanCode || firstByCode.has(cleanCode)) continue;
    const t = r.raw_type.trim();
    const isHeader = t === "رئيسي" || t === "header" || t === "group";
    firstByCode.set(cleanCode, {
      isPostable: !isHeader,
      level: Math.max(1, Math.min(10, Number(normalizeArabicDigits(r.raw_level)) || 1)),
    });
  }

  const seenCodes = new Set<string>();
  const validated: ValidatedCoaRow[] = rawRows.map((row) => {
    const issues: string[] = [];
    let isError = false;
    let isUncertain = false;

    const cleanCode = normalizeArabicDigits(row.account_code.trim());
    const cleanNameAr = row.account_name_ar.trim();
    const cleanNameEn = (row.account_name_en?.trim() || cleanNameAr);
    const parentCode = row.parent_code
      ? normalizeArabicDigits(row.parent_code.trim())
      : null;

    const accountType = inferAccountType(row);
    const { balance, rawValid: natureValid } = inferNormalBalance(
      row.raw_nature,
      accountType
    );
    const { statement, rawValid: statementValid } = inferStatement(
      row.raw_statement,
      accountType
    );

    const rawTypeClean = row.raw_type.trim().toLowerCase();
    const isHeader =
      rawTypeClean === "رئيسي" ||
      rawTypeClean === "header" ||
      rawTypeClean === "group";
    const isSub =
      rawTypeClean === "فرعي" ||
      rawTypeClean === "posting" ||
      rawTypeClean === "sub";
    const typeKnown = isHeader || isSub;

    if (!typeKnown) {
      isUncertain = true;
      isError = true;
      issues.push("نوع الحساب (رئيسي / فرعي) مفقود أو غير واضح في المصدر.");
    }

    if (!cleanCode) {
      isUncertain = true;
      isError = true;
      issues.push("رقم الحساب مفقود في المصدر.");
    }

    if (!cleanNameAr) {
      isError = true;
      issues.push("اسم الحساب العربي مطلوب.");
    }

    if (!natureValid || !balance) {
      isUncertain = true;
      isError = true;
      issues.push("طبيعة الحساب (مدين / دائن) مفقودة أو غير صالحة.");
    }

    if (!statementValid) {
      isUncertain = true;
      issues.push("القائمة المالية مفقودة في المصدر وتم استنتاجها تلقائيًا.");
    }

    const totalForCode = cleanCode ? (codeCount.get(cleanCode) ?? 0) : 0;
    const isDuplicate = totalForCode > 1;
    const isSubsequentDuplicate = cleanCode ? seenCodes.has(cleanCode) : false;
    if (cleanCode) seenCodes.add(cleanCode);

    if (isDuplicate) {
      isError = true;
      issues.push(
        isSubsequentDuplicate
          ? `كود مكرر (${cleanCode}) — يظهر ${totalForCode} مرات في المصدر (تعارض ترقيم).`
          : `كود متصادم (${cleanCode}) — تكرر ${totalForCode} مرات في المصدر ويحتاج مراجعة.`
      );
    }

    const alreadyExists = Boolean(cleanCode && existingCodes.has(cleanCode));
    if (alreadyExists) {
      issues.push("الكود موجود مسبقًا في شجرة الشركة (سيتم تخطيه دون تكرار).");
    }

    const levelNum = Math.max(
      1,
      Math.min(10, Number(normalizeArabicDigits(row.raw_level)) || 1)
    );

    if (levelNum > 1 && !parentCode) {
      isUncertain = true;
      isError = true;
      issues.push(`الحساب في المستوى ${levelNum} ولكن بدون حساب أب محدد.`);
    }

    if (parentCode) {
      if (parentCode === cleanCode) {
        isError = true;
        issues.push("علاقة دائرية: الحساب يشير إلى نفسه كحساب أب.");
      } else {
        const parentInfo = firstByCode.get(parentCode);
        if (!parentInfo && !existingCodes.has(parentCode)) {
          isError = true;
          issues.push(`الحساب الأب (${parentCode}) غير موجود في الدليل.`);
        } else if (parentInfo && parentInfo.isPostable) {
          isError = true;
          issues.push(`الحساب الأب (${parentCode}) معرّف كحساب فرعي ولا يقبل أبناء.`);
        }

        if (cleanCode && !cleanCode.startsWith(parentCode)) {
          isUncertain = true;
          issues.push(
            `عدم تطابق بادئة الكود: (${cleanCode}) لا يبدأ بكود الأب (${parentCode}).`
          );
        }
      }
    }

    // Contra / Unusual nature alerts
    if (
      cleanCode.startsWith("31110") &&
      (cleanNameAr.includes("مردودات") ||
        cleanNameAr.includes("مسموحات") ||
        cleanNameAr.includes("الخصم المكتسب")) &&
      balance === "debit"
    ) {
      isUncertain = true;
      issues.push(
        "ملاحظة محاسبية: حساب مقلّل للمشتريات ورد بطبيعة (مدين) في الصورة المصدر؛ يُنصح بمراجعته (دائن عادةً)."
      );
    }

    if (hasPlaceholderPattern(cleanNameAr)) {
      isUncertain = true;
      issues.push("اسم عينة/عنصر نائب من الدليل المصدر — يُنصح بتسميته أو حذفه قبل الاستخدام الفعلي.");
    }

    const isPostable = isSub || (!typeKnown && levelNum >= 5);
    const hasWarnings = issues.length > 0;
    const severity: ValidatedCoaRow["severity"] = isError
      ? "error"
      : hasWarnings
        ? "warning"
        : "valid";

    return {
      row_id: row.row_id,
      source_page: row.source_page,
      source_row: row.source_row,
      account_code: cleanCode,
      parent_code: parentCode,
      account_name_ar: cleanNameAr,
      account_name_en: cleanNameEn,
      account_type_code: accountType,
      normal_balance: balance ?? (accountType === "revenue" || accountType === "liability" || accountType === "equity" ? "credit" : "debit"),
      financial_statement: statement,
      account_level: levelNum,
      is_postable: isPostable,
      allow_manual_entries: isPostable,
      is_reconcilable: inferReconcilable(cleanCode, cleanNameAr, isPostable),
      main_tab: row.main_tab.trim() || null,
      sub_tab: row.sub_tab.trim() || null,
      source_reference: `IMG-P${row.source_page}-R${row.source_row}`,
      severity,
      is_duplicate: isDuplicate,
      is_uncertain: isUncertain,
      already_exists: alreadyExists,
      excluded: isError,
      issues,
    };
  });

  const duplicateCodes = new Set(
    validated.filter((r) => r.is_duplicate).map((r) => r.account_code)
  );

  return {
    totalExtracted: validated.length,
    validCount: validated.filter((r) => r.severity === "valid").length,
    warningCount: validated.filter((r) => r.severity === "warning").length,
    errorCount: validated.filter((r) => r.severity === "error").length,
    duplicateCodeCount: duplicateCodes.size,
    uncertainCount: validated.filter((r) => r.is_uncertain).length,
    alreadyExistsCount: validated.filter((r) => r.already_exists).length,
    missingSections,
    rows: validated,
  };
}

export function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      cells.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

export function parseCoaCsvText(csvText: string): {
  headers: string[];
  records: Array<Record<string, string>>;
} {
  const clean = csvText.replace(/^\uFEFF/, "");
  const lines = clean
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return { headers: [], records: [] };

  const headers = parseCsvLine(lines[0]);
  const records: Array<Record<string, string>> = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    const rec: Record<string, string> = {};
    headers.forEach((h, idx) => {
      rec[h] = cols[idx] ?? "";
    });
    records.push(rec);
  }
  return { headers, records };
}

export function buildValidationErrorReportCsv(report: CoaValidationReport): string {
  const header = [
    "row_id",
    "source_page",
    "source_row",
    "severity",
    "account_code",
    "parent_code",
    "account_name_ar",
    "account_level",
    "type",
    "normal_balance",
    "financial_statement",
    "issues",
  ];
  const escape = (val: unknown) => {
    const str = String(val ?? "");
    return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
  };
  const flagged = report.rows.filter((r) => r.severity !== "valid");
  const lines = [
    header.join(","),
    ...flagged.map((r) =>
      [
        r.row_id,
        r.source_page,
        r.source_row,
        r.severity,
        r.account_code,
        r.parent_code ?? "",
        r.account_name_ar,
        r.account_level,
        r.is_postable ? "فرعي" : "رئيسي",
        r.normal_balance === "debit" ? "مدين" : "دائن",
        r.financial_statement === "balance_sheet" ? "المركز المالي" : "قائمة الدخل",
        r.issues.join(" | "),
      ]
        .map(escape)
        .join(",")
    ),
  ];
  return `\uFEFF${lines.join("\n")}`;
}

export function suggestNextAccountCode(
  parentAccount: AccountRecord | null,
  accounts: AccountRecord[]
): string {
  if (!parentAccount) {
    const rootNumeric = accounts
      .filter((a) => !a.parent_account_id && /^\d+$/.test(a.account_code))
      .map((a) => Number(a.account_code));
    const next = rootNumeric.length > 0 ? Math.max(...rootNumeric) + 1 : 1;
    return String(next);
  }

  const children = accounts.filter(
    (a) => a.parent_account_id === parentAccount.id
  );
  const pCode = parentAccount.account_code;
  const childLevel = parentAccount.account_level + 1;

  if (children.length === 0) {
    return childLevel >= 5 ? `${pCode}00` : `${pCode}1`;
  }

  const numericSiblings = children
    .map((c) => c.account_code)
    .filter((code) => /^\d+$/.test(code));

  if (numericSiblings.length > 0) {
    const maxLen = Math.max(...numericSiblings.map((c) => c.length));
    const maxVal = Math.max(...numericSiblings.map((c) => Number(c)));
    const nextVal = String(maxVal + 1).padStart(maxLen, "0");
    if (!accounts.some((a) => a.account_code === nextVal)) {
      return nextVal;
    }
  }

  let seq = children.length + 1;
  while (accounts.some((a) => a.account_code === `${pCode}${seq}`)) {
    seq++;
  }
  return `${pCode}${seq}`;
}
