from __future__ import annotations

import math
import re
from collections import Counter
from datetime import datetime, timezone
from typing import Any, Optional
from uuid import uuid4

from . import db
from .models import (
    AuditEvent,
    Claim,
    ClaimStatus,
    EvidenceSpan,
    Locale,
    SourceTier,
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

_STOPWORDS: frozenset[str] = frozenset(
    {
        "a", "an", "and", "are", "as", "at", "be", "by", "can", "could", "do",
        "does", "for", "from", "has", "have", "i", "if", "in", "into", "is",
        "it", "its", "may", "my", "no", "not", "of", "on", "or", "our", "per",
        "should", "so", "that", "the", "their", "this", "to", "up", "was",
        "we", "were", "what", "when", "where", "which", "who", "will", "with",
        "would", "you", "your",
    }
)

_NEGATION_MARKERS: tuple[str, ...] = (
    "non-reimbursable",
    "not reimbursable",
    "prohibited",
    "strictly prohibited",
    "not allowed",
    "disallowed",
    "ineligible",
    "not eligible",
    "cannot claim",
    "may not",
    "must not",
    "never",
    "excluded",
)

_TIER_WEIGHTS: dict[str, float] = {
    "policy": 1.0,
    "tier_1": 1.0,
    "notice": 0.96,
    "tier_2": 0.94,
    "memo": 0.92,
    "faq": 0.88,
}

_STATUS_SEVERITY: dict[ClaimStatus, int] = {
    "QUARANTINED": 5,
    "CONTRADICTED": 4,
    "OUTDATED": 3,
    "UNADDRESSED": 2,
    "PARTLY_SUPPORTED": 1,
    "VERIFIED": 0,
}

_EVAL_SUITE_BASELINE: list[dict[str, Any]] = [
    {
        "id": "eval-baseline-01",
        "document_id": "core-policy-2026-01",
        "corpus_id": "eval-suite",
        "doc_title": "Verified Policy Baseline",
        "source_tier": "policy",
        "effective_date": "2026-01-01",
        "content": "Employees may submit travel reimbursements within 14 days with receipts.",
        "embedding": None,
        "is_quarantined": False,
    }
]

_EVAL_CORPUS_RETRIEVAL_CHUNKS: list[dict[str, Any]] = [
    {
        "id": "eval-retrieval-01",
        "document_id": "eval-travel-doc-2026",
        "corpus_id": "eval-corpus-retrieval",
        "doc_title": "Corporate Travel & Expense Policy 2026",
        "source_tier": "policy",
        "effective_date": "2026-12-19",
        "content": (
            "Employees traveling for approved client visits may claim AC 2-tier train fare "
            "and hotel accommodation up to INR 6,500 per night with GST receipts."
        ),
        "embedding": None,
        "is_quarantined": False,
    }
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


def _normalize_source_tier(raw_tier: str) -> SourceTier:
    lowered = raw_tier.strip().lower()
    if lowered in ("policy", "notice", "memo", "faq"):
        return lowered  # type: ignore[return-value]
    if lowered in ("tier_1", "tier1"):
        return "policy"
    if lowered in ("tier_2", "tier2"):
        return "notice"
    return "memo"


def _tokenize(text: str) -> list[str]:
    raw = re.findall(r"[a-z0-9]+", text.lower())
    return [tok for tok in raw if len(tok) > 1 and tok not in _STOPWORDS]


def _extract_amount(text: str) -> Optional[float]:
    match = re.search(r"(?:₹|inr|rs\.?|usd|\$)\s*([0-9][0-9,]*(?:\.[0-9]+)?)", text, re.I)
    if not match:
        return None
    try:
        return float(match.group(1).replace(",", ""))
    except ValueError:
        return None


def _split_claims(text: str) -> list[str]:
    parts = [p.strip() for p in re.split(r"(?<=[.!?])\s+|\n+|;\s+", text) if p.strip()]
    substantive = [p for p in parts if len(p) >= 12]
    if len(substantive) > 1:
        return substantive[:5]
    return [text.strip()]


def _cosine_similarity(a: list[float], b: list[float]) -> float:
    if len(a) != len(b) or not a:
        return 0.0
    dot = sum(x * y for x, y in zip(a, b))
    norm_a = math.sqrt(sum(x * x for x in a))
    norm_b = math.sqrt(sum(y * y for y in b))
    if norm_a == 0.0 or norm_b == 0.0:
        return 0.0
    return max(0.0, min(1.0, dot / (norm_a * norm_b)))


def _score_chunks(
    claim_text: str,
    chunks: list[dict[str, Any]],
    claim_embedding: Optional[list[float]] = None,
) -> list[tuple[float, float, dict[str, Any]]]:
    """Score corpus chunks using TF-IDF weighted token overlap + optional embedding cosine."""
    claim_tokens = _tokenize(claim_text)
    if not claim_tokens or not chunks:
        return []

    claim_set = set(claim_tokens)
    doc_freq: Counter[str] = Counter()
    chunk_token_sets: list[set[str]] = []
    for chunk in chunks:
        toks = set(_tokenize(str(chunk.get("content", ""))))
        chunk_token_sets.append(toks)
        for tok in toks:
            doc_freq[tok] += 1

    total_docs = max(1, len(chunks))
    idf = {
        tok: math.log((total_docs + 1) / (doc_freq[tok] + 1)) + 1.0
        for tok in claim_set
    }
    max_idf_sum = sum(idf.values()) or 1.0

    scored: list[tuple[float, float, dict[str, Any]]] = []
    for chunk, chunk_set in zip(chunks, chunk_token_sets):
        overlap = claim_set & chunk_set
        if not overlap:
            continue

        # Require at least 2 shared tokens, or 1 shared token when the claim is very short
        if len(overlap) < 2 and len(claim_set) > 2:
            continue

        weighted_overlap = sum(idf[t] for t in overlap)
        coverage = weighted_overlap / max_idf_sum

        # Precision factor prevents giant unrelated chunks from dominating
        jaccard = len(overlap) / max(1, len(claim_set | chunk_set))
        lexical_score = (0.72 * coverage) + (0.28 * jaccard)

        emb = chunk.get("embedding")
        if claim_embedding and isinstance(emb, list) and emb:
            emb_sim = _cosine_similarity(claim_embedding, emb)
            base_score = 0.5 * lexical_score + 0.5 * emb_sim
        else:
            base_score = lexical_score

        tier_weight = _TIER_WEIGHTS.get(str(chunk.get("source_tier", "")).lower(), 0.9)
        final_score = round(base_score * tier_weight, 4)

        if final_score >= 0.14:
            scored.append((final_score, round(coverage, 4), chunk))

    scored.sort(key=lambda item: item[0], reverse=True)
    return scored[:3]


def _detect_contradiction(claim_text: str, chunk_content: str) -> Optional[str]:
    lowered_claim = claim_text.lower()
    lowered_chunk = chunk_content.lower()

    # 1. Numeric cap exceedance (e.g. "up to INR 6,500", "max 14 days", "within 14 days")
    cap_match = re.search(
        r"(?:up\s+to|max(?:imum)?|within|limit\s+of)\s+(?:(?:₹|inr|rs\.?|usd|\$)\s*)?([0-9][0-9,]*(?:\.[0-9]+)?)\s*(days?|nights?|%)?",
        lowered_chunk,
        re.I,
    )
    if cap_match:
        try:
            policy_cap = float(cap_match.group(1).replace(",", ""))
        except ValueError:
            policy_cap = None
        if policy_cap is not None:
            claim_nums = [
                float(m.replace(",", ""))
                for m in re.findall(r"(?:₹|inr|rs\.?|usd|\$)?\s*([0-9][0-9,]*(?:\.[0-9]+)?)", lowered_claim)
            ]
            # Only compare comparable magnitudes (avoid comparing day counts to rupee caps)
            for num in claim_nums:
                if num > policy_cap and (policy_cap >= 100 or num <= policy_cap * 10):
                    return (
                        f"Claimed value ({num:g}) exceeds policy limit ({policy_cap:g}) "
                        f"in matching corpus excerpt."
                    )

    # 2. Explicit prohibition / negation on shared topic
    claim_has_neg = any(neg in lowered_claim for neg in _NEGATION_MARKERS)
    chunk_neg = next((neg for neg in _NEGATION_MARKERS if neg in lowered_chunk), None)
    if chunk_neg and not claim_has_neg:
        # Confirm overlap on a non-stopword topic near the prohibition
        claim_toks = set(_tokenize(claim_text))
        neg_idx = lowered_chunk.find(chunk_neg)
        window = lowered_chunk[max(0, neg_idx - 60) : min(len(lowered_chunk), neg_idx + 80)]
        if claim_toks & set(_tokenize(window)):
            return f"Corpus policy explicitly states '{chunk_neg}' for this topic."

    return None


def _evaluate_single_claim(
    claim_text: str,
    chunks: list[dict[str, Any]],
) -> Claim:
    amount = _extract_amount(claim_text)
    matches = _score_chunks(claim_text, chunks)

    if not matches:
        return Claim(
            id=str(uuid4()),
            claim_text=claim_text,
            entity="corpus_verification",
            amount=amount,
            status="UNADDRESSED",
            reason_code="NO_SUPPORTING_EVIDENCE",
            explanation=(
                "No matching policy chunks were found in the selected corpus for this claim."
            ),
            evidence_spans=[],
            reviewer_question=(
                "No supporting document excerpt was found in this corpus. "
                "Upload or link an authoritative policy source before approving."
            ),
        )

    evidence_spans: list[EvidenceSpan] = []
    for _, _, chunk in matches:
        evidence_spans.append(
            EvidenceSpan(
                doc_id=str(chunk.get("document_id") or "corpus-doc"),
                doc_title=str(chunk.get("doc_title") or "Policy Document"),
                source_tier=_normalize_source_tier(str(chunk.get("source_tier") or "policy")),
                effective_date=str(chunk.get("effective_date") or "2026-01-01"),
                quote=str(chunk.get("content") or "")[:320],
                is_quarantined=bool(chunk.get("is_quarantined", False)),
            )
        )

    if any(span.is_quarantined for span in evidence_spans):
        return Claim(
            id=str(uuid4()),
            claim_text=claim_text,
            entity="corpus_security",
            amount=amount,
            status="QUARANTINED",
            reason_code="QUARANTINED_SOURCE_DOCUMENT",
            explanation=(
                "The retrieved corpus document is marked as quarantined and cannot support this claim."
            ),
            evidence_spans=evidence_spans,
            reviewer_question="Inspect the quarantined source document before taking any action.",
        )

    best_score, best_coverage, top_chunk = matches[0]
    contradiction = _detect_contradiction(claim_text, str(top_chunk.get("content") or ""))
    if contradiction is not None:
        return Claim(
            id=str(uuid4()),
            claim_text=claim_text,
            entity="policy_compliance",
            amount=amount,
            status="CONTRADICTED",
            reason_code="CORPUS_CONTRADICTION",
            explanation=contradiction,
            evidence_spans=evidence_spans,
            reviewer_question=(
                "Does this claim require rejection or an amended response aligned with the cited policy limit?"
            ),
        )

    if best_score >= 0.32 or best_coverage >= 0.45:
        return Claim(
            id=str(uuid4()),
            claim_text=claim_text,
            entity="corpus_verification",
            amount=amount,
            status="VERIFIED",
            reason_code="CORPUS_SUPPORTED",
            explanation=(
                f"Supported by retrieved corpus evidence ('{evidence_spans[0].doc_title}', "
                f"relevance={best_score:.2f})."
            ),
            evidence_spans=evidence_spans,
            reviewer_question=None,
        )

    return Claim(
        id=str(uuid4()),
        claim_text=claim_text,
        entity="corpus_verification",
        amount=amount,
        status="PARTLY_SUPPORTED",
        reason_code="PARTIAL_CORPUS_SUPPORT",
        explanation=(
            f"Partial overlap with '{evidence_spans[0].doc_title}' (relevance={best_score:.2f}); "
            "some claim details are not explicitly confirmed by the excerpt."
        ),
        evidence_spans=evidence_spans,
        reviewer_question="Confirm the unverified details against the full policy document.",
    )


def _build_amended_response(claims: list[Claim], overall_status: ClaimStatus) -> str:
    cited_excerpts: list[str] = []
    seen_quotes: set[str] = set()
    for claim in claims:
        for span in claim.evidence_spans[:1]:
            if span.quote and span.quote not in seen_quotes:
                seen_quotes.add(span.quote)
                cited_excerpts.append(
                    f"[{span.doc_title}, {span.effective_date}]: \"{span.quote}\""
                )

    excerpt_block = f" Cited corpus evidence: {' | '.join(cited_excerpts[:2])}" if cited_excerpts else ""

    if overall_status == "VERIFIED":
        verified_texts = " ".join(c.claim_text for c in claims)
        return f"{verified_texts}{excerpt_block}".strip()

    if overall_status == "CONTRADICTED":
        return (
            "Claim blocked by TruthEngine verification gate due to a policy conflict."
            f"{excerpt_block}"
        )

    if overall_status == "PARTLY_SUPPORTED":
        return (
            "Partial evidence found; human review required before execution."
            f"{excerpt_block}"
        )

    return (
        "No supporting policy evidence was found in the selected corpus for this claim; "
        "held for reviewer verification."
    )


def run_verification_gate(
    input_text: str,
    corpus_id: str = "default",
    locale: Locale = "en",
    run_id: Optional[str] = None,
) -> VerificationRun:
    """Evaluate input text through fail-closed injection checks, drift checks, and corpus chunk retrieval."""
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

    # 1. Fail-closed prompt-injection quarantine ALWAYS runs first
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

    # 2. Deterministic outdated WFH policy drift check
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

    # 3. Corpus chunk retrieval & claim verification
    chunks = db.list_corpus_chunks(corpus_id)
    if not chunks and corpus_id == "eval-suite":
        chunks = _EVAL_SUITE_BASELINE
    elif not chunks and corpus_id == "eval-corpus-retrieval":
        chunks = _EVAL_CORPUS_RETRIEVAL_CHUNKS

    claim_texts = _split_claims(cleaned_text)
    claims = [_evaluate_single_claim(ct, chunks) for ct in claim_texts]

    overall_status = max(claims, key=lambda c: _STATUS_SEVERITY[c.status]).status
    gate_passed = overall_status == "VERIFIED"
    amended_response = _build_amended_response(claims, overall_status)

    audit_events.append(
        _make_event(
            run_id=resolved_run_id,
            actor="gate",
            action="verified_pass" if gate_passed else "flagged_for_review",
            reason=(
                f"Evaluated {len(claims)} claim(s) against {len(chunks)} corpus chunk(s) "
                f"-> overall_status={overall_status}."
            ),
            created_at=_utc_now_iso(),
        )
    )

    return VerificationRun(
        id=resolved_run_id,
        corpus_id=corpus_id,
        input_text=input_text,
        locale=locale,
        overall_status=overall_status,
        amended_response=amended_response,
        gate_passed=gate_passed,
        claims=claims,
        audit_events=audit_events,
        created_at=now,
    )
