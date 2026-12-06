import { z } from "zod";
import { DraftConflictError } from "./db/drafts";

// Small helpers shared by the API route handlers.

/** Route params arrive as a Promise in this Next.js version: await it, then check the id is a UUID. */
export async function readIdParam(params: Promise<{ id: string }>): Promise<string | null> {
  const { id } = await params;
  return z.uuid().safeParse(id).success ? id : null;
}

/** Turns any thrown error into a JSON response with a fitting status code. */
export function errorResponse(err: unknown): Response {
  if (err instanceof DraftConflictError) {
    return Response.json({ error: err.message }, { status: 409 }); // 409 Conflict: someone saved first
  }
  const message = err instanceof Error ? err.message : String(err);
  return Response.json({ error: message }, { status: 500 });
}

export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}
