"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTheme, type ThemeMode } from "@/components/ThemeProvider";
import type { Locale } from "@/lib/types";
import { useLocale } from "@/lib/i18n";

const navigation = [
  { href: "/", key: "inspector" },
  { href: "/review", key: "review" },
  { href: "/evals", key: "evals" },
] as const;

const localeOptions: { locale: Locale; label: string }[] = [
  { locale: "en", label: "EN" },
  { locale: "hi", label: "हिं" },
  { locale: "mr", label: "मर" },
];

const themeOptions: { mode: ThemeMode; shortLabel: string; label: string }[] = [
  { mode: "light", shortLabel: "Light", label: "Light theme" },
  { mode: "dark", shortLabel: "Dark", label: "Dark theme" },
  { mode: "system", shortLabel: "Auto", label: "System theme" },
  { mode: "contrast", shortLabel: "HC", label: "High-contrast theme" },
];

export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { locale, setLocale, t } = useLocale();
  const { mode, setMode } = useTheme();

  return (
    <div className="te-shell min-h-screen text-slate-900">
      <header className="te-header sticky top-0 z-30 border-b border-slate-200/80 bg-white/80 backdrop-blur-md">
        <div className="mx-auto flex min-h-16 max-w-[1440px] flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-2 sm:px-6 lg:px-10">
          <Link href="/" className="group flex items-center gap-2.5" aria-label="TruthEngine home">
            <span className="flex size-8 items-center justify-center rounded-lg bg-slate-900 text-sm font-bold text-white shadow-xs ring-1 ring-slate-900/10 transition-transform duration-150 group-hover:scale-[1.03]">
              T
            </span>
            <span className="text-[15px] font-semibold tracking-tight">TruthEngine</span>
          </Link>

          <nav aria-label="Main navigation" className="order-3 flex w-full gap-1 sm:order-none sm:w-auto">
            {navigation.map((item) => {
              const active =
                item.href === "/" ? pathname === "/" : pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`rounded-md px-3 py-2 text-sm font-medium transition ${
                    active
                      ? "bg-slate-100 text-slate-950"
                      : "text-slate-500 hover:bg-slate-50 hover:text-slate-900"
                  }`}
                  aria-current={active ? "page" : undefined}
                >
                  {t("nav", item.key)}
                </Link>
              );
            })}
          </nav>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Theme mode"
              className="flex items-center gap-0.5 rounded-lg border border-slate-200 bg-white p-1"
            >
              {themeOptions.map((option) => (
                <button
                  key={option.mode}
                  type="button"
                  onClick={() => setMode(option.mode)}
                  aria-pressed={mode === option.mode}
                  aria-label={option.label}
                  title={option.label}
                  className={`rounded px-2 py-1 text-xs font-semibold transition ${
                    mode === option.mode
                      ? "bg-slate-900 text-white"
                      : "text-slate-500 hover:text-slate-900"
                  }`}
                >
                  {option.shortLabel}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-0.5 rounded-lg border border-slate-200 bg-white p-1">
              {localeOptions.map((option, index) => (
                <span key={option.locale} className="flex items-center">
                  {index > 0 && <span className="px-0.5 text-xs text-slate-300">|</span>}
                  <button
                    type="button"
                    onClick={() => setLocale(option.locale)}
                    aria-pressed={locale === option.locale}
                    aria-label={`Switch language to ${option.locale}`}
                    className={`rounded px-1.5 py-1 text-xs font-semibold transition ${
                      locale === option.locale
                        ? "bg-slate-900 text-white"
                        : "text-slate-500 hover:text-slate-900"
                    }`}
                  >
                    {option.label}
                  </button>
                </span>
              ))}
            </div>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-[1440px] px-4 py-7 sm:px-6 lg:px-10 lg:py-10">
        {children}
      </main>
    </div>
  );
}
