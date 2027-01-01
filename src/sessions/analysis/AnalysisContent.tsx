// The saved analysis of a session, ported from hosted Cloud's
// session-analysis.tsx: summary, what needs attention, requested outcomes and
// details. Read only: no generate or regenerate, and no internal identifiers.
import { createContext, useContext, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  CircleDashed,
  CircleDot,
  CircleX,
} from "lucide-react";
import { cn } from "../../shell/cn";
import { Dialog } from "../../shell/dialog";
import { dateTime } from "../data";
import {
  citedEvidence,
  type AnalysisClaim,
  type EvidenceReference,
  type SessionAnalysisResult,
} from "./contract";
import {
  attentionItems,
  claimQualifier,
  detailGroups,
  distinctDescription,
  evidenceKind,
  formatCount,
  outcomeStatus,
  sessionState,
  sessionType,
  verificationStatus,
  type AnalysisOutcome,
  type AttentionItem,
  type Tone,
} from "./presentation";

const sectionHeading = "text-xs font-medium text-muted-foreground";
const disclosure =
  "flex cursor-pointer list-none items-center gap-1.5 rounded py-1 outline-offset-4 transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden";
const chevron =
  "size-3.5 shrink-0 text-muted-foreground transition-transform group-open:rotate-90 motion-reduce:transition-none";
const toneText: Record<Tone, string> = {
  success: "text-[var(--status-success)]",
  info: "text-[var(--status-info)]",
  warning: "text-[var(--status-warning)]",
  danger: "text-[var(--status-danger)]",
  muted: "text-muted-foreground",
};
const toneIcon = {
  success: CheckCircle2,
  info: CircleDot,
  warning: AlertTriangle,
  danger: CircleX,
  muted: CircleDashed,
} as const;
const attentionTone: Record<AttentionItem["kind"], Tone> = {
  waiting: "warning",
  blocked: "warning",
  blocker: "warning",
  "failed-check": "danger",
  conflict: "warning",
  remaining: "info",
  risk: "warning",
};
/** Long attention lists show the most actionable items first and fold the rest. */
const ATTENTION_VISIBLE = 5;

const EvidenceContext = createContext<{
  analysis: SessionAnalysisResult["analysis"];
  onSelect: (claim: AnalysisClaim) => void;
} | null>(null);

function StatusLabel({ label, tone }: { label: string; tone: Tone }) {
  const Icon = toneIcon[tone];
  return (
    <span className={cn("inline-flex items-center gap-1 whitespace-nowrap text-xs", toneText[tone])}>
      <Icon className="size-3.5 shrink-0" aria-hidden="true" />
      {label}
    </span>
  );
}

function EvidenceExcerpt({ reference }: { reference: EvidenceReference }) {
  return (
    <article className="flex min-w-0 flex-col gap-2 py-4">
      <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
        <span className="font-medium text-foreground">
          {evidenceKind[reference.kind] ?? reference.kind}
        </span>
        {reference.at && <time dateTime={reference.at}>{dateTime(reference.at)}</time>}
        {reference.isError === true && <span className={toneText.danger}>Error</span>}
      </p>
      <p className="whitespace-pre-wrap break-words">{reference.summary}</p>
      {reference.detail !== null && reference.detail !== reference.summary && (
        <pre className="max-h-[40dvh] overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted p-3 text-xs">
          <code>{reference.detail}</code>
        </pre>
      )}
      {reference.truncated && (
        <p className="text-xs text-muted-foreground">Excerpt shortened.</p>
      )}
    </article>
  );
}

/** One quiet citation control per claim; a qualifier only when the claim is not observed with high confidence. */
function ClaimMeta({ claim }: { claim: AnalysisClaim }) {
  const { analysis, onSelect } = useContext(EvidenceContext)!;
  const count = citedEvidence(analysis, claim.evidenceIds).length;
  const qualifier = claimQualifier(claim);
  if (!qualifier && count === 0) return null;
  return (
    <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
      {qualifier && <span>{qualifier}</span>}
      {count > 0 && (
        <button
          type="button"
          className="more-lines cursor-pointer rounded text-primary underline-offset-4 hover:underline"
          aria-haspopup="dialog"
          onClick={() => onSelect(claim)}
        >
          <span className="sr-only">Evidence: </span>
          {count} {count === 1 ? "source" : "sources"}
        </button>
      )}
    </span>
  );
}

function ClaimText({ claim, className }: { claim: AnalysisClaim; className?: string }) {
  return (
    <div className="min-w-0">
      <p className={cn("whitespace-pre-wrap break-words leading-6", className)}>{claim.text}</p>
      <ClaimMeta claim={claim} />
    </div>
  );
}

function ClaimList({ title, items }: { title: string; items: AnalysisClaim[] }) {
  if (!items.length) return null;
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <h4 className="text-xs font-medium text-muted-foreground">{title}</h4>
      <ul className="flex list-disc flex-col gap-2 pl-4 marker:text-muted-foreground">
        {items.map((item, index) => (
          <li key={index}>
            <ClaimText claim={item} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function OutcomeRow({ outcome, replacement }: { outcome: AnalysisOutcome; replacement?: string }) {
  const verification = verificationStatus[outcome.verification.value];
  const superseded = outcome.status === "superseded" || Boolean(outcome.supersededBy);
  return (
    <li>
      <details className="group">
        <summary className={cn(disclosure, "items-start gap-2.5 py-3")}>
          <ChevronRight className={cn(chevron, "mt-1")} aria-hidden="true" />
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className={cn("line-clamp-2 break-words leading-6 group-open:line-clamp-none", superseded && "text-muted-foreground")}>
              {outcome.intent.text}
            </span>
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <StatusLabel {...(superseded ? outcomeStatus.superseded : outcomeStatus[outcome.status])} />
              {!superseded && <StatusLabel {...verification} />}
            </span>
          </span>
        </summary>
        <div className="flex flex-col gap-4 pb-4 pl-6">
          <section aria-label="Assessment" className="flex flex-col gap-1">
            <h4 className="text-xs font-medium text-muted-foreground">Assessment</h4>
            <ClaimText claim={outcome.assessment} />
          </section>
          <ClaimList title="Changes" items={outcome.changes} />
          <section aria-label="Verification" className="flex flex-col gap-1">
            <h4 className="text-xs font-medium text-muted-foreground">
              Verification · {verification.label}
            </h4>
            <ClaimText claim={{ ...outcome.verification, text: outcome.verification.explanation }} />
          </section>
          <ClaimList title="Remaining work" items={outcome.remaining} />
          <ClaimList title="Conflicting evidence" items={outcome.contradictions} />
          {replacement && (
            <p className="text-xs text-muted-foreground">Superseded by: {replacement}</p>
          )}
        </div>
      </details>
    </li>
  );
}

function Disclosure({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
  return (
    <details className="group min-w-0 border-t border-border">
      <summary className={cn(disclosure, "py-3 font-medium")}>
        <ChevronRight className={chevron} aria-hidden="true" />
        {title}
        {count !== undefined && (
          <span className="font-normal text-muted-foreground">{count}</span>
        )}
      </summary>
      <div className="flex flex-col gap-4 pb-5 pl-5">{children}</div>
    </details>
  );
}

function Activity({ result }: { result: SessionAnalysisResult }) {
  const { metrics, evidence } = result.analysis;
  const { usage } = metrics;
  const rows: [string, string][] = [
    [
      "Recorded",
      `${formatCount(evidence.eventCount)} events · ${formatCount(evidence.toolCallCount)} tool calls · ${formatCount(evidence.fileEditCount)} file edits`,
    ],
    [
      "Usage",
      usage.observed
        ? `${formatCount(usage.totalTokens)} tokens${usage.costUSD === null ? "" : ` · $${usage.costUSD.toFixed(usage.costUSD < 1 ? 4 : 2)}`}`
        : "Not recorded",
    ],
    ["Models", metrics.models.join(", ") || "Not recorded"],
  ];
  return (
    <>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-[8rem_minmax(0,1fr)]">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-xs text-muted-foreground sm:pt-0.5">{label}</dt>
            <dd className="min-w-0 break-words">{value}</dd>
          </div>
        ))}
      </dl>
      {metrics.tools.length > 0 && (
        <section aria-label="Tools" className="flex flex-col gap-1.5">
          <h4 className="text-xs font-medium text-muted-foreground">Tools</h4>
          <ul className="flex flex-col gap-1">
            {metrics.tools.map((tool, index) => (
              <li key={index} className="break-words">
                <span className="font-mono text-xs">{tool.name}</span> · {formatCount(tool.count)} calls
                {tool.errorCount > 0 && (
                  <span className={toneText.danger}> · {formatCount(tool.errorCount)} errors</span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {metrics.filesChanged.length > 0 && (
        <section aria-label="Files changed" className="flex flex-col gap-1.5">
          <h4 className="text-xs font-medium text-muted-foreground">Files changed</h4>
          <ul className="flex flex-col gap-1">
            {metrics.filesChanged.map((file, index) => (
              <li key={index} className="break-all">
                <span className="font-mono text-xs">{file.path}</span>{" "}
                <span className="text-xs text-muted-foreground">
                  +{file.linesAdded ?? "?"} / −{file.linesRemoved ?? "?"}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

const isSuperseded = (outcome: AnalysisOutcome) =>
  outcome.status === "superseded" || Boolean(outcome.supersededBy);

export function AnalysisContent({ result }: { result: SessionAnalysisResult }) {
  const [selected, setSelected] = useState<AnalysisClaim | null>(null);
  const snapshot = result.analysis;
  const semantic = snapshot.understanding;
  const description = distinctDescription(semantic);
  const attention = attentionItems(semantic);
  const current = semantic.outcomes.filter((outcome) => !isSuperseded(outcome));
  const superseded = semantic.outcomes.filter(isSuperseded);
  const intentOf = (id: string | null) =>
    id ? semantic.outcomes.find((candidate) => candidate.id === id)?.intent.text : undefined;
  const state = sessionState[semantic.state.value];
  const kind = sessionType[semantic.sessionType.value];
  const attentionRow = (item: AttentionItem, index: number) => {
    const tone = attentionTone[item.kind];
    const Icon = toneIcon[tone];
    return (
      <li key={index} className="flex gap-3 py-3">
        <Icon className={cn("mt-0.5 size-4 shrink-0", toneText[tone])} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="text-xs text-muted-foreground">
            <span className={cn("font-medium", toneText[tone])}>{item.label}</span>
            {item.context && <span className="break-words"> · {item.context}</span>}
          </p>
          <ClaimText claim={item.claim} />
        </div>
      </li>
    );
  };
  return (
    <EvidenceContext.Provider value={{ analysis: snapshot, onSelect: setSelected }}>
      <div className="flex min-w-0 flex-col gap-8 text-sm">
        <section aria-label="Outcome" className="flex flex-col gap-2">
          <h3 className={sectionHeading}>Outcome</h3>
          <ClaimText claim={semantic.outcome} />
        </section>

        {attention.length > 0 && (
          <section aria-label="Needs attention" className="flex flex-col gap-1">
            <h3 className={sectionHeading}>Needs attention</h3>
            <ul className="divide-y divide-border">
              {attention.slice(0, ATTENTION_VISIBLE).map(attentionRow)}
            </ul>
            {attention.length > ATTENTION_VISIBLE && (
              <details className="group">
                <summary className={cn(disclosure, "text-xs text-muted-foreground")}>
                  <ChevronRight className={chevron} aria-hidden="true" />
                  {attention.length - ATTENTION_VISIBLE} more
                </summary>
                <ul className="divide-y divide-border border-t border-border">
                  {attention.slice(ATTENTION_VISIBLE).map(attentionRow)}
                </ul>
              </details>
            )}
          </section>
        )}

        {semantic.outcomes.length > 0 && (
          <section aria-label="Requested work" className="flex flex-col">
            <h3 className={sectionHeading}>Requested work</h3>
            <ul className="divide-y divide-border">
              {current.map((outcome) => (
                <OutcomeRow key={outcome.id} outcome={outcome} />
              ))}
            </ul>
            {superseded.length > 0 && (
              <details className="group">
                <summary className={cn(disclosure, "py-2 text-xs text-muted-foreground")}>
                  <ChevronRight className={chevron} aria-hidden="true" />
                  {superseded.length} superseded {superseded.length === 1 ? "request" : "requests"}
                </summary>
                <ul className="divide-y divide-border">
                  {superseded.map((outcome) => (
                    <OutcomeRow key={outcome.id} outcome={outcome} replacement={intentOf(outcome.supersededBy)} />
                  ))}
                </ul>
              </details>
            )}
          </section>
        )}

        <section aria-label="Details" className="flex flex-col border-b border-border">
          <h3 className={cn(sectionHeading, "pb-2")}>Details</h3>
          {(description || state || kind) && (
            <Disclosure title="Context">
              {description && <ClaimText claim={description} />}
              {state && <p title={semantic.state.explanation}>State: {state}</p>}
              {kind && <p title={semantic.sessionType.explanation}>Type: {kind}</p>}
            </Disclosure>
          )}
          {detailGroups(semantic).map((group) => (
            <Disclosure key={group.title} title={group.title} count={group.items.length}>
              <ClaimList title={group.title} items={group.items} />
            </Disclosure>
          ))}
          <Disclosure title="Activity">
            <Activity result={result} />
          </Disclosure>
        </section>

        {selected && (
          <Dialog title="Evidence" onClose={() => setSelected(null)} className="max-w-[560px]">
            <blockquote className="border-l-2 border-border pl-3 leading-6 text-muted-foreground">
              {selected.text}
            </blockquote>
            <div className="divide-y divide-border">
              {citedEvidence(snapshot, selected.evidenceIds).map((reference) => (
                <EvidenceExcerpt key={reference.id} reference={reference} />
              ))}
            </div>
          </Dialog>
        )}
      </div>
    </EvidenceContext.Provider>
  );
}
