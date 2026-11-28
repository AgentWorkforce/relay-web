// The collisions page (?data=sample|real): a map of every collision, and one of them replayed. Everything
// shown comes from the file. Warnings are a replay over past work, and the page says so.
import { useEffect, useMemo, useRef, useState } from "react";
import { EyeOff, Eye, GitCompareArrows, Pause, Play, Radio, RotateCcw, Table2, Waypoints } from "lucide-react";
import { countBy, inOrder, median, pairOf, parseOverlapFile, timeToAct, type Incident, type Kind, type OverlapFile } from "../overlap-data/contract";
import sample from "../overlap-data/sample.json";
import { LiveFeed } from "./LiveFeed";

export type Source = "sample" | "real";
type Load = { at: "loading" } | { at: "ready"; file: OverlapFile } | { at: "missing" | "refused" };

export async function loadOverlaps(source: Source, names: boolean): Promise<Load> {
  try {
    if (source === "sample") return { at: "ready", file: parseOverlapFile(sample) };
    const r = await fetch(`/__local/overlaps.json${names ? "?names=1" : ""}`, { cache: "no-store", credentials: "omit" });
    if (r.status === 404) return { at: "missing" };
    return r.ok ? { at: "ready", file: parseOverlapFile(await r.json()) } : { at: "refused" };
  } catch {
    return { at: "refused" };
  }
}

const KIND: Record<Kind, { label: string; end: string }> = {
  duplicate_work: { label: "Same work twice", end: "One copy is thrown away" },
  superseded_work: { label: "Overtaken", end: "One side is replaced" },
  intent_conflict: { label: "Pulling apart", end: "The two changes collide" },
};
const day = (ts: string | number) => new Date(ts).toLocaleDateString(undefined, { day: "numeric", month: "short", timeZone: "UTC" });
const first = (name: string) => (/^Engineer \d+$/.test(name) ? name : name.split(" ").slice(0, /bot$/i.test(name) ? 3 : 1).join(" "));
/** "40 min", "5 hours", "3 days" */
export function span(ms: number) {
  const of = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;
  if (ms < 3_600_000) return `${Math.max(1, Math.round(ms / 60_000))} min`;
  return ms < 172_800_000 ? of(Math.round(ms / 3_600_000), "hour") : of(Math.round(ms / 86_400_000), "day");
}
const label = (i: Incident) => `${inOrder(i).map((s) => first(s.person)).join(" and ")}, ${day(i.harmAt)}, ${KIND[i.kind].label.toLowerCase()}${i.flaggedAt ? ", warning in replay" : ""}`;
/** The story to open with: two people, a warning, and time to act on it */
const best = (items: Incident[]) =>
  [...items].sort((a, b) => {
    const score = (i: Incident) => {
      const [x, y] = inOrder(i);
      const act = timeToAct(i);
      return (act && act > 1_800_000 && act < 172_800_000 ? 8 : 0) + (x.person !== y.person ? 4 : 0) + (i.confidence === "high" ? 2 : 0) + (i.sharedFiles?.length ? 1 : 0);
    };
    return score(b) - score(a) || Date.parse(b.harmAt) - Date.parse(a.harmAt);
  })[0] ?? null;

const W = 1120;
const LEFT = 132;
const GAP = 84;
const TOP = 76;

/** A lane per person and an arc per collision, joining the two who collided (a loop when one person's agents did) */
function CollisionMap({ items, all, picked, pick, person, setPerson }: { items: Incident[]; all: Incident[]; picked: string | null; pick: (id: string) => void; person: string | null; setPerson: (p: string | null) => void }) {
  const [hover, setHover] = useState<Incident | null>(null);
  const lanes = useMemo(() => {
    const n = new Map<string, number>();
    for (const i of all) for (const p of new Set(i.sides.map((s) => s.person))) n.set(p, (n.get(p) ?? 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1]);
  }, [all]);
  const times = all.map((i) => Date.parse(i.harmAt));
  const from = Math.min(...times);
  const to = Math.max(...times, from + 1);
  const x = (ts: string | number) => LEFT + 30 + ((typeof ts === "number" ? ts : Date.parse(ts)) - from) / (to - from) * (W - LEFT - 70);
  const y = (p: string) => TOP + lanes.findIndex(([name]) => name === p) * GAP;
  const height = TOP + (lanes.length - 1) * GAP + 64;
  const months: number[] = [];
  for (let d = new Date(from); d.getTime() <= to; d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))) months.push(d.getTime());
  const shape = (i: Incident) => {
    const [a, b] = inOrder(i);
    const px = x(i.harmAt);
    const ya = y(a.person);
    const yb = y(b.person);
    if (ya === yb) return { path: `M${px - 13} ${ya} C${px - 18} ${ya - 46} ${px + 18} ${ya - 46} ${px + 13} ${ya}`, px, py: ya - 34 };
    const bow = 22 + Math.abs(yb - ya) * 0.16;
    return { path: `M${px} ${ya} Q${px + bow} ${(ya + yb) / 2} ${px} ${yb}`, px: px + bow / 2, py: (ya + yb) / 2 };
  };
  const tip = hover ? shape(hover) : null;
  return (
    <div className="cx-map">
      <svg viewBox={`0 0 ${W} ${height}`} role="group" aria-label="Every collision by person and date. The table view lists the same ones.">
        {months.map((m) => (
          <g key={m}>
            <line x1={x(m)} x2={x(m)} y1={TOP - 44} y2={height - 34} className="cx-grid" />
            <text x={x(m) + 4} y={height - 14} className="cx-tick">{day(m)}</text>
          </g>
        ))}
        {lanes.map(([name, n]) => (
          <g key={name} className="cx-lane" data-off={(person !== null && person !== name) || undefined}>
            <line x1={LEFT} x2={W - 20} y1={y(name)} y2={y(name)} className="cx-lane__line" />
            <g role="button" tabIndex={0} aria-pressed={person === name} aria-label={`${name}, ${n} collisions`} onClick={() => setPerson(person === name ? null : name)} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), setPerson(person === name ? null : name))}>
              <rect x={0} y={y(name) - 22} width={LEFT - 6} height={44} rx={8} className="cx-lane__hit" />
              <text x={10} y={y(name) - 1} className="cx-lane__name">{first(name)}</text>
              <text x={10} y={y(name) + 15} className="cx-tick">{n}</text>
            </g>
          </g>
        ))}
        {items.map((i, k) => {
          const s = shape(i);
          return (
            <g key={i.id} className="cx-arc" data-flagged={i.flaggedAt !== null || undefined} data-on={picked === i.id || undefined} style={{ animationDelay: `${Math.min(k, 60) * 22}ms` }}
              role="button" tabIndex={0} aria-label={label(i)} aria-pressed={picked === i.id}
              onClick={() => pick(i.id)} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), pick(i.id))}
              onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}>
              <path d={s.path} className="cx-arc__line" pathLength={1} />
              <circle cx={s.px} cy={s.py} r={13} className="cx-arc__hit" />
              <circle cx={s.px} cy={s.py} r={picked === i.id ? 8 : 5} className="cx-arc__dot" />
            </g>
          );
        })}
      </svg>
      {hover && tip && (
        <div className="cx-tip" style={{ left: `${(Math.min(tip.px, W - 160) / W) * 100}%`, top: `${(tip.py / height) * 100}%` }} aria-hidden="true">
          <b>{inOrder(hover).map((s) => first(s.person)).join(" × ")}</b>
          <span>{KIND[hover.kind].label} · {day(hover.harmAt)}</span>
        </div>
      )}
      <p className="cx-legend">
        <span><i data-flagged /> Warned in replay</span>
        <span><i /> Missed</span>
        <span>A loop is one person's own work colliding. Pick a collision to replay it.</span>
      </p>
    </div>
  );
}

const calm = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const PLAY_MS = 7000;

/** One collision, played back on its own clock */
function Replay({ i }: { i: Incident }) {
  const [a, b] = inOrder(i);
  const [at, setAt] = useState(() => (calm() ? 1 : 0));
  const [playing, setPlaying] = useState(() => !calm());
  const frame = useRef(0);
  useEffect(() => {
    if (!playing) return;
    let last: number | null = null;
    const step = (now: number) => {
      const d = last === null ? 0 : (now - last) / PLAY_MS;
      last = now;
      setAt((v) => Math.min(1, v + d));
      frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame.current);
  }, [playing]);
  const done = at >= 1;
  const [ta, tb, th] = [a.start, b.start, i.harmAt].map((t) => Date.parse(t)) as [number, number, number];
  const act = timeToAct(i);
  // Evenly spaced beats, not a time axis: the real gaps run from a minute to weeks, so they're written out
  const beats = [
    { p: 0.04, show: true },
    { p: 0.36, show: true },
    { p: 0.56, show: i.flaggedAt !== null },
    { p: 0.9, show: true },
  ];
  const X = (p: number) => 40 + p * 920;
  const head = X(at);
  const seen = (n: number) => at >= beats[n]!.p - 0.001;
  const files = i.sharedFiles ?? [];
  const meet = X(0.9);
  return (
    <section className="cx-replay" aria-label="Replay">
      <header className="cx-replay__head">
        <div>
          <span className="cx-eyebrow">{KIND[i.kind].label} · {i.repo} · {day(i.harmAt)}</span>
          <h3>{a.person === b.person ? <>{first(a.person)} <em>×</em> {first(b.person)}</> : <><span className="cx-a">{first(a.person)}</span> <em>×</em> <span className="cx-b">{first(b.person)}</span></>}</h3>
        </div>
        <button type="button" data-slot="cx-btn" className="cx-btn" onClick={() => (done ? (setAt(0), setPlaying(true)) : setPlaying(!playing))}>
          {done ? <RotateCcw size={14} aria-hidden="true" /> : playing ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
          {done ? "Play again" : playing ? "Pause" : "Play"}
        </button>
      </header>
      <svg viewBox="0 0 1000 190" className="cx-stage" aria-hidden="true">
        <clipPath id="cx-clip"><rect x={0} y={0} width={head} height={190} /></clipPath>
        <path d={`M${X(0.04)} 50 L${X(0.62)} 50 C${X(0.78)} 50 ${X(0.8)} 95 ${meet} 95`} className="cx-track" />
        <path d={`M${X(0.36)} 140 L${X(0.62)} 140 C${X(0.78)} 140 ${X(0.8)} 95 ${meet} 95`} className="cx-track" />
        <g clipPath="url(#cx-clip)">
          <path d={`M${X(0.04)} 50 L${X(0.62)} 50 C${X(0.78)} 50 ${X(0.8)} 95 ${meet} 95`} className="cx-run cx-run--a" />
          <path d={`M${X(0.36)} 140 L${X(0.62)} 140 C${X(0.78)} 140 ${X(0.8)} 95 ${meet} 95`} className="cx-run cx-run--b" />
        </g>
        <circle cx={X(0.04)} cy={50} r={7} className="cx-dot--a" data-on={seen(0) || undefined} />
        <circle cx={X(0.36)} cy={140} r={7} className="cx-dot--b" data-on={seen(1) || undefined} />
        {i.flaggedAt && seen(2) && (
          <g className="cx-pop">
            <line x1={X(0.56)} x2={X(0.56)} y1={14} y2={176} className="cx-flag" />
            <circle cx={X(0.56)} cy={95} r={20} className="cx-flag__halo" />
            <circle cx={X(0.56)} cy={95} r={9} className="cx-flag__dot" />
          </g>
        )}
        {seen(3) && <g className="cx-pop"><circle cx={meet} cy={95} r={26} className="cx-hit__halo" /><circle cx={meet} cy={95} r={11} className="cx-hit" /></g>}
      </svg>
      <ol className="cx-beats" data-flag={i.flaggedAt !== null || undefined}>
        <li data-on={seen(0) || undefined}><span className="cx-when">{day(ta)}</span><b>{first(a.person)} starts</b><span>{a.title}</span></li>
        <li data-on={seen(1) || undefined}><span className="cx-when">{span(Math.max(0, tb - ta))} later</span><b>{a.person === b.person ? "The same work starts again" : `${first(b.person)} starts too`}</b><span>{b.title}</span></li>
        {i.flaggedAt !== null && <li data-on={seen(2) || undefined} data-tone="flag"><span className="cx-when">As the second change opens</span><b>The warning</b><span>{act ? `${span(act)} left to stop it` : "Too late to act on"}</span></li>}
        <li data-on={seen(3) || undefined} data-tone="hit"><span className="cx-when">{th > tb ? `${span(th - tb)} after the second start` : "Right away"}</span><b>{KIND[i.kind].end}</b><span>{i.flaggedAt === null ? "The replay gave no warning" : `${a.ref} and ${b.ref}`}</span></li>
      </ol>
      {files.length > 0 && (
        <p className="cx-files"><b>{files.length}</b> {files.length === 1 ? "file" : "files"} changed by both {files.slice(0, 4).map((f) => <code key={f}>{f.split("/").slice(-2).join("/")}</code>)}{files.length > 4 && <span>+{files.length - 4}</span>}</p>
      )}
    </section>
  );
}

function CollisionTable({ items, pick }: { items: Incident[]; pick: (id: string) => void }) {
  return (
    <div className="cx-table">
      <table>
        <thead><tr><th scope="col">Date</th><th scope="col">Who</th><th scope="col">What</th><th scope="col">Kind</th><th scope="col">Repo</th><th scope="col">Warning</th></tr></thead>
        <tbody>
          {[...items].sort((a, b) => Date.parse(b.harmAt) - Date.parse(a.harmAt)).map((i) => {
            const act = timeToAct(i);
            return (
              <tr key={i.id}>
                <td>{day(i.harmAt)}</td>
                <td>{pairOf(i)}</td>
                <td><button type="button" data-slot="cx-link" onClick={() => pick(i.id)}>{inOrder(i)[0].title}</button></td>
                <td>{KIND[i.kind].label}</td>
                <td>{i.repo}</td>
                <td>{i.flaggedAt === null ? "Missed" : act ? `${span(act)} ahead` : "Too late"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function OverlapData({ source }: { source: Source }) {
  const [load, setLoad] = useState<Load>({ at: "loading" });
  const [names, setNames] = useState(false);
  const [view, setView] = useState<"live" | "map" | "table" | null>(null);
  const [person, setPerson] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [plays, setPlays] = useState(0);
  const stage = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let live = true;
    void loadOverlaps(source, names).then((l) => {
      if (!live) return;
      setLoad(l);
      setPerson(null);
      setChosen(null);
    });
    return () => {
      live = false;
    };
  }, [source, names]);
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
  // The live view reads best with what each agent was asked to do; without that, the map leads
  const shownView = view ?? (file.incidents.some((i) => i.sides.some((s) => s.brief)) ? "live" : "map");
  const items = file.incidents.filter((i) => person === null || i.sides.some((s) => s.person === person));
  if (!file.incidents.length) return <div className="v2-empty"><b>No collisions in this file</b></div>;
  const shown = items.find((i) => i.id === chosen) ?? best(items);
  const act = median(file.incidents.flatMap((i) => timeToAct(i) ?? []));
  const cross = file.incidents.filter((i) => i.sides[0].person !== i.sides[1].person).length;
  const { detection } = file;
  const pick = (id: string) => {
    setChosen(id);
    setPlays((n) => n + 1);
    stage.current?.scrollIntoView?.({ behavior: calm() ? "auto" : "smooth", block: "nearest" });
  };
  return (
    <div className="cx">
      <header className="cx-hero">
        <div>
          <p className="cx-eyebrow">{file.synthetic ? "Sample data" : names ? "Real data · names shown · this computer only" : "Real data · names hidden"}</p>
          <h2><span className="cx-big">{file.incidents.length}</span> times, two changes ran into <em>the same work.</em></h2>
          <p className="cx-sub">{cross} between different people, across {countBy(file.incidents, (i) => i.repo).length} repos. The rest were one person's own parallel work.</p>
        </div>
        <dl className="cx-kpis">
          <div><dt>Known collisions the replay caught</dt><dd>{detection.found}<small> of {detection.scored}</small></dd></div>
          {act !== null && <div><dt>Typical time left to act</dt><dd>{span(act)}</dd></div>}
          {detection.judged && <div><dt>Warnings confirmed by reading both sessions</dt><dd>{detection.judged.real}<small> of {detection.judged.alerts}</small></dd></div>}
        </dl>
      </header>
      <div className="cx-bar">
        <button type="button" data-slot="cx-btn" className="cx-btn" aria-pressed={shownView === "live"} onClick={() => setView("live")}><Radio size={14} aria-hidden="true" /> Live</button>
        <button type="button" data-slot="cx-btn" className="cx-btn" aria-pressed={shownView === "map"} onClick={() => setView("map")}><Waypoints size={14} aria-hidden="true" /> Map</button>
        <button type="button" data-slot="cx-btn" className="cx-btn" aria-pressed={shownView === "table"} onClick={() => setView("table")}><Table2 size={14} aria-hidden="true" /> Table</button>
        {person !== null && <button type="button" data-slot="cx-btn" className="cx-btn" onClick={() => setPerson(null)}>{first(person)} only ×</button>}
        {!file.synthetic && <button type="button" data-slot="cx-btn" className="cx-btn cx-bar__end" onClick={() => setNames(!names)}>{names ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />} {names ? "Hide names" : "Show names"}</button>}
      </div>
      {shownView === "live" ? <LiveFeed key={`${source}-${names}-${person}`} items={items} synthetic={file.synthetic} /> : shownView === "map" ? <CollisionMap items={items} all={file.incidents} picked={shown?.id ?? null} pick={pick} person={person} setPerson={setPerson} /> : <CollisionTable items={items} pick={pick} />}
      <div ref={stage}>{shownView !== "live" && shown && <Replay key={`${shown.id}-${plays}`} i={shown} />}</div>
      <p className="cx-foot">
        Warnings are a replay over past work, when a second change opened, about {detection.alertsPerHundred} per 100 changes. Nothing here is a live alert. {file.synthetic ? "The team and its numbers are invented." : `${file.source}. Delete by ${day(file.deleteBy)}.`}
      </p>
    </div>
  );
}
