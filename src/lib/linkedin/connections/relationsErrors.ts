import { RelationsCursorInvalidError, RelationsRateLimitError, RelationsServerError } from "./syncStep";

/** The HTTP status an SDK error carries; its place varies with how the SDK raised it. */
function statusOf(error: unknown): number | null {
  if (typeof error !== "object" || error === null) return null;
  const e = error as { status?: unknown; body?: { status?: unknown }; response?: { status?: unknown } };
  for (const candidate of [e.status, e.body?.status, e.response?.status]) {
    if (typeof candidate === "number") return candidate;
  }
  return null;
}

/**
 * Turns what Unipile answered into the errors the sync step understands: 429,
 * 5xx, and a cursor it no longer accepts (only when a cursor was sent).
 * Anything else is returned as it came.
 */
export function mapRelationsError(error: unknown, cursor: string | null): unknown {
  const status = statusOf(error);
  if (status === 429) return new RelationsRateLimitError();
  if (status !== null && status >= 500) return new RelationsServerError();
  if (cursor !== null && (status === 400 || status === 422)) return new RelationsCursorInvalidError();
  return error;
}
