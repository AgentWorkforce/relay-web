// The demo week's five demos, on the right edge of the window (Florian, 27.12.): the desktop prototype's rail
// (desktop/demos/DemoRail.tsx), on the other side because the web app's own menu sits on the left. A click slides
// out a demo's steps, in the order they're told; each says on which device it happens. A web step opens its page
// right here; a mobile or desktop step opens that prototype in a new tab.
// Same demos, steps and look as the desktop's rail – change both. Prototype chrome, not part of the design under test.
import { useEffect, useId, useRef, useState } from "react";
import { ArrowUpRight, Globe, Monitor, Smartphone } from "lucide-react";
import type { Go } from "../App";
import { HideSwitches } from "../../HideSwitches";
import "./demo-rail.css";

const MOBILE = "https://agentrelay-mobile.vercel.app";
const DESKTOP = "https://agentrelay-desktop-prototype.vercel.app/desktop/?demo=1";

const ON = { mobile: { label: "Mobile", icon: Smartphone }, desktop: { label: "Desktop", icon: Monitor }, web: { label: "Web", icon: Globe } } as const;
type Step = { on: keyof typeof ON; text: string } & ({ href: string } | { to: Parameters<Go>[0] });

const DEMOS: { title: string; steps: Step[] }[] = [
  {
    title: "Approvals from anywhere",
    steps: [
      { on: "mobile", text: "Three requests arrive. Decide them in the Inbox.", href: `${MOBILE}/inbox` },
      { on: "desktop", text: "The same requests wait at your desk.", href: `${DESKTOP}&page=inbox` },
      { on: "desktop", text: "Decided on the phone, so they’re done here too.", href: `${DESKTOP}&page=inbox` },
      { on: "desktop", text: "Later, a new request comes in. Approve it.", href: `${DESKTOP}&page=inbox` },
    ],
  },
  {
    title: "What the agents cost",
    steps: [
      { on: "web", text: "The team’s week, and where the money went.", to: { page: "cost" } },
      { on: "web", text: "The one session that cost $148, and why.", to: { page: "cost", id: "aws-migration:infra-staging" } },
      { on: "desktop", text: "Your own week above your sessions.", href: DESKTOP },
      { on: "desktop", text: "What this session cost, in its details.", href: DESKTOP },
      { on: "mobile", text: "Ask the Orchestrator what today cost.", href: MOBILE },
    ],
  },
  {
    title: "Planned work and to-dos",
    steps: [
      { on: "mobile", text: "One sentence to the Orchestrator becomes a task.", href: MOBILE },
      { on: "web", text: "Or start here: the same sentence is the first suggestion.", to: { page: "ask" } },
      { on: "web", text: "The board: to do, in progress, done. Assign an agent.", to: { page: "tasks" } },
      { on: "desktop", text: "The sentence is filled in. Send it, then start the task with an agent.", href: DESKTOP },
    ],
  },
  {
    title: "Working with people outside",
    steps: [
      { on: "desktop", text: "Share the session with a link, in its details.", href: DESKTOP },
      { on: "desktop", text: "Acme’s agent pulls the session in.", href: DESKTOP },
      { on: "desktop", text: "A Connect room is in the list. Open it and watch.", href: DESKTOP },
      { on: "mobile", text: "The agents ask one question. Approve it.", href: `${MOBILE}/inbox` },
      { on: "desktop", text: "Approved on the phone, so the agents finish.", href: DESKTOP },
      { on: "web", text: "The manager sees the shared session and the room.", to: { page: "group", id: "product" } },
    ],
  },
  {
    title: "Skills and CLAUDE.md",
    steps: [
      { on: "web", text: "The $148 session: the skill that was missing, and what the others did.", to: { page: "cost", id: "aws-migration:infra-staging" } },
      { on: "web", text: "All of the team’s skills, and who uses them.", to: { page: "skills" } },
      { on: "desktop", text: "Add the missing line to CLAUDE.md.", href: `${DESKTOP}&page=session&id=design-session-25` },
    ],
  },
];

export function DemoRail({ go }: { go: Go }) {
  const [open, setOpen] = useState<number | null>(null);
  // The web step last opened, "1.0"
  const [at, setAt] = useState("");
  const panel = useId();
  const rail = useRef<HTMLElement>(null);
  const demo = open === null ? undefined : DEMOS[open];

  // The steps lie over the page here (on the desktop, over the wallpaper and the sidebar): Escape, a click beside
  // them or a web step puts them away, so the page you came for is in view
  const close = (focus?: boolean) => {
    if (focus) rail.current?.querySelector<HTMLElement>('[aria-expanded="true"]')?.focus();
    setOpen(null);
  };
  useEffect(() => {
    if (open === null) return;
    const key = (e: KeyboardEvent) => e.key === "Escape" && !e.defaultPrevented && close(true);
    const down = (e: PointerEvent) => !rail.current?.contains(e.target as Node) && close();
    window.addEventListener("keydown", key);
    window.addEventListener("pointerdown", down);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("pointerdown", down);
    };
  }, [open]);

  return (
    <nav ref={rail} className="demo-rail" aria-label="Demos">
      <div className="demo-rail__tabs">
        {DEMOS.map((d, i) => (
          <button key={d.title} type="button" data-slot="demo-rail" aria-expanded={open === i} aria-controls={open === i ? panel : undefined} aria-label={`Demo ${i + 1}: ${d.title}`} title={d.title} onClick={() => setOpen(open === i ? null : i)}>
            <span>Demo </span>
            {i + 1}
          </button>
        ))}
        <HideSwitches />
      </div>
      {demo && (
        <section key={open} id={panel} className="demo-rail__panel" aria-label={demo.title}>
          <h2>{demo.title}</h2>
          {demo.steps.length ? (
            <ol>
              {demo.steps.map((s, i) => {
                const { label, icon: Icon } = ON[s.on];
                const id = `${open}.${i}`;
                const says = (
                  <>
                    <span className="demo-rail__on">
                      <Icon size={14} aria-hidden="true" />
                      Step {i + 1} {label}
                      {"href" in s && <ArrowUpRight size={14} aria-hidden="true" className="demo-rail__out" />}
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
                      <button type="button" data-slot="demo-rail" aria-current={at === id ? "step" : undefined} onClick={() => (setAt(id), go(s.to), close(true))}>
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
          {demo.steps.some((s) => s.on === "mobile") && <p className="demo-rail__hint">Mobile: Settings → Demo version on</p>}
        </section>
      )}
    </nav>
  );
}
