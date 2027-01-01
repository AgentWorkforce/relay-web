import { normalizeReadCoverage } from "./read-coverage";
import { accountEmailSchema, accountSchema, sessionsSchema } from "./contracts";
export class SignedOut extends Error {}
/** A refused read; `code` is the server's reason, for callers that explain it. */
export class ReadError extends Error {
  constructor(
    message: string,
    readonly code: string | null,
    readonly status?: number,
    /** How long the server asked callers to wait before reading again (Retry-After). */
    readonly retryAfterMs: number | null = null,
  ) {
    super(message);
  }
}
/** A Retry-After value (delay seconds or an HTTP date) in milliseconds, or null. */
export function retryAfterMs(header: string | null, now = Date.now()): number | null {
  const value = header?.trim();
  if (!value) return null;
  if (/^\d+$/.test(value)) return Number(value) * 1000;
  const at = Date.parse(value);
  return Number.isFinite(at) ? Math.max(0, at - now) : null;
}
export async function read(path: string, signal: AbortSignal, options: { coverage?: true } = {}) {
  const response = await fetch(`/cloud/api${path}`, {
    signal,
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
    headers: { Accept: "application/json" },
  });
  if (response.status === 401) throw new SignedOut();
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const code = body?.reason ?? body?.error;
    throw new ReadError(
      // Control says this when the session is not the reader's to open, or does not exist: one answer for both.
      code === "session_not_readable"
        ? "This session doesn’t exist, or it isn’t shared with you."
        : "Couldn’t load your sessions. Please try again.",
      typeof code === "string" ? code : null,
      response.status,
      retryAfterMs(response.headers.get("Retry-After")),
    );
  }
  const body = await response.json();
  return options.coverage ? normalizeReadCoverage(body, response.headers.get("X-Sessions-Read-Incomplete")) : body;
}
export async function getAccount(signal: AbortSignal) {
  const body = await read("/auth/session?renew=0", signal);
  if (body?.authenticated === false) throw new SignedOut();
  return accountSchema.parse(body);
}
/** The signed-in person's email, or null when it can't be read for `userId`. */
export async function getAccountEmail(userId: string, signal: AbortSignal) {
  const body = await read("/v1/auth/whoami", signal).catch(() => null);
  const parsed = accountEmailSchema.safeParse(body);
  if (!parsed.success || parsed.data.user.id !== userId) return null;
  return parsed.data.user.email.trim() || null;
}
export async function getSessions(
  workspace: string,
  cursor: string | null,
  signal: AbortSignal,
) {
  const query = new URLSearchParams({ metadata: "deferred" });
  if (cursor) query.set("cursor", cursor);
  const page = sessionsSchema.parse(
    await read(
      `/v1/workspaces/${encodeURIComponent(workspace)}/sessions?${query}`,
      signal,
      { coverage: true },
    ),
  );
  if (page.error)
    throw new Error(
      "Session history is temporarily unavailable. Please try again.",
    );
  return page;
}
