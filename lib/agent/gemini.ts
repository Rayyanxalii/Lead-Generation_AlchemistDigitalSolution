import { ApiError, GoogleGenAI, type GenerateContentParameters, type GenerateContentResponse } from "@google/genai";
import { getGeminiApiKey } from "../env";

// Shared Gemini client plus a retry wrapper. Server-side only (uses the API key).

let client: GoogleGenAI | null = null;

export function getGemini(): GoogleGenAI {
  if (!client) client = new GoogleGenAI({ apiKey: getGeminiApiKey() });
  return client;
}

const MAX_RETRIES = 3;
// Used only when the main model stays overloaded (503) after all retries.
const FALLBACK_MODEL = "gemini-2.5-flash-lite";

/**
 * generateContent with retries for temporary failures: 429 (rate limit, common on the
 * free tier) and 5xx (Gemini overloaded). Other errors, like a bad API key, fail at once.
 * If the model is still overloaded after the retries, one last try uses a lighter model.
 */
export async function generateWithRetry(params: GenerateContentParameters): Promise<GenerateContentResponse> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await getGemini().models.generateContent(params);
    } catch (err) {
      const status = err instanceof ApiError ? err.status : 0;
      const retryable = status === 429 || status >= 500;
      if (retryable && attempt < MAX_RETRIES) {
        // Wait longer after each failure (2s, 6s, 14s) so the overload or rate limit can clear.
        await new Promise((resolve) => setTimeout(resolve, 2000 * (2 ** (attempt + 1) - 1)));
        continue;
      }
      if (status === 503 && params.model !== FALLBACK_MODEL) {
        // "High demand" on one model is common; a different model usually has capacity.
        return generateWithRetryOnce({ ...params, model: FALLBACK_MODEL }, err);
      }
      throw new Error(describeGeminiError(err));
    }
  }
}

async function generateWithRetryOnce(
  params: GenerateContentParameters,
  originalError: unknown
): Promise<GenerateContentResponse> {
  try {
    return await getGemini().models.generateContent(params);
  } catch {
    throw new Error(describeGeminiError(originalError));
  }
}

function describeGeminiError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 400 && /api key/i.test(err.message)) return "Gemini rejected the API key. Check GEMINI_API_KEY.";
    if (err.status === 429) return "Gemini rate limit reached (free tier). Wait a minute and try again.";
    if (err.status === 503) return "Gemini is overloaded right now (high demand). Try again in a minute.";
    return `Gemini API error ${err.status}: ${err.message.slice(0, 300)}`;
  }
  return err instanceof Error ? err.message : String(err);
}
