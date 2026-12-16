// Hard delete of one session: owners/admins for any session, a member for a
// session they own. relaycontrol and the session pipeline enforce both; which
// control is shown here is only presentation.
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { Trash2 } from "lucide-react";
import { adminApi, canManage, SignedOut } from "../admin/api";
import { erasureOutcome } from "../admin/contracts";
import { useProductCapabilities } from "../features/product-capabilities";
import { setFlashNotice } from "../shell/flash-notice";
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../shell/ui";

/** How long the dialog shows an accepted erase before closing by itself. */
export const DELETE_CONFIRMATION_MS = 2_500;
const HIDDEN_NOTICE =
  "This session is now hidden from everyone. Stored data is still being erased, which can take up to 48 hours.";

type DeleteSessionProps = {
  workspaceId: string;
  source: string;
  sessionId: string;
  /** User ids recorded on the session's transcript; a member sees the control only when this is exactly them. */
  owners?: readonly string[];
  onDeleted: () => void;
  onSignedOut?: () => void;
};

export function DeleteSession(props: DeleteSessionProps) {
  const { status, capabilities } = useProductCapabilities();
  // Only a server capability admits this control. Unmount it (and any
  // confirmation) when Control revokes availability; role checks stay inside.
  return status === "ready" &&
    (capabilities.session_delete || capabilities.session_delete_own) ? (
    <DeleteSessionControl
      {...props}
      operatorDelete={capabilities.session_delete}
      ownDelete={capabilities.session_delete_own}
    />
  ) : null;
}

function DeleteSessionControl({
  workspaceId,
  source,
  sessionId,
  owners = [],
  operatorDelete,
  ownDelete,
  onDeleted,
  onSignedOut,
}: DeleteSessionProps & { operatorDelete: boolean; ownDelete: boolean }) {
  const [caller, setCaller] = useState<{
    organization: string;
    userId: string;
    manager: boolean;
  } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [started, setStarted] = useState<string | null>(null);
  // The accepted erase already hides the session, so its page is left.
  const [hidden, setHidden] = useState(false);
  const [unverified, setUnverified] = useState(false);
  const [requestId, setRequestId] = useState<string | null>(null);
  const warning = useRef<HTMLParagraphElement>(null);
  // The warning replaces both the dialog and its opener, so the dialog cleanup
  // has nothing to return focus to. Move focus to the warning, unless the
  // operator already moved on (dismissed the dialog and focused elsewhere).
  useEffect(() => {
    if (!unverified) return;
    const active = document.activeElement;
    if (!active || active === document.body || !active.isConnected) warning.current?.focus();
  }, [unverified]);
  const mounted = useRef(true);
  const deleteButton = useRef<HTMLButtonElement>(null);
  const inFlight = useRef(false);
  const descriptionId = useId();
  const leave = useRef(onDeleted);
  useEffect(() => {
    leave.current = onDeleted;
  }, [onDeleted]);

  // An accepted erase: the dialog shows the confirmation briefly, then closes
  // by itself. A hidden session's page is left for the list, with the
  // confirmation carried over as a notice. Unmounting cancels the timer, so
  // someone who already moved on is never navigated.
  useEffect(() => {
    if (!started || !confirming) return;
    const timer = window.setTimeout(() => {
      setConfirming(false);
      if (hidden) {
        setFlashNotice(started);
        leave.current();
      }
    }, DELETE_CONFIRMATION_MS);
    return () => window.clearTimeout(timer);
  }, [started, confirming, hidden]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    const abort = new AbortController();
    adminApi.context(abort.signal).then(
      (context) =>
        setCaller({
          organization: context.currentOrganization.id,
          userId: context.user.id,
          manager: canManage(context.currentOrganization.role),
        }),
      () => undefined,
    );
    return () => abort.abort();
  }, []);

  // Owners/admins delete any session; a member only one recorded as theirs
  // alone. The server re-checks both: a member's delete goes to the pipeline's
  // owner-only erase, which refuses a session they do not own.
  const own =
    !!caller &&
    !caller.manager &&
    ownDelete &&
    owners.length === 1 &&
    owners[0] === caller.userId;
  const organization =
    caller && ((caller.manager && operatorDelete) || own)
      ? caller.organization
      : null;
  // Permission gone (capability revoked, role or recorded people changed):
  // close any open confirmation, so it cannot reopen by itself if permission
  // comes back. Adjusting state during render, as React recommends.
  // When the role or the recorded people change, a request already sent keeps
  // its dialog, result and navigation. (A capability revoked by Control
  // unmounts the whole control in DeleteSession, by design.)
  const settled = !busy && !started && !error;
  if (!organization && confirming && settled) setConfirming(false);
  if (!organization && !unverified && settled) return null;

  async function erase(id: string) {
    // Closing/reopening the dialog must not start a second request while the
    // first is unresolved, including clicks before React commits disabled.
    if (inFlight.current || started || unverified) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      const receipt = await adminApi.hardDeleteSession(id, {
        workspaceId,
        source,
        sessionId,
      });
      const outcome = erasureOutcome(receipt);
      if (outcome === "erased") {
        // Never navigate someone who has already moved on to another page.
        if (mounted.current) {
          setConfirming(false);
          setFlashNotice("Session deleted.");
          onDeleted();
        }
        return;
      }
      if (outcome === "failed") {
        setError("The session could not be fully erased. Please try again.");
        return;
      }
      if (outcome === "erased_unverified") {
        // Terminal, but never shown as completed: close the dialog and offer
        // no retry. The session stays put so the operator sees the result.
        setRequestId(receipt.requestId ?? null);
        setUnverified(true);
        setConfirming(false);
        return;
      }
      // "Hidden" and "erased" are different states; only completed means erased.
      setHidden(receipt.unreadable);
      setStarted(receipt.unreadable ? HIDDEN_NOTICE : "Deletion is in progress.");
    } catch (failure) {
      if (failure instanceof SignedOut) {
        onSignedOut?.();
        return;
      }
      setError(
        failure instanceof Error
          ? failure.message
          : "The session could not be deleted.",
      );
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  if (unverified) {
    return (
      <p
        ref={warning}
        tabIndex={-1}
        role="status"
        className="max-w-sm rounded-md border border-[var(--status-warning)] bg-[var(--status-warning-soft)] p-2 text-xs text-foreground"
      >
        Session erased. Some older background data written before this update
        can&apos;t be confirmed as removed; it is re-checked automatically for a limited time.
        {requestId ? (
          <>
            {" "}
            Request ID: <code className="select-all">{requestId}</code>
          </>
        ) : null}
      </p>
    );
  }
  if (started && !confirming) {
    return (
      <p role="status" className="max-w-sm text-xs text-muted-foreground">
        {started}
      </p>
    );
  }
  function close() {
    setConfirming(false);
    setError(null);
    // Closing an accepted erase early leaves the hidden session's page now.
    if (started && hidden) {
      setFlashNotice(started);
      onDeleted();
    }
  }

  return (
    <>
      <Button
        ref={deleteButton}
        variant="ghost"
        size="sm"
        onClick={() => setConfirming(true)}
      >
        <Trash2 aria-hidden="true" />
        Delete session
      </Button>
      {confirming && (
        <SessionConfirmation
          onClose={close}
          opener={deleteButton}
          busy={busy}
          descriptionId={descriptionId}
          title="Confirm delete session"
        >
          <CardDescription id={descriptionId}>
            {own
              ? "Permanently delete your session and everything derived from it? Nobody in your organization will be able to see it again. This can't be undone."
              : "Permanently delete this session and everything derived from it for your whole organization? This can't be undone. The person who ran it stays a member."}
          </CardDescription>
          <div className="mt-4 flex gap-2">
            <Button
              variant="destructive"
              size="sm"
              disabled={busy || !!started || !organization}
              onClick={() => organization && void erase(organization)}
            >
              Yes, delete session
            </Button>
            <Button
              variant="ghost"
              size="sm"
              data-cancel-confirmation
              onClick={close}
            >
              Cancel
            </Button>
          </div>
          {busy && (
            <p role="status" className="mt-3 text-sm text-muted-foreground">
              Deletion is in progress.
            </p>
          )}
          {started && (
            <p role="status" className="mt-3 text-sm text-muted-foreground">
              {started}
            </p>
          )}
          {error && <p role="alert">{error}</p>}
        </SessionConfirmation>
      )}
    </>
  );
}

// Match InviteMemberDialog's portal, background isolation and focus behavior.
// There is no shared Dialog primitive in the self-hosted shell.
export function SessionConfirmation({
  onClose,
  opener,
  busy,
  descriptionId,
  title,
  children,
}: {
  onClose: () => void;
  opener: RefObject<HTMLButtonElement | null>;
  busy: boolean;
  descriptionId: string;
  title: string;
  children: ReactNode;
}) {
  const overlay = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  const titleId = useId();
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);
  useEffect(() => {
    const panel = dialog.current!;
    const trigger = opener.current;
    const cancel = panel.querySelector<HTMLButtonElement>(
      "[data-cancel-confirmation]",
    )!;
    const background = [...document.body.children]
      .filter(
        (element): element is HTMLElement =>
          element instanceof HTMLElement && element !== overlay.current,
      )
      .map((element) => ({
        element,
        hidden: element.getAttribute("aria-hidden"),
        inert: element.hasAttribute("inert"),
      }));
    for (const { element } of background) {
      element.setAttribute("aria-hidden", "true");
      element.setAttribute("inert", "");
    }
    cancel.focus();
    function onFocus(event: FocusEvent) {
      if (!panel.contains(event.target as Node)) cancel.focus();
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        close.current();
        return;
      }
      if (event.key !== "Tab") return;
      const buttons = [
        ...panel.querySelectorAll<HTMLButtonElement>("button:not([disabled])"),
      ];
      const first = buttons[0]!;
      const last = buttons[buttons.length - 1]!;
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !panel.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (
        !event.shiftKey &&
        (active === last || !panel.contains(active))
      ) {
        event.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", onKey);
    document.addEventListener("focusin", onFocus);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("focusin", onFocus);
      for (const { element, hidden, inert } of background) {
        if (hidden === null) element.removeAttribute("aria-hidden");
        else element.setAttribute("aria-hidden", hidden);
        if (!inert) element.removeAttribute("inert");
      }
      if (trigger?.isConnected) trigger.focus();
    };
  }, [opener]);
  return createPortal(
    <div
      ref={overlay}
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div
        className="absolute inset-0 bg-[var(--overlay)] backdrop-blur-sm"
        aria-hidden="true"
      />
      <div
        ref={dialog}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        aria-busy={busy}
        className="relative max-h-full w-full max-w-lg overflow-y-auto"
      >
        <Card>
          <CardHeader className="bg-[var(--surface-strong)]">
            <CardTitle id={titleId}>{title}</CardTitle>
          </CardHeader>
          <CardContent className="pt-4">{children}</CardContent>
        </Card>
      </div>
    </div>,
    document.body,
  );
}
