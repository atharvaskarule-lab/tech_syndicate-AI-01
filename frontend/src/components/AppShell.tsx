"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTheme, type ThemeMode } from "@/components/ThemeProvider";
import type { Locale } from "@/lib/types";
import { useLocale } from "@/lib/i18n";
import {
  AUTH_STATE_EVENT,
  DEMO_SESSION_STORAGE_KEY,
  getSupabaseBrowserClient,
  isDemoSessionActive,
  setDemoSessionActive,
} from "@/lib/supabaseBrowser";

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

const requireAuth = process.env.NEXT_PUBLIC_REQUIRE_AUTH !== "false";

function isGatedPath(pathname: string): boolean {
  return (
    pathname === "/" ||
    pathname === "/review" ||
    pathname.startsWith("/review/") ||
    pathname === "/evals" ||
    pathname.startsWith("/evals/") ||
    pathname === "/profile" ||
    pathname.startsWith("/profile/")
  );
}

function getUserInitials(displayName: string | null, email: string | null, demo: boolean): string {
  if (displayName && displayName.trim()) {
    const parts = displayName.trim().split(/\s+/);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    }
    return parts[0].slice(0, 2).toUpperCase();
  }
  if (email && email.trim()) {
    return email.trim().slice(0, 2).toUpperCase();
  }
  return demo ? "GR" : "?";
}

export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { locale, setLocale, t } = useLocale();
  const { mode, setMode } = useTheme();

  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState<string | null>(null);
  const [roleLabel, setRoleLabel] = useState<string | null>(null);
  const [demoActive, setDemoActive] = useState(false);
  const [authHydrated, setAuthHydrated] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let mounted = true;
    const supabase = getSupabaseBrowserClient();

    const syncDemo = () => {
      if (!mounted) return;
      setDemoActive(isDemoSessionActive());
    };

    syncDemo();

    if (supabase) {
      const loadProfileSummary = async (uid: string | undefined) => {
        if (!uid) {
          setDisplayName(null);
          setRoleLabel(null);
          return;
        }
        try {
          const { data } = await supabase
            .from("profiles")
            .select("display_name, role_label")
            .eq("id", uid)
            .maybeSingle();
          if (!mounted) return;
          setDisplayName(data?.display_name?.trim() || null);
          setRoleLabel(data?.role_label?.trim() || null);
        } catch {
          // Ignore if profiles table is not yet provisioned.
        }
      };

      supabase.auth
        .getSession()
        .then(({ data }) => {
          if (!mounted) return;
          setUserEmail(data.session?.user?.email ?? null);
          void loadProfileSummary(data.session?.user?.id);
          setAuthHydrated(true);
        })
        .catch(() => {
          if (!mounted) return;
          setAuthHydrated(true);
        });

      const {
        data: { subscription },
      } = supabase.auth.onAuthStateChange((_event, session) => {
        if (!mounted) return;
        setUserEmail(session?.user?.email ?? null);
        void loadProfileSummary(session?.user?.id);
        setAuthHydrated(true);
      });

      const handleStorage = (event: StorageEvent) => {
        if (event.key === DEMO_SESSION_STORAGE_KEY || event.key === null) {
          syncDemo();
        }
      };

      window.addEventListener(AUTH_STATE_EVENT, syncDemo);
      window.addEventListener("storage", handleStorage);

      return () => {
        mounted = false;
        subscription.unsubscribe();
        window.removeEventListener(AUTH_STATE_EVENT, syncDemo);
        window.removeEventListener("storage", handleStorage);
      };
    } else {
      setAuthHydrated(true);
      const handleStorage = (event: StorageEvent) => {
        if (event.key === DEMO_SESSION_STORAGE_KEY || event.key === null) {
          syncDemo();
        }
      };
      window.addEventListener(AUTH_STATE_EVENT, syncDemo);
      window.addEventListener("storage", handleStorage);

      return () => {
        mounted = false;
        window.removeEventListener(AUTH_STATE_EVENT, syncDemo);
        window.removeEventListener("storage", handleStorage);
      };
    }
  }, []);

  const gatedRoute = requireAuth && isGatedPath(pathname);
  const isAuthenticated = Boolean(userEmail || demoActive);

  useEffect(() => {
    if (!gatedRoute || !authHydrated) return;
    if (!isAuthenticated) {
      router.replace(`/login?next=${encodeURIComponent(pathname)}`);
    }
  }, [authHydrated, gatedRoute, isAuthenticated, pathname, router]);

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [menuOpen]);

  const handleSignOut = async () => {
    setMenuOpen(false);
    const supabase = getSupabaseBrowserClient();
    if (supabase) {
      try {
        await supabase.auth.signOut();
      } catch {
        // Proceed with clearing local state even if signOut request fails.
      }
    }
    setDemoSessionActive(false);
    setUserEmail(null);
    setDisplayName(null);
    setRoleLabel(null);
    setDemoActive(false);
    if (pathname !== "/login") {
      router.replace("/login");
    }
  };

  const initials = getUserInitials(displayName, userEmail, demoActive);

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

          <div className="flex items-center gap-2.5">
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

            {userEmail || demoActive ? (
              <div ref={menuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setMenuOpen((prev) => !prev)}
                  aria-expanded={menuOpen}
                  aria-haspopup="menu"
                  aria-label={t("auth", "accountMenu")}
                  className="flex items-center gap-1.5 rounded-full border border-slate-200 bg-white py-1 pl-1 pr-2 transition hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
                >
                  <span
                    className={`flex size-7 items-center justify-center rounded-full text-xs font-bold ${
                      demoActive && !userEmail
                        ? "border border-amber-200 bg-amber-50 text-amber-800"
                        : "bg-slate-900 text-white"
                    }`}
                  >
                    {demoActive && !userEmail ? (
                      <svg
                        className="size-4"
                        viewBox="0 0 20 20"
                        fill="none"
                        aria-hidden="true"
                      >
                        <circle cx="10" cy="6.5" r="3" stroke="currentColor" strokeWidth="1.6" />
                        <path
                          d="M4.5 16.5a5.5 5.5 0 0 1 11 0"
                          stroke="currentColor"
                          strokeWidth="1.6"
                          strokeLinecap="round"
                        />
                      </svg>
                    ) : (
                      initials
                    )}
                  </span>
                  <svg
                    className={`size-3.5 text-slate-500 transition-transform ${
                      menuOpen ? "rotate-180" : ""
                    }`}
                    viewBox="0 0 16 16"
                    fill="none"
                    aria-hidden="true"
                  >
                    <path
                      d="M4 6l4 4 4-4"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </button>

                {menuOpen && (
                  <div
                    role="menu"
                    aria-label={t("auth", "accountMenu")}
                    className="absolute right-0 z-50 mt-2 w-64 rounded-2xl border border-slate-200 bg-white p-2 shadow-xl"
                  >
                    <div className="border-b border-slate-100 px-3 py-2.5">
                      {userEmail ? (
                        <>
                          <p className="truncate text-sm font-semibold text-slate-900">
                            {displayName || userEmail.split("@")[0]}
                          </p>
                          <p className="truncate font-mono text-[11px] text-slate-500">
                            {userEmail}
                          </p>
                          <span className="mt-1.5 inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                            {roleLabel || t("auth", "reviewerRole")}
                          </span>
                        </>
                      ) : (
                        <>
                          <p className="text-sm font-semibold text-slate-900">
                            {t("auth", "guestBadge")}
                          </p>
                          <span className="mt-1 inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                            {t("auth", "guestDemoLabel")}
                          </span>
                        </>
                      )}
                    </div>

                    <div className="py-1.5">
                      <Link
                        href="/profile?tab=profile"
                        role="menuitem"
                        onClick={() => setMenuOpen(false)}
                        className="flex items-center rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 hover:text-slate-950"
                      >
                        {t("nav", "profile")}
                      </Link>
                      <Link
                        href="/profile?tab=settings"
                        role="menuitem"
                        onClick={() => setMenuOpen(false)}
                        className="flex items-center rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 hover:text-slate-950"
                      >
                        {t("auth", "settings")}
                      </Link>
                      <Link
                        href="/profile?tab=faq"
                        role="menuitem"
                        onClick={() => setMenuOpen(false)}
                        className="flex items-center rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 hover:text-slate-950"
                      >
                        {t("auth", "helpFaq")}
                      </Link>
                    </div>

                    <div className="border-t border-slate-100 px-3 py-2.5">
                      <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        {t("auth", "themeLabel")}
                      </p>
                      <div
                        role="group"
                        aria-label="Theme mode"
                        className="grid grid-cols-4 gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1"
                      >
                        {themeOptions.map((option) => (
                          <button
                            key={option.mode}
                            type="button"
                            onClick={() => setMode(option.mode)}
                            aria-pressed={mode === option.mode}
                            aria-label={option.label}
                            title={option.label}
                            className={`rounded px-1.5 py-1 text-[11px] font-semibold transition ${
                              mode === option.mode
                                ? "bg-slate-900 text-white"
                                : "text-slate-600 hover:text-slate-900"
                            }`}
                          >
                            {option.shortLabel}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="border-t border-slate-100 pt-1.5">
                      {demoActive && !userEmail && (
                        <Link
                          href="/login?next=%2Fprofile"
                          role="menuitem"
                          onClick={() => setMenuOpen(false)}
                          className="mb-1 flex items-center rounded-xl px-3 py-2 text-xs font-semibold text-slate-900 transition hover:bg-slate-50"
                        >
                          {t("profile", "signInToSave")}
                        </Link>
                      )}
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => void handleSignOut()}
                        className="flex w-full items-center rounded-xl px-3 py-2 text-left text-xs font-semibold text-rose-700 transition hover:bg-rose-50"
                      >
                        {t("auth", "signOut")}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <Link
                href="/login"
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                  pathname === "/login"
                    ? "border-slate-900 bg-slate-900 text-white"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-900"
                }`}
              >
                {t("auth", "signInLink")}
              </Link>
            )}
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-[1440px] px-4 py-7 sm:px-6 lg:px-10 lg:py-10">
        {gatedRoute && (!authHydrated || !isAuthenticated) ? (
          <div
            role="status"
            aria-live="polite"
            className="mx-auto flex min-h-[45vh] max-w-md flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white p-8 text-center"
          >
            <div className="size-7 animate-spin rounded-full border-2 border-slate-300 border-t-slate-900" />
            <p className="mt-4 text-sm font-medium text-slate-600">
              {t("auth", "checkingSession")}
            </p>
          </div>
        ) : (
          children
        )}
      </main>
    </div>
  );
}
