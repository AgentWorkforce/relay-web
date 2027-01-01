// Cloud's analysis-presentation.ts: labels and ordering for a saved analysis.
import type { AnalysisClaim, SessionAnalysisResult } from "./contract";

type Understanding = SessionAnalysisResult["analysis"]["understanding"];
export type AnalysisOutcome = Understanding["outcomes"][number];
export type Tone = "success" | "info" | "warning" | "danger" | "muted";

/** Outcome status is the model's reading of the session, not Cloud verification. */
export const outcomeStatus: Record<
  AnalysisOutcome["status"],
  { label: string; tone: Tone }
> = {
  verified: { label: "Verified by model", tone: "success" },
  "reported-complete": { label: "Reported complete", tone: "info" },
  implemented: { label: "Implemented", tone: "info" },
  "in-progress": { label: "In progress", tone: "info" },
  blocked: { label: "Blocked", tone: "warning" },
  "not-started": { label: "Not started", tone: "muted" },
  superseded: { label: "Superseded", tone: "muted" },
  unknown: { label: "Status unknown", tone: "muted" },
};

export const verificationStatus: Record<
  AnalysisOutcome["verification"]["value"],
  { label: string; tone: Tone }
> = {
  passed: { label: "Checks passed", tone: "success" },
  failed: { label: "Checks failed", tone: "danger" },
  inconclusive: { label: "Checks inconclusive", tone: "warning" },
  "not-observed": { label: "No checks observed", tone: "muted" },
};

export const sessionState: Record<Understanding["state"]["value"], string | null> = {
  idle: "Idle",
  working: "Working",
  "blocked-by-agent": "Blocked by agent",
  "blocked-by-human": "Waiting on a person",
  unknown: null,
};

export const sessionType: Record<Understanding["sessionType"]["value"], string | null> = {
  planning: "Planning",
  implementation: "Implementation",
  debugging: "Debugging",
  review: "Review",
  testing: "Testing",
  research: "Research",
  conversation: "Conversation",
  mixed: "Mixed work",
  unknown: null,
};

/** Observed, high-confidence claims are the default and carry no qualifier. */
export function claimQualifier({ basis, confidence }: AnalysisClaim) {
  if (basis === "observed" && confidence === "high") return null;
  const source =
    basis === "observed" ? "Observed" : basis === "inferred" ? "Inferred" : "Basis unknown";
  return `${source} · ${confidence} confidence`;
}

const key = (text: string) => text.replace(/\s+/g, " ").trim().toLowerCase();

export type AttentionItem = {
  kind: "waiting" | "blocked" | "blocker" | "failed-check" | "conflict" | "remaining" | "risk";
  label: string;
  claim: AnalysisClaim;
  /** The requested outcome the item belongs to, when the session had several. */
  context: string | null;
};

/** What still needs attention, most actionable first. Superseded outcomes are excluded. */
export function attentionItems(semantic: Understanding): AttentionItem[] {
  const items: AttentionItem[] = [];
  const seen = new Set<string>();
  const append = (item: AttentionItem, outcomeId: string | null = null) => {
    // Global repeats keep the first (most actionable) label. Requested outcomes
    // remain distinct even when their intent or failure wording is identical.
    const id = JSON.stringify([
      outcomeId,
      outcomeId === null ? null : item.kind,
      key(item.claim.text),
      item.claim.basis,
      item.claim.confidence,
      [...new Set(item.claim.evidenceIds)].sort(),
    ]);
    if (seen.has(id)) return;
    seen.add(id);
    items.push(item);
  };
  const { state } = semantic;
  if (state.value === "blocked-by-human" || state.value === "blocked-by-agent")
    append({
      kind: state.value === "blocked-by-human" ? "waiting" : "blocked",
      label: state.value === "blocked-by-human" ? "Waiting on a person" : "Blocked by agent",
      claim: { ...state, text: state.explanation },
      context: null,
    });
  for (const claim of semantic.blockers)
    append({ kind: "blocker", label: "Blocker", claim, context: null });
  const active = semantic.outcomes.filter(
    (outcome) => outcome.status !== "superseded" && !outcome.supersededBy,
  );
  const context = (outcome: AnalysisOutcome) =>
    active.length > 1 ? outcome.intent.text : null;
  for (const outcome of active)
    if (outcome.status === "blocked")
      append({ kind: "blocked", label: "Blocked", claim: outcome.assessment, context: context(outcome) }, outcome.id);
  for (const outcome of active) {
    if (outcome.verification.value === "failed")
      append({
        kind: "failed-check",
        label: "Checks failed",
        claim: { ...outcome.verification, text: outcome.verification.explanation },
        context: context(outcome),
      }, outcome.id);
    for (const claim of outcome.contradictions)
      append({ kind: "conflict", label: "Conflicting evidence", claim, context: context(outcome) }, outcome.id);
  }
  for (const outcome of active)
    for (const claim of outcome.remaining)
      append({ kind: "remaining", label: "Remaining", claim, context: context(outcome) }, outcome.id);
  for (const claim of semantic.risks)
    append({ kind: "risk", label: "Risk", claim, context: null });
  return items;
}

/** The session description only when it adds something the overall outcome does not say. */
export function distinctDescription(semantic: Understanding) {
  return key(semantic.description.text) === key(semantic.outcome.text)
    ? null
    : semantic.description;
}

/** Secondary claim groups, omitted when empty. */
export function detailGroups(semantic: Understanding) {
  const leading = new Set([key(semantic.outcome.text), key(semantic.description.text)]);
  return [
    { title: "Decisions", items: semantic.decisions },
    { title: "Checks and testing", items: semantic.testing },
    { title: "Code changes", items: [semantic.codeChangeAssessment].filter((claim) => !leading.has(key(claim.text))) },
    { title: "Constraints", items: semantic.constraints },
    { title: "Stated intent", items: semantic.intents.filter((claim) => !leading.has(key(claim.text))) },
    { title: "Skills used", items: semantic.skillsUsed },
  ].filter((group) => group.items.length > 0);
}

export const evidenceKind: Record<string, string> = {
  "human-message": "User message",
  "delegated-instruction": "Delegated instruction",
  "assistant-message": "Agent message",
  "tool-call": "Tool call",
  "tool-result": "Tool result",
  "file-edit": "File edit",
  delegation: "Delegation",
};

export const formatCount = (value: number) => value.toLocaleString("en-US");
