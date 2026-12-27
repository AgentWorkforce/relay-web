// The demo week's five demos, left of the window (Florian, 27.12.): Demo 1 to Demo 5 under each other. A click slides
// out that demo's steps, in the order they're told; each says on which device it happens. A desktop step plays right
// here, from any state; a mobile or web step opens that prototype in a new tab.
// The story and its words are in design-notes/demos/. Prototype chrome, not part of the design under test.
import { useEffect, useId, useState } from "react";
import { ArrowUpRight, Globe, Monitor, Smartphone } from "lucide-react";
import { useApprovalsDemo } from "./ApprovalsDemo";
import { useSharingDemo } from "./sharing";
import { resetSkills } from "./Skills";
import { SENTENCE } from "./todos-data";
import { DATA_MODE } from "../model";

const MOBILE = "https://agentrelay-mobile.vercel.app";
const WEB = "https://agentrelay-operator.vercel.app/operator/busy/?gen=demo";

const ON = { mobile: { label: "Mobile", icon: Smartphone }, desktop: { label: "Desktop", icon: Monitor }, web: { label: "Web", icon: Globe } } as const;
type Step = { on: keyof typeof ON; text: string } & ({ href: string } | { play: () => void });
/** Empty and One don't have the sessions the desktop steps are about */
const PLAYABLE = DATA_MODE !== "empty" && DATA_MODE !== "one";
type Demo = { title: string; steps: Step[] };

export type DemoNav = {
  openInbox: (id?: string) => void;
  /** infra-staging's session, which every demo is about */
  openSession: () => void;
  openList: () => void;
  /** Demo 4's Connect room */
  openRoom: () => void;
  /** Writes a question into the ask line above the list, ready to send */
  askAbove: (text: string) => void;
};

export function DemoRail(nav: DemoNav) {
  const approvals = useApprovalsDemo(nav.openInbox);
  const sharing = useSharingDemo(nav);
  const [open, setOpen] = useState<number | null>(null);
  // The desktop step last played, "1.2"
  const [at, setAt] = useState("");
  const panel = useId();
  useEffect(() => {
    if (open === null) return;
    const key = (e: KeyboardEvent) => e.key === "Escape" && !e.defaultPrevented && setOpen(null);
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [open]);

  const DEMOS: Demo[] = [
    {
      title: "Approvals from anywhere",
      steps: [
        { on: "mobile", text: "Three requests arrive. Decide them in the Inbox.", href: `${MOBILE}/inbox` },
        { on: "desktop", text: "The same requests wait at your desk.", play: () => approvals.play("start") },
        { on: "desktop", text: "Decided on the phone, so they’re done here too.", play: () => approvals.play("phone") },
        { on: "desktop", text: "Later, a new request comes in. Approve it.", play: () => approvals.play("again") },
      ],
    },
    {
      title: "What the agents cost",
      steps: [
        { on: "web", text: "The team’s week, and where the money went.", href: `${WEB}&page=cost` },
        { on: "web", text: "The one session that cost $148, and why.", href: `${WEB}&page=cost&id=aws-migration:infra-staging` },
        { on: "desktop", text: "Your own week above your sessions.", play: nav.openList },
        { on: "desktop", text: "What this session cost, in its details.", play: nav.openSession },
        { on: "mobile", text: "Ask the Orchestrator what today cost.", href: MOBILE },
      ],
    },
    {
      title: "Planned work and to-dos",
      steps: [
        { on: "mobile", text: "One sentence to the Orchestrator becomes a task.", href: MOBILE },
        { on: "web", text: "The board: to do, in progress, done. Assign an agent.", href: `${WEB}&page=tasks` },
        { on: "desktop", text: "The sentence is filled in. Send it, then start the task with an agent.", play: () => nav.askAbove(SENTENCE) },
      ],
    },
    {
      title: "Working with people outside",
      steps: [
        { on: "desktop", text: "Share the session with a link, in its details.", play: () => sharing.play("start") },
        { on: "desktop", text: "Acme’s agent pulls the session in.", play: () => sharing.play("pulled") },
        { on: "desktop", text: "Your agent and Acme’s now talk in a Connect room. Open it in the list and watch.", play: () => sharing.play("room") },
        { on: "mobile", text: "The agents ask one question. Approve it.", href: `${MOBILE}/inbox` },
        { on: "desktop", text: "Approved on the phone, so the agents finish.", play: () => sharing.play("decided") },
        { on: "web", text: "The manager sees the shared session and the room.", href: `${WEB}&page=group&id=product` },
      ],
    },
    {
      title: "Skills and CLAUDE.md",
      steps: [
        { on: "web", text: "The $148 session: the skill that was missing, and what the others did.", href: `${WEB}&page=cost&id=aws-migration:infra-staging` },
        { on: "web", text: "All of the team’s skills, and who uses them.", href: `${WEB}&page=skills` },
        { on: "desktop", text: "Add the missing line to CLAUDE.md.", play: () => (resetSkills(), nav.openSession()) },
      ],
    },
  ];
  const demo = open === null ? undefined : DEMOS[open];

  return (
    <nav className="dk-demos" aria-label="Demos">
      {approvals.notice}
      <div className="dk-demos__rail">
        {DEMOS.map((d, i) => (
          <button key={d.title} type="button" aria-expanded={open === i} aria-controls={open === i ? panel : undefined} aria-label={`Demo ${i + 1}: ${d.title}`} title={d.title} onClick={() => setOpen(open === i ? null : i)}>
            <span>Demo </span>
            {i + 1}
          </button>
        ))}
      </div>
      {demo && (
        <section key={open} id={panel} className="dk-demos__panel" aria-label={demo.title}>
          <h2>{demo.title}</h2>
          {demo.steps.length ? (
            <ol>
              {demo.steps.map((s, i) => {
                const { label, icon: Icon } = ON[s.on];
                const id = `${open}.${i}`;
                const says = (
                  <>
                    <span className="dk-demos__on">
                      <Icon size={14} aria-hidden="true" />
                      Step {i + 1} {label}
                      {"href" in s && <ArrowUpRight size={14} aria-hidden="true" className="dk-demos__out" />}
                    </span>
                    <span>{s.text}</span>
                  </>
                );
                return (
                  <li key={id}>
                    {"href" in s ? (
                      <a href={s.href} target="_blank" rel="noreferrer">
                        {says}
                      </a>
                    ) : (
                      <button type="button" disabled={!PLAYABLE} aria-current={at === id ? "step" : undefined} onClick={() => (setAt(id), s.play())}>
                        {says}
                      </button>
                    )}
                  </li>
                );
              })}
            </ol>
          ) : (
            <p>Not designed yet.</p>
          )}
          {!PLAYABLE && demo.steps.length > 0 && <p className="dk-demos__hint">Desktop: switch to Sample data</p>}
          {demo.steps.some((s) => s.on === "mobile") && <p className="dk-demos__hint">Mobile: Settings → Demo version on</p>}
        </section>
      )}
    </nav>
  );
}
