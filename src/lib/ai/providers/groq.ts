import { parseAndValidateResumeOutput } from "../schemas.ts";
import type { AIProvider, ProviderResult } from "../types";

export const DEFAULT_GROQ_MODEL = "openai/gpt-oss-120b";

/**
 * Groq Cloud provider adapter using structured JSON output mode.
 */
export class GroqProvider implements AIProvider {
  readonly name = "groq" as const;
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
    this.apiKey = options?.apiKey ?? process.env.GROQ_API_KEY;
    this.model = options?.model ?? process.env.GROQ_MODEL ?? "openai/gpt-oss-120b";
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
        error: "GROQ_API_KEY is not configured.",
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
      const response = await this.fetchImpl("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: this.model,
          temperature: 0.2,
          max_tokens: 3200,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: prompt.system },
            { role: "user", content: prompt.user },
          ],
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
          error: retryAfter ? `Groq rate limit reached. Retry after ${retryAfter}s.` : "Groq free-tier rate limit reached.",
          latencyMs,
        };
      }

      if (!response.ok) {
        return {
          provider: this.name,
          model: this.model,
          status: "error",
          error: `Groq API returned HTTP ${response.status}.`,
          latencyMs,
        };
      }

      const data = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
      };
      const rawText = data.choices?.[0]?.message?.content;
      if (!rawText) {
        return {
          provider: this.name,
          model: this.model,
          status: "invalid_output",
          error: "Groq returned an empty response.",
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
        tokenUsage: data.usage
          ? {
              promptTokens: data.usage.prompt_tokens,
              completionTokens: data.usage.completion_tokens,
              totalTokens: data.usage.total_tokens,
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
        error: isAbort ? "Groq request timed out." : "Groq request failed.",
        latencyMs,
      };
    } finally {
      clearTimeout(timer);
    }
  }
}
