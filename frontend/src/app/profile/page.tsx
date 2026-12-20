"use client";

import { Suspense, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useTheme, type ThemeMode } from "@/components/ThemeProvider";
import { useToast } from "@/components/ToastProvider";
import { useLocale } from "@/lib/i18n";
import {
  AUTH_STATE_EVENT,
  getSupabaseBrowserClient,
  getSupabaseConfigError,
  isDemoSessionActive,
} from "@/lib/supabaseBrowser";
import type { Locale } from "@/lib/types";

type ProfileThemePref = "light" | "dark" | "auto" | "hc";
type ProfileTab = "profile" | "settings" | "faq";

function toThemeMode(pref: ProfileThemePref): ThemeMode {
  if (pref === "auto") return "system";
  if (pref === "hc") return "contrast";
  return pref;
}

function toProfileThemePref(mode: ThemeMode): ProfileThemePref {
  if (mode === "system") return "auto";
  if (mode === "contrast") return "hc";
  return mode;
}

function normalizeThemePref(value: unknown, fallback: ProfileThemePref): ProfileThemePref {
  if (value === "light" || value === "dark" || value === "auto" || value === "hc") {
    return value;
  }
  if (value === "system") return "auto";
  if (value === "contrast") return "hc";
  return fallback;
}

function normalizeLocale(value: unknown, fallback: Locale): Locale {
  if (value === "en" || value === "hi" || value === "mr") {
    return value;
  }
  return fallback;
}

function normalizeTab(value: string | null): ProfileTab {
  if (value === "settings" || value === "faq") return value;
  return "profile";
}

function ProfileHubContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const activeTab = normalizeTab(searchParams.get("tab"));

  const { locale, setLocale, t } = useLocale();
  const { mode, setMode } = useTheme();
  const { pushToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [resetLoading, setResetLoading] = useState(false);

  const [userId, setUserId] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [demoMode, setDemoMode] = useState(false);

  const [displayName, setDisplayName] = useState("");
  const [roleLabel, setRoleLabel] = useState("Reviewer");
  const [orgName, setOrgName] = useState("");
  const [preferredLocale, setPreferredLocale] = useState<Locale>(locale);
  const [preferredTheme, setPreferredTheme] = useState<ProfileThemePref>(() =>
    toProfileThemePref(mode)
  );

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [faqSearch, setFaqSearch] = useState("");

  const configError = getSupabaseConfigError();

  useEffect(() => {
    let mounted = true;

    async function hydrateProfile() {
      setLoading(true);
      setErrorMsg(null);
      const demo = isDemoSessionActive();
      const supabase = getSupabaseBrowserClient();

      if (!supabase) {
        if (!mounted) return;
        setDemoMode(demo);
        setLoading(false);
        return;
      }

      try {
        const { data: sessionData } = await supabase.auth.getSession();
        if (!mounted) return;

        const user = sessionData.session?.user ?? null;
        if (!user) {
          setUserId(null);
          setUserEmail(null);
          setDemoMode(demo);
          setLoading(false);
          return;
        }

        setUserId(user.id);
        setUserEmail(user.email ?? null);
        setDemoMode(false);

        const { data: profileRow, error: profileError } = await supabase
          .from("profiles")
          .select("display_name, role_label, org_name, preferred_locale, preferred_theme")
          .eq("id", user.id)
          .maybeSingle();

        if (!mounted) return;

        if (profileError) {
          setErrorMsg(`${t("profile", "loadError")} (${profileError.message})`);
        } else if (profileRow) {
          const nextLocale = normalizeLocale(profileRow.preferred_locale, locale);
          const nextTheme = normalizeThemePref(
            profileRow.preferred_theme,
            toProfileThemePref(mode)
          );
          setDisplayName(profileRow.display_name ?? "");
          setRoleLabel(profileRow.role_label || "Reviewer");
          setOrgName(profileRow.org_name ?? "");
          setPreferredLocale(nextLocale);
          setPreferredTheme(nextTheme);
          setLocale(nextLocale);
          setMode(toThemeMode(nextTheme));
        }
      } catch (err) {
        if (!mounted) return;
        setErrorMsg(err instanceof Error ? err.message : t("profile", "loadError"));
      } finally {
        if (mounted) setLoading(false);
      }
    }

    void hydrateProfile();

    const onAuthChange = () => {
      void hydrateProfile();
    };
    window.addEventListener(AUTH_STATE_EVENT, onAuthChange);

    return () => {
      mounted = false;
      window.removeEventListener(AUTH_STATE_EVENT, onAuthChange);
    };
    // Intentionally run on mount and auth change event.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const isReadOnly = !userId;

  const switchTab = (nextTab: ProfileTab) => {
    setErrorMsg(null);
    setStatusMsg(null);
    router.replace(nextTab === "profile" ? "/profile" : `/profile?tab=${nextTab}`);
  };

  const persistProfile = async (
    nextLocale: Locale = preferredLocale,
    nextTheme: ProfileThemePref = preferredTheme
  ) => {
    if (!userId) {
      setLocale(nextLocale);
      setMode(toThemeMode(nextTheme));
      return;
    }

    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setErrorMsg(configError ?? t("profile", "configErrorTitle"));
      return;
    }

    setSaving(true);
    setErrorMsg(null);
    setStatusMsg(null);

    try {
      const { error } = await supabase.from("profiles").upsert(
        {
          id: userId,
          display_name: displayName.trim(),
          role_label: roleLabel.trim() || "Reviewer",
          org_name: orgName.trim(),
          preferred_locale: nextLocale,
          preferred_theme: nextTheme,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "id" }
      );

      if (error) {
        setErrorMsg(`${t("profile", "saveError")} (${error.message})`);
        return;
      }

      setLocale(nextLocale);
      setMode(toThemeMode(nextTheme));
      setStatusMsg(t("profile", "saveSuccess"));
      pushToast(t("profile", "saveSuccess"), "success");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t("profile", "saveError"));
    } finally {
      setSaving(false);
    }
  };

  const handleSaveProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await persistProfile(preferredLocale, preferredTheme);
  };

  const handleSaveSettings = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await persistProfile(preferredLocale, preferredTheme);
  };

  const handleResetPassword = async () => {
    if (!userEmail) return;
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setErrorMsg(configError ?? t("profile", "configErrorTitle"));
      return;
    }

    setResetLoading(true);
    setErrorMsg(null);
    setStatusMsg(null);

    try {
      const { error } = await supabase.auth.resetPasswordForEmail(userEmail, {
        redirectTo: `${window.location.origin}/login`,
      });
      if (error) {
        setErrorMsg(error.message);
        return;
      }
      setStatusMsg(t("profile", "resetPasswordSuccess"));
      pushToast(t("profile", "resetPasswordSuccess"), "success");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t("profile", "saveError"));
    } finally {
      setResetLoading(false);
    }
  };

  const faqItems = [
    { q: t("profile", "faqQ1"), a: t("profile", "faqA1") },
    { q: t("profile", "faqQ2"), a: t("profile", "faqA2") },
    { q: t("profile", "faqQ3"), a: t("profile", "faqA3") },
    { q: t("profile", "faqQ4"), a: t("profile", "faqA4") },
    { q: t("profile", "faqQ5"), a: t("profile", "faqA5") },
  ];

  const normalizedFaqQuery = faqSearch.trim().toLocaleLowerCase();
  const filteredFaqItems = normalizedFaqQuery
    ? faqItems.filter(
        (item) =>
          item.q.toLocaleLowerCase().includes(normalizedFaqQuery) ||
          item.a.toLocaleLowerCase().includes(normalizedFaqQuery)
      )
    : faqItems;

  const profileInitials = (() => {
    if (displayName.trim()) {
      const parts = displayName.trim().split(/\s+/);
      return parts.length >= 2
        ? `${parts[0][0]}${parts[1][0]}`.toUpperCase()
        : parts[0].slice(0, 2).toUpperCase();
    }
    if (userEmail) {
      return userEmail.slice(0, 2).toUpperCase();
    }
    return "GR";
  })();

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">
          {t("profile", "eyebrow")}
        </p>
        <h1 className="mt-1.5 text-3xl font-bold tracking-tight text-slate-950">
          {t("profile", "title")}
        </h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          {t("profile", "subtitle")}
        </p>
      </div>

      <div
        role="tablist"
        aria-label={t("profile", "title")}
        className="inline-flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-white p-1"
      >
        {(
          [
            { id: "profile", label: t("profile", "tabProfile") },
            { id: "settings", label: t("profile", "tabSettings") },
            { id: "faq", label: t("profile", "tabFaq") },
          ] as const
        ).map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => switchTab(tab.id)}
              className={`rounded-lg px-4 py-2 text-xs font-semibold transition ${
                active
                  ? "bg-slate-900 text-white"
                  : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {configError && (
        <div
          role="alert"
          className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"
        >
          <p className="font-semibold">{t("profile", "configErrorTitle")}</p>
          <p className="mt-1 font-mono text-xs">{configError}</p>
        </div>
      )}

      {!loading && demoMode && !userId && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900"
        >
          <div className="max-w-md space-y-1">
            <p className="font-semibold">{t("profile", "guestBannerTitle")}</p>
            <p className="text-xs leading-relaxed">{t("profile", "guestBannerBody")}</p>
          </div>
          <Link
            href="/login?next=%2Fprofile"
            className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:opacity-90"
          >
            {t("profile", "signInToSave")}
          </Link>
        </div>
      )}

      {loading && activeTab !== "faq" ? (
        <div
          role="status"
          className="flex min-h-[220px] items-center justify-center rounded-2xl border border-slate-200 bg-white p-8"
        >
          <div className="flex items-center gap-3 text-sm font-medium text-slate-600">
            <span className="size-5 animate-spin rounded-full border-2 border-slate-300 border-t-slate-900" />
            <span>{t("profile", "loading")}</span>
          </div>
        </div>
      ) : activeTab === "profile" ? (
        <>
          <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-6">
            <div className="flex items-center gap-4">
              <div
                className={`flex size-14 shrink-0 items-center justify-center rounded-2xl text-lg font-bold ${
                  userId
                    ? "bg-slate-900 text-white"
                    : "border border-amber-200 bg-amber-50 text-amber-800"
                }`}
              >
                {profileInitials}
              </div>
              <div className="min-w-0">
                <h2 className="truncate text-lg font-bold text-slate-950">
                  {displayName.trim() ||
                    (userEmail ? userEmail.split("@")[0] : t("auth", "guestBadge"))}
                </h2>
                <p className="truncate font-mono text-xs text-slate-500">
                  {userEmail ?? t("auth", "guestDemoLabel")}
                </p>
              </div>
            </div>
            <span
              className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold ${
                userId
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border-amber-200 bg-amber-50 text-amber-800"
              }`}
            >
              {userId ? roleLabel : t("auth", "guestDemoLabel")}
            </span>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-6">
            <form onSubmit={handleSaveProfile} className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <span className="block text-xs font-semibold uppercase tracking-wide text-slate-500">
                    {t("profile", "emailLabel")}
                  </span>
                  <p className="mt-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 font-mono text-xs text-slate-700">
                    {userEmail ?? t("auth", "guestBadge")}
                  </p>
                </div>

                <div>
                  <span className="block text-xs font-semibold uppercase tracking-wide text-slate-500">
                    {t("profile", "roleLabel")}
                  </span>
                  <p className="mt-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-semibold text-slate-700">
                    {userId ? roleLabel : t("auth", "guestBadge")}
                  </p>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="profile-display-name"
                    className="block text-xs font-semibold uppercase tracking-wide text-slate-500"
                  >
                    {t("profile", "displayNameLabel")}
                  </label>
                  <input
                    id="profile-display-name"
                    type="text"
                    value={displayName}
                    disabled={isReadOnly}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder={t("profile", "displayNamePlaceholder")}
                    className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 disabled:cursor-not-allowed disabled:opacity-60"
                  />
                </div>

                <div>
                  <label
                    htmlFor="profile-org-name"
                    className="block text-xs font-semibold uppercase tracking-wide text-slate-500"
                  >
                    {t("profile", "orgNameLabel")}
                  </label>
                  <input
                    id="profile-org-name"
                    type="text"
                    value={orgName}
                    disabled={isReadOnly}
                    onChange={(e) => setOrgName(e.target.value)}
                    placeholder={t("profile", "orgNamePlaceholder")}
                    className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 disabled:cursor-not-allowed disabled:opacity-60"
                  />
                </div>
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800"
                >
                  {errorMsg}
                </div>
              )}

              {statusMsg && (
                <div
                  role="status"
                  className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800"
                >
                  {statusMsg}
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={isReadOnly || saving}
                  className="rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {saving ? t("profile", "savingButton") : t("profile", "saveButton")}
                </button>
              </div>
            </form>
          </section>

          <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-6">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                {t("profile", "passwordSectionTitle")}
              </h2>
              <p className="mt-1 text-xs text-slate-600">
                {t("profile", "passwordSectionBody")}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleResetPassword()}
              disabled={isReadOnly || !userEmail || resetLoading}
              className="rounded-xl border border-slate-300 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {resetLoading
                ? t("profile", "sendingReset")
                : t("profile", "resetPasswordButton")}
            </button>
          </section>
        </>
      ) : activeTab === "settings" ? (
        <div className="space-y-6">
          <section className="rounded-2xl border border-slate-200 bg-white p-6">
            <h2 className="text-base font-semibold text-slate-950">
              {t("profile", "settingsTitle")}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">
              {t("profile", "settingsSubtitle")}
            </p>

            <form onSubmit={handleSaveSettings} className="mt-5 space-y-5">
              <div className="grid gap-5 sm:grid-cols-2">
                <div>
                  <span className="block text-xs font-semibold uppercase tracking-wide text-slate-500">
                    {t("profile", "preferredLocaleLabel")}
                  </span>
                  <div
                    role="group"
                    aria-label={t("profile", "preferredLocaleLabel")}
                    className="mt-2 grid grid-cols-3 gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-1"
                  >
                    {(
                      [
                        { value: "en", label: "EN" },
                        { value: "hi", label: "हिं" },
                        { value: "mr", label: "मर" },
                      ] as const
                    ).map((opt) => {
                      const active = preferredLocale === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => {
                            setPreferredLocale(opt.value);
                            setLocale(opt.value);
                          }}
                          aria-pressed={active}
                          className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${
                            active
                              ? "bg-slate-900 text-white"
                              : "text-slate-600 hover:bg-white hover:text-slate-900"
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <span className="block text-xs font-semibold uppercase tracking-wide text-slate-500">
                    {t("profile", "preferredThemeLabel")}
                  </span>
                  <div
                    role="group"
                    aria-label={t("profile", "preferredThemeLabel")}
                    className="mt-2 grid grid-cols-4 gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1"
                  >
                    {(
                      [
                        { value: "light", label: t("profile", "themeLight") },
                        { value: "dark", label: t("profile", "themeDark") },
                        { value: "auto", label: "Auto" },
                        { value: "hc", label: "HC" },
                      ] as const
                    ).map((opt) => {
                      const active = preferredTheme === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => {
                            setPreferredTheme(opt.value);
                            setMode(toThemeMode(opt.value));
                          }}
                          aria-pressed={active}
                          className={`rounded-lg px-2 py-2 text-xs font-semibold transition ${
                            active
                              ? "bg-slate-900 text-white"
                              : "text-slate-600 hover:bg-white hover:text-slate-900"
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800"
                >
                  {errorMsg}
                </div>
              )}

              {statusMsg && (
                <div
                  role="status"
                  className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800"
                >
                  {statusMsg}
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={isReadOnly || saving}
                  className="rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {saving ? t("profile", "savingButton") : t("profile", "savePreferences")}
                </button>
              </div>
            </form>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-6">
            <h2 className="text-sm font-semibold text-slate-950">
              {t("profile", "shortcutsTitle")}
            </h2>
            <dl className="mt-4 divide-y divide-slate-100 text-sm">
              <div className="flex items-center justify-between gap-4 py-2.5">
                <dt className="text-slate-600">{t("profile", "shortcutVerify")}</dt>
                <dd className="shrink-0 font-mono text-xs font-semibold text-slate-900">
                  <kbd className="rounded border border-slate-300 bg-slate-50 px-2 py-1">
                    Ctrl / Cmd + Enter
                  </kbd>
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 py-2.5">
                <dt className="text-slate-600">{t("profile", "shortcutCloseModal")}</dt>
                <dd className="shrink-0 font-mono text-xs font-semibold text-slate-900">
                  <kbd className="rounded border border-slate-300 bg-slate-50 px-2 py-1">
                    Esc
                  </kbd>
                </dd>
              </div>
            </dl>
          </section>
        </div>
      ) : (
        <section className="rounded-2xl border border-slate-200 bg-white p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-950">
                {t("profile", "faqTitle")}
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                {t("profile", "faqSubtitle")}
              </p>
            </div>
            <label className="relative block w-full sm:w-64">
              <span className="sr-only">{t("profile", "faqSearchPlaceholder")}</span>
              <input
                type="search"
                value={faqSearch}
                onChange={(e) => setFaqSearch(e.target.value)}
                placeholder={t("profile", "faqSearchPlaceholder")}
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
              />
            </label>
          </div>

          <div className="mt-5 divide-y divide-slate-100">
            {filteredFaqItems.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500">
                {t("profile", "faqNoResults")}
              </p>
            ) : (
              filteredFaqItems.map((item, idx) => (
                <details
                  key={item.q}
                  className="group py-3.5"
                  open={idx === 0 || Boolean(normalizedFaqQuery)}
                >
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-sm font-semibold text-slate-900">
                    <span>{item.q}</span>
                    <span
                      aria-hidden="true"
                      className="shrink-0 text-xs text-slate-400 transition group-open:rotate-180"
                    >
                      ▾
                    </span>
                  </summary>
                  <p className="mt-2.5 text-sm leading-relaxed text-slate-600">
                    {item.a}
                  </p>
                </details>
              ))
            )}
          </div>
        </section>
      )}
    </div>
  );
}

export default function ProfilePage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-3xl rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Loading…
        </div>
      }
    >
      <ProfileHubContent />
    </Suspense>
  );
}
