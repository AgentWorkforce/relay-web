import { useSyncExternalStore } from "react";
import { keepSecret, watchKeepSecret } from "./route";

/** Signing in leaves the page, and the claim secret of a keep link with it. */
export function SignInNote({ connectId }: { connectId: string }) {
  const held = useSyncExternalStore(watchKeepSecret, () => keepSecret(connectId) !== null);
  return held ? <p>Sign in, then open the link from your agent again to keep the chat.</p> : null;
}
