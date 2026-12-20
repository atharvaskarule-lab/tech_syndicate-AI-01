"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useTheme, type ThemeMode } from "@/components/ThemeProvider";
import { useLocale } from "@/lib/i18n";
import {
  AUTH_STATE_EVENT,
  getSupabaseBrowserClient,
  getSupabaseConfigError,
  isDemoSessionActive,
} from "@/lib/supabaseBrowser";
import type { Locale } from "@/lib/types";

type ProfileThemePref = "light" | "dark" | "auto" | "hc";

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

export default function ProfilePage() {
  const { locale, setLocale, t } = useLocale();
  const { mode, setMode } = useTheme();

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

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!userId) return;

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
          preferred_locale: preferredLocale,
          preferred_theme: preferredTheme,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "id" }
      );

      if (error) {
        setErrorMsg(`${t("profile", "saveError")} (${error.message})`);
        return;
      }

      setLocale(preferredLocale);
      setMode(toThemeMode(preferredTheme));
      setStatusMsg(t("profile", "saveSuccess"));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t("profile", "saveError"));
    } finally {
      setSaving(false);
    }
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
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t("profile", "saveError"));
    } finally {
      setResetLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6">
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

      {loading ? (
        <div
          role="status"
          className="flex min-h-[220px] items-center justify-center rounded-2xl border border-slate-200 bg-white p-8"
        >
          <div className="flex items-center gap-3 text-sm font-medium text-slate-600">
            <span className="size-5 animate-spin rounded-full border-2 border-slate-300 border-t-slate-900" />
            <span>{t("profile", "loading")}</span>
          </div>
        </div>
      ) : (
        <>
          <section className="rounded-2xl border border-slate-200 bg-white p-6">
            <form onSubmit={handleSave} className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500">
                    {t("profile", "emailLabel")}
                  </label>
                  <p className="mt-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 font-mono text-xs text-slate-700">
                    {userEmail ?? t("auth", "guestBadge")}
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="profile-role"
                    className="block text-xs font-semibold uppercase tracking-wide text-slate-500"
                  >
                    {t("profile", "roleLabel")}
                  </label>
                  <input
                    id="profile-role"
                    type="text"
                    value={roleLabel}
                    disabled={isReadOnly}
                    onChange={(e) => setRoleLabel(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 disabled:cursor-not-allowed disabled:opacity-60"
                  />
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

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="profile-locale"
                    className="block text-xs font-semibold uppercase tracking-wide text-slate-500"
                  >
                    {t("profile", "preferredLocaleLabel")}
                  </label>
                  <select
                    id="profile-locale"
                    value={preferredLocale}
                    disabled={isReadOnly}
                    onChange={(e) => setPreferredLocale(e.target.value as Locale)}
                    className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-900 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <option value="en">English (EN)</option>
                    <option value="hi">हिन्दी (HI)</option>
                    <option value="mr">मराठी (MR)</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="profile-theme"
                    className="block text-xs font-semibold uppercase tracking-wide text-slate-500"
                  >
                    {t("profile", "preferredThemeLabel")}
                  </label>
                  <select
                    id="profile-theme"
                    value={preferredTheme}
                    disabled={isReadOnly}
                    onChange={(e) => setPreferredTheme(e.target.value as ProfileThemePref)}
                    className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-900 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <option value="light">{t("profile", "themeLight")}</option>
                    <option value="dark">{t("profile", "themeDark")}</option>
                    <option value="auto">{t("profile", "themeAuto")}</option>
                    <option value="hc">{t("profile", "themeHc")}</option>
                  </select>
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
      )}
    </div>
  );
}
