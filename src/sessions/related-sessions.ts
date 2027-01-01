// A session's catalog edges, split for its overview. A `continuation` (a Grok Bot's next weekly session, from
// ai-hist's AI_HIST_GROK_BOT_WEEKLY) is the same conversation carried on, not a subagent.
export const CONTINUATION = "continuation";

export const isContinuation = (edge: { relationship: string | null }) => edge.relationship === CONTINUATION;

export function splitChildren<T extends { relationship: string | null }>(children: readonly T[]) {
  return {
    continuations: children.filter(isContinuation),
    subagents: children.filter((edge) => !isContinuation(edge)),
  };
}
