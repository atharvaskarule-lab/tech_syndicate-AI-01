"use client";

import { useState, type FormEvent } from "react";
import { useToast } from "@/components/ToastProvider";
import {
  extractOcr,
  ingestUrl,
  uploadCorpusFile,
  type IngestUrlPayload,
  type OcrLanguage,
} from "@/lib/api";
import { useLocale } from "@/lib/i18n";
import type { Locale, SourceTier } from "@/lib/types";

type CorpusSourceModalProps = {
  initialCorpusId: string;
  onClose: () => void;
  onSourceAdded?: (info: {
    corpusId: string;
    title: string;
    chunksInserted?: number;
  }) => void;
};

type Feedback = {
  kind: "success" | "error";
  message: string;
  keySlot?: 1 | 2 | 3;
};

const sourceTiers: SourceTier[] = ["policy", "notice", "memo", "faq"];

function getKeySlot(response: unknown): 1 | 2 | 3 | undefined {
  if (typeof response !== "object" || response === null || !("key_slot" in response)) {
    return undefined;
  }

  const keySlot = response.key_slot;
  return keySlot === 1 || keySlot === 2 || keySlot === 3 ? keySlot : undefined;
}

const ocrLanguageMap: Record<Locale, OcrLanguage> = {
  en: "eng",
  hi: "hin",
  mr: "mar",
};

export default function CorpusSourceModal({
  initialCorpusId,
  onClose,
  onSourceAdded,
}: CorpusSourceModalProps) {
  const { locale, t } = useLocale();
  const { pushToast } = useToast();
  const [activeTab, setActiveTab] = useState<"upload" | "url">("upload");
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState("");
  const [corpusId, setCorpusId] = useState(initialCorpusId);
  const [title, setTitle] = useState("");
  const [sourceTier, setSourceTier] = useState<SourceTier>("policy");
  const [effectiveDate, setEffectiveDate] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  async function handleUpload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file) {
      setFeedback({ kind: "error", message: t("sources", "fileHint") });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      const resolvedCorpusId = corpusId.trim() || "default";
      const lowerName = file.name.toLowerCase();
      const isImage =
        lowerName.endsWith(".png") ||
        lowerName.endsWith(".jpg") ||
        lowerName.endsWith(".jpeg");

      let uploadTarget = file;
      if (isImage) {
        const ocrResult = await extractOcr(
          file,
          ocrLanguageMap[locale] ?? "eng"
        );
        if (!ocrResult.extracted_text.trim()) {
          const emptyMsg = t("inspector", "ocrEmptyResult");
          setFeedback({ kind: "error", message: emptyMsg });
          pushToast(emptyMsg, "error");
          return;
        }
        const baseName = file.name.replace(/\.[^.]+$/, "") || "ocr-source";
        uploadTarget = new File([ocrResult.extracted_text], `${baseName}.txt`, {
          type: "text/plain",
        });
      }

      const result = await uploadCorpusFile({
        file: uploadTarget,
        corpus_id: resolvedCorpusId,
        source_tier: sourceTier,
        effective_date: effectiveDate,
      });
      const uploadedTitle = result.document?.title || uploadTarget.name;
      const chunksCount = result.chunks_inserted ?? 0;
      const syncedCorpusId = result.document?.corpus_id || resolvedCorpusId;
      setFeedback({
        kind: "success",
        message: `${t("sources", "successUpload")} "${uploadedTitle}" (${chunksCount} chunks indexed in ${syncedCorpusId}).`,
      });
      onSourceAdded?.({
        corpusId: syncedCorpusId,
        title: uploadedTitle,
        chunksInserted: chunksCount,
      });
    } catch (error) {
      const msg =
        error instanceof Error ? error.message : t("sources", "uploadError");
      setFeedback({
        kind: "error",
        message: msg,
      });
      pushToast(msg, "error");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUrlIngest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setFeedback(null);

    const payload: IngestUrlPayload = {
      url: url.trim(),
      corpus_id: corpusId.trim(),
      title: title.trim() || undefined,
      source_tier: sourceTier,
      effective_date: effectiveDate,
    };

    try {
      const response = await ingestUrl(payload);
      const syncedCorpusId = response.document?.corpus_id || payload.corpus_id || "default";
      const ingestedTitle = response.document?.title || payload.title || payload.url;
      setFeedback({
        kind: "success",
        message: `${t("sources", "successIngest")} "${ingestedTitle}" (${syncedCorpusId}).`,
        keySlot: getKeySlot(response),
      });
      onSourceAdded?.({
        corpusId: syncedCorpusId,
        title: ingestedTitle,
      });
    } catch (error) {
      setFeedback({
        kind: "error",
        message: error instanceof Error ? error.message : t("sources", "ingestError"),
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !submitting) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="corpus-source-title"
        className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white shadow-2xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
          <div>
            <h2 id="corpus-source-title" className="text-lg font-semibold text-slate-950">
              {t("sources", "heading")}
            </h2>
            <p className="mt-1 text-sm text-slate-500">{corpusId}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label={t("sources", "close")}
            className="rounded-md p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
          >
            <span aria-hidden="true" className="text-2xl leading-none">×</span>
          </button>
        </div>

        <div className="px-5 pt-4">
          <div role="tablist" aria-label={t("sources", "heading")} className="grid grid-cols-2 rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "upload"}
              onClick={() => {
                setActiveTab("upload");
                setFeedback(null);
              }}
              className={`rounded-md px-3 py-2 text-sm font-medium transition ${
                activeTab === "upload" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800"
              }`}
            >
              {t("sources", "uploadTab")}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "url"}
              onClick={() => {
                setActiveTab("url");
                setFeedback(null);
              }}
              className={`rounded-md px-3 py-2 text-sm font-medium transition ${
                activeTab === "url" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800"
              }`}
            >
              {t("sources", "ingestTab")}
            </button>
          </div>
        </div>

        {activeTab === "upload" ? (
          <form onSubmit={handleUpload} className="space-y-4 px-5 py-5">
            <label className="block space-y-1.5 text-sm font-medium text-slate-700">
              <span>{t("sources", "file")}</span>
              <input
                type="file"
                accept=".pdf,.docx,.txt,.md,.png,.jpg,.jpeg,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/markdown,image/png,image/jpeg"
                required
                onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-slate-700"
              />
              <span className="block text-xs font-normal text-slate-500">{t("sources", "fileHint")}</span>
            </label>

            <label className="block space-y-1.5 text-sm font-medium text-slate-700">
              <span>{t("sources", "corpusId")}</span>
              <input
                value={corpusId}
                onChange={(event) => setCorpusId(event.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-500 focus:ring-2 focus:ring-slate-100"
              />
            </label>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block space-y-1.5 text-sm font-medium text-slate-700">
                <span>{t("sources", "sourceTier")}</span>
                <select
                  value={sourceTier}
                  onChange={(event) => setSourceTier(event.target.value as SourceTier)}
                  required
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-500 focus:ring-2 focus:ring-slate-100"
                >
                  {sourceTiers.map((tier) => <option key={tier} value={tier}>{tier}</option>)}
                </select>
              </label>
              <label className="block space-y-1.5 text-sm font-medium text-slate-700">
                <span>{t("sources", "effectiveDate")}</span>
                <input
                  type="date"
                  value={effectiveDate}
                  onChange={(event) => setEffectiveDate(event.target.value)}
                  required
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-500 focus:ring-2 focus:ring-slate-100"
                />
              </label>
            </div>

            {feedback && (
              <div
                role={feedback.kind === "error" ? "alert" : "status"}
                className={`rounded-lg px-3 py-2.5 text-sm ${
                  feedback.kind === "success" ? "bg-emerald-50 text-emerald-800" : "bg-rose-50 text-rose-800"
                }`}
              >
                <p>{feedback.message}</p>
                {feedback.kind === "success" && (
                  <button
                    type="button"
                    onClick={onClose}
                    className="mt-2 inline-flex items-center rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-800"
                  >
                    {t("sources", "verifyAgainstDoc")}
                  </button>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-700 disabled:cursor-wait disabled:opacity-60"
            >
              {submitting ? t("sources", "uploading") : t("sources", "uploadSubmit")}
            </button>
          </form>
        ) : (
          <form onSubmit={handleUrlIngest} className="space-y-4 px-5 py-5">
            <label className="block space-y-1.5 text-sm font-medium text-slate-700">
              <span>{t("sources", "url")}</span>
              <input
                type="url"
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                required
                placeholder="https://example.com/policy"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-500 focus:ring-2 focus:ring-slate-100"
              />
            </label>

            <label className="block space-y-1.5 text-sm font-medium text-slate-700">
              <span>{t("sources", "corpusId")}</span>
              <input
                value={corpusId}
                onChange={(event) => setCorpusId(event.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-500 focus:ring-2 focus:ring-slate-100"
              />
            </label>

            <label className="block space-y-1.5 text-sm font-medium text-slate-700">
              <span>{t("sources", "title")}</span>
              <input
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-500 focus:ring-2 focus:ring-slate-100"
              />
            </label>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block space-y-1.5 text-sm font-medium text-slate-700">
                <span>{t("sources", "sourceTier")}</span>
                <select
                  value={sourceTier}
                  onChange={(event) => setSourceTier(event.target.value as SourceTier)}
                  required
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-500 focus:ring-2 focus:ring-slate-100"
                >
                  {sourceTiers.map((tier) => <option key={tier} value={tier}>{tier}</option>)}
                </select>
              </label>
              <label className="block space-y-1.5 text-sm font-medium text-slate-700">
                <span>{t("sources", "effectiveDate")}</span>
                <input
                  type="date"
                  value={effectiveDate}
                  onChange={(event) => setEffectiveDate(event.target.value)}
                  required
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-500 focus:ring-2 focus:ring-slate-100"
                />
              </label>
            </div>

            {feedback && (
              <div role={feedback.kind === "error" ? "alert" : "status"} className={`rounded-lg px-3 py-2 text-sm ${
                feedback.kind === "success" ? "bg-emerald-50 text-emerald-800" : "bg-rose-50 text-rose-800"
              }`}>
                <p>{feedback.message}</p>
                {feedback.keySlot && (
                  <p className="mt-1 font-semibold">
                    {t("sources", "keySlot")}: {feedback.keySlot}
                  </p>
                )}
                {feedback.kind === "success" && (
                  <button
                    type="button"
                    onClick={onClose}
                    className="mt-2 inline-flex items-center rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-800"
                  >
                    {t("sources", "verifyAgainstDoc")}
                  </button>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-700 disabled:cursor-wait disabled:opacity-60"
            >
              {submitting ? t("sources", "ingesting") : t("sources", "ingestSubmit")}
            </button>
          </form>
        )}
      </section>
    </div>
  );
}
