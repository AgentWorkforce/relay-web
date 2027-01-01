// Sign out of this browser: relaycontrol's `POST /cloud/api/auth/logout`
// revokes this session only and clears its cookie (204). The session cookie
// has Path=/cloud and Control mounts logout only there, so the request always
// goes to that same-origin mount (like the `/cloud/api/auth/session` read in
// api/client.ts), whatever apiBasePath says. Control's CSRF check takes a
// cookie-authenticated write only as same-origin JSON, so the request mirrors
// the dashboard's other writes (admin/api.ts `call`).
import { useCallback, useEffect, useRef, useState } from "react";
import type { Account } from "../api/contracts";
import { analytics } from "../analytics";
import { getAccount, SignedOut } from "../api/client";
import { loginHref, redirectBrowser, signedOutLoginHref } from "../app-path";

export const LOGOUT_ENDPOINT = "/cloud/api/auth/logout";

export class SignOutError extends Error {}

/**
 * Signs out, clears client state and leaves for sign-in; throws SignOutError
 * and stays on failure. Only a 2xx means signed out: Control answers 204 even
 * with no or an unknown session, so anything else (401, 403 csrf_rejected,
 * 404/405 on a Control without the endpoint) left the session as it was.
 */
export async function signOut(): Promise<void> {
  let response: Response;
  try {
    response = await fetch(LOGOUT_ENDPOINT, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
  } catch {
    throw new SignOutError("Could not reach the server to sign you out. Check your connection and try again.");
  }
  if (!response.ok) throw new SignOutError("Could not sign you out. Please try again.");
  analytics.stop();
  // replace(): the signed-in page leaves the history, and sign-in carries no
  // `next`, so the next person starts from the dashboard home.
  redirectBrowser(signedOutLoginHref());
}

export function useSignOut() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      await signOut();
    } catch (reason) {
      setError(reason instanceof SignOutError ? reason.message : "Could not sign you out. Please try again.");
      setBusy(false);
    }
  }, []);
  return { signOut: run, busy, error };
}

/** Who a page rendered for: the user and workspace ids, or null before the account loaded. */
export type RenderedFor = { userId: string; workspaceId: string | null } | null;

function sameIdentity(rendered: RenderedFor, account: Account): boolean {
  return (
    rendered !== null &&
    rendered.userId === account.user.id &&
    rendered.workspaceId === (account.currentWorkspace?.id ?? null)
  );
}

/**
 * Every signed-in document guards a back/forward-cache restore: it may hold
 * a person's data after they signed out (from this page or a later one), or
 * after someone else signed in or the workspace changed. The page hides at
 * once and shows again only if the session check answers for the same user
 * and workspace it rendered with; a 401 goes to sign-in, and any other
 * answer (another person or workspace, an account it never loaded, a failed
 * check) reloads, so a fresh load runs the normal session check.
 */
export function useRestoreGuard(renderedFor: RenderedFor) {
  const rendered = useRef(renderedFor);
  const userId = renderedFor?.userId ?? null;
  const workspaceId = renderedFor?.workspaceId ?? null;
  useEffect(() => {
    rendered.current = userId === null ? null : { userId, workspaceId };
  }, [userId, workspaceId]);
  useEffect(() => {
    let request: AbortController | null = null;
    const root = document.documentElement;
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      root.style.visibility = "hidden";
      request?.abort();
      const current = new AbortController();
      request = current;
      getAccount(current.signal).then(
        (account) => {
          if (current.signal.aborted) return;
          if (sameIdentity(rendered.current, account)) root.style.visibility = "";
          else {
            analytics.stop();
            window.location.reload();
          }
        },
        (error: unknown) => {
          if (current.signal.aborted) return;
          analytics.stop();
          if (error instanceof SignedOut) redirectBrowser(loginHref());
          else window.location.reload();
        },
      );
    };
    window.addEventListener("pageshow", onPageShow);
    return () => {
      window.removeEventListener("pageshow", onPageShow);
      request?.abort();
    };
  }, []);
}
