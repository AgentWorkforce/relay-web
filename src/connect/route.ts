// `#/connect`, `#/connect/<id>`, and the link an agent gives its own person to
// keep a chat: `#/connect/<id>/keep/<claim secret>`. A fragment is never sent
// to a server. The secret leaves the address bar before anything renders and
// stays in this module's memory, never in storage. Signing in leaves the page
// and loses it, so a signed-out person is told to open the link again after.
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

/** Takes a claim secret out of the address bar, if the location has one. */
export function takeKeepSecret() {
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
