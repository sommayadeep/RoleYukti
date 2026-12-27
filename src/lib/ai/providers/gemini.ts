import { parseAndValidateResumeOutput } from "../schemas.ts";
import type { AIProvider, ProviderResult } from "../types";

export const DEFAULT_GEMINI_MODEL = "gemini-3.1-flash-lite";

/**
 * Google Gemini provider adapter using structured JSON responseMimeType.
 */
export class GeminiProvider implements AIProvider {
  readonly name = "gemini" as const;
  readonly model: string;
  private readonly apiKey: string | undefined;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options?: {
    apiKey?: string;
    model?: string;
    timeoutMs?: number;
    fetchImpl?: typeof fetch;
  }) {
    this.apiKey = options?.apiKey ?? process.env.GEMINI_API_KEY;
    this.model = options?.model ?? process.env.GEMINI_MODEL ?? "gemini-3.1-flash-lite";
    this.timeoutMs = options?.timeoutMs ?? (Number(process.env.AI_REQUEST_TIMEOUT_MS) || 45000);
    this.fetchImpl = options?.fetchImpl ?? fetch;
  }

  isConfigured(): boolean {
    return Boolean(this.apiKey && this.apiKey.trim().length > 0);
  }

  async generate(prompt: { system: string; user: string }, externalSignal?: AbortSignal): Promise<ProviderResult> {
    const start = Date.now();
    if (!this.isConfigured()) {
      return {
        provider: this.name,
        model: this.model,
        status: "disabled",
        error: "GEMINI_API_KEY is not configured.",
        latencyMs: 0,
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error("timeout")), this.timeoutMs);
    if (externalSignal) {
      if (externalSignal.aborted) controller.abort(externalSignal.reason);
      else externalSignal.addEventListener("abort", () => controller.abort(externalSignal.reason), { once: true });
    }

    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.model)}:generateContent?key=${encodeURIComponent(this.apiKey!)}`;
      const response = await this.fetchImpl(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: prompt.system }],
          },
          contents: [
            {
              role: "user",
              parts: [{ text: prompt.user }],
            },
          ],
          generationConfig: {
            temperature: 0.2,
            maxOutputTokens: 3200,
            responseMimeType: "application/json",
          },
        }),
        signal: controller.signal,
      });

      const latencyMs = Date.now() - start;
      if (response.status === 429) {
        const retryAfter = response.headers.get("retry-after");
        return {
          provider: this.name,
          model: this.model,
          status: "rate_limited",
          error: retryAfter ? `Gemini rate limit reached. Retry after ${retryAfter}s.` : "Gemini free-tier rate limit reached.",
          latencyMs,
        };
      }

      if (!response.ok) {
        return {
          provider: this.name,
          model: this.model,
          status: "error",
          error: `Gemini API returned HTTP ${response.status}.`,
          latencyMs,
        };
      }

      const data = (await response.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; totalTokenCount?: number };
      };
      const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!rawText) {
        return {
          provider: this.name,
          model: this.model,
          status: "invalid_output",
          error: "Gemini returned an empty response.",
          latencyMs,
        };
      }

      const parsed = parseAndValidateResumeOutput(rawText);
      if (!parsed.ok) {
        return {
          provider: this.name,
          model: this.model,
          status: "invalid_output",
          error: parsed.error,
          latencyMs,
        };
      }

      return {
        provider: this.name,
        model: this.model,
        status: "success",
        output: parsed.value,
        latencyMs,
        tokenUsage: data.usageMetadata
          ? {
              promptTokens: data.usageMetadata.promptTokenCount,
              completionTokens: data.usageMetadata.candidatesTokenCount,
              totalTokens: data.usageMetadata.totalTokenCount,
            }
          : undefined,
      };
    } catch (err) {
      const latencyMs = Date.now() - start;
      const isAbort = err instanceof Error && (err.name === "AbortError" || err.message === "timeout");
      return {
        provider: this.name,
        model: this.model,
        status: isAbort ? "timeout" : "error",
        error: isAbort ? "Gemini request timed out." : "Gemini request failed.",
        latencyMs,
      };
    } finally {
      clearTimeout(timer);
    }
  }
}
