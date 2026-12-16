// Settings – split into small pages with their own sidebar (the shell's settings mode: "‹ Settings" on top).
// Each row asks one plain question, says in one line what it does, and keeps the technical detail behind
// "How it works". Agents (harnesses) are one list with a clear state and one next step each, so it scales
// past two; every agent's own page holds all its settings, messages included. ⌘K searches every setting.
import { useEffect, useState, type ReactNode } from "react";
import { Activity, ArrowLeft, Blocks, ChevronRight, CircleUser, MoreHorizontal, Radio, Rocket, Settings2, ShieldCheck } from "lucide-react";
import { DropdownMenu } from "../../../src/affectui/registry/dropdown-menu/component.clean";
import type { ShellGroup, ShellNavItem } from "../../../src/affectui/screens/app-shell/component";
import { HarnessIcon } from "../../../src/sessions/harness-icon";
import { setThemePreference, themePreference } from "../../../src/shell/theme";
import { HarnessLogo } from "../operator/WeekPanel";
import { PageHead } from "../operator2/PageHead";
import { faceOf } from "../operator2/brands";
import { DATA_MODE, ME, ME_EMAIL } from "./model";
import { Select, Switch } from "./parts";

type IconSvgElement = ShellNavItem["icon"];
export type SettingsTab = "general" | "agents" | "messages" | "starting" | "sharing" | "account" | "diagnostics";
export type SettingsRoute = { tab?: SettingsTab; agent?: string; focus?: string };

// ---------- Agents (harnesses) ----------
export type AgentState = "connected" | "attention" | "found" | "missing";
export type Agent = {
  id: string;
  name: string;
  state: AgentState;
  /** Messages reach it during a turn, or wait until the turn ends */
  delivery: "turn" | "end";
  openWith: string;
  openOptions: string[];
  fullAccess: boolean;
  /** Only Claude Code has cloud sessions to upload */
  cloud?: boolean;
  folder: string;
  how: string;
};

const DEMO_AGENTS: Agent[] = [
  { id: "claude", name: "Claude Code", state: "connected", delivery: "turn", openWith: "Automatic", openOptions: ["Automatic", "Claude Desktop", "Terminal"], fullAccess: true, cloud: false, folder: "~/.claude", how: "Messages arrive through crossSessionInbound in your Claude settings." },
  { id: "codex", name: "Codex", state: "attention", delivery: "end", openWith: "Automatic", openOptions: ["Automatic", "Codex app", "Terminal"], fullAccess: false, folder: "~/.codex", how: "During a turn needs Agent Relay's hook in ~/.codex/hooks.json and its rules in ~/.codex/rules/agent-relay.rules." },
  { id: "cursor", name: "Cursor", state: "connected", delivery: "turn", openWith: "Automatic", openOptions: ["Automatic", "Cursor", "Terminal"], fullAccess: false, folder: "~/.cursor", how: "Messages arrive through Agent Relay's MCP server in Cursor." },
  { id: "opencode", name: "OpenCode", state: "found", delivery: "turn", openWith: "Automatic", openOptions: ["Automatic", "Terminal"], fullAccess: false, folder: "~/.local/share/opencode", how: "Messages arrive through Agent Relay's OpenCode plugin." },
  { id: "gemini", name: "Gemini CLI", state: "missing", delivery: "end", openWith: "Automatic", openOptions: ["Automatic", "Terminal"], fullAccess: false, folder: "~/.gemini", how: "" },
  { id: "grok", name: "Grok", state: "missing", delivery: "end", openWith: "Automatic", openOptions: ["Automatic", "Terminal"], fullAccess: false, folder: "~/.grok", how: "" },
  { id: "devin", name: "Devin", state: "missing", delivery: "end", openWith: "Automatic", openOptions: ["Automatic", "Terminal"], fullAccess: false, folder: "~/.devin", how: "" },
];

// Stress data (break-ui): many harnesses, long names and paths; none set up; exactly one
const WORST_AGENTS: Agent[] = [
  ...DEMO_AGENTS.slice(0, 3).map((a, i) => (i === 1 ? { ...a, name: "OpenAI Codex CLI (Insiders Preview)", folder: "~/Library/Application Support/com.openai.codex/profiles/work-northwind-industries" } : a)),
  ...["GitHub Copilot CLI", "Amp", "Pi", "Kiro", "Factory Droid", "Qwen Code", "Goose", "Aider", "Cline", "Warp Agent Mode"].map((name, i) => ({
    ...DEMO_AGENTS[3]!,
    id: name.toLowerCase().replace(/\W+/g, "-"),
    name,
    state: (i % 3 ? "missing" : i === 0 ? "connected" : "found") as AgentState,
  })),
];
export const AGENTS: Agent[] =
  DATA_MODE === "worst" || DATA_MODE === "many"
    ? WORST_AGENTS
    : DATA_MODE === "empty"
      ? DEMO_AGENTS.map((a) => ({ ...a, state: a.state === "missing" ? "missing" : "found" }))
      : DATA_MODE === "one"
        ? [DEMO_AGENTS[0]!]
        : DEMO_AGENTS;

const isSetUp = (a: Agent) => a.state === "connected" || a.state === "attention";
const DELIVERY = { turn: "During a turn", end: "After the turn ends" } as const;

// ---------- The sidebar ----------
const TABS: { tab: SettingsTab; label: string; icon: IconSvgElement }[] = [
  { tab: "general", label: "General", icon: Settings2 },
  { tab: "agents", label: "All agents", icon: Blocks },
  { tab: "messages", label: "Messages", icon: Radio },
  { tab: "starting", label: "Starting agents", icon: Rocket },
  { tab: "sharing", label: "Sharing & privacy", icon: ShieldCheck },
  { tab: "account", label: "Account", icon: CircleUser },
  { tab: "diagnostics", label: "Diagnostics", icon: Activity },
];
const tabItem = (t: SettingsTab): ShellNavItem => {
  const x = TABS.find((y) => y.tab === t)!;
  return { label: x.label, icon: x.icon };
};
// An agent's logo, drawn where the shell draws a nav icon
const glyphs: Record<string, IconSvgElement> = {};
const glyph = (id: string) =>
  (glyphs[id] ??= (() => <HarnessIcon source={id} className="dk-side-logo" />) as unknown as IconSvgElement);

/** The settings sidebar: General on top, then your agents (only those set up – the rest live in All agents) */
export function settingsNav(agents: Agent[]): { nav: ShellNavItem[]; groups: ShellGroup[] } {
  return {
    // The way back sits on top as a labelled row – the title bar's own back arrow only steps through settings pages
    nav: [{ label: "Back to app", icon: ArrowLeft as unknown as IconSvgElement }, tabItem("general")],
    groups: [
      { label: "Agents", items: [tabItem("agents"), ...agents.filter(isSetUp).map((a) => ({ label: a.name, icon: glyph(a.id) }))] },
      { label: "Relay", items: [tabItem("messages"), tabItem("starting")] },
      { label: "Account & app", items: [tabItem("sharing"), tabItem("account"), tabItem("diagnostics")] },
    ],
  };
}
export const settingsActive = (r: SettingsRoute, agents: Agent[]) =>
  r.agent ? (agents.find((a) => a.id === r.agent)?.name ?? "") : TABS.find((t) => t.tab === (r.tab ?? "general"))!.label;
export function settingsTarget(label: string, agents: Agent[]): SettingsRoute | null {
  const t = TABS.find((x) => x.label === label);
  if (t) return { tab: t.tab };
  const a = agents.find((x) => x.name === label);
  return a ? { tab: "agents", agent: a.id } : null;
}

// ---------- Search (⌘K): every setting, with the page it is on ----------
const INDEX: { tab: SettingsTab; id: string; label: string; keywords?: string }[] = [
  { tab: "general", id: "theme", label: "Theme", keywords: "appearance dark light mode" },
  { tab: "general", id: "zoom", label: "Text size", keywords: "zoom bigger smaller" },
  { tab: "general", id: "login", label: "Open at login", keywords: "startup launch" },
  { tab: "general", id: "keep", label: "Keep agents connected after you quit", keywords: "quit background" },
  { tab: "general", id: "update", label: "Update Agent Relay", keywords: "version install" },
  { tab: "general", id: "auto", label: "Check for updates automatically" },
  { tab: "general", id: "beta", label: "Include beta releases" },
  { tab: "agents", id: "list", label: "Connect an agent", keywords: "provider harness add install claude codex cursor opencode gemini" },
  { tab: "messages", id: "workspace", label: "Relay workspace" },
  { tab: "messages", id: "phone", label: "Reply from your phone", keywords: "mobile continue" },
  { tab: "messages", id: "native", label: "Teammates' messages start a turn", keywords: "native input" },
  { tab: "messages", id: "selfjoin", label: "Sessions can put themselves on the relay", keywords: "join register" },
  { tab: "messages", id: "general", label: "New agents join #general", keywords: "channel" },
  { tab: "messages", id: "full", label: "Show relay messages in full", keywords: "hidden pointer terminal" },
  { tab: "messages", id: "per-agent", label: "When messages arrive, per agent", keywords: "delivery mid-turn" },
  { tab: "starting", id: "accept", label: "Allow agents to be started on this Mac", keywords: "spawn" },
  { tab: "starting", id: "teammates", label: "Teammates can start agents here", keywords: "spawn" },
  { tab: "starting", id: "input", label: "Starting agent can send input", keywords: "spawn native" },
  { tab: "starting", id: "approvals", label: "Starting agent can answer permission prompts", keywords: "spawn approvals" },
  { tab: "starting", id: "max", label: "Agents at once", keywords: "spawn limit max" },
  { tab: "starting", id: "callers", label: "Apps waiting for approval", keywords: "caller requests" },
  { tab: "sharing", id: "upload", label: "Upload sessions", keywords: "policy share cloud" },
  { tab: "sharing", id: "history", label: "Keep session history", keywords: "retention delete days" },
  { tab: "sharing", id: "reports", label: "Share usage and error reports", keywords: "diagnostics telemetry privacy" },
  { tab: "account", id: "profile", label: "Log out", keywords: "sign out profile" },
  { tab: "account", id: "workspace", label: "Workspace", keywords: "switch" },
  { tab: "account", id: "health", label: "Check connection", keywords: "account health" },
  { tab: "diagnostics", id: "report", label: "Copy a report for support", keywords: "logs debug" },
  { tab: "diagnostics", id: "requests", label: "Recent requests", keywords: "network failures" },
];
export const settingsCommands = (agents: Agent[]) => [
  {
    id: "settings",
    label: "Settings",
    commands: [
      ...INDEX.map((x) => ({ id: `set:${x.tab}:${x.id}`, label: x.label, hint: TABS.find((t) => t.tab === x.tab)!.label.replace("All agents", "Agents"), keywords: x.keywords })),
      ...agents.map((a) => ({ id: `set:agent:${a.id}`, label: a.name, hint: "Agents", keywords: `${a.id} harness provider` })),
    ],
  },
];
export const settingsCommand = (id: string): SettingsRoute | null => {
  const [, tab, focus] = id.split(":");
  if (!id.startsWith("set:")) return null;
  return tab === "agent" ? { tab: "agents", agent: focus } : { tab: tab as SettingsTab, focus };
};

// ---------- Building blocks ----------
function Card({ title, sub, aside, children }: { title?: string; sub?: ReactNode; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="dk-settings__section" aria-label={title}>
      {(title || aside) && (
        <div className="dk-settings__head">
          <span>
            {title && <h3>{title}</h3>}
            {sub && <p>{sub}</p>}
          </span>
          {aside}
        </div>
      )}
      <div className="dk-settings__card">{children}</div>
    </section>
  );
}

/** One setting: a plain question, one line on what it does, the technical part behind "How it works" */
function Row({ id, title, note, more, off, onClick, children }: { id: string; title: ReactNode; note?: ReactNode; more?: ReactNode; off?: boolean; onClick?: () => void; children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div
      id={`set-${id}`}
      className="dk-setting dk-setting--row"
      data-off={off || undefined}
      data-link={onClick ? "" : undefined}
      onClick={onClick}
      // A row that leads somewhere is reachable and usable by keyboard too, not by mouse alone
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
    >
      <span>
        <b>{title}</b>
        {note && <small>{note}</small>}
        {more && (
          <button
            type="button"
            className="dk-setting__why"
            aria-expanded={open}
            onClick={(e) => {
              e.stopPropagation();
              setOpen((o) => !o);
            }}
          >
            {open ? "Hide details" : "How it works"}
          </button>
        )}
        {more && open && <small className="dk-setting__more">{more}</small>}
      </span>
      {children !== undefined && <span className="dk-setting__control">{children}</span>}
    </div>
  );
}

function Status({ state }: { state: AgentState }) {
  const text = { connected: "Connected", attention: "Needs attention", found: "Not connected", missing: "Not installed" }[state];
  return (
    <span className="dk-state" data-state={state}>
      <span aria-hidden="true" />
      {text}
    </span>
  );
}

// ---------- The page ----------
export function SettingsPage({
  route,
  go,
  agents,
  setAgents,
  notify,
}: {
  route: SettingsRoute;
  go: (r: SettingsRoute) => void;
  agents: Agent[];
  setAgents: (next: Agent[]) => void;
  notify: (text: string) => void;
}) {
  const tab = route.tab ?? "general";
  const [on, setOn] = useState<Set<string>>(new Set(["keep", "auto", "phone", "native", "selfjoin", "accept", "input", "reports"]));
  const flip = (id: string) => setOn((s) => (s.has(id) ? new Set([...s].filter((x) => x !== id)) : new Set([...s, id])));
  const sw = (id: string, label: string, disabled?: boolean) => <Switch label={label} checked={on.has(id)} onChange={() => flip(id)} disabled={disabled} />;
  const [theme, setTheme] = useState(themePreference);
  const [zoom, setZoom] = useState(100);
  const [updated, setUpdated] = useState(false);
  const [upload, setUpload] = useState("choose");
  const [history, setHistory] = useState("30 days");
  const [max, setMax] = useState("No limit");
  const [failures, setFailures] = useState(false);
  const patch = (id: string, p: Partial<Agent>) => setAgents(agents.map((a) => (a.id === id ? { ...a, ...p } : a)));

  // From search: bring the setting into view and mark it for a moment
  useEffect(() => {
    if (!route.focus) return;
    const el = document.getElementById(`set-${route.focus}`);
    if (!el) return;
    el.scrollIntoView({ block: "center" });
    el.setAttribute("data-flash", "");
    const t = setTimeout(() => el.removeAttribute("data-flash"), 1600);
    return () => clearTimeout(t);
  }, [route.focus, tab, route.agent]);

  const agent = route.agent ? agents.find((a) => a.id === route.agent) : undefined;
  if (agent) return <AgentPage a={agent} back={() => go({ tab: "agents" })} patch={(p) => patch(agent.id, p)} go={go} notify={notify} />;

  if (tab === "agents") {
    const setUp = agents.filter(isSetUp).sort((a, b) => (a.state === "attention" ? -1 : b.state === "attention" ? 1 : 0));
    const found = agents.filter((a) => a.state === "found");
    const missing = agents.filter((a) => a.state === "missing");
    const row = (a: Agent) => (
      <Row
        key={a.id}
        id={`agent-${a.id}`}
        onClick={isSetUp(a) ? () => go({ tab: "agents", agent: a.id }) : undefined}
        title={
          <span className="dk-agent">
            <HarnessLogo source={a.id} />
            {a.name}
          </span>
        }
        note={
          a.state === "connected"
            ? `Messages arrive ${DELIVERY[a.delivery].toLowerCase()}`
            : a.state === "attention"
              ? "Setup didn't finish – messages wait until a turn ends"
              : a.state === "found"
                ? "Installed on this Mac"
                : "Not installed on this Mac"
        }
      >
        {a.state === "connected" ? (
          <span className="dk-setting__value">
            <Status state={a.state} />
            <ChevronRight size={16} aria-hidden="true" />
          </span>
        ) : a.state === "attention" ? (
          <span className="dk-setting__value">
            <Status state={a.state} />
            <ChevronRight size={16} aria-hidden="true" />
          </span>
        ) : a.state === "found" ? (
          <button
            type="button"
            className="dk-tool"
            onClick={(e) => {
              e.stopPropagation();
              patch(a.id, { state: "connected" });
              notify(`${a.name} connected`);
            }}
          >
            Connect
          </button>
        ) : (
          <button
            type="button"
            className="dk-tool dk-tool--quiet"
            onClick={(e) => {
              e.stopPropagation();
              notify(`How to install ${a.name} – not in the prototype`);
            }}
          >
            How to install
          </button>
        )}
      </Row>
    );
    return (
      <div className="dk-settings">
        <PageHead title="Agents" sub="The coding agents on this Mac that Agent Relay reads, messages and starts." />
        <div id="set-list" className="dk-settings__anchor" />
        <Card title="Set up">
          {setUp.length ? setUp.map(row) : <Row id="none" title="No agent is set up yet" note="Connect one below to see its sessions and message it." />}
        </Card>
        {found.length > 0 && <Card title="Found on this Mac" sub="Connect one to see its sessions and message it.">{found.map(row)}</Card>}
        {missing.length > 0 && <Card title="Also works with">{missing.map(row)}</Card>}
      </div>
    );
  }

  if (tab === "messages")
    return (
      <div className="dk-settings">
        <PageHead title="Messages" sub="How messages between you, your teammates and your agents get through." />
        <Card>
          <Row id="workspace" title="Workspace: Acme" note="Agents you put on the relay get a name anyone in Acme can message.">
            <button type="button" className="dk-tool" onClick={() => go({ tab: "account", focus: "workspace" })}>
              Change
            </button>
          </Row>
        </Card>
        <Card title="Reaching your agents">
          <Row
            id="phone"
            title="Reply from your phone"
            note="Your messages from the phone continue a session as your own turns."
            more="Claude Code's tool approvals come to your phone too; other prompts stay on this Mac. Needs Claude Code 2.1.310 or later – Agent Relay installs its plugin, and a session that is already open needs /reload-plugins once. Keep the Mac awake and the session running."
          >
            {sw("phone", "Reply from your phone")}
          </Row>
          <Row
            id="native"
            title="Teammates' messages start a turn"
            note="Off: they arrive as a note the agent reads when it's ready."
            more="On: a direct message from a teammate, or their agent, starts a user turn labelled with the sender. Channel posts and mentions always arrive as notes, and tool approvals still come to you."
          >
            {sw("native", "Teammates' messages start a turn")}
          </Row>
          <Row id="selfjoin" title="Sessions can put themselves on the relay" note="A session may turn on its own messages – never another session's." more="Through the private desktop socket, only for supported agents.">
            {sw("selfjoin", "Sessions can put themselves on the relay")}
          </Row>
          <Row id="general" title="New agents join #general" note="Off: agents are reached by direct message only.">
            {sw("general", "New agents join #general")}
          </Row>
        </Card>
        <Card title="What you see">
          <Row id="full" title="Show relay messages in full" note="Off: a short pointer in the terminal. The agent always gets the whole message.">
            {sw("full", "Show relay messages in full")}
          </Row>
        </Card>
        <div id="set-per-agent" className="dk-settings__anchor" />
        <Card title="Per agent" sub="Whether a message reaches an agent mid-task depends on the agent. Change it on its page.">
          {!agents.some(isSetUp) && (
            <Row id="per-none" title="No agent is set up yet" onClick={() => go({ tab: "agents" })}>
              <ChevronRight size={16} aria-hidden="true" className="dk-setting__chev" />
            </Row>
          )}
          {agents.filter(isSetUp).map((a) => (
            <Row
              key={a.id}
              id={`per-${a.id}`}
              onClick={() => go({ tab: "agents", agent: a.id })}
              title={
                <span className="dk-agent">
                  <HarnessLogo source={a.id} />
                  {a.name}
                </span>
              }
            >
              <span className="dk-setting__value">
                {a.state === "attention" ? <Status state="attention" /> : DELIVERY[a.delivery]}
                <ChevronRight size={16} aria-hidden="true" />
              </span>
            </Row>
          ))}
        </Card>
      </div>
    );

  if (tab === "starting") {
    const off = !on.has("accept");
    return (
      <div className="dk-settings">
        <PageHead title="Starting agents" sub="Whether agents can be started on this Mac – by your agents, by you from elsewhere, or by teammates." />
        <Card>
          <Row id="accept" title="Allow agents to be started on this Mac" note="They run in the background as you, in the folder the request names, until they're released.">
            {sw("accept", "Allow agents to be started on this Mac")}
          </Row>
        </Card>
        <Card title="Who can start them">
          <Row id="you" title="You and your agents" off={off}>
            <span className="dk-setting__value">Always</span>
          </Row>
          <Row id="teammates" title="Teammates can start agents here" note="Workspace owners and admins." off={off}>
            {sw("teammates", "Teammates can start agents here", off)}
          </Row>
        </Card>
        <Card title="What the agent that started it may do">
          <Row id="input" title="Send it input as you" note="Off: its messages arrive as notes, like any other agent's." off={off}>
            {sw("input", "Send it input as you", off)}
          </Row>
          <Row id="approvals" title="Answer its permission prompts" note="Off: only you can. Teammates and other agents never can." off={off}>
            {sw("approvals", "Answer its permission prompts", off)}
          </Row>
        </Card>
        <Card title="Limits">
          <Row id="max" title="Agents at once" note="A start beyond the limit is refused, not queued. An idle agent counts until it's released." off={off}>
            <Select value={max} options={["No limit", "1", "2", "4", "8"]} onChange={setMax} label="Agents at once" />
          </Row>
        </Card>
        <Card title="Waiting for your approval">
          <Row id="callers" title="No app is asking right now" note="Apps that want to start agents here wait in this list until you allow or deny them.">
            <button type="button" className="dk-tool" onClick={() => notify("Nothing new")}>
              Refresh
            </button>
          </Row>
        </Card>
        <p className="dk-settings__foot">Agents started here are addressed name@ana-macbook.</p>
      </div>
    );
  }

  if (tab === "sharing") {
    const POLICIES = [
      { id: "choose", title: "Only sessions I choose", note: "New sessions stay on this Mac until you turn on Upload for them." },
      { id: "new", title: "New sessions", note: "Every new session uploads. Older ones stay on this Mac." },
      { id: "all", title: "All sessions, old and new", note: "Sessions you turned off stay off." },
    ];
    return (
      <div className="dk-settings">
        <PageHead title="Sharing & privacy" sub="What leaves this Mac, and what stays." />
        <Card title="Upload sessions" sub="Uploaded sessions can be read by your workspace. Sessions on the relay always upload.">
          <div id="set-upload" role="radiogroup" aria-label="Upload sessions">
            {POLICIES.map((p) => (
              <label key={p.id} className="dk-setting dk-setting--row dk-radio">
                <input type="radio" name="upload" checked={upload === p.id} onChange={() => setUpload(p.id)} />
                <span>
                  <b>{p.title}</b>
                  <small>{p.note}</small>
                </span>
              </label>
            ))}
          </div>
        </Card>
        <Card title="On this Mac">
          <Row id="history" title="Keep session history for" note="Older sessions are removed from this Mac. Uploaded copies stay.">
            <Select value={history} options={["7 days", "30 days", "90 days", "1 year", "Forever"]} onChange={setHistory} label="Keep session history for" />
          </Row>
        </Card>
        <Card title="Reports">
          <Row
            id="reports"
            title="Share usage and error reports"
            note="Which features you use and kinds of errors – never message text, paths or credentials."
            more="Linked to your Agent Relay account after sign-in. Searches, URLs and raw errors are never sent. Turning this off stops all of it."
          >
            {sw("reports", "Share usage and error reports")}
          </Row>
        </Card>
      </div>
    );
  }

  if (tab === "account")
    return (
      <div className="dk-settings">
        <PageHead title="Account" sub="Who you're signed in as, and where your sessions go." />
        <Card>
          <Row
            id="profile"
            title={
              <span className="dk-agent">
                <img className="dk-avatar" src={faceOf(ME)} alt="" />
                <span>
                  {ME}
                  <small>{ME_EMAIL}</small>
                </span>
              </span>
            }
          >
            <button type="button" className="dk-tool dk-tool--danger" onClick={() => notify("Log out – not in the prototype")}>
              Log out…
            </button>
          </Row>
        </Card>
        <Card title="Workspace">
          <Row id="workspace" title="Acme" note="Shared sessions belong here. To switch, log out and sign in to another workspace.">
            <span className="dk-setting__value">Team plan</span>
          </Row>
          <Row id="health" title={<Status state="connected" />} note="Your sign-in and workspace access are checked automatically.">
            <button type="button" className="dk-tool" onClick={() => notify("Signed in – workspace reachable")}>
              Check now
            </button>
          </Row>
        </Card>
      </div>
    );

  if (tab === "diagnostics") {
    const REQS = [
      { m: "GET", p: "/workspaces/…/sessions/agents", at: "17:55:57", code: "Pending", ms: "" },
      { m: "GET", p: "/workspaces/…/capy/projects", at: "17:55:46", code: "409", ms: "718 ms", fail: true },
      { m: "GET", p: "/workspaces/…/sessions/agents", at: "17:55:44", code: "200", ms: "1442 ms" },
      { m: "POST", p: "/mcp/shared-sessions", at: "17:55:41", code: "200", ms: "845 ms" },
      { m: "GET", p: "/v1/workspace", at: "17:55:39", code: "200", ms: "1333 ms" },
      { m: "GET", p: "/auth/whoami", at: "17:55:37", code: "200", ms: "2812 ms" },
      { m: "GET", p: "/workspaces/…/capy/projects", at: "17:54:46", code: "409", ms: "794 ms", fail: true },
    ].filter((r) => !failures || r.fail);
    return (
      <div className="dk-settings">
        <PageHead title="Diagnostics" sub="When something isn't working: what the app sent, and what came back." />
        <Card>
          <Row id="report" title="Copy a report for support" note="App version, settings and recent errors – no message text.">
            <button type="button" className="dk-tool" onClick={() => notify("Report copied")}>
              Copy report
            </button>
          </Row>
        </Card>
        <Card
          title="Recent requests"
          aside={
            <label className="dk-settings__toggle">
              Failures only <Switch label="Failures only" checked={failures} onChange={setFailures} />
            </label>
          }
        >
          <div id="set-requests">
            {REQS.map((r, i) => (
              <div key={i} className="dk-setting dk-setting--row dk-req" data-fail={r.fail || undefined}>
                <span className="dk-req__dot" aria-hidden="true" />
                <code title={`${r.m} ${r.p}`}>
                  {r.m} {r.p}
                </code>
                <small>{r.at}</small>
                <small className="dk-req__code">{r.code}</small>
                <small className="dk-req__ms">{r.ms}</small>
              </div>
            ))}
          </div>
        </Card>
      </div>
    );
  }

  // General
  return (
    <div className="dk-settings">
      <PageHead title="General" sub="How Agent Relay looks and runs on this Mac." />
      <Card title="Appearance">
        <Row id="theme" title="Theme">
          <span className="dk-seg" role="radiogroup" aria-label="Theme">
            {(["system", "light", "dark"] as const).map((t) => (
              <button
                key={t}
                type="button"
                role="radio"
                aria-checked={theme === t}
                onClick={() => {
                  setThemePreference(t);
                  setTheme(t);
                }}
              >
                {t === "system" ? "Match Mac" : t === "light" ? "Light" : "Dark"}
              </button>
            ))}
          </span>
        </Row>
        <Row id="zoom" title="Text size" note="⌘+ and ⌘− work too.">
          <span className="dk-seg dk-seg--step">
            <button type="button" aria-label="Smaller" disabled={zoom <= 80} onClick={() => setZoom(zoom - 10)}>
              −
            </button>
            <span>{zoom}%</span>
            <button type="button" aria-label="Larger" disabled={zoom >= 150} onClick={() => setZoom(zoom + 10)}>
              +
            </button>
          </span>
        </Row>
      </Card>
      <Card title="Startup">
        <Row id="login" title="Open at login" note="Starts Agent Relay and its background service when you log in.">
          {sw("login", "Open at login")}
        </Row>
        <Row id="keep" title="Keep agents connected after you quit" note="Off: quitting takes your agents off the relay and pauses uploads until you open the app again.">
          {sw("keep", "Keep agents connected after you quit")}
        </Row>
      </Card>
      <Card title="Updates">
        <Row id="update" title={updated ? "Agent Relay 2026.11.23 – up to date" : "Agent Relay 2026.11.23 is available"} note={updated ? undefined : "You have 2026.11.5. The app reopens after installing."}>
          {updated ? (
            <button type="button" className="dk-tool" onClick={() => notify("You're up to date")}>
              Check now
            </button>
          ) : (
            <button
              type="button"
              className="dk-primary dk-primary--sm"
              onClick={() => {
                setUpdated(true);
                notify("Updated to 2026.11.23");
              }}
            >
              Update
            </button>
          )}
        </Row>
        <Row id="auto" title="Check for updates automatically" note="Once a day. You choose when to install.">
          {sw("auto", "Check for updates automatically")}
        </Row>
        <Row id="beta" title="Include beta releases" note="New features earlier; they may be less reliable.">
          {sw("beta", "Include beta releases")}
        </Row>
      </Card>
    </div>
  );
}

/** One agent: its state and next step on top, then everything about it – messages included */
function AgentPage({ a, back, patch, go, notify }: { a: Agent; back: () => void; patch: (p: Partial<Agent>) => void; go: (r: SettingsRoute) => void; notify: (t: string) => void }) {
  const [details, setDetails] = useState(false);
  return (
    <div className="dk-settings">
      <header className="dk-agent-head">
        <HarnessLogo source={a.id} />
        <span>
          <h2>{a.name}</h2>
          <Status state={a.state} />
        </span>
        <DropdownMenu
          align="end"
          aria-label={`${a.name} options`}
          items={[
            {
              label: "Disconnect",
              danger: true,
              onSelect: () => {
                patch({ state: "found" });
                notify(`${a.name} disconnected`);
                back();
              },
            },
          ]}
          trigger={({ triggerProps }) => (
            <button type="button" className="dk-tool dk-tool--icon" aria-label={`${a.name} options`} {...triggerProps}>
              <MoreHorizontal size={16} aria-hidden="true" />
            </button>
          )}
        />
      </header>

      {a.state === "attention" && (
        <div className="dk-notice" role="status">
          <span>
            <b>Setup didn't finish</b>
            <small>Messages for {a.name} wait until a turn ends. Try again to let them arrive while it works.</small>
            {details && <small className="dk-setting__more">{a.how}</small>}
          </span>
          <span className="dk-notice__actions">
            <button type="button" className="dk-tool dk-tool--quiet" onClick={() => setDetails((d) => !d)}>
              {details ? "Hide details" : "Details"}
            </button>
            <button
              type="button"
              className="dk-primary dk-primary--sm"
              onClick={() => {
                patch({ state: "connected", delivery: "turn" });
                notify(`${a.name} is set up`);
              }}
            >
              Try again
            </button>
          </span>
        </div>
      )}

      <Card title="Messages">
        <Row
          id="delivery"
          title="When messages arrive"
          note={a.delivery === "turn" ? "At the agent's next step, even in the middle of a task." : "A message waits until the agent finishes what it's doing."}
          more={a.how}
        >
          <Select value={a.delivery} options={(["turn", "end"] as const).map((v) => ({ value: v, label: DELIVERY[v] }))} onChange={(v) => patch({ delivery: v })} label="When messages arrive" />
        </Row>
        <Row id="all-messages" title="Settings for all agents" note="Your phone, teammates, #general." onClick={() => go({ tab: "messages" })}>
          <ChevronRight size={16} aria-hidden="true" className="dk-setting__chev" />
        </Row>
      </Card>
      <Card title="Sessions">
        <Row id="open" title="Open its sessions in" note={a.openOptions[1] !== "Terminal" ? `${a.openOptions[1]} is installed.` : undefined}>
          <Select value={a.openWith} options={a.openOptions} onChange={(v) => patch({ openWith: v })} label="Open its sessions in" />
        </Row>
        <Row id="folder" title="Reads sessions from" note={a.folder}>
          <button type="button" className="dk-tool" onClick={() => notify("Change folders – not in the prototype")}>
            Change…
          </button>
        </Row>
        {a.cloud !== undefined && (
          <Row
            id="cloud"
            title="Also upload cloud sessions"
            note="Your claude.ai sessions, read with your Claude Code sign-in."
            more="When you turn this on, macOS asks whether Agent Relay may use Claude Code's sign-in from your Keychain. Choose Always Allow so uploads go on in the background."
          >
            <Switch label="Also upload cloud sessions" checked={a.cloud} onChange={(v) => patch({ cloud: v })} />
          </Row>
        )}
      </Card>
      <Card title="When Agent Relay starts it">
        <Row
          id="access"
          title="Full access"
          note="Runs without permission prompts. Off: it may edit files; anything else asks, and you can answer from anywhere."
          more={a.id === "claude" ? "Starts Claude with --dangerously-skip-permissions." : undefined}
        >
          <Switch label="Full access" checked={a.fullAccess} onChange={(v) => patch({ fullAccess: v })} />
        </Row>
      </Card>
    </div>
  );
}
