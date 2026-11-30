// Overlaps list – version 3, "scan and peek": one compact list, the answer beside it. Each overlap is one
// line – resolved or not, what, who, when. Open ones first (they're the bottom line), then what Agent Relay
// or the people already settled. Selecting a line shows a calm panel next to the list answering only three
// questions: is it resolved, why was it flagged, who and which task. Nothing to act on – it's a report.
// Up/down moves through the list. On a narrow page the panel opens under its line instead.
import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ArrowRight, Check, CircleDashed, GitCompareArrows } from "lucide-react";
import { fixtureClock } from "../scenarios";
import { ago, type Overview } from "../operator/model";
import type { Overlap } from "../operator/overlaps";
import { Initials } from "../operator/WeekPanel";
import type { Go } from "./App";
import { PageHead } from "./PageHead";
import { byUrgency, reasonOf, resolutionOf, tasksOfOverlap } from "./overlaps2";
import "./overlapsV3.css";

const peopleList = (o: Overlap) => [...new Map(o.sides.flatMap((s) => (s.person ? [[s.person.id, s.person]] : []))).values()];

/** `path` in a sentence becomes inline code */
function WithCode({ text }: { text: string }) {
  return (
    <>
      {text.split(/`([^`]+)`/).map((part, i) => (i % 2 ? <code key={i}>{part}</code> : part))}
    </>
  );
}

function StatusIcon({ resolved }: { resolved: boolean }) {
  // Resolved: a solid green check on a light green circle – the same mark as the other overlap lists
  if (resolved)
    return (
      <span className="ov3-icon" data-resolved="true" title="Resolved">
        <Check size={10} strokeWidth={3.5} aria-label="Resolved" />
      </span>
    );
  return (
    <span className="ov3-icon" title="Open">
      <CircleDashed size={16} aria-label="Open" />
    </span>
  );
}

function Faces({ o }: { o: Overlap }) {
  return (
    <span className="ov3-faces">
      {peopleList(o).map((p) => (
        <span key={p.id} title={p.name}>
          <Initials name={p.name} />
        </span>
      ))}
    </span>
  );
}

function Part({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="ov3-part">
      <span className="ov3-part__label">{label}</span>
      <div className="ov3-part__body">{children}</div>
    </div>
  );
}

/** The answer: resolved or not, why it was flagged, who and which task */
function Detail({ data, o, go }: { data: Overview; o: Overlap; go: Go }) {
  const r = resolutionOf(o);
  const tasks = tasksOfOverlap(data, o);
  const people = peopleList(o);
  return (
    <div className="ov3-detail" aria-live="polite">
      <Part label={r.resolved ? `Resolved ${ago(r.at!, fixtureClock)}` : "Still open"}>
        <p>{r.how.replace(/\.$/, "")}.</p>
      </Part>
      <Part label="Why it was flagged">
        <p>
          <WithCode text={reasonOf(o)} />
        </p>
      </Part>
      <Part label="Who">
        <span className="ov3-who">
          {people.map((p) => (
            <span key={p.id} className="ov3-who__person">
              <span title={p.name}>
                <Initials name={p.name} />
              </span>
              {p.name}
            </span>
          ))}
        </span>
      </Part>
      {tasks.length > 0 && (
        <Part label={tasks.length > 1 ? "Tasks" : "Task"}>
          <p>{tasks.map((t) => t.name).join(" ↔ ")}</p>
        </Part>
      )}
      <button type="button" className="ov3-open" onClick={() => go({ page: "overlap", id: o.id })}>
        Open overlap <ArrowRight size={14} aria-hidden="true" />
      </button>
    </div>
  );
}

export function OverlapsV3({ data, dismissed, go }: { data: Overview; dismissed: Overlap[]; go: Go }) {
  const withState = data.overlaps.map((o) => ({ o, r: resolutionOf(o) }));
  const open = withState.filter((x) => !x.r.resolved).sort((a, b) => byUrgency(a.o, b.o));
  const resolved = withState.filter((x) => x.r.resolved).sort((a, b) => Date.parse(b.o.detectedAt) - Date.parse(a.o.detectedAt));
  const ordered = [...open, ...resolved].map((x) => x.o);

  const [picked, setPicked] = useState<string | null>(null);
  const selected = ordered.find((o) => o.id === picked) ?? ordered[0];
  const listRef = useRef<HTMLDivElement>(null);

  const move = (e: KeyboardEvent, index: number) => {
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = ordered[Math.min(ordered.length - 1, Math.max(0, index + step))];
    if (!next) return;
    setPicked(next.id);
    listRef.current?.querySelector<HTMLButtonElement>(`[data-id="${next.id}"]`)?.focus();
  };

  const group = (label: string, items: { o: Overlap }[], offset: number) =>
    items.length > 0 && (
      <section className="ov3-group" aria-label={label}>
        <h3 className="ov3-group__head">
          {label} <span className="o2-num">{items.length}</span>
        </h3>
        <ul className="ov3-rows">
          {items.map(({ o }, i) => {
            const on = o.id === selected?.id;
            const r = resolutionOf(o);
            return (
              <li key={o.id}>
                <button
                  type="button"
                  className="ov3-row"
                  data-id={o.id}
                  aria-current={on || undefined}
                  tabIndex={on ? 0 : -1}
                  onClick={() => setPicked(o.id)}
                  onKeyDown={(e) => move(e, offset + i)}
                >
                  <StatusIcon resolved={r.resolved} />
                  <span className="ov3-row__title">{o.title}</span>
                  <Faces o={o} />
                  <span className="ov3-row__ago o2-num">{ago(o.detectedAt, fixtureClock)}</span>
                </button>
                {on && (
                  <div className="ov3-inline">
                    <Detail data={data} o={o} go={go} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    );

  return (
    <div className="ov3">
      <PageHead title="Overlaps" sub="Where people's agents ran into the same work." />

      {ordered.length === 0 ? (
        <div className="v2-empty">
          <GitCompareArrows size={20} aria-hidden="true" />
          <b>No overlaps</b>
          <span>Nobody's agents ran into each other's work in this period.</span>
        </div>
      ) : (
        <div className="ov3-split">
          <div className="ov3-list" ref={listRef}>
            {open.length === 0 && <p className="ov3-allclear">Everything is resolved.</p>}
            {group("Open", open, 0)}
            {group("Resolved", resolved, open.length)}
          </div>
          {selected && (
            <aside className="ov3-side" aria-label="Selected overlap">
              <Detail data={data} o={selected} go={go} />
            </aside>
          )}
        </div>
      )}

      {dismissed.length > 0 && (
        <p className="ov3-dismissed o2-muted">
          {dismissed.length} marked as not an overlap
        </p>
      )}
    </div>
  );
}
