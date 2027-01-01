// "Shared with me", a tab of Sessions: sessions other people shared by link.
import { useEffect, useRef, useState } from "react";
import { SignedOut } from "../../api/client";
import { Button } from "../../shell/ui";
import { dateTime, harnessName, shortDate } from "../data";
import { HarnessIcon } from "../harness-icon";
import { SharedWithYouBadge } from "../audience-badge";
import { onLinkClick, sharedHref } from "../route";
import styles from "../sessions.module.css";
import { SessionsSkeleton } from "../SessionsSkeleton";
import { useLoad } from "../use-load";
import { sessionShareApi, shareTitle, type ReceivedShare } from "./share-api";
import { SharesGate } from "./SharesGate";

/** The tab's content. Shares belong to the person, so it needs no workspace. */
export function SharedTab({ onSignedOut }: { onSignedOut: () => void }) {
  return (
    <SharesGate loading={<SessionsSkeleton label="Loading shared sessions…" />} onSignedOut={onSignedOut}>
      <SharedWithMe onSignedOut={onSignedOut} />
    </SharesGate>
  );
}

function SharedWithMe({ onSignedOut }: { onSignedOut: () => void }) {
  const [attempt, setAttempt] = useState(0);
  const [removed, setRemoved] = useState<ReadonlySet<string>>(() => new Set());
  const { data, error, loading } = useLoad(String(attempt), (signal) => sessionShareApi.received(null, signal));
  const [later, setLater] = useState<{ shares: ReceivedShare[]; nextCursor: string | null } | null>(null);
  const [more, setMore] = useState<"idle" | "busy" | "failed">("idle");
  const paging = useRef<AbortController | null>(null);
  const seen = useRef(new Set<string>());
  useEffect(() => () => paging.current?.abort(), []);
  useEffect(() => {
    if (error instanceof SignedOut) onSignedOut();
  }, [error, onSignedOut]);

  if (loading) return <SessionsSkeleton label="Loading shared sessions…" />;
  if (!data)
    return error instanceof SignedOut ? null : (
      <div className="flex flex-wrap items-center gap-3">
        <p role="alert">Couldn’t load the sessions shared with you.</p>
        <Button variant="outline" size="sm" onClick={() => setAttempt((value) => value + 1)}>
          Retry
        </Button>
      </div>
    );

  const cursor = (later ?? data).nextCursor;
  async function loadMore() {
    if (!cursor || more === "busy") return;
    setMore("busy");
    const { signal } = (paging.current = new AbortController());
    try {
      const page = await sessionShareApi.received(cursor, signal);
      if (signal.aborted) return;
      seen.current.add(cursor);
      // A cursor that comes back would page in circles, so it ends the list.
      const nextCursor = page.nextCursor && !seen.current.has(page.nextCursor) ? page.nextCursor : null;
      setLater((value) => ({ shares: [...(value?.shares ?? []), ...page.shares], nextCursor }));
      setMore("idle");
    } catch (failure) {
      if (signal.aborted) return;
      if (failure instanceof SignedOut) return onSignedOut();
      setMore("failed");
    }
  }
  // A share saved while paging can come twice.
  const rows = [...new Map([...data.shares, ...(later?.shares ?? [])].map((row) => [row.id, row])).values()].filter(
    (row) => !removed.has(row.id),
  );
  if (!rows.length && !cursor)
    return (
      <p className="px-5 py-12 text-center text-sm text-muted-foreground">
        No sessions are shared with you. A session appears here after you open
        its link and sign in.
      </p>
    );
  return (
    <>
    <div className={styles.tableSurface} style={{ flex: "0 0 auto" }}>
      <table className="w-full text-sm">
        <caption className="sr-only">Sessions shared with you</caption>
        <thead className="text-muted-foreground max-md:sr-only">
          <tr className="border-b border-border text-left text-xs">
            <th scope="col" className="h-9 px-3 font-medium">Session</th>
            <th scope="col" className="px-3 font-medium">Shared by</th>
            <th scope="col" className="px-3 font-medium">Shared</th>
            <th scope="col" className="px-3 font-medium">Access</th>
            <th scope="col" className="w-40 px-3"><span className="sr-only">Remove</span></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <SharedRow
              key={row.id}
              row={row}
              onRemoved={() => setRemoved((ids) => new Set([...ids, row.id]))}
              onSignedOut={onSignedOut}
            />
          ))}
        </tbody>
      </table>
    </div>
      {cursor && (
        <Button variant="ghost" size="sm" className="self-center" disabled={more === "busy"} onClick={() => void loadMore()}>
          {more === "busy" ? "Loading…" : more === "failed" ? "Couldn’t load more. Retry" : "Load more"}
        </Button>
      )}
    </>
  );
}

const access = (row: ReceivedShare) =>
  row.status === "active"
    ? `Until ${shortDate(row.expiresAt)}`
    : row.status === "expired"
      ? "Expired"
      : "Revoked";

function SharedRow({
  row,
  onRemoved,
  onSignedOut,
}: {
  row: ReceivedShare;
  onRemoved: () => void;
  onSignedOut: () => void;
}) {
  const [step, setStep] = useState<"idle" | "confirm" | "busy" | "failed">("idle");
  const title = shareTitle(row);
  const by = row.sharedBy.name || "Someone";
  async function remove() {
    setStep("busy");
    try {
      await sessionShareApi.remove(row.id);
      onRemoved();
    } catch (error) {
      if (error instanceof SignedOut) return onSignedOut();
      setStep("failed");
    }
  }
  return (
    <tr className={styles.sessionRow}>
      <td className="px-3 py-2">
        <a
          href={sharedHref(row.id)}
          onClick={onLinkClick}
          title={title}
          className={`${styles.sessionLink} flex min-w-0 items-center gap-3`}
        >
          <HarnessIcon source={row.source} className="size-4.5 shrink-0" />
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="flex min-w-0 items-center gap-2">
              <span className={`line-clamp-1 break-all font-medium ${row.status === "active" ? "" : "text-muted-foreground"}`}>
                {title}
              </span>
              <SharedWithYouBadge sharedBy={row.sharedBy.name || null} className="shrink-0 px-2 py-0 text-[10px]" />
            </span>
            <span className="text-xs text-muted-foreground">
              {step === "idle" ? (
                <>
                  {harnessName(row.source)}
                  <span className="md:hidden"> · {by}</span>
                  <span className="block md:hidden">
                    Shared {shortDate(row.sharedAt)} · {access(row)}
                  </span>
                </>
              ) : (
                "You’ll need the link to add it again."
              )}
            </span>
          </span>
        </a>
      </td>
      <td className="px-3 py-2 text-muted-foreground max-md:hidden">{by}</td>
      <td className="whitespace-nowrap px-3 py-2 text-muted-foreground max-md:hidden">
        <time dateTime={row.sharedAt} title={dateTime(row.sharedAt)}>{shortDate(row.sharedAt)}</time>
      </td>
      <td className="whitespace-nowrap px-3 py-2 text-muted-foreground max-md:hidden">{access(row)}</td>
      <td className="px-3 py-2 text-right">
        {/* Above the row's link, which covers the whole row. */}
        <span className="relative z-10 inline-flex items-center justify-end gap-1 max-md:flex-col">
          {step === "idle" ? (
            <Button variant="ghost" size="sm" className="text-muted-foreground" aria-label={`Remove ${title}`} onClick={() => setStep("confirm")}>
              Remove
            </Button>
          ) : (
            <>
              {step === "failed" && <span role="alert">Not removed</span>}
              <Button autoFocus variant="outline" size="sm" disabled={step === "busy"} onClick={() => void remove()}>
                {step === "busy" ? "Removing…" : step === "failed" ? "Try again" : "Remove"}
              </Button>
              <Button variant="ghost" size="sm" disabled={step === "busy"} onClick={() => setStep("idle")}>
                Keep
              </Button>
            </>
          )}
        </span>
      </td>
    </tr>
  );
}
