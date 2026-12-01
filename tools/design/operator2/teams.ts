// Teams (round 3, sample data): Agent Relay doesn't know a company's teams yet – in the product they'd come
// from GitHub teams or an admin setting. Here the scenario's people are put into three teams, the same way
// every time, and the data is narrowed to one team when a team's page asks for it.
import type { Initiative, Overview, SessionItem } from "../operator/model";
import type { Overlap } from "../operator/overlaps";

export type Team = { id: string; name: string; color: string; members: { id: string; name: string }[] };
export type TeamId = "platform" | "payments" | "growth";

const TEAMS = [
  { id: "platform", name: "Platform", color: "#75b8e2" },
  { id: "payments", name: "Payments", color: "#a78bfa" },
  { id: "growth", name: "Growth", color: "#34d399" },
];
// The scenario's three people across two teams, so their overlaps run between teams
const KNOWN: Record<string, string> = { "Ana Silva": "platform", "Leo Martin": "platform", "Maya Chen": "payments" };

export function teamsOf(data: Overview): Team[] {
  const people = new Map<string, string>();
  for (const t of data.initiatives) for (const s of t.sessions) if (s.person) people.set(s.person.id, s.person.name);
  const sorted = [...people].sort((a, b) => a[1].localeCompare(b[1]));
  const of = new Map<string, string>();
  let i = 0;
  for (const [id, name] of sorted) of.set(id, KNOWN[name] ?? TEAMS[i++ % TEAMS.length].id);
  return TEAMS.map((t) => ({ ...t, members: sorted.filter(([id]) => of.get(id) === t.id).map(([id, name]) => ({ id, name })) })).filter(
    (t) => t.members.length,
  );
}

const inTeam = (team: Team) => {
  const ids = new Set(team.members.map((m) => m.id));
  return (s: SessionItem) => !!s.person && ids.has(s.person.id);
};

/** The data as one team sees it: their sessions, the tasks those sessions are on, the overlaps they're part of */
export function scopeToTeam(data: Overview, team: Team): Overview {
  const mine = inTeam(team);
  const initiatives: Initiative[] = data.initiatives
    .map((t) => ({ ...t, sessions: t.sessions.filter(mine), people: t.people.filter((p) => team.members.some((m) => m.id === p.id)) }))
    .filter((t) => t.sessions.length);
  const overlaps = data.overlaps.filter((o) => o.sides.some(mine));
  return { ...data, initiatives, overlaps };
}

/** Overlaps between this team's agents and another team's – the ones nobody inside the team would notice */
export function crossTeamOverlaps(data: Overview, team: Team, teams: Team[]): { o: Overlap; other: Team | null }[] {
  const mine = inTeam(team);
  return data.overlaps
    .filter((o) => o.sides.some(mine) && o.sides.some((s) => !mine(s)))
    .map((o) => {
      const theirs = o.sides.find((s) => !mine(s));
      const other = teams.find((t) => t.id !== team.id && !!theirs && inTeam(t)(theirs)) ?? null;
      return { o, other };
    });
}
