// `#/connect`, `#/connect/<id>`, and the link an agent gives its own person to
// keep a chat: `#/connect/<id>/keep/<claim secret>`. A fragment is never sent
// to a server. The secret leaves the address bar before anything renders and
// stays in this module's memory only.
import { appPath } from "../app-path";

const ID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const CHAT = new RegExp(`^#/connect(?:/(${ID}))?$`);
const KEEP = new RegExp(`^#/connect/(${ID})/keep/([A-Za-z0-9_-]{1,128})$`);

let held: { connectId: string; secret: string } | null = null;

/** Takes a claim secret out of the address bar, if the location has one. */
export function takeKeepSecret() {
  const found = KEEP.exec(window.location.hash);
  if (!found) return;
  held = { connectId: found[1]!, secret: found[2]! };
  window.history.replaceState(window.history.state, "", `${appPath()}#/connect/${found[1]}`);
}

export const keepSecret = (connectId: string) => (held?.connectId === connectId ? held.secret : null);
export const dropKeepSecret = () => {
  held = null;
};

export function connectRoute(hash: string): { connectId: string | null } | null {
  const found = CHAT.exec(hash);
  return found ? { connectId: found[1] ?? null } : null;
}

export const chatHref = (connectId: string) => `#/connect/${connectId}`;
