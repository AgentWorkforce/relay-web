// Overlaps from a file instead of the hand-authored findings (?data=sample|real): reviewed incidents, by
// list, pair, rework and timeline – and how well detection finds them. Everything shown is in the file;
// whatever it doesn't measure (tokens, whether people talked) isn't shown.
import { useEffect, useState } from "react";
import { ChevronDown, Copy, GitCompareArrows, History } from "lucide-react";
import { Initials } from "../operator/WeekPanel";
import { countBy, pairOf, parseOverlapFile, type Incident, type Kind, type OverlapFile } from "../overlap-data/contract";
import sample from "../overlap-data/sample.json";
import { PageHead } from "./PageHead";

export type Source = "sample" | "real";
type Load = { at: "loading" } | { at: "ready"; file: OverlapFile } | { at: "missing" | "refused" };

export async function loadOverlaps(source: Source): Promise<Load> {
  try {
    if (source === "sample") return { at: "ready", file: parseOverlapFile(sample) };
    const r = await fetch("/__local/overlaps.json", { cache: "no-store", credentials: "omit" });
    if (r.status === 404) return { at: "missing" };
    return r.ok ? { at: "ready", file: parseOverlapFile(await r.json()) } : { at: "refused" };
  } catch {
    return { at: "refused" };
  }
}

const KIND: Record<Kind, { label: string; Icon: typeof Copy }> = {
  duplicate_work: { label: "Same work twice", Icon: Copy },
  superseded_work: { label: "Overtaken by other work", Icon: History },
  intent_conflict: { label: "Pulled in different directions", Icon: GitCompareArrows },
};
const VIEWS = ["List", "Pairs", "Rework", "Timeline", "Detection"] as const;
type View = (typeof VIEWS)[number];
const day = (ts: string) => new Date(ts).toLocaleDateString(undefined, { day: "numeric", month: "short", timeZone: "UTC" });
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const title = (i: Incident) => (i.sides[0].title === i.sides[1].title ? i.sides[0].title : `${i.sides[0].title} / ${i.sides[1].title}`);
const byDate = (a: Incident, b: Incident) => Date.parse(b.harmAt) - Date.parse(a.harmAt);

function Row({ i }: { i: Incident }) {
  const { label, Icon } = KIND[i.kind];
  return (
    <li>
      <details className="od-row">
        <summary>
          <span className="od-row__title">{title(i)}</span>
          <span className="od-row__meta">
            <span className="v2-inline">
              {[...new Set(i.sides.map((s) => s.person))].map((p) => (
                <Initials key={p} name={p} />
              ))}
              {pairOf(i)}
            </span>
            <span className="v2-inline">
              <Icon size={14} aria-hidden="true" /> {label}
            </span>
            <span className="o2-muted">{i.repo}</span>
            <span className="o2-muted">{day(i.harmAt)}</span>
            <ChevronDown size={14} aria-hidden="true" className="od-row__more" />
          </span>
        </summary>
        <div className="v2-sides">
          {i.sides.map((s, k) => (
            <article key={k} className="v2-side">
              <span className="v2-inline">
                <Initials name={s.person} /> <b>{s.person}</b> <span className="o2-muted">{s.ref} · {s.state}</span>
              </span>
              <span className="v2-side__title">{s.title}</span>
              <span className="o2-muted">
                {day(s.start)} – {s.end ? day(s.end) : "still open"}
              </span>
            </article>
          ))}
        </div>
        {i.note && <p className="od-note">{i.note}</p>}
        {i.evidence && <p className="od-note v2-quote">“{i.evidence}”</p>}
        <p className="od-note o2-muted">
          {i.sharedFiles === null ? "Files not known for both sides" : i.sharedFiles.length ? `Both changed: ${i.sharedFiles.slice(0, 8).join(", ")}${i.sharedFiles.length > 8 ? ` and ${i.sharedFiles.length - 8} more` : ""}` : "No file in common"} · label confidence {i.confidence}
        </p>
      </details>
    </li>
  );
}
const Rows = ({ items }: { items: Incident[] }) => (
  <ul className="od-rows">{[...items].sort(byDate).map((i) => <Row key={i.id} i={i} />)}</ul>
);

function Bars({ groups, of, pick, picked }: { groups: { name: string; rows: Incident[] }[]; of: string; pick: (name: string | null) => void; picked: string | null }) {
  const max = Math.max(1, ...groups.map((g) => g.rows.length));
  return (
    <ul className="od-bars" aria-label={of}>
      {groups.map((g) => (
        <li key={g.name}>
          <button type="button" data-slot="od-bar" aria-pressed={picked === g.name} onClick={() => pick(picked === g.name ? null : g.name)}>
            <span>{g.name}</span>
            <span className="od-bar" aria-hidden="true">
              <i style={{ width: `${(g.rows.length / max) * 100}%` }} />
            </span>
            <b>{g.rows.length}</b>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Bars to pick from, and the incidents behind the picked one */
function Grouped({ items, keyOf, of }: { items: Incident[]; keyOf: (i: Incident) => string; of: string }) {
  const [picked, setPicked] = useState<string | null>(null);
  return (
    <>
      <Bars groups={countBy(items, keyOf)} of={of} pick={setPicked} picked={picked} />
      <Rows items={picked === null ? items : items.filter((i) => keyOf(i) === picked)} />
    </>
  );
}

/** "40m", "5h", "3d" */
const span = (ms: number) => (ms < 3_600_000 ? `${Math.max(1, Math.round(ms / 60_000))}m` : ms < 172_800_000 ? `${Math.round(ms / 3_600_000)}h` : `${Math.round(ms / 86_400_000)}d`);

/** Most incidents last minutes to days within months of history, so each row has its own scale */
function TimeRow({ i }: { i: Incident }) {
  const times = [i.harmAt, ...i.sides.flatMap((s) => [s.start, s.end ?? i.harmAt])].map((t) => Date.parse(t));
  const from = Math.min(...times);
  const length = Math.max(1, Math.max(...times) - from);
  const x = (ts: string) => ((Date.parse(ts) - from) / length) * 98;
  return (
    <li>
      <span className="od-time__name" title={title(i)}>{title(i)}</span>
      <span className="od-time__track" aria-hidden="true">
        {i.sides.map((s, k) => (
          <i key={k} title={`${s.person}: ${s.title}`} style={{ left: `${x(s.start)}%`, width: `${Math.max(1, x(s.end ?? i.harmAt) - x(s.start))}%`, top: k ? 11 : 2 }} />
        ))}
        <b style={{ left: `${x(i.harmAt)}%` }} />
      </span>
      <span className="o2-muted">{day(i.harmAt)} · {span(length)}</span>
    </li>
  );
}

function Timeline({ items }: { items: Incident[] }) {
  return (
    <>
      <p className="od-note o2-muted">Both sides of each incident, opened to closed. Every row has its own scale; its length is on the right. The mark is when the cost had been paid.</p>
      {countBy(items, (i) => i.workstream).map((g) => (
        <section key={g.name} className="od-group" aria-label={g.name}>
          <h3 className="v2-h">{g.name}</h3>
          <ul className="od-time">{[...g.rows].sort((a, b) => -byDate(a, b)).map((i) => <TimeRow key={i.id} i={i} />)}</ul>
        </section>
      ))}
    </>
  );
}

function Detection({ file }: { file: OverlapFile }) {
  const { linkable, labelled, detectors } = file.detection;
  const columns = detectors[0]?.points.map((p) => p.perHundred) ?? [];
  return (
    <section className="v2-section" aria-label="Detection">
      <p className="od-note">
        Nothing here is a live alert. These {labelled} incidents were labelled after the fact. Detectors are scored on the {linkable} of them that can be tied to recorded sessions.
      </p>
      <table className="od-table">
        <caption className="o2-muted">Labelled incidents found / alerts raised, by alert budget</caption>
        <thead>
          <tr>
            <th scope="col">Detector</th>
            {columns.map((c, k) => (
              <th key={k} scope="col">{c === null ? "No limit" : `${c} per 100 sessions`}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {detectors.map((d) => (
            <tr key={d.name}>
              <th scope="row">{d.name}</th>
              {d.points.map((p, k) => (
                <td key={k}>
                  <b>{p.hits}</b> of {linkable} <span className="o2-muted">/ {p.alerts.toLocaleString()} alerts</span>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export function OverlapData({ source }: { source: Source }) {
  const [load, setLoad] = useState<Load>({ at: "loading" });
  const [view, setView] = useState<View>("List");
  useEffect(() => {
    let live = true;
    void loadOverlaps(source).then((l) => live && setLoad(l));
    return () => {
      live = false;
    };
  }, [source]);
  if (load.at !== "ready")
    return (
      <div className="v2-empty" role="status">
        <GitCompareArrows size={20} aria-hidden="true" />
        <b>{load.at === "loading" ? "Loading…" : load.at === "missing" ? "No local data file" : "The local data file was refused"}</b>
        {load.at === "missing" && <span>Start the workbench with OVERLAP_DATA_FILE set. Until then, pick Sample below.</span>}
        {load.at === "refused" && <span>The reason is in the workbench's terminal.</span>}
      </div>
    );
  const { file } = load;
  const items = file.incidents;
  const rework = items.filter((i) => i.kind !== "intent_conflict");
  return (
    <div className="od">
      <PageHead title="Overlaps" sub="Where two people's or agents' work collided, labelled after the fact." />
      <p className="od-source" data-real={!file.synthetic || undefined}>
        <b>{file.synthetic ? "Synthetic sample" : "Real data, this computer only"}</b> {file.source} · delete by {day(file.deleteBy)}
      </p>
      <div className="v2-overlaps__summary">
        <span><b>{items.length}</b> {items.length === 1 ? "incident" : "incidents"}</span>
        <span>{plural(new Set(items.map((i) => i.repo)).size, "repo")}</span>
        <span>{items.filter((i) => new Set(i.sides.map((s) => s.person)).size > 1).length} with different authors on each side</span>
        {(Object.keys(KIND) as Kind[]).map((k) => <span key={k} className="o2-muted">{items.filter((i) => i.kind === k).length} {KIND[k].label.toLowerCase()}</span>)}
      </div>
      <nav className="od-views" aria-label="Overlap views">
        {VIEWS.map((v) => (
          <button key={v} type="button" data-slot="od-view" aria-pressed={view === v} onClick={() => setView(v)}>{v}</button>
        ))}
      </nav>
      {view !== "Detection" && items.length === 0 ? (
        <p className="od-note">No incidents in this file.</p>
      ) : view === "List" ? (
        <Rows items={items} />
      ) : view === "Pairs" ? (
        <Grouped key="pairs" items={items} keyOf={pairOf} of="Incidents by pair" />
      ) : view === "Rework" ? (
        <>
          <p className="od-note o2-muted">Work done twice or replaced: {plural(rework.length, "incident")}, by repo. Pick one to see only its incidents.</p>
          <Grouped key="rework" items={rework} keyOf={(i) => i.repo} of="Rework by repo" />
        </>
      ) : view === "Timeline" ? (
        <Timeline items={items} />
      ) : (
        <Detection file={file} />
      )}
    </div>
  );
}
