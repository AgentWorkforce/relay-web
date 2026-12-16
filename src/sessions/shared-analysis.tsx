// Read-only presentation of Cloud's session analysis. Claims stay as text;
// a received share grants access to one session, so evidence links stay out.
import type { SharedResource } from "./share-api";

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}
function string(value: unknown): string | null { return typeof value === "string" && value.trim() ? value : null; }
function claim(value: unknown): string | null { return string(record(value)?.text); }
function claims(value: unknown): string[] {
  return Array.isArray(value) ? value.map(claim).filter((text): text is string => Boolean(text)) : [];
}
function label(value: unknown): string | null {
  const text = string(value);
  return text && text !== "unknown" ? text.replaceAll("-", " ").replaceAll("_", " ") : null;
}
function ClaimList({ title, items }: { title: string; items: readonly string[] }) {
  if (!items.length) return null;
  return <section><h3 className="text-xs font-medium text-muted-foreground">{title}</h3><ul className="mt-1 list-disc space-y-1 pl-5">{items.map((item, index) => <li key={index} className="whitespace-pre-wrap break-words">{item}</li>)}</ul></section>;
}
function Outcome({ value }: { value: Record<string, unknown> }) {
  const intent = claim(value.intent);
  if (!intent) return null;
  const assessment = claim(value.assessment);
  const verification = record(value.verification);
  const checks = label(verification?.value);
  const explanation = string(verification?.explanation);
  return <li className="border-t border-border first:border-0"><details className="group py-2"><summary className="cursor-pointer break-words rounded-sm font-medium outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring">{intent}<span className="ml-2 font-normal capitalize text-muted-foreground">{label(value.status)}</span></summary><div className="space-y-3 pb-2 pt-3 pl-3 text-sm">
    {assessment && <section><h4 className="text-xs font-medium text-muted-foreground">Assessment</h4><p className="mt-1 whitespace-pre-wrap break-words">{assessment}</p></section>}
    <ClaimList title="Changes" items={claims(value.changes)} />
    {(checks || explanation) && <section><h4 className="text-xs font-medium text-muted-foreground">Verification{checks ? " · " + checks : ""}</h4>{explanation && <p className="mt-1 whitespace-pre-wrap break-words">{explanation}</p>}</section>}
    <ClaimList title="Remaining work" items={claims(value.remaining)} />
    <ClaimList title="Conflicting evidence" items={claims(value.contradictions)} />
  </div></details></li>;
}

export function SharedAnalysis({ value }: { value: SharedResource }) {
  if (value.status !== "ready") return <p className="text-sm text-muted-foreground">{value.status === "empty" ? "No analysis recorded yet." : "Pipeline analysis unavailable."}</p>;
  const result = record("result" in value ? value.result : null);
  const snapshot = record(result?.analysis) ?? result;
  const understanding = record(snapshot?.understanding);
  const outcome = claim(understanding?.outcome);
  const description = claim(understanding?.description) ?? string(snapshot?.description);
  const state = label(record(understanding?.state)?.value);
  const sessionType = label(record(understanding?.sessionType)?.value);
  const outcomes = Array.isArray(understanding?.outcomes) ? understanding.outcomes.map(record).filter((item): item is Record<string, unknown> => Boolean(item)) : [];
  const groups = [
    ["What needs attention", [...claims(understanding?.blockers), ...claims(understanding?.risks)]],
    ["Decisions", claims(understanding?.decisions)],
    ["Checks and testing", claims(understanding?.testing)],
    ["Code changes", claims(understanding?.codeChangeAssessment)],
    ["Constraints", claims(understanding?.constraints)],
    ["Stated intent", claims(understanding?.intents)],
    ["Skills used", claims(understanding?.skillsUsed)],
  ] as const;
  if (!outcome && !description && !outcomes.length && !groups.some(([, items]) => items.length)) return <p className="text-sm text-muted-foreground">Analysis details are not available yet.</p>;
  return <div className="space-y-4 text-sm">
    {(state || sessionType) && <p className="text-xs capitalize text-muted-foreground">{[state, sessionType].filter(Boolean).join(" · ")}</p>}
    {outcome && <section><h3 className="text-xs font-medium text-muted-foreground">Outcome</h3><p className="mt-1 whitespace-pre-wrap break-words leading-relaxed">{outcome}</p></section>}
    {description && description !== outcome && <p className="whitespace-pre-wrap break-words leading-relaxed">{description}</p>}
    {groups.map(([title, items]) => <ClaimList key={title} title={title} items={items} />)}
    {outcomes.length > 0 && <section><h3 className="text-xs font-medium text-muted-foreground">Requested outcomes</h3><ul className="mt-1">{outcomes.map((item, index) => <Outcome key={string(item.id) ?? index} value={item} />)}</ul></section>}
  </div>;
}
