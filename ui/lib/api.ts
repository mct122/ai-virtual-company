import { NextResponse } from "next/server";

// Small input-validation helpers shared by the API route handlers.

/**
 * True when a value is safe to use as one path segment under a data directory
 * (channel id, DM employee key, project name): a non-empty string without path
 * separators, "..", a leading dot, a drive/stream colon or control characters.
 */
export function isSafeSegment(value: unknown): value is string {
  return typeof value === "string"
    && value.length > 0
    && value.length <= 100
    && !value.startsWith(".")
    && !value.includes("..")
    && !/[\\/:\x00-\x1f]/.test(value);
}

export function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(v => typeof v === "string");
}

/** Parse a JSON object body; null when the body is not valid JSON or not an object. */
export async function readJsonObject(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await req.json();
    return body && typeof body === "object" && !Array.isArray(body) ? body as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

export function badRequest(error = "invalid request"): NextResponse {
  return NextResponse.json({ ok: false, error }, { status: 400 });
}

export const INVALID_JSON = "invalid JSON body";
export const INVALID_ID = "invalid id";
