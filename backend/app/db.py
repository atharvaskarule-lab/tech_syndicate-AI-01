from __future__ import annotations

import logging
import os
from datetime import datetime, timezone
from pathlib import Path
from threading import Lock
from typing import Any, Literal, Optional
from uuid import uuid4

import httpx
from dotenv import load_dotenv

from .models import AuditEvent, Claim, EvalResult, ReviewerAction, VerificationRun

logger = logging.getLogger(__name__)

_ENV_PATH = Path(__file__).resolve().parent.parent / ".env"
load_dotenv(dotenv_path=_ENV_PATH, override=False)

_PLACEHOLDER_MARKERS = (
    "your-project",
    "your_project",
    "your-supabase",
    "your_supabase",
    "placeholder",
    "changeme",
    "example.supabase",
)

_lock = Lock()
_in_memory_runs: dict[str, VerificationRun] = {}
_in_memory_evals: list[EvalResult] = []
_in_memory_docs: list[dict[str, Any]] = []


def _is_placeholder(value: str) -> bool:
    lowered = value.strip().lower()
    if not lowered:
        return True
    if lowered.startswith("<") and lowered.endswith(">"):
        return True
    return any(marker in lowered for marker in _PLACEHOLDER_MARKERS)


def _init_supabase_client() -> tuple[Any | None, Literal["supabase", "in_memory"]]:
    url = os.getenv("SUPABASE_URL", "").strip()
    service_role_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()

    if _is_placeholder(url) or _is_placeholder(service_role_key):
        return None, "in_memory"

    if not (url.startswith("http://") or url.startswith("https://")):
        logger.warning("Invalid SUPABASE_URL scheme; falling back to in-memory storage.")
        return None, "in_memory"

    try:
        from supabase import create_client  # type: ignore[import-untyped]

        client = create_client(url, service_role_key)
        return client, "supabase"
    except Exception as exc:
        logger.warning("Supabase client init failed (%s); falling back to in-memory storage.", exc)
        return None, "in_memory"


_supabase_client, _storage_mode = _init_supabase_client()


def get_storage_mode() -> Literal["supabase", "in_memory"]:
    return _storage_mode


def _handle_supabase_error(exc: Exception, operation: str) -> None:
    """Fall back to in-memory only if Supabase is unreachable; re-raise real API/schema errors."""
    global _storage_mode, _supabase_client
    is_unreachable = isinstance(exc, (httpx.ConnectError, httpx.TimeoutException, httpx.NetworkError, OSError))
    if is_unreachable:
        logger.warning("Supabase unreachable during %s (%s); using in-memory fallback.", operation, exc)
        _supabase_client = None
        _storage_mode = "in_memory"
        return
    logger.error("Supabase %s failed: %s", operation, exc)
    raise exc


def _run_row(run: VerificationRun) -> dict[str, Any]:
    return {
        "id": run.id,
        "corpus_id": run.corpus_id,
        "input_text": run.input_text,
        "locale": run.locale,
        "overall_status": run.overall_status,
        "amended_response": run.amended_response,
        "gate_passed": run.gate_passed,
        "created_at": run.created_at,
    }


def _claim_row(run_id: str, claim: Claim) -> dict[str, Any]:
    data = claim.model_dump()
    return {
        "id": data["id"],
        "run_id": run_id,
        "claim_text": data["claim_text"],
        "entity": data.get("entity"),
        "amount": data.get("amount"),
        "status": data["status"],
        "reason_code": data["reason_code"],
        "explanation": data["explanation"],
        "evidence_spans": data.get("evidence_spans", []),
        "reviewer_question": data.get("reviewer_question"),
    }


def _audit_event_row(run_id: str, event: AuditEvent) -> dict[str, Any]:
    return {
        "id": event.id,
        "run_id": run_id,
        "actor": event.actor,
        "action": event.action,
        "reason": event.reason,
        "created_at": event.created_at,
    }


def _assemble_run(
    row: dict[str, Any],
    claim_rows: list[dict[str, Any]],
    event_rows: list[dict[str, Any]],
) -> VerificationRun:
    claims = [Claim.model_validate(c) for c in claim_rows]
    events = [AuditEvent.model_validate(e) for e in event_rows]
    return VerificationRun.model_validate(
        {
            "id": row["id"],
            "corpus_id": row["corpus_id"],
            "input_text": row["input_text"],
            "locale": row["locale"],
            "overall_status": row["overall_status"],
            "amended_response": row["amended_response"],
            "gate_passed": row["gate_passed"],
            "claims": [c.model_dump() for c in claims],
            "audit_events": [e.model_dump() for e in events],
            "created_at": row["created_at"],
        }
    )


def save_run(run: VerificationRun) -> VerificationRun:
    if _supabase_client is not None:
        try:
            _supabase_client.table("verification_runs").upsert(_run_row(run)).execute()
            if run.claims:
                claim_payloads = [_claim_row(run.id, c) for c in run.claims]
                _supabase_client.table("claims").upsert(claim_payloads).execute()
            if run.audit_events:
                event_payloads = [_audit_event_row(run.id, e) for e in run.audit_events]
                _supabase_client.table("audit_events").upsert(event_payloads).execute()
        except Exception as exc:
            _handle_supabase_error(exc, "save_run")

    with _lock:
        _in_memory_runs[run.id] = run

    return run


def list_runs(limit: int = 50) -> list[VerificationRun]:
    safe_limit = max(1, min(limit, 500))

    if _supabase_client is not None:
        try:
            resp = (
                _supabase_client.table("verification_runs")
                .select("*")
                .order("created_at", desc=True)
                .limit(safe_limit)
                .execute()
            )
            run_rows = list(resp.data or [])
            if not run_rows:
                return []

            run_ids = [r["id"] for r in run_rows]
            claims_resp = (
                _supabase_client.table("claims")
                .select("*")
                .in_("run_id", run_ids)
                .order("created_at", desc=False)
                .execute()
            )
            events_resp = (
                _supabase_client.table("audit_events")
                .select("*")
                .in_("run_id", run_ids)
                .order("created_at", desc=False)
                .execute()
            )

            claims_by_run: dict[str, list[dict[str, Any]]] = {rid: [] for rid in run_ids}
            for c in claims_resp.data or []:
                claims_by_run.setdefault(c["run_id"], []).append(c)

            events_by_run: dict[str, list[dict[str, Any]]] = {rid: [] for rid in run_ids}
            for e in events_resp.data or []:
                events_by_run.setdefault(e["run_id"], []).append(e)

            return [
                _assemble_run(r, claims_by_run.get(r["id"], []), events_by_run.get(r["id"], []))
                for r in run_rows
            ]
        except Exception as exc:
            _handle_supabase_error(exc, "list_runs")

    with _lock:
        runs = list(_in_memory_runs.values())
    runs.sort(key=lambda r: r.created_at, reverse=True)
    return runs[:safe_limit]


def get_run(run_id: str) -> Optional[VerificationRun]:
    if _supabase_client is not None:
        try:
            resp = (
                _supabase_client.table("verification_runs")
                .select("*")
                .eq("id", run_id)
                .limit(1)
                .execute()
            )
            rows = list(resp.data or [])
            if not rows:
                return None

            claims_resp = (
                _supabase_client.table("claims")
                .select("*")
                .eq("run_id", run_id)
                .order("created_at", desc=False)
                .execute()
            )
            events_resp = (
                _supabase_client.table("audit_events")
                .select("*")
                .eq("run_id", run_id)
                .order("created_at", desc=False)
                .execute()
            )
            return _assemble_run(rows[0], list(claims_resp.data or []), list(events_resp.data or []))
        except Exception as exc:
            _handle_supabase_error(exc, "get_run")

    with _lock:
        return _in_memory_runs.get(run_id)


def record_decision(
    run_id: str,
    action: ReviewerAction,
    reason: str = "",
    actor: Literal["reviewer"] = "reviewer",
) -> Optional[VerificationRun]:
    existing = get_run(run_id)
    if existing is None:
        return None

    now = datetime.now(timezone.utc).isoformat()
    resolved_reason = reason.strip() or f"Reviewer recorded decision: {action}"
    event = AuditEvent(
        id=str(uuid4()),
        run_id=run_id,
        actor=actor,
        action=action,
        reason=resolved_reason,
        created_at=now,
    )
    gate_passed = action in ("approve_eligible", "override")
    updated = existing.model_copy(
        update={
            "gate_passed": gate_passed,
            "audit_events": [*existing.audit_events, event],
        }
    )

    if _supabase_client is not None:
        try:
            _supabase_client.table("verification_runs").update({"gate_passed": gate_passed}).eq("id", run_id).execute()
            _supabase_client.table("audit_events").insert(_audit_event_row(run_id, event)).execute()
        except Exception as exc:
            _handle_supabase_error(exc, "record_decision")

    with _lock:
        _in_memory_runs[run_id] = updated

    return updated


def save_eval(result: EvalResult) -> EvalResult:
    if _supabase_client is not None:
        try:
            _supabase_client.table("eval_results").insert(result.model_dump()).execute()
        except Exception as exc:
            _handle_supabase_error(exc, "save_eval")

    with _lock:
        _in_memory_evals.append(result)

    return result


def save_corpus_doc(doc: dict[str, Any]) -> dict[str, Any]:
    if _supabase_client is not None:
        try:
            row = {
                "id": doc.get("doc_id") or doc.get("id") or str(uuid4()),
                "corpus_id": doc.get("corpus_id", "default"),
                "title": doc.get("title") or doc.get("url") or "Untitled Document",
                "source_tier": doc.get("source_tier", "policy"),
                "effective_date": doc.get("effective_date") or datetime.now(timezone.utc).isoformat()[:10],
                "source_url": doc.get("url") or doc.get("source_url"),
                "raw_text": doc.get("raw_text") or doc.get("content_preview") or "",
                "is_quarantined": bool(doc.get("is_quarantined", False)),
                "quarantine_reason": doc.get("quarantine_reason"),
            }
            _supabase_client.table("documents").upsert(row).execute()
        except Exception as exc:
            _handle_supabase_error(exc, "save_corpus_doc")

    with _lock:
        _in_memory_docs.append(doc)

    return doc


def list_corpus_docs(corpus_id: Optional[str] = None) -> list[dict[str, Any]]:
    if _supabase_client is not None:
        try:
            query = _supabase_client.table("documents").select("*")
            if corpus_id:
                query = query.eq("corpus_id", corpus_id)
            resp = query.execute()
            return list(resp.data or [])
        except Exception as exc:
            _handle_supabase_error(exc, "list_corpus_docs")

    with _lock:
        if corpus_id:
            return [d for d in _in_memory_docs if d.get("corpus_id") == corpus_id]
        return list(_in_memory_docs)


def upload_storage_object(
    bucket: str,
    path: str,
    data: bytes,
    content_type: str = "application/octet-stream",
) -> None:
    if _supabase_client is not None:
        _supabase_client.storage.from_(bucket).upload(
            path=path,
            file=data,
            file_options={"content-type": content_type},
        )


def save_document_chunks(rows: list[dict[str, Any]]) -> int:
    if not rows:
        return 0
    if _supabase_client is not None:
        _supabase_client.table("document_chunks").insert(rows).execute()
    return len(rows)
