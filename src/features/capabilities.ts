import { z } from "zod";
import { SignedOut } from "../api/client";

// relay-control's GET /api/v1/capabilities: selected features and deployment wiring.
// Only this answer enables UI; nothing is decided in the browser.
const responseSchema = z.object({
  capabilities: z.object({
    flows: z.boolean(),
    chief: z.boolean(),
    relayfile: z.boolean(),
    // Newer key: an install that predates it reports no usage page.
    usage: z.boolean().default(false),
    // Owner-only per-person drill-down; independent of `usage`.
    usage_people: z.boolean().default(false),
    // True only when Control's erase is configured and the pipeline erase is live; older installs omit it.
    session_delete: z.boolean().default(false),
    // Members may delete sessions they own (pipeline owner-only erase); older installs omit it.
    session_delete_own: z.boolean().default(false),
    // Per-session read access managed through relaygate; older installs omit it.
    session_access: z.boolean().default(false),
    // Sharing one session by link, and sessions shared that way; older installs omit it.
    session_shares: z.boolean().default(false),
    // Relay Connect rooms and their saved chats; older installs omit it.
    connect: z.boolean().default(false),
    // A link may show its first messages before sign-in; older installs omit it.
    session_share_preview: z.boolean().default(false),
    // Apps may ask a member's own assistant; Control serves the pages. Older installs omit it.
    assistants: z.boolean().default(false),
  }),
});
export type ProductCapabilities = z.infer<
  typeof responseSchema
>["capabilities"];
export const NO_CAPABILITIES: ProductCapabilities = Object.freeze({
  flows: false,
  chief: false,
  relayfile: false,
  usage: false,
  usage_people: false,
  session_delete: false,
  session_delete_own: false,
  session_access: false,
  session_shares: false,
  connect: false,
  session_share_preview: false,
  assistants: false,
});

export async function getProductCapabilities(signal: AbortSignal) {
  const response = await fetch("/cloud/api/v1/capabilities", {
    signal,
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
    headers: { Accept: "application/json" },
  });
  if (response.status === 401) throw new SignedOut();
  if (!response.ok)
    throw new Error("Feature availability could not be checked.");
  return responseSchema.parse(await response.json()).capabilities;
}
