import { z } from "zod";
import { getGeminiModel } from "../env";
import { generateWithRetry } from "./gemini";

// Structured output helper: asks Gemini for JSON that must match a Zod schema,
// then validates the reply. Reused for the dossier, ICP scoring and outreach drafts.

interface StructuredRequest<T extends z.ZodType> {
  schema: T;
  system: string;
  prompt: string;
  temperature?: number;
}

export interface StructuredResult<T> {
  data: T;
  tokens: number;
  attempts: number;
}

const MAX_ATTEMPTS = 2; // first try + one repair attempt

export async function generateStructured<T extends z.ZodType>(
  req: StructuredRequest<T>
): Promise<StructuredResult<z.infer<T>>> {
  // Zod -> JSON Schema, minus the "$schema" line Gemini doesn't need.
  const jsonSchema = z.toJSONSchema(req.schema) as Record<string, unknown>;
  delete jsonSchema.$schema;

  let prompt = req.prompt;
  let tokens = 0;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const response = await generateWithRetry({
      model: getGeminiModel(),
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      config: {
        systemInstruction: req.system,
        responseMimeType: "application/json",
        responseJsonSchema: jsonSchema, // Gemini is constrained to this shape while writing
        temperature: req.temperature ?? 0.3,
      },
    });
    tokens += response.usageMetadata?.totalTokenCount ?? 0;

    const problem = validate(req.schema, response.text);
    if (problem.ok) return { data: problem.data, tokens, attempts: attempt };

    // Repair attempt: show Gemini exactly what was wrong and ask for a corrected version.
    prompt =
      `${req.prompt}\n\nYour previous answer was invalid:\n${problem.error}\n` +
      `Return the complete JSON again, fixing these problems.`;
    if (attempt === MAX_ATTEMPTS) {
      throw new Error(`Gemini's JSON did not match the schema after ${MAX_ATTEMPTS} attempts: ${problem.error}`);
    }
  }
  throw new Error("unreachable");
}

function validate<T extends z.ZodType>(
  schema: T,
  text: string | undefined
): { ok: true; data: z.infer<T> } | { ok: false; error: string } {
  if (!text) return { ok: false, error: "Empty response." };
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, error: "Response was not valid JSON." };
  }
  const parsed = schema.safeParse(json);
  if (parsed.success) return { ok: true, data: parsed.data };
  // e.g. "digital_gaps.0.severity: Invalid option" - short and specific, so the repair prompt is useful.
  const issues = parsed.error.issues.slice(0, 10).map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`);
  return { ok: false, error: issues.join("\n") };
}
