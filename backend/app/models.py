from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, Field

Locale = Literal["en", "hi", "mr"]

ClaimStatus = Literal[
    "VERIFIED",
    "PARTLY_SUPPORTED",
    "CONTRADICTED",
    "OUTDATED",
    "UNADDRESSED",
    "QUARANTINED",
]

ReviewerAction = Literal["approve_eligible", "hold", "reject", "override"]

SourceTier = Literal["policy", "notice", "memo", "faq"]

AuditActor = Literal["agent", "gate", "reviewer"]


class EvidenceSpan(BaseModel):
    doc_id: str
    doc_title: str
    source_tier: SourceTier
    effective_date: str
    quote: str
    is_quarantined: bool


class Claim(BaseModel):
    id: str
    claim_text: str
    entity: Optional[str] = None
    amount: Optional[float] = None
    status: ClaimStatus
    reason_code: str
    explanation: str
    evidence_spans: list[EvidenceSpan] = Field(default_factory=list)
    reviewer_question: Optional[str] = None


class AuditEvent(BaseModel):
    id: str
    run_id: str
    actor: AuditActor
    action: str
    reason: str
    created_at: str


class VerificationRun(BaseModel):
    id: str
    corpus_id: str
    input_text: str
    locale: Locale
    overall_status: ClaimStatus
    amended_response: str
    gate_passed: bool
    claims: list[Claim]
    audit_events: list[AuditEvent]
    created_at: str


class EvalCaseResult(BaseModel):
    case_id: str
    expected: ClaimStatus
    actual: ClaimStatus
    passed: bool
    note: str


class EvalResult(BaseModel):
    suite_name: str
    true_allow_rate: float
    false_block_rate: float
    contradiction_catch_rate: float
    injection_block_rate: float
    ran_at: str
    details: list[EvalCaseResult]


class VerifyRequest(BaseModel):
    input_text: str = Field(..., min_length=1)
    corpus_id: str = "default"
    locale: Locale = "en"


class DecisionRequest(BaseModel):
    action: ReviewerAction
    reason: str = ""
    actor: Literal["reviewer"] = "reviewer"


class ChatRequest(BaseModel):
    message: str = Field(..., min_length=1)
    run_id: Optional[str] = None
    corpus_id: str = "default"
    locale: Locale = "en"


class ChatResponse(BaseModel):
    reply: str
    run: VerificationRun
    locale: Locale
    blocked: bool


class IngestUrlRequest(BaseModel):
    url: str = Field(..., min_length=1)
    corpus_id: str = "default"
    title: Optional[str] = None
    source_tier: SourceTier = "policy"
    effective_date: Optional[str] = None
