// "Share" on a session page: one link to this session that its owner can hand
// to anyone's agent. The link is in this component's memory only, from the
// create answer until the panel closes; it is never stored, logged or counted.
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Check, Copy, Share2 } from "lucide-react";
import { SignedOut } from "../../api/client";
import { loginHref } from "../../app-path";
import { useProductCapabilities } from "../../features/product-capabilities";
import { Dialog } from "../../shell/dialog";
import { Button, Input, Skeleton, Switch } from "../../shell/ui";
import { shortDate } from "../data";
import { ToggleGroup, ToggleGroupItem } from "../visualizations/view-toggle";
import {
  agentMessage,
  createProblem,
  sessionShareApi,
  SHARE_DAYS,
  type ShareDays,
  type ShareLink,
} from "./share-api";

type Props = {
  workspaceId: string;
  sessionId: string;
  source: string;
  onSignedOut?: () => void;
};

export function ShareSession(props: Props) {
  const { status, capabilities } = useProductCapabilities();
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  if (status !== "ready" || !capabilities.session_shares) return null;
  return (
    <>
      <Button variant="ghost" size="sm" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <Share2 aria-hidden="true" />
        Share
      </Button>
      {open && (
        <Dialog title="Share session" busy={creating} onClose={() => setOpen(false)}>
          <SharePanel
            {...props}
            offersPreview={capabilities.session_share_preview}
            creating={creating}
            setCreating={setCreating}
          />
        </Dialog>
      )}
    </>
  );
}

/** How often the open panel asks who has opened its links. */
const CHECK_MS = 15_000;

const dayLabel = (days: ShareDays) => (days === 1 ? "1 day" : `${days} days`);

function SharePanel({
  workspaceId,
  sessionId,
  source,
  onSignedOut,
  offersPreview,
  creating,
  setCreating,
}: Props & {
  /** The server can show a link's first messages before sign-in. */
  offersPreview: boolean;
  creating: boolean;
  setCreating: (value: boolean) => void;
}) {
  const [links, setLinks] = useState<ShareLink[] | null>(null);
  const [listFailed, setListFailed] = useState(false);
  const [days, setDays] = useState<ShareDays>(7);
  const [preview, setPreview] = useState(true);
  const previewId = useId();
  const [created, setCreated] = useState<{ id: string; url: string; expiresAt: string } | null>(null);
  const [problem, setProblem] = useState<{ text: string; signIn?: true } | null>(null);
  const live = useRef<AbortController | null>(null);
  // Counts this panel's writes: a list asked for before one is out of date.
  const writes = useRef(0);
  // Numbers the reads as they are asked, and the one now shown: answers can
  // come out of order, and an older one never replaces a newer one.
  const reads = useRef(0);
  const shown = useRef(0);
  // Links known to have ended: a create answer that arrives later can't undo that.
  const over = useRef(new Set<string>());
  const session = { workspaceId, sessionId, source };
  const key = JSON.stringify(session);

  const reread = useCallback(async () => {
    const signal = live.current?.signal;
    let value: ShareLink[];
    let asked: number;
    let turn: number;
    do {
      asked = writes.current;
      turn = reads.current += 1;
      value = await sessionShareApi.links(JSON.parse(key) as typeof session, signal);
    } while (asked !== writes.current && !signal?.aborted);
    if (signal?.aborted) return value;
    for (const row of value) if (row.status !== "active") over.current.add(row.id);
    if (turn < shown.current) return value;
    shown.current = turn;
    setLinks(value);
    setListFailed(false);
    // It may have been ended elsewhere; its URL is no use then.
    setCreated((made) => (value.some((row) => row.id === made?.id && row.status !== "active") ? null : made));
    return value;
  }, [key]);

  const load = useCallback(async () => {
    const signal = live.current?.signal;
    const before = shown.current;
    try {
      await reread();
    } catch (error) {
      if (signal?.aborted) return;
      if (error instanceof SignedOut) return onSignedOut?.();
      // Another read has filled the list meanwhile.
      if (shown.current !== before) return;
      setListFailed(true);
    }
  }, [reread, onSignedOut]);

  useEffect(() => {
    live.current = new AbortController();
    const request = live.current;
    queueMicrotask(() => {
      if (!request.signal.aborted) void load();
    });
    return () => request.abort();
  }, [load]);

  // Who opened a link changes while the panel is open. A failed check keeps
  // what is shown; the next one may succeed.
  const listed = links !== null && !listFailed;
  useEffect(() => {
    if (!listed) return;
    let asking = false;
    const check = () => {
      if (asking || document.visibilityState !== "visible") return;
      asking = true;
      reread()
        .catch((error: unknown) => {
          if (error instanceof SignedOut && !live.current?.signal.aborted) onSignedOut?.();
        })
        .finally(() => {
          asking = false;
        });
    };
    const timer = setInterval(check, CHECK_MS);
    window.addEventListener("focus", check);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", check);
    };
  }, [listed, reread, onSignedOut]);

  async function create() {
    if (creating) return;
    const signal = live.current?.signal;
    setCreating(true);
    setProblem(null);
    try {
      const value = await sessionShareApi.create(session, days, offersPreview ? preview : undefined);
      if (signal?.aborted) return;
      writes.current += 1;
      if (over.current.has(value.share.id)) return;
      setCreated({ id: value.share.id, url: value.url, expiresAt: value.share.expiresAt });
      setLinks((rows) => [value.share, ...(rows ?? []).filter((row) => row.id !== value.share.id)]);
    } catch (error) {
      if (signal?.aborted) return;
      if (error instanceof SignedOut) return onSignedOut?.();
      const found = createProblem(error);
      setProblem(found);
      // The answer can be lost after the link was made, so show what exists.
      if (found.unsure) void load();
    } finally {
      setCreating(false);
    }
  }

  const active = links?.filter((link) => link.status === "active") ?? [];
  const ended = links?.filter((link) => link.status !== "active") ?? [];
  return (
    <div className="flex flex-col gap-5">
      {created ? (
        <section aria-label="New link" className="flex flex-col gap-3">
          <p role="status" className="leading-6 text-muted-foreground">
            Link ready. Copy it now: it can’t be shown again. It works until{" "}
            {shortDate(created.expiresAt)}.
          </p>
          <Input
            readOnly
            aria-label="Share link"
            value={created.url}
            onFocus={(event) => event.currentTarget.select()}
            className="font-mono text-xs selection:text-foreground! md:text-xs"
          />
          <div className="flex flex-wrap gap-2">
            <CopyButton autoFocus variant="default" text={created.url} label="Copy link" />
            <CopyButton variant="outline" text={agentMessage(created.url)} label="Copy message for an agent" />
          </div>
        </section>
      ) : (
        <section aria-label="Create a link" className="flex flex-col gap-3">
          <p className="leading-6 text-muted-foreground">
            Anyone with the link can sign in and read the full session. Check it
            for private material first.
          </p>
          {offersPreview && (
            <div className="flex items-start gap-3">
              <Switch
                id={previewId}
                aria-describedby={`${previewId}-about`}
                checked={preview}
                disabled={creating}
                onCheckedChange={setPreview}
              />
              <div className="flex min-w-0 flex-col gap-1">
                <label htmlFor={previewId}>Show a short preview before sign-in</label>
                <p id={`${previewId}-about`} className="text-xs leading-5 text-muted-foreground">
                  {preview
                    ? "Anyone with the link can read your first messages without signing in: up to 3, about 1,500 characters. The agent’s answers are never shown. The preview stays empty where a session doesn’t clearly record who wrote what: for now, with every agent except Claude Code."
                    : "Nobody can read any of the session without signing in."}
                </p>
              </div>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <ToggleGroup
              aria-label="Link works for"
              value={String(days)}
              onValueChange={(value) => setDays(Number(value) as ShareDays)}
            >
              {SHARE_DAYS.map((option) => (
                <ToggleGroupItem key={option} value={String(option)} disabled={creating}>
                  {dayLabel(option)}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <Button size="sm" disabled={creating} onClick={() => void create()}>
              {creating ? "Creating…" : "Create link"}
            </Button>
          </div>
          {problem && (
            <p role="alert">
              {problem.text}
              {problem.signIn && (
                <>
                  {" "}
                  <a href={loginHref()} className="underline underline-offset-4">
                    Sign in again
                  </a>{" "}
                  to share this session.
                </>
              )}
            </p>
          )}
        </section>
      )}

      {links === null && !listFailed && (
        <div role="status" aria-label="Loading links…">
          <Skeleton className="h-10 w-full" />
        </div>
      )}
      {listFailed && (
        <div className="flex items-center justify-between gap-3">
          <p role="alert">Couldn’t load this session’s links.</p>
          <Button variant="outline" size="sm" onClick={() => void load()}>
            Retry
          </Button>
        </div>
      )}
      {active.length > 0 && (
        <section aria-label="Active links">
          <h3 className="pb-1 text-xs font-medium text-muted-foreground">Active links</h3>
          <ul className="divide-y divide-border border-y border-border">
            {active.map((link) => (
              <LinkRow
                key={link.id}
                link={link}
                showsPreview={offersPreview || link.preview}
                revoke={() => sessionShareApi.revoke(workspaceId, link.id)}
                stillWorks={async () => {
                  writes.current += 1;
                  return (await reread()).some((row) => row.id === link.id && row.status === "active");
                }}
                onRevoked={() => {
                  writes.current += 1;
                  over.current.add(link.id);
                  // Another link's URL stays: it can't be shown again.
                  setCreated((value) => (value?.id === link.id ? null : value));
                  setLinks((rows) =>
                    rows?.map((row) => (row.id === link.id ? { ...row, status: "revoked" } : row)) ?? null,
                  );
                }}
                onSignedOut={onSignedOut}
              />
            ))}
          </ul>
        </section>
      )}
      {ended.length > 0 && (
        <details className="text-xs text-muted-foreground">
          <summary className="cursor-pointer rounded hover:text-foreground">
            {ended.length} ended {ended.length === 1 ? "link" : "links"}
          </summary>
          <ul className="flex flex-col gap-1.5 pt-2">
            {ended.map((link) => (
              <li key={link.id}>
                {link.status === "revoked" ? "Revoked" : "Expired"} · created{" "}
                {shortDate(link.createdAt)} · {usage(link)}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function usage({ openCount, savedBy }: ShareLink) {
  const opens =
    openCount === 0 ? "Not opened yet" : `Opened by ${openCount} ${openCount === 1 ? "person" : "people"}`;
  return savedBy.length ? `${opens} · Saved by ${savedBy.map((person) => person.name || "someone").join(", ")}` : opens;
}

function LinkRow({
  link,
  showsPreview,
  revoke,
  stillWorks,
  onRevoked,
  onSignedOut,
}: {
  link: ShareLink;
  /** Say whether this link has a preview. */
  showsPreview: boolean;
  revoke: () => Promise<void>;
  /** Reads the links again, for a revoke whose answer was an error. */
  stillWorks: () => Promise<boolean>;
  onRevoked: () => void;
  onSignedOut?: () => void;
}) {
  const [step, setStep] = useState<"idle" | "confirm" | "busy" | "failed" | "unsure">("idle");
  async function submit() {
    if (step === "busy") return;
    setStep("busy");
    try {
      await revoke();
      onRevoked();
    } catch (error) {
      if (error instanceof SignedOut) return onSignedOut?.();
      // It may have been revoked all the same, so the list decides.
      try {
        if (await stillWorks()) setStep("failed");
        else onRevoked();
      } catch (failure) {
        if (failure instanceof SignedOut) return onSignedOut?.();
        setStep("unsure");
      }
    }
  }
  return (
    <li className="flex flex-col gap-2 py-2.5">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p>Works until {shortDate(link.expiresAt)}</p>
          <p className="break-words text-xs text-muted-foreground">
            {usage(link)}
            {showsPreview && (link.preview ? " · Preview before sign-in" : " · No preview")}
          </p>
        </div>
        {step === "idle" && (
          <Button
            variant="ghost"
            size="sm"
            aria-label={`Revoke the link that works until ${shortDate(link.expiresAt)}`}
            onClick={() => setStep("confirm")}
          >
            Revoke
          </Button>
        )}
      </div>
      {step !== "idle" && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p role={step === "failed" || step === "unsure" ? "alert" : undefined} className="text-xs">
            {step === "failed"
              ? "Couldn’t revoke the link. It still works. Please try again."
              : step === "unsure"
                ? "Couldn’t confirm that the link stopped working. Please try again."
              : "The link stops working, also for people who saved it."}
          </p>
          <span className="flex gap-1">
            <Button variant="ghost" size="sm" disabled={step === "busy"} onClick={() => setStep("idle")}>
              Keep
            </Button>
            <Button autoFocus variant="destructive" size="sm" disabled={step === "busy"} onClick={() => void submit()}>
              {step === "busy" ? "Revoking…" : "Revoke"}
            </Button>
          </span>
        </div>
      )}
    </li>
  );
}

function CopyButton({
  text,
  label,
  variant,
  autoFocus,
}: {
  text: string;
  label: string;
  variant: "default" | "outline";
  autoFocus?: boolean;
}) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  useEffect(() => {
    if (state !== "copied") return;
    const timer = setTimeout(() => setState("idle"), 2_000);
    return () => clearTimeout(timer);
  }, [state]);
  return (
    <Button
      variant={variant}
      size="sm"
      autoFocus={autoFocus}
      onClick={() =>
        // Absent on plain-HTTP self-hosted sites; the field stays selectable.
        void Promise.resolve()
          .then(() => navigator.clipboard.writeText(text))
          .then(() => setState("copied"), () => setState("failed"))
      }
    >
      {state === "copied" ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      <span aria-live="polite">
        {state === "copied" ? "Copied" : state === "failed" ? "Couldn’t copy" : label}
      </span>
    </Button>
  );
}
