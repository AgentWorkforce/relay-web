// The one-time code for the host's own agent, between the dialog that made the
// room and the chat page. In this page's memory only: never stored, logged or
// put in an address, and gone with a reload.
const codes = new Map<string, string>();

export const ownAgentCode = (connectId: string) => codes.get(connectId) ?? null;
export const holdOwnAgentCode = (connectId: string, code: string) => void codes.set(connectId, code);
export const dropOwnAgentCode = (connectId: string) => void codes.delete(connectId);
