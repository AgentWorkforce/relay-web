// The saved session analysis (History's session-analysis result, schema v1
// envelope / v2 snapshot), as Cloud's @relayhistory/cloud-client decodes it.
// Only the fields this view shows are read. Everything here is model output
// about untrusted session text: it is rendered as plain text, never as markup.
import { z } from "zod";

const claim = z.object({
  text: z.string(),
  basis: z.enum(["observed", "inferred", "unknown"]),
  confidence: z.enum(["high", "medium", "low"]),
  evidenceIds: z.array(z.string()),
});
export type AnalysisClaim = z.infer<typeof claim>;
const judgement = claim.omit({ text: true }).extend({ explanation: z.string() });
const claims = z.array(claim);

const reference = z.object({
  id: z.string(),
  kind: z.string(),
  /** Absent on a shared session, where Control sends only its own evidence. */
  sessionId: z.string().optional(),
  at: z.string().nullable(),
  summary: z.string(),
  detail: z.string().nullable(),
  isError: z.boolean().nullable(),
  truncated: z.boolean(),
});
export type EvidenceReference = z.infer<typeof reference>;

const outcome = z.object({
  id: z.string(),
  intent: claim,
  status: z.enum(["verified", "reported-complete", "implemented", "in-progress", "blocked", "not-started", "superseded", "unknown"]),
  assessment: claim,
  changes: claims,
  remaining: claims,
  contradictions: claims,
  supersededBy: z.string().nullable(),
  verification: judgement.extend({ value: z.enum(["passed", "failed", "inconclusive", "not-observed"]) }),
});

const count = z.number().nonnegative();
const resultSchema = z.object({
  schemaVersion: z.literal(1),
  analysis: z.object({
    schemaVersion: z.literal(2),
    sessionId: z.string().optional(),
    understanding: z.object({
      description: claim,
      outcome: claim,
      outcomes: z.array(outcome),
      state: judgement.extend({ value: z.enum(["idle", "working", "blocked-by-agent", "blocked-by-human", "unknown"]) }),
      sessionType: judgement.extend({
        value: z.enum(["planning", "implementation", "debugging", "review", "testing", "research", "conversation", "mixed", "unknown"]),
      }),
      blockers: claims,
      risks: claims,
      decisions: claims,
      testing: claims,
      constraints: claims,
      intents: claims,
      skillsUsed: claims,
      codeChangeAssessment: claim,
    }),
    metrics: z.object({
      models: z.array(z.string()),
      tools: z.array(z.object({ name: z.string(), count, errorCount: count })),
      filesChanged: z.array(
        z.object({
          path: z.string(),
          editCount: count,
          linesAdded: count.nullable(),
          linesRemoved: count.nullable(),
        }),
      ),
      usage: z.object({
        observed: z.boolean(),
        totalTokens: count,
        inputTokens: count,
        outputTokens: count,
        costUSD: count.nullable(),
      }),
    }),
    evidence: z.object({
      eventCount: count,
      toolCallCount: count,
      fileEditCount: count,
      references: z.array(reference),
    }),
  }),
});
export type SessionAnalysisResult = z.infer<typeof resultSchema>;

/** The analysis, or null when its version or shape is not one this view can show. */
export function decodeAnalysis(value: unknown): SessionAnalysisResult | null {
  const parsed = resultSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/**
 * The excerpts a claim cites. Only the analyzed session's own: an analysis can
 * cite related sessions, which a reader of this one was not given.
 */
export function citedEvidence(analysis: SessionAnalysisResult["analysis"], ids: readonly string[]) {
  const byId = new Map(analysis.evidence.references.map((item) => [item.id, item]));
  return ids.flatMap((id) => {
    const item = byId.get(id);
    return item && (item.sessionId === undefined || item.sessionId === analysis.sessionId) ? [item] : [];
  });
}
