// Overlaps list – version 1: Linear-style groups. Khaliq (26 Nov): the page is "more of a report", the
// bottom line is "is it resolved or not". Two groups – Open (expanded) and Resolved (folded away once
// there's something open), their counts are the bottom line. Each row is one line: status icon, what
// happened, the two people, and when – flagged while open, resolved once it is – in aligned columns.
// How it ended lives on the overlap's own page.
import { useState } from "react";
import { Check, ChevronRight, Circle, GitCompareArrows } from "lucide-react";
import { fixtureClock } from "../scenarios";
import { ago, type Overview } from "../operator/model";
import type { Overlap } from "../operator/overlaps";
import { Initials } from "../operator/WeekPanel";
import type { Go } from "./App";
import { PageHead } from "./PageHead";
import { byUrgency, isLive, resolutionOf, type Resolution } from "./overlaps2";
import "./overlapsV1.css";

type Item = { o: Overlap; r: Resolution };

function People({ o }: { o: Overlap }) {
  const people = [...new Map(o.sides.flatMap((s) => (s.person ? [[s.person.id, s.person]] : []))).values()];
  return (
    <span className="ov1-people">
      {people.map((p) => (
        <span key={p.id} className="ov1-person" title={p.name}>
          <Initials name={p.name} />
        </span>
      ))}
    </span>
  );
}

function StatusIcon({ o, r }: Item) {
  if (r.resolved)
    return (
      <span className="ov1-status" data-state="resolved" title={r.by === "people" ? "Resolved by the people" : "Resolved by Agent Relay"}>
        <Check size={10} strokeWidth={3.5} aria-hidden="true" />
      </span>
    );
  if (isLive(o)) return <span className="ov1-status" data-state="running" title="Open – still running" />;
  return (
    <span className="ov1-status" data-state="open" title="Open">
      <Circle size={14} strokeWidth={2} aria-hidden="true" />
    </span>
  );
}

function Row({ o, r, go }: Item & { go: Go }) {
  // When it was resolved – or, while open, when it was flagged; how it ended is on the overlap's page
  const when = r.resolved ? r.at! : o.detectedAt;
  return (
    <li>
      <button type="button" className="ov1-row" onClick={() => go({ page: "overlap", id: o.id })}>
        <StatusIcon o={o} r={r} />
        <span className="ov1-row__title">{o.title}</span>
        <People o={o} />
        <span className="ov1-row__side" title={r.resolved ? "Resolved" : "Flagged"}>
          {ago(when, fixtureClock)}
        </span>
      </button>
    </li>
  );
}

function Group({ label, items, open, onToggle, go }: { label: string; items: Item[]; open: boolean; onToggle: () => void; go: Go }) {
  if (items.length === 0) return null;
  return (
    <section className="ov1-group" aria-label={label}>
      <button type="button" className="ov1-group__head" aria-expanded={open} onClick={onToggle}>
        <ChevronRight size={14} aria-hidden="true" className="ov1-group__chev" />
        <span className="ov1-group__label">{label}</span>
        <span className="ov1-group__count">{items.length}</span>
      </button>
      {open && (
        <ul className="ov1-list">
          {items.map((it) => (
            <Row key={it.o.id} {...it} go={go} />
          ))}
        </ul>
      )}
    </section>
  );
}

export function OverlapsV1({ data, dismissed, go }: { data: Overview; dismissed: Overlap[]; go: Go }) {
  const items = data.overlaps.map((o) => ({ o, r: resolutionOf(o) }));
  const open = items.filter((i) => !i.r.resolved).sort((a, b) => byUrgency(a.o, b.o));
  const resolved = items.filter((i) => i.r.resolved).sort((a, b) => Date.parse(b.r.at ?? "") - Date.parse(a.r.at ?? ""));
  const [showOpen, setShowOpen] = useState(true);
  const [showResolved, setShowResolved] = useState(open.length === 0);
  const total = items.length;

  return (
    <div className="ov1">
      <PageHead title="Overlaps" sub="Where people's agents ran into the same work." />
      {total === 0 ? (
        <div className="ov1-empty">
          <GitCompareArrows size={20} aria-hidden="true" />
          <b>No overlaps</b>
          <span>Nobody's agents ran into each other's work in this period.</span>
        </div>
      ) : (
        <>

          <div className="ov1-groups">
            <Group label="Open" items={open} open={showOpen} onToggle={() => setShowOpen((v) => !v)} go={go} />
            <Group label="Resolved" items={resolved} open={showResolved} onToggle={() => setShowResolved((v) => !v)} go={go} />
          </div>
        </>
      )}

      {dismissed.length > 0 && (
        <p className="ov1-quiet">
          {dismissed.length} marked as not an overlap
        </p>
      )}
    </div>
  );
}
