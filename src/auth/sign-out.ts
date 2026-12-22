// Sign out of this browser: relaycontrol's `POST ${apiBasePath}/auth/logout`
// revokes this session only and clears its cookie (204). Control's CSRF check
// takes a cookie-authenticated write only as same-origin JSON, so the request
// mirrors the dashboard's other writes (admin/api.ts `call`).
import { useCallback, useState } from "react";
import { analytics } from "../analytics";
import { apiBasePath, redirectBrowser, signedOutLoginHref } from "../app-path";

export class SignOutError extends Error {}

export function logoutEndpoint(): string {
  return `${apiBasePath()}/auth/logout`;
}

/**
 * Answers after which this browser is signed out, or the endpoint is not
 * there yet (404/405 on a Control without it): either way the dashboard
 * drops its state and goes to sign-in, where the next session check decides.
 */
function signedOutAnswer(status: number): boolean {
  return (status >= 200 && status < 300) || status === 401 || status === 404 || status === 405;
}

/** A restored back/forward-cache copy of this page reloads, so the session check (401) redirects to sign-in instead of showing cached data. */
function reloadIfRestored(event: PageTransitionEvent) {
  if (event.persisted) window.location.reload();
}

/** Signs out, clears client state and leaves for sign-in; throws SignOutError and stays on failure. */
export async function signOut(): Promise<void> {
  let response: Response;
  try {
    response = await fetch(logoutEndpoint(), {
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
  if (!signedOutAnswer(response.status))
    throw new SignOutError("Could not sign you out. Please try again.");
  analytics.stop();
  window.addEventListener("pageshow", reloadIfRestored);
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
