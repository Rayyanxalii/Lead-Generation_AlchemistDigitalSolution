import { ApiError, GoogleGenAI, type GenerateContentParameters, type GenerateContentResponse } from "@google/genai";
import { getGeminiApiKey } from "../env";

// Shared Gemini client plus a retry wrapper. Server-side only (uses the API key).

let client: GoogleGenAI | null = null;

export function getGemini(): GoogleGenAI {
  if (!client) client = new GoogleGenAI({ apiKey: getGeminiApiKey() });
  return client;
}

const MAX_RETRIES = 2;

/**
 * generateContent with retries for temporary failures: 429 (rate limit, common on the
 * free tier) and 5xx (Gemini overloaded). Other errors, like a bad API key, fail at once.
 */
export async function generateWithRetry(params: GenerateContentParameters): Promise<GenerateContentResponse> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await getGemini().models.generateContent(params);
    } catch (err) {
      const status = err instanceof ApiError ? err.status : 0;
      const retryable = status === 429 || status >= 500;
      if (!retryable || attempt >= MAX_RETRIES) throw new Error(describeGeminiError(err));
      // Wait longer after each failure (2s, then 6s) to let the rate limit reset.
      await new Promise((resolve) => setTimeout(resolve, 2000 * (1 + attempt * 2)));
    }
  }
}

function describeGeminiError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 400 && /api key/i.test(err.message)) return "Gemini rejected the API key. Check GEMINI_API_KEY.";
    if (err.status === 429) return "Gemini rate limit reached (free tier). Wait a minute and try again.";
    return `Gemini API error ${err.status}: ${err.message.slice(0, 300)}`;
  }
  return err instanceof Error ? err.message : String(err);
}
