"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  getRun,
  listRuns,
  submitDecision,
} from "@/lib/api";
import { downloadCsv, downloadJson } from "@/lib/exportUtils";
import { useToast } from "@/components/ToastProvider";
import { useLocale } from "@/lib/i18n";
import {
  AUTH_STATE_EVENT,
  getActiveReviewerLabel,
  getMyRunIds,
  recordMyRunId,
} from "@/lib/supabaseBrowser";
import type {
  AuditEvent,
  Claim,
  ClaimStatus,
  EvidenceSpan,
  ReviewerAction,
  VerificationRun,
} from "@/lib/types";

const statuses: ClaimStatus[] = [
  "VERIFIED",
  "PARTLY_SUPPORTED",
  "CONTRADICTED",
  "OUTDATED",
  "UNADDRESSED",
  "QUARANTINED",
];

const statusStyles: Record<ClaimStatus, string> = {
  VERIFIED: "border-emerald-200 bg-emerald-50 text-emerald-700",
  PARTLY_SUPPORTED: "border-amber-200 bg-amber-50 text-amber-800",
  CONTRADICTED: "border-rose-200 bg-rose-50 text-rose-700",
  OUTDATED: "border-orange-200 bg-orange-50 text-orange-800",
  UNADDRESSED: "border-slate-200 bg-slate-100 text-slate-700",
  QUARANTINED: "border-violet-200 bg-violet-50 text-violet-700",
};

type TriageItem = {
  claim: Claim;
  evidenceSpans: EvidenceSpan[];
};

type EvidenceTriage = {
  supports: TriageItem[];
  conflicts: TriageItem[];
  unanswered: TriageItem[];
};

function groupEvidence(claims: Claim[]): EvidenceTriage {
  const triage: EvidenceTriage = {
    supports: [],
    conflicts: [],
    unanswered: [],
  };

  for (const claim of claims) {
    const quarantinedSpans = claim.evidence_spans.filter((span) => span.is_quarantined);
    const trustedSpans = claim.evidence_spans.filter((span) => !span.is_quarantined);

    if (claim.status === "UNADDRESSED") {
      triage.unanswered.push({ claim, evidenceSpans: trustedSpans });
      if (quarantinedSpans.length > 0) {
        triage.conflicts.push({ claim, evidenceSpans: quarantinedSpans });
      }
      continue;
    }

    if (
      claim.status === "CONTRADICTED" ||
      claim.status === "OUTDATED" ||
      claim.status === "QUARANTINED"
    ) {
      triage.conflicts.push({ claim, evidenceSpans: claim.evidence_spans });
      continue;
    }

    if (claim.status === "VERIFIED" || claim.status === "PARTLY_SUPPORTED") {
      if (trustedSpans.length > 0 || claim.evidence_spans.length === 0) {
        triage.supports.push({ claim, evidenceSpans: trustedSpans });
      }
      if (quarantinedSpans.length > 0) {
        triage.conflicts.push({ claim, evidenceSpans: quarantinedSpans });
      }
    }
  }

  return triage;
}

function StatusBadge({ status }: { status: ClaimStatus }) {
  const { t } = useLocale();
  return (
    <span
      className={`inline-flex w-fit items-center rounded-full border px-2.5 py-1 text-xs font-semibold ${statusStyles[status]}`}
    >
      {t("status", status)}
    </span>
  );
}

function formatDate(value: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function AuditTimeline({ events }: { events: AuditEvent[] }) {
  const { locale, t } = useLocale();

  return (
    <ol className="space-y-0">
      {events.length === 0 ? (
        <li className="py-4 text-sm text-slate-500">{t("review", "noAudit")}</li>
      ) : (
        events.map((event, index) => (
          <li key={event.id} className="relative flex gap-3 pb-5 last:pb-0">
            <span className="relative flex w-3 shrink-0 justify-center">
              <span className="absolute top-3 h-full w-px bg-slate-200 last:hidden" />
              <span className="relative mt-1.5 size-2.5 rounded-full border-2 border-white bg-slate-400 ring-1 ring-slate-300" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <p className="text-sm font-semibold text-slate-800">
                  {t("actor", event.actor)} · {event.action.replaceAll("_", " ")}
                </p>
                <time className="text-xs text-slate-400" dateTime={event.created_at}>
                  {formatDate(event.created_at, locale)}
                </time>
              </div>
              <p className="mt-1 text-sm leading-5 text-slate-600">{event.reason}</p>
            </div>
            {index === events.length - 1 && <span className="sr-only">Latest event</span>}
          </li>
        ))
      )}
    </ol>
  );
}

function ClaimCard({
  claim,
  evidenceSpans = claim.evidence_spans,
}: {
  claim: Claim;
  evidenceSpans?: EvidenceSpan[];
}) {
  const { t } = useLocale();
  return (
    <article className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-3xl text-sm font-medium leading-6 text-slate-800">{claim.claim_text}</p>
        <StatusBadge status={claim.status} />
      </div>
      <p className="mt-2 text-sm leading-6 text-slate-600">{claim.explanation}</p>
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-500">
        <span className="font-mono">{claim.id}</span>
        {claim.entity && <span>{claim.entity}</span>}
        {claim.amount != null && <span>{claim.amount}</span>}
        <span>{t("review", "reason")}: {claim.reason_code}</span>
      </div>
      {claim.reviewer_question && (
        <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <span className="font-semibold">{t("review", "reviewerQuestion")}: </span>
          {claim.reviewer_question}
        </p>
      )}
      <div className="mt-4 border-t border-slate-100 pt-3">
        <h4 className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
          {t("review", "evidence")} · {evidenceSpans.length}
        </h4>
        {evidenceSpans.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500">{t("review", "noEvidence")}</p>
        ) : (
          <ul className="mt-2 space-y-2">
            {evidenceSpans.map((span) => (
              <li
                key={`${claim.id}-${span.doc_id}`}
                className={`rounded-lg border px-3 py-2.5 ${span.is_quarantined
                    ? "border-violet-200 bg-violet-50/70"
                    : "border-slate-100 bg-slate-50"
                  }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-medium text-slate-700">{span.doc_title}</span>
                  <span className="text-xs text-slate-500">
                    {span.source_tier} · {span.effective_date}
                    {span.is_quarantined ? " · quarantined" : ""}
                  </span>
                </div>
                <blockquote className="mt-2 border-l-2 border-slate-300 pl-3 text-sm italic leading-5 text-slate-600">
                  “{span.quote}”
                </blockquote>
              </li>
            ))}
          </ul>
        )}
      </div>
    </article>
  );
}

function EvidenceTriageSection({
  title,
  emptyState,
  items,
}: {
  title: string;
  emptyState: string;
  items: TriageItem[];
}) {
  return (
    <section className="space-y-3">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
        <span className="text-xs text-slate-400">{items.length}</span>
      </div>
      {items.length > 0 ? (
        items.map((item, index) => (
          <ClaimCard
            key={`${item.claim.id}-${index}`}
            claim={item.claim}
            evidenceSpans={item.evidenceSpans}
          />
        ))
      ) : (
        <p className="rounded-xl border border-dashed border-slate-200 bg-white px-4 py-5 text-sm text-slate-500">
          {emptyState}
        </p>
      )}
    </section>
  );
}

export default function ReviewPage() {
  const { locale, t } = useLocale();
  const { pushToast } = useToast();
  const [runs, setRuns] = useState<VerificationRun[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedRun, setSelectedRun] = useState<VerificationRun | null>(null);
  const selectionRequest = useRef(0);
  const [statusFilter, setStatusFilter] = useState<ClaimStatus | "ALL">("ALL");
  const [ownershipFilter, setOwnershipFilter] = useState<"all" | "mine">("all");
  const [reviewerLabel, setReviewerLabel] = useState<string>("guest-reviewer");
  const [myRunIds, setMyRunIds] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [overrideOpen, setOverrideOpen] = useState(false);
  const [overrideReason, setOverrideReason] = useState("");
  const [reasonError, setReasonError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const decisionInProgress = useRef(false);
  const actionLabels: Record<ReviewerAction, string> = {
    approve_eligible: t("review", "approve"),
    hold: t("review", "hold"),
    reject: t("review", "reject"),
    override: t("review", "override"),
  };

  const loadRuns = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const results = await listRuns();
      setRuns(results);
      setSelectedId(null);
      setSelectedRun(null);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : t("review", "loadError"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void Promise.resolve().then(loadRuns);
  }, [loadRuns]);

  useEffect(() => {
    let mounted = true;
    const syncReviewer = async () => {
      const label = await getActiveReviewerLabel();
      if (!mounted) return;
      setReviewerLabel(label);
      setMyRunIds(getMyRunIds(label));
    };
    void syncReviewer();
    const onAuthChange = () => {
      void syncReviewer();
    };
    window.addEventListener(AUTH_STATE_EVENT, onAuthChange);
    return () => {
      mounted = false;
      window.removeEventListener(AUTH_STATE_EVENT, onAuthChange);
    };
  }, []);

  const selectRun = (id: string) => {
    const run = runs.find((item) => item.id === id);
    if (!run) return;

    selectionRequest.current += 1;
    const requestId = selectionRequest.current;
    setSelectedId(id);
    setSelectedRun(run);
    setActionError("");
    setNotice("");
    getRun(id)
      .then((run) => {
        if (selectionRequest.current === requestId) setSelectedRun(run);
      })
      .catch((error: unknown) => {
        if (selectionRequest.current === requestId) {
          setActionError(error instanceof Error ? error.message : t("review", "loadError"));
        }
      });
  };

  const closeDetails = () => {
    selectionRequest.current += 1;
    setSelectedRun(null);
    setSelectedId(null);
  };

  const visibleRuns = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    const attrTag = `[reviewer:${reviewerLabel}]`;
    return runs.filter((run) => {
      const matchingOwner =
        ownershipFilter === "all" ||
        myRunIds.includes(run.id) ||
        run.audit_events.some((event) => event.reason.includes(attrTag));
      const matchingStatus =
        statusFilter === "ALL" ||
        run.overall_status === statusFilter ||
        run.claims.some((claim) => claim.status === statusFilter);
      const matchingText =
        !query ||
        run.id.toLocaleLowerCase().includes(query) ||
        run.input_text.toLocaleLowerCase().includes(query) ||
        run.claims.some((claim) => claim.claim_text.toLocaleLowerCase().includes(query));
      return matchingOwner && matchingStatus && matchingText;
    });
  }, [myRunIds, ownershipFilter, reviewerLabel, runs, search, statusFilter]);

  const evidenceTriage = selectedRun ? groupEvidence(selectedRun.claims) : null;

  const handleDecision = async (action: ReviewerAction, reason: string) => {
    if (!selectedRun || decisionInProgress.current) return;
    decisionInProgress.current = true;
    setSubmitting(true);
    setActionError("");
    setNotice("");
    try {
      const activeLabel = await getActiveReviewerLabel();
      const trimmedReason = reason.trim();
      const attributedReason = trimmedReason
        ? `${trimmedReason} [reviewer:${activeLabel}]`
        : `[reviewer:${activeLabel}]`;
      const updated = await submitDecision(selectedRun.id, {
        action,
        reason: attributedReason,
      });
      recordMyRunId(activeLabel, updated.id);
      setReviewerLabel(activeLabel);
      setMyRunIds(getMyRunIds(activeLabel));
      setSelectedRun(updated);
      setRuns((current) => current.map((run) => run.id === updated.id ? updated : run));
      setNotice(`${t("review", "actionSuccess")} ${actionLabels[action]}.`);
      pushToast(`${t("review", "actionSuccess")} ${actionLabels[action]}.`, "success");
      if (action === "override") {
        setOverrideOpen(false);
        setOverrideReason("");
        setReasonError("");
      }
    } catch (error) {
      setActionError(error instanceof Error ? error.message : t("review", "actionError"));
    } finally {
      decisionInProgress.current = false;
      setSubmitting(false);
    }
  };

  const submitOverride = async () => {
    const reason = overrideReason.trim();
    if (!reason) {
      setReasonError(t("review", "reasonRequired"));
      return;
    }
    await handleDecision("override", reason);
  };

  const handleExportRunsJson = () => {
    downloadJson("truthengine-review-runs.json", visibleRuns);
    pushToast(t("review", "exportJson"), "info");
  };

  const handleExportRunsCsv = () => {
    downloadCsv(
      "truthengine-review-runs.csv",
      [
        "run_id",
        "corpus_id",
        "overall_status",
        "gate_passed",
        "claims_count",
        "locale",
        "created_at",
        "input_text",
      ],
      visibleRuns.map((run) => [
        run.id,
        run.corpus_id,
        run.overall_status,
        run.gate_passed,
        run.claims.length,
        run.locale,
        run.created_at,
        run.input_text,
      ])
    );
    pushToast(t("review", "exportCsv"), "info");
  };

  const actionButtons: { action: ReviewerAction; label: string; className: string }[] = [
    { action: "approve_eligible", label: actionLabels.approve_eligible, className: "bg-slate-900 text-white hover:bg-slate-700" },
    { action: "hold", label: actionLabels.hold, className: "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50" },
    { action: "reject", label: actionLabels.reject, className: "border border-rose-200 bg-white text-rose-700 hover:bg-rose-50" },
  ];

  return (
    <>
      <div className="space-y-7">
        <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-400">
              {t("review", "eyebrow")}
            </p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950">
              {t("review", "title")}
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">
              {t("review", "subtitle")}
            </p>
          </div>
          <div className="flex items-center gap-2 self-start rounded-xl border border-slate-200 bg-white px-4 py-3 sm:self-auto">
            <span className="text-xl font-semibold text-slate-900">{runs.length}</span>
            <span className="text-sm text-slate-500">{t("review", "runCount")}</span>
          </div>
        </section>

        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-200 p-4 sm:p-5">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="text-base font-semibold text-slate-900">{t("review", "queue")}</h2>
                <div
                  role="group"
                  aria-label="Run ownership filter"
                  className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5"
                >
                  <button
                    type="button"
                    onClick={() => setOwnershipFilter("all")}
                    aria-pressed={ownershipFilter === "all"}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                      ownershipFilter === "all"
                        ? "bg-slate-900 text-white"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {t("review", "allRuns")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setOwnershipFilter("mine")}
                    aria-pressed={ownershipFilter === "mine"}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                      ownershipFilter === "mine"
                        ? "bg-slate-900 text-white"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {t("review", "myRuns")}
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 lg:flex-1 lg:justify-end">
                <label className="relative block w-full sm:w-auto sm:min-w-[240px] lg:max-w-sm">
                  <span className="sr-only">{t("review", "search")}</span>
                  <svg className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                    <circle cx="8.75" cy="8.75" r="5.75" stroke="currentColor" strokeWidth="1.5" />
                    <path d="m13 13 4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                  </svg>
                  <input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder={t("review", "search")}
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm outline-none transition placeholder:text-slate-400 focus:border-slate-400 focus:ring-2 focus:ring-slate-100"
                  />
                </label>
                <button
                  type="button"
                  onClick={handleExportRunsJson}
                  disabled={visibleRuns.length === 0}
                  className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {t("review", "exportJson")}
                </button>
                <button
                  type="button"
                  onClick={handleExportRunsCsv}
                  disabled={visibleRuns.length === 0}
                  className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {t("review", "exportCsv")}
                </button>
              </div>
            </div>
            <div className="mt-4 flex gap-2 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setStatusFilter("ALL")}
                aria-pressed={statusFilter === "ALL"}
                className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium ${statusFilter === "ALL"
                    ? "border-slate-900 bg-slate-900 text-white"
                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
              >
                {t("review", "allStatuses")}
              </button>
              {statuses.map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setStatusFilter(statusFilter === status ? "ALL" : status)}
                  aria-pressed={statusFilter === status}
                  className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium transition ${statusFilter === status
                      ? statusStyles[status]
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                    }`}
                >
                  {t("status", status)}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <div className="p-8 text-center text-sm text-slate-500">{t("review", "loading")}</div>
          ) : loadError ? (
            <div role="alert" className="flex flex-col items-center gap-3 p-8 text-center">
              <p className="text-sm text-rose-700">{t("review", "loadError")} {loadError}</p>
              <button type="button" onClick={() => void loadRuns()} className="text-sm font-semibold text-slate-800 underline underline-offset-4">
                {t("review", "retry")}
              </button>
            </div>
          ) : visibleRuns.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">{t("review", "noRuns")}</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[690px] border-collapse text-left">
                <thead className="bg-slate-50/80">
                  <tr className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                    <th className="px-5 py-3">{t("review", "rowRun")}</th>
                    <th className="px-5 py-3">{t("review", "rowStatus")}</th>
                    <th className="px-5 py-3">{t("review", "rowClaims")}</th>
                    <th className="px-5 py-3">{t("review", "rowTime")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleRuns.map((run) => (
                    <tr
                      key={run.id}
                      onClick={() => selectRun(run.id)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          selectRun(run.id);
                        }
                      }}
                      tabIndex={0}
                      aria-selected={selectedId === run.id}
                      className={`cursor-pointer transition hover:bg-slate-50 focus:bg-slate-50 focus:outline-none ${selectedId === run.id ? "bg-slate-50/80" : "bg-white"
                        }`}
                    >
                      <td className="max-w-[360px] px-5 py-4">
                        <p className="font-mono text-xs font-semibold text-slate-700">{run.id}</p>
                        <p className="mt-1 truncate text-sm text-slate-500">{run.input_text}</p>
                      </td>
                      <td className="px-5 py-4"><StatusBadge status={run.overall_status} /></td>
                      <td className="px-5 py-4 text-sm text-slate-600">{run.claims.length}</td>
                      <td className="px-5 py-4 text-sm text-slate-500">
                        {formatDate(run.created_at, locale)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {selectedRun && (
          <div
            className="fixed inset-0 z-40 flex justify-end bg-slate-950/35"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget && !submitting) closeDetails();
            }}
          >
            <aside
              role="dialog"
              aria-modal="true"
              aria-label={t("review", "runDetail")}
              className="h-full w-full max-w-[820px] overflow-y-auto bg-white shadow-2xl"
            >
              <div className="border-b border-slate-200 p-5 sm:p-6">
                {actionError && (
                  <p role="alert" className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
                    {t("review", "actionError")} {actionError}
                  </p>
                )}
                {notice && (
                  <p role="status" className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
                    {notice}
                  </p>
                )}
                <div className="flex flex-col justify-between gap-4 xl:flex-row xl:items-start">
                  <div className="min-w-0">
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex flex-wrap items-center gap-3">
                        <h2 className="text-lg font-semibold text-slate-950">{t("review", "runDetail")}</h2>
                        <StatusBadge status={selectedRun.overall_status} />
                      </div>
                      <button
                        type="button"
                        onClick={closeDetails}
                        disabled={submitting}
                        aria-label={t("review", "close")}
                        className="shrink-0 rounded-md p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <span aria-hidden="true" className="text-2xl leading-none">×</span>
                      </button>
                    </div>
                    <p className="mt-2 break-all font-mono text-xs text-slate-500">{selectedRun.id}</p>
                    <p className="mt-3 max-w-4xl text-sm leading-6 text-slate-700">{selectedRun.input_text}</p>
                    <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-500">
                      <span>{t("review", "corpus")}: {selectedRun.corpus_id}</span>
                      <span>{t("review", "created")}: {formatDate(selectedRun.created_at, locale)}</span>
                      <span>{t("review", "claims")}: {selectedRun.claims.length}</span>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2 xl:max-w-[430px] xl:justify-end">
                    {actionButtons.map((button) => (
                      <button
                        key={button.action}
                        type="button"
                        disabled={submitting}
                        onClick={() => void handleDecision(button.action, `${button.label} by reviewer.`)}
                        className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${button.className}`}
                      >
                        {button.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => setOverrideOpen(true)}
                      className="rounded-lg border border-violet-200 bg-violet-50 px-3.5 py-2 text-xs font-semibold text-violet-800 transition hover:bg-violet-100 disabled:opacity-50"
                    >
                      {t("review", "override")}
                    </button>
                  </div>
                </div>
                <div className={`mt-5 flex gap-3 rounded-xl border p-3.5 ${selectedRun.gate_passed
                    ? "border-emerald-200 bg-emerald-50/70"
                    : "border-amber-200 bg-amber-50/70"
                  }`}>
                  <span aria-hidden="true" className={`mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full text-xs font-bold ${selectedRun.gate_passed ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-800"
                    }`}>{selectedRun.gate_passed ? "✓" : "!"}</span>
                  <div>
                    <p className={`text-sm font-semibold ${selectedRun.gate_passed ? "text-emerald-900" : "text-amber-900"}`}>
                      {selectedRun.gate_passed ? t("gate", "passed") : t("gate", "blocked")}
                    </p>
                    <p className={`mt-0.5 text-sm ${selectedRun.gate_passed ? "text-emerald-800" : "text-amber-800"}`}>
                      {selectedRun.gate_passed ? t("review", "gatePass") : t("review", "gateBlock")}
                    </p>
                  </div>
                </div>
                <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    {t("review", "amendedResponse")}
                  </h3>
                  <p className="mt-2 text-sm leading-6 text-slate-700">{selectedRun.amended_response}</p>
                </div>
              </div>

              <div className="grid gap-0 xl:grid-cols-[minmax(0,1.6fr)_minmax(300px,0.8fr)]">
                <div className="space-y-6 p-5 sm:p-6">
                  <EvidenceTriageSection
                    title={t("review", "triageSupports")}
                    emptyState={t("review", "triageEmptySupports")}
                    items={evidenceTriage?.supports ?? []}
                  />
                  <EvidenceTriageSection
                    title={t("review", "triageConflicts")}
                    emptyState={t("review", "triageEmptyConflicts")}
                    items={evidenceTriage?.conflicts ?? []}
                  />
                  <EvidenceTriageSection
                    title={t("review", "triageUnanswered")}
                    emptyState={t("review", "triageEmptyUnanswered")}
                    items={evidenceTriage?.unanswered ?? []}
                  />
                </div>
                <aside className="border-t border-slate-200 bg-slate-50/60 p-5 sm:p-6 xl:border-l xl:border-t-0">
                  <h3 className="mb-5 text-sm font-semibold text-slate-900">{t("review", "audit")}</h3>
                  <AuditTimeline events={selectedRun.audit_events} />
                </aside>
              </div>
            </aside>
          </div>
        )}
      </div>

      {overrideOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/40 p-0 sm:items-center sm:p-6"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !submitting) setOverrideOpen(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="override-title"
            className="w-full max-w-lg rounded-t-2xl bg-white p-5 shadow-2xl sm:rounded-2xl sm:p-6"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="override-title" className="text-lg font-semibold text-slate-950">
                  {t("review", "overrideTitle")}
                </h2>
                <p className="mt-2 text-sm leading-5 text-slate-500">
                  {t("review", "overrideDescription")}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOverrideOpen(false)}
                disabled={submitting}
                aria-label={t("review", "close")}
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <span aria-hidden="true">×</span>
              </button>
            </div>
            <label htmlFor="override-reason" className="mt-5 block text-sm font-medium text-slate-700">
              {t("review", "reasonLabel")}
            </label>
            <textarea
              id="override-reason"
              value={overrideReason}
              onChange={(event) => {
                setOverrideReason(event.target.value);
                if (event.target.value.trim()) setReasonError("");
              }}
              rows={4}
              aria-invalid={Boolean(reasonError)}
              aria-describedby={reasonError ? "override-error" : undefined}
              placeholder={t("review", "reasonPlaceholder")}
              className="mt-2 w-full resize-y rounded-lg border border-slate-300 px-3 py-2.5 text-sm leading-5 outline-none placeholder:text-slate-400 focus:border-slate-500 focus:ring-2 focus:ring-slate-100"
            />
            {reasonError && <p id="override-error" role="alert" className="mt-2 text-sm text-rose-700">{reasonError}</p>}
            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setOverrideOpen(false)}
                className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                {t("review", "cancel")}
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void submitOverride()}
                className="rounded-lg bg-violet-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-violet-800 disabled:opacity-50"
              >
                {submitting ? t("review", "submitting") : t("review", "submitOverride")}
              </button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
