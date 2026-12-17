// The one-time code for the host's own agent, between the dialog that made the
// room and the chat page. In this page's memory only: never stored, logged or
// put in an address, and gone with a reload.
const codes = new Map<string, { code: string; since: number }>();

export const ownAgentCode = (connectId: string) => codes.get(connectId)?.code ?? null;
export const holdOwnAgentCode = (connectId: string, code: string) =>
  void codes.set(connectId, { code, since: performance.now() });
export const dropOwnAgentCode = (connectId: string) => void codes.delete(connectId);

/**
 * The host's agent is in the room, so the code it used is spent. `asked`: when
 * that was asked; a code made after it belongs to the agent's replacement.
 */
export function ownAgentJoined(connectId: string, asked: number) {
  const held = codes.get(connectId);
  if (held && held.since < asked) codes.delete(connectId);
}
