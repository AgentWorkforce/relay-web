import { useEffect, useMemo, useState } from "react";
import { ReadError, SignedOut } from "../api/client";
import { useProductCapabilities } from "../features/product-capabilities";
import { Button } from "../shell/ui";
import { dateTime, harnessName, type Member } from "./data";
import { buildTranscript } from "./model/transcript-cells";
import { mergeReplay } from "./model/replay-model";
import { Transcript } from "./Transcript";
import { listReceivedShares, receivedEvents, receivedShare, removeReceivedShare, type ReceivedShare, type SharedResource } from "./share-api";
import { listHref, onLinkClick, sharedHref } from "./route";
import { SharedAnalysis } from "./shared-analysis";

function unavailable(error: unknown) {
  if (error instanceof ReadError) {
    if (error.status === 404) return "This shared session was not found.";
    if (error.code === "share_expired") return "This share has expired.";
    if (error.code === "share_revoked") return "This share was revoked or access ended.";
    if (error.status === 410) return "Access to this share has ended.";
    if (error.status === 403) return "This share was revoked or access ended.";
  }
  return "This shared session is temporarily unavailable.";
}

export function ReceivedShares({ onSignedOut }: { onSignedOut?: () => void }) {
  const { status, capabilities } = useProductCapabilities();
  const [rows, setRows] = useState<ReceivedShare[] | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (status !== "ready" || !capabilities.session_shares) return;
    const request = new AbortController();
    listReceivedShares(request.signal).then(setRows).catch((reason: unknown) => {
      if (request.signal.aborted) return;
      if (reason instanceof SignedOut) onSignedOut?.(); else setError("Couldn’t load shared sessions.");
    });
    return () => request.abort();
  }, [status, capabilities.session_shares, attempt, onSignedOut]);
  if (status !== "ready" || !capabilities.session_shares) return null;
  return <section className="min-w-0 p-1">
    <h2 className="mb-3 text-lg font-semibold">Shared with me</h2>
    {error && <p role="alert">{error} <Button variant="outline" size="xs" onClick={() => { setError(""); setAttempt((n) => n + 1); }}>Retry</Button></p>}
    {!rows && !error && <p role="status" className="text-sm text-muted-foreground">Loading shared sessions…</p>}
    {rows?.length === 0 && <p className="text-sm text-muted-foreground">No sessions shared with you yet.</p>}
    {rows && rows.length > 0 && <>
      <ul className="space-y-3 sm:hidden">{rows.map((row) => <li key={row.id} className="rounded-lg border border-border p-4 text-sm">
        <a href={sharedHref(row.id)} onClick={onLinkClick} className="font-medium hover:underline focus-visible:underline">{row.title}</a>
        <p className="mt-2 text-muted-foreground">Shared by {row.sharedBy.name} · {harnessName(row.source)}</p>
        <p className="mt-1 text-xs text-muted-foreground">{dateTime(row.sharedAt)} · <span className="capitalize">{row.status}</span></p>
      </li>)}</ul>
      <div className="hidden overflow-x-auto sm:block"><table className="w-full min-w-[580px] text-left text-sm"><thead><tr className="border-b border-border text-xs text-muted-foreground"><th className="p-3">Session</th><th className="p-3">Shared by</th><th className="p-3">Agent</th><th className="p-3">Shared</th><th className="p-3">Status</th></tr></thead><tbody>{rows.map((row) => <tr key={row.id} className="border-b border-border"><td className="p-3 font-medium"><a href={sharedHref(row.id)} onClick={onLinkClick} className="hover:underline focus-visible:underline">{row.title}</a></td><td className="p-3">{row.sharedBy.name}</td><td className="p-3">{harnessName(row.source)}</td><td className="p-3">{dateTime(row.sharedAt)}</td><td className="p-3 capitalize">{row.status}</td></tr>)}</tbody></table></div>
    </>}
  </section>;
}

function resourceText(value: SharedResource): string | null {
  if (value.status !== "ready") return null;
  return "summary" in value ? value.summary : null;
}
function Resource({ name, value }: { name: string; value: SharedResource }) {
  return <section className="rounded-lg border border-border p-4" aria-label={name}><h2 className="mb-2 text-sm font-semibold">{name}</h2>
    {resourceText(value) ? <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{resourceText(value)}</p> :
      <p className="text-sm text-muted-foreground">{value.status === "empty" ? `No ${name.toLowerCase()} recorded yet.` : `${name} unavailable.`}</p>}
  </section>;
}

export function ReceivedShareView({ shareId, onSignedOut }: { shareId: string; onSignedOut?: () => void }) {
  const { status, capabilities } = useProductCapabilities();
  const [detail, setDetail] = useState<Awaited<ReturnType<typeof receivedShare>> | null>(null);
  const [events, setEvents] = useState<Record<string, unknown>[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [partial, setPartial] = useState(false);
  const [eventsLoaded, setEventsLoaded] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [eventsError, setEventsError] = useState("");
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  function retry() {
    setError("");
    setEventsError("");
    setDetail(null);
    setEventsLoaded(false);
    setPartial(false);
    setAttempt((n) => n + 1);
  }
  useEffect(() => {
    if (status !== "ready" || !capabilities.session_shares) return;
    const request = new AbortController();
    receivedShare(shareId, request.signal).then(setDetail).catch((reason: unknown) => {
      if (request.signal.aborted) return;
      if (reason instanceof SignedOut) onSignedOut?.(); else setError(unavailable(reason));
    });
    receivedEvents(shareId, null, request.signal).then((page) => { setEvents(page.events); setMembers(page.members.map((member) => ({ id: member.id, name: member.name ?? null }))); setPartial(Boolean(page.incomplete)); setNextCursor(page.nextCursor); setEventsLoaded(true); }).catch((reason: unknown) => {
      if (request.signal.aborted) return;
      setEventsLoaded(true);
      if (reason instanceof SignedOut) onSignedOut?.(); else setEventsError(unavailable(reason));
    });
    return () => request.abort();
  }, [status, capabilities.session_shares, shareId, attempt, onSignedOut]);
  const replay = useMemo(() => mergeReplay(events, []), [events]);
  const cells = useMemo(() => buildTranscript(replay), [replay]);
  async function more() {
    if (!nextCursor || busy) return;
    setBusy(true); setEventsError("");
    try { const page = await receivedEvents(shareId, nextCursor, new AbortController().signal); setEvents((old) => [...old, ...page.events]); setPartial((old) => old || Boolean(page.incomplete)); setNextCursor(page.nextCursor); }
    catch (reason) { if (reason instanceof SignedOut) onSignedOut?.(); else setEventsError(unavailable(reason)); }
    finally { setBusy(false); }
  }
  if (status !== "ready" || !capabilities.session_shares) return null;
  return <article className="mx-auto w-full max-w-5xl space-y-5 px-4 py-6 md:px-8">
    <a href={listHref("", "shared")} onClick={onLinkClick} className="text-sm text-muted-foreground hover:underline">← Shared with me</a>
    {error ? <div role="alert"><p>{error}</p><Button className="mt-2" variant="outline" size="sm" onClick={retry}>Retry</Button></div> : !detail ? <p role="status">Loading shared session…</p> : detail.received.status !== "active" ? <p role="alert">{detail.received.status === "expired" ? "This share has expired." : "This share was revoked or access ended."}</p> : <>
      <header className="border-b border-border pb-5"><p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Shared session · Read only</p><h1 className="mt-2 break-words text-2xl font-semibold">{detail.received.title}</h1><p className="mt-2 text-sm text-muted-foreground">Shared by {detail.received.sharedBy.name} · {harnessName(detail.received.source)} · Shared {dateTime(detail.received.sharedAt)} · Access ends {dateTime(detail.received.expiresAt)}</p></header>
      <Resource name="Short summary" value={detail.shortSummary} />
      <Resource name="Long summary" value={detail.longSummary} />
      <section className="rounded-lg border border-border p-4" aria-label="Pipeline analysis"><h2 className="mb-2 text-sm font-semibold">Pipeline analysis</h2><SharedAnalysis value={detail.analysis} /></section>
      <section aria-label="Transcript"><h2 className="mb-3 text-sm font-semibold">Transcript</h2>{!eventsLoaded && <p role="status" className="text-sm text-muted-foreground">Loading transcript…</p>}{eventsError && <p role="alert" className="mb-3 text-sm">{eventsError} <Button variant="outline" size="xs" onClick={retry}>Retry</Button></p>}{partial && <p role="status" className="mb-3 text-sm text-muted-foreground">Part of this transcript is unavailable. The events shown are still readable.</p>}{eventsLoaded && !eventsError && <Transcript cells={cells} events={replay} members={members} source={detail.received.source} />}{nextCursor && <Button className="mt-4" variant="outline" size="sm" disabled={busy} onClick={() => void more()}>{busy ? "Loading…" : "Load more"}</Button>}</section>
      <Button variant="ghost" size="xs" onClick={() => void removeReceivedShare(shareId).then(() => { window.location.href = listHref("", "shared"); }).catch(() => setError("Couldn’t remove this session."))}>Remove from my list</Button>
    </>}
  </article>;
}
