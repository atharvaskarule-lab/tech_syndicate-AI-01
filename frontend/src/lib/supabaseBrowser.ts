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
