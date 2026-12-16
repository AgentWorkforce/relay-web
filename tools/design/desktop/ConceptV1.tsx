// Desktop prototype v1: every chat from every machine in one window, a large chat to work in, and the
// Orchestrator at the top of the sidebar. Colours and type follow the macOS app (CloudTheme.swift).
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUp,
  ChevronRight,
  Cloud,
  Inbox,
  Laptop,
  Loader,
  Monitor,
  Radio,
  Search,
  Settings,
  Users,
  Waypoints,
  Wrench,
} from "lucide-react";
import { faceOf } from "../operator2/brands";
import {
  ago,
  CHATS,
  HARNESS_LABEL,
  machineOf,
  MACHINES,
  ME,
  STATE_LABEL,
  type Chat,
  type Message,
} from "./concept-data";

type Filter = { kind: "all" } | { kind: "needs-you" } | { kind: "working" } | { kind: "machine"; id: string } | { kind: "team" };
type View = "chats" | "orchestrator";

const readUrl = () => {
  const q = new URLSearchParams(location.search);
  const f = q.get("filter") ?? "all";
  const filter: Filter =
    f === "needs-you" || f === "working" || f === "team" ? { kind: f } : f.startsWith("m:") ? { kind: "machine", id: f.slice(2) } : { kind: "all" };
  return { view: (q.get("view") === "orchestrator" ? "orchestrator" : "chats") as View, filter, id: q.get("chat") };
};
const filterKey = (f: Filter) => (f.kind === "machine" ? `m:${f.id}` : f.kind);

export function ConceptV1() {
  const initial = readUrl();
  const [view, setView] = useState<View>(initial.view);
  const [filter, setFilter] = useState<Filter>(initial.filter);
  const [chats, setChats] = useState(CHATS);
  const [query, setQuery] = useState("");
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return chats
      .filter((c) => {
        if (filter.kind === "team") return c.owner !== ME;
        if (c.owner !== ME) return false;
        if (filter.kind === "needs-you") return c.state === "needs-you";
        if (filter.kind === "working") return c.state === "working";
        if (filter.kind === "machine") return c.machine === filter.id;
        return true;
      })
      .filter((c) => !q || `${c.title} ${c.project} ${c.handle ?? ""}`.toLowerCase().includes(q))
      .sort((a, b) => a.ago - b.ago);
  }, [chats, filter, query]);
  const [openId, setOpenId] = useState<string | null>(initial.id ?? visible[0]?.id ?? null);
  const open = chats.find((c) => c.id === openId) ?? null;

  useEffect(() => {
    const q = new URLSearchParams();
    if (view === "orchestrator") q.set("view", "orchestrator");
    else {
      if (filter.kind !== "all") q.set("filter", filterKey(filter));
      if (openId) q.set("chat", openId);
    }
    history.replaceState(null, "", `${location.pathname}${q.size ? `?${q}` : ""}`);
  }, [view, filter, openId]);

  const pick = (f: Filter) => {
    setView("chats");
    setFilter(f);
    const first = chats
      .filter((c) => (f.kind === "team" ? c.owner !== ME : c.owner === ME))
      .filter((c) => f.kind !== "machine" || c.machine === f.id)
      .filter((c) => f.kind !== "needs-you" || c.state === "needs-you")
      .filter((c) => f.kind !== "working" || c.state === "working")
      .sort((a, b) => a.ago - b.ago)[0];
    setOpenId(first?.id ?? null);
  };
  const goTo = (id: string) => {
    setView("chats");
    setFilter({ kind: "all" });
    setOpenId(id);
  };

  const send = (id: string, text: string) => {
    setChats((all) =>
      all.map((c) =>
        c.id === id
          ? { ...c, state: "working" as const, ago: 0, messages: [...c.messages, { from: "you" as const, text, ago: 0 }] }
          : c,
      ),
    );
    window.setTimeout(() => {
      setChats((all) =>
        all.map((c) =>
          c.id === id ? { ...c, messages: [...c.messages, { from: "agent" as const, text: "Got it – on it now.", ago: 0 }] } : c,
        ),
      );
    }, 900);
  };
  const toggleRelay = (id: string) => setChats((all) => all.map((c) => (c.id === id ? { ...c, onRelay: !c.onRelay } : c)));

  const mine = chats.filter((c) => c.owner === ME);
  const count = (pred: (c: Chat) => boolean) => mine.filter(pred).length;
  const needsYou = count((c) => c.state === "needs-you");
  const working = count((c) => c.state === "working");
  const onRelay = count((c) => c.onRelay);

  return (
    <div className="dk-desk">
      <div className="dk-window">
        <aside className="dk-side">
          <div className="dk-titlebar" aria-hidden="true">
            <span className="dk-light" data-c="r" />
            <span className="dk-light" data-c="y" />
            <span className="dk-light" data-c="g" />
          </div>
          <div className="dk-workspace">
            <img src="/mark.svg" alt="" />
            <div>
              <b>Acme</b>
              <span className="dk-online">Connected</span>
            </div>
          </div>

          <nav className="dk-nav">
            <NavRow icon={<Waypoints />} label="Orchestrator" active={view === "orchestrator"} onClick={() => setView("orchestrator")} />

            <h6>Chats</h6>
            <NavRow icon={<Inbox />} label="All chats" count={mine.length} active={view === "chats" && filter.kind === "all"} onClick={() => pick({ kind: "all" })} />
            <NavRow
              icon={<span className="dk-dot" data-state="needs-you" />}
              label="Needs you"
              count={needsYou}
              active={view === "chats" && filter.kind === "needs-you"}
              onClick={() => pick({ kind: "needs-you" })}
            />
            <NavRow icon={<Loader />} label="Working" count={working} active={view === "chats" && filter.kind === "working"} onClick={() => pick({ kind: "working" })} />

            <h6>Machines</h6>
            {MACHINES.map((m) => (
              <NavRow
                key={m.id}
                icon={m.kind === "cloud" ? <Cloud /> : m.kind === "desktop" ? <Monitor /> : <Laptop />}
                label={m.name}
                count={count((c) => c.machine === m.id)}
                active={view === "chats" && filter.kind === "machine" && filter.id === m.id}
                onClick={() => pick({ kind: "machine", id: m.id })}
              />
            ))}

            <h6>Team</h6>
            <NavRow
              icon={<Users />}
              label="Teammates' agents"
              count={chats.length - mine.length}
              active={view === "chats" && filter.kind === "team"}
              onClick={() => pick({ kind: "team" })}
            />
          </nav>

          <div className="dk-me">
            <img src={faceOf(ME)} alt="" />
            <span>{ME}</span>
            <button type="button" className="dk-icon" aria-label="Settings">
              <Settings />
            </button>
          </div>
        </aside>

        <main className="dk-main">
          {view === "orchestrator" ? (
            <Orchestrator chats={mine} goTo={goTo} />
          ) : (
            <div className="dk-split">
              <section className="dk-list" aria-label="Chats">
                <label className="dk-search">
                  <Search />
                  <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search chats" />
                </label>
                {visible.length === 0 && <p className="dk-empty">No chats here.</p>}
                {visible.map((c) => (
                  <ChatRow key={c.id} chat={c} active={c.id === openId} showMachine={filter.kind !== "machine"} onClick={() => setOpenId(c.id)} />
                ))}
              </section>
              {open ? (
                <ChatView key={open.id} chat={open} onSend={(t) => send(open.id, t)} onToggleRelay={() => toggleRelay(open.id)} />
              ) : (
                <div className="dk-blank">Pick a chat</div>
              )}
            </div>
          )}
          <footer className="dk-status">
            <span>
              <span className="dk-dot" data-state="working" /> {working} working
            </span>
            {needsYou > 0 && (
              <button type="button" onClick={() => pick({ kind: "needs-you" })}>
                <span className="dk-dot" data-state="needs-you" /> {needsYou} need you
              </button>
            )}
            <span className="dk-status__end">
              <Radio /> {onRelay} on the relay
            </span>
          </footer>
        </main>
      </div>
    </div>
  );
}

function NavRow({ icon, label, count, active, onClick }: { icon: React.ReactNode; label: string; count?: number; active?: boolean; onClick: () => void }) {
  return (
    <button type="button" className="dk-row" data-active={active || undefined} onClick={onClick}>
      <span className="dk-row__icon">{icon}</span>
      <span className="dk-row__label">{label}</span>
      {count !== undefined && <span className="dk-row__count">{count}</span>}
    </button>
  );
}

const HarnessIcon = ({ chat }: { chat: Chat }) => (
  <span className="dk-harness">
    <img src={`/onboarding-icons/${chat.harness}.svg`} alt={HARNESS_LABEL[chat.harness]} />
    {chat.owner !== ME && <img className="dk-harness__face" src={faceOf(chat.owner)} alt={chat.owner} />}
  </span>
);

function ChatRow({ chat, active, showMachine, onClick }: { chat: Chat; active: boolean; showMachine: boolean; onClick: () => void }) {
  const last = [...chat.messages].reverse().find((m) => m.from !== "tool");
  return (
    <button type="button" className="dk-chat" data-active={active || undefined} onClick={onClick}>
      <HarnessIcon chat={chat} />
      <span className="dk-chat__body">
        <span className="dk-chat__top">
          <b>{chat.title}</b>
          <time>{ago(chat.ago)}</time>
        </span>
        <span className="dk-chat__text">{last?.text.replace(/`/g, "")}</span>
        <span className="dk-chat__meta">
          {chat.state !== "idle" && chat.state !== "done" && <span className="dk-dot" data-state={chat.state} />}
          {chat.state === "needs-you" ? "Needs you" : chat.state === "working" ? "Working" : null}
          {chat.owner !== ME ? <span>{chat.owner.split(" ")[0]}</span> : showMachine && <span>{machineOf(chat.machine).name}</span>}
        </span>
      </span>
    </button>
  );
}

function ChatView({ chat, onSend, onToggleRelay }: { chat: Chat; onSend: (text: string) => void; onToggleRelay: () => void }) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [chat.messages.length]);
  const mine = chat.owner === ME;
  return (
    <section className="dk-chatview" aria-label={chat.title}>
      <header className="dk-chathead">
        <HarnessIcon chat={chat} />
        <div className="dk-chathead__title">
          <h1>{chat.title}</h1>
          <span>
            {HARNESS_LABEL[chat.harness]} · {machineOf(chat.machine).name} · {chat.project}
            {chat.owner !== ME && ` · ${chat.owner}`}
          </span>
        </div>
        <span className="dk-pill" data-state={chat.state}>
          {STATE_LABEL[chat.state]}
        </span>
        {mine && (
          <label className="dk-relay" title="On the relay, other agents and your team can message this agent">
            <span>{chat.onRelay && chat.handle ? `@${chat.handle}` : "On the relay"}</span>
            <input type="checkbox" role="switch" checked={chat.onRelay} onChange={onToggleRelay} />
          </label>
        )}
      </header>

      <div className="dk-thread">
        <div className="dk-thread__inner">
          {chat.messages.map((m, i) => (
            <Bubble key={i} message={m} harness={chat.harness} />
          ))}
          <div ref={end} />
        </div>
      </div>

      <Composer
        placeholder={mine ? `Message ${chat.handle ? `@${chat.handle}` : "this agent"}` : `Message ${chat.owner.split(" ")[0]}'s agent`}
        onSend={onSend}
      />
    </section>
  );
}

function Bubble({ message: m, harness }: { message: Message; harness: Chat["harness"] }) {
  const [openDetail, setOpenDetail] = useState(false);
  if (m.from === "tool")
    return (
      <div className="dk-tool">
        <button type="button" onClick={() => setOpenDetail(!openDetail)} aria-expanded={openDetail}>
          <Wrench />
          <span>{m.text}</span>
          <ChevronRight className="dk-tool__chev" />
        </button>
        {openDetail && m.detail && <pre>{m.detail}</pre>}
      </div>
    );
  if (m.from === "you")
    return (
      <div className="dk-msg dk-msg--you">
        <p>{m.text}</p>
      </div>
    );
  return (
    <div className="dk-msg" data-from={m.from}>
      <span className="dk-msg__who">
        {m.from === "relay" ? (
          <>
            <Radio /> {m.sender?.match(/^[a-z-]+$/) ? `@${m.sender}` : m.sender} via the relay
          </>
        ) : (
          <>
            <img src={`/onboarding-icons/${harness}.svg`} alt="" /> {HARNESS_LABEL[harness]}
          </>
        )}
      </span>
      <p>{renderInline(m.text)}</p>
    </div>
  );
}

const renderInline = (text: string) => text.split(/(`[^`]+`)/).map((part, i) => (part.startsWith("`") ? <code key={i}>{part.slice(1, -1)}</code> : part));

function Composer({ placeholder, onSend }: { placeholder: string; onSend: (text: string) => void }) {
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
        <ArrowUp />
      </button>
    </form>
  );
}

// The Orchestrator: ask across all your chats. Answers are built from the sample data.
function Orchestrator({ chats, goTo }: { chats: Chat[]; goTo: (id: string) => void }) {
  const [turns, setTurns] = useState<{ q: string; a: React.ReactNode }[]>([]);
  const answer = (q: string): React.ReactNode => {
    const s = q.toLowerCase();
    const list = (items: Chat[]) => (
      <div className="dk-orch__cards">
        {items.map((c) => (
          <button key={c.id} type="button" className="dk-orch__card" onClick={() => goTo(c.id)}>
            <HarnessIcon chat={c} />
            <span>
              <b>{c.title}</b>
              <small>
                {machineOf(c.machine).name} · {ago(c.ago)} ago
              </small>
            </span>
            <ChevronRight />
          </button>
        ))}
      </div>
    );
    if (/need|wait|block|me\b/.test(s)) {
      const items = chats.filter((c) => c.state === "needs-you");
      return (
        <>
          <p>{items.length === 1 ? "One chat is" : `${items.length} chats are`} waiting on you. The upload test fix asks who should own the retry loop – the backoff agent is changing it too.</p>
          {list(items)}
        </>
      );
    }
    if (/overlap|same|conflict/.test(s))
      return (
        <>
          <p>Two agents are changing the retry loop in upload.rs. They've already talked on the relay: the backoff agent takes the loop, the test fix keeps to the test.</p>
          {list(chats.filter((c) => c.id === "c1" || c.id === "c2"))}
        </>
      );
    const items = chats.filter((c) => c.state === "working");
    return (
      <>
        <p>
          {items.length} agents are working right now, across {new Set(items.map((c) => c.machine)).size} machines.
        </p>
        {list(items)}
      </>
    );
  };
  const ask = (q: string) => setTurns((t) => [...t, { q, a: answer(q) }]);
  const suggestions = ["What needs me?", "What's running right now?", "Are any agents working on the same thing?"];
  return (
    <section className="dk-orch" data-start={!turns.length || undefined}>
      {turns.length === 0 ? (
        <div className="dk-orch__start">
          <img src="/mark.svg" alt="" />
          <h1>Ask about your agents</h1>
          <Composer placeholder="Ask across all your chats" onSend={ask} />
          <div className="dk-orch__chips">
            {suggestions.map((s) => (
              <button key={s} type="button" onClick={() => ask(s)}>
                {s}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <>
          <div className="dk-thread">
            <div className="dk-thread__inner">
              {turns.map((t, i) => (
                <div key={i} className="dk-orch__turn">
                  <div className="dk-msg dk-msg--you">
                    <p>{t.q}</p>
                  </div>
                  <div className="dk-msg">
                    <span className="dk-msg__who">
                      <img src="/mark.svg" alt="" /> Orchestrator
                    </span>
                    {t.a}
                  </div>
                </div>
              ))}
            </div>
          </div>
          <Composer placeholder="Ask a follow-up" onSend={ask} />
        </>
      )}
    </section>
  );
}
