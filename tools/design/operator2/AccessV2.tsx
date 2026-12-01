// Access v2 – one agent at a time instead of a grid of dots. After Mobbin (1 Dec): Revolut Business lists a
// role's areas with their access on the right; WRITER and Notion's agent settings list an agent's tools as
// rows – logo, name, level. So: the people on the left with their agents hanging under them, the picked
// agent's tools on the right in three groups – its code, the outside world, the sensitive ones.
import { useEffect, useRef, useState } from "react";
import { ShieldAlert, X } from "lucide-react";
import type { Overview } from "../operator/model";
import { PageHead } from "./PageHead";
import { LEVEL_LABEL, TOOLS, agentsOf, type Agent, type Level } from "./AccessPage";
import { faceOf, harnessLogo } from "./brands";
import "./access.css";

const GROUPS: { title: string; ids: string[] }[] = [
  { title: "Code", ids: ["read", "edit", "run", "pr"] },
  { title: "Outside the code", ids: ["web", "slack"] },
  { title: "Sensitive", ids: ["db", "deploy", "secrets"] },
];
const sensitiveAlone = (a: Agent) => TOOLS.filter((t) => t.sensitive && a.access[t.id] === "own");

export function AccessV2({ data }: { data: Overview }) {
  const agents = agentsOf(data);
  // Open on the agent with the most to look at
  const first = agents.find((a) => sensitiveAlone(a).length) ?? agents[0];
  const [picked, setPicked] = useState<string | null>(null);
  const agent = agents.find((a) => a.name === picked) ?? first;
  // The tool whose details are open
  const [open, setOpen] = useState<string | null>(null);

  if (!agent)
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

  const owners = [...new Set(agents.map((a) => a.owner))];
  const flagged = agents.filter((a) => sensitiveAlone(a).length).length;

  return (
    <div className="ac ac2">
      <PageHead title="Access" sub="Which agents can use which tools, and whose agents they are." />

      {flagged > 0 && (
        <p className="ac2-note">
          <ShieldAlert size={14} aria-hidden="true" />
          {flagged === 1
            ? "1 agent deploys, reads secrets or changes the database without asking"
            : `${flagged} agents deploy, read secrets or change the database without asking`}
        </p>
      )}

      <div className="ac2-split">
        {/* People, each with their agents hanging under them */}
        <nav className="ac2-people" aria-label="Agents by person">
          {owners.map((owner) => (
            <div key={owner} className="ac2-person">
              <span className="ac2-person__head">
                <img className="ac2-face" src={faceOf(owner)} alt="" />
                {owner}
              </span>
              <div className="ac2-tree">
                {agents
                  .filter((a) => a.owner === owner)
                  .map((a) => {
                    const logo = harnessLogo(a.source);
                    return (
                      <button
                        key={a.name}
                        type="button"
                        className="ac2-agent"
                        aria-current={a.name === agent.name || undefined}
                        title={`${a.name} · ${a.source}`}
                        onClick={() => setPicked(a.name)}
                      >
                        <span className="ac2-harness" aria-hidden="true">
                          {logo && <img src={logo} alt="" />}
                        </span>
                        <span className="ac2-agent__name">{a.name}</span>
                        {sensitiveAlone(a).length > 0 && <span className="ac2-dot" aria-label="Sensitive access on its own" />}
                      </button>
                    );
                  })}
              </div>
            </div>
          ))}
        </nav>

        <section className="ac2-detail" aria-label={`${agent.name}'s tools`} key={agent.name}>
          <h3 className="ac2-detail__name">{agent.name}</h3>
          {GROUPS.map((g) => (
            <div key={g.title} className="ac2-tools" data-sensitive={g.title === "Sensitive" || undefined}>
              <span className="ac2-tools__title">{g.title}</span>
              {g.ids.map((id) => {
                const t = TOOLS.find((x) => x.id === id)!;
                const level = agent.access[id] as Level;
                const Icon = t.icon;
                const Logo = t.logo;
                return (
                  <button key={id} type="button" className="ac2-tool" data-level={level} title={t.hint} onClick={() => setOpen(id)}>
                    <span className="ac2-tool__icon" aria-hidden="true">
                      {Logo ? <Logo /> : <Icon size={16} />}
                    </span>
                    <span className="ac2-tool__name">{t.label}</span>
                    <span className="ac2-tool__uses">{level !== "none" ? `${agent.uses[id]}× this week` : ""}</span>
                    <span className="ac2-level" data-level={level} data-sensitive={(t.sensitive && level === "own") || undefined}>
                      {LEVEL_LABEL[level]}
                    </span>
                  </button>
                );
              })}
            </div>
          ))}
        </section>
      </div>
      {open && <ToolDialog agent={agent} toolId={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

/**
 * Sample details per tool – what it reaches (scope), who allowed it, and what the agent last did with it.
 * Only what the row doesn't already say: no level, no weekly count, no description.
 */
const SCOPE: Record<string, string> = {
  read: "relay-web, cloud, relay-desktop",
  edit: "Its own branches in relay-web and cloud",
  run: "Its sandbox – tests, builds, package scripts",
  pr: "AgentWorkforce/relay-web, AgentWorkforce/cloud",
  web: "Any public page",
  slack: "#eng-agents, #deploys",
  db: "Staging database – read and write",
  deploy: "relay-web to production",
  secrets: "Staging keys only",
};
const RECENT: Record<string, string[]> = {
  read: ["Searched the code for cache headers", "Read edge/router.ts", "Searched for webhook handlers"],
  edit: ["Changed edge/router.ts", "Added tests for the cache check", "Updated the migration guide"],
  run: ["Ran the test suite – 412 passed", "Built the edge bundle", "Ran the linter"],
  pr: ["Opened pull request #482", "Answered a review comment on #478", "Pushed 2 commits to #482"],
  web: ["Looked up Cloudflare cache rules", "Read the Vercel edge docs", "Looked up a Node release note"],
  slack: ["Posted the deploy summary in #deploys", "Asked about the staging hostname in #eng-agents"],
  db: ["Ran a migration on staging", "Read 120 rows from the webhooks table"],
  deploy: ["Deployed relay-web to production", "Rolled back a preview deploy"],
  secrets: ["Read the staging Stripe key"],
};
const AGO = ["12 min ago", "2 h ago", "Yesterday"];

function ToolDialog({ agent, toolId, onClose }: { agent: Agent; toolId: string; onClose: () => void }) {
  const t = TOOLS.find((x) => x.id === toolId)!;
  const level = agent.access[toolId] as Level;
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    close.current?.focus();
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [onClose]);
  const Icon = t.icon;
  const Logo = t.logo;
  const recent = level === "none" ? [] : RECENT[toolId].slice(0, Math.min(3, agent.uses[toolId]));
  // Who said yes: the agent's person for its everyday tools, the team lead (a sample name) for the sensitive ones
  const grantedBy = t.sensitive ? "Priya Shah" : agent.owner;

  return (
    <div className="ac2-dialog" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="ac2-dialog__card" role="dialog" aria-modal="true" aria-label={`${t.label} for ${agent.name}`}>
        <header className="ac2-dialog__head">
          <span className="ac2-tool__icon" aria-hidden="true">
            {Logo ? <Logo /> : <Icon size={16} />}
          </span>
          <span className="ac2-dialog__title">
            {t.label}
            <span className="rp-note">{agent.name}</span>
          </span>
          <button ref={close} type="button" className="v2-icon-btn" aria-label="Close" onClick={onClose}>
            <X size={16} aria-hidden="true" />
          </button>
        </header>

        <dl className="ac2-facts">
          <div>
            <dt>Reaches</dt>
            <dd>{level === "none" ? "Nothing – no access" : SCOPE[toolId]}</dd>
          </div>
          {level !== "none" && (
            <div>
              <dt>{level === "ask" ? "Approves" : "Allowed by"}</dt>
              <dd>
                <img className="ac2-face" src={faceOf(grantedBy)} alt="" />
                {grantedBy}
                {level === "own" && <span className="rp-note">· Nov 12</span>}
                {level === "ask" && <span className="rp-note">· usually within 5 min</span>}
              </dd>
            </div>
          )}
          {level === "none" && (
            <div>
              <dt>Can grant it</dt>
              <dd>
                <img className="ac2-face" src={faceOf(grantedBy)} alt="" />
                {grantedBy}
              </dd>
            </div>
          )}
        </dl>

        {recent.length > 0 && (
          <div className="ac2-recent">
            <span className="ac2-tools__title">Last used for</span>
            {recent.map((r, i) => (
              <div key={r} className="ac2-recent__row">
                <span>{r}</span>
                <span className="rp-note">{AGO[i]}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
