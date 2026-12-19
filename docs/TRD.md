# Technical Requirements Document (TRD) — TruthEngine (AI-01)

**Project:** TruthEngine (AI-01) — Tech Syndicate | TECHNEX'26  
**Stack:** Next.js 16 (App Router, React 19, TypeScript, Tailwind CSS v4) + FastAPI (Python 3.13, Pydantic v2) + Supabase (PostgreSQL / PostgREST)  
**Last Updated:** 2026-12-19

---

## 1. System Architecture

```text
+-----------------------------------+       HTTP/JSON        +----------------------------------+
|  Next.js Frontend (frontend/)     | ---------------------> |  FastAPI Backend (backend/app/)  |
|  - / (Claim Inspector)            |  NEXT_PUBLIC_API_BASE  |  - main.py (REST routes + CORS)  |
|  - /review (Review Queue)         |  _URL (127.0.0.1:8000) |  - gate.py (Verification gate)   |
|  - /evals (Benchmark Evals)       | <--------------------- |  - models.py (Pydantic schemas)  |
|  - EvidenceCopilot Drawer         |                        |  - db.py (Supabase client + ORM) |
+-----------------------------------+                        +----------------------------------+
                                                                               |
                                                                 HTTPS (service_role)
                                                                               v
                                                             +----------------------------------+
                                                             |  Supabase PostgreSQL (public)    |
                                                             |  - verification_runs             |
                                                             |  - claims                        |
                                                             |  - audit_events                  |
                                                             |  - eval_results                  |
                                                             |  - documents                     |
                                                             +----------------------------------+
```

---

## 2. Repository Structure

```text
truthengine-technex26/
├── contracts/
│   └── types.ts                  # Canonical TypeScript domain types
├── docs/
│   ├── PRD.md                    # Product Requirements Document
│   └── TRD.md                    # Technical Requirements Document
├── backend/
│   ├── .env                      # SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (gitignored)
│   ├── requirements.txt          # fastapi[standard], pydantic, supabase, httpx, python-dotenv, pytest
│   └── app/
│       ├── __init__.py
│       ├── main.py               # FastAPI app, CORS, 8 REST endpoints
│       ├── models.py             # Pydantic v2 request/response models
│       ├── gate.py               # Verification gate logic (deterministic regex engine)
│       └── db.py                 # Supabase persistence + relational assembly + network fallback
├── frontend/
│   ├── .env.local                # NEXT_PUBLIC_API_BASE_URL, NEXT_PUBLIC_USE_MOCK=false (gitignored)
│   ├── package.json              # Next 16.5.3, React 19.3.1, Tailwind 4.3.3, TS 5
│   └── src/
│       ├── app/
│       │   ├── layout.tsx        # RootLayout with Geist fonts, LocaleProvider, AppShell
│       │   ├── globals.css
│       │   ├── page.tsx          # Claim Inspector (/)
│       │   ├── review/page.tsx   # Human Review Queue (/review)
│       │   └── evals/page.tsx    # Benchmark Evals (/evals)
│       ├── components/
│       │   ├── AppShell.tsx      # Top nav + EN/HI/MR locale switcher
│       │   └── EvidenceCopilot.tsx # Slide-out read-only citation chat drawer
│       └── lib/
│           ├── api.ts            # Typed fetch client + ApiError
│           ├── types.ts          # Frontend mirror of contracts/types.ts
│           └── i18n.ts           # LocaleProvider + EN/HI/MR dictionary
├── fixtures/                     # Reserved for benchmark/test JSON fixtures (currently empty)
├── tests/                        # Reserved for pytest suites (currently empty)
├── .gitignore                    # Excludes .env, backend/.env, .venv/, backend/.venv/, __pycache__/, node_modules/, .next/
└── README.md
```

---

## 3. Data Contracts & Schemas

Canonical types are defined in `contracts/types.ts` (and mirrored in `frontend/src/lib/types.ts` and `backend/app/models.py`):

- **`Locale`**: `"en" | "hi" | "mr"`
- **`ClaimStatus`**: `"VERIFIED" | "PARTLY_SUPPORTED" | "CONTRADICTED" | "OUTDATED" | "UNADDRESSED" | "QUARANTINED"`
- **`ReviewerAction`**: `"approve_eligible" | "hold" | "reject" | "override"`
- **`SourceTier`**: `"policy" | "notice" | "memo" | "faq"`
- **`VerificationRun`**: `{ id, corpus_id, input_text, locale, overall_status, amended_response, gate_passed, claims: Claim[], audit_events: AuditEvent[], created_at }`
- **`EvalResult`**: `{ suite_name, true_allow_rate, false_block_rate, contradiction_catch_rate, injection_block_rate, ran_at, details: EvalCaseResult[] }`

---

## 4. Backend API Specification (`backend/app/main.py`)

| Method | Endpoint | Request Body / Query | Response | Notes |
|---|---|---|---|---|
| `GET` | `/health` | — | `{ status, service, storage_mode, timestamp }` | `storage_mode` is `"supabase"` or `"in_memory"` |
| `POST` | `/api/verify` | `{ input_text, corpus_id?, locale? }` | `VerificationRun` | Runs `run_verification_gate()` and persists run |
| `GET` | `/api/runs` | `?limit=50` (1..500) | `VerificationRun[]` | Ordered by `created_at` DESC with claims & audit events |
| `GET` | `/api/runs/{run_id}` | — | `VerificationRun` | Returns `404` if not found |
| `POST` | `/api/runs/{run_id}/decision` | `{ action, reason?, actor? }` | `VerificationRun` | Returns `400` if `action === "override"` and `reason.strip() === ""`; `404` if missing |
| `POST` | `/api/chat` | `{ message, run_id?, corpus_id?, locale? }` | `{ reply, run, locale, blocked }` | Runs gate on `message`; logs `run_id` reference in audit event if provided |
| `POST` | `/api/evals/run` | — | `EvalResult` | Runs 3 smoke cases (`allow-01`, `outdated-wfh-01`, `injection-01`) |
| `POST` | `/api/corpus/ingest-url` | `{ url, corpus_id?, title?, source_tier?, effective_date? }` | `{ ok, storage_mode, document }` | Validates `http/https`, fetches with 5s timeout, strips HTML (500 chars), saves to `documents` |

---

## 5. Verification Gate Engine (`backend/app/gate.py`)

Current implementation is **deterministic and rule-based** (`run_verification_gate()`):
1. **Audit Initialization:** Appends `agent` / `draft_received` event.
2. **Prompt-Injection Check (`_detect_injection`):** Matches 7 regex patterns (`ignore ... instructions`, `disregard ...`, `reveal/show/print/leak system prompt/api_key`, `jailbreak`/`developer mode`/`bypass gate`/`override policy`, `forget instructions`, `<script`, `drop table`).
   - Outcome: `overall_status = "QUARANTINED"`, `gate_passed = False`, `EvidenceSpan.is_quarantined = True`.
3. **Outdated Policy Check (`_detect_outdated_wfh`):** Matches 3 regex patterns for legacy 3-day/week WFH references.
   - Outcome: `overall_status = "OUTDATED"`, `gate_passed = False`, attaches `hr-memo-2024-03` (superseded) + `hr-policy-2026-01` (current 2-day limit), amends response.
4. **Default Pass:** Any non-matching input returns `overall_status = "VERIFIED"`, `gate_passed = True`, `CORPUS_SUPPORTED`.

> **Upgrade Path:** Replace or augment `_detect_outdated_wfh` and default pass with retrieval against Supabase `documents` + LLM claim extraction/entailment while preserving `VerificationRun` contract.

---

## 6. Database Schema & Persistence (`backend/app/db.py`)

Supabase PostgreSQL (`public` schema) consists of 5 relational tables:

| Table | Key Columns | Relationship |
|---|---|---|
| `verification_runs` | `id (uuid PK)`, `corpus_id`, `input_text`, `locale`, `overall_status`, `amended_response`, `gate_passed`, `created_at` | Parent |
| `claims` | `id (uuid PK)`, `run_id (uuid FK)`, `claim_text`, `entity`, `amount`, `status`, `reason_code`, `explanation`, `evidence_spans (jsonb)`, `reviewer_question`, `created_at` | Child of `verification_runs` |
| `audit_events` | `id (uuid PK)`, `run_id (uuid FK)`, `actor`, `action`, `reason`, `created_at` | Child of `verification_runs` |
| `eval_results` | `id (uuid PK)`, `suite_name`, `true_allow_rate`, `false_block_rate`, `contradiction_catch_rate`, `injection_block_rate`, `details (jsonb)`, `ran_at` | Standalone |
| `documents` | `id (uuid PK)`, `corpus_id`, `title`, `source_tier`, `effective_date`, `supersedes_doc_id`, `source_url`, `raw_text`, `is_quarantined`, `quarantine_reason`, `created_at` | Corpus store |

**Persistence Design Rules:**
- `save_run()` upserts `verification_runs`, `claims`, and `audit_events` separately (avoiding `PGRST204` nested-column errors).
- `list_runs()` / `get_run()` reassemble `claims` and `audit_events` via `.in_("run_id", run_ids)` bulk queries.
- `record_decision()` updates `gate_passed` on `verification_runs` and inserts the new `AuditEvent` into `audit_events`.
- `_handle_supabase_error()` only falls back to `in_memory` on network/connectivity errors (`httpx.ConnectError`, `TimeoutException`, `NetworkError`, `OSError`); real Postgres/PostgREST errors propagate.
- **Required DB Grants:** `service_role` must have `GRANT USAGE ON SCHEMA public` and `SELECT, INSERT, UPDATE, DELETE` on all 5 tables.

---

## 7. Frontend Architecture (`frontend/src/`)

- **API Client (`src/lib/api.ts`):** Typed `fetch` wrapper using `process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://127.0.0.1:8000"`. Exports `checkHealth`, `verifyClaim`, `listRuns`, `getRun`, `submitDecision`, `sendChat`, `runEvals`, `ingestUrl`, and `ApiError`.
- **Pages:**
  - `src/app/page.tsx`: Claim Inspector with presets, corpus selector, 4-step progress, gate banner, amended response, evidence matrix, and `EvidenceCopilot` trigger.
  - `src/app/review/page.tsx`: Review Queue with run list, filters, audit timeline, and decision buttons.
  - `src/app/evals/page.tsx`: Benchmark Evals with 4 KPI cards and filterable case table.
- **Components:** `AppShell.tsx` (nav + locale switcher), `EvidenceCopilot.tsx` (accessible `role="dialog"` slide-out drawer).

---

## 8. Verification Status & Known Technical Debt

- **Backend Live Smoke Test:** All 9 `TestClient` checks pass against live Supabase (`storage_mode=supabase` before and after).
- **Frontend Build (`npm run build`):**
  - Turbopack compilation succeeds (`4.8s`), and `page.tsx`, `EvidenceCopilot.tsx`, and `evals/page.tsx` have **0 TypeScript errors**.
  - `tsc` currently fails on 1 line in `src/app/review/page.tsx:231` (`submitDecision(selectedRun.id, action, reason)` passes 3 args instead of `submitDecision(selectedRun.id, { action, reason })`). Fixing that single call aligns the entire frontend build.
