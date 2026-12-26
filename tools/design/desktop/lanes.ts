// How long each agent has been on its task, for the Agents page's timeline. The back end sends when a task started, how
// it stands now and, once it's done, how long it took. It keeps no history: not since when an agent waits or is stuck,
// nor its pauses (Khaliq's agent, 26.12.). So a lane is one bar, and only its end shows how it stands.
import { idleMinutes, SAMPLE_NOW, startedMinutes, type AgentChat } from "./chats";

export type LaneKind = "working" | "idle" | "waiting" | "stuck" | "unknown";
/** From and to in minutes ago; 0 is now. `now`: how it stands, none once it ended */
export type Span = { from: number; to: number; now?: LaneKind };

export const DAY = 24 * 60;
export const nowMinutes = Number(SAMPLE_NOW.slice(0, 2)) * 60 + Number(SAMPLE_NOW.slice(3));

/** An agent's bar: up to now, or to the last it was heard of when it ended or nobody knows how it stands */
export function spanOf(c: AgentChat, now?: LaneKind): Span {
  const from = startedMinutes(c);
  return { from, to: now && now !== "unknown" ? 0 : Math.min(from, idleMinutes(c)), now };
}

const WORDS: Record<LaneKind, string> = { working: "at work now", idle: "idle now", waiting: "waiting for you now", stuck: "stuck now", unknown: "last heard of" };
/** "Started 08:30, waiting for you now" */
export function spanWords({ from, to, now }: Span, clock: (m: number) => string, today: number) {
  const time = (m: number) => {
    const days = Math.ceil((m - today) / DAY);
    return `${days <= 0 ? "" : days === 1 ? "yesterday " : `${days} days ago `}${clock(m)}`;
  };
  return `Started ${time(from)}, ${now ? WORDS[now] : "ended"}${now && now !== "unknown" ? "" : ` ${time(to)}`}`;
}

/** "24m", "6h", "12d" as minutes */
export function ago(text?: string) {
  if (text === "now") return 0;
  const [, n, unit] = text?.match(/^(\d+)([mhd])$/) ?? [];
  return n ? Number(n) * { m: 1, h: 60, d: DAY }[unit as "m" | "h" | "d"] : undefined;
}
