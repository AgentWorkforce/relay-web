// "Shared with me", a tab of Sessions: sessions other people shared by link.
import { useEffect, useState } from "react";
import { SignedOut } from "../../api/client";
import { Button } from "../../shell/ui";
import { dateTime, harnessName, recordedHandle, shortDate } from "../data";
import { HarnessIcon } from "../harness-icon";
import { onLinkClick, sharedHref } from "../route";
import styles from "../sessions.module.css";
import { SessionsSkeleton } from "../SessionsSkeleton";
import { useLoad } from "../use-load";
import { sessionShareApi, type SavedShare } from "./share-api";

export function SharedWithMe({ onSignedOut }: { onSignedOut: () => void }) {
  const [attempt, setAttempt] = useState(0);
  const [more, setMore] = useState<{ rows: SavedShare[]; nextCursor: string | null } | null>(null);
  const [moreState, setMoreState] = useState<"idle" | "busy" | "failed">("idle");
  const first = useLoad(String(attempt), (signal) => sessionShareApi.saved(null, signal));
  useEffect(() => {
    if (first.error instanceof SignedOut) onSignedOut();
  }, [first.error, onSignedOut]);

  if (first.loading) return <SessionsSkeleton label="Loading shared sessions…" />;
  if (!first.data)
    return first.error instanceof SignedOut ? null : (
      <div className="flex flex-wrap items-center gap-3">
        <p role="alert">Couldn’t load the sessions shared with you.</p>
        <Button variant="outline" size="sm" onClick={() => setAttempt((value) => value + 1)}>
          Retry
        </Button>
      </div>
    );

  const rows = [...first.data.rows, ...(more?.rows ?? [])];
  const cursor = more ? more.nextCursor : first.data.nextCursor;
  async function loadMore() {
    if (!cursor || moreState === "busy") return;
    setMoreState("busy");
    try {
      const page = await sessionShareApi.saved(cursor);
      setMore((value) => ({ rows: [...(value?.rows ?? []), ...page.rows], nextCursor: page.nextCursor }));
      setMoreState("idle");
    } catch (error) {
      if (error instanceof SignedOut) return onSignedOut();
      setMoreState("failed");
    }
  }

  if (!rows.length)
    return (
      <p className="px-5 py-12 text-center text-sm text-muted-foreground">
        No one has shared a session with you yet. A session appears here after
        you open its link and sign in.
      </p>
    );
  return (
    <>
      <div className={styles.tableSurface} style={{ flex: "0 0 auto" }}>
        <table className="w-full text-sm">
          <caption className="sr-only">Sessions shared with you, newest first</caption>
          <thead className="text-muted-foreground max-md:sr-only">
            <tr className="border-b border-border text-left text-xs">
              <th scope="col" className="h-9 px-3 font-medium">Session</th>
              <th scope="col" className="px-3 font-medium">Shared by</th>
              <th scope="col" className="px-3 font-medium">Shared</th>
              <th scope="col" className="px-3 font-medium">Access</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <SharedRow key={row.id} row={row} />
            ))}
          </tbody>
        </table>
      </div>
      {cursor && (
        <footer className="flex items-center gap-3 text-xs text-muted-foreground">
          <Button variant="ghost" size="sm" disabled={moreState === "busy"} onClick={() => void loadMore()}>
            {moreState === "busy" ? "Loading…" : moreState === "failed" ? "Retry loading" : "Older shared sessions"}
          </Button>
        </footer>
      )}
    </>
  );
}

const access = (row: SavedShare) =>
  row.status === "active"
    ? `Until ${shortDate(row.expiresAt)}`
    : row.status === "expired"
      ? "Expired"
      : "Revoked";

function SharedRow({ row }: { row: SavedShare }) {
  const title = row.title ?? "Untitled session";
  const agent = [harnessName(row.source), recordedHandle(row.agentName)].filter(Boolean).join(" · ");
  const ended = row.status !== "active";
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
            <span className={`line-clamp-1 break-all font-medium ${ended ? "text-muted-foreground" : ""}`}>
              {title}
            </span>
            <span className="text-xs text-muted-foreground">{agent}</span>
            <span className="text-xs text-muted-foreground md:hidden">
              {row.sharedBy} · {access(row)}
            </span>
          </span>
        </a>
      </td>
      <td className="px-3 py-2 text-muted-foreground max-md:hidden">{row.sharedBy}</td>
      <td className="whitespace-nowrap px-3 py-2 text-muted-foreground max-md:hidden">
        <time dateTime={row.sharedAt} title={dateTime(row.sharedAt)}>{shortDate(row.sharedAt)}</time>
      </td>
      <td className="whitespace-nowrap px-3 py-2 text-muted-foreground max-md:hidden">{access(row)}</td>
    </tr>
  );
}
