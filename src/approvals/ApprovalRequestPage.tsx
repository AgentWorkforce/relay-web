import { useEffect, useRef, useState } from "react";
import { Check, X } from "lucide-react";
import { getAccount, SignedOut } from "../api/client";
import type { Account } from "../api/contracts";
import { appPath, approvalsViewEnabled, loginHref } from "../app-path";
import { primaryAction } from "../device/DevicePage";
import { BrandLockup } from "../shell/brand";
import { branding } from "../shell/branding";
import {
  approvalsApi,
  ApprovalsError,
  ApprovalsSignedOut,
  conditionsText,
  HARD_LIMIT_CLASSES,
  isApprovalRequestId,
  NOT_YOURS,
  type ApprovalRequest,
} from "./api";

const secondaryAction =
  "inline-flex min-h-10 items-center justify-center rounded-md border border-[#496174] bg-transparent px-4 text-sm font-medium text-[#e8f0f7] transition-colors hover:bg-[#24394b] active:bg-[#1c3041] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#80bfe5] disabled:cursor-not-allowed disabled:opacity-50";

/** How long a lapsed request waits before it is read again, after the first read. */
const RECHECK_MS = 5_000;

const STATUS_TEXT: Record<ApprovalRequest["status"] | "lapsed", string> = {
  lapsed: "This request’s time is up. Checking whether it was decided…",
  pending: "Waiting for your decision.",
  approved: "You approved this. The requester can now use it for these exact actions.",
  denied: "You denied this. Nothing was approved.",
  expired: "This request expired before it was decided. Nothing was approved.",
};

/**
 * The one-tap approve link a delegate's `request_owner_approval` returns
 * (Cloud's app/dashboard/approvals/[requestId]). It only renders: approving
 * or denying is a JSON write from this origin under the signed-in person's own
 * session, and Control answers only the request's owner.
 */
export function ApprovalRequestPage(props: {
  requestId: string;
  /** The link's `?workspace=`; the signed-in workspace when absent. */
  workspace: string | null;
  /** Leaves for sign-in; replaceable in tests. */
  navigate?: (url: string) => void;
}) {
  const brand = branding();
  const navigate = props.navigate ?? ((url: string) => window.location.replace(url));
  const [account, setAccount] = useState<Account | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [request, setRequest] = useState<ApprovalRequest | null>(null);
  const [failure, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Deadline checks for a request whose expiry passed while this page was
  // open: which request, and how many reads have been asked for.
  const [check, setCheck] = useState<{ id: string | null; n: number }>({ id: null, n: 0 });
  const lapsed = check.n > 0 ? check.id : null;
  // Bumped when a decision starts: a deadline read begun before it is stale.
  const decisions = useRef(0);
  const workspace = props.workspace ?? account?.currentWorkspace?.id ?? null;
  // A malformed id or no workspace at all is never sent to Control.
  const answerable = isApprovalRequestId(props.requestId) && workspace !== null;
  const error = failure ?? (account && !answerable ? NOT_YOURS : null);

  useEffect(() => {
    const attempt = new AbortController();
    getAccount(attempt.signal)
      .then((value) => {
        if (!attempt.signal.aborted) setAccount(value);
      })
      .catch((reason: unknown) => {
        if (attempt.signal.aborted) return;
        if (reason instanceof SignedOut) setSignedOut(true);
        else setError("Couldn’t check your sign-in. Reload to try again.");
      });
    return () => attempt.abort();
  }, []);

  // Sign in, then come back to this same link.
  useEffect(() => {
    if (signedOut) navigate(loginHref());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signedOut]);

  useEffect(() => {
    if (!account || !answerable || !workspace) return;
    const attempt = new AbortController();
    approvalsApi
      .getRequest(workspace, props.requestId, attempt.signal)
      .then((value) => {
        if (!attempt.signal.aborted) setRequest(value);
      })
      .catch((reason: unknown) => {
        if (attempt.signal.aborted) return;
        if (reason instanceof ApprovalsSignedOut) setSignedOut(true);
        else setError(reason instanceof Error ? reason.message : "Couldn’t load this request. Try again.");
      });
    return () => attempt.abort();
  }, [account, answerable, workspace, props.requestId]);

  // A pending request left open past its expiry offers no doomed Approve
  // (Control refuses a late decision regardless). It may have been decided
  // elsewhere meanwhile, so the page reads its final state again rather than
  // claiming it expired.
  // The timer only asks for a read; the read below runs on its own, so a
  // re-render while it is in flight never cancels it.
  useEffect(() => {
    if (request?.status !== "pending") return;
    const id = request.request_id;
    // A browser clock ahead of Control's can read it back still pending: check
    // again no sooner than RECHECK_MS, never in a tight loop.
    const due = Math.max(0, Date.parse(request.expires_at) - Date.now());
    const wait = Math.min(lapsed === id ? Math.max(due, RECHECK_MS) : due, 2_147_483_647);
    const timer = window.setTimeout(() => setCheck((last) => ({ id, n: last.n + 1 })), wait);
    return () => window.clearTimeout(timer);
  }, [request, lapsed]);

  useEffect(() => {
    if (check.n === 0 || !check.id || !workspace) return;
    const attempt = new AbortController();
    const started = decisions.current;
    const stale = () => attempt.signal.aborted || started !== decisions.current;
    approvalsApi
      .getRequest(workspace, check.id, attempt.signal)
      .then((value) => {
        if (stale()) return;
        // A decided request never goes back to pending on an older read.
        setRequest((shown) => (shown && shown.status !== "pending" && value.status === "pending" ? shown : value));
      })
      .catch((reason: unknown) => {
        if (stale()) return;
        if (reason instanceof ApprovalsSignedOut) setSignedOut(true);
        else {
          if (reason instanceof ApprovalsError && (reason.status === 404 || reason.code === "unreadable")) setRequest(null);
          setError(reason instanceof Error ? reason.message : "Couldn’t check this request. Reload to try again.");
        }
      });
    return () => attempt.abort();
  }, [check, workspace]);

  async function decide(decision: "approve" | "deny") {
    if (!request || !workspace) return;
    decisions.current += 1;
    setBusy(true);
    setError(null);
    try {
      setRequest(await approvalsApi.decide(workspace, request.request_id, decision));
    } catch (reason) {
      if (reason instanceof ApprovalsSignedOut) setSignedOut(true);
      else {
        // Gone, not this person's, or unreadable: nothing is left to decide here.
        if (reason instanceof ApprovalsError && (reason.status === 404 || reason.code === "unreadable")) setRequest(null);
        setError(reason instanceof Error ? reason.message : "That didn’t go through. Try again.");
      }
    } finally {
      setBusy(false);
    }
  }

  const name = request ? `@${request.requester.name}` : null;
  const filedBy = request?.delegatee
    ? `Filed by ${name} for ${request.delegatee.address}`
    : `${name} asks you to approve these exact actions.`;
  // Past its deadline but not yet read again: neither pending nor known.
  const status: ApprovalRequest["status"] | "lapsed" | null = request
    ? request.status === "pending" && lapsed === request.request_id
      ? "lapsed"
      : request.status
    : null;

  return (
    <div className="min-h-dvh bg-[#101c29] text-[#e8f0f7]">
      <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center px-6 py-12 sm:py-16">
        <a
          href={appPath()}
          aria-label={`${brand.productName} home`}
          className="mb-8 flex w-fit shrink-0 items-center gap-2.5 rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#79b8de]"
        >
          <BrandLockup
            brand={brand}
            markClassName="h-6"
            wordmarkClassName="h-5 [--fg:#e8f0f7]"
            logoClassName="h-6 w-auto max-w-[200px] object-contain object-left"
            variant="dark"
          />
        </a>
        <div className="mb-9">
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Approval request</h1>
          <p className="mt-3 max-w-xl text-base leading-7 text-[#a9bdce]">
            {request
              ? filedBy
              : error
                ? "Nothing to decide here."
                : "Loading…"}
          </p>
          {account && (
            <p className="mt-3 text-sm text-[#a9bdce]">
              Signed in as{" "}
              <span className="font-medium text-[#e8f0f7]">{account.user.name || "your account"}</span>
              {account.currentWorkspace ? ` · ${account.currentWorkspace.name}` : ""}
            </p>
          )}
        </div>
        <section
          className="rounded-xl border border-[#30485e] bg-[#182838] p-6 sm:p-8"
          aria-label="Approval request"
        >
          {signedOut && (
            <p role="status" className="text-sm leading-7 text-[#e8f0f7]">
              Taking you to sign in…
            </p>
          )}
          {!signedOut && !request && !error && (
            <p role="status" className="text-sm leading-7 text-[#a9bdce]">
              Loading…
            </p>
          )}
          {request && (
            <div className="space-y-5">
              {request.environment && <p className="text-sm">Target environment <strong>{request.environment}</strong></p>}
              <ul className="flex flex-col gap-2" aria-label="Requested actions">
                {request.actions.map((action, index) => {
                  const only = conditionsText(action.conditions);
                  return (
                    <li
                      key={index}
                      className="rounded-md border border-[#30485e] bg-[#101c29] p-3"
                    >
                      <div className="font-medium">{action.class.replaceAll("_", " ")}</div>
                      <div className="break-all font-mono text-sm">{action.target}</div>
                      {only && <div className="mt-1 text-sm text-[#a9bdce]">{only}</div>}
                    </li>
                  );
                })}
              </ul>
              {request.note && (
                <p className="break-words text-sm leading-6">
                  <span className="font-medium">Reason from {name} (not verified): </span>
                  {request.note}
                </p>
              )}
              {request.actions.some((action) => HARD_LIMIT_CLASSES.has(action.class)) && (
                <p role="note" className="text-sm leading-6 text-[#a9bdce]">
                  Under many repositories’ rules, approving here does not by itself authorize a deploy, a secret
                  change or a destructive action: those can still need a code owner’s own direct go.
                </p>
              )}
              <p className="text-sm text-[#a9bdce]">
                {request.single_use ? "Each action can be used once. " : ""}
                {status === "pending" && (
                  <>
                    Decide before{" "}
                    <time dateTime={request.expires_at}>{new Date(request.expires_at).toLocaleString()}</time>.
                  </>
                )}
              </p>
              <div role="status" className="flex items-start gap-3">
                {status !== "pending" && status !== "lapsed" && (
                  <span
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#203e55] text-[#80bfe5]"
                    aria-hidden="true"
                  >
                    {status === "approved" ? (
                      <Check size={16} strokeWidth={2.5} />
                    ) : (
                      <X size={16} strokeWidth={2.5} />
                    )}
                  </span>
                )}
                <p className="text-sm leading-7">
                  {status === "approved" && request.delegatee
                    ? `You approved these actions for ${request.delegatee.address}.`
                    : STATUS_TEXT[status!]}
                </p>
              </div>
              {status === "pending" && (
                <div className="flex flex-col gap-3 sm:flex-row">
                  <button
                    type="button"
                    className={primaryAction}
                    disabled={busy}
                    onClick={() => void decide("approve")}
                  >
                    {busy ? "Working…" : "Approve"}
                  </button>
                  <button
                    type="button"
                    className={secondaryAction}
                    disabled={busy}
                    onClick={() => void decide("deny")}
                  >
                    Deny
                  </button>
                </div>
              )}
            </div>
          )}
          {error && (
            <p role="alert" className={`text-sm text-[#f3a5ad]${request ? " mt-4" : ""}`}>
              {error}
            </p>
          )}
        </section>
        {/* The inbox link only where the inbox is shown (off by default on self-host). */}
        {approvalsViewEnabled() && (
          <p className="mt-6 text-sm text-[#a9bdce]">
            <a href={`${appPath()}#/approvals`} className="underline underline-offset-4 hover:text-[#e8f0f7]">
              Everything waiting for you
            </a>
          </p>
        )}
      </main>
    </div>
  );
}
