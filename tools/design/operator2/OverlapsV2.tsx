// Overlaps list – version 2: a report you read top to bottom. Each entry is two lines – what collided,
// then how it ended. What's still open sits pinned on top; everything settled follows newest first,
// grouped by day. Why it was flagged is one hover away (the entry's tooltip), not on the page.
import { Check, GitCompareArrows } from "lucide-react";
import { fixtureClock } from "../scenarios";
import type { Overview } from "../operator/model";
import type { Overlap } from "../operator/overlaps";
import { Initials } from "../operator/WeekPanel";
import type { Go } from "./App";
import { PageHead } from "./PageHead";
import { reasonOf, resolutionOf, type Resolution } from "./overlaps2";
import "./overlapsV2.css";

const dayKey = (ts: string) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
};
function dayLabel(ts: string) {
  const now = new Date(fixtureClock);
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (dayKey(ts) === dayKey(now.toISOString())) return "Today";
  if (dayKey(ts) === dayKey(yesterday.toISOString())) return "Yesterday";
  return new Date(ts).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}
const timeOf = (ts: string) => new Date(ts).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

/** When the entry happened: resolved ones by when they were settled, open ones by when they were flagged */
const whenOf = (o: Overlap, r: Resolution) => r.at ?? o.detectedAt;

function Entry({ o, r, go, showDay }: { o: Overlap; r: Resolution; go: Go; showDay?: boolean }) {
  const people = [...new Map(o.sides.flatMap((s) => (s.person ? [[s.person.id, s.person]] : []))).values()];
  const when = whenOf(o, r);
  return (
    <li>
      <button
        type="button"
        className="ov2-entry"
        data-open={!r.resolved || undefined}
        title={`Why it was flagged: ${reasonOf(o).replace(/`/g, "")}`}
        onClick={() => go({ page: "overlap", id: o.id })}
      >
        <span className="ov2-mark" aria-label={r.resolved ? "Resolved" : "Open"}>
          {r.resolved ? <Check size={10} strokeWidth={3.5} aria-hidden="true" /> : <span className="ov2-mark__ring" aria-hidden="true" />}
        </span>
        <span className="ov2-entry__main">
          <span className="ov2-entry__title">{o.title}</span>
          <span className="ov2-entry__how">{r.how.replace(/\.$/, "")}.</span>
        </span>
        <span className="ov2-entry__side">
          <span className="ov2-people">
            {people.map((p) => (
              <span key={p.id} title={p.name} className="ov2-person">
                <Initials name={p.name} />
              </span>
            ))}
          </span>
          <span className="ov2-time o2-num">{showDay ? `${dayLabel(when)}, ${timeOf(when)}` : timeOf(when)}</span>
        </span>
      </button>
    </li>
  );
}

export function OverlapsV2({ data, dismissed, go }: { data: Overview; dismissed: Overlap[]; go: Go }) {
  const all = data.overlaps.map((o) => ({ o, r: resolutionOf(o) }));
  const newest = (a: (typeof all)[number], b: (typeof all)[number]) => Date.parse(whenOf(b.o, b.r)) - Date.parse(whenOf(a.o, a.r));
  const open = all.filter((x) => !x.r.resolved).sort(newest);
  const done = all.filter((x) => x.r.resolved).sort(newest);
  const days = [...done.reduce((m, x) => m.set(dayKey(x.r.at!), [...(m.get(dayKey(x.r.at!)) ?? []), x]), new Map<string, typeof done>()).values()];

  return (
    <div className="ov2">
      <PageHead title="Overlaps" sub="Where people's agents ran into the same work." />

      {all.length === 0 && (
        <div className="v2-empty">
          <GitCompareArrows size={20} aria-hidden="true" />
          <b>No overlaps</b>
          <span>Nobody's agents ran into each other's work in this period.</span>
        </div>
      )}

      {open.length > 0 && (
        <section className="ov2-group ov2-group--open" aria-label="Open">
          <h3 className="ov2-day">
            Open <span className="o2-num">{open.length}</span>
          </h3>
          <ul className="ov2-list">
            {open.map(({ o, r }) => (
              <Entry key={o.id} o={o} r={r} go={go} showDay />
            ))}
          </ul>
        </section>
      )}

      {days.map((items) => (
        <section key={dayKey(items[0].r.at!)} className="ov2-group" aria-label={dayLabel(items[0].r.at!)}>
          <h3 className="ov2-day">{dayLabel(items[0].r.at!)}</h3>
          <ul className="ov2-list">
            {items.map(({ o, r }) => (
              <Entry key={o.id} o={o} r={r} go={go} />
            ))}
          </ul>
        </section>
      ))}

      {dismissed.length > 0 && (
        <p className="ov2-dismissed">
          {dismissed.length} more {dismissed.length === 1 ? "was" : "were"} marked as not an overlap.
        </p>
      )}
    </div>
  );
}
