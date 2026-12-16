// The desktop Inbox: everything agents wait on you for, as a list beside the one you're reading, like Mail.
// The mobile prototype's Inbox for mouse and keyboard: no swiping, instead Deny and Approve with A and D,
// ↑/↓ to move, ⌘Z to undo. A decision waits a few seconds with Undo before it's sent, then the next request
// is selected, so a list goes in one sitting. The requested actions read as words, the raw request is a
// click away.
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, Check, ChevronDown, ListFilter, Search, TriangleAlert, X } from "lucide-react";
import { DropdownMenu } from "../../../src/affectui/registry/dropdown-menu/component.clean";
import { HarnessLogo } from "../operator/WeekPanel";
import type { DesktopSession } from "./model";
import { DECIDED_EARLIER, decide, type Decision, type InboxRequest, isOpen, REQUESTS, resetInbox, undo, UNDO_MS, useInbox } from "./inbox";

type Filter = "all" | "question" | "approval";
const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "question", label: "Questions" },
  { key: "approval", label: "Approvals" },
];
const OUTCOME = {
  approved: "Approved",
  denied: "Denied",
  answered: "Answered",
} as const;

const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

export function InboxPage({
  sessions,
  selected,
  select,
  openSession,
}: {
  sessions: DesktopSession[];
  selected?: string;
  select: (id: string | undefined) => void;
  openSession: (id: string) => void;
}) {
  const s = useInbox();
  const [filter, setFilter] = useState<Filter>("all");
  // Waiting shows only what needs you; Done is its own view, so the list can be worked down to empty
  const [view, setView] = useState<"waiting" | "done">("waiting");
  const [query, setQuery] = useState("");
  const [searchFocus, setSearchFocus] = useState(false);
  const q = query.trim().toLowerCase();
  // Search reads the agent and the title, so "broker" and "deploy" both find a request
  const matches = (x: { agent: string; title: string }) => !q || x.agent.toLowerCase().includes(q) || x.title.toLowerCase().includes(q);
  const bySession = useMemo(() => new Map(sessions.map((x) => [x.agentName, x])), [sessions]);
  // Urgent first, otherwise as they came in
  const waiting = REQUESTS.filter((r) => isOpen(s, r.id) && (filter === "all" || r.kind === filter) && matches(r)).sort(
    (a, b) => Number(!!b.urgent) - Number(!!a.urgent),
  );
  const done = [
    ...REQUESTS.filter((r) => s.decisions[r.id])
      .reverse()
      .map((r) => ({
        id: r.id,
        agent: r.agent,
        kind: r.kind,
        title: r.title,
        r,
        d: s.decisions[r.id]!,
      })),
    ...DECIDED_EARLIER.map((e) => ({
      id: e.request.id,
      agent: e.request.agent,
      kind: e.request.kind,
      title: e.request.title,
      r: e.request,
      d: { outcome: e.outcome, at: e.at } as Decision,
    })),
  ].filter((x) => (filter === "all" || x.kind === filter) && matches(x));
  const current = waiting.find((r) => r.id === selected) ?? waiting[0];
  // Done rows open too: the request as it was, with what you decided in place of the buttons
  const doneCurrent = done.find((x) => x.id === selected) ?? done[0];

  // After a decision the next one in the list takes its place
  function act(r: InboxRequest, outcome: "approved" | "denied" | "answered", answer?: string) {
    const i = waiting.indexOf(r);
    const next = waiting[i + 1] ?? waiting[i - 1];
    decide(r.id, outcome, answer);
    select(next?.id);
  }

  // Keys while the Inbox is open and nothing is being typed
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyRef.current = (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z" && !typing(e.target)) {
      const back = undo();
      if (back) (e.preventDefault(), select(back));
      return;
    }
    if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey || !current) return;
    const i = waiting.indexOf(current);
    if (e.key === "ArrowDown" || e.key === "j") (e.preventDefault(), select(waiting[Math.min(i + 1, waiting.length - 1)]?.id));
    else if (e.key === "ArrowUp" || e.key === "k") (e.preventDefault(), select(waiting[Math.max(i - 1, 0)]?.id));
    else if (current.kind === "approval" && e.key === "a") (e.preventDefault(), act(current, "approved"));
    else if (current.kind === "approval" && e.key === "d") (e.preventDefault(), act(current, "denied"));
    else if (current.kind === "question" && e.key === "Enter")
      (e.preventDefault(), document.querySelector<HTMLTextAreaElement>(".dk-ib-answer textarea")?.focus());
  };
  useEffect(() => {
    const k = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);

  const countOf = (f: Filter) =>
    view === "waiting"
      ? REQUESTS.filter((r) => isOpen(s, r.id) && (f === "all" || r.kind === f)).length
      : REQUESTS.filter((r) => s.decisions[r.id] && (f === "all" || r.kind === f)).length + (f === "question" ? 0 : DECIDED_EARLIER.length);
  const openCount = REQUESTS.filter((r) => isOpen(s, r.id)).length;
  const doneCount = REQUESTS.filter((r) => s.decisions[r.id]).length + DECIDED_EARLIER.length;
  const lastReq = s.last && REQUESTS.find((r) => r.id === s.last!.id);

  return (
    // data-under-bar: the shell's own switch to drop the room it keeps for the title bar, which the Inbox hides
    <div className="dk-ib" data-under-bar="">
      <div className="dk-ib-list">
        {/* One button picks what the list shows; it names the current choice and its count */}
        {/* Search on the left; the filter on the right picks Waiting or Done and the kind */}
        <div className="dk-ib-filters">
          <label className="dk-search dk-ib-search" data-focus={searchFocus || undefined}>
            <Search size={14} aria-hidden="true" />
            <input
              type="search"
              value={query}
              placeholder="Search requests"
              aria-label="Search requests"
              onChange={(e) => setQuery(e.target.value)}
              onFocus={() => setSearchFocus(true)}
              onBlur={() => setSearchFocus(false)}
              onKeyDown={(e) => e.key === "Escape" && (setQuery(""), e.currentTarget.blur())}
            />
            {query && (
              <button type="button" className="dk-ib-search__clear" aria-label="Clear search" onClick={() => setQuery("")}>
                <X size={12} aria-hidden="true" />
              </button>
            )}
          </label>
          <DropdownMenu
            align="end"
            title="Show"
            menuClassName="dk-ib-filtermenu"
            items={[
              // What state: still waiting for you, or already handled
              {
                label: "Waiting",
                shortcut: String(openCount),
                checked: view === "waiting",
                onSelect: () => setView("waiting"),
              },
              {
                label: "Done",
                shortcut: String(doneCount),
                checked: view === "done",
                onSelect: () => setView("done"),
              },
              // Which kind, in the same colors as the tags in the rows
              ...FILTERS.map((f, i) => ({
                label: f.label,
                divider: i === 0,
                icon: <span className={`dk-ib-dot is-${f.key}`} />,
                shortcut: String(countOf(f.key)),
                checked: filter === f.key,
                onSelect: () => setFilter(f.key),
              })),
            ]}
            trigger={({ open, triggerProps }) => (
              <button
                type="button"
                className="dk-ib-filterbtn"
                data-open={open || undefined}
                {...triggerProps}
                aria-label={`Show: ${view === "waiting" ? "Waiting" : "Done"}, ${FILTERS.find((f) => f.key === filter)!.label}`}
              >
                <ListFilter size={14} aria-hidden="true" />
                {filter !== "all" && <span className={`dk-ib-dot is-${filter}`} aria-hidden="true" />}
                {view === "waiting" ? "Waiting" : "Done"}
                <span className="dk-ib-filter__n">{countOf(filter)}</span>
                <ChevronDown size={12} aria-hidden="true" />
              </button>
            )}
          />
        </div>
        <div className="dk-ib-scroll">
          {view === "done" ? (
            done.length === 0 ? (
              <div className="dk-ib-empty">
                <strong>{q ? "No matches" : "Nothing handled yet"}</strong>
                <span>Requests you approve, deny or answer show up here.</span>
              </div>
            ) : (
              done.map((x) => {
                const sess = bySession.get(x.agent);
                return (
                  <button key={x.id} type="button" className="dk-ib-row" aria-current={x === doneCurrent ? "true" : undefined} onClick={() => select(x.id)}>
                    <span className="dk-ib-row__top">
                      {sess && <HarnessLogo source={sess.harness} />}
                      <span className="dk-ib-row__agent">{x.agent}</span>
                      <span className="dk-ib-row__when">{x.d.at}</span>
                    </span>
                    <span className="dk-ib-row__title" title={x.title}>
                      {x.title}
                    </span>
                    <span className={`dk-ib-tag is-${x.d.outcome}`}>{OUTCOME[x.d.outcome]}</span>
                  </button>
                );
              })
            )
          ) : waiting.length === 0 && q ? (
            <div className="dk-ib-empty">
              <strong>No matches</strong>
              <span>Nothing waiting matches “{query.trim()}”.</span>
            </div>
          ) : waiting.length === 0 ? (
            <div className="dk-ib-empty">
              <strong>All caught up</strong>
              <span>When an agent asks a question or wants approval, it shows up here.</span>
              {/* Prototype only: brings every request back */}
              <button type="button" className="dk-ib-reset" onClick={() => (resetInbox(), select(undefined))}>
                Reset demo
              </button>
            </div>
          ) : (
            waiting.map((r) => {
              const sess = bySession.get(r.agent);
              return (
                <button key={r.id} type="button" className="dk-ib-row" aria-current={r === current ? "true" : undefined} onClick={() => select(r.id)}>
                  <span className="dk-ib-row__top">
                    {sess && <HarnessLogo source={sess.harness} />}
                    <span className="dk-ib-row__agent">{r.agent}</span>
                    {/* Urgent: the time turns amber with a warning sign, the same as on mobile */}
                    <span
                      className={`dk-ib-row__when${r.urgent ? " is-urgent" : ""}`}
                      aria-label={r.urgent ? `Urgent, ${r.kind === "approval" ? `${r.expiresInMin} min left` : r.ago}` : undefined}
                    >
                      {r.urgent && <TriangleAlert size={12} strokeWidth={2.25} aria-hidden="true" />}
                      {r.urgent && r.kind === "approval" ? `${r.expiresInMin} min left` : r.ago}
                    </span>
                  </span>
                  {/* One line, cut with …, so every row has the same height */}
                  <span className="dk-ib-row__title" title={r.title}>
                    {r.title}
                  </span>
                  <span className={`dk-ib-tag is-${r.kind}`}>{r.kind === "approval" ? "Approval" : "Question"}</span>
                </button>
              );
            })
          )}
        </div>
      </div>

      <div className="dk-ib-detail">
        {view === "done" ? (
          doneCurrent ? (
            <Detail key={doneCurrent.id} r={doneCurrent.r} decided={doneCurrent.d} session={bySession.get(doneCurrent.agent)} act={act} openSession={openSession} />
          ) : (
            <div className="dk-ib-empty dk-ib-empty--detail">
              <strong>Nothing handled yet</strong>
              <span>Requests you approve, deny or answer show up here.</span>
            </div>
          )
        ) : current ? (
          <Detail key={current.id} r={current} session={bySession.get(current.agent)} act={act} openSession={openSession} />
        ) : (
          <div className="dk-ib-empty dk-ib-empty--detail">
            <strong>All caught up</strong>
            <span>To see what you decided, pick Done in the filter.</span>
          </div>
        )}
      </div>

      {s.last && lastReq && (
        <div key={s.last.id} className="dk-ib-undo" role="status" style={{ ["--dk-undo" as string]: `${UNDO_MS}ms` }}>
          <span className={`dk-ib-undo__dot is-${s.last.outcome}`} aria-hidden="true" />
          <span className="dk-ib-undo__text">
            {OUTCOME[s.last.outcome]}
            <span className="dk-ib-undo__title">{lastReq.title}</span>
          </span>
          <button type="button" className="dk-ib-undo__btn" onClick={() => select(undo() ?? undefined)}>
            Undo <kbd>⌘Z</kbd>
          </button>
        </div>
      )}
    </div>
  );
}

function Detail({
  r,
  decided,
  session,
  act,
  openSession,
}: {
  r: InboxRequest;
  /** Set for a request already handled: no buttons, the outcome instead */
  decided?: Decision;
  session?: DesktopSession;
  act: (r: InboxRequest, outcome: "approved" | "denied" | "answered", answer?: string) => void;
  openSession: (id: string) => void;
}) {
  const [raw, setRaw] = useState(false);
  const [details, setDetails] = useState(false);
  const [answer, setAnswer] = useState("");
  const approval = r.kind === "approval" ? r : undefined;
  const send = (text: string) => text.trim() && act(r, "answered", text.trim());
  return (
    <>
      <div className="dk-ib-detail__scroll">
        {/* After Option A: who and what on top, then labelled sections in the mobile order (what happens,
            the exact details, the agent's note, the request's facts). The decision stays in a bar below. */}
        <article className="dk-ib-card" aria-label={r.title}>
          <header className="dk-ib-card__head">
            <div className="dk-ib-card__who">
              {session && <HarnessLogo source={session.harness} />}
              {/* The session's title, as the Sessions list shows it, with the agent's name under it */}
              <span className="dk-ib-card__names">
                <span className="dk-ib-card__session">{session?.title ?? r.agent}</span>
                {session && <span className="dk-ib-card__agent">{r.agent}</span>}
              </span>
              {session && (
                <button type="button" className="dk-link dk-ib-card__open" onClick={() => openSession(session.id)}>
                  {/* The arrow says this leaves the Inbox for the session's page */}
                  Open session <ArrowUpRight size={14} aria-hidden="true" />
                </button>
              )}
            </div>
            <h2 className="dk-ib-card__title">{r.kind === "approval" ? r.title : r.question}</h2>
            <div className="dk-ib-card__tags">
              <span className={`dk-ib-tag is-${r.kind}`}>{r.kind === "approval" ? "Approval" : "Question"}</span>
              {decided ? (
                <span className={`dk-ib-tag is-${decided.outcome}`}>
                  {OUTCOME[decided.outcome]} {decided.at}
                </span>
              ) : approval ? (
                <span className={`dk-ib-status${r.urgent ? " is-urgent" : ""}`}>
                  {r.urgent && <TriangleAlert size={12} strokeWidth={2.25} aria-label="Urgent" />}
                  Expires {approval.expiresAt}
                </span>
              ) : null}
              {/* What running out means, next to when */}
              {!decided && approval && <span className="dk-ib-card__then">Counts as Deny when time runs out</span>}
            </div>
          </header>

          {/* After Option A: no section labels. The lead says what happens, the agent's note follows
              as a quote, then the exact actions. The rest folds away under Details. */}
          <div className="dk-ib-card__body">
            {approval && <p className="dk-ib-card__effect">{approval.effect}</p>}

            {r.note && <blockquote className="dk-ib-note">“{r.note}”</blockquote>}

            {approval && (
              <ul className="dk-ib-actions" aria-label="Wants to">
                {approval.actions.map((a, i) => (
                  <li key={i} className="dk-ib-action">
                    <span className="dk-ib-action__verb">{a.verb}</span>
                    <span className="dk-ib-action__target">{a.target}</span>
                    {a.note && <span className="dk-ib-action__note">{a.note}</span>}
                  </li>
                ))}
              </ul>
            )}

            {decided?.answer && (
              <section className="dk-ib-card__section">
                <h3 className="dk-ib-card__label">Your answer</h3>
                <p className="dk-ib-card__answer">“{decided.answer}”</p>
              </section>
            )}
          </div>

          {/* What you rarely need to decide, one click away */}
          <section className="dk-ib-details">
            <button type="button" className="dk-ib-details__toggle" aria-expanded={details} onClick={() => setDetails((o) => !o)}>
              Details <ChevronDown size={14} aria-hidden="true" />
            </button>
            {details && (
              <>
                <dl className="dk-ib-facts">
                  <div>
                    <dt>Asked</dt>
                    <dd>{r.askedAt}</dd>
                  </div>
                  {approval && (
                    <div>
                      <dt>Covers</dt>
                      <dd>{approval.scope}</dd>
                    </div>
                  )}
                  {approval && (
                    <div>
                      <dt>Request</dt>
                      <dd>{approval.requestId}</dd>
                    </div>
                  )}
                  {approval && (
                    <div>
                      <dt>Raw request</dt>
                      <dd>
                        <button type="button" className="dk-link" aria-expanded={raw} onClick={() => setRaw((o) => !o)}>
                          {raw ? "Hide" : "Show"}
                        </button>
                      </dd>
                    </div>
                  )}
                </dl>
                {approval && raw && <pre className="dk-ib-raw">{approval.actions.map((a) => JSON.stringify(a.raw, null, 2)).join("\n\n")}</pre>}
              </>
            )}
          </section>
        </article>
        {/* The decision, right under the request; it sticks to the bottom when the request is long. A handled request has none */}
        {!decided && (
          <footer className="dk-ib-bar">
            {approval ? (
              /* Two equal halves, the same sides as the swipe on mobile: Deny left, Approve right */
              <div className="dk-ib-bar__inner dk-ib-split">
                <button type="button" className="dk-ib-split__deny" onClick={() => act(r, "denied")}>
                  <X size={14} aria-hidden="true" /> Deny <kbd>D</kbd>
                </button>
                <button type="button" className="dk-primary dk-ib-split__approve" onClick={() => act(r, "approved")}>
                  <Check size={14} aria-hidden="true" /> Approve <kbd>A</kbd>
                </button>
              </div>
            ) : (
              <form
                className="dk-ib-bar__inner dk-ib-answer"
                onSubmit={(e) => {
                  e.preventDefault();
                  send(answer);
                }}
              >
                {/* The agent's ready answers, as on mobile and in the chat; the first is the suggested one */}
                {r.kind === "question" && r.options && (
                  <div className="dk-ib-options">
                    {r.options.map((o, i) => (
                      <button key={o.label} type="button" className={i === 0 ? "dk-primary" : "dk-tool"} title={o.hint} onClick={() => send(o.label)}>
                        {o.label}
                      </button>
                    ))}
                  </div>
                )}
                <div className="dk-ib-answer__field">
                  <textarea
                    value={answer}
                    onChange={(e) => setAnswer(e.target.value)}
                    placeholder={r.kind === "question" && r.options ? "Or type another answer" : "Type your answer"}
                    aria-label="Your answer"
                    rows={1}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) (e.preventDefault(), send(answer));
                      if (e.key === "Escape") (e.currentTarget as HTMLTextAreaElement).blur();
                    }}
                  />
                  <button type="submit" className="dk-primary" disabled={!answer.trim()}>
                    Send <kbd>⌘↩</kbd>
                  </button>
                </div>
              </form>
            )}
          </footer>
        )}
      </div>

    </>
  );
}
