// Demo 4 on the desktop, beats 1–3 (design-notes/demos/demo-4-sharing.md): Ana shares infra-staging with a
// link, Acme's agent pulls it in, and the two agents talk in a Connect room she only watches. The one
// question (message 5) waits in the Inbox; it is decided on the phone (beat 4) and the room finishes.
// State lives outside React so the session, the list, the room and the dev bar all see the same thing.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ArrowLeftRight, Check, Clock3, Eye, Globe, Link2, X } from "lucide-react";
import { faceOf } from "../../operator2/brands";
import { DemoGroup } from "./DemoGroup";
import { HarnessLogo } from "../../operator/WeekPanel";
import { receive, restartDemo, useInbox } from "../inbox";
import { DECIDED_ON_PHONE, DEMO_REQUESTS } from "./approvals-data";
import { ASK, DECIDED, LABEL, MESSAGES, names, PULLED, ROOM, SEND, SHARE, SIDES, TEAMMATES } from "./sharing-data";

// ---------- State ----------
type State = {
  /** The link was copied: the session carries Shared and an expiry */
  shared: boolean;
  /** Teammates it was sent to, in order; once sent it stays sent */
  sent: string[];
  pulled: boolean;
  /** The room is in the list */
  room: boolean;
  /** How many of the room's messages (without the question) have arrived */
  shown: number;
  asked: boolean;
  decided: boolean;
  done: boolean;
};
const START: State = { shared: false, sent: [], pulled: false, room: false, shown: 0, asked: false, decided: false, done: false };
let state = START;
const listeners = new Set<() => void>();
const set = (next: Partial<State>) => {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
};
let timers: ReturnType<typeof setTimeout>[] = [];
const later = (ms: number, f: () => void) => timers.push(setTimeout(f, ms));
const subscribe = (l: () => void) => (listeners.add(l), () => listeners.delete(l));
export const useSharing = () => useSyncExternalStore(subscribe, () => state);

/** How fast the agents write: one message every so often, the way a live room reads */
const BEAT_MS = 1600;

export const sharing = {
  reset() {
    timers.forEach(clearTimeout);
    timers = [];
    set(START);
    // Demo 1 is over by now: its requests decided, nothing waiting that pulls focus from Demo 4's question
    restartDemo(DEMO_REQUESTS);
    receive(DECIDED_ON_PHONE);
  },
  share: () => set({ shared: true }),
  send: (people: string[]) => set({ sent: [...state.sent, ...people.filter((p) => !state.sent.includes(p))] }),
  pullIn: () => set({ pulled: true }),
  showRoom: () => set({ room: true }),
  /** Ana opens the room: messages 1–4 come in live, then the question goes to her Inbox */
  open() {
    if (state.shown > 0 || !state.room) return;
    MESSAGES.slice(0, 4).forEach((_, i) => later(500 + i * BEAT_MS, () => set({ shown: i + 1 })));
    later(500 + 4 * BEAT_MS, () => {
      receive({}, [ASK]);
      set({ asked: true });
    });
  },
  /** Beat 4: decided on the phone */
  decideOnPhone() {
    receive({ [ASK.id]: DECIDED });
  },
  /** Once the question is decided (anywhere), messages 6–7 follow and the room is done */
  afterDecision() {
    if (state.decided) return;
    set({ decided: true });
    later(1200, () => set({ shown: 5 }));
    later(1200 + BEAT_MS, () => set({ shown: 6 }));
    later(1200 + BEAT_MS + 700, () => set({ done: true }));
  },
};

// ---------- Labels: Shared and Connect, one icon each, neutral ----------
export function ShareLabel({ kind }: { kind: "shared" | "connect" }) {
  return (
    <span className="dk-xlabel">
      {kind === "shared" ? <Link2 size={12} aria-hidden="true" /> : <ArrowLeftRight size={12} aria-hidden="true" />}
      {LABEL[kind]}
    </span>
  );
}

// ---------- Beat 1: Share, a small sheet under its button ----------
// Two parts, as Figma, Mixpanel and folk combine them: people on top (a field with chips and Send beside
// it, suggestions under it), the link below a hairline. Sending is like a message: no per-person toggles.
const SHEET_W = 320;
/** Roughly the sheet's height, to decide whether it opens above or below its button */
const SHEET_H = 380;

export function ShareButton({ notify }: { notify: (text: string) => void }) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  // On top of everything (the details panel clips), next to its button, kept inside the window
  const [at, setAt] = useState<{ left: number; top?: number; bottom?: number } | null>(null);
  useLayoutEffect(() => {
    if (!open || !btn.current) return setAt(null);
    const b = btn.current.getBoundingClientRect();
    // Opens upwards when the room below runs out (the dev bar sits at the bottom)
    const below = b.bottom + 6 + SHEET_H < window.innerHeight - 110;
    const left = Math.max(12, Math.min(b.right - SHEET_W, window.innerWidth - SHEET_W - 12));
    setAt(below ? { left, top: b.bottom + 6 } : { left, bottom: window.innerHeight - b.top + 6 });
  }, [open]);
  useEffect(() => {
    if (!open) return;
    // The sheet renders once its place is known: the people field takes the focus then
    sheet.current?.querySelector<HTMLInputElement>(".dk-sendto__input")?.focus();
    const away = (e: MouseEvent) => {
      if (!sheet.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open, !!at]);
  const close = (back = true) => {
    setOpen(false);
    if (back) btn.current?.focus();
  };
  return (
    <>
      <button
        ref={btn}
        type="button"
        className="dk-tool dk-tool--icon dk-share__btn"
        aria-label="Share"
        title="Share"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <Link2 size={16} aria-hidden="true" />
      </button>
      {open &&
        at &&
        createPortal(
          <div
            ref={sheet}
            className="dk-share__sheet"
            style={at}
            role="dialog"
            aria-label="Share this session"
            onKeyDown={(e) => {
              if (e.key === "Escape" && !e.defaultPrevented) (e.stopPropagation(), close());
            }}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null) && e.relatedTarget !== btn.current) close(false);
            }}
          >
            <SendToTeammates />
            <section className="dk-share__part" aria-label={SEND.link}>
              <h4 className="dk-share__label">{SEND.link}</h4>
              <input className="dk-share__link" aria-label="Link" readOnly value={SHARE.link} onFocus={(e) => e.currentTarget.select()} />
              <ul className="dk-share__rows">
                <li>
                  <Globe size={14} aria-hidden="true" />
                  {SHARE.who}
                </li>
                <li>
                  <Eye size={14} aria-hidden="true" />
                  {SHARE.access}
                </li>
                <li>
                  <Clock3 size={14} aria-hidden="true" />
                  {SHARE.expiry}
                </li>
              </ul>
              <footer className="dk-share__foot">
                <button
                  type="button"
                  className="dk-tool"
                  onClick={() => {
                    sharing.share();
                    close();
                    notify(SHARE.copied);
                  }}
                >
                  <Link2 size={14} aria-hidden="true" /> {SHARE.copy}
                </button>
              </footer>
            </section>
          </div>,
          // Inside the page, which holds the colour tokens; fixed, so its scroll and the panel don't clip it
          btn.current?.closest(".o2") ?? document.body,
        )}
    </>
  );
}

/** Pick teammates (search, suggestions, chips), then Send. Afterwards: "Sent to Leo Brandt" */
function SendToTeammates() {
  const { sent } = useSharing();
  const [chosen, setChosen] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [listOpen, setListOpen] = useState(false);
  const [active, setActive] = useState(0);
  // Moved through the suggestions with the arrows: Enter picks the highlighted one instead of sending
  const [moved, setMoved] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const q = query.trim().toLowerCase();
  const options = TEAMMATES.filter((p) => !chosen.includes(p) && !sent.includes(p) && (!q || p.toLowerCase().includes(q))).slice(0, 5);
  const showList = listOpen && options.length > 0;
  const at = Math.min(active, options.length - 1);
  const pick = (p: string) => {
    setChosen((c) => [...c, p]);
    setQuery("");
    setActive(0);
    setMoved(false);
    input.current?.focus();
  };
  const send = () => {
    if (!chosen.length) return;
    sharing.send(chosen);
    setChosen([]);
    setListOpen(false);
    input.current?.focus();
  };
  return (
    <section className="dk-share__part" aria-label={SEND.section}>
      <h4 className="dk-share__label">{SEND.section}</h4>
      <div className="dk-sendto">
        {/* Click anywhere in the field to type; chips sit in front of the text */}
        <div className="dk-sendto__field" onMouseDown={(e) => e.target === e.currentTarget && (e.preventDefault(), input.current?.focus())}>
          {chosen.map((p) => (
            <span key={p} className="dk-sendto__chip" title={p}>
              <img src={faceOf(p)} alt="" />
              <span className="dk-line">{p}</span>
              <button type="button" tabIndex={-1} aria-label={`Remove ${p}`} onClick={() => (setChosen((c) => c.filter((x) => x !== p)), input.current?.focus())}>
                <X size={12} aria-hidden="true" />
              </button>
            </span>
          ))}
          <input
            ref={input}
            className="dk-sendto__input"
            role="combobox"
            aria-label="Add people"
            aria-expanded={showList}
            aria-controls="dk-send-list"
            aria-activedescendant={showList ? `dk-send-opt-${at}` : undefined}
            placeholder={chosen.length ? "" : SEND.search}
            value={query}
            onChange={(e) => (setQuery(e.target.value), setActive(0), setMoved(false), setListOpen(true))}
            /* Opening the sheet focuses this field: the list waits for typing or ↓, so Link stays in view */
            onBlur={() => setListOpen(false)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                if (!showList) return setListOpen(true);
                setMoved(true);
                setActive((a) => (Math.min(a, options.length - 1) + (e.key === "ArrowDown" ? 1 : options.length - 1)) % options.length);
              } else if (e.key === "Enter") {
                e.preventDefault();
                // Typing picks a suggestion; with nothing typed, Enter sends to the chosen people
                if (showList && (q || moved)) pick(options[at]!);
                else if (chosen.length) send();
                else if (showList) pick(options[at]!);
              } else if (e.key === "Backspace" && !query && chosen.length) {
                setChosen((c) => c.slice(0, -1));
              } else if (e.key === "Escape" && showList) {
                // First Escape closes the suggestions, the next one the sheet
                e.preventDefault();
                setListOpen(false);
              }
            }}
          />
        </div>
        <button type="button" className="dk-primary dk-sendto__btn" disabled={!chosen.length} onClick={send}>
          {SEND.button}
        </button>
        {showList && (
          <ul className="dk-sendto__list" id="dk-send-list" role="listbox" aria-label="Teammates">
            {options.map((p, i) => (
              <li
                key={p}
                id={`dk-send-opt-${i}`}
                role="option"
                aria-selected={i === at}
                onMouseDown={(e) => (e.preventDefault(), pick(p))}
                onMouseEnter={() => setActive(i)}
                title={p}
              >
                <img src={faceOf(p)} alt="" />
                <span className="dk-line">{p}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {sent.length > 0 && (
        <p className="dk-sendto__sent" role="status" title={`${SEND.sent} ${names(sent)}`}>
          <Check size={14} aria-hidden="true" />
          <span>
            {SEND.sent} {names(sent)}
          </span>
        </p>
      )}
    </section>
  );
}

/** In the session details, under Sharing: one row, built the same before and after – the value on the left
 *  ("Off", then "Expires Thu 24 Dec"), Share on the right where the switches sit above. No Shared label here:
 *  the session carries it in its header and its row (Florian, 20.12.) */
export function SharedRow({ notify }: { notify: (text: string) => void }) {
  const s = useSharing();
  return (
    <>
      <dt>Link</dt>
      <dd className="dk-props__ctl dk-share__row" title={s.shared ? `${SHARE.link}, ${SHARE.expires}` : undefined}>
        <span className="dk-share__value">
          <span className="dk-faint dk-line">{s.shared ? SHARE.expires : "Off"}</span>
        </span>
        <ShareButton notify={notify} />
      </dd>
    </>
  );
}

// ---------- Beat 2: one quiet line in the session, no notification ----------
export function PulledLine() {
  const s = useSharing();
  // At the end of the transcript, above the chat's own message field (the chat is the browser app's)
  const anchor = useRef<HTMLSpanElement>(null);
  const [into, setInto] = useState<Element | null>(null);
  useEffect(() => {
    setInto(anchor.current?.closest(".dk-session__chat")?.querySelector(".v2c") ?? null);
  }, [s.pulled]);
  if (!s.pulled) return null;
  return (
    <span ref={anchor} hidden>
      {into &&
        createPortal(
          <p className="dk-event" role="status">
            <Link2 size={14} aria-hidden="true" />
            {PULLED}
          </p>,
          into,
        )}
    </span>
  );
}

// ---------- Beat 3: the Connect room ----------
/** The room row's second line, as the spec writes it: "infra-staging with acme-integrations, Acme" */
const ROW_LINE = `${SIDES[0].agent} with ${SIDES[1].agent}, ${SIDES[1].company}`;

/** Its row at the top of the Sessions list, cell for cell like a session's */
export function RoomRow({ cols, open }: { cols: number; open: () => void }) {
  const s = useSharing();
  if (!s.room) return null;
  return (
    <div
      role="row"
      tabIndex={-1}
      className="v2-table__row dk-row dk-roomrow"
      onClick={open}
      // Enter opens it; the list's own arrow keys reach it, as one of its rows (.dk-row)
      onKeyDown={(e) => e.target === e.currentTarget && e.key === "Enter" && open()}
    >
      <span role="cell" />
      <span className="v2-task" role="cell">
        <span className="dk-who dk-who--pair" aria-hidden="true">
          <HarnessLogo source="claude" />
        </span>
        <span className="v2-task__text">
          <span className="v2-task__name dk-line" title={ROOM.title}>
            <span className="dk-line">{ROOM.title}</span>
            <ShareLabel kind="connect" />
          </span>
          <span className="v2-task__line dk-line" title={ROW_LINE}>
            {ROW_LINE}
          </span>
        </span>
      </span>
      {Array.from({ length: cols }, (_, i) => (
        <span key={i} role="cell" className="dk-opt" />
      ))}
      <span role="cell">
        <span className="dk-status" data-status={s.done ? "finished" : "active"}>
          {s.done ? ROOM.done : "Active"}
        </span>
      </span>
      <span role="cell" className="v2-num o2-muted">
        Just now
      </span>
      <span role="cell" />
      <span role="cell" />
    </div>
  );
}

/** In the title bar: the room's name, its label and when it ends */
/** Demo 4: the shared session's title in the header carries Shared (like its row in the list) */
export function SharedCrumb({ children }: { children: ReactNode }) {
  const s = useSharing();
  if (!s.shared && !s.sent.length) return <>{children}</>;
  return (
    <span className="dk-roomcrumb">
      {children}
      <ShareLabel kind="shared" />
    </span>
  );
}

export function RoomCrumb() {
  return (
    <span className="dk-roomcrumb">
      <span className="dk-line" title={ROOM.title}>
        {ROOM.title}
      </span>
      <ShareLabel kind="connect" />
      <span className="dk-faint">{ROOM.expires}</span>
    </span>
  );
}

/** The room: the agents' chat (the session's own message parts), who is in it; Ana only watches */
export function ConnectRoom({ openInbox }: { openInbox: (id: string) => void }) {
  const s = useSharing();
  const inbox = useInbox();
  useEffect(() => {
    sharing.open();
  }, []);
  const end = useRef<HTMLDivElement>(null);
  // A block body: scrollIntoView returns a promise in newer browsers, which an effect must not return
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [s.shown, s.asked, s.done]);
  const before = MESSAGES.slice(0, Math.min(s.shown, 4));
  const after = s.shown > 4 ? MESSAGES.slice(4, s.shown) : [];
  const decided = inbox.decisions[ASK.id] ?? inbox.sending[ASK.id];
  // Who writes next, while the room is live
  const next = !s.done && (s.shown < 4 ? MESSAGES[s.shown] : s.decided && s.shown < 6 ? MESSAGES[s.shown] : undefined);
  const msg = (m: (typeof MESSAGES)[number], i: number, list: typeof MESSAGES) => {
    const side = SIDES[m.from];
    const first = list[i - 1]?.from !== m.from;
    return (
      <li key={`${m.from}-${m.text}`} className="v2c-msg v2c-msg--agent">
        {first && <Who side={side} />}
        <div className="v2c-text">
          <p>{m.text}</p>
        </div>
      </li>
    );
  };
  return (
    <div className="dk-session dk-room" style={{ "--v2s-w": "300px" } as React.CSSProperties}>
      <aside className="dk-details" aria-label="Room details">
        <div className="dk-details__inner">
          <section className="dk-props" aria-label="Room">
            <h3>Room</h3>
            <dl>
              <dt>Status</dt>
              <dd>
                <span className="dk-status" data-status={s.done ? "finished" : "active"}>
                  {s.done ? ROOM.done : "Active"}
                </span>
              </dd>
              <dt>Started by</dt>
              <dd title={SIDES[0].agent}>{SIDES[0].agent}</dd>
            </dl>
          </section>
          <section className="dk-props" aria-label="In the room">
            <h3>In the room</h3>
            <ul className="dk-room__sides">
              {SIDES.map((x) => (
                <li key={x.agent}>
                  <span className="dk-room__agent" title={x.agent}>
                    <HarnessLogo source={x.harness} />
                    <span className="dk-line">{x.agent}</span>
                  </span>
                  {/* People outside always show their company: this line wraps, never cut */}
                  <span className="dk-faint">
                    {x.person}, {x.company}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </aside>
      <div className="dk-session__chat">
        <article className="v2c" aria-label={ROOM.title}>
          <ol className="v2c-thread" aria-live="polite">
            {before.map((m, i) => msg(m, i, before))}
            {/* Message 5: the one question, to Ana – decided in the Inbox (or on her phone) */}
            {s.asked && (
              <li className="v2c-msg v2c-msg--agent">
                <Who side={SIDES[0]} to={SIDES[0].person} />
                <div className="dk-room__ask">
                  <p>{ASK.title}</p>
                  {decided ? (
                    <span className="dk-room__decided">
                      <Check size={14} aria-hidden="true" /> Decided by {ASK.decidedBy}
                    </span>
                  ) : (
                    <button type="button" className="dk-link" onClick={() => openInbox(ASK.id)}>
                      Open in Inbox
                    </button>
                  )}
                </div>
              </li>
            )}
            {after.map((m, i) => msg(m, i, after))}
            {next && <li className="v2c-working">{SIDES[next.from].agent} is working…</li>}
            {s.done && (
              <li className="dk-room__done" role="status">
                {ROOM.done}
              </li>
            )}
          </ol>
        </article>
        <div ref={end} />
      </div>
    </div>
  );
}

function Who({ side, to }: { side: (typeof SIDES)[number]; to?: string }) {
  return (
    <span className="v2c-msg__who dk-room__who">
      <HarnessLogo source={side.harness} />
      <span className="dk-room__name">{side.agent}</span>
      <span className="dk-faint">{to ? `asks ${to}` : `${side.person}, ${side.company}`}</span>
    </span>
  );
}

// ---------- The dev bar: Demo 4's beats ----------
export function SharingDemo({ openSession, openList }: { openSession: () => void; openList: () => void }) {
  const s = useSharing();
  const inbox = useInbox();
  // The question decided anywhere (the phone in the script, or the Inbox here): the room carries on
  useEffect(() => {
    if (s.asked && inbox.decisions[ASK.id]) sharing.afterDecision();
  }, [s.asked, inbox.decisions]);
  return (
    <DemoGroup name="Demo 4" title="Working with people outside">
      <button
        type="button"
        onClick={() => {
          sharing.reset();
          openSession();
        }}
        title="Ana in infra-staging; she shares it from the details"
      >
        Start
      </button>
      <button type="button" aria-pressed={s.pulled} disabled={!s.shared || s.pulled} onClick={sharing.pullIn} title="Beat 2: Acme's agent pulls the session in">
        2 Pulled in
      </button>
      <button
        type="button"
        aria-pressed={s.room}
        disabled={!s.pulled || s.room}
        onClick={() => {
          sharing.showRoom();
          openList();
        }}
        title="Beat 3: the Connect room appears"
      >
        3 Connect
      </button>
      <button type="button" aria-pressed={s.decided} disabled={!s.asked || s.decided} onClick={sharing.decideOnPhone} title="Beat 4: Ana approves on her phone">
        4 Decided on phone
      </button>
    </DemoGroup>
  );
}
