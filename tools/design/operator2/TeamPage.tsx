// A team's page (round 3, after Linear's "Your teams"): what a CTO wants to know about one team – how its
// tasks stand, where its agents ran into another team's, and who's on it. Built from the pieces the other
// pages already use, narrowed to the team; no numbers that the tasks below repeat.
import { useState } from "react";
import { ChevronDown, ChevronRight, CircleAlert, CreditCard, GitCompareArrows, Home, ListTodo, Server, TrendingUp, Users } from "lucide-react";
import type { Overview } from "../operator/model";
import type { Go, Route } from "./App";
import { resolutionOf } from "./overlaps2";
import { healthOf } from "./TasksPage";
import { faceOf } from "./brands";
import { shippedOf } from "./outcomes";
import { crossTeamOverlaps, scopeToTeam, type Team } from "./teams";
import "./teams.css";

/** The team's mark: its icon in the team colour on a faint square of the same colour */
const TEAM_ICON: Record<string, typeof Home> = { platform: Server, payments: CreditCard, growth: TrendingUp };
export function TeamMark({ team, size = 18 }: { team: Team; size?: number }) {
  const Icon = TEAM_ICON[team.id] ?? Users;
  return (
    <span
      className="tm-mark"
      style={{ width: size, height: size, color: team.color, background: `color-mix(in srgb, ${team.color} 18%, transparent)` }}
      aria-hidden="true"
    >
      <Icon size={Math.round(size * 0.62)} strokeWidth={2.2} color={team.color} style={{ color: team.color }} />
    </span>
  );
}


/** "Your teams" under the main menu: each team folds open to its overview, tasks and overlaps */
export function TeamsNav({ teams, route, go }: { teams: Team[]; route: Route; go: Go }) {
  const [open, setOpen] = useState(true);
  const current = "team" in route ? route.team : route.page === "teamhome" ? route.id : null;
  // Teams start folded – except the one whose page is open, so you see where you are
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  return (
    <div className="ui-as-side__group tm-nav">
      <button type="button" className="ui-as-side__label tm-nav__label" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        Your teams
        {open ? <ChevronDown size={12} aria-hidden="true" /> : <ChevronRight size={12} aria-hidden="true" />}
      </button>
      {open &&
        teams.map((team) => {
          const isOpen = expanded[team.id] ?? team.id === current;
          const sub: { label: string; icon: typeof Home; to: Route; on: boolean }[] = [
            { label: "Overview", icon: Home, to: { page: "teamhome", id: team.id }, on: route.page === "teamhome" && current === team.id },
            { label: "Tasks", icon: ListTodo, to: { page: "tasks", team: team.id }, on: route.page === "tasks" && current === team.id },
            { label: "Overlaps", icon: GitCompareArrows, to: { page: "overlaps", team: team.id }, on: route.page === "overlaps" && current === team.id },
          ];
          return (
            <div key={team.id} className="tm-team">
              <button type="button" className="ui-as-side__item tm-team__head" aria-expanded={isOpen} onClick={() => setExpanded((f) => ({ ...f, [team.id]: !isOpen }))}>
                <TeamMark team={team} />
                <span className="ui-as-side__text">{team.name}</span>
                <ChevronDown size={12} aria-hidden="true" className="tm-team__caret" data-folded={!isOpen || undefined} />
              </button>
              {isOpen &&
                sub.map(({ label, icon: Icon, to, on }) => (
                  <button key={label} type="button" className="ui-as-side__item tm-sub" aria-current={on ? "page" : undefined} onClick={() => go(to)}>
                    <Icon size={16} aria-hidden="true" />
                    <span className="ui-as-side__text">{label}</span>
                  </button>
                ))}
            </div>
          );
        })}
    </div>
  );
}

/**
 * A team at a glance, top to bottom: who's on it, what needs attention (tasks held up, open overlaps with
 * other teams), and how far each task has come. The full lists live under the team's Tasks and Overlaps.
 */
export function TeamPage({ data, team, teams, go }: { data: Overview; team: Team; teams: Team[]; go: Go }) {
  const scoped = scopeToTeam(data, team);
  const stuck = scoped.initiatives.filter((t) => healthOf(scoped, t) === "at-risk");
  const open = crossTeamOverlaps(data, team, teams).filter(({ o }) => !resolutionOf(o).resolved);
  const tasks = [...scoped.initiatives].sort((a, b) => Date.parse(b.lastTs ?? "0") - Date.parse(a.lastTs ?? "0"));

  return (
    <div className="tm">
      <header className="tm-head">
        <TeamMark team={team} size={32} />
        <h2 className="tm-title">{team.name}</h2>
        <span className="tm-faces">
          {team.members.map((m) => (
            <img key={m.id} src={faceOf(m.name)} alt={m.name} title={m.name} />
          ))}
        </span>
      </header>

      <section className="v2-section" aria-label="Needs attention">
        <h3 className="v2-h">Needs attention</h3>
        {stuck.length || open.length ? (
          <div className="tm-list">
            {stuck.map((t) => (
              <button key={t.id} type="button" className="tm-row" onClick={() => go({ page: "task", id: t.id })}>
                <span className="tm-row__icon" data-kind="risk" aria-hidden="true">
                  <CircleAlert size={14} />
                </span>
                <span className="tm-row__text">
                  {t.name}
                  <span className="rp-note">{(t.blocker ?? "Held up").replace(/\.$/, "")}</span>
                </span>
              </button>
            ))}
            {open.map(({ o, other }) => (
              <button key={o.id} type="button" className="tm-row" onClick={() => go({ page: "overlap", id: o.id })}>
                <span className="tm-row__icon" data-kind="overlap" aria-hidden="true">
                  <GitCompareArrows size={14} />
                </span>
                <span className="tm-row__text">
                  {o.title}
                  <span className="rp-note">Overlap with {other?.name ?? "another team"}</span>
                </span>
              </button>
            ))}
          </div>
        ) : (
          <p className="tm-calm">Nothing is held up, and no open overlaps with other teams.</p>
        )}
      </section>

      <section className="v2-section" aria-label="Progress">
        <h3 className="v2-h">Progress</h3>
        <div className="tm-progress">
          {tasks.map((t) => {
            const { shipped, of } = shippedOf(t);
            return (
              <button key={t.id} type="button" className="tm-task" onClick={() => go({ page: "task", id: t.id })}>
                <span className="tm-task__name">{t.name}</span>
                <span className="tm-task__bar" aria-hidden="true">
                  <span style={{ width: `${of ? (shipped / of) * 100 : 0}%`, background: team.color }} />
                </span>
                <span className="tm-task__n">
                  {shipped}/{of} shipped
                </span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
