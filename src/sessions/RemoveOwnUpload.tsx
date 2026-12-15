import { useEffect, useId, useRef, useState } from "react";
import { CloudOff } from "lucide-react";
import { getAccount, SignedOut as AccountSignedOut } from "../api/client";
import { ApiError, SignedOut } from "../admin/api";
import { useProductCapabilities } from "../features/product-capabilities";
import { Button, CardDescription } from "../shell/ui";
import { SessionConfirmation } from "./DeleteSession";
import { removeOwnUploadedCopy } from "./own-upload-api";

type Props = {
  accountId: string;
  workspaceId: string;
  sessionId: string;
  source: string;
  onSignedOut?: () => void;
};

/** Removes only the signed-in member's uploaded copy; permanent erase is separate. */
export function RemoveOwnUpload(props: Props) {
  const { status, capabilities, uploadRemovalFresh } = useProductCapabilities();
  return <RemoveOwnUploadControl
    {...props}
    available={Boolean(props.accountId) && status === "ready" && capabilities.session_upload_remove_own && uploadRemovalFresh}
  />;
}

function RemoveOwnUploadControl({ accountId, workspaceId, sessionId, source, onSignedOut, available }: Props & { available: boolean }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [completed, setCompleted] = useState(false);
  const [retryUntil, setRetryUntil] = useState(0);
  const [identityChanged, setIdentityChanged] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const inFlight = useRef(false);
  const request = useRef<AbortController | null>(null);
  const descriptionId = useId();

  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (!retryUntil) return;
    const timer = window.setTimeout(() => setRetryUntil(0), Math.max(0, retryUntil - Date.now()));
    return () => window.clearTimeout(timer);
  }, [retryUntil]);

  function close() {
    // The request may finish after the dialog closes. Keep it in flight so a
    // second click cannot send a duplicate; its result remains authoritative.
    setConfirming(false);
    if (!busy && !retryUntil) setError(null);
  }

  async function remove() {
    if (!available || identityChanged || inFlight.current || completed || Date.now() < retryUntil) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    const controller = new AbortController();
    request.current = controller;
    try {
      // The dashboard account can outlive a sign-out in another tab. Bind
      // each confirmed attempt to the member and workspace that opened it.
      const account = await getAccount(controller.signal);
      if (account.user.id !== accountId || account.currentWorkspace?.id !== workspaceId) {
        setIdentityChanged(true);
        setConfirming(false);
        setRetryUntil(0);
        return;
      }
      await removeOwnUploadedCopy(workspaceId, sessionId, source, controller.signal);
      if (!controller.signal.aborted) {
        setCompleted(true);
        setConfirming(false);
      }
    } catch (failure) {
      if (controller.signal.aborted) return;
      if (failure instanceof SignedOut || failure instanceof AccountSignedOut) {
        onSignedOut?.();
        return;
      }
      if (failure instanceof ApiError && failure.status === 503 &&
          failure.retryAfterMs !== null && failure.retryAfterMs > 0 && failure.retryAfterMs <= 300_000) {
        setRetryUntil(Date.now() + failure.retryAfterMs);
        const seconds = Math.ceil(failure.retryAfterMs / 1000);
        setError(`Cloud could not remove your copy right now. Wait ${seconds} ${seconds === 1 ? "second" : "seconds"}, then retry.`);
      } else {
        setError("Cloud could not remove your copy. Please retry.");
      }
    } finally {
      if (request.current === controller) request.current = null;
      inFlight.current = false;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  // A refresh hides the action without throwing away an in-flight request or
  // its backoff. A fresh true capability answer restores that same state.
  if (!available) return null;

  if (identityChanged) {
    return <p role="alert" className="max-w-sm text-xs">Your sign-in or workspace changed. Reload this page before removing a Cloud copy.</p>;
  }

  if (completed) {
    return (
      <p role="status" className="max-w-sm text-xs text-muted-foreground">
        Your account&apos;s Cloud copy is no longer available. Local history and teammates&apos; uploads remain.
      </p>
    );
  }

  return (
    <>
      <div className="flex flex-col items-start">
        <Button ref={opener} variant="ghost" size="sm" onClick={() => setConfirming(true)}>
          <CloudOff aria-hidden="true" />
          Remove my Cloud copy
        </Button>
        {error && !confirming && <p role="alert" className="max-w-sm text-xs">{error}</p>}
      </div>
      {confirming && (
        <SessionConfirmation
          title="Remove your Cloud copy?"
          descriptionId={descriptionId}
          opener={opener}
          busy={busy}
          onClose={close}
        >
          <CardDescription id={descriptionId}>
            This removes only the copy uploaded by your account and stops future uploads of this session from your account. Your local history stays on your device, and copies uploaded by teammates remain. This cannot be undone here.
          </CardDescription>
          <div className="mt-4 flex gap-2">
            <Button variant="destructive" size="sm" disabled={busy || retryUntil !== 0} onClick={() => void remove()}>
              {busy ? "Removing…" : error ? "Retry removal" : "Yes, remove my copy"}
            </Button>
            <Button variant="ghost" size="sm" data-cancel-confirmation onClick={close}>
              Cancel
            </Button>
          </div>
          {busy && <p role="status" className="mt-3 text-sm text-muted-foreground">Removing your Cloud copy…</p>}
          {error && <p role="alert" className="mt-3 text-sm">{error}</p>}
        </SessionConfirmation>
      )}
    </>
  );
}
