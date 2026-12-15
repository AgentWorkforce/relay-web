// What one failed session-detail read means for its panel. The session page
// loads summary, catalog, timing, turns and events independently, so one
// refused read marks only its own panel and the rest of the page still renders.
import { ZodError } from "zod";
import { ReadError, SignedOut } from "../api/client";
import { ReadApiUnavailable } from "./read-api";

export type PanelFailure =
  /** The index is still partial (`session_partial`); the read is refused until it completes. */
  | { kind: "uploading"; retryAfterMs: number }
  /** The read is briefly unavailable: a 503 except the partial reasons and `timing_turns_unknown`. */
  | { kind: "busy"; retryAfterMs: number }
  /** The server gave up building this read in time (`*_canonical_deadline`, 502, 504). */
  | { kind: "slow"; retryAfterMs: number | null }
  /**
   * The server can't produce this read for this session (`timing_turns_unknown`),
   * or, for an enrichment (timing, catalog), doesn't offer it at all; not an error.
   */
  | { kind: "unavailable" }
  | { kind: "failed"; retryAfterMs: number | null };

/** The read API's documented wait for a partial index, used when Retry-After is missing. */
export const UPLOADING_RETRY_MS = 60_000;
/** The wait before re-reading a briefly unavailable read when Retry-After is missing. */
export const BUSY_RETRY_MS = 30_000;
const MIN_RETRY_MS = 5_000;
const MAX_RETRY_MS = 10 * 60_000;

const PARTIAL = new Set(["session_partial", "session_partial_unbounded"]);
const SLOW_STATUSES = new Set([408, 502, 504]);
/**
 * An enrichment route a self-hosted Control may not implement, or may refuse
 * as unsupported. Before panels loaded independently these left the panel
 * quietly empty, so they must not turn into an error on every session page.
 */
const ENRICHMENT_UNSUPPORTED = new Set([404, 405, 501]);

function status(error: unknown): number | null {
  if (error instanceof ReadError) return error.status ?? null;
  if (error instanceof ReadApiUnavailable) {
    const match = /^read_(\d{3})$/.exec(error.reason);
    return match ? Number(match[1]) : null;
  }
  return null;
}

function reasons(error: unknown): string[] {
  if (error instanceof ReadError) return error.code ? [error.code] : [];
  if (error instanceof ReadApiUnavailable)
    return [error.detail, error.code].filter((value): value is string => !!value);
  return [];
}

function retryAfter(error: unknown): number | null {
  return error instanceof ReadError || error instanceof ReadApiUnavailable ? error.retryAfterMs : null;
}

const clamp = (ms: number) => Math.min(MAX_RETRY_MS, Math.max(MIN_RETRY_MS, ms));

/** A read the server refused because the index for this session is still partial. */
export function isSessionPartial(error: unknown) {
  return reasons(error).some((reason) => PARTIAL.has(reason));
}

/** No turn pointers exist for the requested source. The events index may catch up independently. */
export function missingTurnPointers(error: unknown): PanelFailure | null {
  if (status(error) !== 501 || !reasons(error).includes("turns_no_pointers")) return null;
  return { kind: "busy", retryAfterMs: clamp(retryAfter(error) ?? UPLOADING_RETRY_MS) };
}

/**
 * The session itself is gone or off limits, so the page as a whole can't
 * render. Only the primary (events) read speaks for "not found": an enrichment
 * read may 404 for a session that exists.
 */
export function isSessionInaccessible(error: unknown, primary: boolean) {
  if (error instanceof SignedOut) return true;
  const code = status(error);
  return code === 401 || code === 403 || (primary && code === 404);
}

/**
 * What a failed read means for its panel. An `enrichment` (timing, catalog) that
 * isn't offered (404, 405, 501) or answers in an unknown shape (not JSON, or
 * not the expected JSON) is unavailable,
 * not failed; other 5xx and network errors still fail.
 */
export function panelFailure(error: unknown, options: { enrichment?: boolean } = {}): PanelFailure {
  const found = reasons(error);
  const wait = retryAfter(error);
  if (found.some((reason) => PARTIAL.has(reason)))
    return { kind: "uploading", retryAfterMs: clamp(wait ?? UPLOADING_RETRY_MS) };
  if (found.includes("timing_turns_unknown")) return { kind: "unavailable" };
  if (status(error) === 503) return { kind: "busy", retryAfterMs: clamp(wait ?? BUSY_RETRY_MS) };
  if (
    found.some((reason) => reason.endsWith("_canonical_deadline")) ||
    SLOW_STATUSES.has(status(error) ?? 0) ||
    (error instanceof DOMException && error.name === "TimeoutError")
  )
    return { kind: "slow", retryAfterMs: wait === null ? null : clamp(wait) };
  // An unknown shape includes a 2xx that isn't JSON (an HTML fallback page).
  if (
    options.enrichment &&
    (ENRICHMENT_UNSUPPORTED.has(status(error) ?? 0) || error instanceof ZodError || error instanceof SyntaxError)
  )
    return { kind: "unavailable" };
  return { kind: "failed", retryAfterMs: wait === null ? null : clamp(wait) };
}
