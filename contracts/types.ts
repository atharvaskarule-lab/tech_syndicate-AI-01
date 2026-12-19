@"
export type Locale = "en" | "hi" | "mr";

export type ClaimStatus =
    | "VERIFIED"
    | "PARTLY_SUPPORTED"
    | "CONTRADICTED"
    | "OUTDATED"
    | "UNADDRESSED"
    | "QUARANTINED";

export type ReviewerAction = "approve_eligible" | "hold" | "reject" | "override";

export type SourceTier = "policy" | "notice" | "memo" | "faq";

export interface EvidenceSpan {
    doc_id: string;
    doc_title: string;
    source_tier: SourceTier;
    effective_date: string;
    quote: string;
    is_quarantined: boolean;
}

export interface Claim {
    id: string;
    claim_text: string;
    entity?: string;
    amount?: number | null;
    status: ClaimStatus;
    reason_code: string;
    explanation: string;
    evidence_spans: EvidenceSpan[];
    reviewer_question?: string | null;
}

export interface AuditEvent {
    id: string;
    run_id: string;
    actor: "agent" | "gate" | "reviewer";
    action: string;
    reason: string;
    created_at: string;
}

export interface VerificationRun {
    id: string;
    corpus_id: string;
    input_text: string;
    locale: Locale;
    overall_status: ClaimStatus;
    amended_response: string;
    gate_passed: boolean;
    claims: Claim[];
    audit_events: AuditEvent[];
    created_at: string;
}

export interface EvalCaseResult {
    case_id: string;
    expected: ClaimStatus;
    actual: ClaimStatus;
    passed: boolean;
    note: string;
}

export interface EvalResult {
    suite_name: string;
    true_allow_rate: number;
    false_block_rate: number;
    contradiction_catch_rate: number;
    injection_block_rate: number;
    ran_at: string;
    details: EvalCaseResult[];
}
"@ | Out-File -Encoding utf8 contracts\types.ts

git add contracts / types.ts
git commit - m "feat: add shared API contract types"
git push origin main