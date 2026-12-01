// Access (round 3): which agent may use which tool, and whose agent it is. One matrix – agents down, tools
// across – in the words of affectUI's Agent Permissions screen: an agent does a thing on its own, asks first,
// or has no access. Above it, the few things worth a look: agents that can touch production or secrets alone.
//
// Sample data: Agent Relay doesn't record permissions yet. The agents and their people are the scenario's
// own; what each may do is made up from the agent's role (builder, reviewer, docs) – deterministic, so it
// stays the same between visits.
import { useState, type ReactNode } from "react";
import { GitHubLogo, SlackLogo, SupabaseLogo, VercelLogo } from "./brands";
import {
  Database,
  FileSearch,
  Globe,
  GitPullRequest,
  KeyRound,
  MessageSquare,
  PencilLine,
  Rocket,
  ShieldAlert,
  SquareTerminal,
  type LucideIcon,
} from "lucide-react";
import type { Overview } from "../operator/model";
import { PageHead } from "./PageHead";
import "./access.css";

export type Level = "own" | "ask" | "none";
export type Tool = { id: string; label: string; icon: LucideIcon; logo?: () => ReactNode; sensitive?: boolean; hint: string };

export const TOOLS: Tool[] = [
  { id: "read", label: "Read code", icon: FileSearch, hint: "Open and search the repository" },
  { id: "edit", label: "Edit code", icon: PencilLine, hint: "Change files in its branch" },
  { id: "run", label: "Run commands", icon: SquareTerminal, hint: "Tests, builds, scripts in its sandbox" },
  { id: "pr", label: "GitHub", icon: GitPullRequest, logo: GitHubLogo, hint: "Open, update and comment on pull requests" },
  { id: "web", label: "Web search", icon: Globe, hint: "Look things up on the web" },
  { id: "slack", label: "Slack", icon: MessageSquare, logo: SlackLogo, hint: "Post in the team's channels" },
  { id: "db", label: "Supabase", icon: Database, logo: SupabaseLogo, sensitive: true, hint: "Query and change the staging database" },
  { id: "deploy", label: "Vercel", icon: Rocket, logo: VercelLogo, sensitive: true, hint: "Deploy to production" },
  { id: "secrets", label: "Secrets", icon: KeyRound, sensitive: true, hint: "Read API keys and credentials" },
];

export const LEVEL_LABEL: Record<Level, string> = { own: "On its own", ask: "Asks first", none: "No access" };

/** What a role may do – the starting point before the per-agent differences */
const ROLE: Record<string, Record<string, Level>> = {
  builder: { read: "own", edit: "own", run: "own", pr: "own", web: "own", slack: "ask", db: "ask", deploy: "ask", secrets: "none" },
  reviewer: { read: "own", edit: "none", run: "own", pr: "own", web: "own", slack: "own", db: "none", deploy: "none", secrets: "none" },
  docs: { read: "own", edit: "own", run: "ask", pr: "own", web: "own", slack: "ask", db: "none", deploy: "none", secrets: "none" },
};

const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

export type Agent = { name: string; source: string; owner: string; sessions: number; access: Record<string, Level>; uses: Record<string, number> };

export function agentsOf(data: Overview): Agent[] {
  const by = new Map<string, { source: string; people: Map<string, number>; sessions: number }>();
  for (const t of data.initiatives)
    for (const s of t.sessions) {
      const a = by.get(s.agent) ?? { source: s.source, people: new Map(), sessions: 0 };
      a.sessions += 1;
      if (s.person) a.people.set(s.person.name, (a.people.get(s.person.name) ?? 0) + 1);
      by.set(s.agent, a);
    }
  const list = [...by].map(([name, a], i) => {
    const role = name.endsWith("reviewer") ? "reviewer" : name.endsWith("docs") ? "docs" : "builder";
    const access = { ...ROLE[role] };
    const h = hash(name);
    // A few departures from the role, so the matrix reads like a real team's: one builder deploys on its own,
    // one may read secrets after asking, some skip Slack or the web
    if (role === "builder" && i === 0) access.deploy = "own";
    if (role === "builder" && h % 3 === 1) access.secrets = "ask";
    if (role === "builder" && h % 4 === 2) access.db = "own";
    if (h % 5 === 0) access.web = "none";
    if (h % 7 === 3) access.slack = "none";
    const uses = Object.fromEntries(TOOLS.map((t) => [t.id, access[t.id] === "none" ? 0 : (hash(name + t.id) % (t.sensitive ? 6 : 60)) + (t.sensitive ? 1 : 3)]));
    const owner = [...a.people].sort((x, y) => y[1] - x[1])[0]?.[0] ?? "Unassigned";
    return { name, source: a.source, owner, sessions: a.sessions, access, uses };
  });
  return list.sort((a, b) => a.owner.localeCompare(b.owner) || a.name.localeCompare(b.name));
}


export function AccessPage({ data }: { data: Overview }) {
  const agents = agentsOf(data);
  const [tip, setTip] = useState<string | null>(null);

  if (!agents.length)
    return (
      <>
        <PageHead title="Access" sub="Which agents can use which tools, and whose agents they are." />
        <div className="v2-empty">
          <ShieldAlert size={20} aria-hidden="true" />
          <b>No agents yet</b>
          <span>Once agents run, their access shows here.</span>
        </div>
      </>
    );

  // Worth a look: anything sensitive an agent may do without asking
  const alone = agents.flatMap((a) => TOOLS.filter((t) => t.sensitive && a.access[t.id] === "own").map((t) => ({ a, t })));
  const asking = agents.reduce((n, a) => n + TOOLS.filter((t) => t.sensitive && a.access[t.id] === "ask").length, 0);
  const people = new Set(agents.map((a) => a.owner)).size;

  return (
    <div className="ac">
      <PageHead title="Access" sub="Which agents can use which tools, and whose agents they are." />

      <dl className="rp-stats ac-stats">
        <div className="rp-stat">
          <dt>Agents</dt>
          <dd>{agents.length}</dd>
          <span className="rp-note">run by {people} {people === 1 ? "person" : "people"}</span>
        </div>
        <div className="rp-stat">
          <dt>Sensitive, on their own</dt>
          <dd data-warn={alone.length ? "" : undefined}>{alone.length}</dd>
          <span className="rp-note">deploy, secrets or database without asking</span>
        </div>
        <div className="rp-stat">
          <dt>Sensitive, after asking</dt>
          <dd>{asking}</dd>
          <span className="rp-note">a person approves each time</span>
        </div>
      </dl>

      {alone.length > 0 && (
        <section className="v2-section" aria-label="Worth a look">
          <div className="v2-section__head">
            <h3 className="v2-h">Worth a look</h3>
          </div>
          <div className="ac-flags">
            {alone.map(({ a, t }) => {
              const Icon = t.icon;
              return (
                <div key={a.name + t.id} className="ac-flag">
                  <span className="ac-flag__icon" aria-hidden="true">
                    <Icon size={16} />
                  </span>
                  <span className="ac-flag__text">
                    <span>
                      <b>{a.name}</b> can {t.id === "deploy" ? "deploy to production" : t.id === "secrets" ? "read secrets" : "change the database"} on its own
                    </span>
                    <span className="rp-note">
                      {a.owner}'s agent · used {a.uses[t.id]}× this week
                    </span>
                  </span>
                  <span className="ac-pill" data-level="own">
                    On its own
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <section className="v2-section" aria-label="Who can use what">
        <div className="v2-section__head">
          <h3 className="v2-h">Who can use what</h3>
          <span className="ac-legend" aria-hidden="true">
            {(["own", "ask", "none"] as Level[]).map((l) => (
              <span key={l}>
                <Mark level={l} />
                {LEVEL_LABEL[l]}
              </span>
            ))}
          </span>
        </div>
        <div className="ac-scroll">
          <table className="ac-matrix">
            <thead>
              <tr>
                <th className="ac-agent-h">Agent</th>
                {TOOLS.map((t) => {
                  const Icon = t.icon;
                  const Logo = t.logo;
                  return (
                    <th key={t.id} title={t.hint} data-sensitive={t.sensitive || undefined}>
                      <span className="ac-tool">
                        {Logo ? <span className="ac-logo"><Logo /></span> : <Icon size={16} aria-hidden="true" />}
                        {t.label}
                      </span>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {agents.map((a) => (
                <tr key={a.name}>
                  <th scope="row" className="ac-agent">
                    <span className="ac-agent__name">
                      {a.name}
                      <span className="rp-note">
                        {a.owner} · {a.source}
                      </span>
                    </span>
                  </th>
                  {TOOLS.map((t) => {
                    const level = a.access[t.id];
                    const key = a.name + t.id;
                    return (
                      <td
                        key={t.id}
                        data-sensitive={t.sensitive || undefined}
                        tabIndex={0}
                        aria-label={`${a.name}, ${t.label}: ${LEVEL_LABEL[level]}`}
                        onMouseEnter={() => setTip(key)}
                        onMouseLeave={() => setTip(null)}
                        onFocus={() => setTip(key)}
                        onBlur={() => setTip(null)}
                      >
                        <Mark level={level} />
                        {tip === key && (
                          <span className="rp-tip ac-tip" role="tooltip">
                            <b>
                              {a.name} · {t.label}
                            </b>
                            <span>{LEVEL_LABEL[level]}</span>
                            {level !== "none" && <span>Used {a.uses[t.id]}× this week</span>}
                            <span>{t.hint}</span>
                          </span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function Mark({ level }: { level: Level }) {
  return <span className="ac-mark" data-level={level} aria-hidden="true" />;
}
