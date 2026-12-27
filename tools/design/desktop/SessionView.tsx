// One session: the transcript as in the browser app (SessionChat), with the desktop app's controls beside
// it – open it where it runs, take over or end an agent that was started for you, who can reach it
// (messages, agent name) and who can see it (upload). A started agent gets a composer under its chat.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { ArrowUp, Check, Copy, Globe, MoreHorizontal, Pencil, RefreshCw, SquareTerminal, Waypoints, X } from "lucide-react";
import { DropdownMenu } from "../../../src/affectui/registry/dropdown-menu/component.clean";
import type { Overview } from "../operator/model";
import { HARNESS_LABELS } from "../operator/WeekPanel";
import { SessionChat } from "../operator2/SessionChat";
import { machineName, ME, statusOf, UPLOAD_LABEL, type DesktopSession } from "./model";
import { Confirm, Switch, UploadIcon, useReturnFocus } from "./parts";
import { PanelResizer } from "../operator2/PanelResizer";
import { SidebarLeftIcon } from "../../../src/shell/shell-icons";
import { desktopDemo } from "../demo";
import { COST_AGENT, SESSION_COST } from "./demos/cost-data";
import { DEMO_AGENT } from "./demos/approvals-data";
import { PulledLine, SharedRow } from "./demos/sharing";
import { SkillCard } from "./demos/Skills";
import { SKILLS_AGENT } from "./demos/skills-data";

type Sent = { text: string; at: number };
/** Carries one session to the shared transcript, which looks it up in a task */
const EMPTY_TASK: Overview["initiatives"][number] = { id: "session", name: "", goal: null, tone: "progress", status: "", health: "on-track", update: "", progress: "", blocker: null, nextStep: "", sessions: [], people: [], tokens: null, tokenSessions: 0, lastTs: null };

export function SessionView({
  data,
  s,
  update,
  notify,
  ask,
  request,
}: {
  data: Overview;
  s: DesktopSession;
  update: (ids: string[], patch: Partial<DesktopSession>) => void;
  notify: (text: string) => void;
  /** Version "inline": the Orchestrator's ask line, above the transcript */
  ask?: ReactNode;
  /** What the agent waits on you for, at the top of the chat (the same request as in the Inbox) */
  request?: ReactNode;
}) {
  const mine = s.owner === ME;
  // The transcript is this session's own, whether or not it belongs to a task
  const own = useMemo<Overview>(() => ({ ...data, initiatives: [{ ...EMPTY_TASK, sessions: [s.item] }] }), [data, s.item]);
  const panel = useDetailsPanel();
  const [confirm, setConfirm] = useState<null | "delete" | "takeover" | "end">(null);
  const [waiting, setWaiting] = useState(false);
  const [takenOver, setTakenOver] = useState(false);
  const [name, setName] = useState(s.agentName);
  const [sent, setSent] = useState<Sent[]>([]);
  const end = useRef<HTMLDivElement>(null);
  // The Orchestrator: one button and ⌘J open its ask line at the top of the chat – the chat keeps one field, its own
  const [asking, setAsking] = useState(false);
  useReturnFocus(asking);
  const chat = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "j") (e.preventDefault(), setAsking((a) => !a));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  // The ask line folds in and out with transforms only (FLIP): the layout changes once, then what moved glides
  // from where it was. It sticks to the top of the pane. At the top of the chat it pushes the transcript down;
  // scrolled further down it slides over the text and the transcript stays exactly where you were reading
  const askWrap = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  const fold = useRef<{ anims: Animation[]; closing: boolean; before: number[] | null; over: boolean }>({ anims: [], closing: false, before: null, over: false });
  const wasAsking = useRef(false);
  const pane = () => chat.current?.closest<HTMLElement>(".ui-as-main") ?? null;
  // What sits under the ask line in the chat and moves with it (not the absolutely placed unfold button). Demo 5's
  // card sticks right under the ask line, so it moves along
  const movers = () => {
    const wrap = askWrap.current;
    if (!wrap || !chat.current) return [];
    return [...chat.current.children].filter(
      (el): el is HTMLElement =>
        el instanceof HTMLElement && !!(wrap.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) && (el.classList.contains("dk-skc") || !/absolute|fixed|sticky/.test(getComputedStyle(el).position)),
    );
  };
  const tops = (els: HTMLElement[]) => els.map((el) => el.getBoundingClientRect().top);
  /** The height the ask line takes in the chat, its overlap with the padding above left out */
  const askHeight = () => {
    const wrap = askWrap.current!;
    return wrap.offsetHeight + parseFloat(getComputedStyle(wrap).marginTop);
  };
  const playFold = (els: HTMLElement[], deltas: number[], open: boolean) => {
    const inner = askWrap.current!.firstElementChild as HTMLElement;
    const running = fold.current;
    const timing = { duration: open ? 320 : 260, easing: "cubic-bezier(0.32, 0.72, 0, 1)", fill: "both" as const };
    // The line slides in from under the title bar by its own height, so it and the transcript move as one piece
    const shut = { translate: `0 ${-askHeight()}px`, opacity: 0 };
    const whole = { translate: "0 0", opacity: 1 };
    const anims = els.flatMap((el, i) =>
      Math.abs(deltas[i]) >= 1 ? [el.animate([{ translate: `0 ${open ? deltas[i] : 0}px` }, { translate: `0 ${open ? 0 : deltas[i]}px` }], timing)] : [],
    );
    anims.push(inner.animate(open ? [shut, whole] : [whole, shut], timing));
    running.anims = anims;
    running.closing = !open;
    Promise.all(anims.map((a) => a.finished)).then(
      () => {
        // Closing ends by taking it out of the layout, in the frame the motion lets go, so nothing jumps
        if (running.closing) {
          const scroller = pane();
          const to = scroller && running.over ? scroller.scrollTop - askHeight() : null;
          flushSync(() => setShown(false));
          if (scroller && to !== null) scroller.scrollTop = to;
        }
        anims.forEach((a) => a.cancel());
        running.anims = [];
      },
      () => {},
    );
  };
  useLayoutEffect(() => {
    // Only a real change folds – not the first render, nor React running effects twice in development
    if (wasAsking.current === asking) return;
    wasAsking.current = asking;
    const running = fold.current;
    // Turned around mid-way: play the same motion back
    if (running.anims.length) {
      running.closing = !asking;
      running.anims.forEach((a) => a.reverse());
      return;
    }
    const wrap = askWrap.current;
    if (!wrap) return void setShown(asking);
    const scroller = pane();
    const els = movers();
    if (asking) {
      // Opening: note where things are, put it in the layout, then (below) glide them from there
      running.over = !!scroller && scroller.scrollTop > 40;
      running.before = tops(els);
      setShown(true);
      return;
    }
    const at = scroller?.scrollTop ?? 0;
    const height = askHeight();
    running.over = at > height + 40;
    const before = tops(els);
    wrap.hidden = true;
    if (scroller && running.over) scroller.scrollTop = at - height;
    const after = tops(els);
    wrap.hidden = false;
    // Measuring may have clamped the scroll position (at the end of the chat): put it back
    if (scroller) scroller.scrollTop = at;
    playFold(els, after.map((a, i) => a - before[i]), false);
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) running.anims.forEach((a) => a.finish());
  }, [asking]);
  useLayoutEffect(() => {
    const before = fold.current.before;
    if (!shown || !before) return;
    fold.current.before = null;
    const scroller = pane();
    if (scroller && fold.current.over) scroller.scrollTop += askHeight();
    const els = movers();
    const after = tops(els);
    playFold(els, before.map((b, i) => b - after[i]), true);
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) fold.current.anims.forEach((a) => a.finish());
  }, [shown]);
  // An answer makes the ask line taller: scrolled down, it grows over the transcript instead of pushing it away
  useLayoutEffect(() => {
    const wrap = askWrap.current;
    if (!shown || !wrap) return;
    let height = wrap.offsetHeight;
    const grown = new ResizeObserver(() => {
      const by = wrap.offsetHeight - height;
      height += by;
      const scroller = pane();
      if (by && scroller && !wrap.hidden && !fold.current.anims.length && scroller.scrollTop > 40) scroller.scrollTop += by;
    });
    grown.observe(wrap);
    return () => grown.disconnect();
  }, [shown]);
  // Without preventScroll the browser jumps the pane to the field in the middle of the motion
  useEffect(() => {
    if (asking && shown) chat.current?.querySelector<HTMLInputElement>(".dk-inask__field")?.focus({ preventScroll: true });
  }, [asking, shown]);
  useEffect(() => { setName(s.agentName); }, [s.agentName]);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [sent.length]);
  // Opened before the font was there, the text wraps anew and pushes the end down: go there once more
  useEffect(() => {
    if (!document.fonts || document.fonts.status === "loaded") return;
    let gone = false;
    void document.fonts.ready.then(() => { if (!gone) end.current?.scrollIntoView({ block: "end" }); });
    return () => { gone = true; };
  }, []);

  const headless = !!s.spawnedBy && !takenOver && s.status !== "finished";
  const live = s.status === "active" || s.status === "idle";
  const takeOver = (now: boolean) => {
    setConfirm(null);
    if (now || s.status !== "active") {
      setTakenOver(true);
      notify(`Taken over in Terminal – @${s.agentName} is yours now`);
      return;
    }
    setWaiting(true);
    window.setTimeout(() => {
      setWaiting(false);
      setTakenOver(true);
      notify(`@${s.agentName} finished its turn – taken over in Terminal`);
    }, 2500);
  };

  return (
    <div className="dk-session" data-folded={!panel.open || undefined} style={{ "--v2s-w": `${panel.width}px` } as CSSProperties}>
      {/* Details as a quiet properties panel (Linear, Plane): the one action on top, then label–value rows in
          three groups. It sits on the left like the task page's panel and folds away, so the chat stays centred – the session, who can reach it, who can see it */}
      <aside className="dk-details" aria-label="Session details">
        <div className="dk-details__inner">
        <button type="button" className="ui-as-icon-btn dk-fold" aria-label="Hide details" title="Hide details" onClick={() => panel.setOpen(false)}>
          <SidebarLeftIcon size={16} aria-hidden="true" />
        </button>
        <div className="dk-details__act">
          {waiting ? (
            <div className="dk-wait">
              <span className="dk-spin" aria-hidden="true" />
              <span>Waiting for its turn to end…</span>
              <button type="button" className="dk-link" onClick={() => takeOver(true)}>
                Interrupt now
              </button>
            </div>
          ) : headless && mine ? (
            <button type="button" className="dk-primary dk-wide" onClick={() => setConfirm("takeover")}>
              <SquareTerminal size={16} aria-hidden="true" /> Take over in Terminal
            </button>
          ) : mine ? (
            <button type="button" className="dk-primary dk-wide" onClick={() => notify(live ? `Opened ${s.runningIn ?? "Terminal"}` : "Resumed in a new Terminal window")}>
              <SquareTerminal size={16} aria-hidden="true" /> {live ? `Open in ${s.runningIn?.split(" on ")[0] ?? "Terminal"}` : "Resume in Terminal"}
            </button>
          ) : (
            <button type="button" className="dk-tool dk-wide" onClick={() => notify("Opened in Agent Relay on the web")}>
              <Globe size={14} aria-hidden="true" /> View on web
            </button>
          )}
          {ask && (
            <button
              type="button"
              className="dk-tool dk-tool--icon"
              aria-label="Ask the Orchestrator about this session"
              title="Ask the Orchestrator ⌘J"
              aria-pressed={asking}
              onClick={() => setAsking((a) => !a)}
            >
              <Waypoints size={16} />
            </button>
          )}
          <DropdownMenu
            align="end"
            aria-label="More actions"
            items={[
              ...(mine ? [{ label: "View on web", icon: <Globe size={14} />, onSelect: () => notify("Opened in Agent Relay on the web") }] : []),
              { label: "Refresh transcript", icon: <RefreshCw size={14} />, onSelect: () => notify("Transcript refreshed") },
              ...(s.messages ? [{ label: `Copy @${s.agentName}`, icon: <Copy size={14} />, onSelect: () => notify(`Copied @${s.agentName}`) }] : []),
              ...(headless && mine ? [{ label: "", divider: true }, { label: "End agent…", danger: true, onSelect: () => setConfirm("end") }] : []),
            ]}
            trigger={({ toggle, triggerProps }) => (
              <button type="button" className="dk-tool dk-tool--icon" aria-label="More actions" {...triggerProps} onClick={toggle}>
                <MoreHorizontal size={16} />
              </button>
            )}
          />
        </div>

        <section className="dk-props" aria-label="Session">
          <h3>Session</h3>
          <dl>
            <dt>Status</dt>
            <dd>
              <span className="dk-status" data-status={s.status}>
                {statusOf(s)}
              </span>
            </dd>
            {s.spawnedBy && (
              <>
                <dt>Started by</dt>
                <dd title={s.spawnedBy}>{s.spawnedBy}</dd>
              </>
            )}
            {/* Where it runs is the button above; the model only on hover */}
            <dt>Agent</dt>
            <dd title={s.model}>{HARNESS_LABELS[s.harness] ?? s.harness}</dd>
            {/* Demo 2, beat 6: what this session cost – one quiet line, the model named here */}
            {desktopDemo() && s.agentName === COST_AGENT && (
              <>
                <dt>Cost</dt>
                <dd className="o2-num dk-props__num">{SESSION_COST.cost}</dd>
                <dt>Tokens</dt>
                <dd className="o2-num dk-props__num">{SESSION_COST.tokens}</dd>
                <dt>Model</dt>
                <dd title={SESSION_COST.model}>{SESSION_COST.model}</dd>
              </>
            )}
            <dt>{mine ? "Machine" : "Person"}</dt>
            <dd title={mine ? machineName(String(s.machine)) : s.owner}>{mine ? machineName(String(s.machine)) : s.owner}</dd>
            {/* The folder names the project already; without one (a teammate's session) the project stands in */}
            {!(mine && s.directory) && (
              <>
                <dt>Project</dt>
                <dd title={s.project}>{s.project}</dd>
              </>
            )}
            {mine && s.directory && (
              <>
                <dt>Folder</dt>
                <dd className="dk-path" title={s.directory}>
                  <span>{s.directory.slice(0, -18)}</span>
                  <span>{s.directory.slice(-18)}</span>
                </dd>
              </>
            )}
          </dl>
        </section>

        {/* Who can reach it and who can see it: one row each, the agent's name standing in for "On" */}
        {mine && (
          <section className="dk-props" aria-label="Sharing">
            <h3>Sharing</h3>
            <dl>
              <dt>Messages</dt>
              <dd className="dk-props__ctl">
                {s.messages ? (
                  <form
                    className="dk-props__name"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (name) update([s.id], { agentName: name });
                      (document.activeElement as HTMLElement | null)?.blur();
                    }}
                  >
                    <span aria-hidden="true">@</span>
                    <input
                      aria-label="Agent name – agents and your team message it under this name"
                      title={`Agents and your team message it as @${name}`}
                      value={name}
                      onChange={(e) => setName(e.target.value.replace(/[^a-z0-9-]/gi, "").toLowerCase())}
                      onBlur={() => (name ? name !== s.agentName && update([s.id], { agentName: name }) : setName(s.agentName))}
                      onKeyDown={(e) => e.key === "Escape" && (setName(s.agentName), e.currentTarget.blur())}
                    />
                    <Pencil size={12} aria-hidden="true" />
                  </form>
                ) : (
                  <span className="dk-faint">{live ? "Off" : "Session ended"}</span>
                )}
                <Switch label="Receive messages" checked={s.messages} disabled={!live && !s.messages} onChange={(on) => update([s.id], { messages: on })} />
              </dd>
              <dt>Upload</dt>
              <dd className="dk-props__ctl">
                <span className="dk-upload" data-upload={s.upload} title={s.upload === "local" ? "Only on this machine" : "Your team can read it in Cloud"}>
                  <UploadIcon upload={s.upload} /> {UPLOAD_LABEL[s.upload]}
                </span>
                <Switch label="Upload session" checked={s.upload !== "local"} onChange={(on) => (on ? update([s.id], { upload: "uploading" }) : setConfirm("delete"))} />
              </dd>
              {/* Demo 4, beat 1: share this one session with a link */}
              {desktopDemo() && s.agentName === DEMO_AGENT && <SharedRow notify={notify} />}
            </dl>
            {s.upload === "waiting" && (
              <p className="dk-props__hint">
                <button type="button" className="dk-link" onClick={() => update([s.id], { upload: "local" })}>
                  Don't upload
                </button>
              </p>
            )}
          </section>
        )}
        </div>
      </aside>
      {panel.open && <PanelResizer value={panel.width} min={DETAILS.min} max={DETAILS.max} initial={DETAILS.default} onChange={panel.setWidth} label="Resize session details" />}

      <div className="dk-session__chat" ref={chat}>
        {/* Stays mounted (it keeps its answer) and folds in and out – see the fold above. Closed, it's out of
            the tab order */}
        {ask && (
          <div className="dk-session__askwrap" ref={askWrap} hidden={!shown} inert={!asking}>
            <div
              className="dk-session__ask"
              onKeyDown={(e) => e.key === "Escape" && !(e.target as HTMLInputElement).value && setAsking(false)}
            >
              {ask}
            </div>
          </div>
        )}
        <button
          type="button"
          className="ui-as-icon-btn dk-unfold"
          aria-label="Show details"
          title="Show details"
          tabIndex={panel.open ? -1 : 0}
          aria-hidden={panel.open}
          onClick={() => panel.setOpen(true)}
        >
          <SidebarLeftIcon size={16} aria-hidden="true" />
        </button>
        {/* Demo 5, beat 4: a recommendation, right under the header */}
        {desktopDemo() && s.agentName === SKILLS_AGENT && <SkillCard />}
        <SessionChat data={own} id={s.item.id} />
        {/* Demo 4, beat 2: Acme's agent pulled it in – one quiet line, no notification */}
        {desktopDemo() && s.agentName === DEMO_AGENT && <PulledLine />}
        {sent.length > 0 && (
          <ol className="v2c-thread dk-sent">
            {sent.map((m, i) => (
              <li key={i} className="v2c-msg v2c-msg--user">
                <div className="v2c-bubble">{m.text}</div>
                <span className="dk-sent__note">Delivered to @{s.agentName}</span>
              </li>
            ))}
          </ol>
        )}
        {/* What the agent waits for comes last, right above the message field: that's where the chat stands */}
        {request}
        <div ref={end} className="dk-session__end" />
        {(headless || !mine) && s.messages && (
          <Composer
            placeholder={`Message @${s.agentName}`}
            onSend={(text) => {
              setSent((x) => [...x, { text, at: Date.now() }]);
            }}
          />
        )}
      </div>


      {confirm === "delete" && (
        <Confirm
          title="Delete the Cloud copy?"
          body="Turning uploads off deletes this session from Cloud. It stays on this machine."
          action="Delete from Cloud"
          danger
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            update([s.id], { upload: "local" });
            setConfirm(null);
          }}
        />
      )}
      {confirm === "takeover" && (
        <Confirm
          title={`Take over @${s.agentName}?`}
          body={
            s.status === "active"
              ? "It's in the middle of a turn. Let it finish, or stop it now and continue in Terminal."
              : "It continues in Terminal, and you work with it directly from there."
          }
          action={s.status === "active" ? "After this turn" : "Take over"}
          extra={s.status === "active" ? { label: "Interrupt now", onSelect: () => takeOver(true) } : undefined}
          onCancel={() => setConfirm(null)}
          onConfirm={() => takeOver(false)}
        />
      )}
      {confirm === "end" && (
        <Confirm
          title={`End @${s.agentName}?`}
          body="The agent stops and leaves the relay. Its transcript stays."
          action="End agent"
          danger
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            update([s.id], { status: "finished", messages: false });
            setConfirm(null);
            notify(`@${s.agentName} ended`);
          }}
        />
      )}
    </div>
  );
}

/** The session's title in the header – click to rename; left empty, it takes the generated one (shown as the placeholder) */
export function TitleEditor({ s, update }: { s: DesktopSession; update: (ids: string[], patch: Partial<DesktopSession>) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(s.title);
  if (!editing || s.owner !== ME)
    return (
      <button type="button" className="dk-title" onClick={() => s.owner === ME && (setDraft(s.title), setEditing(true))} title={s.title} aria-label={s.owner === ME ? `Rename “${s.title}”` : undefined}>
        <h1 className="o2-title v2-crumbs__here" dir="auto">
          {s.title}
        </h1>
        {s.owner === ME && <Pencil size={12} aria-hidden="true" className="dk-title__pen" />}
      </button>
    );
  const done = () => {
    update([s.id], { title: draft.trim() || s.item.title });
    setEditing(false);
  };
  return (
    <form
      className="dk-title-edit"
      onSubmit={(e) => {
        e.preventDefault();
        done();
      }}
    >
      <input autoFocus dir="auto" value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setEditing(false)} placeholder={s.item.title} aria-label="Session title" />
      <button type="submit" className="dk-iconbtn" aria-label="Done">
        <Check size={14} />
      </button>
      <button type="button" className="dk-iconbtn" aria-label="Cancel" onClick={() => setEditing(false)}>
        <X size={14} />
      </button>
    </form>
  );
}

export function Composer({ placeholder, onSend }: { placeholder: string; onSend: (text: string) => void }) {
  const [text, setText] = useState("");
  const submit = () => {
    if (!text.trim()) return;
    onSend(text.trim());
    setText("");
  };
  return (
    <form
      className="dk-composer"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <textarea
        rows={1}
        value={text}
        placeholder={placeholder}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            submit();
          }
        }}
      />
      <button type="submit" className="dk-send" aria-label="Send" disabled={!text.trim()}>
        <ArrowUp size={16} />
      </button>
    </form>
  );
}

// The details panel: open or folded away, and how wide – remembered in this browser, like the task page's panel
const DETAILS = { default: 320, min: 260, max: 480 } as const;
const OPEN_KEY = "agent-relay.desktop.details-open";
const WIDTH_KEY = "agent-relay.desktop.details-width";
const load = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const store = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    // Storage blocked – holds for this visit
  }
};
// On a phone the details cover the chat, so they start closed there and that choice isn't remembered
const PHONE = "(max-width: 700px)";
const isPhone = () => typeof matchMedia === "function" && matchMedia(PHONE).matches;

function useDetailsPanel() {
  const [open, setOpenState] = useState(() => !isPhone() && load(OPEN_KEY) !== "0");
  useEffect(() => {
    const mq = matchMedia(PHONE);
    const onChange = () => setOpenState(mq.matches ? false : load(OPEN_KEY) !== "0");
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  const [width, setWidthState] = useState(() => {
    const n = Number(load(WIDTH_KEY));
    return n >= DETAILS.min && n <= DETAILS.max ? n : DETAILS.default;
  });
  return {
    open,
    width,
    setOpen: (next: boolean) => {
      setOpenState(next);
      // On a phone the details are a full sheet over the page: show it from its top, not mid-transcript
      if (next && isPhone()) document.querySelector(".flat-shell__content")?.scrollTo({ top: 0 });
      if (!isPhone()) store(OPEN_KEY, next ? "1" : "0");
    },
    setWidth: (next: number) => {
      setWidthState(next);
      store(WIDTH_KEY, String(next));
    },
  };
}
