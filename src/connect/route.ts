// `#/connect`, `#/connect/<id>`, and the link an agent gives its own person to
// keep a chat: `#/connect/<id>/keep/<claim secret>`. A fragment is never sent
// to a server. The secret leaves the address bar before anything renders and
// stays in this module's memory. Only while the page is away, for a sign-in on
// another site, is it in this tab's session storage; coming back removes it.
import { appPath } from "../app-path";

const ID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const CHAT = new RegExp(`^#/connect(?:/(${ID}))?$`);
const KEEP = new RegExp(`^#/connect/(${ID})/keep/([A-Za-z0-9_-]{1,128})$`);

let held: { connectId: string; secret: string } | null = null;
const watchers = new Set<() => void>();

/** A keep link can be opened in a tab that shows that chat already. */
export function watchKeepSecret(changed: () => void) {
  watchers.add(changed);
  return () => void watchers.delete(changed);
}

const AWAY = "relay-connect-keep";
const AWAY_MS = 15 * 60_000;

window.addEventListener("pagehide", () => {
  if (!held) return;
  try {
    sessionStorage.setItem(AWAY, JSON.stringify({ ...held, until: Date.now() + AWAY_MS }));
  } catch {
    // Without storage the link has to be opened again after signing in.
  }
});

function takeAway() {
  try {
    const kept = sessionStorage.getItem(AWAY);
    if (!kept) return;
    sessionStorage.removeItem(AWAY);
    const { connectId, secret, until } = JSON.parse(kept) as Record<string, unknown>;
    if (typeof connectId === "string" && typeof secret === "string" && typeof until === "number" && until > Date.now())
      held ??= { connectId, secret };
  } catch {
    // Not ours or not readable: there is nothing to bring back.
  }
}

/** Takes a claim secret out of the address bar, if the location has one. */
export function takeKeepSecret() {
  takeAway();
  const found = KEEP.exec(window.location.hash);
  if (!found) return;
  held = { connectId: found[1]!, secret: found[2]! };
  window.history.replaceState(window.history.state, "", `${appPath()}#/connect/${found[1]}`);
  for (const changed of watchers) changed();
}

export const keepSecret = (connectId: string) => (held?.connectId === connectId ? held.secret : null);
/** With `used`, only that one: a newer link may have come in meanwhile. */
export const dropKeepSecret = (used?: string) => {
  if (used !== undefined && held?.secret !== used) return;
  held = null;
  for (const changed of watchers) changed();
};

export function connectRoute(hash: string): { connectId: string | null } | null {
  const found = CHAT.exec(hash);
  return found ? { connectId: found[1] ?? null } : null;
}

export const chatHref = (connectId: string) => `#/connect/${connectId}`;
