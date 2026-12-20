import Link from "next/link";

export default function NotFound() {
  return (
    <div className="te-shell mx-auto flex min-h-[55vh] max-w-xl items-center justify-center rounded-2xl p-4">
      <section className="w-full rounded-2xl border border-slate-200 bg-white p-6 text-center sm:p-8">
        <p className="text-xs font-semibold uppercase tracking-widest text-slate-500">
          404 · Not Found
        </p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-950">
          Page not found
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          The TruthEngine route you requested does not exist or has moved.
        </p>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
          <Link
            href="/"
            className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white transition hover:opacity-90"
          >
            Go to Claim Inspector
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
