import { z } from "zod";

/** Public coverage is a controlled reason, never excluded session IDs or counts. */
export const readCoverageSchema = z.object({
  reason: z.enum(["session_partial", "session_partial_unbounded"]),
});
export type ReadCoverage = z.infer<typeof readCoverageSchema>;

export class ReadCoverageError extends Error {
  constructor() {
    super("Session results are temporarily unavailable. Please try again.");
  }
}

/** Validate before a page schema can strip an unknown coverage indicator. */
export function normalizeReadCoverage(body: unknown, header: string | null = null) {
  const object = body !== null && typeof body === "object" && !Array.isArray(body)
    ? body as Record<string, unknown> : null;
  const present = object !== null && Object.hasOwn(object, "incomplete");
  const parsed = present ? readCoverageSchema.safeParse(object.incomplete) : undefined;
  const fromHeader = header === null ? undefined : readCoverageSchema.safeParse({ reason: header });
  if ((parsed && !parsed.success) || (fromHeader && !fromHeader.success) || (fromHeader && !object))
    throw new ReadCoverageError();
  if (parsed?.success && fromHeader?.success && parsed.data.reason !== fromHeader.data.reason)
    throw new ReadCoverageError();
  const incomplete = parsed?.success ? parsed.data : fromHeader?.success ? fromHeader.data : undefined;
  // No indicator: preserve the existing complete-page shape and identity.
  return incomplete ? { ...object, incomplete } : body;
}

/** Any loaded partial page keeps that result set partial until a fresh reload. */
export function mergeReadCoverage(...values: (ReadCoverage | undefined)[]) {
  return values.find(value => value?.reason === "session_partial_unbounded") ?? values.find(Boolean);
}
