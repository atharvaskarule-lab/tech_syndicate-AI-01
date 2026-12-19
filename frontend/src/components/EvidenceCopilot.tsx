"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { ApiError, sendChat, type ChatResponse } from "@/lib/api";
import { useLocale } from "@/lib/i18n";
import type { ClaimStatus, EvidenceSpan } from "@/lib/types";

interface EvidenceCopilotProps {
  open: boolean;
  onClose: () => void;
  runId: string;
  corpusId?: string;
  overallStatus?: ClaimStatus;
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  response?: ChatResponse;
  error?: boolean;
}

const statusStyles: Record<ClaimStatus, string> = {
  VERIFIED: "border-emerald-200 bg-emerald-50 text-emerald-700",
  PARTLY_SUPPORTED: "border-amber-200 bg-amber-50 text-amber-800",
  CONTRADICTED: "border-rose-200 bg-rose-50 text-rose-700",
  OUTDATED: "border-orange-200 bg-orange-50 text-orange-800",
  UNADDRESSED: "border-slate-200 bg-slate-100 text-slate-700",
  QUARANTINED: "border-violet-200 bg-violet-50 text-violet-700",
};

function collectSpans(response?: ChatResponse): EvidenceSpan[] {
  if (!response) return [];
  const seen = new Set<string>();
  const spans: EvidenceSpan[] = [];
  for (const claim of response.run.claims) {
    for (const span of claim.evidence_spans) {
      const key = `${span.doc_id}:${span.quote}`;
      if (!seen.has(key)) {
        seen.add(key);
        spans.push(span);
      }
    }
  }
  return spans;
}

export default function EvidenceCopilot({
  open,
  onClose,
  runId,
  corpusId = "default",
  overallStatus,
}: EvidenceCopilotProps) {
  const { locale, t } = useLocale();
  const titleId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);

  const starterPrompts = [
    t("copilot", "q1"),
    t("copilot", "q2"),
    t("copilot", "q3"),
  ];

  useEffect(() => {
    setMessages([]);
    setInput("");
  }, [runId]);

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    const focusTimer = window.setTimeout(() => inputRef.current?.focus(), 50);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener("keydown", onKeyDown);
      previousFocusRef.current?.focus();
    };
  }, [open, onClose]);

  useEffect(() => {
    if (open) {
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, sending, open]);

  if (!open) return null;

  async function submitPrompt(promptText: string) {
    const trimmed = promptText.trim();
    if (!trimmed || sending) return;

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      role: "user",
      content: trimmed,
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setSending(true);

    try {
      const response = await sendChat(runId, trimmed, {
        corpus_id: corpusId,
        locale,
      });
      setMessages((prev) => [
        ...prev,
        {
          id: `assistant-${Date.now()}`,
          role: "assistant",
          content: response.reply,
          response,
        },
      ]);
    } catch (err) {
      const message =
        err instanceof ApiError ? err.message : t("copilot", "backendError");
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: "assistant",
          content: message,
          error: true,
        },
      ]);
    } finally {
      setSending(false);
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void submitPrompt(input);
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="fixed inset-0 bg-slate-900/35 backdrop-blur-[1px]"
        aria-hidden="true"
        onClick={onClose}
      />

      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-2xl"
      >
        <header className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="inline-flex size-6 items-center justify-center rounded-md bg-slate-900 text-xs font-bold text-white">
                E
              </span>
              <h2 id={titleId} className="text-base font-semibold text-slate-900">
                {t("copilot", "title")}
              </h2>
              <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                {t("copilot", "readOnly")}
              </span>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="font-mono">run {runId.slice(0, 8)}</span>
              <span>·</span>
              <span className="font-mono">{corpusId}</span>
              {overallStatus && (
                <span
                  className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${statusStyles[overallStatus]}`}
                >
                  {t("status", overallStatus)} ({overallStatus})
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={t("copilot", "close")}
            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
          >
            {t("copilot", "close")}
          </button>
        </header>

        <div className="border-b border-slate-100 bg-slate-50/70 px-5 py-2.5 text-xs text-slate-600">
          {t("copilot", "banner")}
        </div>

        <div
          className="flex-1 space-y-4 overflow-y-auto px-5 py-4"
          aria-live="polite"
        >
          {messages.length === 0 ? (
            <div className="space-y-4 py-4">
              <p className="text-sm leading-6 text-slate-600">
                {t("copilot", "emptyState")}
              </p>
              <div className="space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                  {t("copilot", "suggestedQuestions")}
                </p>
                {starterPrompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void submitPrompt(prompt)}
                    className="block w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-left text-sm text-slate-700 transition hover:border-slate-300 hover:bg-slate-50"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              if (msg.role === "user") {
                return (
                  <div key={msg.id} className="flex justify-end">
                    <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-slate-900 px-4 py-2.5 text-sm leading-5 text-white">
                      {msg.content}
                    </div>
                  </div>
                );
              }

              const spans = collectSpans(msg.response);
              return (
                <div key={msg.id} className="flex justify-start">
                  <div
                    className={`w-full rounded-2xl rounded-bl-sm border px-4 py-3 text-sm ${
                      msg.error
                        ? "border-rose-200 bg-rose-50 text-rose-800"
                        : "border-slate-200 bg-slate-50 text-slate-800"
                    }`}
                  >
                    {msg.response && (
                      <div className="mb-2 flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${statusStyles[msg.response.run.overall_status]}`}
                        >
                          {t("status", msg.response.run.overall_status)} ({msg.response.run.overall_status})
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                            msg.response.blocked
                              ? "bg-rose-100 text-rose-700"
                              : "bg-emerald-100 text-emerald-700"
                          }`}
                        >
                          {msg.response.blocked
                            ? t("copilot", "blockedByGate")
                            : t("copilot", "gatePassed")}
                        </span>
                      </div>
                    )}

                    <p className="leading-6">{msg.content}</p>

                    {spans.length > 0 && (
                      <div className="mt-3 space-y-2 border-t border-slate-200/80 pt-2.5">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                          {t("copilot", "citations")} ({spans.length})
                        </p>
                        {spans.map((span, idx) => (
                          <div
                            key={`${span.doc_id}-${idx}`}
                            className={`rounded-lg border px-2.5 py-2 text-xs ${
                              span.is_quarantined
                                ? "border-violet-300 bg-violet-50 text-violet-900"
                                : "border-slate-200 bg-white text-slate-700"
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                              <span className="font-semibold">{span.doc_title}</span>
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] uppercase text-slate-600">
                                {span.source_tier}
                              </span>
                            </div>
                            <p className="mt-1 italic leading-5">&ldquo;{span.quote}&rdquo;</p>
                            <div className="mt-1 flex flex-wrap items-center gap-2 text-[10px] text-slate-500">
                              <span>
                                {t("copilot", "effective")} {span.effective_date}
                              </span>
                              {span.is_quarantined && (
                                <span className="font-semibold text-violet-700">
                                  {t("copilot", "quarantinedSource")}
                                </span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}

          {sending && (
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span className="size-2 animate-pulse rounded-full bg-slate-400" />
              {t("copilot", "checking")}
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        <form
          onSubmit={handleSubmit}
          className="border-t border-slate-200 bg-white p-4"
        >
          <div className="flex gap-2">
            <label htmlFor={`${titleId}-input`} className="sr-only">
              {t("copilot", "inputPlaceholder")}
            </label>
            <input
              id={`${titleId}-input`}
              ref={inputRef}
              type="text"
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder={t("copilot", "inputPlaceholder")}
              disabled={sending}
              className="flex-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none disabled:bg-slate-50"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              {t("copilot", "send")}
            </button>
          </div>
        </form>
      </aside>
    </div>
  );
}
