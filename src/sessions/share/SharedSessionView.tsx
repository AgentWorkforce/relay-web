// One session somebody shared, read only: summary, transcript and analysis.
// The reader gets this session and nothing around it, so there is no composer,
// delete, access control or regenerate here, and no link into the owner's
// workspace (project, related sessions, resume command).
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowLeft, Link2Off } from "lucide-react";
import { SignedOut } from "../../api/client";
import {
  Button,
  ButtonLink,
  buttonClass,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Skeleton,
} from "../../shell/ui";
import { WorkspaceViewSlot } from "../../shell/view-slots";
import { AnalysisContent } from "../analysis/AnalysisContent";
import { decodeAnalysis } from "../analysis/contract";
import { dateTime, harnessName, recordedHandle } from "../data";
import { HarnessIcon } from "../harness-icon";
import { buildTranscript } from "../model/transcript-cells";
import { mergeReplay } from "../model/replay-model";
import { listHref, onLinkClick } from "../route";
import styles from "../sessions.module.css";
import { Transcript } from "../Transcript";
import { collapseHistoryCopies, withRecordedFileEdits } from "../transcript-extras";
import { useLoad } from "../use-load";
import { ToggleGroup, ToggleGroupItem } from "../visualizations/view-toggle";
import {
  sessionShareApi,
  shareProblem,
  type Recorded,
  type SharedContent,
  type SharedPage,
  type ShareProblem,
} from "./share-api";

export function SharedSessionView({ shareId, onSignedOut }: { shareId: string; onSignedOut: () => void }) {
  const [attempt, setAttempt] = useState(0);
  // The share ended while it was open; shown in place of the session.
  const [ended, setEnded] = useState<ShareProblem | null>(null);
  const content = useLoad(JSON.stringify([shareId, attempt]), (signal) =>
    sessionShareApi.content(shareId, signal),
  );
  useEffect(() => {
    if (content.error instanceof SignedOut) onSignedOut();
  }, [content.error, onSignedOut]);
  const retry = () => setAttempt((value) => value + 1);
  return (
    <div className="session-view mx-auto flex w-full max-w-[1440px] flex-1 flex-col">
      <WorkspaceViewSlot name="heading">
        <div className={styles.heading}>
          <h1>Shared session</h1>
        </div>
      </WorkspaceViewSlot>
      <WorkspaceViewSlot name="toolbar">
        <a
          className={`back ${buttonClass("ghost", "sm")}`}
          data-slot="button"
          href={listHref("", "shared")}
          onClick={onLinkClick}
        >
          <ArrowLeft aria-hidden="true" />
          Shared with me
        </a>
      </WorkspaceViewSlot>
      {content.loading && (
        <div role="status" aria-label="Loading shared session…" className="flex flex-col gap-4 px-5 py-4 md:px-9">
          <span className="sr-only">Loading shared session…</span>
          <Skeleton className="h-8 w-2/3" />
          <Skeleton className="h-4 w-80 max-w-full" />
          <Skeleton className="h-40 w-full max-w-[760px]" />
        </div>
      )}
      {content.error && !(content.error instanceof SignedOut) && (
        <Ended problem={shareProblem(content.error)} onRetry={retry} />
      )}
      {ended && <Ended problem={ended} onRetry={retry} />}
      {content.data && !ended && (
        <SharedSession content={content.data} onSignedOut={onSignedOut} onEnded={setEnded} />
      )}
    </div>
  );
}

const ENDED: Record<Exclude<ShareProblem, "failed">, { title: string; text: string }> = {
  expired: { title: "This link has expired", text: "Ask the person who shared the session for a new link." },
  revoked: { title: "This session is no longer shared", text: "The person who shared it turned the link off." },
  not_found: { title: "Shared session not found", text: "Check the link, or open it again while signed in to this account." },
};

function Ended({ problem, onRetry }: { problem: ShareProblem; onRetry: () => void }) {
  const copy =
    problem === "failed"
      ? { title: "Couldn’t load this session", text: "Something went wrong. Please try again." }
      : ENDED[problem];
  return (
    <Empty>
      <EmptyHeader role="alert" className="text-foreground">
        <EmptyMedia>
          <Link2Off aria-hidden="true" />
        </EmptyMedia>
        <EmptyTitle>{copy.title}</EmptyTitle>
        <EmptyDescription>{copy.text}</EmptyDescription>
      </EmptyHeader>
      {problem === "failed" ? (
        <Button variant="outline" size="sm" onClick={onRetry}>Retry</Button>
      ) : (
        <ButtonLink variant="outline" size="sm" href={listHref("", "shared")} onClick={onLinkClick}>
          Shared with me
        </ButtonLink>
      )}
    </Empty>
  );
}

function SharedSession({
  content,
  onSignedOut,
  onEnded,
}: {
  content: SharedContent;
  onSignedOut: () => void;
  onEnded: (problem: ShareProblem) => void;
}) {
  const { share } = content;
  const [view, setView] = useState("conversation");
  const agent = recordedHandle(share.agentName);
  return (
    <>
      <header className="session-heading flex flex-col gap-2 border-b border-border px-5 py-4 md:px-9">
        <h1 className="line-clamp-2 text-xl font-semibold leading-8 tracking-tight" title={share.title ?? undefined}>
          {share.title ?? "Untitled session"}
        </h1>
        <p className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <span className="flex items-center gap-2">
            <HarnessIcon source={share.source} className="size-4" fallback={false} />
            {[harnessName(share.source), agent].filter(Boolean).join(" · ")}
          </span>
          <span className="break-words">Shared by {share.sharedBy}</span>
          <span>
            Access ends <time dateTime={share.expiresAt}>{dateTime(share.expiresAt)}</time>
          </span>
        </p>
      </header>
      <div className="w-full px-5 py-5 md:px-9">
        <div className="mx-auto flex max-w-[760px] flex-col gap-5">
          <Summary short={content.shortSummary} long={content.longSummary} />
          <ToggleGroup aria-label="Session view" value={view} onValueChange={setView}>
            <ToggleGroupItem value="conversation">Conversation</ToggleGroupItem>
            <ToggleGroupItem value="analysis">Analysis</ToggleGroupItem>
          </ToggleGroup>
          {/* Both stay mounted, so switching keeps the pages already read. */}
          <section aria-label="Conversation" hidden={view !== "conversation"}>
            <Conversation shareId={share.id} source={share.source} onSignedOut={onSignedOut} onEnded={onEnded} />
          </section>
          <section aria-label="Analysis" hidden={view !== "analysis"}>
            <Analysis analysis={content.analysis} />
          </section>
        </div>
      </div>
    </>
  );
}

function Summary({ short, long }: { short: Recorded<string>; long: Recorded<string> }) {
  const brief = short.status === "ready" ? short.value : null;
  const full = long.status === "ready" ? long.value : null;
  return (
    <section aria-label="Summary" className="flex flex-col gap-1.5">
      <h2 className="text-xs font-medium text-muted-foreground">Summary</h2>
      {(brief ?? full) ? (
        <p className="whitespace-pre-wrap break-words text-sm leading-6">{brief ?? full}</p>
      ) : (
        <Quiet>
          {short.status === "unavailable" ? "The summary isn’t available right now." : "No summary yet."}
        </Quiet>
      )}
      {brief && full && full !== brief && (
        <details className="text-sm">
          <summary className="w-fit cursor-pointer rounded text-xs text-muted-foreground hover:text-foreground">
            Full summary
          </summary>
          <p className="whitespace-pre-wrap break-words pt-2 leading-6">{full}</p>
        </details>
      )}
    </section>
  );
}

const Quiet = ({ children }: { children: ReactNode }) => (
  <p role="status" className="text-sm text-muted-foreground">{children}</p>
);

function Analysis({ analysis }: { analysis: Recorded<unknown> }) {
  const result = useMemo(
    () => (analysis.status === "ready" ? decodeAnalysis(analysis.value) : null),
    [analysis],
  );
  if (result) return <AnalysisContent result={result} />;
  return (
    <Quiet>
      {analysis.status === "empty"
        ? "No analysis yet. The conversation has everything that was recorded."
        : analysis.status === "unavailable"
          ? "The analysis isn’t available right now."
          : "This analysis can’t be shown here."}
    </Quiet>
  );
}

function Conversation({
  shareId,
  source,
  onSignedOut,
  onEnded,
}: {
  shareId: string;
  source: string;
  onSignedOut: () => void;
  onEnded: (problem: ShareProblem) => void;
}) {
  const [attempt, setAttempt] = useState(0);
  const key = JSON.stringify([shareId, attempt]);
  const first = useLoad<SharedPage>(key, (signal) => sessionShareApi.transcript(shareId, null, signal));
  const [later, setLater] = useState<{ key: string; pages: SharedPage[] } | null>(null);
  const [more, setMore] = useState<"idle" | "busy" | "failed">("idle");
  /** True when the failure is this read's alone, so it can be retried here. */
  const failed = useCallback(
    (error: unknown) => {
      if (error instanceof SignedOut) {
        onSignedOut();
        return false;
      }
      const problem = shareProblem(error);
      if (problem !== "failed") onEnded(problem);
      return problem === "failed";
    },
    [onSignedOut, onEnded],
  );
  useEffect(() => {
    if (first.error) failed(first.error);
  }, [first.error, failed]);
  const pages = useMemo(
    () => (first.data ? [first.data, ...(later?.key === key ? later.pages : [])] : []),
    [first.data, later, key],
  );
  const { replay, cells } = useMemo(() => {
    const rows = mergeReplay(pages.flatMap((page) => page.events), pages.flatMap((page) => page.turns));
    return { replay: rows, cells: withRecordedFileEdits(buildTranscript(collapseHistoryCopies(rows)), rows) };
  }, [pages]);
  const cursor = pages.at(-1)?.nextCursor ?? null;

  async function loadMore() {
    if (!cursor || more === "busy") return;
    setMore("busy");
    try {
      const page = await sessionShareApi.transcript(shareId, cursor);
      setLater((value) => ({ key, pages: [...(value?.key === key ? value.pages : []), page] }));
      setMore("idle");
    } catch (error) {
      if (failed(error)) setMore("failed");
    }
  }

  if (first.loading)
    return (
      <div role="status" aria-label="Loading transcript…" className="flex flex-col gap-3">
        <Skeleton className="h-4 w-80 max-w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  if (!first.data)
    return (
      <div className="flex flex-wrap items-center gap-3">
        <p role="alert">Couldn’t load the transcript.</p>
        <Button variant="outline" size="sm" onClick={() => setAttempt((value) => value + 1)}>Retry</Button>
      </div>
    );
  return (
    <>
      {pages.some((page) => page.partial) && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border px-4 py-3">
          <Quiet>Part of this session is still uploading. Some messages may be missing.</Quiet>
          <Button variant="outline" size="sm" onClick={() => setAttempt((value) => value + 1)}>Reload</Button>
        </div>
      )}
      {replay.length ? (
        // Names come with the events; a reader never gets the owner's member list.
        <Transcript cells={cells} events={replay} members={[]} source={source} />
      ) : (
        !cursor && <Quiet>No messages were recorded in this session.</Quiet>
      )}
      {cursor && (
        <Button variant="ghost" size="sm" className="more" disabled={more === "busy"} onClick={() => void loadMore()}>
          {more === "busy" ? "Loading…" : more === "failed" ? "Couldn’t load more. Retry" : "Load later messages"}
        </Button>
      )}
    </>
  );
}
