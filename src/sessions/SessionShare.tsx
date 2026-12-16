import { useEffect, useState } from "react";
import { Link2, X } from "lucide-react";
import { SignedOut } from "../api/client";
import { useProductCapabilities } from "../features/product-capabilities";
import { Button } from "../shell/ui";
import { dateTime } from "./data";
import { createSessionShare, listSessionShares, revokeSessionShare, type SessionShare } from "./share-api";

export function SessionShare({ workspaceId, sessionId, source, onSignedOut }: {
  workspaceId: string; sessionId: string; source: string; onSignedOut?: () => void;
}) {
  const { status, capabilities } = useProductCapabilities();
  if (status !== "ready" || !capabilities.session_shares) return null;
  return <ShareControl workspaceId={workspaceId} sessionId={sessionId} source={source} onSignedOut={onSignedOut} />;
}

function ShareControl({ workspaceId, sessionId, source, onSignedOut }: {
  workspaceId: string; sessionId: string; source: string; onSignedOut?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [days, setDays] = useState(7);
  const [shares, setShares] = useState<SessionShare[]>([]);
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reload, setReload] = useState(0);
  useEffect(() => {
    if (!open) return;
    const request = new AbortController();
    listSessionShares(workspaceId, request.signal, sessionId).then(setShares).catch((reason: unknown) => {
      if (request.signal.aborted) return;
      if (reason instanceof SignedOut) onSignedOut?.();
      else setError("Couldn’t load links. Try again.");
    });
    return () => request.abort();
  }, [open, reload, workspaceId, sessionId, onSignedOut]);
  useEffect(() => {
    if (!open) return;
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") close(); };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  });
  function close() { setOpen(false); setUrl(null); setNotice(""); setError(""); document.getElementById("session-share-trigger")?.focus(); }
  async function create() {
    if (busy) return;
    setBusy(true); setError(""); setUrl(null);
    try {
      const result = await createSessionShare(workspaceId, sessionId, source, days);
      setUrl(result.url);
      setShares((current) => [result.share, ...current]);
    } catch (reason) {
      if (reason instanceof SignedOut) onSignedOut?.();
      else { setError("Couldn’t create the link. Check the list before trying again."); setReload((n) => n + 1); }
    } finally { setBusy(false); }
  }
  async function revoke(shareId: string) {
    if (busy) return;
    setBusy(true); setError("");
    try { await revokeSessionShare(workspaceId, shareId); setReload((n) => n + 1); setUrl(null); }
    catch (reason) {
      if (reason instanceof SignedOut) onSignedOut?.();
      else { setError("Couldn’t confirm revocation. The list is being refreshed."); setReload((n) => n + 1); }
    } finally { setBusy(false); }
  }
  async function copy(value: string, label: string) {
    try { await navigator.clipboard.writeText(value); setNotice(`${label} copied`); }
    catch { setNotice(`Couldn’t copy ${label.toLowerCase()}`); }
  }
  return <div className="relative">
    <Button id="session-share-trigger" variant="ghost" size="sm" aria-expanded={open} aria-controls="session-share-panel" onClick={() => open ? close() : setOpen(true)}><Link2 aria-hidden="true" /> Share</Button>
    {open && <section id="session-share-panel" aria-label="Share session" className="fixed inset-x-4 top-20 z-50 max-h-[calc(100dvh-6rem)] overflow-y-auto rounded-lg border border-border bg-background p-4 text-sm shadow-lg sm:absolute sm:inset-x-auto sm:right-0 sm:top-auto sm:mt-2 sm:w-[360px]">
      <div className="flex items-center justify-between gap-3"><h2 className="font-semibold">Share this session</h2><Button variant="ghost" size="xs" aria-label="Close share panel" onClick={close}><X aria-hidden="true" /></Button></div>
      <p className="mt-2 text-muted-foreground">Anyone with the link sees the title and short summary. Signed-in people can read the full session. Check it for private material before sharing.</p>
      <label className="mt-4 block text-xs font-medium" htmlFor="share-expiry">Link expires in</label>
      <select id="share-expiry" className="mt-1 w-full rounded-md border border-input bg-background px-2 py-2" value={days} onChange={(event) => setDays(Number(event.target.value))}><option value={1}>1 day</option><option value={7}>7 days</option><option value={30}>30 days</option></select>
      <Button className="mt-3" size="sm" disabled={busy} onClick={() => void create()}>Create link</Button>
      {url && <div className="mt-3 rounded-md border border-border p-3"><p className="break-all text-xs">{url}</p><p className="mt-2 text-xs text-muted-foreground">Save this link now. It cannot be shown again.</p><div className="mt-2 flex flex-wrap gap-2"><Button variant="outline" size="xs" onClick={() => void copy(url, "Link")}>Copy link</Button><Button variant="outline" size="xs" onClick={() => void copy(`Please open this shared Agent Relay session: ${url}`, "Message")}>Copy message for agent</Button></div></div>}
      {notice && <p role="status" className="mt-2 text-xs">{notice}</p>}
      {error && <p role="alert" className="mt-2 text-xs text-destructive">{error}</p>}
      <h3 className="mt-5 border-t border-border pt-3 text-xs font-medium">Active links</h3>
      {shares.filter((share) => share.status === "active").length === 0 && <p className="mt-2 text-xs text-muted-foreground">No active links.</p>}
      <ul className="mt-2 max-h-48 space-y-3 overflow-auto">{shares.filter((share) => share.status === "active").map((share) => <li key={share.id} className="rounded-md border border-border p-2 text-xs"><p>Expires {dateTime(share.expiresAt)} · {share.openCount} opens</p><p className="mt-1 text-muted-foreground">Saved by {share.savedBy.length ? share.savedBy.map((person) => person.name).join(", ") : "no one yet"}</p><Button variant="ghost" size="xs" disabled={busy} className="mt-1" onClick={() => void revoke(share.id)}>Revoke</Button></li>)}</ul>
    </section>}
  </div>;
}
