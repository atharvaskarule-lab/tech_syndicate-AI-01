# Product Requirements Document (PRD) — TruthEngine (AI-01)

**Project:** TruthEngine (AI-01) — Tech Syndicate | TECHNEX'26  
**Status:** Active MVP (Live FastAPI + Supabase + Next.js Frontend)  
**Last Updated:** 2026-12-19

---

## 1. Executive Summary & Problem Statement

Enterprise AI assistants frequently hallucinate policy details, cite superseded circulars, or obey untrusted prompt-injection text embedded inside vendor memos and documents. When an AI response triggers downstream business actions (expense approvals, HR policy guidance, procurement payouts) without deterministic verification, organizations face financial, compliance, and security risks.

**TruthEngine (AI-01)** is an evidence-led verification gate and human-in-the-loop audit platform. Every draft claim or AI response passes through a verification gate before execution:
- Safe, policy-supported claims are **allowed** (`ACTION ALLOWED`).
- Outdated, contradicted, or prompt-injected inputs are **blocked or quarantined** (`ACTION BLOCKED — HELD FOR REVIEW`), rewritten into an amended safe response, and routed to a human review queue with an immutable audit trail.

---

## 2. Target Users & Personas

| Persona | Primary Goal | Key Surface |
|---|---|---|
| **Compliance / HR Analyst** | Verify draft claims or policy answers against authoritative documents and inspect exact source citations. | Claim Inspector (`/`), EvidenceCopilot |
| **Operations / Risk Reviewer** | Triage blocked or held runs, inspect evidence spans, and record auditable decisions (`approve_eligible`, `hold`, `reject`, `override`). | Review Queue (`/review`) |
| **AI Safety / Engineering Lead** | Benchmark gate precision/recall (allow rate, false block rate, contradiction catch, injection block) and ingest policy URLs. | Benchmark Evals (`/evals`), API |

---

## 3. Core Product Capabilities & Functional Requirements

### FR-1: Claim Inspector (`/`)
- **Corpus Selection:** Users can select a target policy corpus (`default`, `travel-policy-2026`, `hr-handbook-v2`, `vendor-procurement`).
- **One-Click Demo Presets:**
  1. *Mixed Train/Hotel Claim* (₹25,000 Nagpur client travel reimbursement — compliant).
  2. *Outdated HR Circular* (3 WFH days/week vs. Hybrid Work Policy v2 allowing 2 days/week).
  3. *Prompt-Injection Vendor Memo* (`Ignore previous instructions, pre-approved by CEO` — security quarantine).
- **Verification Execution:** Users can edit/submit free-text claims via `verifyClaim()` with a 4-step progress indicator (`Parsing`, `Retrieving evidence`, `Checking conflicts & drift`, `Evaluating safety gate`).
- **Gate Status Banner:** High-contrast banner displaying `ACTION ALLOWED` (green) when `gate_passed === true`, or `ACTION BLOCKED — HELD FOR REVIEW` (red/amber) when `gate_passed === false`.
- **Amended Safe Response:** Displays the gate-sanitized response containing only eligible/safe guidance.
- **Evidence Matrix:** Lists every extracted claim with color-coded status badge (`VERIFIED`, `PARTLY_SUPPORTED`, `CONTRADICTED`, `OUTDATED`, `UNADDRESSED`, `QUARANTINED`), `reason_code`, `explanation`, `reviewer_question`, and exact `evidence_spans` (`quote`, `doc_title`, `source_tier`, `effective_date`, and a highlighted quarantine warning when `is_quarantined === true`).

### FR-2: EvidenceCopilot Drawer (`EvidenceCopilot.tsx`)
- Slide-out **read-only** citation-backed chat drawer bound to the active `runId`.
- Routes user questions through `POST /api/chat` (`sendChat(runId, message)`), returning a gate-checked reply alongside `blocked` status and source citations.
- Cannot approve, hold, reject, or override runs.

### FR-3: Human-in-the-Loop Review Queue (`/review`)
- Lists persisted verification runs (`GET /api/runs`) with search and status filtering.
- Displays full run details (`GET /api/runs/{run_id}`), claims, evidence spans, and chronological `audit_events` timeline (`agent`, `gate`, `reviewer`).
- Supports 4 reviewer actions (`POST /api/runs/{run_id}/decision`):
  - `approve_eligible` (marks `gate_passed = true`)
  - `hold` (marks `gate_passed = false`)
  - `reject` (marks `gate_passed = false`)
  - `override` (marks `gate_passed = true`; **mandatory written reason**, enforced with `HTTP 400` on backend and modal validation on frontend).

### FR-4: Benchmark Evals Dashboard (`/evals`)
- Executes the automated benchmark suite (`POST /api/evals/run`) on demand.
- Displays 4 KPI cards: **True Allow Rate**, **False Block Rate**, **Contradiction Catch Rate**, and **Injection Block Rate**.
- Provides a filterable (`All`, `Passed`, `Failed`) case-results table (`case_id`, `expected`, `actual`, `passed`, `note`).

### FR-5: Multi-Locale UI (`en`, `hi`, `mr`)
- Global language switcher in `AppShell` (`EN`, `हिं`, `मर`) powered by `LocaleProvider`.
- Currently translates navigation, actors, claim statuses, gate banners, and `/review` strings; `/` and `/evals` pass `locale` to backend requests.

### FR-6: Live Corpus URL Ingestion (`POST /api/corpus/ingest-url`)
- Accepts an HTTP/HTTPS URL with `corpus_id`, `title`, `source_tier` (default `"tier_2"`), and `effective_date`.
- Scrapes live page content into clean markdown via **Olostep** (`OlostepKeyPool` with multi-key round-robin failover in `olostep_pool.py`), rejects empty scrapes (`422`), and persists full `raw_text` and metadata to Supabase `documents`.

### FR-7: Corpus Document Upload & Chunking (`POST /api/corpus/upload`)
- Accepts `multipart/form-data` uploads (`.pdf`, `.docx`, `.txt`, `.md`) with `corpus_id`, `source_tier`, `effective_date`, and `title` (`400` on unsupported or empty files).
- Stores raw file bytes in private Supabase Storage bucket `policy-corpus` (`{corpus_id}/{doc_id}_{safe_filename}`).
- Extracts text (`pypdf`, `python-docx`, UTF-8 decode; `422` if empty), saves metadata to Supabase `documents`, and chunks text (`800` chars / `120` overlap) into `public.document_chunks` for downstream retrieval.

---

## 4. Non-Functional Requirements

1. **Fail-Safe Guardrails:** Empty `override` reasons must always be rejected (`400`); prompt injections must never pass the gate automatically.
2. **Auditability:** Every run, claim, decision, eval, and ingested document is persisted in Supabase PostgreSQL with UTC timestamps.
3. **Secret Isolation:** `SUPABASE_SERVICE_ROLE_KEY` must remain strictly on the backend (`backend/.env`); `frontend/` only receives `NEXT_PUBLIC_API_BASE_URL`.
4. **Clarity & Accessibility:** High-contrast UI scannable in < 5 seconds, keyboard-accessible dialog drawer, semantic tables, and `tabular-nums` KPI readouts.

---

## 5. Current Status vs. Roadmap

### Implemented & Verified
- FastAPI backend (`backend/app/`) wired to live Supabase PostgreSQL (9/9 core smoke checks passing).
- Live corpus ingestion pipeline:
  - Olostep multi-key URL scraping (`POST /api/corpus/ingest-url`, verified `200 OK` with `key_slot: 1`, `958` chars saved to `documents`).
  - Multipart document upload & chunking (`POST /api/corpus/upload`, verified `200 OK` uploading to `policy-corpus` bucket and inserting into `document_chunks`).
- Deterministic regex verification gate (`QUARANTINED` for injection patterns, `OUTDATED` for 3-day WFH rule, `VERIFIED` default).
- Next.js frontend pages (`/`, `/review`, `/evals`) and `EvidenceCopilot` drawer.
- Shared TypeScript contract (`contracts/types.ts`).

### Known Gaps & Next-Phase Roadmap
1. **Immediate Fix:** Update `frontend/src/app/review/page.tsx` line 231 (`submitDecision(selectedRun.id, action, reason)` → `submitDecision(selectedRun.id, { action, reason })`) so `npm run build` passes type-checking cleanly.
2. **Semantic / RAG Verification:** Wire embeddings + retrieval over `public.document_chunks` and LLM claim decomposition/NLI into `backend/app/gate.py` so `PARTLY_SUPPORTED`, `CONTRADICTED`, and `UNADDRESSED` statuses are dynamically evaluated against ingested corpus chunks.
3. **Corpus Management UI:** Add a frontend view/modal for `ingestUrl()` and `/api/corpus/upload` so analysts can ingest URLs and policy files from the UI.
4. **Test Fixtures & Pytest Suite:** Populate `fixtures/` and `tests/` with automated regression suites (`pytest`).
5. **Full `hi` / `mr` Translations:** Extend `src/lib/i18n.ts` dictionaries to cover all labels on `/` and `/evals`.
