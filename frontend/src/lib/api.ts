import type {
  EvalResult,
  Locale,
  ReviewerAction,
  SourceTier,
  VerificationRun,
} from "../../../contracts/types";

const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_BASE_URL || "http://127.0.0.1:8001"
).replace(/\/+$/, "");

export type StorageMode = "supabase" | "in_memory";

export interface HealthResponse {
  status: string;
  service: string;
  storage_mode: StorageMode;
  timestamp: string;
}

export interface VerifyClaimPayload {
  input_text: string;
  corpus_id?: string;
  locale?: Locale;
}

export interface DecisionPayload {
  action: ReviewerAction;
  reason?: string;
  actor?: "reviewer";
}

export interface ChatResponse {
  reply: string;
  run: VerificationRun;
  locale: Locale;
  blocked: boolean;
}

export interface ChatOptions {
  corpus_id?: string;
  locale?: Locale;
}

export interface IngestUrlPayload {
  url: string;
  corpus_id?: string;
  title?: string;
  source_tier?: SourceTier;
  effective_date?: string;
}

export interface UploadCorpusFilePayload {
  file: File;
  corpus_id: string;
  source_tier: SourceTier;
  effective_date: string;
}

export interface UploadCorpusFileResponse {
  status: string;
  storage_path: string;
  chunks_inserted: number;
  document: {
    doc_id: string;
    corpus_id: string;
    url: string;
    title: string;
    source_tier: string;
    effective_date: string;
    status: string;
    raw_text?: string;
    content_preview?: string;
    ingested_at: string;
  };
}

export interface IngestUrlResponse {
  ok: boolean;
  storage_mode: StorageMode;
  document: {
    doc_id: string;
    corpus_id: string;
    url: string;
    title: string;
    source_tier: SourceTier;
    effective_date: string;
    status: string;
    content_preview: string;
    fetch_error: string | null;
    ingested_at: string;
  };
}

export class ApiError extends Error {
  readonly status: number;
  readonly detail: unknown;

  constructor(status: number, message: string, detail?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const url = `${API_BASE_URL}${path}`;
  const isFormData =
    typeof FormData !== "undefined" && init?.body instanceof FormData;
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      headers: {
        ...(isFormData ? {} : { "Content-Type": "application/json" }),
        ...init?.headers,
      },
    });
  } catch (err) {
    const reason = err instanceof Error && err.message ? err.message : "Network error";
    throw new Error(`Unable to reach backend at ${url}: ${reason}`);
  }

  if (!response.ok) {
    let detail: unknown;
    let detailMessage = response.statusText || "Request failed";
    try {
      const rawText = await response.text();
      if (rawText) {
        try {
          detail = JSON.parse(rawText);
          if (
            detail &&
            typeof detail === "object" &&
            "detail" in detail &&
            typeof (detail as { detail: unknown }).detail === "string" &&
            (detail as { detail: string }).detail.trim()
          ) {
            detailMessage = (detail as { detail: string }).detail.trim();
          } else {
            detailMessage = rawText.trim();
          }
        } catch {
          detail = rawText;
          detailMessage = rawText.trim();
        }
      }
    } catch {
      // Keep statusText fallback when body cannot be read
    }
    throw new ApiError(
      response.status,
      `HTTP ${response.status}: ${detailMessage}`,
      detail
    );
  }

  return (await response.json()) as T;
}

export function checkHealth(): Promise<HealthResponse> {
  return request<HealthResponse>("/health", { method: "GET" });
}

export function verifyClaim(
  payload: VerifyClaimPayload
): Promise<VerificationRun> {
  return request<VerificationRun>("/api/verify", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function listRuns(limit = 50): Promise<VerificationRun[]> {
  const query = new URLSearchParams({ limit: String(limit) });
  return request<VerificationRun[]>(`/api/runs?${query.toString()}`, {
    method: "GET",
  });
}

export function getRun(runId: string): Promise<VerificationRun> {
  return request<VerificationRun>(`/api/runs/${encodeURIComponent(runId)}`, {
    method: "GET",
  });
}

export function submitDecision(
  runId: string,
  payload: DecisionPayload
): Promise<VerificationRun> {
  return request<VerificationRun>(
    `/api/runs/${encodeURIComponent(runId)}/decision`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    }
  );
}

/**
 * Send a chat message through `POST /api/chat`.
 * Accepts an optional `runId` (forwarded as `run_id`) to associate the chat
 * turn with an existing verification run context, or omit/pass empty string
 * for general chat.
 */
export function sendChat(
  runId: string | undefined,
  message: string,
  options?: ChatOptions
): Promise<ChatResponse> {
  return request<ChatResponse>("/api/chat", {
    method: "POST",
    body: JSON.stringify({
      message,
      ...(runId ? { run_id: runId } : {}),
      corpus_id: options?.corpus_id ?? "default",
      locale: options?.locale ?? "en",
    }),
  });
}

export function runEvals(): Promise<EvalResult> {
  return request<EvalResult>("/api/evals/run", { method: "POST" });
}

export function uploadCorpusFile(
  payload: UploadCorpusFilePayload
): Promise<UploadCorpusFileResponse> {
  const formData = new FormData();
  formData.append("file", payload.file, payload.file.name);
  formData.append("corpus_id", payload.corpus_id);
  formData.append("source_tier", payload.source_tier);
  formData.append("effective_date", payload.effective_date);

  return request<UploadCorpusFileResponse>("/api/corpus/upload", {
    method: "POST",
    body: formData,
  });
}

export function ingestUrl(
  payload: IngestUrlPayload
): Promise<IngestUrlResponse> {
  return request<IngestUrlResponse>("/api/corpus/ingest-url", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export type OcrLanguage = "eng" | "hin" | "mar";

export interface OcrExtractResponse {
  extracted_text: string;
  char_count: number;
  language: OcrLanguage;
  confidence: number | null;
  filename: string;
}

export function extractOcr(
  file: File,
  lang: OcrLanguage = "eng"
): Promise<OcrExtractResponse> {
  const formData = new FormData();
  formData.append("file", file, file.name);
  formData.append("lang", lang);

  return request<OcrExtractResponse>("/api/ocr/extract", {
    method: "POST",
    body: formData,
  });
}
