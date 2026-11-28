// The file the real-data overlap views read (docs: overlap-data/README.md). The committed sample is
// synthetic; a real file stays outside the repository and is served only by the local dev server.
export const FORMAT = "design-overlaps/2";
export const KINDS = ["duplicate_work", "superseded_work", "intent_conflict"] as const;
export type Kind = (typeof KINDS)[number];
export type Side = { ref: string; title: string; person: string; state: string; start: string; end: string | null;
  /** What the agent was asked to do, when the file has it */
  brief: string | null };
export type Incident = {
  id: string;
  repo: string;
  workstream: string;
  kind: Kind;
  confidence: "high" | "medium" | "low";
  /** When the cost had been paid: the duplicate was closed, the work replaced */
  harmAt: string;
  /** When a detector would have warned, replayed on past data; null when it wouldn't have */
  flaggedAt: string | null;
  sides: [Side, Side];
  /** Files both sides changed; null when either side's files are not known */
  sharedFiles: string[] | null;
  note: string | null;
  evidence: string | null;
};
/** A replay of the detector over past work: what it found, and how a judged sample of its alerts turned out */
export type Detection = {
  found: number;
  scored: number;
  alertsPerHundred: number;
  judged: { alerts: number; real: number } | null;
};
export type OverlapFile = {
  format: typeof FORMAT;
  synthetic: boolean;
  source: string;
  generatedAt: string;
  deleteBy: string;
  incidents: Incident[];
  detection: Detection;
};

const fail = (what: string): never => {
  throw new Error(`overlap data: ${what}`);
};
type Obj = Record<string, unknown>;
const obj = (v: unknown, what: string): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : fail(`${what} is not an object`));
const list = (v: unknown, what: string): unknown[] => (Array.isArray(v) ? v : fail(`${what} is not a list`));
const str = (v: unknown, what: string): string => (typeof v === "string" && v ? v : fail(`${what} is not text`));
const opt = (v: unknown, what: string) => (v === null ? null : str(v, what));
const time = (v: unknown, what: string) => (Number.isNaN(Date.parse(str(v, what))) ? fail(`${what} is not a time`) : (v as string));
const count = (v: unknown, what: string) => (Number.isInteger(v) && (v as number) >= 0 ? (v as number) : fail(`${what} is not a count`));
const one = <T extends string>(v: unknown, of: readonly T[], what: string): T => (of.includes(v as T) ? (v as T) : fail(`${what} is not one of ${of.join(", ")}`));

/** Checks the whole file and rebuilds it field by field, so nothing the views don't show gets through. */
export function parseOverlapFile(raw: unknown, now = Date.now()): OverlapFile {
  const f = obj(raw, "file");
  if (f.format !== FORMAT) fail(`format is not ${FORMAT}`);
  if (typeof f.synthetic !== "boolean") fail("synthetic is not true or false");
  const deleteBy = time(f.deleteBy, "deleteBy");
  if (Date.parse(deleteBy) <= now) fail("past its delete-by date");
  const side = (v: unknown): Side => {
    const s = obj(v, "side");
    return { ref: str(s.ref, "ref"), title: str(s.title, "title"), person: str(s.person, "person"), state: str(s.state, "state"), start: time(s.start, "start"), end: s.end === null ? null : time(s.end, "end"), brief: s.brief === undefined || s.brief === null ? null : str(s.brief, "brief") };
  };
  const incidents = list(f.incidents, "incidents").map((v): Incident => {
    const i = obj(v, "incident");
    const sides = list(i.sides, "sides");
    if (sides.length !== 2) fail("an incident has two sides");
    return {
      id: str(i.id, "id"),
      repo: str(i.repo, "repo"),
      workstream: str(i.workstream, "workstream"),
      kind: one(i.kind, KINDS, "kind"),
      confidence: one(i.confidence, ["high", "medium", "low"] as const, "confidence"),
      harmAt: time(i.harmAt, "harmAt"),
      flaggedAt: i.flaggedAt === null ? null : time(i.flaggedAt, "flaggedAt"),
      sides: [side(sides[0]), side(sides[1])],
      sharedFiles: i.sharedFiles === null ? null : list(i.sharedFiles, "sharedFiles").map((x) => str(x, "file")),
      note: opt(i.note, "note"),
      evidence: opt(i.evidence, "evidence"),
    };
  });
  const d = obj(f.detection, "detection");
  return {
    format: FORMAT,
    synthetic: f.synthetic as boolean,
    source: str(f.source, "source"),
    generatedAt: time(f.generatedAt, "generatedAt"),
    deleteBy,
    incidents,
    detection: {
      found: count(d.found, "found"),
      scored: count(d.scored, "scored"),
      alertsPerHundred: count(d.alertsPerHundred, "alertsPerHundred"),
      judged: d.judged === null ? null : { alerts: count(obj(d.judged, "judged").alerts, "alerts"), real: count(obj(d.judged, "judged").real, "real") },
    },
  };
}

/** The same shape and times without who, what or where, for showing real data to someone outside the team */
export function masked(f: OverlapFile): OverlapFile {
  const names = new Map<string, string>();
  const as = (kind: string, value: string) => {
    const key = `${kind}:${value}`;
    if (!names.has(key)) names.set(key, `${kind} ${[...names.keys()].filter((k) => k.startsWith(`${kind}:`)).length + 1}`);
    return names.get(key)!;
  };
  return {
    ...f,
    source: "Names hidden",
    incidents: f.incidents.map((i, n) => ({
      ...i,
      id: `incident-${n + 1}`,
      repo: as("Repo", i.repo),
      workstream: as("Area", i.workstream),
      sides: i.sides.map((s, k) => ({ ...s, ref: `Change ${n * 2 + k + 1}`, title: `${as("Area", i.workstream)}, change ${k + 1}`, person: as("Engineer", s.person), brief: null })) as [Side, Side],
      sharedFiles: i.sharedFiles && i.sharedFiles.map((_, k) => `File ${k + 1}`),
      note: null,
      evidence: null,
    })),
  };
}

/** "Ana & Leo" whichever side comes first; one name when both sides belong to one person */
export const pairOf = (i: Incident) => {
  const [a, b] = i.sides.map((s) => s.person).sort() as [string, string];
  return a === b ? `${a} (both sides)` : `${a} & ${b}`;
};

/** Both sides, the one that started first in front */
export const inOrder = (i: Incident): [Side, Side] => (Date.parse(i.sides[0].start) <= Date.parse(i.sides[1].start) ? i.sides : [i.sides[1], i.sides[0]]);
/** Time from the warning to the cost; null when there was no warning, or it came too late to act on */
export const timeToAct = (i: Incident) => {
  const ms = i.flaggedAt === null ? 0 : Date.parse(i.harmAt) - Date.parse(i.flaggedAt);
  return ms > 0 ? ms : null;
};
export const median = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor((xs.length - 1) / 2)]! : null);
export function countBy<T>(items: T[], key: (item: T) => string) {
  const groups = new Map<string, T[]>();
  for (const item of items) groups.set(key(item), [...(groups.get(key(item)) ?? []), item]);
  return [...groups].map(([name, rows]) => ({ name, rows })).sort((a, b) => b.rows.length - a.rows.length || (a.name < b.name ? -1 : 1));
}
