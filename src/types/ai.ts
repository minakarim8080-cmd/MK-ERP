export type AiDocumentType =
  | "sales_invoice"
  | "purchase_invoice"
  | "expense_receipt"
  | "bank_statement"
  | "other";

export type AiDocumentReviewStatus = "pending_review" | "approved" | "rejected";

export interface AiInteractionRecord {
  id: string;
  tenant_id: string;
  branch_id: string | null;
  user_id: string;
  intent: string;
  prompt_text: string;
  tools_executed: string[];
  response_markdown: string;
  data_snapshot: Record<string, unknown>;
  provider_used: string;
  prompt_tokens: number;
  completion_tokens: number;
  created_at: string;
}

export interface AiDocumentExtractionRecord {
  id: string;
  tenant_id: string;
  branch_id: string | null;
  document_type: AiDocumentType;
  source_filename: string;
  raw_text: string;
  extracted_data: {
    vendor_or_party?: string;
    document_number?: string;
    document_date?: string;
    subtotal?: number;
    tax_amount?: number;
    total_amount?: number;
    currency_code?: string;
    notes?: string;
  };
  suggested_journal: {
    balanced?: boolean;
    lines?: Array<{
      role: string;
      debit: number;
      credit: number;
      description: string;
    }>;
  };
  confidence_score: number;
  status: AiDocumentReviewStatus;
  review_notes: string | null;
  created_by: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
}

export interface AiRiskSignal {
  id: string;
  severity: "info" | "warning" | "critical";
  titleAr: string;
  detailAr: string;
  metricValue: string;
  href: string;
}

export interface AiQueryResultMetric {
  label: string;
  value: string;
}

export interface AiAssistantTurnResult {
  interactionId: string | null;
  intent: string;
  providerUsed: string;
  toolsExecuted: string[];
  answerMarkdown: string;
  metrics: AiQueryResultMetric[];
  rows?: Array<Record<string, string | number>>;
  blockedReason?: string;
}
