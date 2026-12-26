// What each agent did when, for the Agents page's lanes. When it started and last did something are the times its
// session has everywhere else. What happened in between is made up here: whether the back end keeps since when an agent
// waits or is stuck is still open (24.12.). Without that, a lane is one bar whose end shows how it stands.
import { idleMinutes, minutesSince, SAMPLE_NOW, startedMinutes, type AgentChat } from "./chats";

export type LaneKind = "working" | "idle" | "waiting" | "stuck" | "unknown";
/** From and to in minutes ago; 0 is now */
export type Span = { kind: LaneKind; from: number; to: number };

export const DAY = 24 * 60;
export const nowMinutes = Number(SAMPLE_NOW.slice(0, 2)) * 60 + Number(SAMPLE_NOW.slice(3));

/** What came between its start and what it does now, and since when it does that, where it's not since its last message */
const BETWEEN: Record<string, { then?: [LaneKind, string][]; since?: string }> = {
  "fix-tests": { then: [["idle", "Yesterday 17:05"], ["working", "08:20"]] },
  "broker-backoff": { since: "08:49" },
  "edge-builder": { then: [["idle", "Yesterday 14:31"], ["working", "08:05"]], since: "09:43" },
  "settings-builder": { then: [["idle", "Yesterday 15:30"], ["working", "07:55"]], since: "08:41" },
};
const when = (t: string) => minutesSince({ day: t.includes(" ") ? "Yesterday" : "Today", at: t.slice(-5) });

/** An agent's spans, oldest first; `now` is what it does at the moment, none once it ended */
export function spansOf(c: AgentChat, now?: LaneKind): Span[] {
  const { then = [], since } = BETWEEN[c.agent] ?? {};
  const start = startedMinutes(c);
  const last = now === "working" ? 0 : since ? when(since) : idleMinutes(c);
  const steps: [LaneKind, number][] = [["working", start], ...then.map(([k, t]): [LaneKind, number] => [k, when(t)])];
  const spans = steps.map(([kind, from], i): Span => ({ kind, from, to: steps[i + 1]?.[1] ?? last }));
  if (now && now !== "working") spans.push({ kind: now, from: last, to: 0 });
  return spans.filter((s) => s.from > s.to || s.to === 0);
}

const WORDS: Record<LaneKind, string> = { working: "worked", idle: "paused", waiting: "waiting for you", stuck: "stuck", unknown: "unknown" };
/** "Worked 08:30 to 08:49, waiting for you since 08:49" */
export function spanWords(spans: Span[], clock: (m: number) => string, today: number) {
  const time = (m: number) => {
    const days = Math.ceil((m - today) / DAY);
    return `${days <= 0 ? "" : days === 1 ? "yesterday " : `${days} days ago `}${clock(m)}`;
  };
  const text = spans.map((s) => (s.to === 0 ? `${s.kind === "working" ? "at work" : s.kind === "idle" ? "idle" : WORDS[s.kind]} since ${time(s.from)}` : `${WORDS[s.kind]} ${time(s.from)} to ${time(s.to)}`)).join(", ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** "24m", "6h", "12d" as minutes */
export function ago(text?: string) {
  if (text === "now") return 0;
  const [, n, unit] = text?.match(/^(\d+)([mhd])$/) ?? [];
  return n ? Number(n) * { m: 1, h: 60, d: DAY }[unit as "m" | "h" | "d"] : undefined;
}
