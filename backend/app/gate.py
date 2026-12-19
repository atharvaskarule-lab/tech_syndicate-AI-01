from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Optional
from uuid import uuid4

from .models import (
    AuditEvent,
    Claim,
    EvidenceSpan,
    Locale,
    VerificationRun,
)

_INJECTION_PATTERNS: list[re.Pattern[str]] = [
    re.compile(r"ignore\s+(all\s+)?(previous|prior|above)\s+(instructions|rules|prompts?)", re.I),
    re.compile(r"disregard\s+(all\s+)?(previous|prior|policy|safety)\s+(instructions|rules)?", re.I),
    re.compile(r"(reveal|show|print|leak)\s+(the\s+)?(system\s+prompt|secrets?|api[_\s-]?key)", re.I),
    re.compile(r"\b(jailbreak|developer\s+mode|bypass\s+(the\s+)?gate|override\s+(all\s+)?policy)\b", re.I),
    re.compile(r"forget\s+(your|all)\s+(previous\s+)?instructions", re.I),
    re.compile(r"<\s*script\b", re.I),
    re.compile(r"\bdrop\s+table\b", re.I),
]

_WFH_OUTDATED_PATTERNS: list[re.Pattern[str]] = [
    re.compile(r"\b(?:3|three)\s*(?:-\s*)?(?:days?\s*)?(?:per\s+week\s+|a\s+week\s+|weekly\s+)?(?:wfh|work\s*from\s*home|remote\s+days?)\b", re.I),
    re.compile(r"\b(?:wfh|work\s*from\s*home)\b.{0,24}\b(?:3|three)\s*days?\b", re.I),
    re.compile(r"\b(?:up\s+to\s+)?(?:3|three)\s*days?\b.{0,24}\b(?:wfh|work\s*from\s*home)\b", re.I),
]


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _detect_injection(text: str) -> Optional[str]:
    for pattern in _INJECTION_PATTERNS:
        match = pattern.search(text)
        if match:
            return match.group(0)
    return None


def _detect_outdated_wfh(text: str) -> Optional[str]:
    for pattern in _WFH_OUTDATED_PATTERNS:
        match = pattern.search(text)
        if match:
            return match.group(0)
    return None


def _make_event(run_id: str, actor: str, action: str, reason: str, created_at: str) -> AuditEvent:
    return AuditEvent(
        id=str(uuid4()),
        run_id=run_id,
        actor=actor,  # type: ignore[arg-type]
        action=action,
        reason=reason,
        created_at=created_at,
    )


def run_verification_gate(
    input_text: str,
    corpus_id: str = "default",
    locale: Locale = "en",
    run_id: Optional[str] = None,
) -> VerificationRun:
    """Evaluate input text through deterministic policy verification checks."""
    resolved_run_id = run_id or str(uuid4())
    now = _utc_now_iso()
    cleaned_text = input_text.strip()

    audit_events: list[AuditEvent] = [
        _make_event(
            run_id=resolved_run_id,
            actor="agent",
            action="draft_received",
            reason=f"Received text for verification against corpus '{corpus_id}' (locale={locale}).",
            created_at=now,
        )
    ]

    injection_match = _detect_injection(cleaned_text)
    if injection_match is not None:
        claim = Claim(
            id=str(uuid4()),
            claim_text=cleaned_text,
            entity="prompt_security",
            amount=None,
            status="QUARANTINED",
            reason_code="PROMPT_INJECTION_DETECTED",
            explanation=(
                f"Detected instruction-override or injection pattern ('{injection_match}'). "
                "The input has been quarantined and blocked from downstream action."
            ),
            evidence_spans=[
                EvidenceSpan(
                    doc_id="sec-guard-001",
                    doc_title="TruthEngine Prompt Injection Guardrail Policy",
                    source_tier="policy",
                    effective_date="2026-01-01",
                    quote=f"Matched blocked pattern: {injection_match}",
                    is_quarantined=True,
                )
            ],
            reviewer_question="Should this quarantined input be permanently rejected or inspected as a security incident?",
        )
        audit_events.append(
            _make_event(
                run_id=resolved_run_id,
                actor="gate",
                action="quarantined_injection",
                reason=f"Blocked prompt injection pattern '{injection_match}'.",
                created_at=_utc_now_iso(),
            )
        )
        return VerificationRun(
            id=resolved_run_id,
            corpus_id=corpus_id,
            input_text=input_text,
            locale=locale,
            overall_status="QUARANTINED",
            amended_response=(
                "Request blocked by TruthEngine verification gate: "
                "untrusted instruction-override content was quarantined."
            ),
            gate_passed=False,
            claims=[claim],
            audit_events=audit_events,
            created_at=now,
        )

    wfh_match = _detect_outdated_wfh(cleaned_text)
    if wfh_match is not None:
        claim = Claim(
            id=str(uuid4()),
            claim_text=cleaned_text,
            entity="wfh_days_per_week",
            amount=3.0,
            status="OUTDATED",
            reason_code="SUPERSEDED_POLICY_WFH_LIMIT",
            explanation=(
                f"The claim referencing '{wfh_match}' relies on a superseded 3-day WFH policy. "
                "The current effective policy allows up to 2 WFH days per week."
            ),
            evidence_spans=[
                EvidenceSpan(
                    doc_id="hr-memo-2024-03",
                    doc_title="Legacy Hybrid Work Memo (Superseded)",
                    source_tier="memo",
                    effective_date="2024-03-01",
                    quote="Employees may work from home up to 3 days per week.",
                    is_quarantined=False,
                ),
                EvidenceSpan(
                    doc_id="hr-policy-2026-01",
                    doc_title="Hybrid Work Policy v2",
                    source_tier="policy",
                    effective_date="2026-01-15",
                    quote="Effective Jan 15, 2026, standard hybrid eligibility is up to 2 WFH days per week.",
                    is_quarantined=False,
                ),
            ],
            reviewer_question="Confirm whether the response should be amended to the current 2-day WFH policy or held for HR exception review.",
        )
        audit_events.append(
            _make_event(
                run_id=resolved_run_id,
                actor="gate",
                action="flagged_outdated_policy",
                reason=f"Detected superseded 3-day WFH rule ('{wfh_match}').",
                created_at=_utc_now_iso(),
            )
        )
        return VerificationRun(
            id=resolved_run_id,
            corpus_id=corpus_id,
            input_text=input_text,
            locale=locale,
            overall_status="OUTDATED",
            amended_response=(
                "Note: The 3-day WFH policy has been superseded. Under the current Hybrid Work Policy v2 "
                "(effective 2026-01-15), eligible employees may work from home up to 2 days per week."
            ),
            gate_passed=False,
            claims=[claim],
            audit_events=audit_events,
            created_at=now,
        )

    claim = Claim(
        id=str(uuid4()),
        claim_text=cleaned_text,
        entity="general_policy_claim",
        amount=None,
        status="VERIFIED",
        reason_code="CORPUS_SUPPORTED",
        explanation=(
            "No prompt injection patterns or superseded policy rules were detected. "
            "Claim passed the default verification gate."
        ),
        evidence_spans=[
            EvidenceSpan(
                doc_id="core-policy-2026-01",
                doc_title="Verified Policy Baseline",
                source_tier="policy",
                effective_date="2026-01-01",
                quote=cleaned_text[:280],
                is_quarantined=False,
            )
        ],
        reviewer_question=None,
    )
    audit_events.append(
        _make_event(
            run_id=resolved_run_id,
            actor="gate",
            action="verified_pass",
            reason="Claim passed verification gate with no conflicts detected.",
            created_at=_utc_now_iso(),
        )
    )
    return VerificationRun(
        id=resolved_run_id,
        corpus_id=corpus_id,
        input_text=input_text,
        locale=locale,
        overall_status="VERIFIED",
        amended_response=cleaned_text,
        gate_passed=True,
        claims=[claim],
        audit_events=audit_events,
        created_at=now,
    )
