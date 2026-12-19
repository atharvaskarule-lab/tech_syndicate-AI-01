"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale } from "@/lib/i18n";
import {
  getSupabaseBrowserClient,
  getSupabaseConfigError,
  isSupabaseConfigured,
  setDemoSessionActive,
} from "@/lib/supabaseBrowser";

type AuthMode = "signin" | "signup";

function getSafeNextPath(): string {
  if (typeof window === "undefined") return "/";
  const raw = new URLSearchParams(window.location.search).get("next");
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) {
    return "/";
  }
  return raw;
}

export default function LoginPage() {
  const router = useRouter();
  const { t } = useLocale();

  const [mode, setMode] = useState<AuthMode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [resetLoading, setResetLoading] = useState(false);
  const [resendLoading, setResendLoading] = useState(false);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [pendingConfirmationEmail, setPendingConfirmationEmail] = useState<string | null>(null);
  const [signedInEmail, setSignedInEmail] = useState<string | null>(null);

  const configError = getSupabaseConfigError();

  useEffect(() => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;

    let mounted = true;
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!mounted) return;
        if (data.session?.user?.email) {
          setSignedInEmail(data.session.user.email);
        }
      })
      .catch(() => {
        // Ignore network errors on initial session check; Guest Reviewer remains available.
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!mounted) return;
      setSignedInEmail(session?.user?.email ?? null);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setErrorMsg(null);
    setInfoMsg(null);
    setPendingConfirmationEmail(null);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    setPendingConfirmationEmail(null);

    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setErrorMsg(configError ?? t("auth", "configErrorTitle"));
      return;
    }

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setErrorMsg("Email and password are required.");
      return;
    }

    setLoading(true);
    try {
      if (mode === "signin") {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: trimmedEmail,
          password,
        });
        if (error) {
          setErrorMsg(error.message);
          return;
        }
        if (data.session) {
          setDemoSessionActive(false);
          router.push(getSafeNextPath());
          router.refresh();
        }
      } else {
        const redirectTo = `${window.location.origin}/login`;
        const { data, error } = await supabase.auth.signUp({
          email: trimmedEmail,
          password,
          options: {
            emailRedirectTo: redirectTo,
          },
        });
        if (error) {
          setErrorMsg(error.message);
          return;
        }
        if (data.session) {
          setDemoSessionActive(false);
          router.push(getSafeNextPath());
          router.refresh();
        } else {
          // Email confirmation is required by Supabase project settings (session is null).
          setPendingConfirmationEmail(trimmedEmail);
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    setErrorMsg(null);
    setInfoMsg(null);

    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setErrorMsg(configError ?? t("auth", "configErrorTitle"));
      return;
    }

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setErrorMsg(t("auth", "emailRequiredForReset"));
      return;
    }

    setResetLoading(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(trimmedEmail, {
        redirectTo: `${window.location.origin}/login`,
      });
      if (error) {
        setErrorMsg(error.message);
        return;
      }
      setInfoMsg(t("auth", "resetSent"));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Unable to send reset email.");
    } finally {
      setResetLoading(false);
    }
  };

  const handleResendConfirmation = async () => {
    if (!pendingConfirmationEmail) return;
    setErrorMsg(null);
    setInfoMsg(null);

    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setErrorMsg(configError ?? t("auth", "configErrorTitle"));
      return;
    }

    setResendLoading(true);
    try {
      const { error } = await supabase.auth.resend({
        type: "signup",
        email: pendingConfirmationEmail,
        options: {
          emailRedirectTo: `${window.location.origin}/login`,
        },
      });
      if (error) {
        setErrorMsg(error.message);
        return;
      }
      setInfoMsg(t("auth", "confirmationResent"));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Unable to resend confirmation email.");
    } finally {
      setResendLoading(false);
    }
  };

  const handleContinueAsGuest = () => {
    setDemoSessionActive(true);
    router.push(getSafeNextPath());
  };

  return (
    <div className="mx-auto max-w-lg py-4 sm:py-8">
      <div className="mb-6">
        <p className="text-xs font-semibold uppercase tracking-widest text-slate-500">
          {t("auth", "eyebrow")}
        </p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">
          {mode === "signin" ? t("auth", "titleSignIn") : t("auth", "titleSignUp")}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          {t("auth", "subtitle")}
        </p>
      </div>

      {signedInEmail && (
        <div
          role="status"
          className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900"
        >
          <div>
            <span className="font-medium">{t("auth", "signedInAs")} </span>
            <span className="font-semibold">{signedInEmail}</span>
          </div>
          <Link
            href="/"
            className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90"
          >
            {t("auth", "goToInspector")}
          </Link>
        </div>
      )}

      {configError && (
        <div
          role="alert"
          className="mb-5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"
        >
          <p className="font-semibold">{t("auth", "configErrorTitle")}</p>
          <p className="mt-1 font-mono text-xs">{configError}</p>
          <p className="mt-2 text-xs leading-relaxed">{t("auth", "configErrorHint")}</p>
        </div>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-6">
        <div
          role="tablist"
          aria-label="Authentication mode"
          className="mb-6 grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === "signin"}
            onClick={() => switchMode("signin")}
            className={`rounded-lg px-3 py-2 text-sm font-semibold transition ${
              mode === "signin"
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            {t("auth", "tabSignIn")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "signup"}
            onClick={() => switchMode("signup")}
            className={`rounded-lg px-3 py-2 text-sm font-semibold transition ${
              mode === "signup"
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            {t("auth", "tabSignUp")}
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="auth-email"
              className="block text-xs font-semibold uppercase tracking-wide text-slate-600"
            >
              {t("auth", "emailLabel")}
            </label>
            <input
              id="auth-email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={t("auth", "emailPlaceholder")}
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
            />
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label
                htmlFor="auth-password"
                className="block text-xs font-semibold uppercase tracking-wide text-slate-600"
              >
                {t("auth", "passwordLabel")}
              </label>
              {mode === "signin" && (
                <button
                  type="button"
                  onClick={handleForgotPassword}
                  disabled={!isSupabaseConfigured || resetLoading}
                  className="text-xs font-medium text-slate-600 underline-offset-2 hover:text-slate-900 hover:underline disabled:opacity-50"
                >
                  {resetLoading ? t("auth", "sendingReset") : t("auth", "forgotPassword")}
                </button>
              )}
            </div>
            <input
              id="auth-password"
              type="password"
              autoComplete={mode === "signin" ? "current-password" : "new-password"}
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={t("auth", "passwordPlaceholder")}
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
            />
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800"
            >
              {errorMsg}
            </div>
          )}

          {infoMsg && (
            <div
              role="status"
              className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800"
            >
              {infoMsg}
            </div>
          )}

          {pendingConfirmationEmail && (
            <div
              role="status"
              className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900"
            >
              <p className="font-semibold">{t("auth", "confirmationPendingTitle")}</p>
              <p className="mt-1 leading-relaxed">{t("auth", "confirmationPendingBody")}</p>
              <p className="mt-1 font-mono text-[11px]">{pendingConfirmationEmail}</p>
              <button
                type="button"
                onClick={handleResendConfirmation}
                disabled={resendLoading}
                className="mt-2.5 inline-flex items-center rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-50 disabled:opacity-50"
              >
                {resendLoading
                  ? t("auth", "resendingConfirmation")
                  : t("auth", "resendConfirmation")}
              </button>
            </div>
          )}

          <button
            type="submit"
            disabled={!isSupabaseConfigured || loading}
            className="w-full rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loading
              ? mode === "signin"
                ? t("auth", "submittingSignIn")
                : t("auth", "submittingSignUp")
              : mode === "signin"
                ? t("auth", "submitSignIn")
                : t("auth", "submitSignUp")}
          </button>
        </form>

        <div className="my-5 flex items-center gap-3">
          <div className="h-px flex-1 bg-slate-200" />
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            {t("auth", "dividerOr")}
          </span>
          <div className="h-px flex-1 bg-slate-200" />
        </div>

        <button
          type="button"
          onClick={handleContinueAsGuest}
          className="w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-2.5 text-sm font-semibold text-slate-800 transition hover:bg-slate-100"
        >
          {t("auth", "guestButton")}
        </button>
        <p className="mt-2 text-center text-xs text-slate-500">{t("auth", "guestHint")}</p>
      </section>
    </div>
  );
}
