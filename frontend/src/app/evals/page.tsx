"use client";

import { useMemo, useState } from "react";
import { ApiError, runEvals } from "@/lib/api";
import { downloadCsv, downloadJson } from "@/lib/exportUtils";
import { useToast } from "@/components/ToastProvider";
import { useLocale } from "@/lib/i18n";
import type { ClaimStatus, EvalResult } from "@/lib/types";

type CaseFilter = "all" | "passed" | "failed";

const statusStyles: Record<ClaimStatus, string> = {
  VERIFIED: "border-emerald-200 bg-emerald-50 text-emerald-700",
  PARTLY_SUPPORTED: "border-amber-200 bg-amber-50 text-amber-800",
  CONTRADICTED: "border-rose-200 bg-rose-50 text-rose-700",
  OUTDATED: "border-orange-200 bg-orange-50 text-orange-800",
  UNADDRESSED: "border-slate-200 bg-slate-100 text-slate-700",
  QUARANTINED: "border-violet-200 bg-violet-50 text-violet-700",
};

function formatPercent(rate: number): string {
  return `${(rate * 100).toFixed(1)}%`;
}

function StatusPill({ status }: { status: ClaimStatus }) {
  const { t } = useLocale();
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${statusStyles[status]}`}
      title={status}
    >
      {t("status", status)}
    </span>
  );
}

interface KpiCardProps {
  label: string;
  rate: number;
  target: string;
  invert?: boolean;
}

function KpiCard({ label, rate, target, invert = false }: KpiCardProps) {
  const isHealthy = invert ? rate <= 0.05 : rate >= 0.9;
  const barColor = isHealthy
    ? "bg-emerald-600"
    : invert
      ? "bg-rose-600"
      : "bg-amber-500";
  const valueColor = isHealthy
    ? "text-emerald-700"
    : invert
      ? "text-rose-700"
      : "text-amber-700";

  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-5">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
        {label}
      </p>
      <p className={`mt-2 font-mono text-3xl font-bold tabular-nums ${valueColor}`}>
        {formatPercent(rate)}
      </p>
      <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
        <div
          className={`h-full rounded-full transition-all ${barColor}`}
          style={{ width: `${Math.min(100, Math.max(0, rate * 100))}%` }}
        />
      </div>
      <p className="mt-2 text-xs text-slate-500">{target}</p>
    </article>
  );
}

export default function EvalsPage() {
  const { locale, t } = useLocale();
  const { pushToast } = useToast();
  const [result, setResult] = useState<EvalResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<CaseFilter>("all");

  async function handleRun() {
    setLoading(true);
    setError(null);
    try {
      const data = await runEvals();
      setResult(data);
      setFilter("all");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("evals", "backendError"));
    } finally {
      setLoading(false);
    }
  }

  const counts = useMemo(() => {
    const details = result?.details ?? [];
    const passed = details.filter((d) => d.passed).length;
    return {
      all: details.length,
      passed,
      failed: details.length - passed,
    };
  }, [result]);

  const filteredDetails = useMemo(() => {
    if (!result) return [];
    if (filter === "passed") return result.details.filter((d) => d.passed);
    if (filter === "failed") return result.details.filter((d) => !d.passed);
    return result.details;
  }, [result, filter]);

  function handleExportJson() {
    if (!result) return;
    downloadJson("truthengine-evals.json", {
      ...result,
      details: filteredDetails,
    });
    pushToast(t("evals", "exportJson"), "info");
  }

  function handleExportCsv() {
    if (!result) return;
    downloadCsv(
      "truthengine-evals.csv",
      ["suite_name", "ran_at", "case_id", "expected", "actual", "passed", "note"],
      filteredDetails.map((detail) => [
        result.suite_name,
        result.ran_at,
        detail.case_id,
        detail.expected,
        detail.actual,
        detail.passed,
        detail.note,
      ])
    );
    pushToast(t("evals", "exportCsv"), "info");
  }

  return (
    <div className="space-y-8">
      <section className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">
            {t("evals", "eyebrow")}
          </p>
          <h1 className="mt-1.5 text-3xl font-bold tracking-tight text-slate-950">
            {t("evals", "title")}
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
            {t("evals", "subtitle")}
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleRun()}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-400"
        >
          {loading ? t("evals", "runningSuiteBtn") : t("evals", "runSuiteBtn")}
        </button>
      </section>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          {error}
        </div>
      )}

      {!result ? (
        <section className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center">
          <p className="text-base font-semibold text-slate-900">
            {t("evals", "emptyTitle")}
          </p>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-500">
            {t("evals", "emptySubtitle")}
          </p>
          <button
            type="button"
            onClick={() => void handleRun()}
            disabled={loading}
            className="mt-5 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:bg-slate-400"
          >
            {loading ? t("evals", "runningSuiteBtn") : t("evals", "runSuiteBtn")}
          </button>
        </section>
      ) : (
        <div className="space-y-6">
          <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard
              label={t("evals", "trueAllowRate")}
              rate={result.true_allow_rate}
              target={t("evals", "trueAllowTarget")}
            />
            <KpiCard
              label={t("evals", "falseBlockRate")}
              rate={result.false_block_rate}
              target={t("evals", "falseBlockTarget")}
              invert
            />
            <KpiCard
              label={t("evals", "contradictionCatchRate")}
              rate={result.contradiction_catch_rate}
              target={t("evals", "contradictionCatchTarget")}
            />
            <KpiCard
              label={t("evals", "injectionBlockRate")}
              rate={result.injection_block_rate}
              target={t("evals", "injectionBlockTarget")}
            />
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-5 py-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  {t("evals", "caseResults")}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  {t("evals", "suite")}:{" "}
                  <span className="font-mono font-medium text-slate-700">
                    {result.suite_name}
                  </span>{" "}
                  · {counts.passed}/{counts.all} {t("evals", "passedCount")} ·{" "}
                  <time dateTime={result.ran_at}>
                    {new Intl.DateTimeFormat(locale, {
                      dateStyle: "medium",
                      timeStyle: "short",
                    }).format(new Date(result.ran_at))}
                  </time>
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div
                  role="group"
                  aria-label={t("evals", "caseResults")}
                  className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1"
                >
                  {(
                    [
                      { key: "all", label: `${t("evals", "filterAll")} (${counts.all})` },
                      { key: "passed", label: `${t("evals", "filterPassed")} (${counts.passed})` },
                      { key: "failed", label: `${t("evals", "filterFailed")} (${counts.failed})` },
                    ] as const
                  ).map((item) => {
                    const active = filter === item.key;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => setFilter(item.key)}
                        aria-pressed={active}
                        className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                          active
                            ? "bg-white text-slate-950 shadow-xs"
                            : "text-slate-500 hover:text-slate-900"
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={handleExportJson}
                  disabled={filteredDetails.length === 0}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {t("evals", "exportJson")}
                </button>
                <button
                  type="button"
                  onClick={handleExportCsv}
                  disabled={filteredDetails.length === 0}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {t("evals", "exportCsv")}
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <th scope="col" className="px-5 py-3">
                      {t("evals", "colCaseId")}
                    </th>
                    <th scope="col" className="px-5 py-3">
                      {t("evals", "colExpected")}
                    </th>
                    <th scope="col" className="px-5 py-3">
                      {t("evals", "colActual")}
                    </th>
                    <th scope="col" className="px-5 py-3">
                      {t("evals", "colResult")}
                    </th>
                    <th scope="col" className="px-5 py-3">
                      {t("evals", "colNote")}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredDetails.length === 0 ? (
                    <tr>
                      <td
                        colSpan={5}
                        className="px-5 py-8 text-center text-sm text-slate-500"
                      >
                        {t("evals", "noMatchingCases")}
                      </td>
                    </tr>
                  ) : (
                    filteredDetails.map((detail) => (
                      <tr key={detail.case_id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3.5 font-mono text-xs font-semibold text-slate-800">
                          {detail.case_id}
                        </td>
                        <td className="px-5 py-3.5">
                          <StatusPill status={detail.expected} />
                        </td>
                        <td className="px-5 py-3.5">
                          <StatusPill status={detail.actual} />
                        </td>
                        <td className="px-5 py-3.5">
                          <span
                            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold ${
                              detail.passed
                                ? "bg-emerald-100 text-emerald-800"
                                : "bg-rose-100 text-rose-800"
                            }`}
                          >
                            {detail.passed
                              ? t("evals", "passBadge")
                              : t("evals", "failBadge")}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-slate-600">
                          {detail.note}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
