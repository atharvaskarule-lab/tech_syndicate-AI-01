"use client";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export const DEMO_SESSION_STORAGE_KEY = "truthengine_demo_session_v1";
export const AUTH_STATE_EVENT = "truthengine-auth-change";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? "";
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ?? "";

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export function getSupabaseConfigError(): string | null {
  const missing: string[] = [];
  if (!supabaseUrl) missing.push("NEXT_PUBLIC_SUPABASE_URL");
  if (!supabaseAnonKey) missing.push("NEXT_PUBLIC_SUPABASE_ANON_KEY");
  if (missing.length === 0) return null;
  return `Missing Supabase environment configuration: ${missing.join(", ")}.`;
}

let browserClient: SupabaseClient | null = null;

export function getSupabaseBrowserClient(): SupabaseClient | null {
  if (!isSupabaseConfigured) {
    return null;
  }
  if (!browserClient) {
    browserClient = createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return browserClient;
}

export function isDemoSessionActive(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(DEMO_SESSION_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

export function setDemoSessionActive(active: boolean): void {
  if (typeof window === "undefined") return;
  try {
    if (active) {
      window.localStorage.setItem(DEMO_SESSION_STORAGE_KEY, "true");
    } else {
      window.localStorage.removeItem(DEMO_SESSION_STORAGE_KEY);
    }
    window.dispatchEvent(new Event(AUTH_STATE_EVENT));
  } catch {
    // Ignore storage access errors in restricted browser contexts.
  }
}

export const MY_RUNS_STORAGE_KEY = "truthengine_my_runs_v1";

export async function getActiveReviewerLabel(): Promise<string> {
  const supabase = getSupabaseBrowserClient();
  if (supabase) {
    try {
      const { data } = await supabase.auth.getSession();
      const user = data.session?.user;
      if (user?.email) return user.email;
      if (user?.id) return user.id;
    } catch {
      // Fall back to guest-reviewer label when session check fails.
    }
  }
  return "guest-reviewer";
}

export function getMyRunIds(reviewerLabel: string): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(MY_RUNS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const list = parsed?.[reviewerLabel];
    return Array.isArray(list)
      ? list.filter((item): item is string => typeof item === "string")
      : [];
  } catch {
    return [];
  }
}

export function recordMyRunId(reviewerLabel: string, runId: string): void {
  if (typeof window === "undefined" || !runId) return;
  try {
    const raw = window.localStorage.getItem(MY_RUNS_STORAGE_KEY);
    const parsed: Record<string, string[]> =
      raw && typeof JSON.parse(raw) === "object" ? JSON.parse(raw) : {};
    const existing = Array.isArray(parsed[reviewerLabel])
      ? parsed[reviewerLabel]
      : [];
    if (!existing.includes(runId)) {
      parsed[reviewerLabel] = [runId, ...existing].slice(0, 200);
      window.localStorage.setItem(MY_RUNS_STORAGE_KEY, JSON.stringify(parsed));
    }
  } catch {
    // Ignore storage errors.
  }
}
