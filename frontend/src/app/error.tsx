"use client";

import { useEffect } from "react";
import Link from "next/link";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Log unexpected route errors for diagnostics without crashing the shell.
    console.error(error);
  }, [error]);

  return (
    <div className="te-shell mx-auto flex min-h-[55vh] max-w-xl items-center justify-center rounded-2xl p-4">
      <section className="w-full rounded-2xl border border-slate-200 bg-white p-6 text-center sm:p-8">
        <p className="text-xs font-semibold uppercase tracking-widest text-rose-700">
          Unexpected Error
        </p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-950">
          Something went wrong
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          {error.message || "An unexpected error occurred while rendering this view."}
        </p>
        {error.digest && (
          <p className="mt-2 font-mono text-xs text-slate-400">
            Digest: {error.digest}
          </p>
        )}

        <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={reset}
            className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white transition hover:opacity-90"
          >
            Try again
          </button>
          <Link
            href="/"
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 hover:text-slate-900"
          >
            Claim Inspector
          </Link>
          <Link
            href="/login"
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 hover:text-slate-900"
          >
            Sign in
          </Link>
        </div>
      </section>
    </div>
  );
}
