// One session somebody shared, read only: summary, transcript and analysis.
// The reader gets this session and nothing around it, so there is no composer,
// delete, access control or regenerate here, and no link into the owner's
// workspace (project, related sessions, resume command).
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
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
import { dateTime, harnessName } from "../data";
import { HarnessIcon } from "../harness-icon";
import { SharedWithYouBadge } from "../audience-badge";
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
  shareTitle,
  transcriptChanged,
  type SharedContent,
  type SharedEvents,
  type ShareProblem,
  type ShareSummary,
} from "./share-api";

export function SharedSessionView({ shareId, onSignedOut }: { shareId: string; onSignedOut: () => void }) {
  const [attempt, setAttempt] = useState(0);
  // Access ended while the session was open; shown in place of it.
  const [ended, setEnded] = useState<ShareProblem | "signed-out" | null>(null);
  const content = useLoad(JSON.stringify([shareId, attempt]), (signal) =>
    sessionShareApi.content(shareId, signal),
  );
  const signedOut = useCallback(() => {
    setEnded("signed-out");
    onSignedOut();
  }, [onSignedOut]);
  useEffect(() => {
    if (content.error instanceof SignedOut) onSignedOut();
  }, [content.error, onSignedOut]);
  const received = content.data?.received;
  // An answer can also carry a share that is over.
  const problem = ended ?? (received && received.status !== "active" ? received.status : null);
  useAccessCheck(shareId, problem ? null : (received?.expiresAt ?? null), setEnded, signedOut);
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
      {problem && problem !== "signed-out" && <Ended problem={problem} onRetry={retry} />}
      {content.data && !problem && (
        <SharedSession content={content.data} onSignedOut={signedOut} onEnded={setEnded} />
      )}
    </div>
  );
}

const CHECK_MS = 60_000;

/**
 * Asks again whether this person may still read the share: on coming back to
 * the page and every minute while it is in view. A check that fails, or a site
 * that stopped offering shares, says nothing about access, so the session stays. Its end needs no answer: once it
 * passes, the session goes.
 */
function useAccessCheck(
  shareId: string,
  expiresAt: string | null,
  onEnded: (problem: ShareProblem) => void,
  onSignedOut: () => void,
) {
  useEffect(() => {
    if (!expiresAt) return;
    const end = Date.parse(expiresAt);
    const left = end - Date.now();
    let request: AbortController | null = null;
    // A share the server just gave with its end already past means this clock
    // is wrong, so then only the server decides.
    const over = () => left > 0 && Date.now() >= end;
    const check = async () => {
      request?.abort();
      if (over()) return onEnded("expired");
      const { signal } = (request = new AbortController());
      try {
        const { received } = await sessionShareApi.content(shareId, signal);
        if (!signal.aborted && received.status !== "active") onEnded(received.status);
      } catch (error) {
        if (signal.aborted) return;
        if (error instanceof SignedOut) return onSignedOut();
        const problem = shareProblem(error);
        if (problem !== "failed" && problem !== "unsupported") onEnded(problem);
      }
    };
    const visible = () => {
      if (document.visibilityState === "visible") void check();
    };
    // setTimeout holds at most 2^31-1 ms; the minute check covers a longer stay.
    const atEnd = left > 0 && left < 2 ** 31 ? window.setTimeout(() => void check(), left) : undefined;
    const timer = window.setInterval(visible, CHECK_MS);
    window.addEventListener("focus", visible);
    document.addEventListener("visibilitychange", visible);
    return () => {
      request?.abort();
      window.clearTimeout(atEnd);
      window.clearInterval(timer);
      window.removeEventListener("focus", visible);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [shareId, expiresAt, onEnded, onSignedOut]);
}

const ENDED: Record<Exclude<ShareProblem, "failed">, { title: string; text: string }> = {
  expired: { title: "This link has expired", text: "Ask the person who shared the session for a new link." },
  revoked: { title: "This session is no longer shared", text: "The link was turned off, or the session is no longer available." },
  not_found: { title: "Shared session not found", text: "Check the link, or open it again while signed in to this account." },
  not_available: { title: "This session can’t be shown", text: "The link hasn’t ended, but the session’s content isn’t available." },
  unsupported: { title: "Shared sessions aren’t available here", text: "This site doesn’t offer session sharing." },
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
  const share = content.received;
  const [view, setView] = useState("conversation");
  const { analysis } = content;
  const result = useMemo(() => (analysis.status === "ready" ? decodeAnalysis(analysis.result) : null), [analysis]);
  return (
    <>
      <header className="session-heading flex flex-col gap-2 border-b border-border px-5 py-4 md:px-9">
        <h1 className="line-clamp-2 text-xl font-semibold leading-8 tracking-tight" title={shareTitle(share)}>
          {shareTitle(share)}
        </h1>
        <p className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <span className="flex items-center gap-2">
            <HarnessIcon source={share.source} className="size-4" fallback={false} />
            {harnessName(share.source)}
          </span>
          <SharedWithYouBadge sharedBy={share.sharedBy.name || null} />
          <span className="break-words">Shared by {share.sharedBy.name || "someone"}</span>
          <span>
            Access ends <time dateTime={share.expiresAt}>{dateTime(share.expiresAt)}</time>
          </span>
        </p>
      </header>
      <div className="w-full px-5 py-5 md:px-9">
        <div className="mx-auto flex max-w-[760px] flex-col gap-5">
          <Summary short={content.shortSummary} long={content.longSummary} />
          {result && (
            <ToggleGroup aria-label="Session view" value={view} onValueChange={setView}>
              <ToggleGroupItem value="conversation">Conversation</ToggleGroupItem>
              <ToggleGroupItem value="analysis">Analysis</ToggleGroupItem>
            </ToggleGroup>
          )}
          {/* Both stay mounted, so switching keeps the pages already read. */}
          <section aria-label="Conversation" hidden={!!result && view !== "conversation"}>
            <Conversation shareId={share.id} source={share.source} onSignedOut={onSignedOut} onEnded={onEnded} />
          </section>
          {result && (
            <section aria-label="Analysis" hidden={view !== "analysis"}>
              <AnalysisContent result={result} />
            </section>
          )}
        </div>
      </div>
    </>
  );
}

/** Nothing at all when the share has no summary: the transcript is the page. */
function Summary({ short, long }: { short: ShareSummary; long: ShareSummary }) {
  const brief = short.status === "ready" ? short.summary : null;
  const full = long.status === "ready" ? long.summary : null;
  if (!brief && !full) return null;
  return (
    <section aria-label="Summary" className="flex flex-col gap-1.5">
      <h2 className="text-xs font-medium text-muted-foreground">Summary</h2>
      <p className="whitespace-pre-wrap break-words text-sm leading-6">{brief ?? full}</p>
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
  const first = useLoad<SharedEvents>(key, (signal) => sessionShareApi.firstEvents(shareId, signal));
  const [later, setLater] = useState<{ key: string; pages: SharedEvents[] } | null>(null);
  const [more, setMore] = useState<"idle" | "busy" | "failed" | "stopped">("idle");
  const [restarted, setRestarted] = useState(false);
  const paging = useRef<AbortController | null>(null);
  useEffect(() => () => paging.current?.abort(), []);
  /** Reads from the first page again, dropping a later page still on its way. */
  function reload(changed = false) {
    paging.current?.abort();
    setMore("idle");
    setRestarted(changed);
    setAttempt((value) => value + 1);
  }
  /** What went wrong when it is this read's alone, to say here. Null when it was handled. */
  const failed = useCallback(
    (error: unknown) => {
      if (error instanceof SignedOut) {
        onSignedOut();
        return null;
      }
      const problem = shareProblem(error);
      if (problem === "failed" || problem === "not_available" || problem === "unsupported") return problem;
      onEnded(problem);
      return null;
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
    const rows = mergeReplay(pages.flatMap((page) => page.events), []);
    return { replay: rows, cells: withRecordedFileEdits(buildTranscript(collapseHistoryCopies(rows)), rows) };
  }, [pages]);
  const cursor = pages.at(-1)?.nextCursor ?? null;

  async function loadMore() {
    if (!cursor || more === "busy") return;
    setMore("busy");
    const { signal } = (paging.current = new AbortController());
    try {
      const page = await sessionShareApi.events(shareId, cursor, signal);
      if (signal.aborted) return;
      setLater((value) => ({ key, pages: [...(value?.key === key ? value.pages : []), page] }));
      setMore("idle");
      setRestarted(false);
    } catch (error) {
      if (signal.aborted) return;
      if (transcriptChanged(error)) return reload(true);
      const problem = failed(error);
      // One message too large to send ends the reading; what was read stays.
      if (problem) setMore(problem === "failed" ? "failed" : "stopped");
    }
  }

  if (first.loading)
    return (
      <div role="status" aria-label="Loading transcript…" className="flex flex-col gap-3">
        <Skeleton className="h-4 w-80 max-w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  const refused = first.error ? shareProblem(first.error) : null;
  if (refused === "not_available" || refused === "unsupported")
    return <p role="alert" className="text-sm text-muted-foreground">This session’s messages can’t be shown.</p>;
  if (!first.data)
    return (
      <div className="flex flex-wrap items-center gap-3">
        <p role="alert">
          {transcriptChanged(first.error)
            ? "This session is changing right now. Please try again shortly."
            : "Couldn’t load the transcript."}
        </p>
        <Button variant="outline" size="sm" onClick={() => reload()}>Retry</Button>
      </div>
    );
  return (
    <>
      {restarted && (
        <div className="mb-4"><Quiet>This session was updated, so it was loaded again from the start.</Quiet></div>
      )}
      {pages.some((page) => page.incomplete) && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border px-4 py-3">
          <Quiet>Part of this session is still uploading. Some messages may be missing.</Quiet>
          <Button variant="outline" size="sm" onClick={() => reload()}>Reload</Button>
        </div>
      )}
      {replay.length ? (
        <Transcript foreign cells={cells} events={replay} members={pages[0]!.members} source={source} />
      ) : (
        !cursor && <Quiet>No messages were recorded in this session.</Quiet>
      )}
      {!cursor && pages.at(-1)!.uploadState === "unknown" && !pages.some((page) => page.incomplete) && (
        <p className="pt-4 text-xs text-muted-foreground">This session may still be updating.</p>
      )}
      {more === "stopped" && (
        <p role="alert" className="pt-4 text-sm text-muted-foreground">The rest of this session can’t be shown.</p>
      )}
      {cursor && more !== "stopped" && (
        <Button variant="ghost" size="sm" className="more" disabled={more === "busy"} onClick={() => void loadMore()}>
          {more === "busy" ? "Loading…" : more === "failed" ? "Couldn’t load more. Retry" : "Load later messages"}
        </Button>
      )}
    </>
  );
}
